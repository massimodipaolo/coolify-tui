import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

/**
 * One Coolify instance + token. A Coolify token belongs to one team, so a profile is also how
 * several teams (or instances) are watched: COOLIFY_<NAME>_API_URL / COOLIFY_<NAME>_API_KEY.
 */
export interface Profile {
  name: string;
  /** Coolify base URL, e.g. https://coolify.example.com (the MCP endpoint is <baseUrl>/mcp). */
  baseUrl: string;
  apiKey: string;
  /** Optional server names/UUIDs/IPs to show; empty = all servers. */
  servers: string[];
  /** Hide every action: pure monitor. */
  readonly: boolean;
}

export interface Config extends Profile {
  /** Every profile found in the environment (the active one included). */
  profiles: Profile[];
  /** Print a text snapshot and exit. */
  once: boolean;
  /** Print a JSON snapshot and exit. */
  json: boolean;
  /** Print the alerts and exit 0 (ok), 1 (warnings) or 2 (errors); 3 if Coolify can't be read. */
  check: boolean;
  /** Run the read-only HTTP server instead of the console. */
  serve?: ServeConfig;
}

export interface ServeConfig {
  host: string;
  port: number;
  /** Required unless bound to localhost: clients send "Authorization: Bearer <token>". */
  token?: string;
  /** How often server metrics and deployment history are read (ms): each read is audited by Coolify. */
  intervalMs: number;
}

const truthy = (v?: string) => /^(1|true|yes|on)$/i.test(v ?? '');
const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const cleanUrl = (v?: string) =>
  (v ?? '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(api\/v1|mcp)$/, '');

function argValue(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i >= 0) return args[i + 1];
  return args.find((a) => a.startsWith(name + '='))?.slice(name.length + 1);
}

/** Profiles from the environment: COOLIFY_API_* is "default", COOLIFY_<NAME>_API_* is "<name>". */
export function readProfiles(env = process.env, forceReadonly = false): Profile[] {
  const profiles: Profile[] = [];
  const make = (name: string, prefix: string): Profile | undefined => {
    const baseUrl = cleanUrl(env[`${prefix}API_URL`]);
    const apiKey = (env[`${prefix}API_KEY`] ?? '').trim();
    if (!baseUrl || !apiKey) return undefined;
    return {
      name,
      baseUrl,
      apiKey,
      servers: list(env[`${prefix}SERVERS`]),
      readonly: forceReadonly || truthy(env[`${prefix}READONLY`]) || truthy(env.COOLIFY_READONLY),
    };
  };
  const def = make('default', 'COOLIFY_');
  if (def) profiles.push(def);
  const names = Object.keys(env)
    .map((k) => /^COOLIFY_(.+)_API_URL$/.exec(k)?.[1])
    .filter((n): n is string => !!n)
    .sort();
  for (const n of names) {
    const p = make(n.toLowerCase().replace(/_/g, '-'), `COOLIFY_${n}_`);
    if (p) profiles.push(p);
  }
  return profiles;
}

/** A setting of this console. Not every COOLIFY_*: apps deployed on Coolify get COOLIFY_URL, COOLIFY_FQDN… */
const OWN_SETTING = /^COOLIFY_(?:(?:.+_)?(?:API_URL|API_KEY|SERVERS|READONLY)|PROFILE|SERVE_(?:HOST|PORT|TOKEN|INTERVAL))$/;

/** True if the .env file has settings for this console (another project's .env doesn't). */
function hasSettings(file: string): boolean {
  return existsSync(file) && Object.keys(parseEnv(readFileSync(file, 'utf8'))).some((k) => OWN_SETTING.test(k));
}

export function loadConfig(args: string[]): Config {
  // .env from the current folder if it has our settings, else from the project folder.
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  for (const file of [resolve(process.cwd(), '.env'), resolve(root, '.env')]) {
    if (hasSettings(file)) {
      process.loadEnvFile(file);
      break;
    }
  }

  const profiles = readProfiles(process.env, args.includes('--readonly'));
  if (!profiles.length) {
    console.error('Missing COOLIFY_API_URL and COOLIFY_API_KEY (in .env or the environment).');
    process.exit(1);
  }
  const wanted = argValue(args, '--profile') ?? process.env.COOLIFY_PROFILE;
  const active = wanted ? profiles.find((p) => p.name === wanted.toLowerCase()) : profiles[0];
  if (!active) {
    console.error(`Unknown profile "${wanted}". Profiles: ${profiles.map((p) => p.name).join(', ')}.`);
    process.exit(1);
  }

  const port = Number(argValue(args, '--port') ?? process.env.COOLIFY_SERVE_PORT ?? 8787);
  const intervalS = Number(process.env.COOLIFY_SERVE_INTERVAL ?? 180);
  return {
    ...active,
    profiles,
    once: args.includes('--once'),
    json: args.includes('--json'),
    check: args.includes('--check'),
    serve: args.includes('--serve')
      ? {
          host: argValue(args, '--host') ?? process.env.COOLIFY_SERVE_HOST ?? '127.0.0.1',
          port: Number.isInteger(port) && port > 0 ? port : 8787,
          token: process.env.COOLIFY_SERVE_TOKEN?.trim() || undefined,
          intervalMs: Math.max(30, Number.isFinite(intervalS) ? intervalS : 180) * 1000,
        }
      : undefined,
  };
}

/** The same config pointed at another profile. */
export function withProfile(cfg: Config, name: string): Config {
  const p = cfg.profiles.find((x) => x.name === name);
  return p ? { ...cfg, ...p } : cfg;
}
