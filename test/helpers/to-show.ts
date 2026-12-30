import { expect } from 'vitest';

declare module 'vitest' {
  // The type parameters have to be written as Vitest writes them.
  interface Matchers<R extends void | Promise<void> = void | Promise<void>, T = unknown> {
    /** Waits until all these texts are on the screen; with `not`, until none is. */
    toShow(...parts: string[]): Promise<void>;
  }
}
expect.extend({
  async toShow(screen: { text(): string }, ...parts: string[]) {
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
