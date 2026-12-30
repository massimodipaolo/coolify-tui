import { stripVTControlCharacters } from 'node:util';
import { afterEach, beforeEach, expect, vi } from 'vitest';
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
interface Screen {
  /** What is on the screen, as plain text. */
  text(): string;
  press: Terminal['press'];
  close(): void;
}
/** The screen that is open, the store behind it and what that was asked to do. */
export let app: ReturnType<typeof demoStore> & Screen;

declare module 'vitest' {
  // The type parameters have to be written as Vitest writes them.
  interface Matchers<R extends void | Promise<void> = void | Promise<void>, T = unknown> {
    /** Waits until all these texts are on the screen; with `not`, until none is. */
    toShow(...parts: string[]): Promise<void>;
  }
}
expect.extend({
  async toShow(screen: Screen, ...parts: string[]) {
    const not = this.isNot ?? false; // undefined without `.not`, whatever its type says
    const end = performance.now() + 4000; // the clock of Date stands still
    let wrong: string[];
    do {
      const text = screen.text();
      wrong = parts.filter((p) => text.includes(p) === not);
      if (wrong.length) await new Promise((r) => setTimeout(r, 15));
    } while (wrong.length && performance.now() < end);
    return {
      pass: wrong.length ? not : !not,
      message: () => `Expected ${wrong.map((p) => `"${p}"`).join(', ')} ${not ? 'not ' : ''}to be on the screen:\n${screen.text()}`,
    };
  },
});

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
