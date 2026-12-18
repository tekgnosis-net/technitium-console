# Security policy

This project is a browser front-end for the Technitium DNS Server REST API. It stores the
session token in the browser's `localStorage` and talks to your DNS server through a same-origin
`/api` reverse proxy, so the token is never sent cross-origin. API calls are POSTs that carry the
token in the `Authorization` header and parameters in the request body, so neither the token nor
passwords appear in URLs or in the proxy's access log.

## Reporting a vulnerability

Please **do not** open a public issue for security problems. Instead, use GitHub's private
[Report a vulnerability](https://github.com/tekgnosis-net/technitium-console/security/advisories/new)
flow. Include the version/image tag, reproduction steps, and impact. You'll get a response as
soon as reasonably possible.

Vulnerabilities in DNS resolution, the API, or the server itself belong to the upstream
[Technitium DNS Server](https://github.com/TechnitiumSoftware/DnsServer) project.

## Deployment notes

- Always serve this UI over HTTPS (terminate TLS at your reverse proxy), and set
  `Strict-Transport-Security` there; the container serves plain HTTP and does not send it.
- The container sends a content security policy limited to its own origin (no inline scripts,
  nothing loaded from other sites), `X-Content-Type-Options: nosniff`, `Referrer-Policy:
  no-referrer` and, by default, forbids being shown in a frame. `CONSOLE_FRAME_ANCESTORS` relaxes
  the framing rule; `CONSOLE_SECURITY_HEADERS=off` removes the headers, for when your proxy sets
  its own.
- Cluster actions that remove a node or change the primary ask for the node's name and need the
  *Administration: Delete* permission in Technitium.
- Restrict access (VPN, IP allow-list, or auth at the proxy) as you would for any DNS admin panel.
- The container only needs to reach your Technitium web service set via `TECHNITIUM_UPSTREAM`
  (and `TECHNITIUM_UPSTREAM_BACKUP`, if set).
- With an HTTPS upstream, leave `TECHNITIUM_UPSTREAM_TLS_VERIFY=on` unless the certificate is
  self-signed and the network between console and server is trusted.
- Add the console's address to Technitium's *Reverse proxy addresses* (Settings, Web Service) so
  the login lockout and audit log see the real client address, which the console sends as
  `X-Real-IP`. The console overwrites that header; a value supplied by the browser is never passed on.
- Set `CONSOLE_TRUSTED_PROXIES` only to reverse proxies you run: `X-Forwarded-For` from those
  addresses is believed as the client address.
