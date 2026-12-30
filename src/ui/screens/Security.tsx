import { Box, Text, useInput } from 'ink';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { State } from '../../data/store.js';
import type { VulnResource } from '../../mcp/types.js';
import { ago, fit, SECURITY_ORDER, securityColor, securityLabel, ts } from '../../format.js';
import { move, useNow, windowStart } from '../hooks.js';
import { ListRow } from '../ListRow.js';
import { H, sortKey, sortLabel, sortRows, type Sort, type SortCol } from '../sort.js';

const rank = (st: string) => {
  const i = (SECURITY_ORDER as readonly string[]).indexOf(st);
  return i < 0 ? 99 : i;
};

function securityCols(serverName: Map<string, string>): SortCol<VulnResource>[] {
  return [
    // Worst first: exploited, then by status, then by critical and high counts.
    {
      id: 'status',
      label: 'STATUS',
      value: (v) => (v.security.any_exploited ? 0 : 1) * 1e9 + rank(v.security.status) * 1e7 - (v.security.critical_count ?? 0) * 1e3 - Math.min(999, v.security.high_count ?? 0),
    },
    { id: 'name', label: 'RESOURCE', value: (v) => v.name },
    { id: 'type', label: 'TYPE', value: (v) => v.type },
    { id: 'server', label: 'SERVER', value: (v) => serverName.get(v.server_uuid ?? '') },
    { id: 'kev', label: 'KEV', value: (v) => v.security.exploited_count ?? 0, desc: true },
    { id: 'crit', label: 'CRIT', value: (v) => v.security.critical_count ?? 0, desc: true },
    { id: 'high', label: 'HIGH', value: (v) => v.security.high_count ?? 0, desc: true },
    { id: 'med', label: 'MED', value: (v) => v.security.medium_count ?? 0, desc: true },
    { id: 'images', label: 'IMAGES', value: (v) => v.images?.update, desc: true },
    { id: 'checked', label: 'CHECKED', value: (v) => ts(v.security.checked_at) },
  ];
}

type Show = 'problems' | 'all' | (typeof SECURITY_ORDER)[number];
const SHOWS: Show[] = ['problems', 'all', ...SECURITY_ORDER];
const PROBLEMS = new Set(['update_now', 'update_available', 'no_fix', 'check_needed']);

const num = (n?: number) => (n ? String(n) : '·');

/** Image vulnerability status of every resource (Coolify's scans), worst first. */
export function Security({
  s,
  width,
  height,
  active,
  onOpen,
  setTyping,
  focus,
}: {
  s: State;
  width: number;
  height: number;
  active: boolean;
  onOpen: (v: VulnResource) => void;
  setTyping: (v: boolean) => void;
  /** Resource to put the cursor on (from an alert). */
  focus?: string;
}) {
  const now = useNow(10_000);
  const [cursorUuid, setCursorUuid] = useState<string | undefined>(focus);
  const [show, setShow] = useState<Show>(focus ? 'all' : 'problems');
  const [filter, setFilter] = useState('');
  const [typing, setTypingLocal] = useState(false);
  const [sort, setSort] = useState<Sort>({ col: 'status', desc: false });
  useEffect(() => setTyping(typing), [typing, setTyping]);
  useEffect(() => () => setTyping(false), [setTyping]);

  const serverName = useMemo(() => new Map(s.servers.map((x) => [x.uuid, x.name])), [s.servers]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const v of s.security) c[v.security.status] = (c[v.security.status] ?? 0) + 1;
    return c;
  }, [s.security]);

  const cols = useMemo(() => securityCols(serverName), [serverName]);
  const rows = useMemo(() => {
    const q = filter.toLowerCase();
    const list = s.security
      .filter((v) => (show === 'all' ? true : show === 'problems' ? PROBLEMS.has(v.security.status) : v.security.status === show))
      .filter((v) => !q || [v.name, v.type, serverName.get(v.server_uuid ?? '') ?? '', v.security.action ?? ''].some((f) => f.toLowerCase().includes(q)));
    // Worst first, then the chosen column.
    return sortRows(sortRows(list, cols, { col: 'status', desc: false }), cols, sort);
  }, [s.security, show, filter, serverName, cols, sort]);

  const actionH = 3;
  const listH = Math.max(1, height - 3 - actionH);
  const idx = rows.findIndex((v) => v.uuid === cursorUuid);
  const cur = idx >= 0 ? idx : 0;
  const start = useRef(0);
  start.current = windowStart(cur, rows.length, listH, start.current);
  const sel = rows[cur];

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
      if (next !== undefined) return setCursorUuid(rows[next]?.uuid);
      if (key.return && sel) return onOpen(sel);
      if (input === 'f') return setShow((x) => SHOWS[(SHOWS.indexOf(x) + 1) % SHOWS.length]);
      if (input === '/') return setTypingLocal(true);
      const ns = sortKey(input, cols, sort);
      if (ns) return setSort(ns);
      if (key.escape) {
        setFilter('');
        setShow('problems');
      }
    },
    { isActive: active },
  );

  const W = { status: 14, name: 34, type: 11, server: 22, n: 6, img: 6, checked: 9 };
  const actW = Math.max(10, width - (W.status + W.name + W.type + W.server + W.n * 4 + W.img + W.checked + 12));

  return (
    <Box flexDirection="column" width={width} height={height} overflow="hidden">
      <Text wrap="truncate">
        {' '}
        {SECURITY_ORDER.map((st) => (
          <Text key={st}>
            <Text color={counts[st] ? securityColor(st) : 'gray'} bold={show === st}>
              {counts[st] ?? 0} {securityLabel(st)}
            </Text>
            <Text dimColor>  ·  </Text>
          </Text>
        ))}
        <Text dimColor>Show </Text>
        <Text color={show !== 'problems' ? 'yellow' : undefined}>{show === 'problems' ? 'problems' : securityLabel(show)}</Text>
        <Text dimColor>  ·  Filter </Text>
        {typing ? (
          <Text color="yellow">
            /{filter}
            <Text inverse> </Text>
          </Text>
        ) : (
          <Text color={filter ? 'yellow' : undefined}>{filter ? `/${filter}` : '—'}</Text>
        )}
        <Text dimColor>  ·  Sort </Text>
        {sortLabel(cols, sort)}
        <Text dimColor>  ·  {rows.length} shown</Text>
      </Text>
      <Text wrap="truncate">
        {' '}
        <H label="STATUS" w={W.status} id="status" sort={sort} /> <H label="RESOURCE" w={W.name} id="name" sort={sort} />{' '}
        <H label="TYPE" w={W.type} id="type" sort={sort} /> <H label="SERVER" w={W.server} id="server" sort={sort} />{' '}
        <H label="KEV" w={W.n} id="kev" sort={sort} align="right" />
        <H label="CRIT" w={W.n} id="crit" sort={sort} align="right" />
        <H label="HIGH" w={W.n} id="high" sort={sort} align="right" />
        <H label="MED" w={W.n} id="med" sort={sort} align="right" /> <H label="IMAGES" w={W.img} id="images" sort={sort} align="right" />{' '}
        <H label="CHECKED" w={W.checked} id="checked" sort={sort} align="right" />
        {'  '}
        <H label="ACTION" w={6} />
      </Text>
      {!rows.length ? (
        <Text dimColor>
          {' '}
          {s.updated.security ? (s.security.length ? 'Nothing matches.' : 'No scan results: image scanning may be off for this team.') : s.errors.security ? `✘ ${s.errors.security}` : 'Loading scan results…'}
        </Text>
      ) : null}
      {rows.slice(start.current, start.current + listH).map((v) => {
        const on = active && v.uuid === sel?.uuid;
        const x = v.security;
        return (
          <ListRow key={v.uuid} selected={on}>
            {' '}
            <Text color={securityColor(x.status)} bold={x.status === 'update_now'}>
              {fit((x.any_exploited ? '☣ ' : '') + securityLabel(x.status), W.status)}
            </Text>{' '}
            {fit(v.name, W.name)} <Text dimColor={!on}>{fit(v.type, W.type)}</Text> <Text dimColor={!on}>{fit(serverName.get(v.server_uuid ?? '') ?? '?', W.server)}</Text>{' '}
            <Text color={x.exploited_count ? 'red' : 'gray'}>{fit(num(x.exploited_count), W.n, 'right')}</Text>
            <Text color={x.critical_count ? 'red' : 'gray'}>{fit(num(x.critical_count), W.n, 'right')}</Text>
            <Text color={x.high_count ? 'magenta' : 'gray'}>{fit(num(x.high_count), W.n, 'right')}</Text>
            <Text color={x.medium_count ? 'yellow' : 'gray'}>{fit(num(x.medium_count), W.n, 'right')}</Text>{' '}
            {fit(v.images?.total ? `${v.images.update ?? 0}/${v.images.total}` : '—', W.img, 'right')} <Text dimColor={!on}>{fit(x.checked_at ? ago(ts(x.checked_at), now) : '—', W.checked, 'right')}</Text>
            {'  '}
            {fit(x.action ?? x.check_reason ?? '', actW)}
          </ListRow>
        );
      })}
      <Box flexGrow={1} />
      <Text dimColor>{'─'.repeat(width)}</Text>
      {sel ? (
        <Box flexDirection="column" height={actionH - 1}>
          <Text wrap="truncate">
            {' '}
            <Text bold>{sel.name}</Text>
            <Text dimColor>: </Text>
            {sel.security.action ?? sel.security.check_reason ?? sel.security.label ?? securityLabel(sel.security.status)}
          </Text>
          <Text wrap="truncate" dimColor>
            {' '}
            {(sel.security.actions ?? [])
              .map((a) => a.sentence)
              .filter(Boolean)
              .slice(0, 3)
              .join('  ·  ') || 'KEV = known exploited · KEV CRIT HIGH MED = Coolify’s summary counts · IMAGES = images to update / scanned'}
          </Text>
        </Box>
      ) : (
        <Box height={actionH - 1} />
      )}
    </Box>
  );
}
