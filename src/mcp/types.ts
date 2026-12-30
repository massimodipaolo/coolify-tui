// Shapes of the Coolify MCP / REST results used by the console (only the fields we read).

export type ResourceKind = 'application' | 'service' | 'database';

export interface Team {
  name: string;
  member_count?: number;
}

export interface ServerSummary {
  uuid: string;
  name: string;
  ip: string;
  is_reachable: boolean;
  is_usable: boolean;
}

export interface ServerDetail {
  uuid: string;
  name: string;
  description?: string | null;
  ip: string;
  proxy?: { type?: string; status?: string };
  detected_traefik_version?: string | null;
  sentinel_updated_at?: string | null;
  settings?: { is_metrics_enabled?: boolean; concurrent_builds?: number };
  /** Collected by Coolify when the server is validated. */
  server_metadata?: { os?: string; arch?: string; kernel?: string; cpus?: number; memory_bytes?: number; uptime_since?: string } | null;
}

export interface MetricsCurrent {
  cpu_percent: number;
  memory_used_bytes: number;
  memory_total_bytes: number;
  disk_used_bytes: number;
  disk_total_bytes: number;
  disk_used_percent: number;
  load1: number;
  network_rx_bytes_per_sec: number;
  network_tx_bytes_per_sec: number;
}

/** [timestamp_ms, value] pairs. */
export type Series = [number, number][];

export type SeriesName =
  | 'cpu_percent'
  | 'memory_used_bytes'
  | 'disk_used_percent'
  | 'load1'
  | 'network_rx_bytes_per_sec'
  | 'network_tx_bytes_per_sec';

export interface Metrics {
  online: boolean;
  minutes: number;
  current: MetricsCurrent | null;
  series: Partial<Record<SeriesName, Series>>;
}

export interface CleanupSettings {
  docker_cleanup_frequency: string;
  docker_cleanup_threshold: number;
  force_docker_cleanup: boolean;
  delete_unused_volumes: boolean;
  delete_unused_networks: boolean;
  disable_application_image_retention: boolean;
}

export interface CleanupRun {
  uuid: string;
  status: string;
  message?: string | null;
  finished_at?: string | null;
  created_at: string;
}

export interface ServerResource {
  uuid: string;
  name: string;
  type: string;
  status: string;
}

export interface ResourceRow {
  uuid: string;
  name: string;
  status: string;
  type?: string;
  fqdn?: string | null;
  project_name?: string;
  environment_name?: string;
}

export interface Deployment {
  deployment_uuid: string;
  application_uuid: string;
  application_name: string;
  server_name: string;
  status: string;
  commit?: string | null;
  commit_message?: string | null;
  pull_request_id?: number;
  force_rebuild?: boolean;
  is_webhook?: boolean;
  is_api?: boolean;
  is_mcp?: boolean;
  restart_only?: boolean;
  rollback?: boolean;
  deployment_url?: string;
  created_at: string;
  updated_at: string;
  finished_at?: string | null;
}

export interface DeploymentDetail extends Deployment {
  log_summary?: { available: boolean; lines: number; truncated: boolean; text?: string | null } | null;
}

export interface ApplicationDetail {
  uuid: string;
  last_restart_at?: string | null;
  last_restart_type?: string | null;
  restart_count?: number;
}

/** get_application (only the fields shown). */
export interface ApplicationFull extends ApplicationDetail {
  name: string;
  description?: string | null;
  fqdn?: string | null;
  status: string;
  git_repository?: string | null;
  git_branch?: string | null;
  git_commit_sha?: string | null;
  docker_registry_image_name?: string | null;
  docker_registry_image_tag?: string | null;
  build_pack?: string | null;
  ports_exposes?: string | null;
  ports_mappings?: string | null;
  base_directory?: string | null;
  health_check_enabled?: boolean;
  health_check_path?: string | null;
  health_check_port?: string | null;
  limits_memory?: string | null;
  limits_cpus?: string | null;
  last_online_at?: string | null;
  max_restart_count?: number;
  restart_limit_reached?: boolean;
  is_maintenance_enabled?: boolean;
  created_at?: string;
  updated_at?: string;
}

/** get_service (only the fields shown). */
export interface ServiceFull {
  uuid: string;
  name: string;
  description?: string | null;
  service_type?: string | null;
  status: string;
  created_at?: string;
}

/** get_database (only the fields shown). */
export interface DatabaseFull extends ApplicationDetail {
  name: string;
  description?: string | null;
  status: string;
  image?: string | null;
  database_type?: string | null;
  is_public?: boolean;
  public_port?: number | null;
  started_at?: string | null;
  last_online_at?: string | null;
  limits_memory?: string | null;
  limits_cpus?: string | null;
  created_at?: string;
}

export interface ServiceChild {
  uuid: string;
  name: string;
  human_name?: string | null;
  status: string;
  fqdn?: string | null;
  image?: string | null;
}

export interface ServerDomains {
  server_uuid: string;
  domains: { resource_type: string; resource_uuid: string; resource_name: string; domains: string[] }[];
}

export interface Logs {
  ok: boolean;
  logs: string;
  lines: number;
  redacted?: boolean;
}

// ---------- security (image vulnerability scans) ----------

export type SecurityStatus = 'update_now' | 'update_available' | 'no_fix' | 'check_needed' | 'ok' | 'not_checked';

export interface SecurityAction {
  type?: string;
  sentence?: string;
  target?: string | null;
  image?: string | null;
}

export interface SecuritySummary {
  status: string;
  label?: string;
  action?: string | null;
  check_reason?: string | null;
  problem_count?: number;
  exploited_count?: number;
  any_exploited?: boolean;
  critical_count?: number;
  high_count?: number;
  medium_count?: number;
  checked_at?: string | null;
  actions?: SecurityAction[];
}

export interface VulnResource {
  uuid: string;
  name: string;
  type: string;
  server_uuid?: string;
  images?: { update?: number; total?: number };
  security: SecuritySummary;
}

export interface VulnImage {
  image_ref: string;
  scan_status?: string;
  error_code?: string | null;
  scanned_at?: string | null;
  truncated?: boolean;
  security_status?: string;
}

export interface VulnFinding {
  id: string;
  display_id?: string;
  title?: string | null;
  severity: string;
  package?: string;
  version?: string;
  package_type?: string;
  fixed_in?: string | null;
  state?: string;
  kev?: boolean;
  epss?: number | null;
  risk?: number | null;
  advisory_url?: string | null;
  image_ref?: string;
}

export interface VulnDetail {
  uuid: string;
  type: string;
  off_reason?: string | null;
  security: SecuritySummary;
  images: VulnImage[];
  findings: VulnFinding[];
  pagination?: { page: number; per_page: number; total: number };
}

// ---------- audit log ----------

export interface AuditEvent {
  id: number;
  event: string;
  source: string;
  action: string;
  level: string;
  actor_type?: string | null;
  actor_name?: string | null;
  actor_token_name?: string | null;
  resource_type?: string | null;
  resource_uuid?: string | null;
  resource_name?: string | null;
  description?: string | null;
  created_at: string;
  metadata?: Record<string, unknown> | null;
  changes?: Record<string, { old?: unknown; new?: unknown }> | null;
  ip_address?: string | null;
}

export interface AuditPage {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
  data: AuditEvent[];
}
