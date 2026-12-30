import { Box, Text, useInput } from 'ink';
import { useEffect, useMemo, useState } from 'react';
import type { State, Store } from '../../data/store.js';
import type { Deployment } from '../../mcp/types.js';
import { ago, deployColor, deployDuration, isActiveDeployment, shortSha, trigger, ts, when } from '../../format.js';
import { useAsync, useNow } from '../hooks.js';
import { LogPane, parseLog, position } from './LogPane.js';

/** One deployment: who/what/when, plus the last 100 lines of its build output. */
export function DeploymentDetail({
  s,
  store,
  uuid,
  baseUrl,
  width,
  height,
  active,
  onBack,
  onOpenResource,
  onCancel,
}: {
  s: State;
  store: Store;
  uuid: string;
  baseUrl: string;
  width: number;
  height: number;
  active: boolean;
  onBack: () => void;
  onOpenResource: (key: string) => void;
  onCancel?: (d: Deployment) => void;
}) {
  const [refreshMs, setRefreshMs] = useState(5000);
  const dep = useAsync(`dep:${uuid}`, () => store.deployment(uuid, 100), refreshMs);
  const d = dep.data;
  const live = d ? isActiveDeployment(d.status) : true;
  useEffect(() => setRefreshMs(live ? 5000 : 0), [live]);
  const now = useNow(1000);
  const [offset, setOffset] = useState(0);
  const [hscroll, setHscroll] = useState(0);

  const lines = useMemo(() => parseLog(d?.log_summary?.text ?? '', false), [d?.log_summary?.text]);
  const infoH = 7;
  const paneH = Math.max(1, height - infoH);
  const maxOffset = Math.max(0, lines.length - paneH);
  const off = Math.min(offset, maxOffset);
  const resource = d
    ? (s.resources.find((r) => r.uuid === d.application_uuid && r.serverName === d.server_name) ?? s.resources.find((r) => r.uuid === d.application_uuid))
    : undefined;

  useInput(
    (input, key) => {
      if (key.escape) return onBack();
      if (key.upArrow || input === 'k') return setOffset(Math.min(maxOffset, off + 1));
      if (key.downArrow || input === 'j') return setOffset(Math.max(0, off - 1));
      if (key.pageUp) return setOffset(Math.min(maxOffset, off + paneH - 1));
      if (key.pageDown) return setOffset(Math.max(0, off - paneH + 1));
      if (key.home || input === 'g') return setOffset(maxOffset);
      if (key.end || input === 'G') return setOffset(0);
      if (key.leftArrow) return setHscroll((h) => Math.max(0, h - 20));
      if (key.rightArrow) return setHscroll((h) => h + 20);
      if (input === 'r') return void dep.reload();
      if ((key.return || input === 'o') && resource) return onOpenResource(resource.key);
      if (input === 'x' && d && live && onCancel) return onCancel(d);
    },
    { isActive: active },
  );

  if (!d) {
    return (
      <Box flexDirection="column" height={height}>
        <Text color={dep.error ? 'red' : undefined} dimColor={!dep.error}>
          {' '}
          {dep.error ? `✘ ${dep.error}` : 'Loading deployment…'}
        </Text>
      </Box>
    );
  }

  const ls = d.log_summary;
  return (
    <Box flexDirection="column" width={width} height={height}>
      <Text wrap="truncate">
        {' '}
        <Text bold color="cyan">
          Deployment
        </Text>{' '}
        <Text bold>{d.application_name}</Text>
        <Text dimColor>  ·  </Text>
        <Text color={deployColor(d.status)} bold>
          {d.status.replace('_', ' ')}
        </Text>
        <Text dimColor>  ·  {trigger(d)}</Text>
        {d.force_rebuild ? <Text color="yellow">  ·  force rebuild</Text> : null}
        {live ? <Text color="cyan">  ·  ⟳ refreshing every 5s</Text> : null}
      </Text>
      <Text wrap="truncate">
        {' '}
        <Text dimColor>Server </Text>
        {d.server_name}
        <Text dimColor>  ·  Started </Text>
        {when(ts(d.created_at))} ({ago(ts(d.created_at), now)})<Text dimColor>  ·  Duration </Text>
        {deployDuration(d, now)}
        {!live && d.finished_at ? (
          <Text>
            <Text dimColor>  ·  Finished </Text>
            {when(ts(d.finished_at))}
          </Text>
        ) : null}
      </Text>
      <Text wrap="truncate">
        {' '}
        <Text dimColor>Commit </Text>
        <Text color="magenta">{shortSha(d.commit) || '—'}</Text> {(d.commit_message ?? '').split('\n')[0]}
      </Text>
      <Text wrap="truncate" dimColor>
        {' '}
        {d.deployment_url ? `${baseUrl}${d.deployment_url}` : ''}
      </Text>
      <Text> </Text>
      <Text wrap="truncate">
        {' '}
        <Text bold>Build output</Text>
        <Text dimColor>
          {' '}
          {ls?.available ? `(${ls.truncated ? 'tail, ' : ''}${position(lines.length, paneH, off)})` : '(not available)'}
        </Text>
        {hscroll ? <Text dimColor>  ·  → {hscroll}</Text> : null}
      </Text>
      <Text dimColor>{'─'.repeat(Math.max(0, width))}</Text>
      <LogPane lines={lines} width={width} height={paneH} offset={off} hscroll={hscroll} />
    </Box>
  );
}
