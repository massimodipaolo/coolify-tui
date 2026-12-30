import { Box, Text } from 'ink';
import type { Message } from '../data/store.js';
import { useNow } from './hooks.js';

export interface Prompt {
  message: string;
  /** When set, the user must type this word (e.g. "yes"); otherwise y/N. */
  confirmWord?: string;
  onConfirm: () => void;
}

const LEVEL_COLOR = { info: 'cyan', ok: 'green', warn: 'yellow', error: 'red' } as const;

export function Footer({
  width,
  prompt,
  typed,
  message,
  hints,
}: {
  width: number;
  prompt: Prompt | null;
  typed: string;
  message?: Message;
  hints: string;
}) {
  const now = useNow(5000);
  const showMsg = message && now - message.at < 60_000;
  return (
    <Box flexDirection="column" width={width}>
      <Text dimColor>{'─'.repeat(Math.max(0, width))}</Text>
      {prompt ? (
        <Text wrap="truncate" color="yellow" bold>
          {' '}
          {prompt.message}{' '}
          {prompt.confirmWord ? (
            <Text>
              Type “{prompt.confirmWord}” and press Enter (Esc cancels): <Text color="white">{typed}</Text>
              <Text inverse> </Text>
            </Text>
          ) : (
            <Text>[y/N]</Text>
          )}
        </Text>
      ) : (
        <Text wrap="truncate" color={showMsg ? LEVEL_COLOR[message.level] : undefined}>
          {' '}
          {showMsg ? message.text : ' '}
        </Text>
      )}
      <Text dimColor wrap="truncate">
        {' '}
        {hints}
      </Text>
    </Box>
  );
}
