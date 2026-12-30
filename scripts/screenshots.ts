// Draws the README screenshots: pnpm screenshots
// Runs the real interface on made-up data (no connection to Coolify) and saves each screen as SVG in assets/.
import { writeFileSync } from 'node:fs';
import type { Config } from '../src/config.js';
import type { State } from '../src/data/store.js';
import { demo, events, NOW, serverDomains } from './sample-data.js';

// Before Ink loads: true colours, and a fixed clock so that the images only change with the interface.
process.env.FORCE_COLOR = '3';
process.env.TZ = 'UTC';
process.stdout.getColorDepth = () => 24;
globalThis.Date = class extends Date {
  constructor(...a: [] | [number | string]) {
    super(...((a.length ? a : [NOW]) as [number]));
  }
  static now = () => NOW;
} as DateConstructor;
const { Store } = await import('../src/data/store.js');
const { openApp } = await import('./terminal.js');

const COLS = 132;

async function capture(rows: number, keys: string) {
  const cfg = { name: 'default', baseUrl: 'https://coolify.example.com', apiKey: '', profiles: [{ name: 'default' }], servers: [] } as unknown as Config;
  const store = new Store({} as never, {} as never, cfg);
  (store as unknown as { set(p: Partial<State>): void }).set(demo);
  // What the screens ask for when they open.
  Object.assign(store, { serverDomains: async () => serverDomains, auditChanges: async () => events, refresh: async () => {} });
  const terminal = await openApp(store, cfg, { columns: COLS, rows });
  await terminal.press(...keys);
  terminal.close();
  return terminal.frame();
}

// ---------- ANSI to SVG ----------

const BG = '#0C0C0C', FG = '#CCCCCC', BAR = 34, PAD = 14, CW = 8.4, LH = 20;
const BASIC = ['#0C0C0C', '#E74856', '#4EC94E', '#E5C454', '#5B8DEF', '#C386F1', '#4CC9D9', '#CCCCCC'];
const SPARK = '▁▂▃▄▅▆▇█';
interface Style { fg?: string; bg?: string; bold?: boolean; dim?: boolean; inverse?: boolean }

function parse(line: string) {
  const cells: { ch: string; st: Style }[] = [];
  let st: Style = {};
  for (const part of line.split(/(\x1b\[[0-9;?]*[A-Za-z])/)) {
    const m = /^\x1b\[([0-9;]*)m$/.exec(part);
    if (!m) {
      if (!part.startsWith('\x1b')) for (const ch of part) cells.push({ ch, st });
      continue;
    }
    const c = m[1].split(';').map(Number);
    const rgb = c[1] === 2 ? `rgb(${c.slice(2, 5).join(',')})` : undefined;
    const [k] = c;
    if (k === 0) st = {};
    else if (k === 1) st = { ...st, bold: true };
    else if (k === 2) st = { ...st, dim: true };
    else if (k === 22) st = { ...st, bold: false, dim: false };
    else if (k === 7 || k === 27) st = { ...st, inverse: k === 7 };
    else if (k === 38) st = { ...st, fg: rgb };
    else if (k === 48) st = { ...st, bg: rgb };
    else if (k === 39) st = { ...st, fg: undefined };
    else if (k === 49) st = { ...st, bg: undefined };
    else if (k === 90) st = { ...st, fg: '#767676' };
    else if (k >= 30 && k <= 37) st = { ...st, fg: BASIC[k - 30] };
    else if (k >= 40 && k <= 47) st = { ...st, bg: BASIC[k - 40] };
    else throw new Error(`ANSI code not handled: ${m[1]}`);
  }
  return cells;
}

const n = (v: number) => +v.toFixed(2);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function svg(frame: string, label: string) {
  const lines = frame.replace(/\n$/, '').split('\n');
  const w = n(COLS * CW + 2 * PAD), h = BAR + 8 + lines.length * LH + 10;
  let body = '';
  lines.forEach((line, row) => {
    const y = BAR + 8 + row * LH;
    const cells = parse(line);
    for (let i = 0; i < cells.length; ) {
      const { st } = cells[i];
      let j = i;
      while (j < cells.length && cells[j].st === st) j++;
      const text = cells.slice(i, j).map((c) => c.ch).join('');
      const [fg, bg] = st.inverse ? [st.bg ?? BG, st.fg ?? FG] : [st.fg ?? FG, st.bg];
      const attrs = `fill="${fg}"${st.dim ? ' opacity=".6"' : ''}`;
      const x = (k: number) => n(PAD + (i + k) * CW);
      if (bg) body += `<path fill="${bg}" d="M${x(0)} ${y}h${n((j - i) * CW + 0.2)}v${LH}h-${n((j - i) * CW + 0.2)}z"/>\n`;
      // Lines and sparklines are drawn, not written: fonts leave gaps between them.
      for (const { 0: t, index } of text.matchAll(/─+/g)) body += `<path ${attrs} d="M${x(index)} ${y + LH / 2}h${n(t.length * CW)}v1h-${n(t.length * CW)}z"/>\n`;
      for (const { 0: t, index } of text.matchAll(/[▁▂▃▄▅▆▇█]+/g)) {
        const d = [...t].map((c, k) => { const v = ((SPARK.indexOf(c) + 1) / 8) * (LH - 5); return `M${x(index + k)} ${y + LH - 3}v-${n(v)}h${CW}v${n(v)}z`; });
        body += `<path ${attrs} d="${d.join('')}"/>\n`;
      }
      for (const { 0: t, index } of text.matchAll(/[^\s─▁▂▃▄▅▆▇█]+(?: [^\s─▁▂▃▄▅▆▇█]+)*/g)) {
        body += `<text x="${x(index)}" y="${y + 14.5}" ${attrs}${st.bold ? ' font-weight="700"' : ''} textLength="${n(t.length * CW)}" lengthAdjust="spacingAndGlyphs">${esc(t)}</text>\n`;
      }
      i = j;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}" font-family="ui-monospace,'Cascadia Mono',Menlo,Consolas,'DejaVu Sans Mono',monospace" font-size="14">
<rect width="${w}" height="${h}" rx="10" fill="${BG}"/>
<path fill="#1F1F1F" d="M0 ${BAR}V10a10 10 0 0 1 10-10H${w - 10}a10 10 0 0 1 10 10V${BAR}z"/>
<circle cx="20" cy="17" r="6" fill="#FF5F57"/><circle cx="40" cy="17" r="6" fill="#FEBC2E"/><circle cx="60" cy="17" r="6" fill="#28C840"/>
<text x="${w / 2}" y="22" text-anchor="middle" font-size="12.5" fill="${FG}" opacity=".7">coolify-tui</text>
${body}</svg>
`;
}

const SCREENS = [
  ['dashboard', 23, ''],
  ['servers', 32, '2jj'],
  ['resources', 27, '3'],
  ['deployments', 20, '4'],
  ['security', 19, '5'],
  ['activity', 27, '6'],
] as const;
for (const [name, rows, keys] of SCREENS) {
  writeFileSync(new URL(`../assets/screen-${name}.svg`, import.meta.url), svg(await capture(rows, keys), `coolify-tui, ${name} screen with sample data`));
  console.log(`assets/screen-${name}.svg`);
}
process.exit(0);
