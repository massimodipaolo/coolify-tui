import { vi } from 'vitest';
import type { Config } from '../../src/config.js';
import { Store, type State } from '../../src/data/store.js';
import { active, demo, events, failed, serverDomains } from '../../scripts/sample-data.js';

export function config(patch: Partial<Config> = {}): Config {
  const profile = { name: 'default', baseUrl: 'https://coolify.example.com', apiKey: 'key', servers: [], readonly: false };
  return { ...profile, profiles: [profile], once: false, json: false, check: false, ...patch };
}

export const setState = (store: Store, patch: Partial<State>) => (store as unknown as { set(p: Partial<State>): void }).set(patch);

/** The state right after start, with `patch` on top. */
export const state = (patch: Partial<State> = {}): State => ({ ...new Store({} as never, {} as never, config()).getState(), ...patch });

/** The sample data with every permission. */
export const ALL_TOOLS = new Set(['control', 'deploy', 'docker_cleanup', 'cancel_deployment', 'manage_proxy', 'get_logs']);

const finding = (i: number, severity: string, extra = {}) => ({
  id: `id-${i}`, display_id: `CVE-2026-000${i}`, severity, package: `lib${i}`, version: '1.0', fixed_in: null, kev: false, epss: 0.1 * i, title: `Finding ${i}`, ...extra,
});

/** A store filled with the sample data; what would call Coolify is a mock. */
export function demoStore(cfg = config(), patch: Partial<State> = {}) {
  const store = new Store({} as never, {} as never, cfg);
  setState(store, { ...demo, tools: ALL_TOOLS, ...patch });
  const calls = {
    refresh: vi.fn(async () => {}),
    serverDomains: vi.fn(async () => serverDomains),
    auditChanges: vi.fn(async () => events),
    auditEvents: vi.fn(async () => ({ data: events.slice(0, 2), total: 150, current_page: 1, last_page: 2, per_page: 100 })),
    appDeployments: vi.fn(async () => [...active, ...failed]),
    deployment: vi.fn(async () => ({
      ...active[1], deployment_url: '/project/x/deployment/y', force_rebuild: true,
      log_summary: { available: true, lines: 60, truncated: true, text: Array.from({ length: 60 }, (_, i) => `build step ${i + 1}`).join('\n') },
    })),
    logs: vi.fn(async () => ['2026-01-15T14:00:01.5Z listening on :3000', '2026-01-15T14:00:02Z WARN slow query', '2026-01-15T14:00:03Z ERROR boom'].join('\n')),
    vulnDetail: vi.fn(async () => ({
      uuid: 'umami', type: 'service', security: demo.security![0].security,
      images: [{ image_ref: 'umami:2', scan_status: 'completed', scanned_at: '2026-01-15T10:00:00Z' }],
      findings: [finding(1, 'critical', { kev: true, fixed_in: '1.1' }), finding(2, 'high'), finding(3, 'medium')],
      pagination: { page: 1, per_page: 200, total: 250 },
    })),
    resourceDetail: vi.fn(async (r: { kind: string; uuid: string }) =>
      r.kind === 'application'
        ? { kind: 'application', app: { uuid: r.uuid, name: 'app', status: 'running:healthy', fqdn: 'https://api.shop.example.com', git_repository: 'acme/shop', git_branch: 'main', build_pack: 'nixpacks', ports_exposes: '3000', health_check_enabled: true, health_check_path: '/healthz', limits_memory: '512M', limits_cpus: '0', restart_count: 2, last_restart_at: '2026-01-15T11:32:10Z', last_restart_type: 'crash' } }
        : r.kind === 'database'
          ? { kind: 'database', db: { uuid: r.uuid, name: 'db', status: 'running:healthy', image: 'postgres:17', database_type: 'standalone-postgresql', is_public: true, public_port: 5433 } }
          : { kind: 'service', service: { uuid: r.uuid, name: 'svc', status: 'running:healthy' }, apps: [{ uuid: 'c1', name: 'web', status: 'running:healthy', image: 'umami:2' }], dbs: [{ uuid: 'c2', name: 'pg', status: 'running:healthy', image: 'postgres:16' }] },
    ),
    control: vi.fn(async () => {}),
    restart: vi.fn(async () => {}),
    deploy: vi.fn(async () => {}),
    cleanup: vi.fn(async () => {}),
    restartProxy: vi.fn(async () => {}),
    cancelDeployment: vi.fn(async () => {}),
  };
  Object.assign(store, calls);
  return { store, calls };
}
