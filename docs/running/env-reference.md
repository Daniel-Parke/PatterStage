---
title: Environment reference
summary: Every environment variable PatterStage reads, plus the Hermes paths and keys it needs, with defaults and what consumes them
section: running
nav: 20
audience: operator
type: reference
tags: [product, config]
compiled_from: normalised
---
# Environment reference

Quick lookup for PatterStage and Hermes paths. Set values in `.env.local` (created by `scripts/bootstrap/setup.sh`) or export them before `npm run start`.

The explicit migration, catalogue seed, Hermes import, model-sync and retention commands keep nonempty shell values. Their shared loader fills missing or empty values from `.env.local`; the first nonempty duplicate wins. An explicit `--hermes-home` argument to the import command takes precedence afterwards.

The deployment runner reloads its whitelisted `.env.local` values before starting the server, so file values replace inherited values and the last duplicate wins. Matched outer single or double quotes are removed. `PORT` is an exception: an inherited value takes precedence over the file. Deployment accepts `CONTROL_HUB_DATA_DIR` as a legacy fallback without creating a `PS_DATA_DIR` value from it.

> **Env naming:** canonical variables use the **`PS_`** prefix. The legacy **`CH_`** names (and `CONTROL_HUB_*`) are still read as fallbacks through v1.0.0, so an existing `.env.local` keeps working. A boot warning names a legacy key only when it supplied the selected value; it never prints that value. These aliases retire in the first release after v1.0.0. Move to the canonical names before then. See [MIGRATION.md → Path & environment rename](migration.md#path--environment-rename-control-hub--patterstage).

| Deprecated input | Replacement |
|------------------|-------------|
| `CH_DATA_DIR`, `CONTROL_HUB_DATA_DIR` | `PS_DATA_DIR` |
| `CH_SCRIPTS_DIR` | `PS_SCRIPTS_DIR` |
| `CH_HARDWARE_LOG_DIR` | `PS_HARDWARE_LOG_DIR` |
| `CH_ENABLE_DEPLOY_API` | `PS_ENABLE_DEPLOY_API` |
| `CH_REQUEST_SIGNING_SECRET` | `PS_REQUEST_SIGNING_SECRET` |
| `CH_READ_ONLY` | `PS_READ_ONLY` |
| `CH_RUN_MAX_MINUTES` | `PS_RUN_MAX_MINUTES` |
| `CH_UPDATE_GIT_BRANCH` | `PS_UPDATE_GIT_BRANCH` |
| `CH_PULL_RECONCILE_DISK` | `PS_PULL_RECONCILE_DISK` |
| `CONTROL_HUB_LLM_API` | `PS_LLM_API` |
| `CH_ALLOWED_DEV_ORIGINS` | `PS_ALLOWED_DEV_ORIGINS` |
| `CONTROL_HUB_PORT` | `PORT` in the Hindsight setup script |
| `AGENT_HOME` | `HERMES_HOME` |

## Naming

| Name | Meaning |
|------|---------|
| Git repo clone | `PatterStage` (this repository) |
| Default install directory | `~/patterstage` (bootstrap scripts) |
| npm package | `patterstage` |

## Core paths

| Variable | Default | Purpose |
|----------|---------|---------|
| `HERMES_HOME` | `~/.hermes` | Hermes data root: `config.yaml`, profiles, cron, sessions, skills. Python package at `{HERMES_HOME}/hermes-agent/`. (`AGENT_HOME` is accepted as a deprecated alias in code.) |
| `PS_DATA_DIR` / `CONTROL_HUB_DATA_DIR` | `~/patterstage/data` | PatterStage SQLite, missions JSON, templates, stories, hardware scripts |
| `PS_SCRIPTS_DIR` | `{PS_DATA_DIR}/scripts` | System cron script prefix (must match crontab entries) |
| `PS_HARDWARE_LOG_DIR` | `{PS_DATA_DIR}/logs` | Hardware cron log output |
| `PS_LOG_RETENTION_DAYS` | `30` days | Age threshold for pruning compressed hardware logs when `ps-log-rotate` runs. Applies to `.log.gz` files in the hardware log directory. |
| `PS_DB_BACKUP_DIR` | `{PS_DATA_DIR}/backups/db` | Where database snapshots are written and listed from (Settings > System, and the snapshot taken before a restore or a purge) |
| `PORT` | `42069` (or first free in 42069, 42100 at setup) | Next.js listen port |

## SQLite data and production builds

| Location | When written | Notes |
|----------|--------------|-------|
| `{repo}/data/patterstage.db` | Only when explicitly selected as `PS_DATA_DIR` | A development database; `npm run build` and its `prebuild` hook do not create or migrate it. |
| `{PS_DATA_DIR}/patterstage.db` | Runtime API + `npm run db:migrate` | **Production source of truth** on the host. Set `PS_DATA_DIR` before migration and seed. |

`ps-deploy update` builds without touching SQLite, backs up an existing `PS_DATA_DIR` database, then migrates and imports Hermes models. Use the same `PS_DATA_DIR` as the running server when troubleshooting.

## Install and setup

| Variable | Purpose |
|----------|---------|
| `PS_INSTALL_NONINTERACTIVE` | `1`: non-interactive bootstrap |
| `PS_SETUP_SKIP_CATALOG_SEED` | `1`: skip catalog seed during setup |
| `INSTALL_HERMES_PROFILE_TEMPLATES` | `yes`: optional bash copy of missing profile files (catalog seed is the main path) |

## Access control

Enforced in `src/proxy.ts` for every request. See [SECURITY.md](../SECURITY.md) for the full model.

| Variable | Purpose |
|----------|---------|
| `PS_AUTH_TOKEN` | Supply the operator token directly (containers). Wins over the token file. |
| `PS_AUTH_TOKEN_FILE` | Override the token path (default `PS_DATA_DIR/auth-token`, minted on first boot). |
| `PS_AUTH_MODE` | `none`: disable authentication entirely. Only correct behind your own access control; host-executing writes are refused in this mode. |
| `PS_PUBLIC_ORIGIN` | Exact HTTP(S) browser origin (scheme, host and optional port). Required for network startup; HTTPS selects Secure cookies. |
| `PS_INSECURE_LAN_HTTP` | `1`: explicitly allow direct network HTTP with an `http://` public origin. The network may observe browser sessions. |
| `PS_PRIVATE_PROXY_NETWORK` | `1`: declare that the app's HTTP listener is isolated from browsers behind a trusted HTTPS proxy. Use an `https://` public origin. |
| `PS_READ_ONLY` | `1`: reject application writes (503). Exact sign-in, sign-out, session list and revoke operations, plus qualified navigation renewal, remain available. |

## Deploy API (sidebar Update / Rebuild)

| Variable | Purpose |
|----------|---------|
| `PS_ENABLE_DEPLOY_API` | Gates `POST /api/update`: Update, Rebuild and Restart on Settings › System (they left the sidebar in the final-release regroup; the rail keeps a version line and an "Update available" badge). Setup writes `true` on a fresh install and never overwrites a value already there, so the buttons work out of the box and stay off if you turned them off. Set `0`/`false`/`no` to close the route; the page says so before the click. Unset (an install that predates setup writing it), the gate is open whenever `NODE_ENV !== "production"` and closed in production. |
| `PS_UPDATE_GIT_BRANCH` | Branch for `ps-deploy update` (default `dev`) |
| `PS_DEPLOY_STATUS_FILE` | Deployment status file. The Node deploy runner defaults to `{HERMES_HOME}/logs/ps-deploy.status`; the shell status helper defaults to `$HOME/.hermes/logs/ps-deploy.status`. Set the same explicit path if both are used with a custom Hermes root. |
| `PS_RUNTIME_LOG` | Standard output and error log for the server started by the Node deploy runner. Defaults to `{HERMES_HOME}/logs/ps-runtime.log`. |
| `PS_NEXT_BIND_HOST` | Bind address for the Node deploy runner's restart action. Defaults to `127.0.0.1`. A non-loopback address requires the configured public origin and network access mode to pass the same network-startup checks. |
| `PS_REQUEST_SIGNING_SECRET` | Optional HMAC on `POST /api/update`, the only route that checks it. When set, the request must carry `x-ps-ts` and `x-ps-signature` inside a 5 minute window. **The signature does not cover the request body**, and there is no nonce, so a captured signed request can be replayed with another action or branch inside that window. **Setting it also turns off the in-app deploy buttons**: Update, Rebuild and Restart send no signature and answer 401 `Missing signature headers`. Set it only if you drive the route from your own signed client. |

## Runtime / gateway

The runtime adapter (`src/lib/runtime/`) dispatches missions as HTTP **runs** to the Hermes **API Server** and authenticates with a bearer key.

| Variable | Purpose |
|----------|---------|
| `HERMES_GATEWAY_URL` | Hermes API Server base the runtime targets (default `http://127.0.0.1:8642`). Used for run dispatch, health, chat. |
| `API_SERVER_KEY` | Bearer key the runtime sends (`Authorization: Bearer …`). **Must match** the gateway's `API_SERVER_KEY` in `{HERMES_HOME}/.env`. `setup.sh` generates one and wires both sides. |
| `PS_LLM_API` / `CONTROL_HUB_LLM_API` | Full chat-completions URL or gateway-derived base (alternative to `HERMES_GATEWAY_URL`). |

## Laboratory + Composer (feature flags + search)

| Variable | Purpose |
|----------|---------|
| `PS_COMPOSER` | **Default ON.** Set to `0` (or `false`/`no`/`off`) to disable the [Composer](../guides/composer.md) graph orchestrator: its sidebar link is hidden, the page 404s, and the engine + API go dormant. Any other value (unset / `1` / `true`) keeps it enabled. |
| `PS_SEARCH_PROVIDER` | Search backend for [Deep Research](../guides/research.md): `duckduckgo` (default, free/no-key), `searxng`, or `none`. |
| `PS_SEARXNG_URL` | Base URL of a self-hosted SearXNG instance (fully local search). When set without `PS_SEARCH_PROVIDER`, SearXNG is auto-preferred. |

> `PS_BENCH_JUDGE_MODEL` used to be listed here. The benchmark subsystem was deleted (see `org/decisions/`), nothing reads the variable, and setting it does nothing.

## Runtime limits and sync

Read straight from the process environment; `setup.sh` writes no `.env.local` entry for these, so export them or add them by hand.

| Variable | Default | Purpose |
|----------|---------|---------|
| `PS_RUN_MAX_MINUTES` / `CH_RUN_MAX_MINUTES` | `120` (never below `10`) | Safety cap for a mission that declared no timeout of its own. Past this plus a 5 minute grace, reconcile treats the run as stuck. A mission's own `timeoutMinutes` wins over it. |
| `PS_GATEWAY_MAX_INFLIGHT` | `8` (never below `1`) | Concurrent request/response calls this process allows per gateway endpoint. Streams hold no slot. |
| `PS_GATEWAY_MAX_QUEUE` | `32` | Callers allowed to wait for a slot, per endpoint. `0` refuses at once. Beyond it a call answers **503** naming the gate and the endpoint. |
| `PS_GATEWAY_QUEUE_TIMEOUT_MS` | `10000` | How long a queued caller waits before it is refused with the same 503. |
| `MAX_SESSION_FILE_BYTES` | `67108864` (64 MiB) | `GET /api/sessions/[id]` answers **413** rather than loading a transcript bigger than this. |
| `MAX_SESSION_MESSAGES` | `2000` | How many messages one transcript answer carries. Over it, the newest N are sent and the page says so. |
| `SESSIONS_API_RATE_LIMIT_MAX` | `120` | Reads of `/api/sessions*` allowed per client per rolling 60 second window. Over it the route answers **429**. |
| `PS_PULL_RECONCILE_DISK` / `CH_PULL_RECONCILE_DISK` | unset | `1`: `POST /api/agent/profiles/sync/pull` reconciles against disk on every call, as if the request body had set `reconcileDisk`. |

### Managed background work

`PS_BACKGROUND_WORK` is unset by default. With the flag unset, managed
sync and scheduling start as usual, even when application writes are
restricted by `PS_READ_ONLY`.

To hold those loops in a prepared read-only scratch run, set both
`PS_BACKGROUND_WORK=off` and the canonical `PS_READ_ONLY=1` in the
environment of the process before launch. These are literal values.
Ordinary application read-only mode also accepts `PS_READ_ONLY=true` or
the legacy `CH_READ_ONLY=1`. The opt-out requires the canonical
`PS_READ_ONLY=1`. An empty or unrecognized `PS_BACKGROUND_WORK` value is
invalid. Invalid combinations
are refused at the managed-work gate, after earlier boot initialization may
have run. Changing the flags in a running process does not stop its work.

This setting leaves authentication and SQLite startup in place. Boot may
mint an operator token, recover interrupted Chat or Research state, and
initialize SQLite or update its state. Browser sign-in, sign-out and
session renewal can still write session records. The separate boot catalog
seed can write SQLite and seed profiles or skills into `HERMES_HOME` if the
catalog is unseeded. Install, setup, migration and deploy commands retain
their own effects. The shell setup's `PS_SETUP_SKIP_CATALOG_SEED=1` only
skips that setup step. The runtime catalog check remains active.
[Managed-work gate](../../src/lib/config/managed-background-work.ts) ·
[Boot sequence](../../src/instrumentation.ts) ·
[Catalog seed](../../src/lib/seed/catalog-seed.ts)

Use an independently isolated scratch process and data root for preview
acceptance. This flag controls managed work only. It provides no
filesystem or network isolation, and it grants no LAN access.

## Debug artifact (not read by the app)

After setup or `ps-deploy update`, `scripts/tooling/discover-agents.mjs` writes **`PS_DATA_DIR/hermes-detection.json`** (version 3) with `valid`, `hermesHome`, `defaultRoot`, `canonicalAgentPackage`, `legacyInstallDetected`, and related fields. Use it to verify path resolution on the host; the Next.js app does not load this file at runtime.

## Related docs

- [DEPLOY.md](deploy.md): `ps-deploy`, Docker, TLS
- [MIGRATION.md](migration.md): the path and environment rename, data directory moves, how migrations work
- [HERMES_CONFIG_INTEGRATION.md](env-reference.md): Hermes + PatterStage path checklist

---

## How PatterStage reads the agent's own configuration

Merged from `HERMES_CONFIG_INTEGRATION.md` in T-0109, so one page answers one question.

## Hermes config integration

If you also use a separate **`hermes-config`** repo (dotfiles, extra scripts), keep paths consistent with PatterStage and Hermes when both exist on a machine.

## How PatterStage resolves paths

Path and environment variables (`HERMES_HOME`, `PS_DATA_DIR`, `PORT`, install flags) are documented in **[ENV_REFERENCE.md](env-reference.md)**. Code: `getHermesHome()` in [`src/modules/hermes/lib/home.ts`](../../src/modules/hermes/lib/home.ts), `getActiveHermesPaths()` in [`src/modules/hermes/lib/agent-runtime.ts`](../../src/modules/hermes/lib/agent-runtime.ts), profile helpers in [`src/modules/hermes/lib/profile-paths.ts`](../../src/modules/hermes/lib/profile-paths.ts).

**Canonical layout:**

| Path | Purpose |
|------|---------|
| `HERMES_HOME` (default `~/.hermes`) | `config.yaml`, `.env`, cron, sessions, skills, profiles |
| `{HERMES_HOME}/hermes-agent/` | Hermes Python package + `venv/bin/python3` (Hindsight/backup scripts) |

After bootstrap/setup, [`scripts/tooling/discover-agents.mjs`](../../scripts/tooling/discover-agents.mjs) writes **`PS_DATA_DIR/hermes-detection.json`** for operator debugging only (the app does not read it at runtime).

## What to verify in hermes-config scripts

1. **PatterStage data** lives at `PS_DATA_DIR`, not under `HERMES_HOME` unless you intentionally colocate. With the variable unset, PatterStage probes `~/PatterStage/data`, `~/patterstage/data` and `~/control-hub/data` in that order and prefers whichever already holds a database, creating `~/patterstage/data` only if none of the three exists. If your hermes-config scripts hardcode one of those paths, set `PS_DATA_DIR` explicitly on both sides so the two never disagree about which is live.

2. **Backup/sync jobs** should include `PS_DATA_DIR` alongside `HERMES_HOME`.

3. **Scheduling:** recurring missions are **PatterStage-owned** (the `schedules` table + built-in scheduler); PatterStage no longer writes the legacy Hermes `{HERMES_HOME}/cron/jobs.json` agent-cron bridge. That file is only *read* when present, to give cron-sourced agent sessions human-friendly titles. The reader is `loadCronJobsMap()` in [`src/modules/hermes/lib/cron-jobs.ts`](../../src/modules/hermes/lib/cron-jobs.ts), reached through the module port as `loadAgentCronJobs`. It returns an empty map on a missing or unparseable file and never throws, so an install with no `jobs.json` simply falls back to the raw job id.

4. **Config and behaviour files** Hermes reads must exist under the resolved `HERMES_HOME` for that profile.

## PatterStage scripts in this repo

| Script | Notes |
|--------|-------|
| `scripts/bootstrap/setup.sh` | Creates `PS_DATA_DIR`; prints Hermes path banner; runs `discover-agents.mjs`. |
| `scripts/bootstrap/backup-hermes-config.sh` | Backs up `PS_DATA_DIR` and `HERMES_HOME` state. |
| `scripts/hardware/ps-backup.sh` | Hindsight snapshot; uses `$HERMES_HOME/hermes-agent/venv/bin/python3`. |

When you add or clone `hermes-config`, align any data paths with [ENV_REFERENCE.md](env-reference.md).
