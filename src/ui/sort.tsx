import { Text } from 'ink';
import { fit } from '../format.js';

/**
 * top-style column sorting shared by every list: < and > (or s) move the sort column,
 * I reverses it. The sorted column's header is highlighted with ▼ (descending) or ▲ (ascending).
 */

export type SortValue = string | number | undefined | null;

export interface SortCol<T> {
  id: string;
  label: string;
  value: (row: T) => SortValue;
  /** Direction when the column is picked: numbers that matter when high (CPU, criticals…) start descending. */
  desc?: boolean;
}

export interface Sort {
  col: string;
  desc: boolean;
}

export function initialSort<T>(cols: SortCol<T>[], id: string, desc?: boolean): Sort {
  const c = cols.find((x) => x.id === id) ?? cols[0];
  return { col: c.id, desc: desc ?? !!c.desc };
}

const missing = (v: SortValue) => v === undefined || v === null || v === '' || (typeof v === 'number' && !Number.isFinite(v));

function compare(a: SortValue, b: SortValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true });
}

/** Sorted copy; empty values always last, ties keep their order. `group` sorts first (always ascending). */
export function sortRows<T>(rows: T[], cols: SortCol<T>[], sort: Sort, group?: (row: T) => string): T[] {
  const col = cols.find((c) => c.id === sort.col) ?? cols[0];
  const dir = sort.desc ? -1 : 1;
  return rows
    .map((row) => ({ row, v: col.value(row), g: group?.(row) }))
    .sort((x, y) => {
      if (group) {
        const g = compare(x.g ?? '', y.g ?? '');
        if (g) return g;
      }
      const mx = missing(x.v);
      const my = missing(y.v);
      if (mx || my) return Number(mx) - Number(my);
      return dir * compare(x.v, y.v);
    })
    .map((x) => x.row);
}

/** Handles the sort keys; returns the new sort, or undefined when the key isn't a sort key. */
export function sortKey<T>(input: string, cols: SortCol<T>[], sort: Sort): Sort | undefined {
  const i = Math.max(0, cols.findIndex((c) => c.id === sort.col));
  const pick = (j: number) => {
    const c = cols[(j + cols.length) % cols.length];
    return { col: c.id, desc: !!c.desc };
  };
  if (input === '>' || input === 's') return pick(i + 1);
  if (input === '<') return pick(i - 1);
  if (input === 'I') return { ...sort, desc: !sort.desc };
  return undefined;
}

export const sortLabel = <T,>(cols: SortCol<T>[], sort: Sort) =>
  `${(cols.find((c) => c.id === sort.col) ?? cols[0]).label.toLowerCase()} ${sort.desc ? '▼' : '▲'}`;

/**
 * One header cell, exactly `w` wide. The sorted column is bright with its arrow, the others dim.
 * `id` may name a column that isn't sortable: it is then always dim.
 */
export function H({ label, w, id, sort, align = 'left' }: { label: string; w: number; id?: string; sort?: Sort; align?: 'left' | 'right' }) {
  const on = !!id && sort?.col === id;
  const text = on ? (align === 'right' ? `${sort!.desc ? '▼' : '▲'}${label}` : `${label}${sort!.desc ? '▼' : '▲'}`) : label;
  return (
    <Text dimColor={!on} bold={on} color={on ? 'cyan' : undefined}>
      {fit(text, w, align)}
    </Text>
  );
}
