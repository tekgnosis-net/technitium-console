# technitium-console

A modern, fast web UI for [Technitium DNS Server](https://github.com/TechnitiumSoftware/DnsServer), built on its REST API.

[![License: MIT](https://img.shields.io/badge/License-MIT-a3e635.svg)](LICENSE)
[![CI](https://github.com/tekgnosis-net/technitium-console/actions/workflows/ci.yml/badge.svg)](https://github.com/tekgnosis-net/technitium-console/actions/workflows/ci.yml)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-a3e635.svg)](CONTRIBUTING.md)
![React](https://img.shields.io/badge/React-18-1f2937.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-1f2937.svg)

> Not affiliated with Technitium. This is an independent, alternative front-end. The DNS server itself is a separate project.

![technitium-console](docs/banner.svg)

## Why this exists

I run Technitium and like it a lot, but I never warmed to the stock admin UI. So I built my own from
scratch, as a single-page app on top of Technitium's REST API. It started as a personal project; it
turned out fairly complete, so I'm sharing it. **Use it, fork it, adapt it, ship it, whatever you
like** (MIT). No warranty, no strings.

It is a drop-in *alternative* console: it talks to your existing, unmodified Technitium server. The
original UI keeps working alongside it.

Full disclosure: I'm not really a developer. I built this with a lot of help from Claude (Anthropic's
AI), and honestly had a blast doing it. So if the code makes a seasoned dev wince here and there, that
is why, and PRs are very welcome. :D

## Screenshot

![Dashboard](docs/dashboard.png)

> Client names and internal domains are blurred above; everything else is the real UI.

## Features

Near-complete parity with the stock admin UI, plus a few quality-of-life extras:

- **Dashboard** with query-volume chart, resolution breakdown, and top clients / domains / blocked,
  each with row quick-actions (show in query log, resolve, block/allow) and a "top 1000" view.
- **Query Log** browser: searchable and filterable, with inline block/allow. Works with any
  installed query-log app (Sqlite, PostgreSQL, MySQL, SQL Server); on a cluster it merges the logs
  of all nodes into one newest-first view.
- **Zones**: create/delete, record editor, per-zone **Options** (query access, zone transfer + TSIG,
  notify, dynamic updates + security policies, catalog), and the full **DNSSEC lifecycle** (sign with
  options, key states, rollover/retire, NSEC/NSEC3, DS records).
- **DHCP**: leases (reserve in one click) and a full scope editor (every option).
- **Cache** browser, **Allow/Block** lists, **Apps** (install/update/config + store).
- **Settings**: general, forwarders & proxy, recursion, blocking, TSIG keys, web service & TLS,
  optional protocols (DoT/DoH/DoQ), and backup & restore.
- **Administration**: sessions, users, groups, an editable permissions matrix, API tokens, SSO (OIDC).
- **Clustering**: a node selector in the header switches every page between nodes, or shows all
  nodes at once where that makes sense (dashboard, clients, blocking, query log). See
  [Clusters](#clusters).
- **DNS Lookup**, **logs** viewer.
- Sign-in with two-factor authentication (the code is asked for when the account needs it).
- A `Cmd/Ctrl-K` command palette, keyboard-friendly, dark, responsive (the menu folds behind a
  button on small screens).

## Quick start (Docker)

The container serves the UI and reverse-proxies `/api` to your Technitium server, so the browser
stays same-origin (no CORS, the session token stays first-party). Point it at your server with
`TECHNITIUM_UPSTREAM` (`host:port` of the Technitium web service, default port `5380`):

```bash
docker run -d --name technitium-console \
  -e TECHNITIUM_UPSTREAM=192.168.1.5:5380 \
  -p 8080:80 \
  ghcr.io/tekgnosis-net/technitium-console:latest
```

Then open `http://localhost:8080` and log in with your Technitium credentials.

Or with Compose (see [`docker-compose.yml`](docker-compose.yml)):

```bash
TECHNITIUM_UPSTREAM=192.168.1.5:5380 docker compose up -d
```

The Compose file pulls the published image and forwards every setting listed under
[Configuration](#configuration); put your values in an `.env` file next to it. Add `--build` to
build the image from your checkout instead of pulling it.

### Published images

CI publishes `ghcr.io/tekgnosis-net/technitium-console` for `linux/amd64` and `linux/arm64`:

| Tag | What it is |
| --- | --- |
| `latest` | The head of `main`. |
| `1.2.3`, `1.2` | A release, from a `v1.2.3` git tag. |
| `sha-abc1234` | One exact commit; use it to pin or roll back. |
| `<branch>` | A branch published by hand: Actions, CI, "Run workflow", pick the branch. |

Choose one with `CONSOLE_IMAGE` (Compose) or in the `docker run` command. To update a running
Compose deployment: `docker compose pull && docker compose up -d`.

### Build the image yourself

```bash
docker build -t technitium-console .
docker run -d -e TECHNITIUM_UPSTREAM=192.168.1.5:5380 -p 8080:80 technitium-console
```

Two build arguments pick the base images: `NODE_VERSION` (default `26`, only compiles the UI) and
`NGINX_VERSION` (default `1.30`, the current stable line; what runs in the container). For example
`docker build --build-arg NGINX_VERSION=1.30 -t technitium-console .`

## Configuration

All settings are environment variables read when the container starts. Numbers outside the allowed
range are pulled back into it (with a line in the container log); a value that cannot be used at all
stops the container with a message.

**Upstream (the Technitium web service)**

| Variable | Default | Allowed | Description |
| --- | --- | --- | --- |
| `TECHNITIUM_UPSTREAM` | `technitium:5380` | `host:port` | The Technitium web service that `/api` is proxied to. |
| `TECHNITIUM_UPSTREAM_SCHEME` | `http` | `http`, `https` | Use `https` when the web service redirects HTTP to HTTPS (cluster setup turns HTTPS on). |
| `TECHNITIUM_UPSTREAM_TLS_VERIFY` | `on` | `on`, `off` | Verify the upstream certificate against the public CA bundle. Turn `off` only for self-signed certificates on a trusted network. |
| `TECHNITIUM_UPSTREAM_TLS_NAME` | host part of `TECHNITIUM_UPSTREAM` | hostname | Name sent as SNI and checked against the certificate. Set it when the upstream is given as an IP address. |
| `TECHNITIUM_UPSTREAM_BACKUP` | empty (off) | `host:port` | Second cluster node, used when the first cannot be reached. |
| `TECHNITIUM_UPSTREAM_BACKUP_TLS_NAME` | host part of `TECHNITIUM_UPSTREAM_BACKUP` | hostname | Same as `TECHNITIUM_UPSTREAM_TLS_NAME`, for the second node. |
| `TECHNITIUM_PROXY_READ_TIMEOUT` | `60` | 5 to 600 | Seconds to wait for an API answer. |
| `TECHNITIUM_PROXY_CONNECT_TIMEOUT` | `5` | 1 to 60 | Seconds to wait for the connection; also how long a failover takes to kick in when a node is down. |
| `TECHNITIUM_MAX_UPLOAD_MB` | `512` | 1 to 4096 | Largest backup zip accepted by Settings, Restore. |

**User interface**

| Variable | Default | Allowed | Description |
| --- | --- | --- | --- |
| `CONSOLE_LOG_PAGE_SIZE` | `25` | 10 to 200 | Query Log rows loaded per step. |
| `CONSOLE_LOG_REFRESH_SECONDS` | `15` | 0 to 3600 | Query Log auto-refresh interval; `0` turns it off. |
| `CONSOLE_CLUSTER_REFRESH_SECONDS` | `30` | 5 to 3600 | How often the node list and the Cluster page refresh. |
| `CONSOLE_LOG_VIEW_MAX_MB` | `2` | 0 to 100 | Most megabytes of a diagnostic log file the Logs viewer loads (from the start of the file); `0` loads the whole file. Download always gets the whole file. |
| `CONSOLE_DASHBOARD_REFRESH_SECONDS` | `10` | 0 to 3600 | Dashboard auto-refresh interval; `0` turns it off. |
| `CONSOLE_LIST_REFRESH_SECONDS` | `15` | 0 to 3600 | Auto-refresh interval of the live lists (clients, blocking, DHCP leases, sessions); `0` turns it off. |
| `CONSOLE_DEFAULT_NODE` | `cluster` | `cluster`, `self` | View selected on first visit to a clustered server: all nodes, or the connected node. |

**Container**

| Variable | Default | Description |
| --- | --- | --- |
| `TZ` | `UTC` | Time zone of the container's own log lines, for example `Australia/Sydney`. Times in the UI always follow the browser. |
| `CONSOLE_PORT` | `8080` | Host port published by the Compose file. |
| `CONSOLE_BIND` | `0.0.0.0` | Host address the Compose file publishes that port on; `127.0.0.1` keeps it local to the host, for use behind a reverse proxy. |
| `CONSOLE_TRUSTED_PROXIES` | empty | Comma-separated IP addresses or CIDR ranges of your own reverse proxy in front of the console. Only then is its `X-Forwarded-For` header believed; see [Who Technitium sees](#who-technitium-sees). |
| `CONSOLE_SECURITY_HEADERS` | `on` | `on` or `off`. Sends a content security policy that allows this origin only, plus no-sniff, no-referrer and no-framing headers, on everything the console serves. |
| `CONSOLE_FRAME_ANCESTORS` | `'none'` | Who may show the console in a frame: `'none'`, `'self'`, or origins such as `https://portal.example.com` (space-separated). |
| `CONSOLE_IMAGE` | `ghcr.io/tekgnosis-net/technitium-console:latest` | Image the Compose file runs; see [Published images](#published-images). |

Put it behind your own reverse proxy for HTTPS, and restrict access the same way you would any DNS
admin panel (VPN, IP allow-list, or auth at the proxy). See [SECURITY.md](SECURITY.md).

The console fetches nothing from other sites: fonts, scripts and styles all ship in the image. It
sends no `Strict-Transport-Security` header, because it serves plain HTTP; set that on the reverse
proxy that terminates TLS.

### Who Technitium sees

The console passes the address of whoever is using it to Technitium in the `X-Real-IP` header, so
the login lockout, the session list and the audit log show people and not the console. Technitium
only believes that header from addresses you name, so on **each** server add the console's address
under *Settings, Web Service, Reverse proxy addresses* (the real-IP header name stays `X-Real-IP`).
Until you do, Technitium sees every user as the console's own address, and a few wrong passwords
from one person lock everyone out.

If the console itself sits behind your reverse proxy, also set `CONSOLE_TRUSTED_PROXIES` to that
proxy's address, or the address passed on will be the proxy's.

## Clusters

The console talks to **one** node; that node relays requests to the others, so a single login and a
single upstream cover the whole cluster. Pick the view in the header:

- **All nodes** shows cluster-wide dashboard, clients and blocking figures and a merged Query Log.
  Pages that only make sense for one node (zones, cache, DHCP, settings, log files, lookup) then
  work on the connected node, and the header says which one.
- **A single node** points every page at that node.

Changes to allow/block lists, apps, users and groups are sent to the primary node by Technitium
itself and synced from there, whichever node is selected.

**Settings** saves only the fields you changed (the button shows how many). That matters on a
secondary node: Technitium forwards every cluster-wide setting it receives there to the primary, so
sending the whole form back would push that node's copy of all of them to the entire cluster.

The **Cluster** page shows every node and offers these actions in each node's menu. Each one is sent
to the node that has to carry it out, whichever node is selected in the header:

| Action | On | What it does |
|---|---|---|
| Resync config now | a secondary | Pulls the whole configuration from the primary again. |
| Edit timers | the primary | Heartbeat and config-refresh intervals for the whole cluster. |
| Promote to primary | a secondary | Resyncs from the primary, deletes it from the cluster and takes over. The former primary loses its cluster configuration, nothing else. |
| Leave cluster | a secondary | Removes the node's cluster configuration and tells the primary. |
| Remove from cluster | a secondary | The primary asks the node to leave. |

Promote, leave and remove ask you to type the node's name. Each has a forced form for when the
other side is unreachable or decommissioned (do not resync from, or inform, a dead primary; delete
a dead secondary's entry without asking it); it is the only form offered while that node is down.
These need the *Administration: Delete* permission (*Modify* for resync and timers). Creating,
joining or deleting a cluster, and repairing a node's recorded address, are done in Technitium's
own web console.

The **Query Log** asks each node for its own entries and merges them by time, because a query-log
app only returns the entries of the node that answers. Older entries are loaded step by step
("Load older") instead of by page number. If a node cannot be reached, the entries of the others
are shown together with a warning.

Example for two nodes with HTTPS and public certificates:

```bash
TECHNITIUM_UPSTREAM=ns1.example.com:53443
TECHNITIUM_UPSTREAM_SCHEME=https
TECHNITIUM_UPSTREAM_BACKUP=ns2.example.com:53443
TZ=Australia/Sydney
```

Notes:

- **Failover happens only when the first node cannot be reached.** A request the first node accepted
  but answered too slowly is not sent again to the second node, since it may already have been
  carried out; it fails with a timeout instead (`TECHNITIUM_PROXY_READ_TIMEOUT`).
- **Failover means signing in again.** Sessions belong to one node, so when the console switches to
  the second node the browser is sent back to the login page.
- **Name the nodes by hostname** so their certificates can be verified. If those names are served
  by the same DNS servers, pin them with `extra_hosts` in the Compose file; nginx resolves the
  upstream when the container starts and will not start if the name cannot be resolved.

## Development

Requires Node 22 or newer (CI and the image build use Node 26) and a reachable Technitium server.

```bash
npm install
TECHNITIUM_DEV_PROXY=http://192.168.1.5:5380 npm run dev
```

Vite proxies `/api` to `TECHNITIUM_DEV_PROXY` (default `http://localhost:5380`). See
[CONTRIBUTING.md](CONTRIBUTING.md) for the project layout and conventions.

## Compatibility

Built against the Technitium DNS Server REST API and tested with v15.6. Clustering needs a server
version that has it; Settings, Restore needs v15.0 or newer (it authenticates with the
`Authorization` header only). Technitium evolves its API between releases;
if something looks off after a server upgrade, please open an issue with your server version.

## Known limitations

- **Block-list URL domains aren't browsable per-domain.** The Allow/Block screen lists and manages
  the domains you add or remove yourself. Domains pulled in from block-list URLs (there can be
  hundreds of thousands) live in a separate zone that the Technitium API doesn't enumerate
  individually, so they don't show up in that list. Blocking still applies to all of them; the
  dashboard shows the totals, and you manage those lists via the block-list URLs under Settings.

## Contributing

Issues and PRs are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md). There is no CLA; contributions are
MIT, same as the rest of the project. Found a security problem? See [SECURITY.md](SECURITY.md).

## Acknowledgements

All the hard parts (DNS, DHCP, DNSSEC, the API) are [Technitium DNS Server](https://github.com/TechnitiumSoftware/DnsServer)
by Shreyas Zare. This project is just a different coat of paint on top, so consider it a long-form
feature request with the implementation already attached.

## License

[MIT](LICENSE)
