import { describe, expect, it } from 'vitest';
import { cleanupSummary, computeAlerts } from '../../src/data/alerts.js';
import { demo, failed, NOW, resources, servers } from '../../scripts/sample-data.js';
import { state } from '../helpers/store.js';

const titles = (s: ReturnType<typeof state>, now = NOW) => computeAlerts(s, now).map((a) => `${a.level} ${a.title}: ${a.detail}`);
const withDisk = (pct: number) => ({ ...servers[0], metrics: { ...servers[0].metrics!, current: { ...servers[0].metrics!.current!, disk_used_percent: pct } } });

describe('computeAlerts', () => {
  it('nothing to say about a healthy team', () => expect(computeAlerts(state({ servers: [withDisk(79)], resources: [resources[0]] }), NOW)).toEqual([]));
  it('sorts the sample data worst first', () => {
    const levels = computeAlerts(state(demo), NOW).map((a) => a.level);
    expect(levels).toEqual(['error', 'error', 'warn', 'warn', 'warn', 'warn', 'info', 'info']);
  });
  it('disk: warning from 80%, error from 90%', () => {
    expect(computeAlerts(state({ servers: [withDisk(80)] }), NOW)[0]).toMatchObject({ level: 'warn', target: { kind: 'server', uuid: 'build-01' } });
    expect(computeAlerts(state({ servers: [withDisk(90)] }), NOW)[0].level).toBe('error');
    expect(titles(state({ servers: [{ ...withDisk(95), cleanupRuns: [] }] }))).toEqual(['error build-01: disk 95%']);
  });
  it('an unreachable server hides its old metrics', () => {
    expect(titles(state({ servers: [{ ...withDisk(99), is_reachable: false }] }))).toEqual(['error build-01: server unreachable']);
  });
  it('a cleanup that failed', () => {
    expect(titles(state({ servers: [{ ...withDisk(10), job: { state: 'failed', message: 'no space', at: NOW } }] }))).toEqual(['error build-01: cleanup failed: no space']);
  });
  it('resources: down is an error, unhealthy a warning', () => {
    const r = resources[0];
    expect(titles(state({ resources: [{ ...r, status: 'exited' }] }))).toEqual(['error gitea: exited']);
    expect(titles(state({ resources: [{ ...r, status: 'running:unhealthy' }] }))).toEqual(['warn gitea: running:unhealthy']);
  });
  it('crash restarts and failed deployments expire after a day', () => {
    const r = resources.find((x) => x.name === 'shop-worker')!;
    const s = state({ resources: [r], uptime: demo.uptime, failedDeployments: failed });
    expect(titles(s)).toEqual(['warn shop-worker: restarted by itself (crash) 3h ago', 'warn image-resizer: deployment failed 5h ago']);
    expect(titles(s, NOW + 86_400_000)).toEqual([]);
  });
  it('vulnerabilities: one line per exploited resource, one for the rest', () => {
    expect(titles(state({ security: demo.security }))).toEqual(['error umami: known exploited vulnerabilities (1)', 'warn 2 resources to update: image updates advised (3 critical)']);
    expect(titles(state({ security: [demo.security![1]] }))).toEqual(['warn 1 resource to update: image updates advised (2 critical)']);
  });
});

it('cleanupSummary', () => {
  expect(cleanupSummary('Disk usage before: 97%, Disk usage after: 60%.')).toBe('97%→60%');
  expect(cleanupSummary('Something else')).toBeUndefined();
  expect(cleanupSummary(null)).toBeUndefined();
});
