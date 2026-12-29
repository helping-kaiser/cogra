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
# The instance's backup store on the server (deployment.md "The store").
# Beside cogra/, not in it: no container mounts it but restic's, and
# nothing that replaces the instance's data can reach it.
BACKUP_STORE=$DATA_ROOT/backups/restic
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

# A restored instance stays stopped until the operator has checked it and
# starts it (deploy.sh). A stop alone does not keep it so: the units start
# at every boot (the host reboots by itself after an OS update), and
# starting the proxy starts web and API (Wants=). Masked, they cannot be
# started by anything (systemctl(1), "mask"); --now stops what runs.
#
# HOLD is the hold's record: which commit the restore named for the start,
# from which snapshot, and whether it reached its end (finished=yes|no).
# A file beside deploys.log: it lies on the filesystem of the data it
# speaks of. It is replaced whole (written aside, then renamed) and is on
# the disk before the units are masked, so every hold a restore sets has
# one. Read, never sourced.
HOLD=$COGRA_STATE/restore-hold
put_hold() {
  if [ -z "$1" ]; then
    rm -f "$HOLD"
  else
    printf '%s\n' "$1" >"$HOLD.new" && sync "$HOLD.new" && mv -f "$HOLD.new" "$HOLD" && sync "$COGRA_STATE"
  fi
}
hold_record() { cat "$HOLD" 2>/dev/null || true; }
hold_value() { hold_record | sed -n "s/^$1=//p"; }
#   hold_instance RECORD
hold_instance() {
  put_hold "$1" \
    && systemctl mask --now "$(unit web)" "$(unit ranker)" "$(unit api)" \
    && sync /etc/systemd/system
}
release_instance() { systemctl unmask "$(unit api)" "$(unit ranker)" "$(unit web)" && rm -f "$HOLD"; }
instance_held() { [ "$(systemctl is-enabled "$(unit api)" 2>/dev/null || true)" = masked ]; }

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
  # A timer's job (the nightly backup, the monthly drill; their units set
  # COGRA_LOCK_WAIT) waits for the holder to finish rather than fail, so a
  # drill never makes a backup fail; at the command line it fails at once.
  local wait=${COGRA_LOCK_WAIT:-0}
  [[ $wait =~ ^[0-9]+$ ]] || die "COGRA_LOCK_WAIT is seconds, not $wait"
  if [ "$wait" -gt 0 ]; then
    flock -w "$wait" 9 || die "another deploy, backup, restore or bootstrap of $COGRA_INSTANCE held the lock for over $wait s"
  else
    flock -n 9 || die "another deploy, backup, restore or bootstrap of $COGRA_INSTANCE is running"
  fi
}

# What a restore drill creates (restore.sh): containers, a network and
# secrets named cogra-<instance>-drill-*, and its work directory
# DATA_ROOT/cogra/restore.*, which holds the restored snapshot, the scratch
# store and the scratch database. The caller holds the instance lock, so
# no drill or production restore is running: whatever is found is a
# leftover (a production restore's work directory is only a restored
# copy, so it goes too). --volumes: an image may declare a volume, and an
# anonymous one would outlive its container (podman-rm(1)).
#   remove_drill_leftovers [what to call them in the log]
DRILL_CONTAINERS=("$P-drill-api" "$P-drill-media" "$P-drill-postgres" "$P-drill-check")
DRILL_SECRETS=("$P-drill-pg" "$P-drill-rpc-secret" "$P-drill-admin-token" "$P-drill-api-key" "$P-drill-api-secret" "$P-drill-seed")
remove_drill_leftovers() {
  local left dirs secrets s
  left=$(podman ps -a --format '{{.Names}}' | grep -cxF -f <(printf '%s\n' "${DRILL_CONTAINERS[@]}") || true)
  secrets=$(podman secret ls --format '{{.Name}}' | grep -cxF -f <(printf '%s\n' "${DRILL_SECRETS[@]}") || true)
  dirs=("$COGRA_DATA"/restore.*)
  [ -e "${dirs[0]}" ] || dirs=()
  if [ -n "${1:-}" ] && { [ "$left" -gt 0 ] || [ "$secrets" -gt 0 ] || [ "${#dirs[@]}" -gt 0 ] || podman network exists "$P-drill"; }; then
    log "removing $1 leftovers: $left containers, ${#dirs[@]} work directories, $secrets secrets, its network if any"
  fi
  podman rm -f -i --volumes "${DRILL_CONTAINERS[@]}" >/dev/null 2>&1 || true
  podman network rm -f "$P-drill" >/dev/null 2>&1 || true
  # One at a time: a drill killed halfway made only some of them.
  for s in "${DRILL_SECRETS[@]}"; do podman secret rm "$s" >/dev/null 2>&1 || true; done
  rm -rf "${dirs[@]}"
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

# Refuses to write to a store on the server that is gone, or that anyone but
# root and restic's own id could open. Any other repository passes.
require_store() {
  load_env backup.env
  [ "${RESTIC_REPOSITORY%/}" = "$BACKUP_STORE" ] || return 0
  local entry dir want owner mode kind
  for entry in "${BACKUP_STORE%/*} 0" "$BACKUP_STORE $MAPPED_UID"; do
    read -r dir want <<<"$entry"
    read -r owner mode kind <<<"$(stat -c '%u %a %F' "$dir" 2>/dev/null)"
    [ "$kind" = directory ] \
      || die "the backup store's folder $dir is not there. If it held backups, find it first; install.sh makes an empty one"
    { [ "$owner" = "$want" ] && [ $((8#$mode & 077)) -eq 0 ]; } \
      || die "the backup store's folder $dir belongs to uid $owner with mode $mode, not to uid $want with mode 700: find out who changed it, then install.sh sets the folder right, not the files in it; after a spare was unpacked there: chown -R $MAPPED_UID:$MAPPED_GID $BACKUP_STORE && chmod -R go= $BACKUP_STORE"
  done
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

# ---- The media stores: Garage (deployment.md "Media stores") ----
#
# The store's image is one static binary with no shell, so every
# administrative step runs that binary through `podman exec` from the host.
# RUST_LOG=warn keeps the CLI's connection chatter out of the journal.
garage() {
  local store=$1
  shift
  podman exec -e RUST_LOG=warn "$store" /garage "$@" </dev/null
}

# A podman secret's value on stdout (root only). Captured into a variable
# and handed on through bash builtins, it never becomes an argument.
secret_value() {
  podman secret inspect --showsecret --format '{{.SecretData}}' "$1"
}

# One call to a store's admin API (Garage admin API v2), which listens on
# the container's loopback only: curl runs in the container's network
# namespace (nsenter(1)) and reads the URL (a key id may be in its
# query), the bearer token and the request body as its configuration from
# standard input (curl(1) --config -), so they are never arguments and
# never touch a file.
# Prints the response body, then the HTTP status on a line of its own.
#   garage_admin <store container> <secret prefix> METHOD PATH [JSON]
garage_admin() {
  local store=$1 prefix=$2 method=$3 path=$4 body=${5:-} pid
  pid=$(podman container inspect --format '{{.State.Pid}}' "$store") || return 1
  {
    printf 'url = "http://[::1]:3903%s"\n' "$path"
    printf 'header = "Authorization: Bearer %s"\n' "$(secret_value "$prefix-admin-token")"
    if [ -n "$body" ]; then
      printf 'header = "Content-Type: application/json"\n'
      printf 'data = "%s"\n' "${body//\"/\\\"}"
    fi
  } | nsenter --target "$pid" --net curl -sS -K - -X "$method" -w '\n%{http_code}\n'
}

# The admin call's status, and its body without the status line.
admin_status() { printf '%s\n' "$1" | tail -n 1; }
admin_body() { printf '%s\n' "$1" | sed '$d'; }

# Provisions one store. Idempotent; run at every boot by
# media-provision.sh, and by the restore drill for its scratch store.
#   garage_provision <store container> <secret prefix> <website bucket|-> <bucket>...
# - The layout, on a store that has none: one node, zone dc1, its capacity
#   the data filesystem's size (a share between nodes, not a quota).
# - The buckets, created when missing; website access (anonymous GET and
#   HEAD on the web endpoint) on the named bucket and denied on the others.
# - The API's key, imported with the id and secret of the podman secrets
#   <prefix>-api-key and <prefix>-api-secret: read and write on these
#   buckets, owner denied (an owner could turn website access off). A key id
#   once used can never be imported again on the same store (Garage answers
#   409 KeyAlreadyExists, even after a delete), so 409 means "imported
#   before"; a store whose metadata was wiped has forgotten the id, and the
#   same secrets import again.
garage_provision() {
  local store=$1 prefix=$2 website=$3
  shift 3
  local attempt=0 out code id b bid kid ksec perms
  until garage "$store" node id -q >/dev/null 2>&1; do
    attempt=$((attempt + 1))
    [ "$attempt" -lt 120 ] || { log "$store did not answer its CLI in 120 s"; return 1; }
    sleep 1
  done

  out=$(garage_admin "$store" "$prefix" GET /v2/GetClusterLayout) || return 1
  code=$(admin_status "$out")
  [ "$code" = 200 ] || { log "$store: GetClusterLayout answered $code"; return 1; }
  # Every step returns its own failure: this function runs under `timed`
  # (`"$@" || rc=$?`), where bash does not apply errexit inside it.
  if [ "$(admin_body "$out" | jq -r .version)" = 0 ]; then
    id=$(garage "$store" node id -q) || return 1
    id=${id%%@*}
    garage "$store" layout assign -z dc1 -c "$(df -BG --output=size "$DATA_ROOT" | tail -n 1 | tr -d ' ')" "$id" >/dev/null || return 1
    garage "$store" layout apply --version 1 >/dev/null || return 1
    log "$store: layout applied"
  fi

  for b in "$@"; do
    if ! garage "$store" bucket info "$b" >/dev/null 2>&1; then
      garage "$store" bucket create "$b" >/dev/null || { log "$store: bucket create $b failed"; return 1; }
      log "$store: bucket $b created"
    fi
    if [ "$b" = "$website" ]; then
      garage "$store" bucket website --allow "$b" >/dev/null || { log "$store: website access on $b failed"; return 1; }
    else
      garage "$store" bucket website --deny "$b" >/dev/null || { log "$store: website denial on $b failed"; return 1; }
    fi
  done

  kid=$(secret_value "$prefix-api-key") || return 1
  ksec=$(secret_value "$prefix-api-secret") || return 1
  out=$(garage_admin "$store" "$prefix" POST /v2/ImportKey \
    "{\"accessKeyId\":\"$kid\",\"secretAccessKey\":\"$ksec\",\"name\":\"cogra-api\"}") || return 1
  case $(admin_status "$out") in
    200) log "$store: the API's key imported" ;;
    409) ;;
    *) log "$store: ImportKey answered $(admin_status "$out")"; return 1 ;;
  esac
  for b in "$@"; do
    out=$(garage_admin "$store" "$prefix" GET "/v2/GetBucketInfo?globalAlias=$b") || return 1
    [ "$(admin_status "$out")" = 200 ] || { log "$store: GetBucketInfo $b answered $(admin_status "$out")"; return 1; }
    bid=$(admin_body "$out" | jq -r .id)
    for perms in '"read":true,"write":true' '"owner":true'; do
      out=$(garage_admin "$store" "$prefix" POST \
        "/v2/$([ "$perms" = '"owner":true' ] && echo Deny || echo Allow)BucketKey" \
        "{\"bucketId\":\"$bid\",\"accessKeyId\":\"$kid\",\"permissions\":{$perms}}") || return 1
      [ "$(admin_status "$out")" = 200 ] || { log "$store: bucket key grant on $b answered $(admin_status "$out")"; return 1; }
    done
  done

  garage "$store" health >/dev/null || { log "$store: not healthy after provisioning"; return 1; }
  log "$store: ready ($*)"
}

# The pinned rclone image (backup.env), the client of every bucket copy.
# One remote, `s`, from the environment (rclone's RCLONE_CONFIG_<REMOTE>_
# variables), its key from the store's own API key secrets: read and
# write on exactly the store's buckets, nothing more.
#   rclone_run <secret prefix> <network> <store alias> [podman args...] -- <rclone args...>
rclone_run() {
  local prefix=$1 network=$2 alias=$3
  shift 3
  local args=()
  while [ $# -gt 0 ] && [ "$1" != -- ]; do args+=("$1"); shift; done
  shift
  load_env backup.env
  : "${RCLONE_IMAGE:?}"
  podman run --rm --pull=never "${HELPER[@]}" --network "$network" \
    --secret "$prefix-api-key,type=env,target=RCLONE_CONFIG_S_ACCESS_KEY_ID" \
    --secret "$prefix-api-secret,type=env,target=RCLONE_CONFIG_S_SECRET_ACCESS_KEY" \
    -e RCLONE_CONFIG_S_TYPE=s3 -e RCLONE_CONFIG_S_PROVIDER=Other \
    -e "RCLONE_CONFIG_S_ENDPOINT=http://$alias:3900" -e RCLONE_CONFIG_S_REGION=us-east-1 \
    -e RCLONE_CONFIG_S_FORCE_PATH_STYLE=true -e RCLONE_CONFIG=/dev/null \
    "${args[@]}" "$RCLONE_IMAGE" "$@"
}

# Mirrors one bucket between a store and a host directory (rclone sync:
# the destination ends equal to the source, extra files removed).
# --metadata carries each object's Content-Type and Cache-Control both
# ways: into the files' extended attributes on the way out (restic keeps
# them), back onto the objects on the way in; without it a restored
# object loses its Cache-Control (rclone docs, "Metadata").
# --s3-no-check-bucket: the bucket exists (provisioning made it), and the
# API's key may not create one.
#   mirror_bucket <secret prefix> <bucket> <host dir> pull|push <network> <store alias>
mirror_bucket() {
  local prefix=$1 bucket=$2 dir=$3 direction=$4 network=$5 alias=$6
  mkdir -p "$dir/$bucket"
  to_mapped_root "$dir"
  local from="s:$bucket" to="/data/$bucket"
  if [ "$direction" = push ]; then from="/data/$bucket"; to="s:$bucket"; fi
  rclone_run "$prefix" "$network" "$alias" -v "$dir:/data:z" -- \
    sync --metadata --s3-no-check-bucket --quiet "$from" "$to"
}

# The databases a production restore made beside the live one and that are
# still there (restore.sh), one a line with its size: what a cut-off one
# loaded (_restore_new), and every database one replaced (_replaced_<time>).
restore_databases() {
  # shellcheck disable=SC2016
  podman exec -i "$(ctr postgres)" sh -c 'exec psql -XqtA -F " " -v ON_ERROR_STOP=1 \
    -v live="$POSTGRES_DB" -U "$POSTGRES_USER" -d postgres' <<'SQL'
SELECT datname, pg_size_pretty(pg_database_size(datname))
  FROM pg_database
 WHERE starts_with(datname, :'live' || '_restore_') OR starts_with(datname, :'live' || '_replaced_')
 ORDER BY datname;
SQL
}

# The three system actors the genesis bootstrap creates (the same test the
# bootstrap's own gate makes, crates/postgres-store/src/genesis.rs): 3 once
# the instance is bootstrapped. Used by backup.sh, deploy.sh and secret.sh.
genesis_actors() {
  local table
  # shellcheck disable=SC2016
  table=$(podman exec "$(ctr postgres)" sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT to_regclass('"'"'actors'"'"') IS NOT NULL"') \
    || return 1
  case $table in
    f) echo 0; return 0 ;;
    t) ;;
    *) return 1 ;;
  esac
  # shellcheck disable=SC2016
  podman exec "$(ctr postgres)" sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM actors WHERE kind = '"'"'system'"'"' AND handle IN ('"'"'publisher'"'"', '"'"'moderator'"'"', '"'"'treasury'"'"')"'
}
