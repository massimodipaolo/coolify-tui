import type { Config } from './config.js';
import { computeAlerts, cleanupSummary, type Alert } from './data/alerts.js';
import type { State } from './data/store.js';
import { bytes, dur, fit, isActiveDeployment, isRunning, securityLabel, ts, when } from './format.js';

const DAY = 86_400_000;
const iso = (t?: number) => (t !== undefined && Number.isFinite(t) ? new Date(t).toISOString() : null);

/** Plain-text snapshot for --once (and when not run in a terminal). */
export function printSnapshot(s: State) {
  const lines: string[] = [];
  const running = s.resources.filter((r) => isRunning(r.status)).length;
  lines.push(`Coolify ${s.version ?? '?'} · ${s.team?.name ?? '?'}${s.profile !== 'default' ? ` · profile ${s.profile}` : ''}`);
  lines.push(
    `Servers ${s.servers.filter((x) => x.is_reachable).length}/${s.servers.length} up · ` +
      `Resources ${s.resources.length}: ${running} running, ${s.resources.length - running} down · ` +
      `Deployments ${s.activeDeployments.length} open · ` +
      `Vulns: ${s.security.filter((v) => v.security.status === 'update_now').length} to update now`,
  );
  for (const [source, err] of Object.entries(s.errors)) if (err) lines.push(`! ${source}: ${err}`);

  lines.push('', 'SERVERS');
  lines.push(`  ${fit('NAME', 24)} ${fit('CPU', 5, 'right')} ${fit('MEM', 5, 'right')} ${fit('DISK', 5, 'right')} ${fit('FREE', 7, 'right')}  LAST CLEANUP`);
  for (const srv of s.servers) {
    const c = srv.metrics?.current;
    const pct = (v?: number) => (v === undefined ? (srv.metricsError ? 'off' : '—') : `${Math.round(v)}%`);
    const run = srv.cleanupRuns[0];
    lines.push(
      `  ${fit(srv.name, 24)} ${fit(pct(c?.cpu_percent), 5, 'right')} ` +
        `${fit(pct(c ? (c.memory_used_bytes / c.memory_total_bytes) * 100 : undefined), 5, 'right')} ` +
        `${fit(pct(c?.disk_used_percent), 5, 'right')} ${fit(c ? bytes(c.disk_total_bytes - c.disk_used_bytes) : '—', 7, 'right')}  ` +
        (run ? `${when(ts(run.finished_at ?? run.created_at))} ${cleanupSummary(run.message) ?? run.status}` : '—') +
        (srv.is_reachable ? '' : '  UNREACHABLE'),
    );
  }

  const alerts = computeAlerts(s);
  lines.push('', `NEEDS ATTENTION (${alerts.length})`);
  for (const a of alerts) lines.push(`  ${a.icon} ${fit(a.title, 40)} ${fit(a.detail, 44)} ${a.where}`);

  lines.push('', 'RESOURCES');
  let server = '';
  for (const r of s.resources) {
    if (r.serverName !== server) lines.push(`  ${(server = r.serverName)}`);
    const up = isRunning(r.status) ? s.uptime[r.uuid] : undefined;
    lines.push(
      `    ${fit(r.name, 44)} ${fit(r.project + (r.env ? '/' + r.env : ''), 30)} ${fit(r.type, 11)} ${fit(r.status, 17)} ` +
        `${up?.since ? dur(Date.now() - up.since) : '—'}${up?.autoRestart ? ' ↻' : ''}`,
    );
  }
  console.log(lines.join('\n'));
}

const alertJson = (a: Alert) => ({ level: a.level, title: a.title, detail: a.detail, where: a.where, server_uuid: a.serverUuid ?? null });

/**
 * JSON snapshot for scripts. A stable, documented shape (see the README), not the console's
 * internal state: fields are only added, never renamed.
 */
export function snapshotJson(s: State, cfg: Config, now = Date.now()) {
  const serverName = new Map(s.servers.map((x) => [x.uuid, x.name]));
  const deployment = (d: State['activeDeployments'][number]) => ({
    uuid: d.deployment_uuid,
    application_uuid: d.application_uuid || null,
    application: d.application_name,
    server: d.server_name,
    status: d.status,
    commit: d.commit ?? null,
    created_at: iso(ts(d.created_at)),
    finished_at: iso(ts(d.finished_at)),
  });
  return {
    schema: 1,
    generated_at: iso(now),
    profile: s.profile,
    url: cfg.baseUrl,
    version: s.version ?? null,
    team: s.team?.name ?? null,
    errors: Object.fromEntries(Object.entries(s.errors).filter(([, e]) => e)),
    servers: s.servers.map((x) => {
      const c = x.metrics?.current;
      const run = x.cleanupRuns[0];
      return {
        uuid: x.uuid,
        name: x.name,
        ip: x.ip,
        reachable: x.is_reachable,
        usable: x.is_usable,
        proxy: x.detail?.proxy ? { type: x.detail.proxy.type ?? null, status: x.detail.proxy.status ?? null } : null,
        metrics: c
          ? {
              cpu_percent: c.cpu_percent,
              memory_percent: (c.memory_used_bytes / c.memory_total_bytes) * 100,
              memory_used_bytes: c.memory_used_bytes,
              memory_total_bytes: c.memory_total_bytes,
              disk_percent: c.disk_used_percent,
              disk_used_bytes: c.disk_used_bytes,
              disk_total_bytes: c.disk_total_bytes,
              disk_free_bytes: c.disk_total_bytes - c.disk_used_bytes,
              load1: c.load1,
            }
          : null,
        metrics_error: x.metricsError ?? null,
        cleanup: x.cleanup
          ? {
              schedule: x.cleanup.docker_cleanup_frequency,
              threshold_percent: x.cleanup.docker_cleanup_threshold,
              forced: x.cleanup.force_docker_cleanup,
              keeps_rollback_images: !x.cleanup.disable_application_image_retention,
            }
          : null,
        last_cleanup: run ? { status: run.status, at: iso(ts(run.finished_at ?? run.created_at)), message: run.message ?? null } : null,
      };
    }),
    resources: s.resources.map((r) => {
      const up = isRunning(r.status) ? s.uptime[r.uuid] : undefined;
      return {
        uuid: r.uuid,
        name: r.name,
        kind: r.kind,
        type: r.type,
        status: r.status,
        running: isRunning(r.status),
        server_uuid: r.serverUuid,
        server: r.serverName,
        project: r.project,
        environment: r.env,
        domains: r.fqdn ? r.fqdn.split(',').map((d) => d.trim()).filter(Boolean) : [],
        up_since: iso(up?.since),
        uptime_seconds: up?.since ? Math.round((now - up.since) / 1000) : null,
        auto_restart: up?.autoRestart ?? null,
        restart_count: up?.restartCount ?? null,
      };
    }),
    deployments: {
      active: s.activeDeployments.filter((d) => isActiveDeployment(d.status)).map(deployment),
      failed_24h: s.failedDeployments.filter((d) => now - ts(d.created_at) < DAY).map(deployment),
    },
    security: s.security
      .filter((v) => v.security.status !== 'ok' && v.security.status !== 'not_checked')
      .map((v) => ({
        uuid: v.uuid,
        name: v.name,
        type: v.type,
        server: serverName.get(v.server_uuid ?? '') ?? null,
        status: v.security.status,
        label: securityLabel(v.security.status),
        any_exploited: !!v.security.any_exploited,
        exploited: v.security.exploited_count ?? 0,
        critical: v.security.critical_count ?? 0,
        high: v.security.high_count ?? 0,
        medium: v.security.medium_count ?? 0,
        action: v.security.action ?? null,
        checked_at: iso(ts(v.security.checked_at)),
      })),
    alerts: computeAlerts(s, now).map(alertJson),
  };
}

export function printJson(s: State, cfg: Config) {
  console.log(JSON.stringify(snapshotJson(s, cfg), null, 2));
}

export interface CheckResult {
  /** 0 ok, 1 warnings, 2 errors, 3 unknown (Coolify can't be read). */
  code: 0 | 1 | 2 | 3;
  status: 'OK' | 'WARNING' | 'CRITICAL' | 'UNKNOWN';
  errors: number;
  warnings: number;
  /** One line per alert or load error. */
  lines: string[];
  summary: string;
}

/** What --check and the HTTP /check report: alerts (not the info ones) and load errors. */
export function checkResult(s: State, now = Date.now()): CheckResult {
  const alerts = computeAlerts(s, now).filter((a) => a.level !== 'info');
  const errors = alerts.filter((a) => a.level === 'error').length;
  const loadErrors = Object.entries(s.errors).filter(([, e]) => e);
  const warnings = alerts.length - errors + loadErrors.length;
  const lines = [
    ...alerts.map((a) => `${a.level.toUpperCase().padEnd(5)} ${a.title} — ${a.detail} (${a.where})`),
    ...loadErrors.map(([src, e]) => `WARN  could not load ${src}: ${e}`),
  ];
  const code = s.connectError ? 3 : errors ? 2 : warnings ? 1 : 0;
  const status = (['OK', 'WARNING', 'CRITICAL', 'UNKNOWN'] as const)[code];
  const summary = s.connectError
    ? `UNKNOWN: ${s.connectError}`
    : `${status}: ${errors} error(s), ${warnings} warning(s) · ` +
      `${s.servers.length} servers, ${s.resources.length} resources · Coolify ${s.version ?? '?'} (${s.team?.name ?? '?'})`;
  return { code, status, errors, warnings, lines, summary };
}

/**
 * --check: one line per alert, then a summary. Exit code like a monitoring plugin:
 * 0 ok, 1 warnings, 2 errors (3 = Coolify could not be read).
 */
export function printCheck(s: State): number {
  const r = checkResult(s);
  for (const l of r.lines) console.log(l);
  console.log(r.summary);
  return r.code;
}
