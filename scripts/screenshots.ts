// Draws the README screenshots: pnpm screenshots
// Runs the real interface on made-up data (no connection to Coolify) and saves each screen as SVG in assets/.
import { PassThrough } from 'node:stream';
import { writeFileSync } from 'node:fs';
import { createElement } from 'react';
import type { Config } from '../src/config.js';
import type { ResourceView, ServerView, State } from '../src/data/store.js';
import type { AuditEvent, Deployment, Series, ServerDomains, VulnResource } from '../src/mcp/types.js';

// Before Ink loads: true colours, and a fixed clock so that the images only change with the interface.
process.env.FORCE_COLOR = '3';
process.env.TZ = 'UTC';
process.stdout.getColorDepth = () => 24;
const NOW = Date.UTC(2026, 0, 15, 14, 32, 10);
globalThis.Date = class extends Date {
  constructor(...a: [] | [number | string]) {
    super(...((a.length ? a : [NOW]) as [number]));
  }
  static now = () => NOW;
} as DateConstructor;
const { render } = await import('ink');
const { Store } = await import('../src/data/store.js');
const { App } = await import('../src/ui/App.js');

const COLS = 132;
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, GB = 1024 ** 3;
const iso = (ago: number) => new Date(NOW - ago).toISOString();

// ---------- made-up data ----------

/** A wavy 24-hour series that ends at `end`. */
const wave = (end: number, swing: number, seed: number): Series =>
  Array.from({ length: 96 }, (_, i) => {
    const v = end + swing * (Math.sin(i / 9 + seed) * 0.6 + Math.sin(i / 3.1 + seed * 2) * 0.4) * Math.min(1, (95 - i) / 6);
    return [NOW - (95 - i) * 15 * MIN, Math.max(0.5, v)];
  });

function server(i: number, name: string, cpu: number, mem: number, disk: number, load: number, ram: number, size: number, cleanup: [number, string]): ServerView {
  const total = ram * GB;
  return {
    uuid: name, name, ip: `192.0.2.${10 + i}`, is_reachable: true, is_usable: true,
    detail: {
      uuid: name, name, ip: `192.0.2.${10 + i}`, proxy: { type: 'traefik', status: 'running' }, detected_traefik_version: '3.6.1', sentinel_updated_at: iso(20_000),
      server_metadata: { os: 'Ubuntu 24.04 LTS', kernel: '6.8.0', cpus: ram / 4, memory_bytes: total, uptime_since: iso(41 * DAY) },
    },
    metrics: {
      online: true, minutes: 1440,
      current: {
        cpu_percent: cpu, memory_used_bytes: (mem / 100) * total, memory_total_bytes: total, disk_used_bytes: (disk / 100) * size * GB, disk_total_bytes: size * GB,
        disk_used_percent: disk, load1: load, network_rx_bytes_per_sec: cpu * 21_000, network_tx_bytes_per_sec: cpu * 64_000,
      },
      series: {
        cpu_percent: wave(cpu, cpu * 0.7, i),
        memory_used_bytes: wave(mem, 9, i + 2).map(([t, v]) => [t, (v / 100) * total]),
        disk_used_percent: wave(disk, 3, i + 4),
        load1: wave(load, load * 0.6, i + 1),
        network_rx_bytes_per_sec: wave(cpu * 21_000, cpu * 15_000, i + 3),
      },
    },
    cleanup: {
      docker_cleanup_frequency: '0 0 * * *', docker_cleanup_threshold: 80, force_docker_cleanup: false,
      delete_unused_volumes: false, delete_unused_networks: true, disable_application_image_retention: false,
    },
    cleanupRuns: [0, 1, 2].map((day) => {
      const at = iso(cleanup[0] + day * DAY);
      return { uuid: `c${i}-${day}`, status: 'success', message: day ? usage(disk - day, disk - day - 3) : cleanup[1], created_at: at, finished_at: at };
    }),
  };
}
const MIDNIGHT = 14.5 * HOUR;
const usage = (a: number, b: number) => `Disk usage before: ${a}%, Disk usage after: ${b}%.`;
const servers = [
  server(1, 'build-01', 71, 58, 64, 5.12, 16, 160, [3 * HOUR, usage(81, 62)]),
  server(2, 'db-01', 18, 74, 47, 0.86, 32, 320, [MIDNIGHT, usage(49, 46)]),
  server(3, 'web-01', 34, 61, 86, 1.42, 16, 160, [MIDNIGHT, usage(88, 84)]),
  server(4, 'web-02', 22, 49, 53, 0.73, 16, 160, [MIDNIGHT, usage(58, 52)]),
];

const uptime: State['uptime'] = {};
function resource(serverUuid: string, project: string, name: string, kind: ResourceView['kind'], type: string, up: number | undefined, status = 'running:healthy', env = 'production'): ResourceView {
  const uuid = `${name}-${env}`;
  if (up) uptime[uuid] = { since: NOW - up };
  return { key: `${serverUuid}:${uuid}`, uuid, name, kind, type, status, serverUuid, serverName: serverUuid, project, env };
}
const resources = [
  resource('build-01', 'Tools', 'gitea', 'service', 'service', undefined),
  resource('build-01', 'Tools', 'registry', 'service', 'service', undefined),
  resource('db-01', 'Shop', 'shop-postgres', 'database', 'postgresql', undefined),
  resource('db-01', 'Shop', 'shop-redis', 'database', 'redis', undefined),
  resource('db-01', 'Analytics', 'events-clickhouse', 'database', 'clickhouse', undefined),
  resource('web-01', 'Shop', 'shop-api', 'application', 'application', 2 * DAY + 4 * HOUR),
  resource('web-01', 'Shop', 'shop-web', 'application', 'application', 26 * MIN),
  resource('web-01', 'Shop', 'shop-worker', 'application', 'application', 3 * HOUR),
  resource('web-01', 'Blog', 'blog', 'application', 'application', 19 * DAY),
  resource('web-01', 'Analytics', 'umami', 'service', 'service', undefined),
  resource('web-02', 'Shop', 'shop-web', 'application', 'application', 5 * HOUR, 'running:healthy', 'staging'),
  resource('web-02', 'Docs', 'docs', 'application', 'application', 8 * DAY),
  resource('web-02', 'Tools', 'image-resizer', 'application', 'application', undefined, 'exited:unhealthy'),
  resource('web-02', 'Tools', 'uptime-kuma', 'service', 'service', undefined),
];
uptime['shop-worker-production'] = { since: NOW - 3 * HOUR, autoRestart: 'crash', restartCount: 2 };

const deployment = (name: string, server_name: string, status: string, ago: number, took: number, commit: string, commit_message: string, extra: Partial<Deployment> = { is_webhook: true }): Deployment => ({
  deployment_uuid: `${name}-${ago}`, application_uuid: `${name}-production`, application_name: name, server_name, status, commit, commit_message,
  created_at: iso(ago), updated_at: iso(ago - took), finished_at: took ? iso(ago - took) : null, ...extra,
});
const active = [
  deployment('docs', 'web-02', 'queued', MIN, 0, '5d0c7e19', 'Document the new webhook format'),
  deployment('shop-api', 'web-01', 'in_progress', 2 * MIN, 0, 'e41b9a02', 'Check stock before payment'),
];
const failed = [deployment('image-resizer', 'web-02', 'failed', 5 * HOUR, 3 * MIN, '77af01c3', 'Upgrade to Node 24')];
const recent = [
  ...active,
  deployment('shop-web', 'web-01', 'finished', 29 * MIN, 3 * MIN, 'b83d5f60', 'New product page'),
  ...failed,
  deployment('shop-web', 'web-02', 'finished', 5 * HOUR + 4 * MIN, 4 * MIN, 'b83d5f60', 'New product page'),
  deployment('shop-api', 'web-01', 'finished', 2 * DAY + 4 * HOUR + 2 * MIN, 2 * MIN, '0c96e2d4', 'Retry failed webhooks', {}),
  deployment('shop-api', 'web-01', 'finished', 2 * DAY + 5 * HOUR, MIN, '91f7ab35', 'Add order export', { rollback: true }),
  deployment('image-resizer', 'web-02', 'finished', 3 * DAY, 95_000, '3e08d7b1', 'Support AVIF', { is_api: true }),
  deployment('docs', 'web-02', 'finished', 8 * DAY + 50_000, 50_000, 'd2a46c8f', 'Fix broken links'),
  deployment('blog', 'web-01', 'finished', 19 * DAY + 70_000, 70_000, '64be9f27', 'Year in review'),
];

const event = (ago: number, source: string, name: string, resource_name: string, actor_name: string, description: string, extra: Partial<AuditEvent> = {}): AuditEvent => ({
  id: Math.round((100 * DAY - ago) / 1000), event: `${source}.${name}`, source, action: name.split('.')[1], level: 'info', actor_name, resource_name,
  resource_uuid: `${resource_name}-production`, description, created_at: iso(ago), ip_address: '198.51.100.7', ...extra,
});
const events = [
  event(MIN, 'webhook', 'deployment.queued', 'docs', 'GitHub', 'Push to main', { metadata: { branch: 'main', commit: '5d0c7e19' } }),
  event(2 * MIN, 'webhook', 'deployment.queued', 'shop-api', 'GitHub', 'Push to main'),
  event(11 * MIN, 'ui', 'application.updated', 'shop-api', 'Alex', 'Health check changed'),
  event(29 * MIN, 'webhook', 'deployment.queued', 'shop-web', 'GitHub', 'Push to main'),
  event(3 * HOUR, 'mcp', 'server.cleanup', 'build-01', 'Sam', 'Docker cleanup started', { actor_token_name: 'coolify-tui' }),
  event(5 * HOUR, 'webhook', 'deployment.failed', 'image-resizer', 'GitHub', 'Build failed', { level: 'error' }),
  event(6 * HOUR, 'ui', 'service.restarted', 'umami', 'Alex', 'Service restarted'),
  event(MIDNIGHT, 'scheduler', 'server.cleanup', 'web-01', 'system', 'Scheduled Docker cleanup'),
  event(2 * DAY, 'ui', 'environment.updated', 'shop-worker', 'Sam', 'Environment variable added'),
  event(3 * DAY, 'api', 'deployment.queued', 'image-resizer', 'CI', 'Deployment requested', { actor_token_name: 'ci' }),
];
const domains = [['shop-web', 'shop.example.com'], ['shop-api', 'api.shop.example.com'], ['blog', 'blog.example.com'], ['umami', 'stats.example.com']];
const serverDomains: ServerDomains = {
  server_uuid: 'web-01', domains: domains.map(([name, host]) => ({ resource_type: 'application', resource_uuid: `${name}-production`, resource_name: name, domains: [`https://${host}`] })),
};

function vuln(name: string, type: string, server_uuid: string, status: string, [critical, high, medium]: number[], images: [number, number], action: string, kev = 0): VulnResource {
  return {
    uuid: name, name, type, server_uuid, images: { update: images[0], total: images[1] },
    security: {
      status, action, any_exploited: kev > 0, exploited_count: kev, critical_count: critical, high_count: high, medium_count: medium, problem_count: critical + high + medium,
      checked_at: iso(4 * HOUR), actions: [],
    },
  };
}
const security = [
  vuln('umami', 'service', 'web-01', 'update_now', [3, 11, 24], [1, 2], 'Update the image to the latest version.', 1),
  vuln('gitea', 'service', 'build-01', 'update_now', [2, 7, 15], [1, 1], 'Update the image to the latest version.'),
  vuln('shop-api', 'application', 'web-01', 'update_now', [1, 6, 18], [1, 1], 'Rebuild without cache to get the patched base image.'),
  vuln('uptime-kuma', 'service', 'web-02', 'update_available', [0, 4, 12], [1, 1], 'Update the image when convenient.'),
  vuln('docs', 'application', 'web-02', 'update_available', [0, 2, 9], [1, 1], 'Rebuild without cache when convenient.'),
  vuln('shop-redis', 'database', 'db-01', 'no_fix', [0, 1, 6], [0, 1], 'No fixed version yet.'),
  vuln('shop-postgres', 'database', 'db-01', 'ok', [0, 0, 3], [0, 1], ''),
  vuln('blog', 'application', 'web-01', 'ok', [0, 0, 1], [0, 1], ''),
];

const updated = { deployments: NOW - 4000, history: NOW, servers: NOW, resources: NOW, meta: NOW, security: NOW };
const demo: Partial<State> = {
  connected: true, version: '4.1.0', team: { name: 'Acme' }, servers, resources, uptime, security, updated,
  activeDeployments: active, failedDeployments: failed, recentDeployments: recent,
};

// ---------- the interface, as text with ANSI colours ----------

async function capture(rows: number, keys: string) {
  const cfg = { name: 'default', baseUrl: 'https://coolify.example.com', apiKey: '', profiles: [{ name: 'default' }], servers: [] } as unknown as Config;
  const store = new Store({} as never, {} as never, cfg);
  (store as unknown as { set(p: Partial<State>): void }).set(demo);
  // What the screens ask for when they open.
  Object.assign(store, { serverDomains: async () => serverDomains, auditChanges: async () => events, refresh: async () => {} });
  let frame = '';
  const stdout = Object.assign(new PassThrough(), { columns: COLS, rows, isTTY: true });
  stdout.write = ((s: string) => {
    if (s.includes('COOLIFY')) frame = s;
    return true;
  }) as typeof stdout.write;
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const app = render(createElement(App, { store, cfg }), { stdout: stdout as never, stdin: stdin as never, debug: true, patchConsole: false, exitOnCtrlC: false });
  const settle = () => new Promise((r) => setTimeout(r, 150));
  await settle();
  for (const k of keys) {
    stdin.write(k);
    await settle();
  }
  app.unmount();
  return frame;
}

// ---------- ANSI to SVG ----------

const BG = '#0C0C0C', FG = '#CCCCCC', BAR = 34, PAD = 14, CW = 8.4, LH = 20;
const BASIC = ['#0C0C0C', '#E74856', '#4EC94E', '#E5C454', '#5B8DEF', '#C386F1', '#4CC9D9', '#CCCCCC'];
const SPARK = '▁▂▃▄▅▆▇█';
interface Style { fg?: string; bg?: string; bold?: boolean; dim?: boolean; inverse?: boolean }

function parse(line: string) {
  const cells: { ch: string; st: Style }[] = [];
  let st: Style = {};
  for (const part of line.split(/(\x1b\[[0-9;?]*[A-Za-z])/)) {
    const m = /^\x1b\[([0-9;]*)m$/.exec(part);
    if (!m) {
      if (!part.startsWith('\x1b')) for (const ch of part) cells.push({ ch, st });
      continue;
    }
    const c = m[1].split(';').map(Number);
    const rgb = c[1] === 2 ? `rgb(${c.slice(2, 5).join(',')})` : undefined;
    const [k] = c;
    if (k === 0) st = {};
    else if (k === 1) st = { ...st, bold: true };
    else if (k === 2) st = { ...st, dim: true };
    else if (k === 22) st = { ...st, bold: false, dim: false };
    else if (k === 7 || k === 27) st = { ...st, inverse: k === 7 };
    else if (k === 38) st = { ...st, fg: rgb };
    else if (k === 48) st = { ...st, bg: rgb };
    else if (k === 39) st = { ...st, fg: undefined };
    else if (k === 49) st = { ...st, bg: undefined };
    else if (k === 90) st = { ...st, fg: '#767676' };
    else if (k >= 30 && k <= 37) st = { ...st, fg: BASIC[k - 30] };
    else if (k >= 40 && k <= 47) st = { ...st, bg: BASIC[k - 40] };
    else throw new Error(`ANSI code not handled: ${m[1]}`);
  }
  return cells;
}

const n = (v: number) => +v.toFixed(2);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function svg(frame: string, label: string) {
  const lines = frame.replace(/\n$/, '').split('\n');
  const w = n(COLS * CW + 2 * PAD), h = BAR + 8 + lines.length * LH + 10;
  let body = '';
  lines.forEach((line, row) => {
    const y = BAR + 8 + row * LH;
    const cells = parse(line);
    for (let i = 0; i < cells.length; ) {
      const { st } = cells[i];
      let j = i;
      while (j < cells.length && cells[j].st === st) j++;
      const text = cells.slice(i, j).map((c) => c.ch).join('');
      const [fg, bg] = st.inverse ? [st.bg ?? BG, st.fg ?? FG] : [st.fg ?? FG, st.bg];
      const attrs = `fill="${fg}"${st.dim ? ' opacity=".6"' : ''}`;
      const x = (k: number) => n(PAD + (i + k) * CW);
      if (bg) body += `<path fill="${bg}" d="M${x(0)} ${y}h${n((j - i) * CW + 0.2)}v${LH}h-${n((j - i) * CW + 0.2)}z"/>\n`;
      // Lines and sparklines are drawn, not written: fonts leave gaps between them.
      for (const { 0: t, index } of text.matchAll(/─+/g)) body += `<path ${attrs} d="M${x(index)} ${y + LH / 2}h${n(t.length * CW)}v1h-${n(t.length * CW)}z"/>\n`;
      for (const { 0: t, index } of text.matchAll(/[▁▂▃▄▅▆▇█]+/g)) {
        const d = [...t].map((c, k) => { const v = ((SPARK.indexOf(c) + 1) / 8) * (LH - 5); return `M${x(index + k)} ${y + LH - 3}v-${n(v)}h${CW}v${n(v)}z`; });
        body += `<path ${attrs} d="${d.join('')}"/>\n`;
      }
      for (const { 0: t, index } of text.matchAll(/[^\s─▁▂▃▄▅▆▇█]+(?: [^\s─▁▂▃▄▅▆▇█]+)*/g)) {
        body += `<text x="${x(index)}" y="${y + 14.5}" ${attrs}${st.bold ? ' font-weight="700"' : ''} textLength="${n(t.length * CW)}" lengthAdjust="spacingAndGlyphs">${esc(t)}</text>\n`;
      }
      i = j;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}" font-family="ui-monospace,'Cascadia Mono',Menlo,Consolas,'DejaVu Sans Mono',monospace" font-size="14">
<rect width="${w}" height="${h}" rx="10" fill="${BG}"/>
<path fill="#1F1F1F" d="M0 ${BAR}V10a10 10 0 0 1 10-10H${w - 10}a10 10 0 0 1 10 10V${BAR}z"/>
<circle cx="20" cy="17" r="6" fill="#FF5F57"/><circle cx="40" cy="17" r="6" fill="#FEBC2E"/><circle cx="60" cy="17" r="6" fill="#28C840"/>
<text x="${w / 2}" y="22" text-anchor="middle" font-size="12.5" fill="${FG}" opacity=".7">coolify-tui</text>
${body}</svg>
`;
}

const SCREENS = [
  ['dashboard', 23, ''],
  ['servers', 32, '2jj'],
  ['resources', 27, '3'],
  ['deployments', 20, '4'],
  ['security', 19, '5'],
  ['activity', 27, '6'],
] as const;
for (const [name, rows, keys] of SCREENS) {
  writeFileSync(new URL(`../assets/screen-${name}.svg`, import.meta.url), svg(await capture(rows, keys), `coolify-tui, ${name} screen with sample data`));
  console.log(`assets/screen-${name}.svg`);
}
process.exit(0);
