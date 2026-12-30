/**
 * Minimal client for Coolify's REST API (/api/v1), same token as MCP.
 *
 * The console polls through REST where it can: Coolify writes an audit event for every MCP tool
 * call (reads included), while REST reads are not audited. MCP is kept for what REST lacks
 * (server metrics, deployment history, logs) and for actions.
 */
export class CoolifyRest {
  private active = 0;
  private queue: (() => void)[] = [];

  constructor(
    private baseUrl: string,
    private apiKey: string,
    private maxConcurrent = 6,
  ) {}

  private async slot() {
    if (this.active >= this.maxConcurrent) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
  }

  private release() {
    this.active--;
    this.queue.shift()?.();
  }

  async text(path: string, query?: Record<string, string | number | undefined>): Promise<string> {
    const qs = query
      ? new URLSearchParams(
          Object.entries(query)
            .filter(([, v]) => v !== undefined && v !== '')
            .map(([k, v]) => [k, String(v)]),
        ).toString()
      : '';
    await this.slot();
    try {
      const res = await fetch(`${this.baseUrl}/api/v1${path}${qs ? '?' + qs : ''}`, {
        headers: { Authorization: `Bearer ${this.apiKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(60_000),
      });
      const text = await res.text();
      if (!res.ok) {
        let msg = text.slice(0, 160);
        try {
          msg = JSON.parse(text).message ?? msg;
        } catch {
          // not JSON
        }
        throw new Error(`REST ${path}: ${res.status} ${msg}`);
      }
      return text;
    } finally {
      this.release();
    }
  }

  async get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T> {
    return JSON.parse(await this.text(path, query)) as T;
  }
}
