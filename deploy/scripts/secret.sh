#!/bin/bash
# secret.sh NAME [--random HEXBYTES]: create one podman secret of this
# instance, cogra-<instance>-NAME (deployment.md "Configuration").
# secret.sh --generate-missing: create every secret whose value is a random
# credential and that does not exist yet; prints only the names.
#
# The value is read from a silent prompt, or generated, and stored WITHOUT
# a trailing newline. That matters: `echo x | podman secret create` stores
# "x\n", and a credential that differs by a newline between its two
# consumers fails: a media store and its provisioning one-shot then
# disagree about the root password and every request is refused. Nothing
# is echoed, the value never reaches the shell history, and it reaches
# podman on stdin, never as an argument. The stores' root user and password
# become part of an mc URL (MC_HOST_<alias>), so they are hex.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"

# NAME HEXBYTES for every credential nobody has to know by heart.
random_secrets=(
  "postgres-password 24"
  "media-root-user 12" "media-root-password 24"
  "media-api-key 12" "media-api-secret 24"
  "held-root-user 12" "held-root-password 24"
  "held-api-key 12" "held-api-secret 24"
  "session-signing-seed 32"
)

create() {
  local name=$P-$1 value=$2
  [ -n "$value" ] || die "an empty value is not a secret"
  printf '%s' "$value" | podman secret create "$name" - >/dev/null
  log "created $name"
}

if [ "${1:-}" = --generate-missing ]; then
  for entry in "${random_secrets[@]}"; do
    read -r name bytes <<<"$entry"
    if podman secret exists "$P-$name"; then
      log "$P-$name exists, kept"
    else
      create "$name" "$(openssl rand -hex "$bytes")"
    fi
  done
  exit 0
fi

name=${1:?usage: secret.sh NAME [--random HEXBYTES] | secret.sh --generate-missing}
case $name in
  cogra-*) die "give the name without the cogra-$COGRA_INSTANCE- prefix: secret.sh ${name#cogra-*-}" ;;
esac
if podman secret exists "$P-$name"; then
  die "$P-$name exists; rotating it is deliberate: podman secret rm $P-$name first"
fi
if [ "${2:-}" = --random ]; then
  value=$(openssl rand -hex "${3:?--random needs a byte count}")
else
  IFS= read -rsp "value for $P-$name: " value
  echo >&2
fi
create "$name" "$value"
