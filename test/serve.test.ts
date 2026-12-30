import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { State, Store } from '../src/data/store.js';
import { serve, serveIntervals } from '../src/serve.js';
import { demo } from '../scripts/sample-data.js';
import { config, state } from './helpers/store.js';

const freePort = () => new Promise<number>((r) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => r(port)); });
});
const handlers: Record<string, () => void> = {};
let exits: unknown[];
let errors: string[];
let base: string;
const stop = vi.fn();

async function start(patch: Partial<State>, { token = undefined as string | undefined, load = Promise.resolve() as Promise<void> } = {}) {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const s = state(patch);
  await serve({ getState: () => s, start: () => load, stop } as unknown as Store, config(), { host: '127.0.0.1', port, token, intervalMs: 60_000 });
}
const get = async (path: string, init?: RequestInit) => {
  const r = await fetch(base + path, init);
  return { status: r.status, text: await r.text(), headers: r.headers };
};
const fresh = () => ({ servers: Date.now(), resources: Date.now() });

beforeEach(() => {
  exits = [];
  errors = [];
  stop.mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation((m) => void errors.push(String(m)));
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    exits.push(code);
    if (code) throw new Error(`exit ${code}`);
    return undefined as never;
  });
  vi.spyOn(process, 'on').mockImplementation(((name: string, fn: () => void) => { handlers[name] = fn; return process; }) as never);
});
afterEach(async () => {
  // What Ctrl+C does; also closes the server of the test.
  handlers.SIGINT?.();
  await vi.waitFor(() => expect(!handlers.SIGINT || exits.includes(0)).toBe(true));
  delete handlers.SIGINT;
  vi.restoreAllMocks();
});

describe('access', () => {
  it('refuses other addresses without a token', async () => {
    await expect(serve({} as Store, config(), { host: '0.0.0.0', port: 1, intervalMs: 1 })).rejects.toThrow('exit 1');
    expect(errors[0]).toContain('COOLIFY_SERVE_TOKEN');
  });
  it('asks for the token everywhere but /health', async () => {
    await start({ updated: fresh() }, { token: 'secret' });
    const r = await get('/check');
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toBe('Bearer');
    for (const authorization of ['Bearer wrong', 'secret', 'Basic secret']) expect((await get('/api/state', { headers: { authorization } })).status).toBe(401);
    expect((await get('/check', { headers: { authorization: 'bearer secret' } })).status).toBe(200);
    expect((await get('/health')).text).toBe('ok\n');
  });
  it('is read-only', async () => {
    await start({ updated: fresh() });
    for (const method of ['POST', 'PUT', 'DELETE']) expect((await get('/api/state', { method })).status).toBe(405);
  });
  it('never sends the API key', async () => {
    await start({ ...demo, updated: fresh() });
    for (const p of ['/', '/check', '/api/state', '/api/alerts']) expect((await get(p)).text).not.toContain(config().apiKey + '"');
  });
});

describe('/check', () => {
  it('200 when all is well, 503 on errors', async () => {
    await start({ updated: fresh() });
    expect(await get('/check')).toMatchObject({ status: 200, text: expect.stringMatching(/^OK/) });
  });
  it('lists the errors', async () => {
    await start({ servers: [{ ...demo.servers![0], is_reachable: false }], updated: fresh() });
    expect(await get('/check')).toMatchObject({ status: 503, text: expect.stringContaining('ERROR build-01 — server unreachable') });
  });
  it('warnings fail only with ?fail=warning', async () => {
    await start({ errors: { security: 'x' }, updated: fresh() });
    expect((await get('/check')).status).toBe(200);
    expect((await get('/check?fail=warning')).status).toBe(503);
    expect(JSON.parse((await get('/check?format=json')).text)).toMatchObject({ code: 1, status: 'WARNING', warnings: 1, data_age_seconds: expect.any(Number) });
  });
  it('unknown while loading', async () => {
    await start({}, { load: new Promise(() => {}) });
    expect(await get('/check')).toMatchObject({ status: 503, text: expect.stringContaining('still loading') });
    expect((await get('/api/state')).status).toBe(503);
    expect((await get('/api/alerts')).status).toBe(503);
    expect((await get('/')).text).toContain('loading');
  });
  it('unknown when the data is older than three rounds', async () => {
    const old = Date.now() - 4 * 60_000;
    await start({ updated: { servers: old, resources: old } });
    expect(await get('/check')).toMatchObject({ status: 503, text: expect.stringContaining('data is 4 min old') });
    expect(JSON.parse((await get('/api/state')).text).stale).toBe(true);
  });
});

it('serves the snapshot, the alerts and a help page; anything else is a 404', async () => {
  await start({ ...demo, updated: fresh() });
  expect(JSON.parse((await get('/api/state')).text)).toMatchObject({ schema: 1, team: 'Acme', stale: false });
  expect(JSON.parse((await get('/api/alerts')).text).alerts[0]).toMatchObject({ level: 'error', title: 'image-resizer' });
  const home = await get('/');
  expect(home.text).toContain('Acme · Coolify 4.1.0 · ready');
  expect(home.headers.get('cache-control')).toBe('no-store');
  expect((await get('/.env')).status).toBe(404);
});
it('a first load that fails is reported, and the server keeps running', async () => {
  await start({}, { load: Promise.reject(new Error('refused')) });
  expect((await get('/health')).status).toBe(200);
  expect(errors[0]).toContain('First load failed: refused');
});
it('stops refreshing when it is stopped', async () => {
  await start({ updated: fresh() });
  handlers.SIGTERM();
  expect(stop).toHaveBeenCalled();
});
it('polls the audited reads at the interval asked', () => {
  expect(serveIntervals({ host: '', port: 1, intervalMs: 5 })).toEqual({ deployments: 30_000, history: 5, servers: 5, resources: 120_000 });
});
