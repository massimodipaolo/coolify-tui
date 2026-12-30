import type { Config } from '../config.js';
import { ts } from '../format.js';
import { ToolError, type CoolifyMcp } from '../mcp/client.js';
import type { CoolifyRest } from '../mcp/rest.js';
import type {
  ApplicationDetail,
  ApplicationFull,
  AuditEvent,
  AuditPage,
  CleanupRun,
  CleanupSettings,
  DatabaseFull,
  Deployment,
  DeploymentDetail,
  Logs,
  Metrics,
  ResourceKind,
  ResourceRow,
  ServerDetail,
  ServerDomains,
  ServerResource,
  ServerSummary,
  ServiceChild,
  ServiceFull,
  Team,
  VulnDetail,
  VulnResource,
} from '../mcp/types.js';

/** What get_logs is asked for: a resource, or one container of a service (with its parent). */
export interface LogTarget {
  resource: 'application' | 'database' | 'service' | 'service_application' | 'service_database';
  uuid: string;
  parentUuid?: string;
  label: string;
}

export type ResourceDetail =
  | { kind: 'application'; app: ApplicationFull }
  | { kind: 'service'; service: ServiceFull; apps: ServiceChild[]; dbs: ServiceChild[] }
  | { kind: 'database'; db: DatabaseFull };

export interface ServerView extends ServerSummary {
  detail?: ServerDetail;
  metrics?: Metrics;
  metricsError?: string;
  cleanup?: CleanupSettings;
  cleanupRuns: CleanupRun[];
  /** A cleanup started from this console. */
  job?: { state: 'running' | 'done' | 'failed'; message: string; at: number };
}

export interface ResourceView {
  /** serverUuid:uuid — a resource can run on several servers. */
  key: string;
  uuid: string;
  name: string;
  kind: ResourceKind;
  type: string;
  status: string;
  serverUuid: string;
  serverName: string;
  project: string;
  env: string;
  fqdn?: string;
}

export interface Uptime {
  /** Last finished deployment or restart (ms). */
  since?: number;
  /** Set when the last start was an automatic restart (e.g. "crash"). */
  autoRestart?: string;
  restartCount?: number;
}

export interface ActionState {
  state: 'pending' | 'ok' | 'error';
  message: string;
  at: number;
}

export interface Message {
  text: string;
  level: 'info' | 'ok' | 'warn' | 'error';
  at: number;
}

export type ControlAction = 'start' | 'stop' | 'restart';

export type Source = 'deployments' | 'history' | 'servers' | 'resources' | 'meta' | 'security';

export interface State {
  profile: string;
  connected: boolean;
  connectError?: string;
  tools: Set<string>;
  version?: string;
  team?: Team;
  /** In progress + queued. */
  activeDeployments: Deployment[];
  failedDeployments: Deployment[];
  /** Latest deployments of the team, newest first. */
  recentDeployments: Deployment[];
  servers: ServerView[];
  resources: ResourceView[];
  uptime: Record<string, Uptime>;
  /** Image vulnerability status per resource, worst first. */
  security: VulnResource[];
  loading: Record<Source, boolean>;
  updated: Partial<Record<Source, number>>;
  errors: Partial<Record<Source, string>>;
  actions: Record<string, ActionState>;
  message?: Message;
}

/** How often each part refreshes (ms). */
export const INTERVALS: Record<Source, number> = {
  deployments: 10_000, // REST, cheap
  history: 60_000, // MCP (no REST equivalent); also reloaded when the running set changes
  servers: 60_000,
  resources: 120_000,
  meta: 600_000, // projects, environments, restart counters
  security: 900_000, // scans run a few times a day
};

const SOURCES = Object.keys(INTERVALS) as Source[];

/** Fields of a REST deployment row (an ApplicationDeploymentQueue). */
type RestDeployment = Omit<Deployment, 'application_uuid'> & { application_id: string | number; logs?: unknown };
type RestServerResource = ServerResource & { id?: number };
type DeploymentPage = { data?: Deployment[]; _pagination?: { total_pages?: number } };
interface RestApp extends ApplicationDetail {
  name: string;
  environment_id?: number;
  fqdn?: string | null;
  status: string;
}
interface RestService {
  uuid: string;
  name: string;
  environment_id?: number;
  service_type?: string | null;
  status: string;
}
interface RestDatabase {
  uuid: string;
  name: string;
  environment_id?: number;
  database_type?: string | null;
  status: string;
}
interface RestProject {
  uuid: string;
  name: string;
  environments?: { id: number; name: string }[];
}

interface Meta {
  project: string;
  env: string;
  fqdn?: string;
  type?: string;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const settled = <T>(r: PromiseSettledResult<T>) => (r.status === 'fulfilled' ? r.value : undefined);
const kindOf = (type: string): ResourceKind =>
  type === 'application' ? 'application' : type === 'service' ? 'service' : 'database';
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/** Server detail without the proxy configuration and other fields the console never shows (some hold secrets). */
function pickServer(x: ServerDetail & { proxy?: Record<string, unknown> | null }): ServerDetail {
  const m = x.server_metadata;
  return {
    uuid: x.uuid,
    name: x.name,
    description: x.description,
    ip: x.ip,
    proxy:
      x.proxy?.type || x.proxy?.status
        ? { type: (x.proxy.type as string | undefined)?.toLowerCase(), status: x.proxy.status as string | undefined }
        : undefined,
    detected_traefik_version: x.detected_traefik_version,
    sentinel_updated_at: x.sentinel_updated_at,
    settings: { is_metrics_enabled: x.settings?.is_metrics_enabled, concurrent_builds: x.settings?.concurrent_builds },
    server_metadata: m
      ? { os: m.os, arch: m.arch, kernel: m.kernel, cpus: m.cpus, memory_bytes: m.memory_bytes, uptime_since: m.uptime_since }
      : null,
  };
}

const pickCleanup = (c: CleanupSettings): CleanupSettings => ({
  docker_cleanup_frequency: c.docker_cleanup_frequency,
  docker_cleanup_threshold: c.docker_cleanup_threshold,
  force_docker_cleanup: c.force_docker_cleanup,
  delete_unused_volumes: c.delete_unused_volumes,
  delete_unused_networks: c.delete_unused_networks,
  disable_application_image_retention: c.disable_application_image_retention,
});

const pickRun = (r: CleanupRun): CleanupRun => ({
  uuid: r.uuid,
  status: r.status,
  message: r.message,
  finished_at: r.finished_at,
  created_at: r.created_at,
});

const pickVuln = (r: VulnResource): VulnResource => ({
  uuid: r.uuid,
  name: r.name,
  type: r.type,
  server_uuid: r.server_uuid,
  images: r.images,
  security: {
    status: r.security?.status ?? 'not_checked',
    label: r.security?.label,
    action: r.security?.action,
    check_reason: r.security?.check_reason,
    problem_count: r.security?.problem_count,
    exploited_count: r.security?.exploited_count,
    any_exploited: r.security?.any_exploited,
    critical_count: r.security?.critical_count,
    high_count: r.security?.high_count,
    medium_count: r.security?.medium_count,
    checked_at: r.security?.checked_at,
    actions: (r.security?.actions ?? []).map((a) => ({ type: a.type, sentence: a.sentence, target: a.target, image: a.image })),
  },
});

/**
 * All console data, refreshed on timers outside React. Components read it with useSyncExternalStore;
 * the snapshot modes use refreshAll() once.
 *
 * Polled reads go through REST (Coolify audits every MCP tool call, reads included); MCP serves
 * what REST lacks (server metrics, deployment history, logs) and every action. When a REST read
 * fails, the MCP tool is used instead for 10 minutes.
 */
export class Store {
  private state: State;
  private listeners = new Set<() => void>();
  private timers: NodeJS.Timeout[] = [];
  private restDownUntil = 0;
  private cleanupAt = 0;

  /** Numeric application id (REST deployments) → uuid. */
  private appIds = new Map<string, string>();
  private meta = new Map<string, Meta>();
  private metaAt = 0;
  private envNames = new Map<number, { project: string; env: string }>();
  private envNamesAt = 0;
  private restartInfo = new Map<string, ApplicationDetail>();
  /** Last finished deployment per application (ms). */
  private lastFinished = new Map<string, number>();
  private backfilled = false;

  constructor(
    private mcp: CoolifyMcp,
    private rest: CoolifyRest,
    private cfg: Config,
    /** Minutes of metric history read per server (the console draws 24 h sparklines). */
    private metricsMinutes = 1440,
  ) {
    this.state = {
      profile: cfg.name,
      connected: false,
      tools: new Set(),
      activeDeployments: [],
      failedDeployments: [],
      recentDeployments: [],
      servers: [],
      resources: [],
      uptime: {},
      security: [],
      loading: Object.fromEntries(SOURCES.map((s) => [s, false])) as Record<Source, boolean>,
      updated: {},
      errors: {},
      actions: {},
    };
  }

  getState = () => this.state;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private set(patch: Partial<State> | ((s: State) => Partial<State>)) {
    this.state = { ...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch) };
    for (const fn of this.listeners) fn();
  }

  notify(text: string, level: Message['level'] = 'info') {
    this.set({ message: { text, level, at: Date.now() } });
  }

  /** REST first; the MCP tool when REST fails (API disabled, endpoint missing…). */
  private async either<T>(viaRest: () => Promise<T>, viaMcp: () => Promise<T>): Promise<T> {
    if (Date.now() >= this.restDownUntil) {
      try {
        return await viaRest();
      } catch (e) {
        const msg = errText(e);
        // API off / token without REST access: stop trying for a while. Rate limited: pause briefly.
        if (/\b(401|403)\b/.test(msg)) this.restDownUntil = Date.now() + 600_000;
        else if (/\b429\b|too many/i.test(msg)) this.restDownUntil = Date.now() + 60_000;
      }
    }
    return viaMcp();
  }

  // ---------- permissions ----------

  private can(tool: string) {
    return !this.cfg.readonly && this.state.tools.has(tool);
  }
  get canControl() {
    return this.can('control');
  }
  get canDeploy() {
    return this.can('deploy');
  }
  get canCleanup() {
    return this.can('docker_cleanup');
  }
  get canCancel() {
    return this.can('cancel_deployment');
  }
  get canProxy() {
    return this.can('manage_proxy');
  }
  get canLogs() {
    return this.state.tools.has('get_logs');
  }

  // ---------- lifecycle ----------

  async connect() {
    try {
      await this.mcp.connect();
      this.set({ connected: true, connectError: undefined, tools: this.mcp.tools });
    } catch (e) {
      this.set({ connected: false, connectError: errText(e) });
      throw e;
    }
    const [version, team] = await Promise.all([
      this.either(
        () => this.rest.text('/version').then((v) => v.trim().replace(/^"|"$/g, '')),
        () => this.mcp.data<{ coolify_version: string }>('get_infrastructure_overview').then((o) => o.coolify_version),
      ).catch(() => undefined),
      this.either(
        () => this.rest.get<Team>('/teams/current'),
        () => this.mcp.data<Team>('get_current_team'),
      ).catch(() => undefined),
    ]);
    this.set({ version, team: team ? { name: team.name } : undefined });
  }

  /** Loads everything once, in dependency order. */
  async refreshAll() {
    await this.connect();
    await Promise.all([this.refresh('servers'), this.refresh('meta'), this.refresh('security')]);
    await this.refresh('resources');
    await Promise.all([this.refresh('deployments'), this.refresh('history')]);
  }

  /** Loads everything, then refreshes each part on its interval (`intervals` overrides the defaults). */
  start(intervals: Partial<Record<Source, number>> = {}) {
    const done = this.refreshAll();
    done.catch(() => {});
    for (const source of SOURCES) {
      this.timers.push(setInterval(() => void this.refresh(source), intervals[source] ?? INTERVALS[source]));
    }
    return done;
  }

  stop() {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    this.listeners.clear();
  }

  /** Refreshes one part; skipped if it is already loading. Errors are kept per part. */
  async refresh(source: Source) {
    if (this.state.loading[source]) return;
    if (!this.state.connected) {
      try {
        await this.connect();
      } catch {
        return;
      }
    }
    this.set((s) => ({ loading: { ...s.loading, [source]: true } }));
    try {
      if (source === 'deployments') await this.loadDeployments();
      if (source === 'history') await this.loadHistory();
      if (source === 'servers') await this.loadServers();
      if (source === 'resources') await this.loadResources();
      if (source === 'meta') await this.loadMeta();
      if (source === 'security') await this.loadSecurity();
      this.set((s) => ({ updated: { ...s.updated, [source]: Date.now() }, errors: { ...s.errors, [source]: undefined } }));
    } catch (e) {
      this.set((s) => ({ errors: { ...s.errors, [source]: errText(e) } }));
    } finally {
      this.set((s) => ({ loading: { ...s.loading, [source]: false } }));
    }
  }

  // ---------- deployments ----------

  /** REST rows of the running deployments (without their logs), kept to map ids to uuids later. */
  private activeRows: RestDeployment[] = [];

  private mapActive(): Deployment[] {
    return this.activeRows.map(({ application_id, ...d }) => ({ ...d, application_uuid: this.appIds.get(String(application_id)) ?? '' }));
  }

  private async loadDeployments() {
    const prev = new Set(this.state.activeDeployments.map((d) => d.deployment_uuid));
    const active = await this.either(
      async () => {
        this.activeRows = (await this.rest.get<RestDeployment[]>('/deployments')).map(({ logs: _logs, ...d }) => d);
        return this.mapActive();
      },
      () => this.mcp.data<Deployment[]>('list_deployments').then((x) => x ?? []),
    );
    active.sort((a, b) => ts(b.created_at) - ts(a.created_at));
    this.set({ activeDeployments: active });
    // A deployment started or ended: the history (and the uptimes) changed.
    const changed = active.length !== prev.size || active.some((d) => !prev.has(d.deployment_uuid));
    if (changed && this.state.updated.history) void this.refresh('history');
  }

  private async loadHistory() {
    const [page1, failed] = await Promise.all([
      this.mcp.call<DeploymentPage>('list_deployments', { status: 'all', per_page: 100 }),
      this.mcp.data<Deployment[]>('list_deployments', { status: 'failed', per_page: 20 }),
    ]);
    const recent = page1?.data ?? [];
    this.set({ recentDeployments: recent, failedDeployments: failed ?? [] });
    this.noteFinished(recent);
    if (!this.backfilled && this.state.resources.length) await this.backfill(page1?._pagination?.total_pages ?? 1);
    this.computeUptime();
  }

  private noteFinished(list: Deployment[]) {
    for (const d of list) {
      if (d.status !== 'finished') continue;
      const t = ts(d.finished_at ?? d.updated_at);
      if (Number.isFinite(t) && !(t <= (this.lastFinished.get(d.application_uuid) ?? 0))) this.lastFinished.set(d.application_uuid, t);
    }
  }

  /**
   * Once per session: walks the team's deployment history (100 per call) until every application
   * has its last finished deployment, instead of one call per application.
   */
  private async backfill(totalPages: number) {
    this.backfilled = true;
    const want = () => this.state.resources.some((r) => r.kind === 'application' && !this.lastFinished.has(r.uuid));
    const last = Math.min(totalPages, 30);
    for (let from = 2; from <= last && want(); from += 5) {
      const pages = Array.from({ length: Math.min(5, last - from + 1) }, (_, i) => from + i);
      const results = await Promise.all(
        pages.map((page) => this.mcp.call<DeploymentPage>('list_deployments', { status: 'all', per_page: 100, page }).catch(() => undefined)),
      );
      for (const r of results) this.noteFinished(r?.data ?? []);
    }
  }

  /**
   * The API exposes no container start time. Uptime = time since the app's last finished deployment
   * (a Coolify restart is also a deployment) or its last automatic restart, whichever is later.
   */
  private computeUptime() {
    const result: Record<string, Uptime> = {};
    for (const r of this.state.resources) {
      if (r.kind !== 'application' || result[r.uuid]) continue;
      const deployed = this.lastFinished.get(r.uuid) ?? NaN;
      const app = this.restartInfo.get(r.uuid);
      const restarted = ts(app?.last_restart_at);
      result[r.uuid] =
        Number.isFinite(restarted) && !(restarted <= deployed)
          ? { since: restarted, autoRestart: app?.last_restart_type ?? 'restart', restartCount: app?.restart_count }
          : { since: Number.isFinite(deployed) ? deployed : undefined, restartCount: app?.restart_count };
    }
    this.set({ uptime: result });
  }

  // ---------- servers ----------

  private filterServers(list: ServerSummary[]) {
    if (!this.cfg.servers.length) return list;
    const want = new Set(this.cfg.servers);
    return list.filter((s) => want.has(s.name) || want.has(s.uuid) || want.has(s.ip));
  }

  private listServers() {
    return this.either(
      async () =>
        (await this.rest.get<ServerSummary[]>('/servers')).map(({ uuid, name, ip, is_reachable, is_usable }) => ({
          uuid,
          name,
          ip,
          is_reachable,
          is_usable,
        })),
      () => this.mcp.all<ServerSummary>('list_servers'),
    ).then((l) => this.filterServers(l));
  }

  private metrics(uuid: string) {
    return this.mcp.data<Metrics>('get_server_metrics', { server_uuid: uuid, minutes: this.metricsMinutes });
  }

  private cleanupRuns(uuid: string) {
    return this.either(
      () => this.rest.get<CleanupRun[]>(`/servers/${uuid}/docker-cleanup/executions`),
      () => this.mcp.data<CleanupRun[]>('docker_cleanup', { action: 'executions', uuid }),
    ).then((runs) => (runs ?? []).slice(0, 10).map(pickRun));
  }

  private async loadServers() {
    const list = await this.listServers();
    const prev = new Map(this.state.servers.map((s) => [s.uuid, s]));
    const slow = Date.now() - this.cleanupAt > 300_000;
    if (slow) this.cleanupAt = Date.now();
    const views = await Promise.all(
      list.map(async (s): Promise<ServerView> => {
        const [detail, metrics, cleanup, runs] = await Promise.allSettled([
          this.either(
            () => this.rest.get<ServerDetail>(`/servers/${s.uuid}`),
            () => this.mcp.data<ServerDetail>('get_server', { uuid: s.uuid }),
          ).then(pickServer),
          this.metrics(s.uuid),
          // Cleanup settings and runs change rarely: every 5 minutes.
          slow
            ? this.either(
                () => this.rest.get<CleanupSettings>(`/servers/${s.uuid}/docker-cleanup`),
                () => this.mcp.data<CleanupSettings>('docker_cleanup', { action: 'get', uuid: s.uuid }),
              ).then(pickCleanup)
            : Promise.reject(new Error('skipped')),
          slow || prev.get(s.uuid)?.job ? this.cleanupRuns(s.uuid) : Promise.reject(new Error('skipped')),
        ]);
        const old = prev.get(s.uuid);
        const metricsError =
          metrics.status === 'rejected'
            ? /not enabled/i.test(errText(metrics.reason))
              ? 'metrics off'
              : errText(metrics.reason)
            : undefined;
        return {
          ...s,
          detail: settled(detail) ?? old?.detail,
          metrics: settled(metrics),
          metricsError,
          cleanup: settled(cleanup) ?? old?.cleanup,
          cleanupRuns: settled(runs) ?? old?.cleanupRuns ?? [],
          job: old?.job,
        };
      }),
    );
    views.sort((a, b) => byName(a.name, b.name));
    this.set({ servers: views });
  }

  // ---------- resources ----------

  /** Project/environment names, domains and restart counters of every resource (changes rarely). */
  private async loadMeta() {
    try {
      const [apps, services, dbs] = await Promise.all([
        this.rest.get<RestApp[]>('/applications'),
        this.rest.get<RestService[]>('/services'),
        this.rest.get<RestDatabase[]>('/databases'),
      ]);
      const envIds = [...apps, ...services, ...dbs].map((r) => r.environment_id).filter((x): x is number => x !== undefined);
      if (envIds.some((id) => !this.envNames.has(id)) || Date.now() - this.envNamesAt > 1_800_000) await this.loadEnvNames();
      const where = (id?: number) => (id !== undefined ? this.envNames.get(id) : undefined) ?? { project: '?', env: '' };
      const meta = new Map<string, Meta>();
      for (const a of apps) meta.set(a.uuid, { ...where(a.environment_id), fqdn: a.fqdn ?? undefined });
      for (const s of services) meta.set(s.uuid, { ...where(s.environment_id), type: s.service_type ?? undefined });
      for (const d of dbs) meta.set(d.uuid, { ...where(d.environment_id), type: d.database_type ?? undefined });
      this.meta = meta;
      this.restartInfo = new Map(
        apps.map((a) => [a.uuid, { uuid: a.uuid, last_restart_at: a.last_restart_at, last_restart_type: a.last_restart_type, restart_count: a.restart_count }]),
      );
    } catch {
      // REST unavailable: the MCP team lists carry project and environment names (no restart counters).
      const rows = (
        await Promise.all([this.mcp.all<ResourceRow>('list_applications'), this.mcp.all<ResourceRow>('list_services'), this.mcp.all<ResourceRow>('list_databases')])
      ).flat();
      this.meta = new Map(
        rows.map((r) => [r.uuid, { project: r.project_name ?? '?', env: r.environment_name ?? '', fqdn: r.fqdn ?? undefined, type: r.type }]),
      );
    }
    this.metaAt = Date.now();
    if (this.state.resources.length) {
      this.set((s) => ({ resources: s.resources.map((r) => this.withMeta(r)) }));
      this.computeUptime();
    }
  }

  private async loadEnvNames() {
    const projects = await this.rest.get<RestProject[]>('/projects');
    const full = await Promise.all(projects.map((p) => this.rest.get<RestProject>(`/projects/${p.uuid}`).catch(() => undefined)));
    const names = new Map<number, { project: string; env: string }>();
    for (const p of full) for (const e of p?.environments ?? []) names.set(e.id, { project: p!.name, env: e.name });
    this.envNames = names;
    this.envNamesAt = Date.now();
  }

  private withMeta(r: ResourceView): ResourceView {
    const m = this.meta.get(r.uuid);
    if (!m) return r;
    return {
      ...r,
      project: m.project,
      env: m.env,
      fqdn: m.fqdn ?? r.fqdn,
      type: r.kind === 'database' ? (m.type ?? r.type).replace(/^standalone-/, '') : r.type,
    };
  }

  private async loadResources() {
    const servers: ServerSummary[] = this.state.servers.length ? this.state.servers : await this.listServers();
    const perServer = await Promise.all(
      servers.map(async (s) => ({
        s,
        list: await this.either(
          () => this.rest.get<RestServerResource[]>(`/servers/${s.uuid}/resources`),
          () => this.mcp.data<{ resources: RestServerResource[] }>('get_server_resources', { uuid: s.uuid }).then((r) => r?.resources ?? []),
        ),
      })),
    );
    for (const { list } of perServer) for (const r of list) if (r.type === 'application' && r.id !== undefined) this.appIds.set(String(r.id), r.uuid);
    if (!this.metaAt || perServer.some(({ list }) => list.some((r) => !this.meta.has(r.uuid)) && Date.now() - this.metaAt > 60_000)) {
      await this.loadMeta().catch(() => {});
    }

    const views: ResourceView[] = [];
    for (const { s, list } of perServer) {
      for (const r of list) {
        const kind = kindOf(r.type);
        views.push(
          this.withMeta({
            key: `${s.uuid}:${r.uuid}`,
            uuid: r.uuid,
            name: r.name,
            kind,
            type: kind === 'database' ? r.type.replace(/^standalone-/, '') : kind,
            status: r.status || '?',
            serverUuid: s.uuid,
            serverName: s.name,
            project: '?',
            env: '',
          }),
        );
      }
    }
    views.sort((a, b) => byName(a.serverName, b.serverName) || byName(a.project, b.project) || byName(a.name, b.name));
    this.set({ resources: views });
    // Running deployments read before the application ids were known.
    if (this.state.activeDeployments.some((d) => !d.application_uuid)) this.set({ activeDeployments: this.mapActive() });
    this.computeUptime();
  }

  // ---------- security ----------

  private async loadSecurity() {
    const r = await this.either(
      () => this.rest.get<{ resources: VulnResource[] }>('/vulnerabilities'),
      () => this.mcp.data<{ resources: VulnResource[] }>('get_vulnerabilities', { action: 'list' }),
    );
    this.set({ security: (r?.resources ?? []).map(pickVuln) });
  }

  /** Scanned images and vulnerabilities of one resource, worst first. */
  vulnDetail(
    r: { uuid: string; type: string },
    q: { page?: number; perPage?: number; state?: string; severity?: string; search?: string } = {},
  ): Promise<VulnDetail> {
    const type = r.type === 'service' || r.type === 'database' ? r.type : 'application';
    const query = { page: q.page ?? 1, per_page: q.perPage ?? 200, state: q.state, severity: q.severity, search: q.search || undefined };
    return this.either(
      () => this.rest.get<VulnDetail>(`/${type}s/${r.uuid}/vulnerabilities`, query),
      () =>
        this.mcp.data<VulnDetail>('get_vulnerabilities', {
          action: 'resource',
          resource: type,
          uuid: r.uuid,
          data: Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined)),
        }),
    );
  }

  // ---------- activity (audit log) ----------

  /** One page of the team's audit log. */
  auditEvents(q: { source?: string; search?: string; page?: number; perPage?: number }): Promise<AuditPage> {
    const query = { source: q.source, search: q.search, page: q.page ?? 1, per_page: q.perPage ?? 100 };
    return this.either(
      () => this.rest.get<AuditPage>('/audit-events', query),
      () => this.mcp.data<AuditPage>('list_audit_events', { action: 'list', data: query }),
    );
  }

  /**
   * Changes only: every source but the MCP read calls ("mcp.tool.called"), which flood the log
   * (each read of a monitoring tool is one event). The log can't filter them out, so each source is
   * read on its own and merged.
   */
  async auditChanges(search?: string, perSource = 60): Promise<AuditEvent[]> {
    const pages = await Promise.all(
      ['ui', 'api', 'webhook', 'scheduler', 'system', 'mcp'].map((source) =>
        this.auditEvents({ source, search, perPage: source === 'mcp' ? 100 : perSource })
          .then((p) => p.data ?? [])
          .catch(() => [] as AuditEvent[]),
      ),
    );
    return pages
      .flat()
      .filter((e) => e.event !== 'mcp.tool.called')
      .sort((a, b) => b.id - a.id);
  }

  // ---------- on-demand reads (detail screens; not kept in state) ----------

  async resourceDetail(r: { kind: ResourceKind; uuid: string }): Promise<ResourceDetail> {
    if (r.kind === 'application') return { kind: 'application', app: await this.mcp.data<ApplicationFull>('get_application', { uuid: r.uuid }) };
    if (r.kind === 'database') return { kind: 'database', db: await this.mcp.data<DatabaseFull>('get_database', { uuid: r.uuid }) };
    const [service, apps, dbs] = await Promise.all([
      this.mcp.data<ServiceFull>('get_service', { uuid: r.uuid }),
      this.mcp.data<{ applications: ServiceChild[] }>('list_service_applications', { uuid: r.uuid }).then((x) => x.applications ?? []),
      this.mcp.data<{ databases: ServiceChild[] }>('list_service_databases', { uuid: r.uuid }).then((x) => x.databases ?? []),
    ]);
    return { kind: 'service', service, apps, dbs };
  }

  appDeployments(uuid: string, perPage = 15) {
    return this.mcp.data<Deployment[]>('list_deployments', { application_uuid: uuid, per_page: perPage });
  }

  deployment(uuid: string, logLines = 100) {
    return this.mcp.data<DeploymentDetail>('get_deployment', { uuid, include_log_summary: true, log_lines: logLines });
  }

  async logs(t: LogTarget, lines = 500): Promise<string> {
    const r = await this.mcp.data<Logs>('get_logs', {
      resource: t.resource,
      uuid: t.uuid,
      ...(t.parentUuid ? { parent_uuid: t.parentUuid } : {}),
      lines,
      show_timestamps: true,
    });
    return r.logs ?? '';
  }

  /** MCP: REST only lists the domains per IP, MCP says which resource serves each one. */
  serverDomains(uuid: string) {
    return this.mcp.data<ServerDomains>('get_server_domains', { uuid });
  }

  // ---------- actions ----------

  async cancelDeployment(d: Deployment) {
    try {
      await this.mcp.call('cancel_deployment', { uuid: d.deployment_uuid });
      this.notify(`Deployment of ${d.application_name} cancelled.`, 'ok');
    } catch (e) {
      this.notify(`Cancel failed: ${errText(e)}`, 'error');
    }
    void this.refresh('deployments');
  }

  private setAction(key: string, state: ActionState['state'], message: string) {
    this.set((s) => ({ actions: { ...s.actions, [key]: { state, message, at: Date.now() } } }));
  }

  /** Coolify's start / stop / restart (restart recreates the containers). */
  async control(items: ResourceView[], action: ControlAction) {
    const ing = { start: 'starting', stop: 'stopping', restart: 'restarting' }[action];
    for (const it of items) this.setAction(it.key, 'pending', `${ing}…`);
    let ok = 0;
    await Promise.all(
      items.map(async (it) => {
        try {
          await this.mcp.call('control', { resource: it.kind, action, uuid: it.uuid, ...(action === 'stop' ? { confirm: true } : {}) });
          this.setAction(it.key, 'ok', `${action} queued`);
          ok++;
        } catch (e) {
          this.setAction(it.key, 'error', errText(e));
        }
      }),
    );
    this.notify(
      ok === items.length
        ? `${action[0].toUpperCase() + action.slice(1)} queued for ${ok === 1 ? items[0].name : `${ok} resources`}.`
        : `${action} queued for ${ok}/${items.length}; see the errors in the list.`,
      ok === items.length ? 'ok' : 'warn',
    );
    // Statuses change while containers are recreated.
    setTimeout(() => void this.refresh('deployments'), 3_000);
    setTimeout(() => void this.refresh('resources'), 15_000);
    setTimeout(() => void this.refresh('resources'), 45_000);
  }

  restart(items: ResourceView[]) {
    return this.control(items, 'restart');
  }

  /** Queues a deployment of an application (force = rebuild without cache). */
  async deploy(r: ResourceView, force = false) {
    this.setAction(r.key, 'pending', force ? 'force rebuild…' : 'deploying…');
    try {
      await this.mcp.call('deploy', { uuid: r.uuid, force });
      this.setAction(r.key, 'ok', 'deployment queued');
      this.notify(`Deployment of ${r.name} queued${force ? ' (force rebuild)' : ''}.`, 'ok');
    } catch (e) {
      this.setAction(r.key, 'error', errText(e));
      this.notify(`Deploy of ${r.name} failed: ${errText(e)}`, 'error');
    }
    setTimeout(() => void this.refresh('deployments'), 2_000);
  }

  /** Restarts the proxy of a server. Never reads or shows its configuration (it holds secrets). */
  async restartProxy(srv: ServerView) {
    try {
      await this.mcp.call('manage_proxy', { action: 'restart', uuid: srv.uuid, confirm: true });
      this.notify(`Proxy restart queued on ${srv.name}.`, 'ok');
    } catch (e) {
      this.notify(`Proxy restart on ${srv.name} failed: ${errText(e)}`, 'error');
    }
    setTimeout(() => void this.refresh('servers'), 10_000);
    setTimeout(() => void this.refresh('servers'), 40_000);
  }

  private setJob(uuid: string, job: ServerView['job']) {
    this.set((s) => ({ servers: s.servers.map((x) => (x.uuid === uuid ? { ...x, job } : x)) }));
  }

  /** Runs Coolify's Docker cleanup on a server and follows the job until it finishes (max ~5 min). */
  async cleanup(serverUuid: string) {
    const srv = this.state.servers.find((s) => s.uuid === serverUuid);
    if (!srv) return;
    const before = srv.cleanupRuns[0]?.uuid;
    this.setJob(serverUuid, { state: 'running', message: 'starting…', at: Date.now() });
    try {
      await this.mcp.call('docker_cleanup', { action: 'run', uuid: serverUuid, confirm: true });
    } catch (e) {
      const msg = e instanceof ToolError ? e.message : errText(e);
      this.setJob(serverUuid, { state: 'failed', message: msg, at: Date.now() });
      this.notify(`Cleanup on ${srv.name} failed: ${msg}`, 'error');
      return;
    }
    this.setJob(serverUuid, { state: 'running', message: 'running…', at: Date.now() });
    this.notify(`Docker cleanup started on ${srv.name}.`);
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      const runs = await this.cleanupRuns(serverUuid).catch(() => undefined);
      const run = runs?.[0];
      if (!run || run.uuid === before || run.status === 'running' || !run.finished_at) continue;
      const metrics = await this.metrics(serverUuid).catch(() => undefined);
      this.set((s) => ({
        servers: s.servers.map((x) =>
          x.uuid === serverUuid ? { ...x, cleanupRuns: runs, metrics: metrics ?? x.metrics, job: undefined } : x,
        ),
      }));
      const ok = run.status === 'success';
      this.notify(`${srv.name}: ${run.message ?? run.status}`, ok ? 'ok' : 'error');
      return;
    }
    this.setJob(serverUuid, { state: 'running', message: 'still running, check later', at: Date.now() });
  }
}
