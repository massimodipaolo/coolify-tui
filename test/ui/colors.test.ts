import { Box } from 'ink';
import { renderToString } from 'ink';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const colors = vi.hoisted(() => ({ many: true }));
vi.mock('../../src/format.js', async (original) => ({ ...(await original<typeof import('../../src/format.js')>()), manyColors: () => colors.many }));
const { Splash } = await import('../../src/ui/Logo.js');
const { ListRow } = await import('../../src/ui/ListRow.js');

afterEach(() => void (colors.many = true));

describe('Splash', () => {
  const draw = (height: number) => renderToString(createElement(Box, null, createElement(Splash, { width: 60, height, text: 'Loading…' })), { columns: 60 });
  it('draws the logo centred, whole even when the free rows are odd', () => {
    for (const height of [12, 20, 21]) {
      const lines = draw(height).split('\n');
      expect(lines.filter((l) => /[▀▄]/.test(l))).toHaveLength(9);
      expect(lines.findIndex((l) => l.includes('coolify-tui'))).toBe(Math.floor((height - 12) / 2) + 10);
    }
  });
  it('keeps only the text when there is no room or few colours', () => {
    expect(draw(11).trim()).toBe('Loading…');
    colors.many = false;
    expect(draw(30).trim()).toBe('Loading…');
  });
});

it('ListRow shows the same text selected or not, whatever the colours', () => {
  const draw = (selected: boolean) => renderToString(createElement(ListRow, { selected, children: 'web-01' })).replace(/\x1b\[[\d;]*m/g, '').trim();
  expect([draw(true), draw(false)]).toEqual(['web-01', 'web-01']);
  colors.many = false;
  expect(draw(true)).toBe('web-01');
});
