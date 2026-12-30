import { Box, Text } from 'ink';
import type { Config } from '../config.js';
import type { State } from '../data/store.js';
import { ago, clock, isRunning, ts } from '../format.js';
import { useNow } from './hooks.js';
import { VIOLET } from './Logo.js';

export type Tab = 'dashboard' | 'servers' | 'resources' | 'deployments' | 'security' | 'activity';
export const TABS: { id: Tab; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'servers', label: 'Servers' },
  { id: 'resources', label: 'Resources' },
  { id: 'deployments', label: 'Deployments' },
  { id: 'security', label: 'Security' },
  { id: 'activity', label: 'Activity' },
];

const SPIN = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';

export function Header({ s, cfg, tab, width, crumb }: { s: State; cfg: Config; tab: Tab; width: number; crumb?: string }) {
  const now = useNow(250);
  const loading = Object.entries(s.loading).filter(([, v]) => v).map(([k]) => k);
  const host = cfg.baseUrl.replace(/^https?:\/\//, '');

  const up = s.servers.filter((x) => x.is_reachable).length;
  const total = s.servers.length;
  const res = s.resources.length;
  const running = s.resources.filter((r) => isRunning(r.status)).length;
  const down = res - running;
  const vulnNow = s.security.filter((v) => v.security.status === 'update_now').length;
  const building = s.activeDeployments.filter((d) => d.status === 'in_progress').length;
  const queued = s.activeDeployments.filter((d) => d.status === 'queued').length;
  const failed = s.failedDeployments.filter((d) => now - ts(d.created_at) < 86_400_000).length;
  const diskHigh = s.servers.filter((x) => (x.metrics?.current?.disk_used_percent ?? 0) >= 80).length;
  const errors = Object.entries(s.errors).filter(([, e]) => e);

  return (
    <Box flexDirection="column" width={width}>
      <Box justifyContent="space-between" width={width}>
        <Text wrap="truncate">
          <Text backgroundColor={VIOLET} color="black" bold>
            {' (•> COOLIFY '}
          </Text>
          <Text bold> {s.version ?? '…'}</Text>
          <Text dimColor> │ </Text>
          <Text>{s.team?.name ?? '…'}</Text>
          {cfg.profiles.length > 1 ? <Text color="magenta"> [{cfg.name}]</Text> : null}
          <Text dimColor> │ {host}</Text>
          {cfg.readonly ? <Text color="yellow"> │ read-only</Text> : null}
          {cfg.servers.length ? <Text color="yellow"> │ servers: {cfg.servers.join(', ')}</Text> : null}
        </Text>
        <Text dimColor wrap="truncate">
          {loading.length
            ? `${SPIN[Math.floor(now / 100) % SPIN.length]} loading ${loading.join(', ')}`
            : `updated ${ago(s.updated.deployments, now)}`}
          {'  '}
          {clock(now)}{' '}
        </Text>
      </Box>

      {s.connectError ? (
        <Text color="red" wrap="truncate">
          {' ✘ '}
          {s.connectError}
        </Text>
      ) : (
        <Text wrap="truncate">
          {' '}
          <Text dimColor>Servers </Text>
          <Text color={up < total ? 'red' : 'green'} bold>
            {up}/{total}
          </Text>
          <Text dimColor> up</Text>
          <Text dimColor>  ·  Resources </Text>
          <Text bold>{res || '…'}</Text>
          <Text dimColor>: </Text>
          <Text color="green">{running} running</Text>
          <Text dimColor>, </Text>
          <Text color={down ? 'red' : 'green'}>{down} down</Text>
          <Text dimColor>  ·  Deployments </Text>
          <Text color={building ? 'cyan' : undefined}>{building} building</Text>
          <Text dimColor>, </Text>
          <Text>{queued} queued</Text>
          <Text dimColor>  ·  Failed 24h </Text>
          <Text color={failed ? 'yellow' : 'green'}>{failed}</Text>
          <Text dimColor>  ·  Disk ≥80% </Text>
          <Text color={diskHigh ? 'yellow' : 'green'}>{diskHigh}</Text>
          <Text dimColor>  ·  Vulns update now </Text>
          <Text color={vulnNow ? 'yellow' : 'green'}>{s.updated.security ? vulnNow : '…'}</Text>
          {errors.length ? (
            <Text color="red">
              {'  ·  ⚠ '}
              {errors.map(([k, e]) => `${k}: ${e}`).join('; ')}
            </Text>
          ) : null}
        </Text>
      )}

      <Text wrap="truncate">
        {' '}
        {TABS.map((t, i) => (
          <Text key={t.id}>
            <Text inverse={t.id === tab} bold={t.id === tab} dimColor={t.id !== tab}>
              {` ${i + 1} ${t.label} `}
            </Text>
            <Text> </Text>
          </Text>
        ))}
        {crumb ? <Text color="cyan"> › {crumb}</Text> : <Text dimColor> Tab next · ? help</Text>}
      </Text>
      <Text dimColor>{'─'.repeat(Math.max(0, width))}</Text>
    </Box>
  );
}
