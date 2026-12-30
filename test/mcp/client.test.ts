import { afterEach, describe, expect, it } from 'vitest';
import { CoolifyMcp, ToolError } from '../../src/mcp/client.js';
import { fakeCoolify, raw, type FakeOptions } from '../helpers/coolify.js';

let coolify: Awaited<ReturnType<typeof fakeCoolify>> | undefined;
let mcp: CoolifyMcp;
const start = async (o: FakeOptions, max?: number) => {
  coolify = await fakeCoolify(o);
  mcp = new CoolifyMcp(coolify.url, 'key', max);
};
afterEach(async () => {
  await mcp?.close();
  await coolify?.close();
});

describe('connect', () => {
  it('reads every page of the tool list, with the token', async () => {
    await start({ tools: { a: () => 1, b: () => 1, c: () => 1 }, toolsPerPage: 2 });
    await mcp.connect();
    expect([...mcp.tools]).toEqual(['a', 'b', 'c']);
    expect(new Set(coolify!.requests.map((r) => r.auth))).toEqual(new Set(['Bearer key']));
  });
  it('connects once for calls made together', async () => {
    await start({ tools: {} });
    const [a, b] = await Promise.all([mcp.connect(), mcp.connect()]);
    expect(a).toBe(b);
    expect(await mcp.connect()).toBe(a);
  });
  it.each([
    [404, 'enable it in Coolify > Settings'], [401, 'check COOLIFY_API_KEY'], [403, 'disabled for this team'], [500, 'Cannot connect to Coolify MCP'],
  ])('explains a %d', async (mcpStatus, text) => {
    await start({ mcpStatus });
    await expect(mcp.connect()).rejects.toThrow(text);
  });
});

describe('calls', () => {
  it('parse JSON, prefer structured content, and keep plain text', async () => {
    await start({
      tools: {
        json: (args) => ({ data: args }),
        structured: () => raw({ content: [{ type: 'text', text: 'ignored' }], structuredContent: { data: 2 } }),
        text: () => raw({ content: [{ type: 'text', text: 'all done' }] }),
      },
    });
    expect(await mcp.data('json', { uuid: 'x' })).toEqual({ uuid: 'x' });
    expect(await mcp.data('structured')).toBe(2);
    expect(await mcp.data('text')).toBe('all done');
  });
  it('a tool that fails throws a ToolError with its message', async () => {
    await start({ tools: { bad: () => raw({ content: [{ type: 'text', text: 'Missing permission' }], isError: true }), silent: () => raw({ content: [], isError: true }) } });
    await expect(mcp.call('bad')).rejects.toThrow(new ToolError('bad', 'Missing permission'));
    await expect(mcp.call('silent')).rejects.toThrow('silent failed');
  });
  it('all follows the pages', async () => {
    await start({ tools: { list: ({ page, per_page }) => ({ data: [`${page}/${per_page}`], _pagination: { page, total_pages: 3 } }), single: () => ({ data: [1] }) } });
    expect(await mcp.all('list')).toEqual(['1/100', '2/100', '3/100']);
    expect(await mcp.all('single')).toEqual([1]);
  });
  it('run a limited number at a time', async () => {
    let now = 0, most = 0;
    await start({
      tools: {
        slow: async () => {
          most = Math.max(most, ++now);
          await new Promise((r) => setTimeout(r, 20));
          now--;
          return 1;
        },
      },
    }, 2);
    await Promise.all(Array.from({ length: 6 }, () => mcp.call('slow')));
    expect(most).toBe(2);
  });
  it('reconnect after the connection is lost', async () => {
    await start({ tools: { ping: () => ({ data: 'pong' }) } });
    const first = await mcp.connect();
    await first.close();
    await expect(mcp.data('ping')).rejects.toThrow();
    expect(await mcp.data('ping')).toBe('pong');
  });
});
