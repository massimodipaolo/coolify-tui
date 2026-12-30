import { ago, isRunning, ts, when } from '../format.js';
import type { State } from './store.js';

export interface Alert {
  level: 'error' | 'warn' | 'info';
  icon: string;
  title: string;
  detail: string;
  where: string;
  serverUuid?: string;
  /** What Enter opens. */
  target?:
    | { kind: 'server'; uuid: string }
    | { kind: 'resource'; key: string }
    | { kind: 'deployment'; uuid: string }
    | { kind: 'security'; uuid?: string };
}

const DAY = 86_400_000;
const RANK = { error: 0, warn: 1, info: 2 } as const;

/** "Disk usage before: 100%, Disk usage after: 80%." → "100%→80%" */
export function cleanupSummary(message?: string | null): string | undefined {
  const m = /before:\s*(\d+)%.*after:\s*(\d+)%/i.exec(message ?? '');
  return m ? `${m[1]}%→${m[2]}%` : undefined;
}

/** Everything that needs attention, worst first. */
export function computeAlerts(s: State, now = Date.now()): Alert[] {
  const alerts: Alert[] = [];

  for (const srv of s.servers) {
    if (!srv.is_reachable) {
      alerts.push({ level: 'error', icon: '✘', title: srv.name, detail: 'server unreachable', where: srv.ip, serverUuid: srv.uuid, target: { kind: 'server', uuid: srv.uuid } });
      continue;
    }
    const c = srv.metrics?.current;
    if (c && c.disk_used_percent >= 80) {
      const last = srv.cleanupRuns[0];
      const lastTxt = last ? ` · last cleanup ${when(ts(last.finished_at ?? last.created_at))} ${cleanupSummary(last.message) ?? last.status}` : '';
      alerts.push({
        level: c.disk_used_percent >= 90 ? 'error' : 'warn',
        icon: '⛁',
        title: srv.name,
        detail: `disk ${Math.round(c.disk_used_percent)}%${lastTxt}`,
        where: 'server',
        serverUuid: srv.uuid,
        target: { kind: 'server', uuid: srv.uuid },
      });
    }
    if (srv.job?.state === 'failed') {
      alerts.push({ level: 'error', icon: '✘', title: srv.name, detail: `cleanup failed: ${srv.job.message}`, where: 'server', serverUuid: srv.uuid, target: { kind: 'server', uuid: srv.uuid } });
    }
  }

  for (const r of s.resources) {
    const where = `${r.serverName} · ${r.project}${r.env ? '/' + r.env : ''}`;
    const target = { kind: 'resource', key: r.key } as const;
    if (!isRunning(r.status)) {
      alerts.push({ level: 'error', icon: '✘', title: r.name, detail: r.status, where, serverUuid: r.serverUuid, target });
    } else if (/unhealthy/.test(r.status)) {
      alerts.push({ level: 'warn', icon: '!', title: r.name, detail: r.status, where, serverUuid: r.serverUuid, target });
    }
    const up = s.uptime[r.uuid];
    if (up?.autoRestart && up.since && now - up.since < DAY) {
      alerts.push({ level: 'warn', icon: '↻', title: r.name, detail: `restarted by itself (${up.autoRestart}) ${ago(up.since, now)}`, where, serverUuid: r.serverUuid, target });
    }
  }

  for (const d of s.failedDeployments) {
    const t = ts(d.created_at);
    if (now - t > DAY) continue;
    alerts.push({ level: 'warn', icon: '✘', title: d.application_name, detail: `deployment failed ${ago(t, now)}`, where: d.server_name, target: { kind: 'deployment', uuid: d.deployment_uuid } });
  }

  for (const d of s.activeDeployments) {
    alerts.push({ level: 'info', icon: '⚙', title: d.application_name, detail: `deployment ${d.status.replace('_', ' ')} since ${when(ts(d.created_at))}`, where: d.server_name, target: { kind: 'deployment', uuid: d.deployment_uuid } });
  }

  // Image vulnerabilities: one line per exploited resource, one summary line for the rest.
  const exploited = s.security.filter((v) => v.security.any_exploited);
  for (const v of exploited) {
    alerts.push({ level: 'error', icon: '☣', title: v.name, detail: `known exploited vulnerabilities (${v.security.exploited_count ?? '?'})`, where: 'security', serverUuid: v.server_uuid, target: { kind: 'security', uuid: v.uuid } });
  }
  const updateNow = s.security.filter((v) => v.security.status === 'update_now' && !v.security.any_exploited);
  if (updateNow.length) {
    const crit = updateNow.reduce((n, v) => n + (v.security.critical_count ?? 0), 0);
    alerts.push({ level: 'warn', icon: '☣', title: `${updateNow.length} resource${updateNow.length > 1 ? 's' : ''} to update`, detail: `image updates advised (${crit} critical)`, where: 'security', target: { kind: 'security' } });
  }

  return alerts.sort((a, b) => RANK[a.level] - RANK[b.level]);
}
