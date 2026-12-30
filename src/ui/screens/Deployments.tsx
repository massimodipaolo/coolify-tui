import { Box, Text, useInput } from 'ink';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { State, Store } from '../../data/store.js';
import type { Deployment } from '../../mcp/types.js';
import { deployColor, deployDuration, fit, isActiveDeployment, shortSha, trigger, ts, when } from '../../format.js';
import { move, useNow, windowStart } from '../hooks.js';
import { ListRow } from '../ListRow.js';
import { H, sortKey, sortLabel, sortRows, type Sort, type SortCol } from '../sort.js';

const seconds = (d: Deployment, now: number) =>
  ((isActiveDeployment(d.status) ? now : ts(d.finished_at ?? d.updated_at)) - ts(d.created_at)) / 1000;

const STATUS_RANK: Record<string, number> = { in_progress: 0, queued: 1, failed: 2, cancelled: 3, finished: 4 };

function deploymentCols(now: number): SortCol<Deployment>[] {
  return [
    { id: 'status', label: 'STATUS', value: (d) => STATUS_RANK[d.status] ?? 9 },
    // Running and queued stay on top of the newest.
    { id: 'started', label: 'STARTED', value: (d) => (isActiveDeployment(d.status) ? 1e15 : 0) + ts(d.created_at), desc: true },
    { id: 'duration', label: 'DURATION', value: (d) => seconds(d, now), desc: true },
    { id: 'app', label: 'APPLICATION', value: (d) => d.application_name },
    { id: 'server', label: 'SERVER', value: (d) => d.server_name },
    { id: 'trigger', label: 'TRIGGER', value: (d) => trigger(d) },
    { id: 'commit', label: 'COMMIT', value: (d) => shortSha(d.commit) },
  ];
}

type Show = 'all' | 'failed' | 'active';
const SHOWS: Show[] = ['all', 'failed', 'active'];
const LIVE_MS = 5000;

/** Deployments in progress/queued and the team's latest deployments; refreshes every 5s while open. */
export function Deployments({
  s,
  store,
  width,
  height,
  active,
  onOpen,
  onCancel,
  setTyping,
}: {
  s: State;
  store: Store;
  width: number;
  height: number;
  active: boolean;
  onOpen: (uuid: string) => void;
  onCancel?: (d: Deployment) => void;
  setTyping: (v: boolean) => void;
}) {
  const now = useNow(1000);
  const [cursor, setCursor] = useState(0);
  const [show, setShow] = useState<Show>('all');
  const [filter, setFilter] = useState('');
  const [typing, setTypingLocal] = useState(false);
  const [sort, setSort] = useState<Sort>({ col: 'started', desc: true });
  const cols = useMemo(() => deploymentCols(now), [now]);

  useEffect(() => {
    const t = setInterval(() => void store.refresh('deployments'), LIVE_MS);
    return () => clearInterval(t);
  }, [store]);
  useEffect(() => setTyping(typing), [typing, setTyping]);
  useEffect(() => () => setTyping(false), [setTyping]);

  const rows = useMemo(() => {
    const seen = new Set<string>();
    const all: Deployment[] = [];
    for (const d of [...s.activeDeployments, ...s.recentDeployments, ...s.failedDeployments]) {
      if (seen.has(d.deployment_uuid)) continue;
      seen.add(d.deployment_uuid);
      all.push(d);
    }
    const q = filter.toLowerCase();
    const newest = sortRows(all, cols, { col: 'started', desc: true });
    return sortRows(newest, cols, sort).filter(
      (d) =>
        (show === 'all' || (show === 'failed' ? d.status === 'failed' : isActiveDeployment(d.status))) &&
        (!q || [d.application_name, d.server_name, d.commit_message ?? '', d.commit ?? '', d.status].some((f) => f.toLowerCase().includes(q))),
    );
  }, [s.activeDeployments, s.recentDeployments, s.failedDeployments, show, filter, cols, sort]);

  const listH = Math.max(1, height - 2);
  const cur = Math.min(cursor, Math.max(0, rows.length - 1));
  const start = useRef(0);
  start.current = windowStart(cur, rows.length, listH, start.current);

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
      const next = move(cur, rows.length, key, input, listH);
      if (next !== undefined) return setCursor(next);
      const d = rows[cur];
      if (key.return && d) return onOpen(d.deployment_uuid);
      if (input === 'x' && d && onCancel && isActiveDeployment(d.status)) return onCancel(d);
      if (input === 'f') {
        setCursor(0);
        return setShow((x) => SHOWS[(SHOWS.indexOf(x) + 1) % SHOWS.length]);
      }
      if (input === '/') return setTypingLocal(true);
      const ns = sortKey(input, cols, sort);
      if (ns) return setSort(ns);
      if (key.escape) {
        setFilter('');
        setShow('all');
      }
    },
    { isActive: active },
  );

  const W = { status: 14, when: 12, dur: 9, app: 36, server: 24, trig: 9, sha: 8 };
  const msgW = Math.max(10, width - (W.status + W.when + W.dur + W.app + W.server + W.trig + W.sha + 8));
  const building = s.activeDeployments.filter((d) => d.status === 'in_progress').length;
  const queued = s.activeDeployments.filter((d) => d.status === 'queued').length;

  return (
    <Box flexDirection="column" width={width} height={height} overflow="hidden">
      <Text wrap="truncate">
        {' '}
        <Text dimColor>Show </Text>
        <Text color={show !== 'all' ? 'yellow' : undefined}>{show}</Text>
        <Text dimColor>  ·  Filter </Text>
        {typing ? (
          <Text color="yellow">
            /{filter}
            <Text inverse> </Text>
          </Text>
        ) : (
          <Text color={filter ? 'yellow' : undefined}>{filter ? `/${filter}` : '—'}</Text>
        )}
        <Text dimColor>  ·  </Text>
        <Text color={building ? 'cyan' : undefined}>{building} building</Text>
        <Text dimColor>, </Text>
        <Text color={queued ? 'yellow' : undefined}>{queued} queued</Text>
        <Text dimColor>  ·  Sort </Text>
        {sortLabel(cols, sort)}
        <Text dimColor>  ·  {rows.length} shown  ·  ⟳ every {LIVE_MS / 1000}s</Text>
      </Text>
      <Text wrap="truncate">
        {' '}
        <H label="STATUS" w={W.status} id="status" sort={sort} />
        <H label="STARTED" w={W.when} id="started" sort={sort} />
        <H label="DURATION" w={W.dur} id="duration" sort={sort} align="right" /> <H label="APPLICATION" w={W.app} id="app" sort={sort} />{' '}
        <H label="SERVER" w={W.server} id="server" sort={sort} /> <H label="TRIGGER" w={W.trig} id="trigger" sort={sort} />
        <H label="COMMIT" w={W.sha} id="commit" sort={sort} />
        <H label="MESSAGE" w={7} />
      </Text>
      {!rows.length ? <Text dimColor> {s.recentDeployments.length ? 'Nothing matches.' : 'Loading deployments…'}</Text> : null}
      {rows.slice(start.current, start.current + listH).map((d) => {
        const sel = active && d.deployment_uuid === rows[cur]?.deployment_uuid;
        return (
          <ListRow key={d.deployment_uuid} selected={sel}>
            {' '}
            <Text color={deployColor(d.status)} bold={isActiveDeployment(d.status)}>
              {fit((isActiveDeployment(d.status) ? '⚙ ' : '') + d.status.replace('_', ' '), W.status)}
            </Text>
            {fit(when(ts(d.created_at)), W.when)}
            {fit(deployDuration(d, now), W.dur, 'right')} {fit(d.application_name, W.app)} <Text dimColor={!sel}>{fit(d.server_name, W.server)}</Text>{' '}
            <Text dimColor={!sel}>{fit(trigger(d), W.trig)}</Text>
            <Text color="magenta">{fit(shortSha(d.commit), W.sha)}</Text>
            {fit((d.commit_message ?? '').split('\n')[0], msgW)}
          </ListRow>
        );
      })}
    </Box>
  );
}
