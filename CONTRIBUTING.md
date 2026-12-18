# Contributing

Thanks for your interest. This started as a personal itch (I did not enjoy the stock admin UI, so
I built my own), and it's shared in the hope it's useful. Contributions of all sizes are welcome:
bug reports, fixes, new screens, wording, docs, themes.

There is **no CLA**. By contributing you agree your work is released under the project's
[MIT License](LICENSE). You keep your copyright; you just license it to everyone, same as the rest
of the project.

## Reporting bugs

Open a [bug report](https://github.com/tekgnosis-net/technitium-console/issues/new?template=bug_report.yml).
The single most useful thing you can include is, from your browser DevTools (F12):

- the **Console** tab: any red error text, and
- the **Network** tab: for a failed action, the `/api/...` request URL and the JSON response.

Also note your **Technitium DNS Server version**, since the REST API changes between releases.
Please redact any session tokens.

## Development setup

Requirements: Node 22 or newer (CI and the image build use Node 26) and a reachable Technitium DNS Server.

```bash
git clone https://github.com/tekgnosis-net/technitium-console.git
cd technitium-console
npm install

# point the dev proxy at your Technitium web service, then start Vite:
TECHNITIUM_DEV_PROXY=http://192.168.1.5:5380 npm run dev
```

Open the printed URL and log in with your Technitium credentials. The dev server proxies `/api`
to `TECHNITIUM_DEV_PROXY` (default `http://localhost:5380`), so there's no CORS to fight.

Useful scripts:

- `npm run typecheck` - strict TypeScript check (CI runs this; keep it green)
- `npm test` - unit tests (Vitest) for the logic in `src/lib`; CI runs these too
- `npm run build` - production build to `dist/`
- `npm run preview` - serve the production build locally

CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on every push and pull request,
then builds the container image. Pull requests only build it; pushes to `main`, `v*` tags and manual
runs publish it to GHCR (tags are listed in the README). The architectures built come from the
repository variable `IMAGE_PLATFORMS` (default `linux/amd64,linux/arm64`).

## Project layout

```
src/
  lib/api.ts        typed client for every Technitium REST endpoint used
  lib/node.tsx      selected cluster node + the per-node react-query client
  lib/logMerge.ts   merges per-node query-log pages into one stream
  lib/config.ts     runtime dials read from /config.json (written at container start)
  lib/records.ts    zone-record helpers (name qualification, update parameters)
  lib/cluster.ts    which cluster actions a node offers, and which node each request goes to
  lib/diff.ts       "send only what changed" for the save endpoints
  lib/settings.ts   settings form <-> API parameters (uses its own grouped diff)
  lib/dhcp.ts, lib/zoneOptions.ts, lib/sso.ts   the same for DHCP scopes, zone options and SSO
  lib/format.ts     wording + display helpers (humanised labels, sorting)
  components/       Layout, command palette, reusable UI kit, Zone/DNSSEC modals
  pages/            one file per screen (Dashboard, Zones, DHCP, Settings, Admin, ...)
```

## Conventions

- TypeScript, React function components, Tailwind utility classes. Reuse the helpers in
  `components/ui.tsx` (`Card`, `Field`, `Modal`, `Menu`, `toast`, ...) and the CSS component
  classes in `src/index.css` (`input`, `btn-primary`, `btn-ghost`, `card`, `chip`).
- Match the existing style and density. New API calls go in `src/lib/api.ts`.
- Keep `npm run typecheck`, `npm test` and `npm run build` passing.
- Anything tunable (page sizes, intervals, limits, toggles) is an environment variable with a
  default and a clamp, forwarded in `docker-compose.yml` and listed in the README's Configuration
  section. UI dials go through `docker/40-set-upstream.sh` into `/config.json` and `lib/config.ts`.
- API calls are POSTs with parameters in the body; never put the token or a secret in a URL.
- Nothing is loaded from another origin and nothing is inlined: the container's content security
  policy allows `'self'` only. Add fonts and other assets as packages or files in the repo, and
  load the built image in a browser to check that the policy blocks nothing.
- The API answers `ok` to parameter names it does not know, reads a missing parameter as "leave
  alone" and an empty one as "clear". So check every parameter name against the
  [server source](https://github.com/TechnitiumSoftware/DnsServer/tree/master/DnsServerCore), make
  save forms send only what changed (`lib/diff.ts`), and add a wire-format test
  (`lib/__tests__/calls.test.ts`) for any call whose names matter.

## Pull requests

1. Fork, branch, commit.
2. Run `npm run typecheck`, `npm test` and `npm run build`.
3. Open a PR describing the change. Screenshots help a lot for UI work.

Small, focused PRs get merged faster. For larger changes, opening an issue or Discussion first
to align on direction is appreciated, but not required.
