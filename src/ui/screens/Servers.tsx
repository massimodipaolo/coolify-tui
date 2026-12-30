import { Box, Text, useInput } from 'ink';
import { useRef } from 'react';
import { cleanupSummary } from '../../data/alerts.js';
import type { ServerView, State, Store } from '../../data/store.js';
import { ago, bytes, fit, isRunning, pctColor, rate, resample, spark, statusColor, ts, when } from '../../format.js';
import { move, useAsync, windowStart } from '../hooks.js';
import { ListRow } from '../ListRow.js';
import { sortLabel, type Sort } from '../sort.js';
import { serverSortKey, useSortedServers } from './Dashboard.js';

/** The value shown next to each server in the list: the sorted metric (disk when sorted by name). */
function listValue(x: ServerView, col: string): { text: string; pct?: number } {
  const c = x.metrics?.current;
  if (!c) return { text: x.metricsError ? 'off' : '…' };
  const pct = (v: number) => ({ text: `${Math.round(v)}%`, pct: v });
  if (col === 'cpu') return pct(c.cpu_percent);
  if (col === 'mem') return pct((c.memory_used_bytes / c.memory_total_bytes) * 100);
  if (col === 'free') return { text: bytes(c.disk_total_bytes - c.disk_used_bytes) };
  if (col === 'load') return { text: c.load1.toFixed(1) };
  return pct(c.disk_used_percent);
}

const LIST_LABEL: Record<string, string> = { cpu: 'CPU', mem: 'MEM', free: 'FREE', load: 'LOAD' };

const LIST_W = 34;

function describeCron(cron: string) {
  if (cron === '0 0 * * *') return 'daily at 00:00';
  if (cron === '0 * * * *') return 'hourly';
  if (/^\*\/(\d+) \* \* \* \*$/.test(cron)) return `every ${cron.split(' ')[0].slice(2)} min`;
  return cron;
}

function MetricLine({
  label,
  value,
  color,
  series,
  max,
  sw,
}: {
  label: string;
  value: string;
  color?: string;
  series?: [number, number][];
  max?: number;
  sw: number;
}) {
  return (
    <Text wrap="truncate">
      <Text dimColor>{fit(label, 9)}</Text>
      <Text color={color}>{fit(value, 34)}</Text>
      <Text color={color} dimColor>
        {series?.length ? spark(resample(series, sw), sw, max) : fit('no history', sw)}
      </Text>
    </Text>
  );
}

function Detail({ srv, s, store, width }: { srv: ServerView; s: State; store: Store; width: number }) {
  const doms = useAsync(`domains:${srv.uuid}`, () => store.serverDomains(srv.uuid), 300_000);
  const domainList = (doms.data?.domains ?? []).flatMap((d) => d.domains.map((host) => ({ host, name: d.resource_name })));
  const c = srv.metrics?.current ?? undefined;
  const sw = Math.max(10, Math.min(96, width - 9 - 34 - 1));
  const res = s.resources.filter((r) => r.serverUuid === srv.uuid);
  const down = res.filter((r) => !isRunning(r.status));
  const proxy = srv.detail?.proxy;
  const meta = srv.detail?.server_metadata;
  const cl = srv.cleanup;
  const memPct = c ? (c.memory_used_bytes / c.memory_total_bytes) * 100 : undefined;
  const memSeries = srv.metrics?.series.memory_used_bytes?.map(([t, v]): [number, number] => [t, c ? (v / c.memory_total_bytes) * 100 : 0]);

  return (
    <Box flexDirection="column" width={width} paddingLeft={1} overflow="hidden">
      <Text wrap="truncate">
        <Text bold color="cyan">
          {srv.name}
        </Text>
        <Text dimColor> {srv.detail?.description ?? ''}</Text>
      </Text>
      <Text wrap="truncate">
        <Text dimColor>IP </Text>
        {srv.ip}
        <Text dimColor> · </Text>
        <Text color={srv.is_reachable ? 'green' : 'red'}>{srv.is_reachable ? 'reachable' : 'unreachable'}</Text>
        <Text dimColor> · proxy </Text>
        <Text color={proxy?.status === 'running' ? 'green' : 'red'}>
          {proxy ? `${(proxy.type ?? '?').toLowerCase()} ${proxy.status ?? '?'}` : '—'}
        </Text>
        {srv.detail?.detected_traefik_version ? <Text dimColor> (traefik {srv.detail.detected_traefik_version})</Text> : null}
        <Text dimColor> · metrics {srv.detail?.sentinel_updated_at ? ago(ts(srv.detail.sentinel_updated_at)) : 'off'}</Text>
      </Text>
      {meta ? (
        <Text wrap="truncate" dimColor>
          {[meta.os, meta.kernel && `kernel ${meta.kernel}`, meta.cpus && `${meta.cpus} CPU`, meta.memory_bytes && `${bytes(meta.memory_bytes)} RAM`]
            .filter(Boolean)
            .join(' · ')}
          {meta.uptime_since ? ` · booted ${when(ts(meta.uptime_since))} (at the last server check)` : ''}
        </Text>
      ) : null}
      <Text> </Text>

      {c ? (
        <Box flexDirection="column">
          <Text dimColor wrap="truncate">
            {fit('', 9 + 34)}
            {fit('24h ago', Math.floor(sw / 2))}
            {fit('now', sw - Math.floor(sw / 2), 'right')}
          </Text>
          <MetricLine label="CPU" value={`${Math.round(c.cpu_percent)}%`} color={pctColor(c.cpu_percent)} series={srv.metrics?.series.cpu_percent} max={100} sw={sw} />
          <MetricLine
            label="Memory"
            value={`${bytes(c.memory_used_bytes)} / ${bytes(c.memory_total_bytes)} (${Math.round(memPct ?? 0)}%)`}
            color={pctColor(memPct)}
            series={memSeries}
            max={100}
            sw={sw}
          />
          <MetricLine
            label="Disk"
            value={`${bytes(c.disk_used_bytes)} / ${bytes(c.disk_total_bytes)} (${Math.round(c.disk_used_percent)}%)`}
            color={pctColor(c.disk_used_percent)}
            series={srv.metrics?.series.disk_used_percent}
            max={100}
            sw={sw}
          />
          <MetricLine label="Load" value={c.load1.toFixed(2)} series={srv.metrics?.series.load1} sw={sw} />
          <MetricLine
            label="Network"
            value={`↓ ${rate(c.network_rx_bytes_per_sec)}  ↑ ${rate(c.network_tx_bytes_per_sec)}`}
            series={srv.metrics?.series.network_rx_bytes_per_sec}
            sw={sw}
          />
        </Box>
      ) : (
        <Text dimColor>{srv.metricsError === 'metrics off' ? 'Metrics are off: enable Sentinel metrics in the server’s settings in Coolify.' : (srv.metricsError ?? 'Loading metrics…')}</Text>
      )}
      <Text> </Text>

      <Text bold>Docker cleanup</Text>
      {cl ? (
        <Text wrap="truncate">
          <Text dimColor>schedule </Text>
          {describeCron(cl.docker_cleanup_frequency)}
          <Text dimColor> · above </Text>
          {cl.docker_cleanup_threshold}%{cl.force_docker_cleanup ? <Text dimColor> · forced</Text> : null}
          <Text dimColor> · </Text>
          <Text color={cl.disable_application_image_retention ? 'green' : 'yellow'}>
            {cl.disable_application_image_retention ? 'removes rollback images' : 'keeps rollback images'}
          </Text>
          <Text dimColor> · volumes </Text>
          {cl.delete_unused_volumes ? 'yes' : 'no'}
          <Text dimColor> · networks </Text>
          {cl.delete_unused_networks ? 'yes' : 'no'}
        </Text>
      ) : (
        <Text dimColor>—</Text>
      )}
      {srv.job ? (
        <Text color={srv.job.state === 'failed' ? 'red' : 'yellow'}> ⚙ cleanup from this console: {srv.job.message}</Text>
      ) : null}
      {srv.cleanupRuns.slice(0, 5).map((r) => (
        <Text key={r.uuid} wrap="truncate">
          {'  '}
          <Text dimColor>{fit(when(ts(r.finished_at ?? r.created_at)), 12)}</Text>
          <Text color={r.status === 'success' ? 'green' : r.status === 'running' ? 'yellow' : 'red'}>{fit(r.status, 9)}</Text>
          {fit(cleanupSummary(r.message) ?? '', 10)}
          <Text dimColor>{/manual/i.test(r.message ?? '') ? 'manual' : /forced/i.test(r.message ?? '') ? 'scheduled (forced)' : ''}</Text>
        </Text>
      ))}
      <Text> </Text>

      <Text wrap="truncate">
        <Text bold>Resources </Text>
        {res.length}
        <Text dimColor> · </Text>
        <Text color="green">{res.length - down.length} running</Text>
        <Text dimColor> · </Text>
        <Text color={down.length ? 'red' : 'green'}>{down.length} down</Text>
        <Text dimColor>  (Enter to list them)</Text>
      </Text>
      {down.slice(0, 5).map((r) => (
        <Text key={r.key} wrap="truncate">
          {'  '}
          <Text color={statusColor(r.status)}>✘ </Text>
          {fit(r.name, 44)} <Text color={statusColor(r.status)}>{r.status}</Text>
        </Text>
      ))}
      <Text> </Text>
      <Text wrap="truncate">
        <Text bold>Domains </Text>
        {doms.data ? domainList.length : doms.error ? <Text color="red">{doms.error}</Text> : <Text dimColor>…</Text>}
      </Text>
      {domainList.map((d) => (
        <Text key={`${d.host}:${d.name}`} wrap="truncate">
          {'  '}
          {fit(d.host.replace(/^https?:\/\//, ''), 48)} <Text dimColor>{d.name}</Text>
        </Text>
      ))}
    </Box>
  );
}

export function Servers({
  s,
  width,
  height,
  active,
  selected,
  onSelect,
  onOpen,
  onCleanup,
  onProxyRestart,
  store,
  sort,
  setSort,
}: {
  sort: Sort;
  setSort: (s: Sort) => void;
  store: Store;
  s: State;
  width: number;
  height: number;
  active: boolean;
  selected?: string;
  onSelect: (uuid: string) => void;
  onOpen: (uuid: string) => void;
  onCleanup?: (srv: ServerView) => void;
  onProxyRestart?: (srv: ServerView) => void;
}) {
  const { servers, cols } = useSortedServers(s, sort);
  const cursor = Math.max(0, servers.findIndex((x) => x.uuid === selected));
  const listH = Math.max(1, height - 1);
  const start = useRef(0);
  start.current = windowStart(cursor, servers.length, listH, start.current);

  useInput(
    (input, key) => {
      const ns = serverSortKey(input, cols, sort);
      if (ns) return setSort(ns);
      const next = move(cursor, servers.length, key, input, listH);
      const srv = servers[cursor];
      if (next !== undefined) onSelect(servers[next].uuid);
      else if (key.return && srv) onOpen(srv.uuid);
      else if (input === 'c' && srv && onCleanup) onCleanup(srv);
      else if (input === 'p' && srv && onProxyRestart) onProxyRestart(srv);
    },
    { isActive: active },
  );

  const srv = servers[cursor];
  return (
    <Box height={height} width={width} overflow="hidden">
      <Box flexDirection="column" width={LIST_W} flexShrink={0}>
        <Text wrap="truncate">
          {'   '}
          <Text dimColor>{fit(`sort ${sortLabel(cols, sort)}`, LIST_W - 11)}</Text>
          <Text color="cyan" bold>
            {fit(LIST_LABEL[sort.col] ?? 'DISK', 7, 'right')}
          </Text>{' '}
        </Text>
        {!servers.length ? <Text dimColor> Loading servers…</Text> : null}
        {servers.slice(start.current, start.current + listH).map((x) => {
          const v = listValue(x, sort.col);
          const sel = x.uuid === srv?.uuid;
          return (
            <ListRow key={x.uuid} selected={sel && active} bold={sel}>
              <Text color={x.is_reachable ? 'green' : 'red'}>{x.is_reachable ? ' ● ' : ' ✘ '}</Text>
              {fit(x.name, LIST_W - 11)}
              <Text color={v.pct === undefined ? undefined : pctColor(v.pct)}>{fit(v.text, 7, 'right')}</Text>{' '}
            </ListRow>
          );
        })}
      </Box>
      <Box flexDirection="column" borderStyle="single" borderTop={false} borderBottom={false} borderRight={false} borderDimColor />
      {srv ? <Detail srv={srv} s={s} store={store} width={width - LIST_W - 1} /> : null}
    </Box>
  );
}
