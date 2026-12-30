// Runs the interface in a terminal that exists only in memory: for the screenshots and the tests.
import { PassThrough } from 'node:stream';
import { render } from 'ink';
import { createElement } from 'react';
import type { Config } from '../src/config.js';
import type { Store } from '../src/data/store.js';
import { App } from '../src/ui/App.js';

export interface Terminal {
  /** What is on the screen, with its ANSI codes. */
  frame(): string;
  /** Presses keys one at a time, each after the interface has reacted to the one before. */
  press(...keys: string[]): Promise<void>;
  close(): void;
}

/** The two ends of the terminal, for Ink's render, and what a person does with it. */
export function memoryTerminal({ columns = 132, rows = 40, settleMs = 150 } = {}) {
  let frame = '';
  const stdout = Object.assign(new PassThrough(), { columns, rows, isTTY: true });
  stdout.write = ((s: string, ...rest: unknown[]) => {
    if (s.includes('COOLIFY')) frame = s;
    // Ink waits for its last write before it exits.
    const done = rest.at(-1);
    if (typeof done === 'function') queueMicrotask(() => done());
    return true;
  }) as typeof stdout.write;
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const settle = () => new Promise<void>((r) => setTimeout(r, settleMs));
  return {
    options: { stdout: stdout as never, stdin: stdin as never, debug: true, patchConsole: false },
    settle,
    frame: () => frame,
    async press(...keys: string[]) {
      for (const k of keys) {
        stdin.write(k);
        await settle();
      }
    },
  };
}

type Size = Parameters<typeof memoryTerminal>[0];
export async function openApp(store: Store, cfg: Config, { onSwitchProfile, ...size }: Size & { onSwitchProfile?: (name: string) => void } = {}): Promise<Terminal> {
  const { options, settle, frame, press } = memoryTerminal(size);
  const app = render(createElement(App, { store, cfg, onSwitchProfile }), { ...options, exitOnCtrlC: false });
  await settle();
  return { frame, press, close: () => app.unmount() };
}
