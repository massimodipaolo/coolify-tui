import { Box, Text } from 'ink';
import { manyColors } from '../format.js';

/** The violet of the logo's tile (assets/logo.svg). */
export const VIOLET = '#A391FF';

const COLORS: Record<string, string | undefined> = { V: VIOLET, K: '#17191C', W: '#FFFFFF', O: '#E8501A' };

/** assets/logo.svg as 18×18 pixels: V tile, K body, W face, O beak and feet, "." transparent. */
const PIXELS = [
  '.VVVVVVVVVVVVVVVV.',
  'VVVVVVVVVVVVVVVVVV',
  'VVVVVVKKKKKKVVVVVV',
  'VVVVKKKKKKKKKKVVVV',
  'VVVKKKKKKKKKKKKVVV',
  'VVVKKKWWKKWWKKKVVV',
  'VVVKKWWWWWWWWKKVVV',
  'VVVKKWKWWWWKWKKVVV',
  'VVVKKWKWWWWKWKKVVV',
  'VVVKKWWOWWWWWKKVVV',
  'VVVKKWWWOWWWWKKVVV',
  'VVVKKWWOWWKKWKKVVV',
  'VVVKKWWWWWWWWKKVVV',
  'VVVKKWWWWWWWWKKVVV',
  'VVVKKKKKKKKKKKKVVV',
  'VVVVVOOOVVOOOVVVVV',
  'VVVVVVVVVVVVVVVVVV',
  '.VVVVVVVVVVVVVVVV.',
];

const LOGO_H = PIXELS.length / 2;
const SPLASH_H = LOGO_H + 3; // blank line, name, text

/** One character per two stacked pixels; neighbours with the same colours share a Text. */
function runs(top: string, bottom: string) {
  const out: { text: string; color?: string; backgroundColor?: string }[] = [];
  for (let x = 0; x < top.length; x++) {
    const t = COLORS[top[x]];
    const b = COLORS[bottom[x]];
    const cell = t ? { text: '▀', color: t, backgroundColor: b } : { text: b ? '▄' : ' ', color: b, backgroundColor: undefined };
    const last = out.at(-1);
    if (last && last.text[0] === cell.text && last.color === cell.color && last.backgroundColor === cell.backgroundColor) last.text += cell.text;
    else out.push(cell);
  }
  return out;
}

const LINES = Array.from({ length: LOGO_H }, (_, i) => runs(PIXELS[2 * i], PIXELS[2 * i + 1]));

export function Logo() {
  return (
    <Box flexDirection="column">
      {LINES.map((line, i) => (
        <Text key={i}>
          {line.map(({ text, ...colors }, j) => (
            <Text key={j} {...colors}>
              {text}
            </Text>
          ))}
        </Text>
      ))}
    </Box>
  );
}

/** Shown until the first data arrives. The logo needs colours and some height; without them only the text is left. */
export function Splash({ width, height, text }: { width: number; height: number; text: string }) {
  const logo = height >= SPLASH_H && manyColors();
  if (!logo) return <Text dimColor> {text}</Text>;
  // Whole rows: with justifyContent="center" an odd remainder makes the lines overlap.
  const top = Math.floor((height - SPLASH_H) / 2);
  return (
    <Box flexDirection="column" width={width} height={height} alignItems="center" paddingTop={top}>
      <Logo />
      <Text> </Text>
      <Text bold>coolify-tui</Text>
      <Text dimColor>{text}</Text>
    </Box>
  );
}
