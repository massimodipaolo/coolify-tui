#!/usr/bin/env node
import { render } from 'ink';
import { useEffect, useMemo, useState } from 'react';
import { loadConfig, withProfile, type Config } from './config.js';
import { Store } from './data/store.js';
import { CoolifyMcp } from './mcp/client.js';
import { CoolifyRest } from './mcp/rest.js';
import { serve } from './serve.js';
import { printCheck, printJson, printSnapshot } from './snapshot.js';
import { App } from './ui/App.js';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`(•> coolify-tui — monitor and operate Coolify (REST API + MCP server)

Usage: coolify-tui [--once | --json | --check | --serve] [--readonly] [--profile <name>]

  --once            print a text snapshot and exit
  --json            print a JSON snapshot and exit
  --check           print what needs attention and exit 0 (ok), 1 (warnings), 2 (errors), 3 (unreachable)
  --serve           read-only HTTP server: /check, /api/state, /api/alerts, /health
    --port <n>        port (default 8787, or COOLIFY_SERVE_PORT)
    --host <addr>     address (default 127.0.0.1, or COOLIFY_SERVE_HOST); other than localhost
                      needs COOLIFY_SERVE_TOKEN, sent by clients as "Authorization: Bearer <token>"
  --readonly        hide all actions
  --profile <name>  start with another profile (see below)

Configuration (.env or environment):
  COOLIFY_API_URL, COOLIFY_API_KEY        the "default" profile
  COOLIFY_<NAME>_API_URL, _API_KEY        more profiles (other teams or instances); P switches
  COOLIFY_SERVERS / COOLIFY_<NAME>_SERVERS  optional, comma-separated servers to show
  COOLIFY_READONLY=1 / COOLIFY_<NAME>_READONLY=1  optional
  COOLIFY_SERVE_INTERVAL=180              --serve: seconds between metric reads (default 180)`);
  process.exit(0);
}

const baseCfg = loadConfig(args);

function connect(cfg: Config, metricsMinutes?: number) {
  const mcp = new CoolifyMcp(cfg.baseUrl, cfg.apiKey);
  return { mcp, store: new Store(mcp, new CoolifyRest(cfg.baseUrl, cfg.apiKey), cfg, metricsMinutes) };
}

/** --serve: the read-only HTTP server (runs until stopped). */
async function runServer(opts: NonNullable<Config['serve']>) {
  // Only current values are served: a few minutes of metric history are enough.
  const { store } = connect(baseCfg, 10);
  await serve(store, baseCfg, opts);
}

/** --once, --json, --check, or no terminal: load once, print, exit. */
async function runSnapshot() {
  const { mcp, store } = connect(baseCfg);
  let code = 0;
  try {
    await store.refreshAll();
    if (baseCfg.check) code = printCheck(store.getState());
    else if (baseCfg.json) printJson(store.getState(), baseCfg);
    else printSnapshot(store.getState());
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    code = baseCfg.check ? 3 : 1;
  }
  await mcp.close();
  process.exit(code);
}

/** One Store per profile; switching profile stops the old one and remounts the console. */
function Root() {
  const [name, setName] = useState(baseCfg.name);
  const cfg = useMemo(() => withProfile(baseCfg, name), [name]);
  const conn = useMemo(() => connect(cfg), [cfg]);
  useEffect(() => {
    conn.store.start();
    return () => {
      conn.store.stop();
      void conn.mcp.close();
    };
  }, [conn]);
  return <App key={name} store={conn.store} cfg={cfg} onSwitchProfile={setName} />;
}

async function runConsole() {
  const app = render(<Root />, { alternateScreen: true, exitOnCtrlC: true });
  await app.waitUntilExit();
  process.exit(0);
}

if (baseCfg.serve) await runServer(baseCfg.serve);
else if (baseCfg.once || baseCfg.json || baseCfg.check || !process.stdin.isTTY || !process.stdout.isTTY) await runSnapshot();
else await runConsole();
