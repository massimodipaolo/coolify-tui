import { stripVTControlCharacters } from 'node:util';
import { afterEach, beforeEach, vi } from 'vitest';
import type { Config } from '../../src/config.js';
import type { State } from '../../src/data/store.js';
import { NOW } from '../../scripts/sample-data.js';
import { openApp, type Terminal } from '../../scripts/terminal.js';
import { config, demoStore } from './store.js';

export const KEY = {
  up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', pageUp: '\x1b[5~', pageDown: '\x1b[6~', home: '\x1b[H', end: '\x1b[F',
  enter: '\r', esc: '\x1b', tab: '\t', shiftTab: '\x1b[Z', backspace: '\x7f',
};

let terminal: Terminal | undefined;
/** The store behind the screen that is open, and what it was asked to do. */
export let app: ReturnType<typeof demoStore> & { close(): void };

// The clock stands at the moment the sample data describes.
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
afterEach(() => {
  terminal?.close();
  terminal = undefined;
  vi.useRealTimers();
});

interface Options {
  cfg?: Config;
  /** Changes to the sample data. */
  patch?: Partial<State>;
  columns?: number;
  rows?: number;
  onSwitchProfile?: (name: string) => void;
}

/** Opens the app on the sample data, in a terminal in memory read as plain text. */
export async function open({ cfg = config(), patch, ...size }: Options = {}) {
  const demo = demoStore(cfg, patch);
  const t = (terminal = await openApp(demo.store, cfg, { settleMs: 30, columns: 160, rows: 45, ...size }));
  app = { ...demo, close: t.close };
  const text = () => stripVTControlCharacters(t.frame());
  const wait = async (what: string, ok: () => boolean) => {
    const end = performance.now() + 4000; // the clock of Date stands still
    while (!ok()) {
      if (performance.now() > end) throw new Error(`Expected ${what} on the screen:\n${text()}`);
      await new Promise((r) => setTimeout(r, 15));
    }
  };
  return {
    text,
    press: t.press,
    /** Waits until all these texts are on the screen. */
    sees: (...parts: string[]) => wait(parts.map((p) => `"${p}"`).join(', '), () => parts.every((p) => text().includes(p))),
    gone: (part: string) => wait(`no "${part}"`, () => !text().includes(part)),
    line: (part: string) => text().split('\n').find((l) => l.includes(part)) ?? '',
  };
}
