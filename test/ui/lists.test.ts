import { describe, expect, it } from 'vitest';
import { move, windowStart } from '../../src/ui/hooks.js';
import { initialSort, sortKey, sortLabel, sortRows, type SortCol } from '../../src/ui/sort.js';
import { parseLog, position } from '../../src/ui/views/LogPane.js';

describe('windowStart keeps the cursor inside the window', () => {
  it.each([
    ['all fits', [3, 5, 10, 0], 0], ['below the window', [12, 20, 10, 0], 3], ['above it', [2, 20, 10, 5], 2],
    ['inside: no jump', [8, 20, 10, 5], 5], ['the list got shorter', [11, 12, 10, 15], 2],
  ])('%s', (_, args, start) => expect(windowStart(...(args as [number, number, number, number]))).toBe(start));
});

describe('move', () => {
  const none = { upArrow: false, downArrow: false, pageUp: false, pageDown: false, home: false, end: false };
  it.each([
    [{ upArrow: true }, '', 4], [{ downArrow: true }, '', 6], [{}, 'k', 4], [{}, 'j', 6], [{ pageUp: true }, '', 0], [{ pageDown: true }, '', 9], [{ home: true }, '', 0], [{ end: true }, '', 9], [{}, 'x', undefined],
  ])('%o %s from 5 of 10 goes to %s', (key, input, to) => expect(move(5, 10, { ...none, ...key }, input, 7)).toBe(to));
  it('stops at the ends, and does nothing on an empty list', () => {
    expect(move(0, 10, { ...none, upArrow: true }, '', 5)).toBe(0);
    expect(move(9, 10, { ...none, downArrow: true }, '', 5)).toBe(9);
    expect(move(0, 0, { ...none, downArrow: true }, '', 5)).toBeUndefined();
  });
});

describe('sorting', () => {
  interface R { name: string; cpu?: number }
  const cols: SortCol<R>[] = [{ id: 'name', label: 'NAME', value: (r) => r.name }, { id: 'cpu', label: 'CPU', value: (r) => r.cpu, desc: true }];
  const rows: R[] = [{ name: 'web-10', cpu: 5 }, { name: 'Web-2' }, { name: 'api', cpu: 5 }, { name: 'db', cpu: 50 }];
  const names = (sort: { col: string; desc: boolean }, group?: (r: R) => string) => sortRows(rows, cols, sort, group).map((r) => r.name);
  it('numbers inside names count as numbers', () => expect(names({ col: 'name', desc: false })).toEqual(['api', 'db', 'Web-2', 'web-10']));
  it('empty values are last both ways, and ties keep their order', () => {
    expect(names({ col: 'cpu', desc: true })).toEqual(['db', 'web-10', 'api', 'Web-2']);
    expect(names({ col: 'cpu', desc: false })).toEqual(['web-10', 'api', 'db', 'Web-2']);
  });
  it('groups come first, always ascending', () => expect(names({ col: 'name', desc: true }, (r) => r.name[0].toLowerCase())).toEqual(['api', 'db', 'web-10', 'Web-2']));
  it('keys move the column and reverse it', () => {
    const s = initialSort(cols, 'name');
    expect(s).toEqual({ col: 'name', desc: false });
    expect(sortKey('>', cols, s)).toEqual({ col: 'cpu', desc: true });
    expect(sortKey('<', cols, s)).toEqual({ col: 'cpu', desc: true }); // around the end
    expect(sortKey('s', cols, { col: 'cpu', desc: true })).toEqual(s);
    expect(sortKey('I', cols, s)).toEqual({ col: 'name', desc: true });
    expect(sortKey('x', cols, s)).toBeUndefined();
    expect(sortLabel(cols, { col: 'cpu', desc: true })).toBe('cpu ▼');
    expect(initialSort(cols, 'unknown', true)).toEqual({ col: 'name', desc: true });
  });
});

describe('logs', () => {
  const log = '2026-01-15T14:00:01.123Z ready\r\nplain line\n';
  it('parseLog shortens the timestamps, or drops them', () => {
    expect(parseLog(log, true)).toEqual(['14:00:01 ready', 'plain line']);
    expect(parseLog(log, false)).toEqual(['ready', 'plain line']);
    expect(parseLog('', true)).toEqual([]);
  });
  it('position', () => {
    expect(position(0, 10, 0)).toBe('empty');
    expect(position(500, 40, 0)).toBe('last 40 of 500');
    expect(position(500, 40, 100)).toBe('lines 361-400 of 500');
    expect(position(5, 40, 2)).toBe('lines 1-3 of 5');
  });
});
