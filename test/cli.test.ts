import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeCoolify } from './helpers/coolify.js';

// The real program, as its own process, against a Coolify on this machine.
const ROOT = resolve(import.meta.dirname, '..');
let coolify: Awaited<ReturnType<typeof fakeCoolify>>;
let folder: string;

function run(args: string[], url = coolify.url) {
  // A .env of its own: the program reads it instead of the one of this project.
  writeFileSync(join(folder, '.env'), `COOLIFY_API_URL=${url}\nCOOLIFY_API_KEY=test\n`);
  return new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const p = spawn(process.execPath, [join(ROOT, 'node_modules/tsx/dist/cli.mjs'), join(ROOT, 'src/cli.tsx'), ...args], { cwd: folder });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => done({ code, out, err }));
  });
}

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'coolify-tui-'));
  const now = new Date().toISOString();
  coolify = await fakeCoolify({
    rest: {
      '/version': '4.1.0', '/teams/current': { name: 'Test team' }, '/deployments': [], '/vulnerabilities': { resources: [] },
      '/servers': [{ uuid: 's1', name: 'web-01', ip: '192.0.2.1', is_reachable: true, is_usable: true }],
      '/servers/s1': { uuid: 's1', name: 'web-01', ip: '192.0.2.1', proxy: { type: 'TRAEFIK', status: 'running' } },
      '/servers/s1/docker-cleanup': { docker_cleanup_threshold: 80 }, '/servers/s1/docker-cleanup/executions': [],
      '/servers/s1/resources': [{ id: 1, uuid: 'a1', name: 'shop', type: 'application', status: 'exited' }],
      '/applications': [{ uuid: 'a1', name: 'shop', status: 'exited', environment_id: 5 }], '/services': [], '/databases': [],
      '/projects': [{ uuid: 'p1', name: 'Shop' }], '/projects/p1': { uuid: 'p1', name: 'Shop', environments: [{ id: 5, name: 'production' }] },
    },
    tools: { get_server_metrics: () => ({ data: { online: true, minutes: 1440, current: null, series: {} } }), list_deployments: ({ status }) => ({ data: status === 'failed' ? [] : [{ deployment_uuid: 'd', application_uuid: 'a1', application_name: 'shop', status: 'finished', created_at: now, updated_at: now, finished_at: now }] }) },
  });
});
afterAll(async () => {
  await coolify.close();
  rmSync(folder, { recursive: true, force: true });
});

describe.concurrent('command line', () => {
  it('--help', async () => {
    const r = await run(['--help']);
    expect(r).toMatchObject({ code: 0, out: expect.stringContaining('Usage: coolify-tui') });
  });
  it('--check exits with 2 when something is down', async () => {
    const r = await run(['--check']);
    expect(r.out).toContain('ERROR shop — exited (web-01 · Shop/production)');
    expect(r.out).toContain('CRITICAL: 1 error(s), 0 warning(s) · 1 servers, 1 resources · Coolify 4.1.0 (Test team)');
    expect(r.code).toBe(2);
  });
  it('--json prints only JSON', async () => {
    const r = await run(['--json']);
    expect(JSON.parse(r.out)).toMatchObject({ schema: 1, team: 'Test team', servers: [{ name: 'web-01', proxy: { type: 'traefik' } }] });
    expect(r.code).toBe(0);
  });
  it('without a terminal it prints the snapshot instead of the interface', async () => {
    const r = await run([]);
    expect(r).toMatchObject({ code: 0, out: expect.stringContaining('NEEDS ATTENTION (1)') });
  });
});
it('--check exits with 3 when Coolify is unreachable', async () => {
  const r = await run(['--check'], 'http://127.0.0.1:1');
  expect(r).toMatchObject({ code: 3, err: expect.stringContaining('Cannot connect to Coolify MCP') });
});
