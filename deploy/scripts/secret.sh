#!/bin/bash
# secret.sh NAME [--random HEXBYTES]: create one podman secret of this
# instance, cogra-<instance>-NAME (deployment.md "Configuration").
# secret.sh NAME --replace [--random HEXBYTES]: replace an existing one and
# restart the units that read it.
# secret.sh --generate-missing: create every secret whose value is a random
# credential and that does not exist yet; prints only the names.
#
# The value is read from a silent prompt, or generated, and stored WITHOUT
# a trailing newline. That matters: `echo x | podman secret create` stores
# "x\n", and a credential that differs by a newline between its two
# consumers fails: the API and the store its key was imported into then
# disagree about the key and every request is refused. Nothing
# is echoed, the value never reaches the shell history, and it reaches
# podman on stdin, never as an argument.
#
# The media stores' secrets, in the forms Garage uses (its quick start and
# `garage key create`): the RPC secret 32 random bytes as 64 hex
# characters (Garage requires exactly that), the admin token the same, an
# API key id `GK` and 24 hex characters, its secret 64 hex characters.
# The key is imported into the store under that id (media-provision.sh);
# a store never accepts an id twice, so a new key is a new id: remove both
# api secrets, generate them again, restart the provisioning and the API.
#
# Why a replacement stops its readers first: a container reads its secrets
# when it is created, and a running container whose `type=env` secret is
# gone fails every `podman exec`, its health check included, so three
# checks later HealthOnFailure=kill ends it and every restart fails until
# the secret exists again. --replace therefore stops every unit whose
# Quadlet file names the secret, replaces it in one step (`podman secret
# create --replace`, podman-secret-create(1)), and starts the units again;
# systemd orders the starts by the units' After= lines.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"

usage="usage: secret.sh NAME [--replace] [--random HEXBYTES] | secret.sh --generate-missing"

# NAME HEXBYTES [PREFIX] for every credential nobody has to know by heart.
random_secrets=(
  "postgres-password 24"
  "media-rpc-secret 32" "media-admin-token 32"
  "media-api-key 12 GK" "media-api-secret 32"
  "held-rpc-secret 32" "held-admin-token 32"
  "held-api-key 12 GK" "held-api-secret 32"
  "session-signing-seed 32"
)

create() {
  local name=$P-$1 value=$2
  [ -n "$value" ] || die "an empty value is not a secret"
  printf '%s' "$value" | podman secret create "$name" - >/dev/null
  log "created $name"
}

# The secrets a replacement alone cannot change: something else holds the
# old value, and swapping the podman secret would leave the two disagreeing.
refuse_replace() {
  case $1 in
    postgres-password)
      die "$P-$1 is not replaced here: Postgres keeps the password in its own catalogue (set once, when the database was created), so the new secret would no longer match it. Change the role's password inside Postgres first (ALTER ROLE), in the same sitting" ;;
    media-api-key|media-api-secret|held-api-key|held-api-secret)
      die "$P-$1 is not replaced here: the store has imported the key under its id and never accepts an id twice. A new key is a new id: podman secret rm both halves, secret.sh --generate-missing, then restart the store's init and the API (deployment.md \"Configuration\")" ;;
    restic-password)
      die "$P-$1 is not replaced here: it unlocks the backup repository, whose own key would still need the old one. Add the new password to the repository first (restic key add), then remove the old key" ;;
  esac
}

# The units whose Quadlet file names the secret: the Secret= lines of the
# instance's installed units are the one list of who reads what.
readers() {
  local f
  for f in /etc/containers/systemd/"$P"/*.container; do
    [ -e "$f" ] || continue
    if grep -Eq "^Secret=$P-$1(,|\$)" "$f"; then
      basename "$f" .container
    fi
  done | sed 's/$/.service/'
}

if [ "${1:-}" = --generate-missing ]; then
  for entry in "${random_secrets[@]}"; do
    prefix=
    read -r name bytes prefix <<<"$entry"
    if podman secret exists "$P-$name"; then
      log "$P-$name exists, kept"
    else
      create "$name" "$prefix$(openssl rand -hex "$bytes")"
    fi
  done
  exit 0
fi

name=${1:?$usage}
shift
replace=no
bytes=
while [ $# -gt 0 ]; do
  case $1 in
    --replace) replace=yes; shift ;;
    --random) bytes=${2:?--random needs a byte count}; shift 2 ;;
    *) die "$usage" ;;
  esac
done
case $name in
  cogra-*) die "give the name without the cogra-$COGRA_INSTANCE- prefix: secret.sh ${name#cogra-*-}" ;;
  -*) die "$usage" ;;
esac

if [ "$replace" = no ]; then
  if podman secret exists "$P-$name"; then
    die "$P-$name exists; to change it: secret.sh $name --replace (it restarts the units that read it)"
  fi
else
  podman secret exists "$P-$name" || die "$P-$name does not exist: create it with secret.sh $name"
  refuse_replace "$name"
  lock_instance
  if [ "$name" = session-signing-seed ]; then
    log "a new session signing seed signs every account of $COGRA_INSTANCE out (auth.md \"Tokens\")"
    read -rp "type the instance's name ($COGRA_INSTANCE) to go on: " answer || answer=
    [ "$answer" = "$COGRA_INSTANCE" ] || die "not confirmed; $P-$name is unchanged"
  fi
fi

if [ -n "$bytes" ]; then
  value=$(openssl rand -hex "$bytes")
else
  IFS= read -rsp "value for $P-$name: " value
  echo >&2
fi
[ -n "$value" ] || die "an empty value is not a secret"
case $name in
  *-rpc-secret)
    [[ $value =~ ^[0-9a-f]{64}$ ]] || die "a store's RPC secret is 64 hex characters (Garage requires 32 bytes): secret.sh $name --replace --random 32" ;;
esac

if [ "$replace" = no ]; then
  create "$name" "$value"
  exit 0
fi

mapfile -t units < <(readers "$name")
# Only what ran is started again; a reader stopped on purpose stays so.
running=()
for u in "${units[@]}"; do
  case $(systemctl is-active "$u" || true) in
    active|activating|reloading) running+=("$u") ;;
    *) log "$u is not running; it reads the new value when it is next started" ;;
  esac
done
if [ "${#units[@]}" -eq 0 ]; then
  log "no unit of $COGRA_INSTANCE reads $P-$name; the new value counts where it is next read"
else
  log "units that read $P-$name, stopped for the replacement: ${units[*]}"
  timed "stop" systemctl stop "${units[@]}" \
    || die "${units[*]} did not all stop; $P-$name is unchanged. See systemctl status ${units[*]}"
fi
# One step, so the secret is never missing: a failed replacement leaves the
# old value, and the units start again on it.
if ! printf '%s' "$value" | podman secret create --replace "$P-$name" - >/dev/null; then
  [ "${#running[@]}" -eq 0 ] || systemctl start "${running[@]}" || true
  die "the replacement of $P-$name failed; it holds its old value"
fi
unset value
log "replaced $P-$name"
if [ "${#running[@]}" -gt 0 ]; then
  timed "start" systemctl start "${running[@]}" \
    || die "${running[*]} did not all start again; see systemctl status ${running[*]}"
fi
