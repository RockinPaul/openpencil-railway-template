#!/bin/sh
set -eu

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

valid_port() {
  case "$1" in ''|*[!0-9]*) return 1 ;; esac
  [ "${#1}" -le 5 ] && [ "$1" -ge 1 ] && [ "$1" -le 65535 ]
}

valid_host() {
  case "$1" in ''|*[!A-Za-z0-9.-]*) return 1 ;; esac
  [ "${#1}" -le 253 ] && printf '%s\n' "$1" |
    grep -Eq '^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$'
}

ACCESS_PASSWORD=${ACCESS_PASSWORD-}
password_bytes=$(printf '%s' "$ACCESS_PASSWORD" | wc -c)
[ "$password_bytes" -ge 16 ] && [ "$password_bytes" -le 72 ] ||
  fail 'ACCESS_PASSWORD must contain 16 to 72 bytes.'
case "$ACCESS_PASSWORD" in *"$(printf '\r')"*|*'
'*) fail 'ACCESS_PASSWORD must not contain line breaks.' ;; esac

PORT=${PORT-8080}
valid_port "$PORT" || fail 'PORT must be an integer between 1 and 65535.'

OPENPENCIL_UPSTREAM=${OPENPENCIL_UPSTREAM-}
upstream_host=${OPENPENCIL_UPSTREAM%:*}
upstream_port=${OPENPENCIL_UPSTREAM##*:}
[ "$upstream_host" != "$OPENPENCIL_UPSTREAM" ] && valid_host "$upstream_host" &&
  valid_port "$upstream_port" || fail 'OPENPENCIL_UPSTREAM must be a single DNS hostname:port.'

OPENPENCIL_PUBLIC_ORIGIN=${OPENPENCIL_PUBLIC_ORIGIN-}
case "$OPENPENCIL_PUBLIC_ORIGIN" in
  http://*|https://*) ;;
  *) fail 'OPENPENCIL_PUBLIC_ORIGIN must be an exact http(s) origin without a path.' ;;
esac
origin_authority=${OPENPENCIL_PUBLIC_ORIGIN#*://}
origin_host=$origin_authority
case "$origin_authority" in
  *:*)
    origin_host=${origin_authority%:*}
    valid_port "${origin_authority##*:}" || fail 'OPENPENCIL_PUBLIC_ORIGIN has an invalid port.'
    ;;
esac
valid_host "$origin_host" || fail 'OPENPENCIL_PUBLIC_ORIGIN must be an exact http(s) origin without a path.'

if ! ACCESS_PASSWORD_HASH=$(printf '%s\n' "$ACCESS_PASSWORD" | caddy hash-password --algorithm bcrypt 2>/dev/null); then
  fail 'ACCESS_PASSWORD could not be hashed.'
fi
unset ACCESS_PASSWORD
export ACCESS_PASSWORD_HASH PORT OPENPENCIL_UPSTREAM OPENPENCIL_PUBLIC_ORIGIN

exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
