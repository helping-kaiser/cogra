# lib.sh: shared by the operator scripts (deployment.md "Operator scripts").
# Sourced, never run.
#
# install.sh puts one copy of the scripts per instance in
# /usr/local/libexec/cogra/<instance>/; the directory a script runs from names
# its instance, and nothing in the environment can change that, so a prod
# script cannot act on staging. Bash, run as root (the administrator
# through sudo). The scripts read their configuration from
# /etc/cogra/<instance> and never print a secret: credentials reach
# containers as podman secrets or env files, never as program arguments.
# The stores' API access key ids are podman secrets too, but they are
# identifiers, not credentials, and media-provision.sh names them to mc.

COGRA_LIB=$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")
COGRA_INSTANCE=${COGRA_LIB##*/}
COGRA_ETC=/etc/cogra/$COGRA_INSTANCE

# Prefixed, timestamped lines on stderr, so a timer's journal reads as a log.
log() {
  printf '%s %s[%s]: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${0##*/}" "$COGRA_INSTANCE" "$*" >&2
}

die() {
  log "ERROR: $*"
  exit 1
}

# Sources one of the shell-format env files (instance.env, backup.env,
# alert.env, buckets.env, ...). The container env files are read by podman
# literally; these few are also sourced by bash, so their values carry no
# spaces.
load_env() {
  local file="$COGRA_ETC/$1"
  [ -r "$file" ] || die "$file is missing (install.sh writes it from deploy/env/$1.example)"
  set -a
  # shellcheck disable=SC1090
  . "$file"
  set +a
}

load_env instance.env
[ "$INSTANCE" = "$COGRA_INSTANCE" ] || die "instance.env names $INSTANCE, the scripts are $COGRA_INSTANCE's"
: "${DATA_ROOT:?}" "${SERVICE_ACCOUNT:?}" "${COGRA_DOMAIN:?}" "${LISTEN_ADDR:?}" "${SLICE:?}"
COGRA_DATA=$DATA_ROOT/cogra
COGRA_STATE=$COGRA_DATA/state
BACKUP_STAGING=$COGRA_DATA/backup
# The alerting scripts' own state (repeat stamps, journal cursors) lives on
# the root filesystem, so an alert about a missing data filesystem can
# still be sent.
ALERT_STATE=/var/lib/cogra/$COGRA_INSTANCE

# Every script that reads or writes the instance's data calls this first:
# nothing of the instance may land on the root filesystem in its place.
require_data_root() {
  mountpoint -q "$DATA_ROOT" || die "$DATA_ROOT is not a mounted filesystem"
}
# Every name the instance owns starts with this: units, containers,
# networks, secrets.
P=cogra-$COGRA_INSTANCE

unit() { printf '%s-%s.service' "$P" "$1"; }
ctr() { printf '%s-%s' "$P" "$1"; }
deployed_image() { printf 'localhost/cogra-%s:deployed-%s' "$1" "$COGRA_INSTANCE"; }

# What every helper container a script starts shares with the units: the
# service account's subordinate range (SubUIDMap=/SubGIDMap=) and the
# instance's slice, so neither the account boundary nor the resource
# ceiling has script-shaped holes.
HELPER=(--subuidname "$SERVICE_ACCOUNT" --subgidname "$SERVICE_ACCOUNT" --cgroup-parent "$SLICE")
# Container root's host ids: what a host-written file a container must read
# or write is handed to (the backup staging).
MAPPED_UID=$(awk -F: -v u="$SERVICE_ACCOUNT" '$1 == u { print $2 }' /etc/subuid)
MAPPED_GID=$(awk -F: -v u="$SERVICE_ACCOUNT" '$1 == u { print $2 }' /etc/subgid)
[ -n "$MAPPED_UID" ] && [ -n "$MAPPED_GID" ] || die "$SERVICE_ACCOUNT has no range in /etc/subuid and /etc/subgid"
to_mapped_root() { chown -R "$MAPPED_UID:$MAPPED_GID" "$@"; }

# One deploy, backup, restore or bootstrap per instance at a time. A script
# another one starts (deploy.sh runs backup.sh) inherits its caller's open
# lock file on descriptor 9, whose lock it then already holds (flock(2):
# the lock belongs to the open file description, shared across fork).
lock_instance() {
  require_data_root
  local lock=$COGRA_STATE/operator.lock
  if [ "$(readlink /proc/self/fd/9 2>/dev/null)" = "$lock" ] && flock -n 9; then
    return 0
  fi
  mkdir -p "$COGRA_STATE"
  exec 9>"$lock"
  flock -n 9 || die "another deploy, backup, restore or bootstrap of $COGRA_INSTANCE is running"
}

# Runs a step and logs its wall time: every action reports its duration
# (deployment.md "Budgets").
# It returns the step's own status: inside $(...) bash does not apply -e,
# so a failure must travel back as the status, not as an exit.
timed() {
  local label=$1
  shift
  local start=$SECONDS rc=0
  "$@" || rc=$?
  if [ "$rc" -eq 0 ]; then
    log "$label took $((SECONDS - start)) s"
  else
    log "$label FAILED (exit $rc) after $((SECONDS - start)) s"
  fi
  return "$rc"
}

# The image id a running unit's container was started from, so a helper
# container runs exactly what the unit runs, whatever a tag says now.
image_of() {
  podman container inspect "$1" --format '{{.Image}}'
}

# The git revision an image was built from (its OCI revision label).
revision_of() {
  podman image inspect "$1" --format '{{ index .Labels "org.opencontainers.image.revision" }}' 2>/dev/null
}

# True when this instance has somewhere to send backups: a repository in
# backup.env and the repository password as a podman secret.
backup_configured() {
  [ -r "$COGRA_ETC/backup.env" ] || return 1
  (
    load_env backup.env
    [ -n "${RESTIC_REPOSITORY:-}" ]
  ) || return 1
  podman secret exists "$P-restic-password"
}

# restic, from its pinned image, under the instance's id map and slice. The
# repository arrives in backup.env as an env file (a REST or S3 URL may
# carry credentials), the password as the podman secret mounted as a file,
# backend credentials as their own env file. A local repository is
# bind-mounted and the container gets no network; a remote one is reached
# from the instance's edge network, the one with a way out (the engine's
# default network is IPv4 only, and the host has no IPv4).
# Extra podman arguments come before `--`, restic's after it:
#   restic_run [podman args...] -- <restic args...>
restic_run() {
  local args=()
  while [ $# -gt 0 ] && [ "$1" != -- ]; do args+=("$1"); shift; done
  shift
  load_env backup.env
  : "${RESTIC_REPOSITORY:?}" "${RESTIC_IMAGE:?}"
  args+=(--env-file "$COGRA_ETC/backup.env"
         --secret "$P-restic-password,type=mount,target=/run/secrets/restic-password"
         -e RESTIC_PASSWORD_FILE=/run/secrets/restic-password)
  if [ -n "${BACKUP_CREDENTIALS_FILE:-}" ]; then args+=(--env-file "$BACKUP_CREDENTIALS_FILE"); fi
  if [ -n "${RESTIC_SSH_DIR:-}" ]; then args+=(-v "$RESTIC_SSH_DIR:/root/.ssh:ro,z"); fi
  case $RESTIC_REPOSITORY in
    /*) args+=(--network none -v "$RESTIC_REPOSITORY:$RESTIC_REPOSITORY:z") ;;
    *) args+=(--network "$P-edge") ;;
  esac
  podman run --rm --pull=never "${HELPER[@]}" --hostname "$P" "${args[@]}" \
    "$RESTIC_IMAGE" "$@"
}

# Mirrors one bucket between a store and a host directory, in a throwaway
# container of the store's own image. The store's root credentials come
# from its podman secrets and become mc's MC_HOST_<alias> inside the
# container's shell (MinIO client settings, "MC_HOST_<ALIAS>"), never an
# argument.
#   mirror_bucket <store container> <secret prefix> <bucket> <host dir> pull|push <network> <store alias>
mirror_bucket() {
  local store=$1 prefix=$2 bucket=$3 dir=$4 direction=$5 network=$6 alias=$7
  local image
  image=$(image_of "$store")
  mkdir -p "$dir/$bucket"
  to_mapped_root "$dir"
  local cmd
  # The commands are expanded by the container's shell, not this one.
  # shellcheck disable=SC2016
  if [ "$direction" = pull ]; then
    cmd='mc mirror --overwrite --remove --quiet "s/$BUCKET" "/data/$BUCKET" >/dev/null'
  else
    cmd='mc mb --ignore-existing "s/$BUCKET" && mc mirror --overwrite --remove --quiet "/data/$BUCKET" "s/$BUCKET" >/dev/null'
  fi
  # shellcheck disable=SC2016
  podman run --rm --pull=never "${HELPER[@]}" --network "$network" \
    --secret "$prefix-root-user,type=env,target=MC_ROOT_USER" \
    --secret "$prefix-root-password,type=env,target=MC_ROOT_PASSWORD" \
    -e "STORE=$alias:9000" -e "BUCKET=$bucket" \
    -v "$dir:/data:z" \
    --entrypoint /bin/sh "$image" -euc \
    'export MC_HOST_s="http://$MC_ROOT_USER:$MC_ROOT_PASSWORD@$STORE"; '"$cmd"
}
