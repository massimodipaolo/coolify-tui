import { Box, Text } from 'ink';
import type { ReactNode } from 'react';
import { manyColors } from '../format.js';

/** Dark enough for the green, red, yellow and grey of the cells to stay readable. */
const SELECTED = '#352F56';

/**
 * One line of a list. The selected one gets an even bar as wide as the list, and its cells keep their colours
 * (inverse would turn each coloured cell into a block of its own). With few colours the bar would turn black: inverse then.
 */
export function ListRow({ selected, bold, children }: { selected: boolean; bold?: boolean; children: ReactNode }) {
  if (!selected || !manyColors()) {
    return (
      <Text wrap="truncate" inverse={selected} bold={bold}>
        {children}
      </Text>
    );
  }
  return (
    <Box backgroundColor={SELECTED}>
      <Text wrap="truncate" color="#FFFFFF" bold={bold}>
        {children}
      </Text>
    </Box>
  );
}
