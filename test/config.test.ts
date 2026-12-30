import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// .env files that exist only here: the real one of this project is never read.
const files = vi.hoisted(() => new Map<string, string>());
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  existsSync: (f: string) => files.has(f),
  readFileSync: (f: string) => files.get(f),
}));
const { loadConfig, readProfiles, withProfile } = await import('../src/config.js');

const ROOT = resolve(import.meta.dirname, '..');
const HERE = resolve('/somewhere/else');
const SETTINGS = 'COOLIFY_API_URL=https://project.example.com\nCOOLIFY_API_KEY=project';
const env = { ...process.env };
let errors: string[];

beforeEach(() => {
  files.clear();
  errors = [];
  vi.spyOn(process, 'cwd').mockReturnValue(HERE);
  vi.spyOn(process, 'loadEnvFile').mockImplementation((f) => {
    for (const [k, v] of Object.entries(parseEnv(files.get(String(f))!))) process.env[k] ??= v;
  });
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new Error(`exit ${code}`);
  });
  vi.spyOn(console, 'error').mockImplementation((m) => void errors.push(String(m)));
});
afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...env };
});

describe('readProfiles', () => {
  it('reads the default profile and the named ones, in order', () => {
    const p = readProfiles({
      COOLIFY_API_URL: 'https://a.example.com/', COOLIFY_API_KEY: ' k ', COOLIFY_SERVERS: 'web-01, web-02,',
      COOLIFY_TEAM_B_API_URL: 'https://b.example.com/api/v1', COOLIFY_TEAM_B_API_KEY: 'b', COOLIFY_TEAM_B_READONLY: 'yes',
      COOLIFY_ALPHA_API_URL: 'https://c.example.com/mcp', COOLIFY_ALPHA_API_KEY: 'c',
    });
    expect(p).toEqual([
      { name: 'default', baseUrl: 'https://a.example.com', apiKey: 'k', servers: ['web-01', 'web-02'], readonly: false },
      { name: 'alpha', baseUrl: 'https://c.example.com', apiKey: 'c', servers: [], readonly: false },
      { name: 'team-b', baseUrl: 'https://b.example.com', apiKey: 'b', servers: [], readonly: true },
    ]);
  });
  it('skips profiles without a key', () => expect(readProfiles({ COOLIFY_API_URL: 'https://a.example.com' })).toEqual([]));
  it('COOLIFY_READONLY and --readonly apply to every profile', () => {
    const e = { COOLIFY_API_URL: 'https://a', COOLIFY_API_KEY: 'a', COOLIFY_B_API_URL: 'https://b', COOLIFY_B_API_KEY: 'b' };
    expect(readProfiles({ ...e, COOLIFY_READONLY: '1' }).map((p) => p.readonly)).toEqual([true, true]);
    expect(readProfiles(e, true).map((p) => p.readonly)).toEqual([true, true]);
  });
});

describe('which .env is used', () => {
  it("the project's, when the current folder has none", () => {
    files.set(resolve(ROOT, '.env'), SETTINGS);
    expect(loadConfig([]).apiKey).toBe('project');
  });
  it("not another app's, even if it has Coolify's own variables", () => {
    files.set(resolve(HERE, '.env'), 'COOLIFY_URL=https://app.example.com\nCOOLIFY_FQDN=app.example.com\nDATABASE_URL=x');
    files.set(resolve(ROOT, '.env'), SETTINGS);
    expect(loadConfig([]).apiKey).toBe('project');
    expect(process.env.DATABASE_URL).toBeUndefined();
  });
  it("the current folder's, when it has our settings", () => {
    files.set(resolve(HERE, '.env'), 'COOLIFY_STAGING_API_URL=https://s.example.com\nCOOLIFY_STAGING_API_KEY=here');
    files.set(resolve(ROOT, '.env'), SETTINGS);
    expect(loadConfig([])).toMatchObject({ name: 'staging', apiKey: 'here' });
  });
  it('variables already set win', () => {
    files.set(resolve(ROOT, '.env'), SETTINGS);
    process.env.COOLIFY_API_KEY = 'shell';
    expect(loadConfig([]).apiKey).toBe('shell');
  });
  it('without settings it explains and exits with 1', () => {
    expect(() => loadConfig([])).toThrow('exit 1');
    expect(errors[0]).toContain('Missing COOLIFY_API_URL');
  });
});

describe('flags', () => {
  beforeEach(() => {
    files.set(resolve(ROOT, '.env'), `${SETTINGS}\nCOOLIFY_STAGING_API_URL=https://s.example.com\nCOOLIFY_STAGING_API_KEY=s`);
  });
  it('--profile picks a profile, whatever the case', () => {
    expect(loadConfig(['--profile', 'Staging']).name).toBe('staging');
    expect(loadConfig(['--profile=staging']).name).toBe('staging');
    process.env.COOLIFY_PROFILE = 'staging';
    expect(loadConfig([]).name).toBe('staging');
  });
  it('an unknown profile lists the ones there are', () => {
    expect(() => loadConfig(['--profile', 'nope'])).toThrow('exit 1');
    expect(errors[0]).toBe('Unknown profile "nope". Profiles: default, staging.');
  });
  it('modes', () => {
    expect(loadConfig(['--once', '--json', '--check'])).toMatchObject({ once: true, json: true, check: true, serve: undefined });
  });
  it('--serve has safe defaults', () => {
    expect(loadConfig(['--serve']).serve).toEqual({ host: '127.0.0.1', port: 8787, token: undefined, intervalMs: 180_000 });
  });
  it('--serve takes flags, then variables, and never polls faster than 30 s', () => {
    Object.assign(process.env, { COOLIFY_SERVE_PORT: '9000', COOLIFY_SERVE_HOST: '0.0.0.0', COOLIFY_SERVE_TOKEN: ' t ', COOLIFY_SERVE_INTERVAL: '5' });
    expect(loadConfig(['--serve']).serve).toEqual({ host: '0.0.0.0', port: 9000, token: 't', intervalMs: 30_000 });
    expect(loadConfig(['--serve', '--port', '9100', '--host=::1']).serve).toMatchObject({ host: '::1', port: 9100 });
    process.env.COOLIFY_SERVE_INTERVAL = 'soon';
    expect(loadConfig(['--serve', '--port', 'abc']).serve).toMatchObject({ port: 8787, intervalMs: 180_000 });
  });
  it('withProfile switches, and ignores unknown names', () => {
    const cfg = loadConfig(['--once']);
    expect(withProfile(cfg, 'staging')).toMatchObject({ name: 'staging', apiKey: 's', once: true });
    expect(withProfile(cfg, 'nope')).toBe(cfg);
  });
});
