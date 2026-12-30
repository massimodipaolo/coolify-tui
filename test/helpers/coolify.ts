import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

type ToolResult = { content?: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
export interface FakeOptions {
  /** REST answers by path (after /api/v1): a value, or a status with a body. */
  rest?: Record<string, unknown>;
  tools?: Record<string, (args: Record<string, unknown>) => unknown>;
  /** Makes /mcp answer with this HTTP status. */
  mcpStatus?: number;
  /** Tools per page of the tool list. */
  toolsPerPage?: number;
}
export const status = (code: number, body: unknown) => ({ __status: code, body });
/** A tool result given as is, instead of a value to wrap in JSON. */
export const raw = (result: ToolResult) => ({ __raw: result });

async function body(req: IncomingMessage) {
  let s = '';
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : undefined;
}

/** A Coolify on this machine: real HTTP and a real MCP server, made-up answers. */
export async function fakeCoolify(o: FakeOptions = {}) {
  const requests: { method: string; url: string; auth?: string }[] = [];
  const tools = o.tools ?? {};
  const http = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    requests.push({ method: req.method!, url: req.url!, auth: req.headers.authorization });
    if (url.pathname === '/mcp') {
      if (o.mcpStatus) return void res.writeHead(o.mcpStatus).end('no');
      const server = new Server({ name: 'fake', version: '1' }, { capabilities: { tools: {} } });
      server.setRequestHandler(ListToolsRequestSchema, (r) => {
        const names = Object.keys(tools), from = Number(r.params?.cursor ?? 0), to = from + (o.toolsPerPage ?? 100);
        return { tools: names.slice(from, to).map((name) => ({ name, inputSchema: { type: 'object' as const } })), ...(to < names.length ? { nextCursor: String(to) } : {}) };
      });
      server.setRequestHandler(CallToolRequestSchema, async (r) => {
        const out = await tools[r.params.name]?.(r.params.arguments ?? {});
        if (out && typeof out === 'object' && '__raw' in out) return out.__raw as never;
        return { content: [{ type: 'text' as const, text: JSON.stringify(out ?? null) }] };
      });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport as never);
      return transport.handleRequest(req, res, req.method === 'POST' ? await body(req) : undefined);
    }
    const answer = o.rest?.[url.pathname.replace('/api/v1', '')] as { __status?: number; body?: unknown } | undefined;
    if (answer === undefined) return void res.writeHead(404).end(JSON.stringify({ message: 'Not found.' }));
    const text = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
    if (answer?.__status) return void res.writeHead(answer.__status).end(text(answer.body));
    res.end(text(answer));
  });
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`,
    requests,
    close: () => {
      http.closeAllConnections();
      return new Promise<void>((r) => http.close(() => r()));
    },
  };
}
