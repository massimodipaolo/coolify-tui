// Formatting helpers shared by the TUI and the snapshot printer.

export type Color = 'green' | 'yellow' | 'red' | 'gray' | 'cyan' | 'blue' | 'magenta' | 'white';

/** Parses Coolify timestamps; values without a timezone are UTC. */
export function ts(s?: string | null): number {
  if (!s) return Number.NaN;
  return Date.parse(/([zZ]|[+-]\d\d:?\d\d)$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
}

/** Truncates (with …) or pads a string to exactly `w` cells. */
export function fit(s: string, w: number, align: 'left' | 'right' = 'left'): string {
  if (w <= 0) return '';
  const chars = [...s];
  if (chars.length > w) return chars.slice(0, Math.max(0, w - 1)).join('') + '…';
  const pad = ' '.repeat(w - chars.length);
  return align === 'left' ? s + pad : pad + s;
}

export function dur(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const m = Math.floor(ms / 60000);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d) return `${d}d ${h % 24}h`;
  if (h) return `${h}h ${m % 60}m`;
  return `${m}m`;
}

export function ago(t: number | undefined, now = Date.now()): string {
  if (!t || !Number.isFinite(t)) return 'never';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function bytes(b: number | undefined): string {
  if (b === undefined || !Number.isFinite(b)) return '—';
  if (b >= 1e12) return `${(b / 1e12).toFixed(1)} TB`;
  if (b >= 1e10) return `${Math.round(b / 1e9)} GB`;
  if (b >= 1e9) return `${(b / 1e9).toFixed(1)} GB`;
  if (b >= 1e6) return `${Math.round(b / 1e6)} MB`;
  if (b >= 1e3) return `${Math.round(b / 1e3)} kB`;
  return `${Math.round(b)} B`;
}

export const rate = (bps: number | undefined) => (bps === undefined ? '—' : `${bytes(bps)}/s`);

const p2 = (n: number) => String(n).padStart(2, '0');

/** "HH:MM" for today, "DD/MM HH:MM" otherwise (local time). */
export function when(t: number): string {
  if (!Number.isFinite(t)) return '?';
  const d = new Date(t);
  const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  return d.toDateString() === new Date().toDateString() ? hm : `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${hm}`;
}

export const clock = (t = Date.now()) => {
  const d = new Date(t);
  return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
};

export const pctColor = (p: number | undefined): Color =>
  p === undefined || !Number.isFinite(p) ? 'gray' : p >= 90 ? 'red' : p >= 75 ? 'yellow' : 'green';

/** 256 colours or more: exact colours can be used. */
export const manyColors = () => process.stdout.getColorDepth?.() >= 8;

export const isRunning = (status: string) => /^running/.test(status);

export function statusColor(status: string): Color {
  if (/unhealthy|degraded/.test(status)) return isRunning(status) ? 'yellow' : 'red';
  if (isRunning(status)) return 'green';
  if (/exited|stopped|dead/.test(status)) return 'red';
  return 'yellow';
}

export function deployColor(status: string): Color {
  if (status === 'finished') return 'green';
  if (status === 'failed') return 'red';
  if (status === 'in_progress') return 'cyan';
  if (status === 'queued') return 'yellow';
  return 'gray';
}

export const isActiveDeployment = (status: string) => status === 'in_progress' || status === 'queued';

/** What started a deployment. */
export function trigger(d: { is_webhook?: boolean; is_api?: boolean; is_mcp?: boolean; restart_only?: boolean; rollback?: boolean; pull_request_id?: number }): string {
  if (d.rollback) return 'rollback';
  if (d.restart_only) return 'restart';
  if (d.pull_request_id) return `PR #${d.pull_request_id}`;
  if (d.is_webhook) return 'webhook';
  if (d.is_mcp) return 'mcp';
  if (d.is_api) return 'api';
  return 'manual';
}

/** Deployment duration: until finished, or until now while it runs. */
export function deployDuration(d: { created_at: string; finished_at?: string | null; updated_at: string; status: string }, now = Date.now()): string {
  const start = ts(d.created_at);
  const end = isActiveDeployment(d.status) ? now : ts(d.finished_at ?? d.updated_at);
  const s = Math.round((end - start) / 1000);
  if (!Number.isFinite(s) || s < 0) return '—';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${p2(s % 60)}s`;
  return `${Math.floor(s / 3600)}h ${p2(Math.floor(s / 60) % 60)}m`;
}

export const shortSha = (sha?: string | null) => (sha && /^[0-9a-f]{7,}$/i.test(sha) ? sha.slice(0, 7) : (sha ?? ''));

/** Coolify's comma-separated domain list → bare hosts. */
export const domains = (fqdn?: string | null) =>
  (fqdn ?? '')
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean);

/** Averages the last part of a series into `width` buckets. */
export function resample(series: [number, number][] | undefined, width: number): number[] {
  if (!series?.length || width <= 0) return [];
  if (series.length <= width) return series.map(([, v]) => v);
  const out: number[] = [];
  const step = series.length / width;
  for (let i = 0; i < width; i++) {
    const chunk = series.slice(Math.floor(i * step), Math.floor((i + 1) * step));
    out.push(chunk.reduce((s, [, v]) => s + v, 0) / Math.max(1, chunk.length));
  }
  return out;
}

const BLOCKS = '▁▂▃▄▅▆▇█';

/** A sparkline of exactly `width` cells (left-padded when there is little data). */
export function spark(values: number[], width: number, max?: number): string {
  if (width <= 0) return '';
  const top = max ?? Math.max(1e-9, ...values);
  const s = values
    .slice(-width)
    .map((v) => BLOCKS[Math.min(BLOCKS.length - 1, Math.max(0, Math.round((v / top) * (BLOCKS.length - 1))))])
    .join('');
  return s.padStart(width, ' ');
}

// ---------- security ----------

export const SECURITY_ORDER = ['update_now', 'update_available', 'no_fix', 'check_needed', 'ok', 'not_checked'] as const;

export const securityLabel = (status: string) =>
  ({
    update_now: 'update now',
    update_available: 'update avail.',
    no_fix: 'no fix yet',
    check_needed: 'check needed',
    ok: 'ok',
    not_checked: 'not checked',
  })[status] ?? status.replace(/_/g, ' ');

export function securityColor(status: string): Color {
  if (status === 'update_now') return 'red';
  if (status === 'update_available' || status === 'check_needed') return 'yellow';
  if (status === 'ok') return 'green';
  return 'gray';
}

export function severityColor(sev: string): Color {
  if (sev === 'critical') return 'red';
  if (sev === 'high') return 'magenta';
  if (sev === 'medium') return 'yellow';
  return 'gray';
}

// ---------- audit log ----------

export function sourceColor(source: string): Color {
  return ({ ui: 'cyan', api: 'blue', mcp: 'magenta', webhook: 'green', scheduler: 'yellow', system: 'yellow' } as Record<string, Color>)[source] ?? 'white';
}

const SECRET_KEY = /secret|token|password|passw|private|credential|key|value|configuration|cert|compose|dockerfile|env|labels|command/i;
const SAFE_KEY = /(_name|_uuid|_id|_count|_fields|_type|^abilities|^scopes|^expires_at)$/i;

/** One line per metadata field; values of keys that may carry secrets are hidden. */
export function describeFields(obj: Record<string, unknown> | null | undefined): [string, string][] {
  if (!obj) return [];
  return Object.entries(obj)
    .filter(([k]) => k !== 'team_id')
    .map(([k, v]) => [k, SECRET_KEY.test(k) && !SAFE_KEY.test(k) ? '••••' : short(v)]);
}

/** Changed fields as "old → new"; secret-looking fields hidden. */
export function describeChanges(ch: Record<string, { old?: unknown; new?: unknown }> | null | undefined): [string, string][] {
  if (!ch) return [];
  return Object.entries(ch).map(([k, v]) => [k, SECRET_KEY.test(k) && !SAFE_KEY.test(k) ? 'changed (hidden)' : `${short(v?.old)} → ${short(v?.new)}`]);
}

function short(v: unknown): string {
  if (v === null || v === undefined) return '∅';
  if (typeof v === 'string') return v.replace(/\s+/g, ' ');
  if (Array.isArray(v)) return v.map(short).join(', ') || '[]';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
