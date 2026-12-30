import { Box, Text, useInput } from 'ink';
import { useMemo, useRef } from 'react';
import { cleanupSummary, computeAlerts, type Alert } from '../../data/alerts.js';
import type { ServerView, State } from '../../data/store.js';
import { bytes, fit, isRunning, pctColor, resample, spark, ts, when } from '../../format.js';
import { move, windowStart } from '../hooks.js';
import { ListRow } from '../ListRow.js';
import { Splash } from '../Logo.js';
import { H, sortKey, sortRows, type Sort, type SortCol } from '../sort.js';

const memPct = (x: ServerView) => {
  const c = x.metrics?.current;
  return c ? (c.memory_used_bytes / c.memory_total_bytes) * 100 : undefined;
};

/** Sortable columns of the server tables (Dashboard and Servers share one sort). */
export function serverCols(s: State): SortCol<ServerView>[] {
  const res = (x: ServerView) => s.resources.filter((r) => r.serverUuid === x.uuid);
  return [
    { id: 'name', label: 'SERVER', value: (x) => x.name },
    { id: 'cpu', label: 'CPU', value: (x) => x.metrics?.current?.cpu_percent, desc: true },
    { id: 'mem', label: 'MEM', value: memPct, desc: true },
    { id: 'disk', label: 'DISK', value: (x) => x.metrics?.current?.disk_used_percent, desc: true },
    { id: 'free', label: 'FREE', value: (x) => (x.metrics?.current ? x.metrics.current.disk_total_bytes - x.metrics.current.disk_used_bytes : undefined) },
    { id: 'load', label: 'LOAD', value: (x) => x.metrics?.current?.load1, desc: true },
    // Servers with resources down first, then by number of resources.
    { id: 'res', label: 'RES', value: (x) => res(x).filter((r) => !isRunning(r.status)).length * 10_000 + res(x).length, desc: true },
    { id: 'cleanup', label: 'LAST CLEANUP', value: (x) => ts(x.cleanupRuns[0]?.finished_at ?? x.cleanupRuns[0]?.created_at), desc: true },
  ];
}

/** top-style shortcuts of the server tables. */
const SERVER_KEYS: Record<string, string> = { N: 'name', C: 'cpu', M: 'mem', D: 'disk', F: 'free', L: 'load' };

/** Sort keys of the server tables: < > s I, plus N C M D F L to jump to a column (again: reverse). */
export function serverSortKey(input: string, cols: SortCol<ServerView>[], sort: Sort): Sort | undefined {
  const id = SERVER_KEYS[input];
  if (id) {
    const col = cols.find((c) => c.id === id)!;
    return sort.col === id ? { col: id, desc: !sort.desc } : { col: id, desc: !!col.desc };
  }
  return sortKey(input, cols, sort);
}

export function useSortedServers(s: State, sort: Sort) {
  return useMemo(() => {
    const cols = serverCols(s);
    return { cols, servers: sortRows(s.servers, cols, sort) };
  }, [s, sort]);
}

const LEVEL = { error: 'red', warn: 'yellow', info: 'cyan' } as const;

function Meter({ value, series, width, max }: { value?: number; series?: [number, number][]; width: number; max?: number }) {
  if (value === undefined || !Number.isFinite(value)) return <Text dimColor>{fit('—', 5 + width, 'right')}</Text>;
  const color = pctColor(value);
  return (
    <Text>
      <Text color={color}>{fit(`${Math.round(value)}%`, 4, 'right')}</Text>{' '}
      <Text color={color} dimColor>
        {spark(resample(series, width), width, max)}
      </Text>
    </Text>
  );
}

export function ServerRow({ srv, s, sel, sw, cleanupW }: { srv: ServerView; s: State; sel: boolean; sw: number; cleanupW: number }) {
  const c = srv.metrics?.current ?? undefined;
  const res = s.resources.filter((r) => r.serverUuid === srv.uuid);
  const down = res.filter((r) => !isRunning(r.status)).length;
  const proxy = srv.detail?.proxy;
  const run = srv.cleanupRuns[0];
  const memSeries = srv.metrics?.series.memory_used_bytes?.map(([t, v]): [number, number] => [t, c ? (v / c.memory_total_bytes) * 100 : 0]);
  return (
    <ListRow selected={sel}>
      <Text color={srv.is_reachable ? 'green' : 'red'}>{srv.is_reachable ? ' ● ' : ' ✘ '}</Text>
      <Text bold>{fit(srv.name, 24)}</Text>{' '}
      {c ? (
        <Text>
          <Meter value={c.cpu_percent} series={srv.metrics?.series.cpu_percent} width={sw} max={100} />{' '}
          <Meter value={(c.memory_used_bytes / c.memory_total_bytes) * 100} series={memSeries} width={sw} max={100} />{' '}
          <Meter value={c.disk_used_percent} series={srv.metrics?.series.disk_used_percent} width={sw} max={100} />{' '}
          <Text>{fit(bytes(c.disk_total_bytes - c.disk_used_bytes), 7, 'right')}</Text>{' '}
          <Text>{fit(c.load1.toFixed(2), 5, 'right')}</Text>
        </Text>
      ) : (
        <Text dimColor>{fit(srv.metricsError ?? (srv.metrics ? 'no data' : 'loading…'), 3 * (sw + 6) + 14)}</Text>
      )}{' '}
      <Text color={proxy?.status === 'running' ? 'green' : proxy?.status ? 'red' : 'gray'}>{fit(proxy?.status ? `● ${proxy.status}` : '—', 9)}</Text>
      <Text>{fit(String(res.length), 4, 'right')}</Text>
      <Text color={down ? 'red' : 'gray'}>{fit(down ? ` ${down}✘` : '', 5)}</Text>
      <Text dimColor>
        {fit(
          srv.job
            ? `cleanup ${srv.job.message}`
            : run
              ? `${when(ts(run.finished_at ?? run.created_at))} ${cleanupSummary(run.message) ?? run.status}`
              : '—',
          cleanupW,
        )}
      </Text>
    </ListRow>
  );
}

/** Width of a sparkline so the server table fits `width`. */
export function sparkWidth(width: number) {
  const fixed = 3 + 24 + 1 + 3 * 6 + 8 + 6 + 1 + 9 + 4 + 5;
  return Math.max(4, Math.min(24, Math.floor((width - fixed - 16) / 3)));
}

export function ServerTableHeader({ sw, sort }: { sw: number; sort: Sort }) {
  return (
    <Text wrap="truncate">
      {'   '}
      <H label="SERVER" w={24} id="name" sort={sort} /> <H label="CPU 24h" w={5 + sw} id="cpu" sort={sort} />{' '}
      <H label="MEM 24h" w={5 + sw} id="mem" sort={sort} /> <H label="DISK 24h" w={5 + sw} id="disk" sort={sort} />{' '}
      <H label="FREE" w={7} id="free" sort={sort} align="right" /> <H label="LOAD" w={5} id="load" sort={sort} align="right" />{' '}
      <H label="PROXY" w={9} />
      <H label="RES" w={4} id="res" sort={sort} align="right" />
      {fit('', 5)}
      <H label="LAST CLEANUP" w={14} id="cleanup" sort={sort} />
    </Text>
  );
}

export function Dashboard({
  s,
  width,
  height,
  active,
  cursor,
  setCursor,
  onSelectServer,
  onOpenServer,
  onOpenAlert,
  sort,
  setSort,
}: {
  sort: Sort;
  setSort: (s: Sort) => void;
  s: State;
  width: number;
  height: number;
  active: boolean;
  /** Index over servers, then alerts. */
  cursor: number;
  setCursor: (n: number) => void;
  onSelectServer: (uuid: string) => void;
  onOpenServer: (uuid: string) => void;
  onOpenAlert: (target: NonNullable<Alert['target']>) => void;
}) {
  const { servers, cols } = useSortedServers(s, sort);
  const alerts = computeAlerts(s);
  const total = servers.length + alerts.length;
  const cur = Math.min(cursor, Math.max(0, total - 1));
  const serversH = Math.max(3, Math.min(servers.length, height - 2 - 1 - Math.min(alerts.length, 8) - 1));
  const alertsH = Math.max(0, height - Math.min(serversH, Math.max(servers.length, 1)) - 3);
  const sStart = useRef(0);
  const aStart = useRef(0);
  sStart.current = windowStart(Math.min(cur, servers.length - 1), servers.length, serversH, sStart.current);
  aStart.current = windowStart(Math.max(0, cur - servers.length), alerts.length, alertsH, aStart.current);

  useInput(
    (input, key) => {
      const ns = serverSortKey(input, cols, sort);
      if (ns) return setSort(ns);
      const next = move(cur, total, key, input, serversH);
      if (next !== undefined) {
        setCursor(next);
        if (next < servers.length) onSelectServer(servers[next].uuid);
        return;
      }
      if (!key.return) return;
      if (cur < servers.length) return onOpenServer(servers[cur].uuid);
      const target = alerts[cur - servers.length]?.target;
      if (target) onOpenAlert(target);
    },
    { isActive: active },
  );

  const sw = sparkWidth(width);
  const cleanupW = Math.max(8, width - (3 + 24 + 1 + 3 * (sw + 6) + 8 + 6 + 1 + 9 + 4 + 5));
  const detailW = Math.max(20, Math.min(56, width - 90));

  if (!total) {
    const text = s.connectError ? 'Not connected' : s.updated.servers ? 'No servers.' : 'Loading servers…';
    return <Splash width={width} height={height} text={text} />;
  }

  return (
    <Box flexDirection="column" height={height} width={width} overflow="hidden">
      <ServerTableHeader sw={sw} sort={sort} />
      {!servers.length ? <Text dimColor> Loading servers…</Text> : null}
      {servers.slice(sStart.current, sStart.current + serversH).map((srv, i) => (
        <ServerRow key={srv.uuid} srv={srv} s={s} sel={active && sStart.current + i === cur} sw={sw} cleanupW={cleanupW} />
      ))}
      <Text> </Text>
      <Text bold wrap="truncate">
        {' '}
        Needs attention{' '}
        <Text color={alerts.some((a) => a.level === 'error') ? 'red' : alerts.length ? 'yellow' : 'green'}>({alerts.length})</Text>
        <Text dimColor>
          {alerts.length > alertsH ? ` showing ${aStart.current + 1}-${Math.min(alerts.length, aStart.current + alertsH)}, worst first` : ''}
          {alerts.length ? '  ·  ⏎ opens the item' : ''}
        </Text>
      </Text>
      {!alerts.length ? <Text color="green"> ✔ All good.</Text> : null}
      {alerts.slice(aStart.current, aStart.current + alertsH).map((a, i) => {
        const idx = aStart.current + i;
        return (
          <ListRow key={idx} selected={active && servers.length + idx === cur}>
            {' '}
            <Text color={LEVEL[a.level]}>{a.icon}</Text> <Text bold>{fit(a.title, 42)}</Text>{' '}
            <Text color={LEVEL[a.level]}>{fit(a.detail, detailW)}</Text> <Text dimColor>{a.where}</Text>
          </ListRow>
        );
      })}
    </Box>
  );
}
