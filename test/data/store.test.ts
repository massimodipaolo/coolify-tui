import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../../src/config.js';
import { INTERVALS, Store, type ResourceView } from '../../src/data/store.js';
import { ToolError } from '../../src/mcp/client.js';
import { ALL_TOOLS, config } from '../helpers/store.js';

const NOW = Date.UTC(2026, 0, 15, 12);
const iso = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
type Answer = unknown | ((args: Record<string, unknown>) => unknown);

const server = { uuid: 's1', name: 'web-01', ip: '192.0.2.1', is_reachable: true, is_usable: true };
const dep = (id: string, app: string, status: string, minutesAgo: number, extra = {}) => ({
  deployment_uuid: id, application_uuid: app, application_name: app, server_name: 'web-01', status, created_at: iso(minutesAgo), updated_at: iso(minutesAgo), finished_at: status === 'finished' ? iso(minutesAgo) : null, ...extra,
});

/** What REST and MCP answer; each test changes what it needs. An Error is thrown. */
let rest: Record<string, Answer>;
let tools: Record<string, Answer>;
let restCalls: string[];
let toolCalls: { name: string; args: Record<string, unknown> }[];

const answer = (a: Answer, args: Record<string, unknown> = {}) => {
  const v = typeof a === 'function' ? a(args) : a;
  if (v instanceof Error) throw v;
  return v;
};
function open(cfg: Partial<Config> = {}) {
  const get = async (path: string, query?: Record<string, unknown>) => {
    restCalls.push(path);
    if (!(path in rest)) throw new Error(`REST ${path}: 404 Not found.`);
    return answer(rest[path], query);
  };
  const data = async (name: string, args: Record<string, unknown> = {}) => {
    toolCalls.push({ name, args });
    if (!(name in tools)) throw new ToolError(name, `${name} unavailable`);
    return answer(tools[name], args);
  };
  const mcp = {
    tools: ALL_TOOLS,
    connect: vi.fn(async () => { if (tools.connect instanceof Error) throw tools.connect; }),
    data,
    all: data,
    call: async (name: string, args: Record<string, unknown> = {}) => {
      const v = await data(name, args);
      return v && typeof v === 'object' && '_pagination' in v ? v : { data: v };
    },
  };
  return new Store(mcp as never, { get, text: get } as never, config(cfg));
}
const called = (name: string) => toolCalls.filter((c) => c.name === name).map((c) => c.args);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  restCalls = [];
  toolCalls = [];
  rest = {
    '/version': '"4.1.0"\n', '/teams/current': { id: 1, name: 'Acme', smtp_password: 'secret' }, '/deployments': [],
    '/servers': [server],
    '/servers/s1': { ...server, proxy: { type: 'TRAEFIK', status: 'running', last_applied_settings: 'secret' }, settings: { is_metrics_enabled: true, sentinel_token: 'secret' }, server_metadata: { os: 'Ubuntu' } },
    '/servers/s1/docker-cleanup': { docker_cleanup_threshold: 80 },
    '/servers/s1/docker-cleanup/executions': [{ uuid: 'c1', status: 'success', message: 'ok', created_at: iso(60), finished_at: iso(60) }],
    '/servers/s1/resources': [
      { id: 11, uuid: 'app', name: 'shop', type: 'application', status: 'running:healthy' },
      { id: 12, uuid: 'db', name: 'pg', type: 'standalone-postgresql', status: 'running' },
      { id: 13, uuid: 'svc', name: 'umami', type: 'service', status: '' },
    ],
    '/applications': [{ uuid: 'app', name: 'shop', status: '', environment_id: 5, fqdn: 'https://shop.example.com', restart_count: 0 }],
    '/services': [{ uuid: 'svc', name: 'umami', environment_id: 6 }],
    '/databases': [{ uuid: 'db', name: 'pg', environment_id: 5, database_type: 'standalone-postgresql' }],
    '/projects': [{ uuid: 'p1', name: 'Shop' }, { uuid: 'gone', name: 'Gone' }],
    '/projects/p1': { uuid: 'p1', name: 'Shop', environments: [{ id: 5, name: 'production' }] },
    '/vulnerabilities': { resources: [{ uuid: 'app', name: 'shop', type: 'application', security: { status: 'update_now', actions: [{ type: 'a', sentence: 'Update.' }] } }, { uuid: 'x', name: 'x', type: 'service' }] },
  };
  tools = {
    get_server_metrics: { online: true, minutes: 1440, current: null, series: {} },
    list_deployments: ({ status }: Record<string, unknown>) => (status === 'failed' ? [] : [dep('d1', 'app', 'finished', 90)]),
  };
});
afterEach(() => void vi.useRealTimers());

describe('loading', () => {
  it('fills every part, reading through REST what REST has', async () => {
    const store = open();
    await store.refreshAll();
    const s = store.getState();
    expect(s).toMatchObject({ connected: true, version: '4.1.0', team: { name: 'Acme' }, errors: {} });
    expect(s.resources.map((r) => [r.name, r.kind, r.type, r.status, r.project, r.env])).toEqual([
      ['umami', 'service', 'service', '?', '?', ''], // its environment (6) is in no project
      ['pg', 'database', 'postgresql', 'running', 'Shop', 'production'],
      ['shop', 'application', 'application', 'running:healthy', 'Shop', 'production'],
    ]);
    expect(s.resources[2].fqdn).toBe('https://shop.example.com');
    expect(s.servers[0]).toMatchObject({ detail: { proxy: { type: 'traefik', status: 'running' } }, cleanup: { docker_cleanup_threshold: 80 }, cleanupRuns: [{ uuid: 'c1' }] });
    expect(s.security.map((v) => v.security.status)).toEqual(['update_now', 'not_checked']);
    expect(Object.values(s.loading)).not.toContain(true);
    expect(new Set(toolCalls.map((c) => c.name))).toEqual(new Set(['get_server_metrics', 'list_deployments'])); // Coolify audits each one
  });
  it('drops the secrets of servers and teams', async () => {
    const store = open();
    await store.refreshAll();
    expect(JSON.stringify(store.getState())).not.toContain('secret');
  });
  it('shows only the servers asked for, by name, uuid or IP', async () => {
    rest['/servers'] = [server, { ...server, uuid: 's2', name: 'web-02', ip: '192.0.2.2' }, { ...server, uuid: 's3', name: 'web-03', ip: '192.0.2.3' }];
    const store = open({ servers: ['web-01', '192.0.2.3'] });
    await store.refresh('servers');
    expect(store.getState().servers.map((s) => s.name)).toEqual(['web-01', 'web-03']);
  });
  it('a part that fails keeps its error and its old data, and recovers', async () => {
    const store = open();
    await store.refreshAll();
    const good = rest['/vulnerabilities'];
    rest['/vulnerabilities'] = new Error('REST: 500 oops');
    await store.refresh('security');
    expect(store.getState()).toMatchObject({ errors: { security: 'get_vulnerabilities unavailable' }, loading: { security: false } });
    expect(store.getState().security).toHaveLength(2);
    rest['/vulnerabilities'] = good;
    await store.refresh('security');
    expect(store.getState().errors.security).toBeUndefined();
  });
  it('explains missing metrics', async () => {
    tools.get_server_metrics = new Error('Sentinel metrics are not enabled');
    const store = open();
    await store.refresh('servers');
    expect(store.getState().servers[0].metricsError).toBe('metrics off');
    tools.get_server_metrics = new Error('timeout');
    await store.refresh('servers');
    expect(store.getState().servers[0].metricsError).toBe('timeout');
  });
  it('reads the cleanup settings every 5 minutes only, and keeps them in between', async () => {
    const store = open();
    const reads = () => restCalls.filter((c) => c.endsWith('/docker-cleanup')).length;
    await store.refresh('servers');
    await store.refresh('servers');
    expect(reads()).toBe(1);
    expect(store.getState().servers[0].cleanup).toEqual({ docker_cleanup_threshold: 80 });
    vi.setSystemTime(NOW + 301_000);
    await store.refresh('servers');
    expect(reads()).toBe(2);
  });
  it('does not load the same part twice at once', async () => {
    const store = open();
    await store.connect();
    await Promise.all([store.refresh('security'), store.refresh('security')]);
    expect(restCalls.filter((c) => c === '/vulnerabilities')).toHaveLength(1);
  });
  it('a failed connection is reported, and tried again', async () => {
    tools.connect = new Error('refused');
    const store = open();
    await expect(store.refreshAll()).rejects.toThrow('refused');
    expect(store.getState()).toMatchObject({ connected: false, connectError: 'refused' });
    await store.refresh('servers');
    expect(store.getState().servers).toEqual([]);
    delete tools.connect;
    await store.refresh('servers');
    expect(store.getState()).toMatchObject({ connected: true, connectError: undefined, servers: [{ name: 'web-01' }] });
  });
});

describe('when REST does not answer', () => {
  beforeEach(() => {
    Object.assign(tools, {
      get_infrastructure_overview: { coolify_version: '4.0.9' }, get_current_team: { name: 'Via MCP' }, list_servers: [server], get_server: server,
      docker_cleanup: ({ action }: Record<string, unknown>) => (action === 'get' ? { docker_cleanup_threshold: 70 } : []),
      get_server_resources: { resources: [{ uuid: 'app', name: 'shop', type: 'application', status: 'running' }] },
      list_applications: [{ uuid: 'app', name: 'shop', project_name: 'Shop', environment_name: 'production' }], list_services: [], list_databases: [],
      get_vulnerabilities: { resources: [] },
    });
  });
  const block = (message: string) => { for (const k of Object.keys(rest)) rest[k] = new Error(message); };

  it('everything comes from MCP', async () => {
    block('REST: 403 API is disabled');
    const store = open();
    await store.refreshAll();
    expect(store.getState()).toMatchObject({ version: '4.0.9', team: { name: 'Via MCP' }, errors: {}, resources: [{ name: 'shop', project: 'Shop', env: 'production' }], servers: [{ cleanup: { docker_cleanup_threshold: 70 } }] });
  });
  it.each([['REST: 403 off', 600_000], ['REST: 429 Too Many Attempts.', 60_000], ['REST: 500 oops', 0]])('after "%s" it leaves REST alone for %d ms', async (message, pause) => {
    const store = open();
    await store.connect();
    block(message);
    await store.refresh('security');
    const tries = () => restCalls.filter((c) => c === '/vulnerabilities').length;
    expect(tries()).toBe(1);
    vi.setSystemTime(NOW + pause - 1);
    await store.refresh('security');
    expect(tries()).toBe(pause ? 1 : 2);
    vi.setSystemTime(NOW + pause);
    await store.refresh('security');
    expect(tries()).toBe(pause ? 2 : 3);
  });
});

describe('deployments and uptime', () => {
  it('match the numeric application ids of REST to uuids, and drop the logs', async () => {
    rest['/deployments'] = [{ ...dep('d9', '', 'queued', 1), application_uuid: undefined, application_id: 11, logs: 'long' }];
    const store = open();
    await store.connect();
    await store.refresh('deployments');
    expect(store.getState().activeDeployments[0].application_uuid).toBe('');
    await store.refresh('resources');
    expect(store.getState().activeDeployments[0].application_uuid).toBe('app');
    expect(store.getState().activeDeployments[0]).not.toHaveProperty('logs');
  });
  it('a deployment that starts or ends reloads the history', async () => {
    const store = open();
    await store.refreshAll();
    const before = called('list_deployments').length;
    await store.refresh('deployments');
    expect(called('list_deployments')).toHaveLength(before);
    rest['/deployments'] = [{ ...dep('d2', '', 'in_progress', 0), application_id: 11 }];
    await store.refresh('deployments');
    expect(called('list_deployments')).toHaveLength(before + 2);
  });
  it('uptime counts from the last finished deployment, or from a later automatic restart', async () => {
    const store = open();
    await store.refreshAll();
    expect(store.getState().uptime.app).toEqual({ since: NOW - 90 * 60_000, restartCount: 0 });
    rest['/applications'] = [{ uuid: 'app', name: 'shop', environment_id: 5, last_restart_at: iso(30), last_restart_type: 'crash', restart_count: 3 }];
    await store.refresh('meta');
    expect(store.getState().uptime.app).toEqual({ since: NOW - 30 * 60_000, autoRestart: 'crash', restartCount: 3 });
    rest['/applications'] = [{ uuid: 'app', name: 'shop', environment_id: 5, last_restart_at: iso(120), last_restart_type: 'crash', restart_count: 3 }];
    await store.refresh('meta');
    expect(store.getState().uptime.app.autoRestart).toBeUndefined();
  });
  it('looks further back, once, for apps not deployed lately', async () => {
    tools.list_deployments = ({ status, page = 1 }: Record<string, unknown>) =>
      status === 'failed' ? [] : { data: page === 3 ? [dep('old', 'app', 'finished', 5000)] : [dep(`p${page}`, 'other', 'finished', 10)], _pagination: { total_pages: 12 } };
    const store = open();
    await store.refreshAll();
    expect(store.getState().uptime.app.since).toBe(NOW - 5000 * 60_000);
    expect(called('list_deployments').map((a) => a.page).filter(Boolean)).toEqual([2, 3, 4, 5, 6]); // found in the first group
    await store.refresh('history');
    expect(called('list_deployments').filter((a) => a.page)).toHaveLength(5);
  });
});

describe('permissions', () => {
  const all = (s: Store) => [s.canControl, s.canDeploy, s.canCleanup, s.canCancel, s.canProxy, s.canLogs];
  it('none before connecting, then what the token allows', async () => {
    const store = open();
    expect(all(store)).toEqual([false, false, false, false, false, false]);
    await store.connect();
    expect(all(store)).toEqual([true, true, true, true, true, true]);
  });
  it('read-only leaves only the logs', async () => {
    const store = open({ readonly: true });
    await store.connect();
    expect(all(store)).toEqual([false, false, false, false, false, true]);
  });
});

describe('actions', () => {
  const app = { key: 's1:app', uuid: 'app', name: 'shop', kind: 'application' } as ResourceView;
  const db = { key: 's1:db', uuid: 'db', name: 'pg', kind: 'database' } as ResourceView;

  it('stop is confirmed to Coolify, restart is not', async () => {
    tools.control = 'ok';
    const store = open();
    await store.control([app], 'stop');
    expect(store.getState()).toMatchObject({ actions: { 's1:app': { state: 'ok', message: 'stop queued' } }, message: { text: 'Stop queued for shop.', level: 'ok' } });
    await store.restart([app, db]);
    expect(store.getState().message!.text).toBe('Restart queued for 2 resources.');
    expect(called('control')).toEqual([
      { resource: 'application', action: 'stop', uuid: 'app', confirm: true }, { resource: 'application', action: 'restart', uuid: 'app' }, { resource: 'database', action: 'restart', uuid: 'db' },
    ]);
  });
  it('says which ones failed', async () => {
    tools.control = ({ uuid }: Record<string, unknown>) => (uuid === 'db' ? new ToolError('control', 'Missing permission') : 'ok');
    const store = open();
    await store.restart([app, db]);
    expect(store.getState()).toMatchObject({ actions: { 's1:app': { state: 'ok' }, 's1:db': { state: 'error', message: 'Missing permission' } }, message: { level: 'warn', text: 'restart queued for 1/2; see the errors in the list.' } });
  });
  it('refreshes what an action changes', async () => {
    tools.control = 'ok';
    const store = open();
    const refresh = vi.spyOn(store, 'refresh').mockResolvedValue();
    await store.restart([app]);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(refresh.mock.calls.flat()).toEqual(['deployments', 'resources', 'resources']);
  });
  it('deploy, cancel and proxy restart report success and failure', async () => {
    const store = open();
    const d = dep('d9', 'app', 'queued', 1, { application_name: 'shop' }) as never;
    const text = () => `${store.getState().message!.level}: ${store.getState().message!.text}`;
    await store.deploy(app);
    expect(text()).toBe('error: Deploy of shop failed: deploy unavailable');
    await store.cancelDeployment(d);
    expect(text()).toBe('error: Cancel failed: cancel_deployment unavailable');
    await store.restartProxy(server as never);
    expect(text()).toBe('error: Proxy restart on web-01 failed: manage_proxy unavailable');
    Object.assign(tools, { deploy: 1, cancel_deployment: 1, manage_proxy: 1 });
    await store.deploy(app, true);
    expect(text()).toBe('ok: Deployment of shop queued (force rebuild).');
    expect(called('deploy').at(-1)).toEqual({ uuid: 'app', force: true });
    await store.cancelDeployment(d);
    expect(called('cancel_deployment').at(-1)).toEqual({ uuid: 'd9' });
    await store.restartProxy(server as never);
    expect(called('manage_proxy').at(-1)).toEqual({ action: 'restart', uuid: 's1', confirm: true });
  });

  describe('cleanup', () => {
    const runs = '/servers/s1/docker-cleanup/executions';
    const start = async () => {
      const store = open();
      await store.refresh('servers');
      return { store, done: store.cleanup('s1') };
    };
    it('follows the job until it ends', async () => {
      tools.docker_cleanup = 'started';
      const { store, done } = await start();
      await vi.advanceTimersByTimeAsync(5000);
      expect(store.getState().servers[0].job).toMatchObject({ state: 'running', message: 'running…' }); // still the old run
      rest[runs] = [{ uuid: 'c2', status: 'running', created_at: iso(0) }];
      await vi.advanceTimersByTimeAsync(5000);
      expect(store.getState().servers[0].job).toBeDefined();
      rest[runs] = [{ uuid: 'c2', status: 'success', message: 'Disk usage before: 90%, Disk usage after: 60%.', finished_at: iso(0) }];
      await vi.advanceTimersByTimeAsync(5000);
      await done;
      expect(store.getState()).toMatchObject({ message: { level: 'ok', text: expect.stringContaining('after: 60%') }, servers: [{ job: undefined, cleanupRuns: [{ uuid: 'c2' }] }] });
      expect(called('docker_cleanup')).toEqual([{ action: 'run', uuid: 's1', confirm: true }]);
    });
    it('gives up after 5 minutes', async () => {
      tools.docker_cleanup = 'started';
      const { store, done } = await start();
      await vi.advanceTimersByTimeAsync(300_000);
      await done;
      expect(store.getState().servers[0].job?.message).toBe('still running, check later');
    });
    it('says why it did not start', async () => {
      const { store, done } = await start();
      await done;
      expect(store.getState()).toMatchObject({ servers: [{ job: { state: 'failed', message: 'docker_cleanup unavailable' } }], message: { level: 'error' } });
      await expect(store.cleanup('unknown')).resolves.toBeUndefined();
    });
  });
});

describe('details read on demand', () => {
  it('vulnerabilities, through REST or MCP', async () => {
    rest['/applications/app/vulnerabilities'] = (q: unknown) => q;
    const store = open();
    expect(await store.vulnDetail({ uuid: 'app', type: 'application' }, { severity: 'critical' })).toEqual({ page: 1, per_page: 200, state: undefined, severity: 'critical', search: undefined });
    tools.get_vulnerabilities = 'mcp';
    expect(await store.vulnDetail({ uuid: 'pg', type: 'database' }, { page: 2 })).toBe('mcp');
    expect(called('get_vulnerabilities')).toEqual([{ action: 'resource', resource: 'database', uuid: 'pg', data: { page: 2, per_page: 200 } }]);
  });
  it('audit changes: every source, newest first, without the MCP reads; a source that fails is left out', async () => {
    rest['/audit-events'] = ({ source }: Record<string, unknown>) =>
      source === 'api' ? new Error('500') : { data: source === 'ui' ? [{ id: 1, event: 'a' }] : source === 'mcp' ? [{ id: 3, event: 'mcp.tool.called' }, { id: 2, event: 'b' }] : [] };
    expect((await open().auditChanges('x')).map((e) => e.id)).toEqual([2, 1]);
  });
  it('resources: one call, or three for a service', async () => {
    Object.assign(tools, { get_application: { name: 'a' }, get_database: { name: 'd' }, get_service: { name: 's' }, list_service_applications: { applications: [{ uuid: 'c1' }] }, list_service_databases: {} });
    const store = open();
    expect(await store.resourceDetail({ kind: 'application', uuid: 'a' })).toEqual({ kind: 'application', app: { name: 'a' } });
    expect(await store.resourceDetail({ kind: 'database', uuid: 'd' })).toEqual({ kind: 'database', db: { name: 'd' } });
    expect(await store.resourceDetail({ kind: 'service', uuid: 's' })).toEqual({ kind: 'service', service: { name: 's' }, apps: [{ uuid: 'c1' }], dbs: [] });
  });
  it('logs, deployments and domains', async () => {
    Object.assign(tools, { get_logs: { logs: 'line' }, get_deployment: 'dep', get_server_domains: 'domains' });
    const store = open();
    expect(await store.logs({ resource: 'service_application', uuid: 'c1', parentUuid: 'svc', label: '' }, 50)).toBe('line');
    expect(called('get_logs')).toEqual([{ resource: 'service_application', uuid: 'c1', parent_uuid: 'svc', lines: 50, show_timestamps: true }]);
    tools.get_logs = {};
    expect(await store.logs({ resource: 'application', uuid: 'a', label: '' })).toBe('');
    expect(await store.deployment('d1')).toBe('dep');
    expect(await store.serverDomains('s1')).toBe('domains');
    await store.appDeployments('app');
    expect(called('list_deployments')).toEqual([{ application_uuid: 'app', per_page: 15 }]);
  });
});

it('start refreshes on its intervals until stop', async () => {
  const store = open();
  const heard = vi.fn();
  store.subscribe(heard);
  store.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(store.getState().resources).toHaveLength(3);
  expect(heard).toHaveBeenCalled();
  const reads = () => restCalls.filter((c) => c === '/vulnerabilities').length;
  expect(reads()).toBe(1);
  await vi.advanceTimersByTimeAsync(2 * INTERVALS.security);
  expect(reads()).toBe(3);
  store.stop();
  heard.mockClear();
  await vi.advanceTimersByTimeAsync(2 * INTERVALS.security);
  expect(reads()).toBe(3);
  expect(heard).not.toHaveBeenCalled();
});
