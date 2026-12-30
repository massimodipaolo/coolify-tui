import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Config, ServeConfig } from './config.js';
import { computeAlerts } from './data/alerts.js';
import type { Source, Store } from './data/store.js';
import { checkResult, snapshotJson } from './snapshot.js';

/**
 * Read-only HTTP mode (--serve): one process polls Coolify and serves what the console knows.
 * It never runs an action, and the API key never leaves this process.
 *
 *   GET /check       200 when nothing is wrong, 503 on errors (?fail=warning: also on warnings)
 *   GET /api/state   the --json snapshot
 *   GET /api/alerts  the "Needs attention" list
 *   GET /health      200 while the process runs (liveness)
 */

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);

/** Refresh intervals for a long-running server: the MCP reads (metrics, history) are audited by Coolify. */
export function serveIntervals(opts: ServeConfig): Partial<Record<Source, number>> {
  return {
    deployments: 30_000,
    history: opts.intervalMs,
    servers: opts.intervalMs,
    resources: 120_000,
  };
}

const sha = (s: string) => createHash('sha256').update(s).digest();

function authorized(req: IncomingMessage, token?: string): boolean {
  if (!token) return true;
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '');
  // Compare hashes so the comparison takes the same time whatever the length.
  return !!m && timingSafeEqual(sha(m[1].trim()), sha(token));
}

function send(res: ServerResponse, status: number, body: unknown, type: 'json' | 'text' = 'json') {
  const text = type === 'json' ? JSON.stringify(body, null, 2) + '\n' : String(body);
  res.writeHead(status, {
    'Content-Type': type === 'json' ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(text);
}

export async function serve(store: Store, cfg: Config, opts: ServeConfig) {
  if (!LOOPBACK.has(opts.host) && !opts.token) {
    console.error(
      `Refusing to listen on ${opts.host} without a token: set COOLIFY_SERVE_TOKEN, or listen on 127.0.0.1 (the default).`,
    );
    process.exit(1);
  }

  let ready = false;
  const startedAt = Date.now();
  store
    .start(serveIntervals(opts))
    .then(() => {
      ready = true;
      console.log(`Coolify data loaded in ${((Date.now() - startedAt) / 1000).toFixed(1)}s.`);
    })
    .catch((e) => console.error(`First load failed: ${e instanceof Error ? e.message : e} (retrying on the next refresh)`));

  /** Data older than three refresh rounds is reported as unknown instead of trusted. */
  const staleAfter = 3 * opts.intervalMs;
  const freshness = () => {
    const s = store.getState();
    const now = Date.now();
    const age = Math.max(now - (s.updated.servers ?? 0), now - (s.updated.resources ?? 0));
    return { ready: ready || (!!s.updated.servers && !!s.updated.resources), age, stale: age > staleAfter };
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
    if (url.pathname === '/health') return send(res, 200, 'ok\n', 'text');
    if (!authorized(req, opts.token)) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      return send(res, 401, { error: 'unauthorized' });
    }

    const s = store.getState();
    const f = freshness();

    if (url.pathname === '/check') {
      const failOnWarning = /^warn/i.test(url.searchParams.get('fail') ?? '');
      const asJson = url.searchParams.get('format') === 'json';
      let r = checkResult(s);
      if (!f.ready) r = { ...r, code: 3, status: 'UNKNOWN', lines: [], summary: 'UNKNOWN: still loading Coolify data' };
      else if (f.stale)
        r = { ...r, code: 3, status: 'UNKNOWN', summary: `UNKNOWN: data is ${Math.round(f.age / 60_000)} min old (Coolify can't be read?)` };
      const status = r.code === 0 || (r.code === 1 && !failOnWarning) ? 200 : 503;
      if (asJson) return send(res, status, { ...r, generated_at: new Date().toISOString(), data_age_seconds: Math.round(f.age / 1000) });
      return send(res, status, [r.summary, ...r.lines].join('\n') + '\n', 'text');
    }

    if (url.pathname === '/api/state') {
      if (!f.ready) return send(res, 503, { ready: false, error: 'still loading Coolify data' });
      return send(res, 200, { ...snapshotJson(s, cfg), data_age_seconds: Math.round(f.age / 1000), stale: f.stale });
    }

    if (url.pathname === '/api/alerts') {
      if (!f.ready) return send(res, 503, { ready: false, error: 'still loading Coolify data' });
      return send(res, 200, {
        generated_at: new Date().toISOString(),
        stale: f.stale,
        alerts: computeAlerts(s).map((a) => ({ level: a.level, title: a.title, detail: a.detail, where: a.where, server_uuid: a.serverUuid ?? null })),
      });
    }

    if (url.pathname === '/') {
      return send(
        res,
        200,
        [
          `coolify-tui · ${s.team?.name ?? '?'} · Coolify ${s.version ?? '?'} · ${f.ready ? 'ready' : 'loading'}`,
          '',
          'GET /check        200 ok · 503 errors (?fail=warning: also warnings · ?format=json)',
          'GET /api/state    full snapshot (JSON)',
          'GET /api/alerts   what needs attention (JSON)',
          'GET /health       liveness',
          '',
        ].join('\n'),
        'text',
      );
    }

    return send(res, 404, { error: 'not found' });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, opts.host, () => resolve());
  });
  console.log(
    `coolify-tui serving on http://${opts.host.includes(':') ? `[${opts.host}]` : opts.host}:${opts.port} ` +
      `(profile ${cfg.name}, ${opts.token ? 'token required' : 'no token: localhost only'}, ` +
      `metrics every ${opts.intervalMs / 1000}s)`,
  );

  const shutdown = () => {
    store.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
