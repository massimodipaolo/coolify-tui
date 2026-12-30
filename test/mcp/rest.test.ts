import { afterEach, expect, it, vi } from 'vitest';
import { CoolifyRest } from '../../src/mcp/rest.js';
import { fakeCoolify, status } from '../helpers/coolify.js';

let coolify: Awaited<ReturnType<typeof fakeCoolify>> | undefined;
afterEach(async () => {
  await coolify?.close();
  vi.restoreAllMocks();
});

it('sends the token and only the query values that are set', async () => {
  coolify = await fakeCoolify({ rest: { '/servers': [{ uuid: 'a' }] } });
  expect(await new CoolifyRest(coolify.url, 'key').get('/servers', { page: 1, search: '', source: undefined, q: 'a b' })).toEqual([{ uuid: 'a' }]);
  expect(coolify.requests).toEqual([{ method: 'GET', url: '/api/v1/servers?page=1&q=a+b', auth: 'Bearer key' }]);
});
it('text gives the answer as is', async () => {
  coolify = await fakeCoolify({ rest: { '/version': '4.1.0' } });
  expect(await new CoolifyRest(coolify.url, 'key').text('/version')).toBe('4.1.0');
});
it("reports the status with Coolify's message, or the start of the page", async () => {
  coolify = await fakeCoolify({ rest: { '/a': status(403, { message: 'API is disabled.' }), '/b': status(502, 'x'.repeat(500)), '/c': status(500, {}) } });
  const rest = new CoolifyRest(coolify.url, 'key');
  await expect(rest.get('/a')).rejects.toThrow('REST /a: 403 API is disabled.');
  await expect(rest.get('/b')).rejects.toThrow(new Error(`REST /b: 502 ${'x'.repeat(160)}`));
  await expect(rest.get('/c')).rejects.toThrow('REST /c: 500 {}');
});
it('runs a limited number of calls at a time, and a failed call frees its place', async () => {
  let now = 0, most = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, 5));
    now--;
    if (String(url).endsWith('/3')) throw new Error('reset');
    return new Response('1');
  });
  const rest = new CoolifyRest('http://127.0.0.1', 'key', 2);
  const all = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => rest.get(`/${i}`)));
  expect(most).toBe(2);
  expect(all.map((r) => r.status).filter((s) => s === 'rejected')).toHaveLength(1);
});
