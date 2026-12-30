import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkResult, printCheck, printJson, printSnapshot, snapshotJson } from '../src/snapshot.js';
import { demo, NOW, servers } from '../scripts/sample-data.js';
import { config, state } from './helpers/store.js';

let out: string;
beforeEach(() => {
  out = '';
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  vi.spyOn(console, 'log').mockImplementation((m) => void (out += m + '\n'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('--json', () => {
  const json = () => snapshotJson(state(demo), config(), NOW);
  it('keeps its documented shape', () => {
    const j = json();
    expect(Object.keys(j)).toEqual(['schema', 'generated_at', 'profile', 'url', 'version', 'team', 'errors', 'servers', 'resources', 'deployments', 'security', 'alerts']);
    expect(j).toMatchObject({ schema: 1, generated_at: '2026-01-15T14:32:10.000Z', profile: 'default', team: 'Acme', errors: {} });
    expect(Object.keys(j.servers[0])).toEqual(['uuid', 'name', 'ip', 'reachable', 'usable', 'proxy', 'metrics', 'metrics_error', 'cleanup', 'last_cleanup']);
    expect(Object.keys(j.resources[0])).toEqual([
      'uuid', 'name', 'kind', 'type', 'status', 'running', 'server_uuid', 'server', 'project', 'environment', 'domains', 'up_since', 'uptime_seconds', 'auto_restart', 'restart_count',
    ]);
  });
  it('works out the values scripts need', () => {
    const j = json();
    expect(j.servers.find((s) => s.name === 'web-01')).toMatchObject({ proxy: { type: 'traefik', status: 'running' }, metrics: { disk_percent: 86 }, cleanup: { threshold_percent: 80, keeps_rollback_images: true }, last_cleanup: { status: 'success' } });
    expect(j.resources.find((r) => r.name === 'shop-worker')).toMatchObject({ running: true, uptime_seconds: 3 * 3600, auto_restart: 'crash', restart_count: 2 });
    expect(j.resources.find((r) => r.name === 'image-resizer')).toMatchObject({ running: false, up_since: null, uptime_seconds: null });
    expect(j.deployments.active.map((d) => d.status)).toEqual(['queued', 'in_progress']);
    expect(j.deployments.failed_24h).toHaveLength(1);
    expect(j.security.map((v) => v.status)).not.toContain('ok');
    expect(j.security[0]).toMatchObject({ name: 'umami', server: 'web-01', any_exploited: true, critical: 3 });
  });
  it('uses null, not missing fields, for what is unknown', () => {
    const bare = { uuid: 's', name: 's', ip: '192.0.2.1', is_reachable: false, is_usable: false, cleanupRuns: [], metricsError: 'metrics off' };
    expect(snapshotJson(state({ servers: [bare] }), config(), NOW)).toMatchObject({ version: null, team: null, servers: [{ proxy: null, metrics: null, metrics_error: 'metrics off', cleanup: null, last_cleanup: null }] });
  });
  it('never holds the API key', () => {
    printJson(state(demo), config({ apiKey: 'very-secret' }));
    expect(JSON.parse(out).schema).toBe(1);
    expect(out).not.toContain('very-secret');
  });
});

describe('--check', () => {
  it.each([
    ['nothing wrong', {}, 0, 'OK'],
    ['only deployments running', { activeDeployments: demo.activeDeployments }, 0, 'OK'],
    ['warnings', { failedDeployments: demo.failedDeployments }, 1, 'WARNING'],
    ['a part that could not load', { errors: { security: 'timeout' } }, 1, 'WARNING'],
    ['errors', demo, 2, 'CRITICAL'],
    ['Coolify unreachable', { ...demo, connectError: 'refused' }, 3, 'UNKNOWN'],
  ])('%s', (_, patch, code, status) => expect(checkResult(state(patch), NOW)).toMatchObject({ code, status }));
  it('prints one line per problem, then the summary, and returns the exit code', () => {
    expect(printCheck(state({ failedDeployments: demo.failedDeployments, errors: { security: 'timeout' } }))).toBe(1);
    expect(out.trim().split('\n')).toEqual([
      'WARN  image-resizer — deployment failed 5h ago (web-02)',
      'WARN  could not load security: timeout',
      'WARNING: 0 error(s), 2 warning(s) · 0 servers, 0 resources · Coolify ? (?)',
    ]);
  });
});

it('--once prints every section', () => {
  const down = { ...servers[0], name: 'old-01', is_reachable: false, metrics: undefined, metricsError: 'metrics off', cleanupRuns: [] };
  printSnapshot(state({ ...demo, profile: 'staging', servers: [...servers, down], errors: { security: 'timeout' } }));
  expect(out).toContain('Coolify 4.1.0 · Acme · profile staging');
  expect(out).toContain('Servers 4/5 up · Resources 14: 13 running, 1 down');
  expect(out).toContain('! security: timeout');
  expect(out).toMatch(/old-01 .* off .*UNREACHABLE/);
  expect(out).toContain('NEEDS ATTENTION (9)');
  expect(out).toMatch(/shop-worker .* 3h 0m ↻/);
});
