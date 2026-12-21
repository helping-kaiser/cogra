#!/bin/bash
# restore.sh drill [SNAPSHOT]
# restore.sh production SNAPSHOT --overwrite-production
#
# For the instance this copy belongs to.
# drill       (deployment.md "Restore drill") restores a snapshot into
#             a scratch Postgres, a scratch media store and a scratch API on
#             a scratch internal network, runs read-only checks, and tears
#             everything down. The instance's units are never touched. A
#             backup whose drill was never run counts as no backup.
# production  replaces the instance's live database and media with a
#             snapshot: the rollback across a migration and the disaster
#             restore. It stops the API, web and ranker, and leaves them
#             stopped; deploy.sh or systemctl starts them on the image that
#             matches the data.
# Every scratch container runs under the instance's id map, named
# cogra-<instance>-drill-*, so two instances' drills never meet.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"
lock_instance

usage() { die "usage: restore.sh drill [SNAPSHOT] | restore.sh production SNAPSHOT --overwrite-production"; }
mode=${1:-}
snapshot=${2:-latest}
case $mode in
  drill) ;;
  production)
    if [ -z "${2:-}" ] || [ "${3:-}" != --overwrite-production ]; then usage; fi
    ;;
  *) usage ;;
esac

backup_configured || die "no backup target is configured for $COGRA_INSTANCE ($COGRA_ETC/backup.env): there is nothing to restore from"
load_env buckets.env
umask 077
total_start=$SECONDS

if [ "$mode" = drill ]; then
  # A drill killed hard (SIGKILL, the OOM killer, a power loss) skips its
  # EXIT trap; its unit's ExecStopPost= and the boot-time cleanup
  # (drill-cleanup.sh) remove what it left, and so does this, before
  # anything else, for a drill run by hand.
  remove_drill_leftovers "an earlier drill's"
  # The drill runs the instance's own images: without its containers it
  # has nothing to run, so it says so before restoring anything.
  for c in "$(ctr postgres)" "$(ctr media)"; do
    podman container exists "$c" || die "$c does not exist (is $COGRA_INSTANCE running?): the drill runs its image"
  done
  podman image exists "$(deployed_image api)" || die "$(deployed_image api) does not exist: nothing deployed to drill with"
fi

work=$(mktemp -d "$COGRA_DATA/restore.XXXXXX")
to_mapped_root "$work"
cleanup() {
  if [ "$mode" = drill ]; then
    remove_drill_leftovers
  else
    rm -rf "$work"
  fi
}
trap cleanup EXIT

# The snapshot holds /backup (backup.sh); it lands in $work/backup.
# Only this instance's snapshots: a repository may hold another instance's
# (another restic host), and `latest` alone or a bare id would restore it
# (restic, "Restoring from backup": `latest` takes --host to narrow it).
if [ "$snapshot" = latest ]; then
  select=(latest --host "$P")
else
  owner=$(restic_run -- snapshots --json "$snapshot" | jq -r '.[0].hostname // empty') \
    || die "cannot read snapshot $snapshot"
  [ "$owner" = "$P" ] || die "snapshot $snapshot belongs to ${owner:-no known host}, not $P: refusing to restore another instance's data into $COGRA_INSTANCE"
  select=("$snapshot")
fi
if [ "$mode" = drill ]; then
  # Room first: the drill puts the snapshot, a second copy of its media
  # (the scratch store) and the scratch database on the instance's own
  # data filesystem, beside the live database and stores. restic's
  # `stats --mode restore-size` is the size a restore writes (restic docs,
  # "Getting information about repository data"). The scratch database
  # holds the snapshot's rows, which are at most the live database's
  # (a fresh restore carries no dead rows), plus the WAL the restore
  # writes, at most as much again: twice the live database's directory.
  # The margin (default 1 GiB, COGRA_DRILL_MARGIN in bytes) is the room
  # left for the live instance while the drill runs.
  size=$(restic_run -- stats --json --mode restore-size "${select[@]}" | jq -r .total_size) \
    || die "cannot read the size of snapshot $snapshot"
  [[ $size =~ ^[0-9]+$ ]] || die "restic gave no restore size for snapshot $snapshot"
  # du still totals when a file vanishes under it (the live server
  # recycles WAL), but then exits 1.
  db=$(du -sb "$COGRA_DATA/postgres" 2>/dev/null | cut -f 1 || true)
  [[ $db =~ ^[0-9]+$ ]] || die "cannot read the size of $COGRA_DATA/postgres"
  margin=${COGRA_DRILL_MARGIN:-1073741824}
  [[ $margin =~ ^[0-9]+$ ]] || die "COGRA_DRILL_MARGIN is bytes, not $margin"
  free=$(df -B1 --output=avail "$COGRA_DATA" | tail -n 1 | tr -d ' ')
  need=$((2 * size + 2 * db + margin))
  [ "$free" -ge "$need" ] \
    || die "the drill needs $((need >> 20)) MiB free on $DATA_ROOT (twice the snapshot's $((size >> 20)) MiB, twice the live database's $((db >> 20)) MiB, plus $((margin >> 20)) MiB), it has $((free >> 20)) MiB; nothing was restored"
  log "room: $((free >> 20)) MiB free, $((need >> 20)) MiB needed"
fi
timed "restic restore" restic_run -v "$work:/restore:z" -- restore --quiet "${select[@]}" --target /restore
restored=$work/backup
[ -s "$restored/db/cogra.dump" ] || die "snapshot $snapshot holds no database dump"

if [ "$mode" = production ]; then
  log "stopping $(unit web), $(unit ranker) and $(unit api)"
  systemctl stop "$(unit web)" "$(unit ranker)" "$(unit api)"
  # shellcheck disable=SC2317 # called through timed
  restore_db() {
    # --clean --if-exists drops what the dump recreates: the database ends
    # as the snapshot had it, migrations table included.
    podman exec -i "$(ctr postgres)" sh -c \
      'pg_restore --clean --if-exists --no-owner --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
      <"$restored/db/cogra.dump"
  }
  timed "database restore" restore_db
  # --remove: objects newer than the snapshot are referenced by no
  # restored row, so the stores end exactly as the pair had them.
  net=$P-internal
  timed "live bucket restore" mirror_bucket "$P-media" "$MEDIA_BUCKET" "$restored/media" push "$net" cogra-media
  timed "carried bucket restore" mirror_bucket "$P-media" "$MEDIA_CARRIED_BUCKET" "$restored/media" push "$net" cogra-media
  timed "held bucket restore" mirror_bucket "$P-held" "$MEDIA_HELD_BUCKET" "$restored/held" push "$net" cogra-media-held
  log "$COGRA_INSTANCE restored from $snapshot in $((SECONDS - total_start)) s; its api, web and ranker are stopped"
  exit 0
fi

# ---- drill ----
pg_image=$(image_of "$(ctr postgres)")
media_image=$(image_of "$(ctr media)")
api_image=$(deployed_image api)
run=(podman run --pull=never "${HELPER[@]}" --network "$P-drill")

podman network create --internal "$P-drill" >/dev/null
printf '%s' "$(openssl rand -hex 24)" | podman secret create "$P-drill-pg" - >/dev/null
# The scratch store's secrets, in the live store's forms (secret.sh).
printf '%s' "$(openssl rand -hex 32)" | podman secret create "$P-drill-rpc-secret" - >/dev/null
printf '%s' "$(openssl rand -hex 32)" | podman secret create "$P-drill-admin-token" - >/dev/null
printf 'GK%s' "$(openssl rand -hex 12)" | podman secret create "$P-drill-api-key" - >/dev/null
printf '%s' "$(openssl rand -hex 32)" | podman secret create "$P-drill-api-secret" - >/dev/null
# A release image refuses to start without a session key, so the scratch
# API gets a throwaway one no session ever outlives.
printf '%s' "$(openssl rand -hex 32)" | podman secret create "$P-drill-seed" - >/dev/null

# The scratch database in the work directory, as the live one sits in the
# data root: the image declares /var/lib/postgresql a volume, and unmounted
# it would become an anonymous volume on the root filesystem. 0755 as
# install.sh makes the live one: the entrypoint creates PGDATA below it as
# container root, then runs as its own user, which must pass through.
install -d -m 0755 -o "$MAPPED_UID" -g "$MAPPED_GID" "$work/postgres"
"${run[@]}" -d --name "$P-drill-postgres" \
  --secret "$P-drill-pg,type=env,target=POSTGRES_PASSWORD" \
  -v "$work/postgres:/var/lib/postgresql:z" \
  -e POSTGRES_USER=cogra -e POSTGRES_DB=cogra "$pg_image" >/dev/null
# The scratch store: the live store's image and configuration, its data in
# the work directory; all three buckets on it, no website access.
mkdir -p "$work/store"
to_mapped_root "$work/store"
"${run[@]}" -d --name "$P-drill-media" \
  --secret "$P-drill-rpc-secret,type=mount,target=/run/secrets/rpc-secret,mode=0600" \
  --secret "$P-drill-admin-token,type=mount,target=/run/secrets/admin-token,mode=0600" \
  -v "$COGRA_ETC/garage-media.toml:/etc/garage.toml:ro,z" -v "$work/store:/var/lib/garage:z" \
  "$media_image" >/dev/null

wait_for() {
  local what=$1
  shift
  for _ in $(seq 1 120); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  die "$what did not become ready"
}
wait_for "scratch postgres" podman exec "$P-drill-postgres" pg_isready -h 127.0.0.1 -U cogra
timed "scratch store provisioning" garage_provision "$P-drill-media" "$P-drill" - \
  "$MEDIA_BUCKET" "$MEDIA_CARRIED_BUCKET" "$MEDIA_HELD_BUCKET" || die "the scratch media store did not come up"

restore_drill_db() {
  podman exec -i "$P-drill-postgres" pg_restore --no-owner --exit-on-error -U cogra -d cogra \
    <"$restored/db/cogra.dump"
}
timed "database restore" restore_drill_db
timed "live bucket restore" mirror_bucket "$P-drill" "$MEDIA_BUCKET" "$restored/media" push "$P-drill" "$P-drill-media"
timed "carried bucket restore" mirror_bucket "$P-drill" "$MEDIA_CARRIED_BUCKET" "$restored/media" push "$P-drill" "$P-drill-media"
timed "held bucket restore" mirror_bucket "$P-drill" "$MEDIA_HELD_BUCKET" "$restored/held" push "$P-drill" "$P-drill-media"

# A scratch API on the restored pair: no route from the proxy, no mail, no
# epoch clock, no breach lookups: it only has to come up and answer.
"${run[@]}" -d --name "$P-drill-api" \
  --env-file "$COGRA_ETC/buckets.env" \
  --secret "$P-drill-pg,type=env,target=PGPASSWORD" \
  --secret "$P-drill-api-key,type=env,target=MEDIA_ACCESS_KEY_ID" \
  --secret "$P-drill-api-secret,type=env,target=MEDIA_SECRET_ACCESS_KEY" \
  --secret "$P-drill-seed,type=env,target=SESSION_SIGNING_SEED" \
  -e "DATABASE_URL=postgres://cogra@$P-drill-postgres:5432/cogra" \
  -e "MEDIA_S3_ENDPOINT=http://$P-drill-media:3900" \
  -e MAILER=dev -e BREACH_CHECK=off -e CLIENT_IP_SOURCE=ConnectInfo -e RUST_LOG=info \
  "$api_image" >/dev/null
wait_for "scratch api" podman exec "$P-drill-api" /usr/local/bin/http-health 8080 /health

# Check 1: the API reads the restored database. Named, so a drill killed
# during it leaves nothing nameless.
health=$("${run[@]}" --rm --name "$P-drill-check" "$pg_image" \
  wget -qO- --header 'Content-Type: application/json' \
  --post-data '{"query":"{ health { backendVersion postgresConnected mirrorEpoch } }"}' \
  "http://$P-drill-api:8080/graphql")
log "drill health: $health"
case $health in
  *'"postgresConnected":true'*) ;;
  *) die "the scratch API does not read the restored database" ;;
esac

# Check 2: the rows' media is in the restored store: a sample of live
# objects and every other one, looked up by the key the row names, in one
# listing per bucket (rclone lsf over the keys, --files-from).
missing=0
checked=0
for area in live carried held; do
  case $area in
    live) bucket=$MEDIA_BUCKET; sample="ORDER BY random() LIMIT 20" ;;
    carried) bucket=$MEDIA_CARRIED_BUCKET; sample= ;;
    held) bucket=$MEDIA_HELD_BUCKET; sample= ;;
  esac
  podman exec "$P-drill-postgres" psql -U cogra -d cogra -tA -c \
    "SELECT storage_key FROM media_attachments WHERE area = '$area' $sample" | sed '/^$/d' >"$work/want-$area"
  [ -s "$work/want-$area" ] || continue
  # The list is read inside the rclone container, as the mapped root.
  to_mapped_root "$work/want-$area"
  rclone_run "$P-drill" "$P-drill" "$P-drill-media" -v "$work:/work:z" -- \
    lsf --files-only --files-from-raw "/work/want-$area" "s:$bucket" >"$work/have-$area.raw" \
    || die "cannot list the restored $bucket"
  sort "$work/have-$area.raw" >"$work/have-$area"
  n=$(wc -l <"$work/want-$area")
  checked=$((checked + n))
  while read -r key; do
    missing=$((missing + 1))
    log "missing object: $bucket/$key"
  done < <(sort "$work/want-$area" | comm -23 - "$work/have-$area")
done
log "drill media: $checked objects checked, $missing missing"
[ "$missing" -eq 0 ] || die "the restored store is missing objects its rows name"

log "restore drill of $snapshot passed in $((SECONDS - total_start)) s"
