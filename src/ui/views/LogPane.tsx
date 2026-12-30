import { Box, Text } from 'ink';
import { fit } from '../../format.js';

const ISO = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?Z\s/;
const p2 = (n: number) => String(n).padStart(2, '0');

/** Splits log text into lines and turns Docker's ISO timestamps into local "HH:MM:SS" (or drops them). */
export function parseLog(text: string, timestamps: boolean): string[] {
  const lines = text.replace(/\r/g, '').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines.map((l) => {
    const m = ISO.exec(l);
    if (!m) return l;
    if (!timestamps) return l.slice(m[0].length);
    const d = new Date(`${m[1]}Z`);
    return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())} ${l.slice(m[0].length)}`;
  });
}

function lineColor(l: string): 'red' | 'yellow' | undefined {
  if (/\b(error|err|fatal|exception|panic|failed|traceback)\b/i.test(l)) return 'red';
  if (/\b(warn|warning|deprecated)\b/i.test(l)) return 'yellow';
  return undefined;
}

/**
 * Renders the window of `lines` that ends `offset` lines above the bottom, shifted `hscroll`
 * columns to the right. `highlight` marks matches of the filter.
 */
export function LogPane({
  lines,
  width,
  height,
  offset,
  hscroll,
  highlight,
  timestamps,
}: {
  lines: string[];
  width: number;
  height: number;
  offset: number;
  hscroll: number;
  highlight?: string;
  timestamps?: boolean;
}) {
  const end = Math.max(0, lines.length - offset);
  const start = Math.max(0, end - height);
  const visible = lines.slice(start, end);
  const q = highlight?.toLowerCase();
  return (
    <Box flexDirection="column" height={height} width={width} overflow="hidden">
      {visible.map((raw, i) => {
        const tsPart = timestamps && /^\d\d:\d\d:\d\d /.test(raw) ? raw.slice(0, 9) : '';
        const body = [...raw.slice(tsPart.length)].slice(hscroll).join('');
        const text = fit(body, Math.max(1, width - tsPart.length));
        const color = lineColor(raw);
        if (q) {
          const idx = text.toLowerCase().indexOf(q);
          if (idx >= 0) {
            return (
              <Text key={start + i} wrap="truncate">
                <Text dimColor>{tsPart}</Text>
                <Text color={color}>{text.slice(0, idx)}</Text>
                <Text backgroundColor="yellow" color="black">
                  {text.slice(idx, idx + q.length)}
                </Text>
                <Text color={color}>{text.slice(idx + q.length)}</Text>
              </Text>
            );
          }
        }
        return (
          <Text key={start + i} wrap="truncate">
            <Text dimColor>{tsPart}</Text>
            <Text color={color}>{text}</Text>
          </Text>
        );
      })}
    </Box>
  );
}

/** Scrollbar-ish position text: "lines 120-160 of 500". */
export function position(total: number, height: number, offset: number) {
  if (!total) return 'empty';
  const end = Math.max(0, total - offset);
  const start = Math.max(1, end - height + 1);
  return offset ? `lines ${start}-${end} of ${total}` : `last ${Math.min(height, total)} of ${total}`;
}
