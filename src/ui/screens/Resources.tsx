import { Box, Text, useInput } from 'ink';
import { useMemo, useRef } from 'react';
import type { ResourceView, State } from '../../data/store.js';
import { dur, fit, isRunning, statusColor } from '../../format.js';
import { move, windowStart } from '../hooks.js';
import { ListRow } from '../ListRow.js';
import { H, sortKey, sortLabel, sortRows, type Sort, type SortCol } from '../sort.js';

export interface ResourcesUi {
  cursorKey?: string;
  flags: Set<string>;
  filter: string;
  typing: boolean;
  server?: string;
  /** none = one flat list, sorted across servers. */
  group: 'server' | 'project' | 'none';
  sort: Sort;
}

export const initialResourcesUi: ResourcesUi = { flags: new Set(), filter: '', typing: false, group: 'server', sort: { col: 'name', desc: false } };

type Line = { header: string; count: number } | { item: ResourceView };

/** Time since the last start, only for what is running (a stopped container has no uptime). */
const upFor = (s: State, r: ResourceView, now: number) => {
  const since = s.uptime[r.uuid]?.since;
  return since && isRunning(r.status) ? now - since : undefined;
};

const GROUPS: ResourcesUi['group'][] = ['server', 'project', 'none'];
const envOf = (second: string, env: string) => (env ? `${second}/${env}` : second);

function resourceCols(s: State, group: ResourcesUi['group'], now: number): SortCol<ResourceView>[] {
  const cols: SortCol<ResourceView>[] = [
    { id: 'name', label: 'NAME', value: (r) => r.name },
    group === 'project'
      ? { id: 'where', label: 'SERVER / ENV', value: (r) => envOf(r.serverName, r.env) }
      : { id: 'where', label: 'PROJECT / ENV', value: (r) => envOf(r.project, r.env) },
  ];
  if (group === 'none') cols.push({ id: 'server', label: 'SERVER', value: (r) => r.serverName });
  cols.push(
    { id: 'type', label: 'TYPE', value: (r) => r.type },
    // Down first, then by status text.
    { id: 'status', label: 'STATUS', value: (r) => `${isRunning(r.status) ? 1 : 0}${r.status}` },
    // Longest running first: the containers that have grown the most since their last restart.
    { id: 'uptime', label: 'UPTIME', value: (r) => upFor(s, r, now), desc: true },
  );
  return cols;
}

export function Resources({
  s,
  ui,
  setUi,
  width,
  height,
  active,
  onRestart,
  onOpen,
  onLogs,
}: {
  onOpen: (r: ResourceView) => void;
  onLogs?: (r: ResourceView) => void;
  s: State;
  ui: ResourcesUi;
  setUi: (fn: (u: ResourcesUi) => ResourcesUi) => void;
  width: number;
  height: number;
  active: boolean;
  onRestart?: (items: ResourceView[]) => void;
}) {
  const serverName = ui.server ? s.servers.find((x) => x.uuid === ui.server)?.name : undefined;

  const now = Date.now();
  const cols = useMemo(() => resourceCols(s, ui.group, now), [s, ui.group, now]);
  const items = useMemo(() => {
    const q = ui.filter.toLowerCase();
    const list = s.resources.filter(
      (r) =>
        (!ui.server || r.serverUuid === ui.server) &&
        (!q || [r.name, r.project, r.env, r.serverName, r.status, r.fqdn ?? '', r.type].some((f) => f.toLowerCase().includes(q))),
    );
    const groupKey = ui.group === 'none' ? undefined : (r: ResourceView) => (ui.group === 'server' ? r.serverName : r.project);
    // Name first so that ties of the sorted column stay alphabetical.
    const byName = sortRows(list, cols, { col: 'name', desc: false });
    return sortRows(byName, cols, ui.sort, groupKey);
  }, [s.resources, cols, ui.filter, ui.server, ui.group, ui.sort]);

  const lines = useMemo(() => {
    const out: Line[] = [];
    if (ui.group === 'none') return items.map((item): Line => ({ item }));
    let last: string | undefined;
    for (const it of items) {
      const g = ui.group === 'server' ? it.serverName : it.project;
      if (g !== last) {
        out.push({ header: g, count: items.filter((x) => (ui.group === 'server' ? x.serverName : x.project) === g).length });
        last = g;
      }
      out.push({ item: it });
    }
    return out;
  }, [items, ui.group]);

  const cursor = Math.max(0, items.findIndex((x) => x.key === ui.cursorKey));
  const listH = Math.max(1, height - 2);
  const cursorLine = lines.findIndex((l) => 'item' in l && l.item.key === items[cursor]?.key);
  const start = useRef(0);
  start.current = windowStart(Math.max(0, cursorLine), lines.length, listH, start.current);
  // Keep the group header visible when the first item of the window is selected.
  if (cursorLine > 0 && start.current === cursorLine && 'header' in lines[cursorLine - 1]) start.current--;

  const flagged = s.resources.filter((r) => ui.flags.has(r.key));

  useInput(
    (input, key) => {
      if (ui.typing) {
        if (key.return) return setUi((u) => ({ ...u, typing: false }));
        if (key.escape) return setUi((u) => ({ ...u, typing: false, filter: '' }));
        if (key.backspace || key.delete) return setUi((u) => ({ ...u, filter: u.filter.slice(0, -1) }));
        if (input && !key.ctrl && !key.meta && !key.upArrow && !key.downArrow) setUi((u) => ({ ...u, filter: u.filter + input }));
        return;
      }
      const next = move(cursor, items.length, key, input, listH);
      if (next !== undefined) return setUi((u) => ({ ...u, cursorKey: items[next].key }));
      const cur = items[cursor];
      if (input === ' ' && cur) {
        return setUi((u) => {
          const flags = new Set(u.flags);
          if (flags.has(cur.key)) flags.delete(cur.key);
          else flags.add(cur.key);
          return { ...u, flags };
        });
      }
      if (input === 'a') {
        return setUi((u) => {
          const all = items.length > 0 && items.every((x) => u.flags.has(x.key));
          const flags = new Set(u.flags);
          for (const x of items) {
            if (all) flags.delete(x.key);
            else flags.add(x.key);
          }
          return { ...u, flags };
        });
      }
      if (key.return && cur) return onOpen(cur);
      if (input === 'l' && cur && onLogs) return onLogs(cur);
      if (input === '/') return setUi((u) => ({ ...u, typing: true }));
      if (input === 'g')
        return setUi((u) => {
          const group = GROUPS[(GROUPS.indexOf(u.group) + 1) % GROUPS.length];
          // The SERVER column only exists in the flat list.
          return { ...u, group, sort: u.sort.col === 'server' && group !== 'none' ? { col: 'name', desc: false } : u.sort };
        });
      const ns = sortKey(input, cols, ui.sort);
      if (ns) return setUi((u) => ({ ...u, sort: ns }));
      if (key.escape) {
        return setUi((u) => (u.server ? { ...u, server: undefined } : { ...u, filter: '' }));
      }
      if (input === 'r' && onRestart) {
        const targets = flagged.length ? flagged : cur ? [cur] : [];
        if (targets.length) onRestart(targets);
      }
    },
    { isActive: active },
  );

  const W = { flag: 5, proj: 28, server: ui.group === 'none' ? 22 : 0, type: 11, status: 17, up: 9, act: 20 };
  const nameW = Math.max(16, width - (W.flag + W.proj + W.server + (W.server ? 1 : 0) + W.type + W.status + W.up + W.act + 6));

  return (
    <Box flexDirection="column" height={height} width={width} overflow="hidden">
      <Text wrap="truncate">
        {' '}
        <Text dimColor>Server </Text>
        <Text color={serverName ? 'yellow' : undefined}>{serverName ?? 'all'}</Text>
        <Text dimColor>  ·  Filter </Text>
        {ui.typing ? (
          <Text color="yellow">
            /{ui.filter}
            <Text inverse> </Text>
          </Text>
        ) : (
          <Text color={ui.filter ? 'yellow' : undefined}>{ui.filter ? `/${ui.filter}` : '—'}</Text>
        )}
        <Text dimColor>  ·  Group </Text>
        {ui.group}
        <Text dimColor>  ·  Sort </Text>
        {sortLabel(cols, ui.sort)}
        <Text dimColor>  ·  Showing </Text>
        {items.length}/{s.resources.length}
        <Text dimColor>  ·  Flagged </Text>
        <Text color={flagged.length ? 'yellow' : undefined}>{flagged.length}</Text>
      </Text>
      <Text wrap="truncate">
        {fit('', W.flag)}
        <H label="NAME" w={nameW} id="name" sort={ui.sort} /> <H label={cols[1].label} w={W.proj} id="where" sort={ui.sort} />{' '}
        {W.server ? (
          <Text>
            <H label="SERVER" w={W.server} id="server" sort={ui.sort} />{' '}
          </Text>
        ) : null}
        <H label="TYPE" w={W.type} id="type" sort={ui.sort} /> <H label="STATUS" w={W.status} id="status" sort={ui.sort} />{' '}
        <H label="UPTIME" w={W.up} id="uptime" sort={ui.sort} align="right" />
      </Text>
      {!s.resources.length ? <Text dimColor> {s.loading.resources ? 'Loading resources…' : 'No resources.'}</Text> : null}
      {s.resources.length > 0 && !items.length ? <Text dimColor> Nothing matches the filter (Esc clears it).</Text> : null}
      {lines.slice(start.current, start.current + listH).map((l) => {
        if ('header' in l) {
          return (
            <Text key={`h:${l.header}`} wrap="truncate" color="cyan" bold>
              {' ▸ '}
              {l.header}
              <Text dimColor> ({l.count})</Text>
            </Text>
          );
        }
        const it = l.item;
        const sel = active && it.key === items[cursor]?.key;
        const up = s.uptime[it.uuid];
        const act = s.actions[it.key];
        const second = ui.group === 'project' ? it.serverName : it.project;
        return (
          <ListRow key={it.key} selected={sel}>
            <Text color={ui.flags.has(it.key) ? 'yellow' : undefined} bold={ui.flags.has(it.key)}>
              {ui.flags.has(it.key) ? ' [x] ' : ' [ ] '}
            </Text>
            {fit(it.name, nameW)} <Text dimColor={!sel}>{fit(envOf(second, it.env), W.proj)}</Text>{' '}
            {W.server ? <Text dimColor={!sel}>{fit(it.serverName, W.server)} </Text> : null}
            <Text dimColor={!sel}>{fit(it.type, W.type)}</Text> <Text color={statusColor(it.status)}>{fit(it.status, W.status)}</Text>{' '}
            <Text>{fit(upFor(s, it, now) !== undefined ? dur(upFor(s, it, now)!) : '—', W.up - 1, 'right')}</Text>
            <Text color="yellow">{up?.autoRestart && isRunning(it.status) ? '↻' : ' '}</Text>{' '}
            {act ? (
              <Text color={act.state === 'error' ? 'red' : act.state === 'ok' ? 'green' : 'yellow'}>
                {fit(`${act.state === 'error' ? '✘' : act.state === 'ok' ? '✔' : '…'} ${act.message}`, W.act)}
              </Text>
            ) : null}
          </ListRow>
        );
      })}
    </Box>
  );
}
