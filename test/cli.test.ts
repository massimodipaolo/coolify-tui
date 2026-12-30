import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryTerminal } from '../scripts/terminal.js';
import { fakeCoolify } from './helpers/coolify.js';
import './helpers/to-show.js';

// Ink draws on the terminal in memory instead of the real one.
const ink = vi.hoisted(() => ({ options: {} }));
vi.mock('ink', async (original) => {
  const real = await original<typeof import('ink')>();
  return { ...real, render: (node: Parameters<typeof real.render>[0], options: object) => real.render(node, { ...options, ...ink.options }) };
});

const ROOT = resolve(import.meta.dirname, '..');
const HERE = process.cwd();
type Coolify = Awaited<ReturnType<typeof fakeCoolify>>;
let coolify: Coolify;
let staging: Coolify;
let folder: string;

function fake(team: string) {
  const now = new Date().toISOString();
  return fakeCoolify({
    rest: {
      '/version': '4.1.0', '/teams/current': { name: team }, '/deployments': [], '/vulnerabilities': { resources: [] },
      '/servers': [{ uuid: 's1', name: 'web-01', ip: '192.0.2.1', is_reachable: true, is_usable: true }],
      '/servers/s1': { uuid: 's1', name: 'web-01', ip: '192.0.2.1', proxy: { type: 'TRAEFIK', status: 'running' } },
      '/servers/s1/docker-cleanup': { docker_cleanup_threshold: 80 }, '/servers/s1/docker-cleanup/executions': [],
      '/servers/s1/resources': [{ id: 1, uuid: 'a1', name: 'shop', type: 'application', status: 'exited' }],
      '/applications': [{ uuid: 'a1', name: 'shop', status: 'exited', environment_id: 5 }], '/services': [], '/databases': [],
      '/projects': [{ uuid: 'p1', name: 'Shop' }], '/projects/p1': { uuid: 'p1', name: 'Shop', environments: [{ id: 5, name: 'production' }] },
    },
    tools: { get_server_metrics: () => ({ data: { online: true, minutes: 1440, current: null, series: {} } }), list_deployments: ({ status }) => ({ data: status === 'failed' ? [] : [{ deployment_uuid: 'd', application_uuid: 'a1', application_name: 'shop', status: 'finished', created_at: now, updated_at: now, finished_at: now }] }) },
  });
}
/** A .env of its own: the program reads it instead of the one of this project. */
const settings = (url: string) =>
  writeFileSync(join(folder, '.env'), `COOLIFY_API_URL=${url}\nCOOLIFY_API_KEY=test\nCOOLIFY_STAGING_API_URL=${staging.url}\nCOOLIFY_STAGING_API_KEY=test\n`);

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'coolify-tui-'));
  [coolify, staging] = await Promise.all([fake('Test team'), fake('Staging team')]);
});
beforeEach(() => settings(coolify.url));
afterAll(async () => {
  await Promise.all([coolify.close(), staging.close()]);
  rmSync(folder, { recursive: true, force: true });
});

describe('as a program of its own', () => {
  const spawnCli = (...args: string[]) =>
    new Promise<{ code: number | null; out: string }>((done) => {
      const p = spawn(process.execPath, [join(ROOT, 'node_modules/tsx/dist/cli.mjs'), join(ROOT, 'src/cli.tsx'), ...args], { cwd: folder });
      let out = '';
      p.stdout.on('data', (d) => (out += d));
      p.on('close', (code) => done({ code, out }));
    });
  it('--check gives its exit code to the shell, --json prints only JSON', async () => {
    const [check, json] = await Promise.all([spawnCli('--check'), spawnCli('--json')]);
    expect(check.out).toContain('CRITICAL: 1 error(s), 0 warning(s) · 1 servers, 1 resources · Coolify 4.1.0 (Test team)');
    expect(check.code).toBe(2);
    expect(JSON.parse(json.out)).toMatchObject({ schema: 1, team: 'Test team', servers: [{ name: 'web-01', proxy: { type: 'traefik' } }] });
    expect(json.code).toBe(0);
  });
});

// The same file run inside this process, where coverage sees it.
describe('inside the tests', () => {
  class Exit extends Error {
    constructor(public code: unknown) {
      super(`exit ${code}`);
    }
  }
  let out: string;
  let err: string;

  /** Runs cli.tsx from the start; gives the exit code when it ends. */
  async function run(...args: string[]): Promise<unknown> {
    process.argv = ['node', 'coolify-tui', ...args];
    vi.resetModules();
    try {
      await import('../src/cli.js');
    } catch (e) {
      if (e instanceof Exit) return e.code;
      throw e;
    }
    throw new Error('cli.tsx ended without process.exit');
  }
  const setTty = (isTTY: boolean) => {
    for (const s of [process.stdin, process.stdout]) Object.defineProperty(s, 'isTTY', { value: isTTY, configurable: true });
  };

  beforeEach(() => {
    out = err = '';
    process.chdir(folder);
    setTty(false);
    vi.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Exit(code);
    });
    vi.spyOn(console, 'log').mockImplementation((s) => void (out += s + '\n'));
    vi.spyOn(console, 'error').mockImplementation((s) => void (err += s + '\n'));
  });
  afterEach(() => {
    process.chdir(HERE);
    for (const k of Object.keys(process.env)) if (k.startsWith('COOLIFY_')) delete process.env[k];
    vi.restoreAllMocks();
  });

  it.each(['--help', '-h'])('%s explains the options, without needing any settings', async (flag) => {
    rmSync(join(folder, '.env'));
    expect(await run(flag)).toBe(0);
    expect(out).toContain('Usage: coolify-tui');
  });
  it.each([
    ['--once', 0, 'NEEDS ATTENTION (1)'],
    ['--json', 0, '"team": "Test team"'],
    ['--check', 2, 'ERROR shop — exited (web-01 · Shop/production)'],
    ['--profile=staging', 0, 'Staging team'], // no terminal: the snapshot instead of the console
  ])('%s exits with %d', async (flag, code, text) => {
    expect(await run(flag)).toBe(code);
    expect(out).toContain(text);
    expect(err).toBe('');
  });
  it.each([['--check', 3], ['--once', 1]])('%s exits with %d when Coolify is unreachable', async (flag, code) => {
    settings('http://127.0.0.1:1');
    expect(await run(flag)).toBe(code);
    expect(err).toContain('Cannot connect to Coolify MCP');
  });

  it('in a terminal it opens the console; switching profile stops the old one, q quits', async () => {
    const terminal = memoryTerminal({ settleMs: 40 });
    ink.options = terminal.options;
    const screen = { text: () => stripVTControlCharacters(terminal.frame()) };
    setTty(true);
    // The timers of the stores that are running: each has one every 10 minutes.
    const set = vi.spyOn(globalThis, 'setInterval');
    const clear = vi.spyOn(globalThis, 'clearInterval');
    const running = () => {
      const cleared = new Set(clear.mock.calls.map(([t]) => t));
      return set.mock.results.filter((r, i) => set.mock.calls[i][1] === 600_000 && !cleared.has(r.value)).length;
    };

    const exit = run();
    await expect(screen).toShow('[default]', 'Test team', 'web-01', 'Needs attention (1)');
    expect(running()).toBe(1);

    await terminal.press('P', '\x1b[B', '\r');
    await expect(screen).toShow('[staging]', 'Staging team', 'web-01');
    expect(running()).toBe(1);

    await terminal.press('q');
    expect(await exit).toBe(0);
    expect(running()).toBe(0);
  });
});
