import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as f from '../src/format.js';

const NOW = Date.UTC(2026, 0, 15, 14, 32, 10);
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
afterEach(() => void vi.useRealTimers());

describe('times', () => {
  it.each([
    ['2026-01-15T14:32:10Z', NOW],
    ['2026-01-15 14:32:10', NOW], // Coolify's format without a zone is UTC
    ['2026-01-15T15:32:10+01:00', NOW],
    ['2026-01-15T14:32:10.000000Z', NOW],
  ])('ts reads %s', (s, t) => expect(f.ts(s)).toBe(t));
  it('ts of nothing is NaN', () => {
    expect(f.ts(null)).toBeNaN();
    expect(f.ts('')).toBeNaN();
  });
  it.each([
    [59_000, '0m'], [61 * 60_000, '1h 1m'], [49 * 3_600_000, '2d 1h'], [-1, '—'], [NaN, '—'],
  ])('dur(%d) is %s', (ms, s) => expect(f.dur(ms)).toBe(s));
  it.each([
    [5_000, '5s ago'], [120_000, '2m ago'], [7_200_000, '2h ago'], [3 * 86_400_000, '3d ago'], [-5_000, '0s ago'],
  ])('ago %d ms is %s', (ms, s) => expect(f.ago(NOW - ms)).toBe(s));
  it('ago of nothing is never', () => expect(f.ago(undefined)).toBe('never'));
  it('when shows the date only for other days', () => {
    expect(f.when(NOW - 3_600_000)).toBe('13:32');
    expect(f.when(NOW - 86_400_000)).toBe('14/01 14:32');
    expect(f.when(NaN)).toBe('?');
  });
  it('clock', () => expect(f.clock(NOW)).toBe('14:32:10'));
});

describe('text and numbers', () => {
  it('fit gives exactly the width asked', () => {
    expect(f.fit('abc', 5)).toBe('abc  ');
    expect(f.fit('abc', 5, 'right')).toBe('  abc');
    expect(f.fit('abcdef', 4)).toBe('abc…');
    expect(f.fit('abc', 0)).toBe('');
    expect([...f.fit('😀😀😀', 2)]).toEqual(['😀', '…']); // never cuts a character in half
  });
  it.each([
    [undefined, '—'], [12, '12 B'], [1500, '2 kB'], [2.4e6, '2 MB'], [1.25e9, '1.3 GB'], [2.5e10, '25 GB'], [3.2e12, '3.2 TB'],
  ])('bytes(%s) is %s', (b, s) => expect(f.bytes(b)).toBe(s));
  it('rate', () => {
    expect(f.rate(undefined)).toBe('—');
    expect(f.rate(1000)).toBe('1 kB/s');
  });
  it('resample averages into buckets and leaves short series alone', () => {
    const series = [1, 3, 5, 7].map((v, i): [number, number] => [i, v]);
    expect(f.resample(series, 2)).toEqual([2, 6]);
    expect(f.resample(series, 10)).toEqual([1, 3, 5, 7]);
    expect(f.resample(undefined, 5)).toEqual([]);
  });
  it('spark is as wide as asked and stays in range', () => {
    expect(f.spark([0, 50, 100], 5, 100)).toBe('  ▁▅█');
    expect(f.spark([500, -5], 2, 100)).toBe('█▁');
    expect(f.spark([1], 0)).toBe('');
  });
  it('shortSha and domains', () => {
    expect(f.shortSha('a1b2c3d4e5f6')).toBe('a1b2c3d');
    expect(f.shortSha('HEAD')).toBe('HEAD');
    expect(f.shortSha(null)).toBe('');
    expect(f.domains('https://a.example.com, https://b.example.com,')).toEqual(['https://a.example.com', 'https://b.example.com']);
    expect(f.domains(null)).toEqual([]);
  });
});

describe('colours', () => {
  it.each([[undefined, 'gray'], [74, 'green'], [75, 'yellow'], [90, 'red']] as const)('pctColor(%s) is %s', (p, c) => expect(f.pctColor(p)).toBe(c));
  it.each([
    ['running:healthy', 'green'], ['running:unhealthy', 'yellow'], ['exited:unhealthy', 'red'], ['exited', 'red'], ['starting', 'yellow'],
  ])('statusColor(%s) is %s', (s, c) => expect(f.statusColor(s)).toBe(c));
  it.each([['finished', 'green'], ['failed', 'red'], ['in_progress', 'cyan'], ['queued', 'yellow'], ['cancelled-by-user', 'gray']])('deployColor(%s) is %s', (s, c) => expect(f.deployColor(s)).toBe(c));
  it.each([['update_now', 'red'], ['update_available', 'yellow'], ['check_needed', 'yellow'], ['ok', 'green'], ['no_fix', 'gray']])('securityColor(%s) is %s', (s, c) => expect(f.securityColor(s)).toBe(c));
  it.each([['critical', 'red'], ['high', 'magenta'], ['medium', 'yellow'], ['low', 'gray']])('severityColor(%s) is %s', (s, c) => expect(f.severityColor(s)).toBe(c));
  it('sourceColor and securityLabel cope with unknown values', () => {
    expect(f.sourceColor('ui')).toBe('cyan');
    expect(f.sourceColor('new')).toBe('white');
    expect(f.securityLabel('update_now')).toBe('update now');
    expect(f.securityLabel('brand_new')).toBe('brand new');
  });
});

describe('deployments', () => {
  it.each([
    [{ rollback: true, is_webhook: true }, 'rollback'], [{ restart_only: true }, 'restart'], [{ pull_request_id: 7, is_webhook: true }, 'PR #7'],
    [{ is_webhook: true }, 'webhook'], [{ is_mcp: true }, 'mcp'], [{ is_api: true }, 'api'], [{ pull_request_id: 0 }, 'manual'],
  ])('trigger of %o is %s', (d, s) => expect(f.trigger(d)).toBe(s));
  it('duration ends at the finish, or now while it runs', () => {
    const d = { created_at: '2026-01-15T14:00:00Z', updated_at: '2026-01-15T14:00:45Z', finished_at: null };
    expect(f.deployDuration({ ...d, status: 'finished' })).toBe('45s');
    expect(f.deployDuration({ ...d, status: 'finished', finished_at: '2026-01-15T14:03:05Z' })).toBe('3m 05s');
    expect(f.deployDuration({ ...d, status: 'in_progress' })).toBe('32m 10s');
    expect(f.deployDuration({ ...d, status: 'finished', finished_at: '2026-01-15T16:05:00Z' })).toBe('2h 05m');
    expect(f.deployDuration({ ...d, status: 'finished', finished_at: '2026-01-15T13:00:00Z' })).toBe('—');
  });
});

describe('audit log fields never show secrets', () => {
  it.each(['api_token', 'password', 'private_key', 'value', 'docker_compose_raw', 'env', 'custom_labels', 'dockerfile'])('hides %s', (k) => {
    expect(f.describeFields({ [k]: 'hunter2' })).toEqual([[k, '••••']]);
    expect(f.describeChanges({ [k]: { old: 'hunter1', new: 'hunter2' } })).toEqual([[k, 'changed (hidden)']]);
  });
  it('shows names, ids and plain fields', () => {
    expect(f.describeFields({ team_id: 1, token_name: 'ci', branch: 'main', list: [1, 'a'], empty: [], obj: { a: 1 }, none: null, text: 'a\n b' })).toEqual([
      ['token_name', 'ci'], ['branch', 'main'], ['list', '1, a'], ['empty', '[]'], ['obj', '{"a":1}'], ['none', '∅'], ['text', 'a b'],
    ]);
    expect(f.describeChanges({ name: { old: 'a', new: 'b' } })).toEqual([['name', 'a → b']]);
    expect(f.describeFields(null)).toEqual([]);
    expect(f.describeChanges(undefined)).toEqual([]);
  });
});
