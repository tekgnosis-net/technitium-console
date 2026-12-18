#!/bin/sh
# Renders the nginx config and the SPA's runtime config from the environment.
# Only the placeholders listed in the envsubst call are substituted, so nginx's
# own runtime variables ($host, $uri, ...) are left untouched.
# Every dial has a default; numeric dials are clamped; a value that cannot be
# used safely stops the container with a message instead of starting half-configured.
set -e

die() { echo "technitium-console: $*" >&2; exit 1; }

# clamp NAME VALUE DEFAULT MIN MAX -> prints an integer within [MIN, MAX]
clamp() {
  v=$2
  case "$v" in ''|*[!0-9]*) [ -n "$v" ] && echo "technitium-console: $1='$v' is not a number, using $3" >&2; v=$3 ;; esac
  if [ "$v" -lt "$4" ]; then echo "technitium-console: $1=$v below minimum, using $4" >&2; v=$4; fi
  if [ "$v" -gt "$5" ]; then echo "technitium-console: $1=$v above maximum, using $5" >&2; v=$5; fi
  echo "$v"
}

# host:port values end up inside the nginx config, so allow only address characters.
check_addr() {
  case "$2" in ''|*[!][A-Za-z0-9._:-]*) die "$1='$2' is not a valid host:port" ;; esac
}
# "host:port" -> "host" (also unwraps [v6]:port)
host_of() { echo "$1" | sed -E 's/^\[([^]]+)\](:[0-9]+)?$/\1/; s/:[0-9]+$//'; }

# ---- upstream ----
: "${TECHNITIUM_UPSTREAM:=technitium:5380}"
: "${TECHNITIUM_UPSTREAM_SCHEME:=http}"
: "${TECHNITIUM_UPSTREAM_TLS_VERIFY:=on}"
: "${TECHNITIUM_UPSTREAM_BACKUP:=}"
check_addr TECHNITIUM_UPSTREAM "$TECHNITIUM_UPSTREAM"
case "$TECHNITIUM_UPSTREAM_SCHEME" in http|https) ;; *) die "TECHNITIUM_UPSTREAM_SCHEME must be http or https" ;; esac
case "$TECHNITIUM_UPSTREAM_TLS_VERIFY" in on|off) ;; *) die "TECHNITIUM_UPSTREAM_TLS_VERIFY must be on or off" ;; esac
: "${TECHNITIUM_UPSTREAM_TLS_NAME:=$(host_of "$TECHNITIUM_UPSTREAM")}"
check_addr TECHNITIUM_UPSTREAM_TLS_NAME "$TECHNITIUM_UPSTREAM_TLS_NAME"

TECHNITIUM_PROXY_READ_TIMEOUT=$(clamp TECHNITIUM_PROXY_READ_TIMEOUT "$TECHNITIUM_PROXY_READ_TIMEOUT" 60 5 600)
TECHNITIUM_PROXY_CONNECT_TIMEOUT=$(clamp TECHNITIUM_PROXY_CONNECT_TIMEOUT "$TECHNITIUM_PROXY_CONNECT_TIMEOUT" 5 1 60)
TECHNITIUM_MAX_UPLOAD_MB=$(clamp TECHNITIUM_MAX_UPLOAD_MB "$TECHNITIUM_MAX_UPLOAD_MB" 512 1 4096)

# tls_block NAME -> the proxy_ssl_* lines for one upstream (empty for plain http)
tls_block() {
  [ "$TECHNITIUM_UPSTREAM_SCHEME" = https ] || return 0
  printf '        proxy_ssl_server_name on;\n        proxy_ssl_name %s;\n' "$1"
  if [ "$TECHNITIUM_UPSTREAM_TLS_VERIFY" = on ]; then
    printf '        proxy_ssl_verify on;\n        proxy_ssl_verify_depth 3;\n'
    printf '        proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;\n'
  fi
}

NGX_PRIMARY_EXTRA=$(tls_block "$TECHNITIUM_UPSTREAM_TLS_NAME")
NGX_BACKUP_LOCATION=
if [ -n "$TECHNITIUM_UPSTREAM_BACKUP" ]; then
  check_addr TECHNITIUM_UPSTREAM_BACKUP "$TECHNITIUM_UPSTREAM_BACKUP"
  : "${TECHNITIUM_UPSTREAM_BACKUP_TLS_NAME:=$(host_of "$TECHNITIUM_UPSTREAM_BACKUP")}"
  check_addr TECHNITIUM_UPSTREAM_BACKUP_TLS_NAME "$TECHNITIUM_UPSTREAM_BACKUP_TLS_NAME"
  # nginx answers 502/504 itself when the first node cannot be reached; hand those to the second.
  NGX_PRIMARY_EXTRA="${NGX_PRIMARY_EXTRA}
        error_page 502 504 = @technitium_backup;"
  NGX_BACKUP_LOCATION="
    # Second cluster node, used when the first is unreachable. Sessions are per node,
    # so after a failover the browser is asked to sign in again.
    location @technitium_backup {
        # nginx also answers 504 when the first node took the request and was merely slow.
        # That request may already have been carried out, so it is not sent again: fail
        # over only when no connection to the first node was ever made.
        if (\$upstream_connect_time ~ \"[0-9]\") { return 504; }
        proxy_pass ${TECHNITIUM_UPSTREAM_SCHEME}://${TECHNITIUM_UPSTREAM_BACKUP};
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_http_version 1.1;
        proxy_read_timeout ${TECHNITIUM_PROXY_READ_TIMEOUT}s;
        proxy_connect_timeout ${TECHNITIUM_PROXY_CONNECT_TIMEOUT}s;
$(tls_block "$TECHNITIUM_UPSTREAM_BACKUP_TLS_NAME")
    }
"
fi
[ -n "$NGX_PRIMARY_EXTRA" ] && NGX_PRIMARY_EXTRA="${NGX_PRIMARY_EXTRA}
"

# ---- an outer reverse proxy in front of the console (optional) ----
# Without this, the address passed to Technitium is whoever connected to the console,
# which is the outer proxy. Naming that proxy here makes nginx take the client address
# from the X-Forwarded-For header it adds; the header is trusted from these addresses only.
: "${CONSOLE_TRUSTED_PROXIES:=}"
NGX_REAL_IP=
if [ -n "$CONSOLE_TRUSTED_PROXIES" ]; then
  case "$CONSOLE_TRUSTED_PROXIES" in *[!0-9A-Fa-f.:/,\ ]*) die "CONSOLE_TRUSTED_PROXIES must be a comma-separated list of IP addresses or CIDR ranges" ;; esac
  for p in $(echo "$CONSOLE_TRUSTED_PROXIES" | tr ',' ' '); do
    NGX_REAL_IP="${NGX_REAL_IP}    set_real_ip_from ${p};
"
  done
  NGX_REAL_IP="${NGX_REAL_IP}    real_ip_header X-Forwarded-For;
    real_ip_recursive on;
"
  echo "technitium-console: trusting X-Forwarded-For from $CONSOLE_TRUSTED_PROXIES"
fi

# ---- security headers on everything the console serves ----
# The page loads scripts, styles, fonts and data from its own origin only, so the content
# security policy allows nothing else. Inline style attributes are allowed because the UI
# and its charts set them; inline scripts are not. No HSTS: the container serves plain
# HTTP and TLS belongs to the reverse proxy in front of it.
: "${CONSOLE_SECURITY_HEADERS:=on}"
: "${CONSOLE_FRAME_ANCESTORS:='none'}"
case "$CONSOLE_SECURITY_HEADERS" in on|off) ;; *) die "CONSOLE_SECURITY_HEADERS must be on or off" ;; esac
# Sources allowed to show the console in a frame: 'none', 'self', or origins such as https://portal.example.com
case "$CONSOLE_FRAME_ANCESTORS" in ""|*[!A-Za-z0-9:/.*\'\ -]*) die "CONSOLE_FRAME_ANCESTORS must be 'none', 'self' or a space-separated list of origins" ;; esac
if [ "$CONSOLE_SECURITY_HEADERS" = on ]; then
  {
    echo "add_header Content-Security-Policy \"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors ${CONSOLE_FRAME_ANCESTORS}\" always;"
    echo 'add_header X-Content-Type-Options "nosniff" always;'
    echo 'add_header Referrer-Policy "no-referrer" always;'
    echo 'add_header Cross-Origin-Opener-Policy "same-origin" always;'
    echo 'add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;'
    # The older header for the same rule, for browsers that predate frame-ancestors.
    [ "$CONSOLE_FRAME_ANCESTORS" = "'none'" ] && echo 'add_header X-Frame-Options "DENY" always;'
    [ "$CONSOLE_FRAME_ANCESTORS" = "'self'" ] && echo 'add_header X-Frame-Options "SAMEORIGIN" always;'
    true
  } > /etc/nginx/console-headers.inc
else
  : > /etc/nginx/console-headers.inc
  echo "technitium-console: security headers are off (CONSOLE_SECURITY_HEADERS=off)"
fi

export TECHNITIUM_UPSTREAM TECHNITIUM_UPSTREAM_SCHEME TECHNITIUM_PROXY_READ_TIMEOUT \
  TECHNITIUM_PROXY_CONNECT_TIMEOUT TECHNITIUM_MAX_UPLOAD_MB NGX_PRIMARY_EXTRA NGX_BACKUP_LOCATION NGX_REAL_IP
envsubst '${TECHNITIUM_UPSTREAM} ${TECHNITIUM_UPSTREAM_SCHEME} ${TECHNITIUM_PROXY_READ_TIMEOUT} ${TECHNITIUM_PROXY_CONNECT_TIMEOUT} ${TECHNITIUM_MAX_UPLOAD_MB} ${NGX_PRIMARY_EXTRA} ${NGX_BACKUP_LOCATION} ${NGX_REAL_IP}' \
  < /etc/nginx/technitium-console.conf.template \
  > /etc/nginx/conf.d/default.conf

# ---- SPA runtime dials (clamped again in the browser, see src/lib/config.ts) ----
CONSOLE_LOG_PAGE_SIZE=$(clamp CONSOLE_LOG_PAGE_SIZE "$CONSOLE_LOG_PAGE_SIZE" 25 10 200)
CONSOLE_LOG_REFRESH_SECONDS=$(clamp CONSOLE_LOG_REFRESH_SECONDS "$CONSOLE_LOG_REFRESH_SECONDS" 15 0 3600)
CONSOLE_CLUSTER_REFRESH_SECONDS=$(clamp CONSOLE_CLUSTER_REFRESH_SECONDS "$CONSOLE_CLUSTER_REFRESH_SECONDS" 30 5 3600)
CONSOLE_LOG_VIEW_MAX_MB=$(clamp CONSOLE_LOG_VIEW_MAX_MB "$CONSOLE_LOG_VIEW_MAX_MB" 2 0 100)
CONSOLE_DASHBOARD_REFRESH_SECONDS=$(clamp CONSOLE_DASHBOARD_REFRESH_SECONDS "$CONSOLE_DASHBOARD_REFRESH_SECONDS" 10 0 3600)
CONSOLE_LIST_REFRESH_SECONDS=$(clamp CONSOLE_LIST_REFRESH_SECONDS "$CONSOLE_LIST_REFRESH_SECONDS" 15 0 3600)
: "${CONSOLE_DEFAULT_NODE:=cluster}"
case "$CONSOLE_DEFAULT_NODE" in cluster|self) ;; *) die "CONSOLE_DEFAULT_NODE must be cluster or self" ;; esac
cat > /usr/share/nginx/html/config.json <<JSON
{"logPageSize":${CONSOLE_LOG_PAGE_SIZE},"logRefreshSeconds":${CONSOLE_LOG_REFRESH_SECONDS},"clusterRefreshSeconds":${CONSOLE_CLUSTER_REFRESH_SECONDS},"logViewMaxMb":${CONSOLE_LOG_VIEW_MAX_MB},"dashboardRefreshSeconds":${CONSOLE_DASHBOARD_REFRESH_SECONDS},"listRefreshSeconds":${CONSOLE_LIST_REFRESH_SECONDS},"defaultNode":"${CONSOLE_DEFAULT_NODE}"}
JSON

echo "technitium-console: proxying /api -> ${TECHNITIUM_UPSTREAM_SCHEME}://${TECHNITIUM_UPSTREAM}${TECHNITIUM_UPSTREAM_BACKUP:+ (failover: ${TECHNITIUM_UPSTREAM_BACKUP})}"
[ "$TECHNITIUM_UPSTREAM_SCHEME" = https ] && echo "technitium-console: upstream TLS verify=${TECHNITIUM_UPSTREAM_TLS_VERIFY}, name=${TECHNITIUM_UPSTREAM_TLS_NAME}"
exit 0
