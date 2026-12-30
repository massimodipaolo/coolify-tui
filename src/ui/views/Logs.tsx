import { Box, Text, useInput } from 'ink';
import { useEffect, useMemo, useState } from 'react';
import type { LogTarget, Store } from '../../data/store.js';
import { ago } from '../../format.js';
import { useAsync, useNow } from '../hooks.js';
import { LogPane, parseLog, position } from './LogPane.js';

const FOLLOW_MS = 3000;
const LINES = 500;

/** Container logs of a resource (get_logs), with follow mode, scrolling and a text filter. */
export function Logs({
  store,
  target,
  width,
  height,
  active,
  onBack,
  setTyping,
}: {
  store: Store;
  target: LogTarget;
  width: number;
  height: number;
  active: boolean;
  onBack: () => void;
  setTyping: (v: boolean) => void;
}) {
  const [follow, setFollow] = useState(true);
  const [timestamps, setTimestamps] = useState(true);
  const [offset, setOffset] = useState(0);
  const [hscroll, setHscroll] = useState(0);
  const [filter, setFilter] = useState('');
  const [typing, setTypingLocal] = useState(false);
  const now = useNow(1000);
  const logs = useAsync(`logs:${target.resource}:${target.uuid}`, () => store.logs(target, LINES), follow ? FOLLOW_MS : 0);

  useEffect(() => setTyping(typing), [typing, setTyping]);
  useEffect(() => () => setTyping(false), [setTyping]);

  const all = useMemo(() => parseLog(logs.data ?? '', timestamps), [logs.data, timestamps]);
  const lines = useMemo(() => (filter ? all.filter((l) => l.toLowerCase().includes(filter.toLowerCase())) : all), [all, filter]);
  const paneH = Math.max(1, height - 2);
  const maxOffset = Math.max(0, lines.length - paneH);
  const off = follow ? 0 : Math.min(offset, maxOffset);

  useInput(
    (input, key) => {
      if (typing) {
        if (key.return) return setTypingLocal(false);
        if (key.escape) {
          setFilter('');
          return setTypingLocal(false);
        }
        if (key.backspace || key.delete) return setFilter((f) => f.slice(0, -1));
        if (input && !key.ctrl && !key.meta) setFilter((f) => f + input);
        return;
      }
      const scrollUp = (n: number) => {
        setFollow(false);
        setOffset(Math.min(maxOffset, off + n));
      };
      const scrollDown = (n: number) => setOffset(Math.max(0, off - n));
      if (key.upArrow || input === 'k') return scrollUp(1);
      if (key.downArrow || input === 'j') return scrollDown(1);
      if (key.pageUp) return scrollUp(paneH - 1);
      if (key.pageDown) return scrollDown(paneH - 1);
      if (key.home || input === 'g') return scrollUp(maxOffset);
      if (key.end || input === 'G') return setOffset(0);
      if (key.leftArrow) return setHscroll((h) => Math.max(0, h - 20));
      if (key.rightArrow) return setHscroll((h) => h + 20);
      if (input === 'f') {
        setOffset(0);
        return setFollow((f) => !f);
      }
      if (input === 't') return setTimestamps((t) => !t);
      if (input === '/') return setTypingLocal(true);
      if (input === 'r') return void logs.reload();
      if (key.escape) {
        if (filter) return setFilter('');
        return onBack();
      }
    },
    { isActive: active },
  );

  return (
    <Box flexDirection="column" width={width} height={height}>
      <Text wrap="truncate">
        {' '}
        <Text bold color="cyan">
          Logs
        </Text>
        <Text> {target.label}</Text>
        <Text dimColor>  ·  </Text>
        {follow ? <Text color="green">⟳ following ({FOLLOW_MS / 1000}s)</Text> : <Text color="yellow">❚❚ paused</Text>}
        <Text dimColor>  ·  {position(lines.length, paneH, off)}</Text>
        {filter || typing ? (
          <Text color="yellow">
            {'  ·  /'}
            {filter}
            {typing ? <Text inverse> </Text> : null} ({lines.length} match{lines.length === 1 ? '' : 'es'})
          </Text>
        ) : null}
        {hscroll ? <Text dimColor>  ·  → {hscroll}</Text> : null}
        <Text dimColor>  ·  {logs.loading ? 'loading…' : `fetched ${ago(logs.at, now)}`}</Text>
      </Text>
      {logs.error ? (
        <Text color="red" wrap="truncate">
          {' ✘ '}
          {logs.error}
          {/sensitive/i.test(logs.error) ? ' (logs need a token with the read:sensitive permission)' : ''}
        </Text>
      ) : (
        <Text dimColor>{'─'.repeat(Math.max(0, width))}</Text>
      )}
      {!logs.data && logs.loading ? <Text dimColor> Loading logs…</Text> : null}
      {logs.data !== undefined && !all.length ? <Text dimColor> No log lines.</Text> : null}
      <LogPane lines={lines} width={width} height={paneH} offset={off} hscroll={hscroll} highlight={filter || undefined} timestamps={timestamps} />
    </Box>
  );
}
