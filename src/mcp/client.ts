import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

/** A tool ran and reported an error (bad input, missing permission, not found…). */
export class ToolError extends Error {
  constructor(public tool: string, message: string) {
    super(message);
  }
}

interface Paginated<T> {
  data?: T[];
  _pagination?: { page: number; total_pages?: number };
}

function explainConnectError(e: unknown): Error {
  // The SDK gives the HTTP status as `code`; its message holds only the body.
  const code = (e as { code?: unknown } | undefined)?.code;
  const msg = `${typeof code === 'number' && code >= 400 ? `${code} ` : ''}${e instanceof Error ? e.message : String(e)}`;
  if (/\b404\b/.test(msg)) return new Error('Coolify MCP not found (404): enable it in Coolify > Settings > Advanced > MCP server.');
  if (/\b401\b/.test(msg)) return new Error('Unauthorized (401): check COOLIFY_API_KEY.');
  if (/\b403\b/.test(msg)) return new Error('MCP is disabled for this team (403): enable it in Team > General.');
  return new Error(`Cannot connect to Coolify MCP: ${msg}`);
}

/**
 * Thin client for Coolify's MCP server (Streamable HTTP). Parses the JSON payload of tool results,
 * turns tool errors into exceptions, follows Coolify's pagination and limits concurrent calls.
 */
export class CoolifyMcp {
  readonly url: string;
  private client?: Client;
  private connecting?: Promise<Client>;
  private active = 0;
  private waiting: (() => void)[] = [];
  /** Names of the tools this token can use (Coolify hides tools the token lacks permission for). */
  tools = new Set<string>();

  constructor(baseUrl: string, private apiKey: string, private maxConcurrent = 8) {
    this.url = `${baseUrl}/mcp`;
  }

  connect(): Promise<Client> {
    if (this.client) return Promise.resolve(this.client);
    this.connecting ??= (async () => {
      const client = new Client({ name: 'coolify-tui', version: '0.1.0' });
      const transport = new StreamableHTTPClientTransport(new URL(this.url), {
        requestInit: { headers: { Authorization: `Bearer ${this.apiKey}` } },
      });
      try {
        await client.connect(transport);
        const tools = [];
        let cursor: string | undefined;
        do {
          const page = await client.listTools(cursor ? { cursor } : {});
          tools.push(...page.tools);
          cursor = page.nextCursor;
        } while (cursor);
        this.tools = new Set(tools.map((t) => t.name));
      } catch (e) {
        await client.close().catch(() => {});
        throw explainConnectError(e);
      }
      this.client = client;
      return client;
    })().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  async close() {
    const c = this.client;
    this.client = undefined;
    await c?.close().catch(() => {});
  }

  private async slot<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) await new Promise<void>((r) => this.waiting.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }

  /** Calls a tool and returns its parsed JSON result. */
  async call<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const client = await this.connect();
    return this.slot(async () => {
      let result;
      try {
        result = await client.callTool({ name, arguments: args });
      } catch (e) {
        // Transport/session problem: reconnect on the next call.
        if (this.client === client) this.client = undefined;
        throw e;
      }
      const content = (result.content ?? []) as { type: string; text?: string }[];
      const text = content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
      if (result.isError) throw new ToolError(name, text || `${name} failed`);
      if (result.structuredContent) return result.structuredContent as T;
      try {
        return JSON.parse(text) as T;
      } catch {
        return { data: text } as T;
      }
    });
  }

  /** Calls a tool and returns the `data` field of its result. */
  async data<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const r = await this.call<{ data: T }>(name, args);
    return r.data;
  }

  /** Calls a paginated list tool and returns every row. */
  async all<T>(name: string, args: Record<string, unknown> = {}): Promise<T[]> {
    const rows: T[] = [];
    for (let page = 1; ; page++) {
      const r = await this.call<Paginated<T>>(name, { ...args, page, per_page: 100 });
      rows.push(...(r.data ?? []));
      if (!r._pagination || page >= (r._pagination.total_pages ?? 1)) return rows;
    }
  }
}
