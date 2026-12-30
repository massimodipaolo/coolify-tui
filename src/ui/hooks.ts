import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

export interface Async<T> {
  data?: T;
  error?: string;
  loading: boolean;
  at?: number;
  reload: () => Promise<void>;
}

/**
 * Loads data for a detail screen; reloads when `key` changes and, optionally, every `refreshMs`
 * (pass 0 to pause). Keeps the previous data while reloading the same key.
 */
export function useAsync<T>(key: string, fn: () => Promise<T>, refreshMs = 0): Async<T> {
  const [state, setState] = useState<Omit<Async<T>, 'reload'> & { key?: string }>({ loading: true });
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const load = useCallback(async () => {
    const id = ++seq.current;
    setState((s) => (s.key === key ? { ...s, loading: true } : { key, loading: true }));
    try {
      const data = await fnRef.current();
      if (id === seq.current) setState({ key, data, loading: false, at: Date.now() });
    } catch (e) {
      if (id === seq.current) setState((s) => ({ ...s, key, error: e instanceof Error ? e.message : String(e), loading: false }));
    }
  }, [key]);

  useEffect(() => {
    void load();
    if (!refreshMs) return;
    const t = setInterval(() => void load(), refreshMs);
    return () => clearInterval(t);
  }, [load, refreshMs]);

  const current = state.key === key ? state : { loading: true };
  return { ...current, reload: load };
}
import type { State, Store } from '../data/store.js';

export const useStoreState = (store: Store): State => useSyncExternalStore(store.subscribe, store.getState);

/** Current time, updated every `ms`. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** First visible index so that `cursor` stays inside a window of `height` rows. */
export function windowStart(cursor: number, total: number, height: number, prev = 0): number {
  if (total <= height) return 0;
  let start = Math.min(prev, total - height);
  if (cursor < start) start = cursor;
  if (cursor >= start + height) start = cursor - height + 1;
  return Math.max(0, start);
}

/** Up/down/page/home/end movement within [0, total). */
export function move(
  cursor: number,
  total: number,
  key: { upArrow: boolean; downArrow: boolean; pageUp: boolean; pageDown: boolean; home: boolean; end: boolean },
  input: string,
  page: number,
): number | undefined {
  if (!total) return undefined;
  if (key.upArrow || input === 'k') return Math.max(0, cursor - 1);
  if (key.downArrow || input === 'j') return Math.min(total - 1, cursor + 1);
  if (key.pageUp) return Math.max(0, cursor - page);
  if (key.pageDown) return Math.min(total - 1, cursor + page);
  if (key.home) return 0;
  if (key.end) return total - 1;
  return undefined;
}
