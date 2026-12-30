import { stripVTControlCharacters } from 'node:util';
import { afterEach, beforeEach, vi } from 'vitest';
import type { Config } from '../../src/config.js';
import type { State } from '../../src/data/store.js';
import { NOW } from '../../scripts/sample-data.js';
import { openApp, type Terminal } from '../../scripts/terminal.js';
import { config, demoStore } from './store.js';
import './to-show.js';

export const KEY = {
  up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', pageUp: '\x1b[5~', pageDown: '\x1b[6~', home: '\x1b[H', end: '\x1b[F',
  enter: '\r', esc: '\x1b', tab: '\t', shiftTab: '\x1b[Z', backspace: '\x7f',
};

let terminal: Terminal | undefined;
interface Screen {
  /** What is on the screen, as plain text. */
  text(): string;
  press: Terminal['press'];
  close(): void;
}
/** The screen that is open, the store behind it and what that was asked to do. */
export let app: ReturnType<typeof demoStore> & Screen;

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
  app = { ...demo, text: () => stripVTControlCharacters(t.frame()), press: t.press, close: t.close };
  return { ...app, line: (part: string) => app.text().split('\n').find((l) => l.includes(part)) ?? '' };
}
