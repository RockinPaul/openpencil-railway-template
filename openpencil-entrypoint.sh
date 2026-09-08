#!/bin/sh
set -eu

fail() {
    printf 'OpenPencil startup: %s\n' "$1" >&2
    exit 1
}

PORT=${PORT-3100}
case "$PORT" in
    ''|*[!0-9]*) fail 'PORT must be an integer from 1 to 65535' ;;
esac
[ "${#PORT}" -le 5 ] && [ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] \
    || fail 'PORT must be an integer from 1 to 65535'

[ "${OPENPENCIL_SERVE_MODE-local}" = local ] \
    || fail 'OPENPENCIL_SERVE_MODE must be local for this shared workspace'
case "${OPENPENCIL_PERSIST_WEB_CREDENTIALS_SERVER-false}" in
    ''|false|0) ;;
    *) fail 'Server-side web credential persistence is unsupported' ;;
esac
export PORT OPENPENCIL_SERVE_MODE=local OPENPENCIL_PERSIST_WEB_CREDENTIALS_SERVER=false
export XDG_CONFIG_HOME=/data/config

# Only these fixed volume paths are initialized; the application tree stays intact.
umask 077
for directory in /data /data/config /data/.openpencil; do
    [ ! -L "$directory" ] || fail "$directory must not be a symbolic link"
    mkdir -p "$directory"
    chown 10001:10001 "$directory"
    chmod 700 "$directory"
done

workspace=/data/workspace.op
[ ! -L "$workspace" ] || fail "$workspace must not be a symbolic link"
if [ ! -e "$workspace" ]; then
    (set -C; printf '%s' '{"version":"1.0.0","children":[]}' > "$workspace")
fi
[ -f "$workspace" ] || fail "$workspace must be a regular file"
chown 10001:10001 "$workspace"
runuser -u openpencil -- test -r "$workspace" \
    || fail "$workspace is not readable by openpencil"
chmod 600 "$workspace"

# The native loader validates existing documents. A load failure must stop startup.
exec runuser -u openpencil -- /app/op-host-web-server \
    --serve-web "$PORT" "$workspace" --host 0.0.0.0
