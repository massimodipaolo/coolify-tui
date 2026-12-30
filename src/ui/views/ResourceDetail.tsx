import { Box, Text, useInput } from 'ink';
import { useState, type ReactNode } from 'react';
import type { ControlAction, LogTarget, ResourceView, State, Store } from '../../data/store.js';
import type { Deployment, ServiceChild } from '../../mcp/types.js';
import { ago, deployColor, deployDuration, domains, dur, fit, isRunning, securityColor, securityLabel, shortSha, statusColor, trigger, ts, when } from '../../format.js';
import { move, useAsync, useNow } from '../hooks.js';
import { ListRow } from '../ListRow.js';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Text wrap="truncate">
      {' '}
      <Text dimColor>{fit(label, 13)}</Text>
      {children}
    </Text>
  );
}

const none = (v?: string | number | null) => v === undefined || v === null || v === '' || v === '0' || v === 0;

/** Details of one app, service or database, with its deployments (apps) or containers (services). */
export function ResourceDetail({
  s,
  store,
  resource: r,
  width,
  height,
  active,
  onBack,
  onLogs,
  onDeployment,
  onRestart,
  onControl,
  onDeploy,
  onSecurity,
}: {
  s: State;
  store: Store;
  resource: ResourceView;
  width: number;
  height: number;
  active: boolean;
  onBack: () => void;
  onLogs: (t: LogTarget) => void;
  onDeployment: (uuid: string) => void;
  onRestart?: (items: ResourceView[]) => void;
  onControl?: (r: ResourceView, action: Exclude<ControlAction, 'restart'>) => void;
  onDeploy?: (r: ResourceView, force: boolean) => void;
  onSecurity?: (uuid: string) => void;
}) {
  const now = useNow(5000);
  const detail = useAsync(`res:${r.kind}:${r.uuid}`, () => store.resourceDetail(r), 30_000);
  const deps = useAsync(`deps:${r.uuid}`, () => (r.kind === 'application' ? store.appDeployments(r.uuid) : Promise.resolve([] as Deployment[])), 15_000);
  const [cursor, setCursor] = useState(0);

  const d = detail.data;
  const children: (ServiceChild & { child: 'service_application' | 'service_database' })[] =
    d?.kind === 'service'
      ? [...d.apps.map((a) => ({ ...a, child: 'service_application' as const })), ...d.dbs.map((x) => ({ ...x, child: 'service_database' as const }))]
      : [];
  const list = r.kind === 'service' ? children.length : (deps.data?.length ?? 0);
  const cur = Math.min(cursor, Math.max(0, list - 1));
  const up = s.uptime[r.uuid];
  const vuln = s.security.find((v) => v.uuid === r.uuid);
  const action = s.actions[r.key];
  const status = (d?.kind === 'application' ? d.app.status : d?.kind === 'database' ? d.db.status : d?.service.status) ?? r.status;

  const logsTarget = (): LogTarget | undefined => {
    if (r.kind !== 'service') return { resource: r.kind, uuid: r.uuid, label: r.name };
    const c = children[cur];
    return c ? { resource: c.child, uuid: c.uuid, parentUuid: r.uuid, label: `${r.name} › ${c.human_name || c.name}` } : undefined;
  };

  useInput(
    (input, key) => {
      if (key.escape) return onBack();
      const next = move(cur, list, key, input, 5);
      if (next !== undefined) return setCursor(next);
      if (input === 'l' && store.canLogs) {
        const t = logsTarget();
        if (t) onLogs(t);
        return;
      }
      if (key.return) {
        if (r.kind === 'application' && deps.data?.[cur]) return onDeployment(deps.data[cur].deployment_uuid);
        if (r.kind === 'service') {
          const t = logsTarget();
          if (t && store.canLogs) onLogs(t);
        }
        return;
      }
      if (input === 'r' && onRestart) return onRestart([r]);
      if (input === 's' && onControl && !isRunning(status)) return onControl(r, 'start');
      if (input === 'x' && onControl && !/^(exited|stopped)/.test(status)) return onControl(r, 'stop');
      if ((input === 'd' || input === 'D') && onDeploy && r.kind === 'application') return onDeploy(r, input === 'D');
      if (input === 'v' && onSecurity && vuln) return onSecurity(r.uuid);
      if (input === 'u') {
        void detail.reload();
        void deps.reload();
      }
    },
    { isActive: active },
  );

  const restartInfo = (x?: { restart_count?: number; last_restart_at?: string | null; last_restart_type?: string | null }) =>
    x && (x.restart_count || x.last_restart_at) ? (
      <Text>
        {x.restart_count ?? 0}
        <Text dimColor> automatic restart(s)</Text>
        {x.last_restart_at ? (
          <Text>
            <Text dimColor>, last </Text>
            <Text color="yellow">{x.last_restart_type ?? 'restart'}</Text>
            <Text dimColor> {ago(ts(x.last_restart_at), now)}</Text>
          </Text>
        ) : null}
      </Text>
    ) : (
      <Text dimColor>none</Text>
    );

  return (
    <Box flexDirection="column" width={width} height={height} overflow="hidden">
      <Text wrap="truncate">
        {' '}
        <Text bold color="cyan">
          {r.name}
        </Text>
        <Text dimColor>  ·  {r.type}  ·  </Text>
        <Text color={statusColor(status)} bold>
          {status}
        </Text>
        {up?.since ? (
          <Text>
            <Text dimColor>  ·  up </Text>
            {dur(now - up.since)}
            {up.autoRestart ? <Text color="yellow"> ↻ {up.autoRestart}</Text> : null}
          </Text>
        ) : null}
        {detail.loading ? <Text dimColor>  ·  loading…</Text> : null}
        {action && Date.now() - action.at < 120_000 ? (
          <Text color={action.state === 'error' ? 'red' : action.state === 'ok' ? 'green' : 'yellow'}>  ·  {action.message}</Text>
        ) : null}
      </Text>
      <Text wrap="truncate" dimColor>
        {' '}
        {r.serverName} · {r.project}
        {r.env ? `/${r.env}` : ''} · {r.uuid}
      </Text>
      {detail.error ? (
        <Text color="red" wrap="truncate">
          {' ✘ '}
          {detail.error}
        </Text>
      ) : null}
      <Text> </Text>

      {vuln ? (
        <Row label="Security">
          <Text color={securityColor(vuln.security.status)}>
            {vuln.security.any_exploited ? '☣ ' : ''}
            {securityLabel(vuln.security.status)}
          </Text>
          <Text dimColor>
            {' '}
            · {vuln.security.critical_count ?? 0} critical · {vuln.security.high_count ?? 0} high
            {vuln.security.action ? ` · ${vuln.security.action}` : ''}
          </Text>
        </Row>
      ) : null}
      {d?.kind === 'application' ? (
        <Box flexDirection="column">
          {d.app.description ? <Row label="Description">{d.app.description}</Row> : null}
          <Row label="Domains">{domains(d.app.fqdn).join('  ') || <Text dimColor>none</Text>}</Row>
          <Row label="Source">
            {d.app.git_repository && d.app.build_pack !== 'dockerimage' ? (
              <Text>
                {d.app.git_repository}
                <Text dimColor> @ </Text>
                {d.app.git_branch ?? '?'}
                {d.app.git_commit_sha && d.app.git_commit_sha !== 'HEAD' ? <Text color="magenta"> {shortSha(d.app.git_commit_sha)}</Text> : null}
              </Text>
            ) : d.app.docker_registry_image_name ? (
              `${d.app.docker_registry_image_name}:${d.app.docker_registry_image_tag ?? 'latest'}`
            ) : (
              <Text dimColor>—</Text>
            )}
          </Row>
          <Row label="Build">
            {d.app.build_pack ?? '?'}
            {d.app.base_directory && d.app.base_directory !== '/' ? <Text dimColor> · dir {d.app.base_directory}</Text> : null}
            <Text dimColor> · ports </Text>
            {d.app.ports_exposes || '—'}
            {d.app.ports_mappings ? <Text dimColor> · mapped {d.app.ports_mappings}</Text> : null}
          </Row>
          <Row label="Health check">
            {d.app.health_check_enabled ? (
              <Text color="green">
                on {d.app.health_check_path ?? '/'}
                {d.app.health_check_port ? `:${d.app.health_check_port}` : ''}
              </Text>
            ) : (
              <Text color="yellow">off (status shows “unknown”)</Text>
            )}
          </Row>
          <Row label="Limits">
            {none(d.app.limits_memory) && none(d.app.limits_cpus) ? (
              <Text dimColor>none</Text>
            ) : (
              `memory ${none(d.app.limits_memory) ? '—' : d.app.limits_memory} · cpus ${none(d.app.limits_cpus) ? '—' : d.app.limits_cpus}`
            )}
          </Row>
          <Row label="Restarts">
            {restartInfo(d.app)}
            {d.app.restart_limit_reached ? <Text color="red"> · restart limit reached</Text> : null}
          </Row>
          <Row label="Last online">{d.app.last_online_at ? ago(ts(d.app.last_online_at), now) : '—'}</Row>
          {d.app.is_maintenance_enabled ? (
            <Row label="Maintenance">
              <Text color="yellow">on</Text>
            </Row>
          ) : null}
        </Box>
      ) : null}

      {d?.kind === 'database' ? (
        <Box flexDirection="column">
          {d.db.description ? <Row label="Description">{d.db.description}</Row> : null}
          <Row label="Type">{(d.db.database_type ?? r.type).replace(/^standalone-/, '')}</Row>
          <Row label="Image">{d.db.image ?? '—'}</Row>
          <Row label="Public">{d.db.is_public ? <Text color="yellow">yes, port {d.db.public_port}</Text> : 'no'}</Row>
          <Row label="Started">{d.db.started_at ? `${when(ts(d.db.started_at))} (${ago(ts(d.db.started_at), now)})` : '—'}</Row>
          <Row label="Restarts">{restartInfo(d.db)}</Row>
          <Row label="Last online">{d.db.last_online_at ? ago(ts(d.db.last_online_at), now) : '—'}</Row>
        </Box>
      ) : null}

      {d?.kind === 'service' ? (
        <Box flexDirection="column">
          {d.service.description ? <Row label="Description">{d.service.description}</Row> : null}
          <Row label="Type">{d.service.service_type ?? 'docker compose'}</Row>
          <Text> </Text>
          <Text bold> Containers ({children.length})</Text>
          {children.map((c, i) => (
            <ListRow key={c.uuid} selected={active && i === cur}>
              {'  '}
              <Text color={statusColor(c.status)}>{fit(c.status, 17)}</Text> {fit(c.human_name || c.name, 28)}{' '}
              <Text dimColor>{fit(c.image ?? '', 30)}</Text> {domains(c.fqdn).join('  ')}
            </ListRow>
          ))}
        </Box>
      ) : null}

      {r.kind === 'application' ? (
        <Box flexDirection="column">
          <Text> </Text>
          <Text bold>
            {' '}
            Recent deployments <Text dimColor>({deps.data?.length ?? '…'})</Text>
          </Text>
          {(deps.data ?? []).slice(0, Math.max(1, height - 16)).map((x, i) => (
            <ListRow key={x.deployment_uuid} selected={active && i === cur}>
              {'  '}
              <Text color={deployColor(x.status)}>{fit(x.status.replace('_', ' '), 12)}</Text>
              {fit(when(ts(x.created_at)), 12)}
              {fit(deployDuration(x, Date.now()), 9, 'right')} <Text dimColor>{fit(trigger(x), 9)}</Text>
              <Text color="magenta">{fit(shortSha(x.commit), 8)}</Text>
              {(x.commit_message ?? '').split('\n')[0]}
            </ListRow>
          ))}
        </Box>
      ) : null}
    </Box>
  );
}
