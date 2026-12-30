import { Box, Text, useInput } from 'ink';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { State, Store } from '../../data/store.js';
import type { AuditEvent } from '../../mcp/types.js';
import { describeChanges, describeFields, fit, sourceColor, ts, when } from '../../format.js';
import { move, useAsync, windowStart } from '../hooks.js';
import { ListRow } from '../ListRow.js';
import { H, sortKey, sortLabel, sortRows, type Sort, type SortCol } from '../sort.js';

type Show = 'changes' | 'all' | 'ui' | 'api' | 'mcp' | 'webhook';
const SHOWS: Show[] = ['changes', 'all', 'ui', 'api', 'mcp', 'webhook'];
const SHOW_LABEL: Record<Show, string> = {
  changes: 'changes (no MCP reads)',
  all: 'everything',
  ui: 'web UI',
  api: 'REST API',
  mcp: 'MCP',
  webhook: 'webhooks',
};
const LIVE_MS = 15_000;
const DETAIL_H = 7;

/** Where Enter goes from an event: the resource or the deployment it is about. */
export interface ActivityTarget {
  resourceUuid?: string;
  deploymentUuid?: string;
}

function targetOf(e: AuditEvent): ActivityTarget {
  const m = (e.metadata ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  return {
    deploymentUuid: str(m.deployment_uuid),
    resourceUuid:
      str(e.resource_uuid) ??
      str(m.application_uuid) ??
      str(m.service_uuid) ??
      str(m.resource_uuid) ??
      Object.entries(m).find(([k, v]) => /^standalone_.*_uuid$/.test(k) && typeof v === 'string')?.[1] as string | undefined,
  };
}

const p2 = (n: number) => String(n).padStart(2, '0');
/** "DD/MM/YYYY HH:MM:SS", local time. */
const stamp = (t: number) => {
  const d = new Date(t);
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
};

const actor = (e: AuditEvent) =>
  (e.actor_name ?? e.actor_type ?? '') + (e.actor_token_name ? ` (${e.actor_token_name})` : '');

const shortEvent = (e: AuditEvent) => e.event.replace(/^(ui|api|mcp|webhook|system|scheduler)\./, '');
const resourceName = (e: AuditEvent) => e.resource_name ?? (e.metadata?.server_name as string | undefined) ?? '';

const COLS: SortCol<AuditEvent>[] = [
  { id: 'time', label: 'TIME', value: (e) => e.id, desc: true },
  { id: 'source', label: 'SOURCE', value: (e) => e.source },
  { id: 'event', label: 'EVENT', value: shortEvent },
  { id: 'resource', label: 'RESOURCE', value: resourceName },
  { id: 'by', label: 'BY', value: actor },
];

/** Who did what: the team's audit log, refreshed every 15s while open. */
export function Activity({
  s,
  store,
  width,
  height,
  active,
  setTyping,
  onOpen,
}: {
  s: State;
  store: Store;
  width: number;
  height: number;
  active: boolean;
  setTyping: (v: boolean) => void;
  onOpen: (t: ActivityTarget) => boolean;
}) {
  const [show, setShow] = useState<Show>('changes');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [typing, setTypingLocal] = useState(false);
  const [page, setPage] = useState(1);
  const [cursorId, setCursorId] = useState<number>();
  const [sort, setSort] = useState<Sort>({ col: 'time', desc: true });
  useEffect(() => setTyping(typing), [typing, setTyping]);
  useEffect(() => () => setTyping(false), [setTyping]);

  const res = useAsync(
    `audit:${show}:${search}:${page}`,
    async (): Promise<{ rows: AuditEvent[]; total?: number; lastPage?: number }> => {
      if (show === 'changes') return { rows: await store.auditChanges(search || undefined) };
      const p = await store.auditEvents({ source: show === 'all' ? undefined : show, search: search || undefined, page, perPage: 100 });
      return { rows: p.data ?? [], total: p.total, lastPage: p.last_page };
    },
    page === 1 ? LIVE_MS : 0,
  );
  // Sorts the loaded events; the log itself is read newest first.
  const rows = useMemo(() => sortRows(sortRows(res.data?.rows ?? [], COLS, { col: 'time', desc: true }), COLS, sort), [res.data, sort]);
  const lastPage = res.data?.lastPage ?? 1;

  const listH = Math.max(1, height - 3 - DETAIL_H);
  const idx = rows.findIndex((e) => e.id === cursorId);
  const cur = idx >= 0 ? idx : 0;
  const start = useRef(0);
  start.current = windowStart(cur, rows.length, listH, start.current);
  const sel = rows[cur];
  const known = useMemo(() => new Set(s.resources.map((r) => r.uuid)), [s.resources]);

  useInput(
    (input, key) => {
      if (typing) {
        if (key.return) {
          setPage(1);
          setSearch(draft.trim());
          return setTypingLocal(false);
        }
        if (key.escape) {
          setDraft(search);
          return setTypingLocal(false);
        }
        if (key.backspace || key.delete) return setDraft((f) => f.slice(0, -1));
        if (input && !key.ctrl && !key.meta) setDraft((f) => f + input);
        return;
      }
      const next = move(cur, rows.length, key, input, listH);
      if (next !== undefined) return setCursorId(rows[next]?.id);
      if (key.return && sel) {
        if (!onOpen(targetOf(sel))) store.notify('Nothing to open for this event.');
        return;
      }
      if (input === 'f') {
        setPage(1);
        setCursorId(undefined);
        return setShow((x) => SHOWS[(SHOWS.indexOf(x) + 1) % SHOWS.length]);
      }
      if (input === '/') {
        setDraft(search);
        return setTypingLocal(true);
      }
      if (input === ']' && show !== 'changes' && page < lastPage) return setPage(page + 1);
      if (input === '[' && page > 1) return setPage(page - 1);
      if (input === 'r') return void res.reload();
      const ns = sortKey(input, COLS, sort);
      if (ns) return setSort(ns);
      if (key.escape) {
        setSearch('');
        setDraft('');
        setPage(1);
        setShow('changes');
      }
    },
    { isActive: active },
  );

  const W = width >= 140 ? { when: 12, source: 9, event: 32, res: 34, actor: 26 } : { when: 12, source: 9, event: 24, res: 26, actor: 18 };
  const descW = Math.max(10, width - (W.when + W.source + W.event + W.res + W.actor + 6));

  const t = sel ? targetOf(sel) : undefined;
  const fields = sel ? [...describeFields(sel.metadata), ...describeChanges(sel.changes)] : [];
  const fieldsTxt = fields.map(([k, v]) => `${k}: ${v}`).join('  ·  ');

  return (
    <Box flexDirection="column" width={width} height={height} overflow="hidden">
      <Text wrap="truncate">
        {' '}
        <Text dimColor>Show </Text>
        <Text color={show !== 'changes' ? 'yellow' : undefined}>{SHOW_LABEL[show]}</Text>
        <Text dimColor>  ·  Search </Text>
        {typing ? (
          <Text color="yellow">
            /{draft}
            <Text inverse> </Text>
          </Text>
        ) : (
          <Text color={search ? 'yellow' : undefined}>{search ? `/${search}` : '—'}</Text>
        )}
        <Text dimColor>
          {'  ·  '}
          {sort.col !== 'time' || !sort.desc ? `sort ${sortLabel(COLS, sort)} (loaded events)  ·  ` : ''}
          {rows.length} shown
          {res.data?.total !== undefined ? ` of ${res.data.total}` : ''}
          {show !== 'changes' && lastPage > 1 ? `  ·  page ${page}/${lastPage} ([ ])` : ''}
          {page === 1 ? `  ·  ⟳ every ${LIVE_MS / 1000}s` : ''}
          {res.loading ? '  ·  loading…' : ''}
        </Text>
      </Text>
      <Text wrap="truncate">
        {' '}
        <H label="TIME" w={W.when} id="time" sort={sort} />
        <H label="SOURCE" w={W.source} id="source" sort={sort} /> <H label="EVENT" w={W.event} id="event" sort={sort} />{' '}
        <H label="RESOURCE" w={W.res} id="resource" sort={sort} /> <H label="BY" w={W.actor} id="by" sort={sort} /> <H label="DESCRIPTION" w={11} />
      </Text>
      {res.error ? (
        <Text color="red" wrap="truncate">
          {' ✘ '}
          {res.error}
        </Text>
      ) : null}
      {!rows.length && !res.error ? <Text dimColor> {res.loading ? 'Loading the audit log…' : 'No events.'}</Text> : null}
      {rows.slice(start.current, start.current + listH).map((e) => {
        const on = active && e.id === sel?.id;
        const level = e.level === 'error' ? 'red' : e.level === 'warning' ? 'yellow' : undefined;
        return (
          <ListRow key={e.id} selected={on}>
            {' '}
            {fit(when(ts(e.created_at)), W.when)}
            <Text color={sourceColor(e.source)}>{fit(e.source, W.source)}</Text> <Text color={level}>{fit(shortEvent(e), W.event)}</Text>{' '}
            <Text color={known.has(targetOf(e).resourceUuid ?? '') ? 'cyan' : undefined}>{fit(resourceName(e), W.res)}</Text>{' '}
            <Text dimColor={!on}>{fit(actor(e), W.actor)}</Text> {fit(e.description ?? '', descW)}
          </ListRow>
        );
      })}
      <Box flexGrow={1} />
      <Text dimColor>{'─'.repeat(width)}</Text>
      {sel ? (
        <Box flexDirection="column" height={DETAIL_H - 1} overflow="hidden">
          <Text wrap="truncate">
            {' '}
            <Text bold>{sel.event}</Text>
            <Text dimColor>  ·  {stamp(ts(sel.created_at))}  ·  </Text>
            {actor(sel) || '—'}
            {sel.ip_address ? <Text dimColor>  ·  {sel.ip_address}</Text> : null}
            {t?.deploymentUuid ? <Text color="cyan">  ·  ⏎ deployment</Text> : t?.resourceUuid && known.has(t.resourceUuid) ? <Text color="cyan">  ·  ⏎ resource</Text> : null}
          </Text>
          <Text wrap="wrap" dimColor>
            {' '}
            {fieldsTxt.slice(0, Math.max(0, (width - 2) * (DETAIL_H - 2))) || 'no details'}
          </Text>
        </Box>
      ) : (
        <Box height={DETAIL_H - 1} />
      )}
    </Box>
  );
}
