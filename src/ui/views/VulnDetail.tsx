import { Box, Text, useInput } from 'ink';
import { useMemo, useRef, useState } from 'react';
import type { State, Store } from '../../data/store.js';
import type { VulnFinding } from '../../mcp/types.js';
import { ago, fit, securityColor, securityLabel, severityColor, ts } from '../../format.js';
import { move, useAsync, useNow, windowStart } from '../hooks.js';
import { ListRow } from '../ListRow.js';
import { H, sortKey, sortLabel, sortRows, type Sort, type SortCol } from '../sort.js';

const SEVERITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, negligible: 4, unknown: 5 };

const COLS: SortCol<VulnFinding>[] = [
  { id: 'severity', label: 'SEVERITY', value: (f) => SEVERITY_RANK[f.severity] ?? 9 },
  { id: 'id', label: 'ID', value: (f) => f.display_id ?? f.id },
  { id: 'kev', label: 'KEV', value: (f) => (f.kev ? 1 : 0), desc: true },
  { id: 'epss', label: 'EPSS', value: (f) => f.epss, desc: true },
  { id: 'package', label: 'PACKAGE', value: (f) => f.package },
  { id: 'version', label: 'VERSION', value: (f) => f.version },
  { id: 'fixed', label: 'FIXED IN', value: (f) => f.fixed_in },
];

type Show = 'all' | 'fixable' | 'critical' | 'no_fix' | 'kev';
const SHOWS: Show[] = ['all', 'fixable', 'critical', 'no_fix', 'kev'];
const SHOW_LABEL: Record<Show, string> = {
  all: 'all',
  fixable: 'with a fix',
  critical: 'critical + high with a fix',
  no_fix: 'no fix yet',
  kev: 'known exploited (this page)',
};
/** Server-side filters of each view (KEV can only be filtered on the loaded page). */
const QUERY: Record<Show, { state?: string; severity?: string }> = {
  all: {},
  fixable: { state: 'fixed' },
  critical: { state: 'fixed', severity: 'critical,high' },
  no_fix: { state: 'no_fix' },
  kev: {},
};
const PER_PAGE = 200;

/** Scanned images and vulnerabilities of one resource, worst first. */
export function VulnDetail({
  s,
  store,
  target,
  width,
  height,
  active,
  onBack,
  onOpenResource,
  setTyping,
}: {
  s: State;
  store: Store;
  target: { uuid: string; type: string; name: string };
  width: number;
  height: number;
  active: boolean;
  onBack: () => void;
  onOpenResource?: (key: string) => void;
  setTyping: (v: boolean) => void;
}) {
  const now = useNow(10_000);
  const [page, setPage] = useState(1);
  const [show, setShow] = useState<Show>('all');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [typing, setTypingLocal] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [sort, setSort] = useState<Sort>({ col: 'severity', desc: false });
  const res = useAsync(`vuln:${target.uuid}:${show}:${search}:${page}`, () =>
    store.vulnDetail(target, { page, perPage: PER_PAGE, search, ...QUERY[show] }),
  );
  const d = res.data;

  // Coolify returns them worst first; the chosen column sorts the loaded page.
  const rows = useMemo(() => sortRows((d?.findings ?? []).filter((f) => show !== 'kev' || f.kev), COLS, sort), [d, show, sort]);

  const summary = s.security.find((v) => v.uuid === target.uuid);
  const sec = d?.security ?? summary?.security;
  const images = d?.images ?? [];
  const resource = s.resources.find((r) => r.uuid === target.uuid);
  const total = d?.pagination?.total ?? d?.findings.length ?? 0;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));

  const headH = 4 + Math.min(images.length, 4) + 2;
  const listH = Math.max(1, height - headH - 4);
  const cur = Math.min(cursor, Math.max(0, rows.length - 1));
  const start = useRef(0);
  start.current = windowStart(cur, rows.length, listH, start.current);
  const sel: VulnFinding | undefined = rows[cur];

  useInput(
    (input, key) => {
      if (typing) {
        if (key.return) {
          setPage(1);
          setCursor(0);
          setSearch(draft.trim());
          setTypingLocal(false);
          return setTyping(false);
        }
        if (key.escape) {
          setDraft(search);
          setTypingLocal(false);
          return setTyping(false);
        }
        if (key.backspace || key.delete) return setDraft((f) => f.slice(0, -1));
        if (input && !key.ctrl && !key.meta) setDraft((f) => f + input);
        return;
      }
      if (key.escape) {
        if (search || show !== 'all') {
          setSearch('');
          setDraft('');
          setPage(1);
          return setShow('all');
        }
        return onBack();
      }
      const next = move(cur, rows.length, key, input, listH);
      if (next !== undefined) return setCursor(next);
      if (input === 'f') {
        setCursor(0);
        setPage(1);
        return setShow((x) => SHOWS[(SHOWS.indexOf(x) + 1) % SHOWS.length]);
      }
      if (input === '/') {
        setDraft(search);
        setTypingLocal(true);
        return setTyping(true);
      }
      if (input === ']' && page < pages) {
        setCursor(0);
        return setPage(page + 1);
      }
      if (input === '[' && page > 1) {
        setCursor(0);
        return setPage(page - 1);
      }
      if (input === 'o' && resource && onOpenResource) return onOpenResource(resource.key);
      const ns = sortKey(input, COLS, sort);
      if (ns) {
        setCursor(0);
        return setSort(ns);
      }
      if (input === 'r') void res.reload();
    },
    { isActive: active },
  );

  const W = { sev: 9, id: 20, kev: 4, epss: 6, pkg: 26, ver: 22, fix: 18 };
  const titleW = Math.max(10, width - (W.sev + W.id + W.kev + W.epss + W.pkg + W.ver + W.fix + 9));

  return (
    <Box flexDirection="column" width={width} height={height} overflow="hidden">
      <Text wrap="truncate">
        {' '}
        <Text bold color="cyan">
          {target.name}
        </Text>
        <Text dimColor>  ·  {target.type}  ·  </Text>
        {sec ? (
          <Text color={securityColor(sec.status)} bold>
            {sec.any_exploited ? '☣ ' : ''}
            {sec.label ?? securityLabel(sec.status)}
          </Text>
        ) : null}
        {sec?.checked_at ? <Text dimColor>  ·  checked {ago(ts(sec.checked_at), now)}</Text> : null}
        {res.loading ? <Text dimColor>  ·  loading…</Text> : null}
      </Text>
      <Text wrap="truncate">
        {' '}
        <Text dimColor>Coolify summary: </Text>
        <Text color="red">{sec?.critical_count ?? 0} critical</Text>
        <Text dimColor> · </Text>
        <Text color="magenta">{sec?.high_count ?? 0} high</Text>
        <Text dimColor> · </Text>
        <Text color="yellow">{sec?.medium_count ?? 0} medium</Text>
        <Text dimColor> · </Text>
        <Text color={sec?.exploited_count ? 'red' : undefined}>{sec?.exploited_count ?? 0} known exploited</Text>

        {d?.off_reason ? <Text color="yellow"> · scanning off: {d.off_reason}</Text> : null}
      </Text>
      <Text wrap="truncate">
        {' '}
        <Text dimColor>Action  </Text>
        {sec?.action ?? sec?.check_reason ?? '—'}
      </Text>
      {res.error ? (
        <Text color="red" wrap="truncate">
          {' ✘ '}
          {res.error}
        </Text>
      ) : (
        <Text> </Text>
      )}
      <Text bold> Images ({images.length})</Text>
      {images.slice(0, 4).map((im) => (
        <Text key={im.image_ref} wrap="truncate">
          {'  '}
          <Text color={securityColor(im.security_status ?? '')}>{fit(securityLabel(im.security_status ?? '?'), 14)}</Text>
          <Text dimColor>{fit(im.scan_status ?? '', 10)}</Text>
          {fit(im.scanned_at ? ago(ts(im.scanned_at), now) : '—', 9)} {im.image_ref}
          {im.truncated ? <Text color="yellow"> (truncated)</Text> : null}
          {im.error_code ? <Text color="red"> {im.error_code}</Text> : null}
        </Text>
      ))}
      {images.length > 4 ? <Text dimColor>   … {images.length - 4} more</Text> : null}
      <Text> </Text>
      <Text wrap="truncate">
        {' '}
        <Text bold>Vulnerabilities</Text>
        <Text dimColor>  ·  Show </Text>
        <Text color={show !== 'all' ? 'yellow' : undefined}>{SHOW_LABEL[show]}</Text>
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
          {sort.col !== 'severity' || sort.desc ? `sort ${sortLabel(COLS, sort)} (this page)  ·  ` : ''}
          {rows.length} shown of {total}
          {pages > 1 ? `  ·  page ${page}/${pages} ([ ])` : ''}
        </Text>
      </Text>
      <Text wrap="truncate">
        {' '}
        <H label="SEVERITY" w={W.sev} id="severity" sort={sort} /> <H label="ID" w={W.id} id="id" sort={sort} /> <H label="KEV" w={W.kev} id="kev" sort={sort} />
        <H label="EPSS" w={W.epss} id="epss" sort={sort} align="right" /> <H label="PACKAGE" w={W.pkg} id="package" sort={sort} />{' '}
        <H label="VERSION" w={W.ver} id="version" sort={sort} /> <H label="FIXED IN" w={W.fix} id="fixed" sort={sort} /> <H label="TITLE" w={5} />
      </Text>
      {rows.slice(start.current, start.current + listH).map((f, i) => {
        const on = active && start.current + i === cur;
        return (
          <ListRow key={`${f.id}:${f.package}:${f.image_ref}:${i}`} selected={on}>
            {' '}
            <Text color={severityColor(f.severity)} bold={f.severity === 'critical'}>
              {fit(f.severity, W.sev)}
            </Text>{' '}
            {fit(f.display_id ?? f.id, W.id)} <Text color="red">{fit(f.kev ? 'KEV' : '', W.kev)}</Text>
            {fit(f.epss !== undefined && f.epss !== null ? `${Math.round(f.epss * 100)}%` : '', W.epss, 'right')} {fit(f.package ?? '', W.pkg)}{' '}
            <Text dimColor={!on}>{fit(f.version ?? '', W.ver)}</Text> <Text color={f.fixed_in ? 'green' : 'gray'}>{fit(f.fixed_in ?? 'no fix', W.fix)}</Text>
            {fit(f.title ?? '', titleW)}
          </ListRow>
        );
      })}
      <Box flexGrow={1} />
      <Text wrap="truncate" dimColor>
        {' '}
        {sel ? `${sel.advisory_url ?? ''}${sel.image_ref ? `  ·  ${sel.image_ref}` : ''}` : ''}
      </Text>
    </Box>
  );
}
