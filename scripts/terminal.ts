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

export async function openApp(store: Store, cfg: Config, { columns = 132, rows = 40, settleMs = 150, onSwitchProfile = undefined as ((name: string) => void) | undefined } = {}): Promise<Terminal> {
  let frame = '';
  const stdout = Object.assign(new PassThrough(), { columns, rows, isTTY: true });
  stdout.write = ((s: string) => {
    if (s.includes('COOLIFY')) frame = s;
    return true;
  }) as typeof stdout.write;
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const app = render(createElement(App, { store, cfg, onSwitchProfile }), { stdout: stdout as never, stdin: stdin as never, debug: true, patchConsole: false, exitOnCtrlC: false });
  const settle = () => new Promise((r) => setTimeout(r, settleMs));
  await settle();
  return {
    frame: () => frame,
    async press(...keys) {
      for (const k of keys) {
        stdin.write(k);
        await settle();
      }
    },
    close: () => app.unmount(),
  };
}
