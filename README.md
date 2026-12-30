<img src="assets/logo.svg" width="96" height="96" alt="">

# coolify-tui

A terminal UI to monitor and operate the Coolify servers. It's built with [Ink](https://github.com/vadimdemedes/ink) on Coolify's REST API and [MCP server](https://coolify.io/docs/mcp/what-is-mcp).

![The Dashboard: four servers with CPU, memory and disk sparklines, then the list of what needs attention](assets/screen-dashboard.svg)

<sub>Screenshots use sample data.</sub>

> Unofficial project, not affiliated with or endorsed by Coolify.

```
pnpm install
pnpm start                       # interactive console
pnpm once                        # text snapshot, then exit
pnpm start -- --json             # JSON snapshot, then exit
pnpm start -- --check            # what needs attention; exit code 0 ok, 1 warnings, 2 errors, 3 unreachable
pnpm start -- --readonly         # monitor only, no actions
pnpm serve                       # read-only HTTP server for monitors (see "HTTP mode")
pnpm start -- --profile staging  # start on another profile (see below)
```

Needs Node 22 or later and pnpm. `pnpm build` compiles to `dist/`, then `pnpm console` (or `node dist/cli.js`) runs it without `tsx`.

### Install the `coolify-tui` command

To run it from any folder, build it and link it globally, once, from the project folder:

```
pnpm build
pnpm add -g .
```

If pnpm says it has no global bin directory, run `pnpm setup` and open a new terminal. Then:

```
coolify-tui                      # interactive console
coolify-tui --once               # every flag above works, without the `--`
coolify-tui --profile staging
```

The command is linked to the project folder and runs the compiled code: after a change, run `pnpm build` again. If you move or rename the folder, run `pnpm add -g .` again from there. To uninstall: `pnpm remove -g coolify-tui`.

## Configuration (`.env`)

```
COOLIFY_API_URL=https://coolify.example.com
COOLIFY_API_KEY=...
COOLIFY_SERVERS=server-01.example.com,server-02         # optional; leave out for all servers
COOLIFY_READONLY=1                                      # optional; same as --readonly
```

The `.env` in the current folder is used if it has settings for this console, otherwise the one in the project folder. Variables already set in the environment win over both.

### Creating the API key

Create the key at `<COOLIFY_API_URL>/security/api-tokens`, with the team you want to monitor selected, and put it in `COOLIFY_API_KEY`. Copy it right away: Coolify shows it only once.

`Read` is the only permission required. Add the others for the features you want:

| Permission | Needed for |
|---|---|
| **Read** (`read`) | all monitoring, `--once`, `--json`, `--check` and `--serve` |
| **Read sensitive data** (`read:sensitive`) | container logs |
| **Deploy** (`deploy`) | restart, start, stop, deploy, cancel a deployment, restart a proxy |
| **Write** (`write`), with Deploy | run a Docker cleanup |

`Delete` and `Root` are never needed, and Coolify advises against `root` tokens for MCP clients. `Write` also lets the key change the Coolify configuration, so leave it out if you don't run cleanups from here. For `--serve`, use a separate key with only `Read`. Actions the key can't use are hidden.

### Profiles

A Coolify token belongs to one team. To watch other teams or instances, add more profiles with a name of your choice; **P** switches between them in the console, `--profile <name>` picks one at start:

```
COOLIFY_STAGING_API_URL=https://coolify-staging.example.com
COOLIFY_STAGING_API_KEY=...
COOLIFY_STAGING_SERVERS=...      # optional
COOLIFY_STAGING_READONLY=1       # optional
```

The variables without a name are the `default` profile. `COOLIFY_PROFILE=staging` sets the start profile too.

### Coolify settings

The console uses both `<COOLIFY_API_URL>/api/v1` (REST) and `<COOLIFY_API_URL>/mcp`, so both must be on:

- **API:** Coolify > Settings > Advanced > "API access" enabled. If REST is off, the console falls back to MCP for every read (slower, and see the note on the audit log below).
- **MCP, instance:** Coolify > Settings > Advanced > "MCP server" = Enabled (otherwise `404`).
- **MCP, team:** Team > General > "MCP server" = Enabled for this team (otherwise `403`).

## Screens

The header is always visible. It shows the Coolify version, the team (and the profile, when there are several), servers up, resources running and down, open deployments, failed deployments in the last 24 hours, servers with disk at 80% or more, and resources whose images need an update now.

1. **Dashboard:** every server with CPU, memory and disk (current value plus a 24-hour sparkline), free disk, load, proxy, resources and the last Docker cleanup. Below it, **Needs attention**, worst first:
   - resources that are down or unhealthy
   - servers that are unreachable or have disk at 80% or more
   - failed deployments in the last 24 hours
   - apps that restarted by themselves
   - resources with known exploited vulnerabilities (☣), and how many need an image update now
   - deployments in progress

   Every item can be selected: Enter opens its resource, deployment, server or vulnerabilities.
2. **Servers:** the server list on the left, details of the selected server on the right: OS, CPUs and RAM, 24-hour charts, proxy and Traefik version, cleanup schedule and settings, the last 5 cleanups, resources that are down, and the domains it hosts. **c** runs a Docker cleanup, **p** restarts the proxy.

   ![The Servers screen: the server list, and the metrics, cleanups and domains of the selected server](assets/screen-servers.svg)

3. **Resources:** every app, service and database, grouped by server or project, with status and uptime. Filter, flag and restart. Enter opens the detail screen, **l** the logs.

   ![The Resources screen: apps, services and databases grouped by server](assets/screen-resources.svg)

4. **Deployments:** what's building or queued, then the latest deployments of the team (status, start, duration, app, server, trigger, commit). Refreshes every 5 seconds while open. Enter opens a deployment, **x** cancels one.

   ![The Deployments screen: running and queued deployments first, then the latest ones](assets/screen-deployments.svg)

5. **Security:** the result of Coolify's image vulnerability scans for every resource, worst first: status (update now, update available, no fix yet, check needed, ok, not checked), Coolify's counts of known exploited (KEV), critical, high and medium vulnerabilities, images to update, when it was checked, and what Coolify advises. Shows problems by default; **f** cycles through everything and each status. Enter opens the resource's scanned images and vulnerabilities (package, installed version, fixed version, EPSS, advisory link), filterable by "with a fix", "critical + high", "no fix yet" or KEV, and searchable.

   ![The Security screen: resources with image vulnerabilities, worst first](assets/screen-security.svg)

6. **Activity:** the team's audit log: who changed, deployed, restarted or cancelled what, from the web UI, the REST API, MCP or webhooks. By default it hides the MCP read calls (each read of an MCP tool is logged, so monitoring tools flood the log). **f** switches to everything or one source, **/** searches, Enter opens the event's resource or deployment. Values of fields that could hold secrets are hidden. Refreshes every 15 seconds.

   ![The Activity screen: who changed, deployed or restarted what](assets/screen-activity.svg)

Detail screens open on top of a screen; Esc goes back.

- **Resource detail:** security status, domains, source (repository and branch, or image), build pack and ports, health check, limits, automatic restarts, last online. Apps list their recent deployments (Enter opens one). Services list their containers (Enter or **l** opens a container's logs). Databases show type, image, public port and start time. Actions: **r** restart, **s** start, **x** stop, **d** deploy, **D** rebuild without cache and deploy, **v** vulnerabilities.
- **Logs:** the last 500 lines of the container, refreshed every 3 seconds (**f** pauses). Scroll with ↑↓ PgUp PgDn g G (scrolling up pauses), pan long lines with ←→, filter with **/**, timestamps on/off with **t**. Errors are red, warnings yellow. Logs need a token with the `read:sensitive` permission, and Coolify redacts what looks like secrets.
- **Deployment detail:** status, trigger, server, timing, commit, the link to the deployment in Coolify, and the last 100 lines of the build output (that's where errors like "no space left on device" show up). Refreshes every 5 seconds while it runs.

**Sorting** works like `top` in every list: **<** and **>** (or **s**) move the sort column, **I** reverses it, and the sorted column's header is highlighted with ▼ or ▲. Numeric columns start with the highest value (CPU, criticals, uptime…), names start from A. The server tables also have shortcuts: **C** CPU, **M** memory, **D** disk, **F** free disk, **L** load, **N** name (press again to reverse). The Dashboard and Servers share one sort, and the Servers list shows the sorted metric next to each server. Resources keep their grouping (sorting within each group) unless **g** switches to no grouping. In Activity and in the vulnerability list the sort applies to the events or findings loaded, since those are read page by page. Coolify exposes no per-container CPU or memory, so resources can't be sorted by them; uptime (longest first) is the closest hint for containers that have grown on disk.

## Keys

| Where | Key | Action |
|---|---|---|
| everywhere | 1-6 / Tab | switch screen (Shift+Tab back) |
| | Esc | back from a detail screen |
| | ↑ ↓ / j k, PgUp PgDn, Home End | move |
| lists | < > (or s) / I | sort by the previous / next column / reverse the order |
| | u | refresh now |
| | P | switch profile (when there are several) |
| | ? | help |
| | q / Ctrl+C | quit |
| Dashboard, Servers | C M D F L N | sort servers by CPU, memory, disk, free disk, load, name (pressed again: reverse) |
| Dashboard | Enter | open the server, or the resource / deployment of an attention item |
| Servers | Enter | list the server's resources |
| | c | run Coolify's Docker cleanup on the server |
| | p | restart the server's proxy |
| Resources | Enter / l | resource detail / logs |
| | space / a | flag / flag everything visible |
| | r | restart the flagged resources (or the selected one) |
| | / | filter by name, project, server, status or domain |
| | g | group by server, by project, or none (one list across servers) |
| | Esc | clear the server filter, then the text filter |
| Resource detail | r / s / x | restart / start / stop |
| | d / D | deploy / rebuild without cache and deploy (apps) |
| | v / l | vulnerabilities / logs |
| Deployments | Enter / x | deployment detail / cancel a queued or running one |
| | f / / | show all, failed or active / filter |
| Logs | f / t / / | follow / timestamps / filter |
| | ↑↓ PgUp PgDn g G, ←→ | scroll, pan |
| Security | Enter / f / / | vulnerabilities / show by status / filter |
| Vulnerabilities | f / / / [ ] | show with a fix, critical + high, no fix, KEV / search / page |
| | o | open the resource |
| Activity | f / / / Enter | source / search / open the resource or deployment |
| | [ ] | previous / next page |

Every action asks for confirmation. Restarting more than one resource or a proxy requires typing `yes`, stopping a resource typing `stop`.

- **Restart** is Coolify's restart (MCP `control`). It recreates the containers, which frees what they wrote to disk. Data on volumes is kept. **Start** and **stop** use the same tool; a stopped resource stays down until started.
- **Deploy** queues a deployment (MCP `deploy`); **D** forces a rebuild without the build cache, which is also how base-image vulnerability fixes get picked up.
- **Proxy restart** (MCP `manage_proxy`) restarts Traefik/Caddy on the server: every app it routes is unreachable for a few seconds. The console never reads or shows the proxy configuration, which holds secrets such as DNS API tokens.
- **Cleanup** is Coolify's own Docker cleanup (MCP `docker_cleanup`), the same job Coolify runs on its schedule. It removes unused images, plus unused volumes and networks if those are enabled in the server's settings. While "keeps rollback images" is shown, Coolify keeps each app's recent images for rollbacks, so it frees less than `docker image prune -a` (see below). The console follows the job and shows the result, e.g. "Disk usage before: 97%, after: 60%".
- **UPTIME** is estimated, because Coolify doesn't expose when a container started. It's the time since the app's last finished deployment or restart. **↻** means the app restarted by itself (e.g. after a crash): that reuses the same container, so it frees no disk space. Services and databases show `—`.
- **Sparklines and disk** come from Sentinel metrics. Servers without metrics show "metrics off".

## Data sources and refresh

Coolify writes an audit event for **every MCP tool call, reads included**, while REST reads aren't logged. So the console polls through REST wherever REST has the data, and uses MCP for what only MCP offers (server metrics, deployment history, logs, server domains per resource) and for actions. A full load costs about 30 MCP calls; after that about 15 per minute (the metrics) plus 2 for the deployment history. If a REST call fails (API off, rate limit), the same read goes through MCP.

| Data | Source | Refresh |
|---|---|---|
| Version, team | REST `/version`, `/teams/current` | at start |
| Running deployments | REST `/deployments` | 10 s (5 s on the Deployments screen) |
| Deployment history (latest 100, failed) | MCP `list_deployments` | 60 s, and when a deployment starts or ends |
| Servers, proxy status, host info | REST `/servers`, `/servers/{uuid}` (only the fields shown are kept) | 60 s |
| Server metrics (24 h) | MCP `get_server_metrics` (no REST equivalent) | 60 s |
| Docker cleanup settings and runs | REST `/servers/{uuid}/docker-cleanup`, `…/executions` | 5 min |
| Resources and status | REST `/servers/{uuid}/resources` | 2 min |
| Projects, environments, domains, restart counters | REST `/applications`, `/services`, `/databases`, `/projects` | 10 min |
| Uptime | last finished deployment per app (from the history; the full history is walked once at start) + restart info | with the history |
| Security | REST `/vulnerabilities`; per resource `/{type}s/{uuid}/vulnerabilities` | 15 min / while open |
| Activity | REST `/audit-events` (one call per source for "changes") | while open: 15 s |
| Resource detail | MCP `get_application` / `get_service` + `list_service_applications` + `list_service_databases` / `get_database`, `list_deployments` | while open: 30 s / 15 s |
| Logs | MCP `get_logs` (500 lines) | while open: 3 s |
| Deployment detail | MCP `get_deployment` with the build-output tail | while open and running: 5 s |
| Server domains | MCP `get_server_domains` | while open: 5 min |

## Code layout

```
src/cli.tsx            entry point, flags, snapshot modes, one Store per profile
src/config.ts          .env, profiles and flags
src/snapshot.ts        --once text, --json shape, --check result
src/serve.ts           --serve: read-only HTTP server
src/mcp/client.ts      MCP client (Streamable HTTP): JSON results, errors, pagination, max 8 parallel calls
src/mcp/rest.ts        REST client, max 6 parallel calls
src/mcp/types.ts       shapes of the results used
src/data/store.ts      state, refresh timers (REST first, MCP fallback), actions
src/data/alerts.ts     "Needs attention" rules
src/ui/                Ink components: App (screens + back stack + profile picker), Header, Footer, Help
src/ui/screens/        Dashboard, Servers, Resources, Deployments, Security, Activity
src/ui/views/          detail screens: ResourceDetail, Logs, DeploymentDetail (+ LogPane), VulnDetail
scripts/screenshots.ts the images of this README, from sample data: `pnpm screenshots` redraws them
scripts/sample-data.ts the sample data, shared by the screenshots and the tests
scripts/terminal.ts    runs the interface in a terminal in memory, for both
test/                  the tests, laid out like src/
.githooks/pre-commit   redraws the screenshots when a commit changes src/ or scripts/ (turned on by `pnpm install`)
```

## Tests

```
pnpm test             # the whole suite, about 6 seconds
pnpm test:watch       # runs again on every change
pnpm test:coverage    # with V8 coverage: summary here, details in coverage/index.html
pnpm typecheck
```

The tests need no Coolify and never contact one: `test/setup.ts` clears the `COOLIFY_*` variables and blocks every address but this machine. The API clients and the command line talk to a small fake Coolify (`test/helpers/coolify.ts`); the screens run on the sample data and are read as text.

`pnpm test:coverage` fails when coverage drops below the limits in `vitest.config.ts`, and raises them when it improves. `src/cli.tsx` counts as 0%: it is tested, but as a separate process that coverage does not see.

### Updating the dependencies

`pnpm deps:update` moves every dependency to its latest version, major versions included, then runs the type check, the build, the tests with coverage and `pnpm audit`. It stops at the first step that fails. To go back: `git restore package.json pnpm-lock.yaml && pnpm install`.

## HTTP mode (`--serve`)

One process polls Coolify and serves what the console knows, for monitoring tools such as Uptime Kuma. It is read-only: it never runs an action, and the API key stays in the process.

```
pnpm serve                                   # http://127.0.0.1:8787
node dist/cli.js --serve --port 9000
COOLIFY_SERVE_TOKEN=... node dist/cli.js --serve --host 0.0.0.0
```

| Endpoint | Returns |
|---|---|
| `GET /check` | a summary line, then one line per problem. **200** when there is nothing or only warnings, **503** on errors. `?fail=warning` also fails on warnings, `?format=json` returns `{code, status, errors, warnings, lines, summary, data_age_seconds}`. **503 UNKNOWN** while the first load runs, or when the data is older than three refresh rounds (Coolify can't be read). |
| `GET /api/state` | the `--json` snapshot (see below), plus `data_age_seconds` and `stale` |
| `GET /api/alerts` | the "Needs attention" list |
| `GET /health` | `ok` while the process runs (no token needed) |

What counts as an error or a warning is the same as on the Dashboard: errors are unreachable servers, disks at 90% or more, resources down, failed cleanups and resources flagged as exploited; warnings are disks at 80%, unhealthy resources, crash restarts and failed deployments in the last 24 hours, and image updates advised.

**Access.** By default it listens on 127.0.0.1 only. To listen on any other address, set `COOLIFY_SERVE_TOKEN`; clients then send `Authorization: Bearer <token>` (in Uptime Kuma: the monitor's *Headers* field, `{"Authorization": "Bearer <token>"}`). Without a token it refuses to start on a non-local address. Use HTTPS in front of it (e.g. Coolify's proxy) when it is reachable from other machines.

**Settings:** `--port` / `COOLIFY_SERVE_PORT` (8787), `--host` / `COOLIFY_SERVE_HOST` (127.0.0.1), `COOLIFY_SERVE_TOKEN`, `COOLIFY_SERVE_INTERVAL` (seconds between metric and deployment-history reads, default 180, minimum 30). `--profile` picks the team as in the console.

**Cost.** Server metrics and the deployment history only exist in MCP, and Coolify audits every MCP call: with 15 servers that's about 17 audit events per interval, so about 8,000 a day at the default 180 s. Everything else is read through REST (not audited): running deployments every 30 s, resources every 2 minutes.

**Uptime Kuma:** add an *HTTP(s)* monitor on `http://<host>:8787/check` (with the header if a token is set). It goes down when Coolify reports an error, and the response body shows which. For a monitor per concern, use *HTTP(s) - Keyword* and look for a server or app name in the body.

## JSON snapshot

`--json` prints a stable shape for scripts (`schema: 1`; fields are only ever added):

```
{ schema, generated_at, profile, url, version, team, errors,
  servers:   [{ uuid, name, ip, reachable, usable, proxy {type, status},
                metrics {cpu_percent, memory_percent, disk_percent, disk_free_bytes, load1, …} | null,
                metrics_error, cleanup {schedule, threshold_percent, forced, keeps_rollback_images},
                last_cleanup {status, at, message} }],
  resources: [{ uuid, name, kind, type, status, running, server_uuid, server, project, environment,
                domains, up_since, uptime_seconds, auto_restart, restart_count }],
  deployments: { active: [...], failed_24h: [...] },
  security:  [{ uuid, name, type, server, status, any_exploited, exploited, critical, high, medium, action, checked_at }],
  alerts:    [{ level, title, detail, where, server_uuid }] }
```

`security` lists only resources with a problem (not "ok" or "not checked").

## Freeing disk space on a server by hand

When Coolify's cleanup isn't enough, run these on the server as root.

```
# what is using space
docker system df

# old images: every image not used by a container
# (Coolify keeps old deploy images for rollback; this removes them too)
docker image prune -a

# build cache
docker builder prune

# list builders (coolify-railpack is Coolify's Railpack builder)
docker buildx ls

# Railpack builder cache: start the builder if it is stopped, then prune it
# (do it when no deploy is running)
docker buildx inspect --bootstrap coolify-railpack
docker buildx prune --builder coolify-railpack -a -f
```

`docker image prune` without `-a` only removes untagged images, which is usually very little.
