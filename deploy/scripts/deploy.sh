#!/bin/bash
# deploy.sh [--no-backup] HASH                 deploy the images built at HASH
# deploy.sh --rollback-to HASH [--restore SNAPSHOT]
#
# (deployment.md "Deploy", "Rollback".) For the instance this copy belongs
# to (/usr/local/libexec/cogra/<instance>/). The images must already be loaded
# on the host as localhost/cogra-{api,web,ranker}:HASH. A deploy is:
#
#   1. refuse if the database is ahead of HASH's migrations;
#   2. stop web, ranker and API: the window starts;
#   3. take the pre-deploy backup pair with the API stopped; with no backup
#      target this stops loudly, unless --no-backup says to go on without a
#      restore point (logged in deploys.log);
#   4. retag HASH as :deployed-<instance>: the units name only that tag,
#      and no other instance's tag moves;
#   5. start the API, which applies pending migrations before it is
#      healthy, and check _sqlx_migrations against the image's migrations;
#   6. start ranker, web and proxy, then smoke through the proxy on the
#      instance's own address: health, then release posture.
#
# Migrations are forward-only: rolling back across one is a restore of the
# pre-deploy pair (--restore), never a down-migration. The release-registry
# row is published by hand after this, once the new web build serves
# (deployment.md "Release publish").
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"
lock_instance

usage() { die "usage: deploy.sh [--no-backup] HASH | deploy.sh --rollback-to HASH [--restore SNAPSHOT]"; }
rollback=no
no_backup=no
restore_snapshot=
hash=
while [ $# -gt 0 ]; do
  case $1 in
    --no-backup) no_backup=yes; shift ;;
    --rollback-to) rollback=yes; hash=${2:-}; shift 2 || usage ;;
    --restore) restore_snapshot=${2:?--restore needs a snapshot id}; shift 2 ;;
    -*) usage ;;
    *) [ -z "$hash" ] || usage; hash=$1; shift ;;
  esac
done
[ -n "$hash" ] || usage
if [ -n "$restore_snapshot" ] && [ "$rollback" = no ]; then usage; fi
mkdir -p "$COGRA_STATE"
total_start=$SECONDS

components=(api web ranker)
for c in "${components[@]}"; do
  podman image exists "localhost/cogra-$c:$hash" \
    || die "localhost/cogra-$c:$hash is not loaded (podman load it first)"
done

backup=yes
if [ "$rollback" = no ] && ! backup_configured; then
  if [ "$no_backup" = yes ]; then
    backup=no
    log "WARNING: NO BACKUP TARGET IS CONFIGURED for $COGRA_INSTANCE ($COGRA_ETC/backup.env, secret $P-restic-password)."
    log "WARNING: deploying WITHOUT a pre-deploy restore point, as --no-backup says. A migration in $hash cannot be rolled back."
  else
    die "no backup target is configured for $COGRA_INSTANCE ($COGRA_ETC/backup.env, secret $P-restic-password): this deploy would have no restore point. Configure one, or say so: deploy.sh --no-backup $hash"
  fi
elif [ "$no_backup" = yes ]; then
  backup=no
  log "WARNING: a backup target exists, and --no-backup skips the pre-deploy pair anyway."
fi

previous=$(revision_of "$(deployed_image api)" || true)
log "deploying $hash (previous: ${previous:-none}, rollback: $rollback, backup: $backup)"

# Both counts fail rather than answer 0: an unreadable count must stop the
# deploy, never make a database that is ahead look empty.
migrations_in() {
  # shellcheck disable=SC2016
  podman run --rm --pull=never "${HELPER[@]}" --network none --entrypoint /bin/sh "$1" \
    -c 'set -- /usr/share/cogra/migrations/*.sql; [ -e "$1" ] && echo "$#"'
}
# 0 on a fresh database, before the first API start created the table
# (a query naming a missing table fails at parse time, so it is asked first).
migrations_applied() {
  local table count
  # shellcheck disable=SC2016
  table=$(podman exec "$(ctr postgres)" sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT to_regclass('"'"'_sqlx_migrations'"'"') IS NOT NULL"') \
    || return 1
  case $table in
    f) echo 0; return 0 ;;
    t) ;;
    *) return 1 ;;
  esac
  # shellcheck disable=SC2016
  count=$(podman exec "$(ctr postgres)" sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM _sqlx_migrations WHERE success"') \
    || return 1
  case $count in
    ''|*[!0-9]*) return 1 ;;
  esac
  echo "$count"
}

# The three system actors the genesis bootstrap creates (the same test the
# bootstrap's own gate makes, crates/postgres-store/src/genesis.rs).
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

timed "postgres up" systemctl start "$(unit postgres)"
# The API's first start on a database without genesis makes it one the
# bootstrap can no longer use (its epoch clock runs at once), so the
# bootstrap comes first. A restore brings its own genesis.
if [ -z "$restore_snapshot" ]; then
  actors=$(genesis_actors) || die "cannot read the actors table from $(ctr postgres)"
  [ "$actors" -eq 3 ] \
    || die "$COGRA_INSTANCE is not bootstrapped ($actors of 3 system actors): run $COGRA_LIB/bootstrap.sh $hash first (over ssh -t), then this deploy. Starting the API before the bootstrap would leave a database the bootstrap can no longer use."
fi
expected=$(migrations_in "localhost/cogra-api:$hash") || die "cannot count the migrations localhost/cogra-api:$hash carries"
# A database ahead of the image refuses the binary at start (sqlx finds an
# applied migration it does not carry), so that case stops here, before
# anything is touched, unless the rollback restores the matching pair.
if [ -z "$restore_snapshot" ]; then
  applied=$(migrations_applied) \
    || die "cannot read _sqlx_migrations from $(ctr postgres): without it the check for a database ahead of $hash cannot run, so nothing is touched"
  if [ "$applied" -gt "$expected" ]; then
    die "the database has $applied migrations applied and $hash carries $expected: rolling back across a migration needs --restore <pre-deploy snapshot> (see $COGRA_STATE/deploys.log)"
  fi
fi

# From the stop on (armed before it, so a stop that fails part way is
# covered) a failure leaves the instance stopped. Before the switch of
# tags nothing has changed, so the instance starts again on what it ran;
# after a restore it stays stopped on the restored data; after the switch,
# the way back is a rollback, printed in full.
switched=no
restored=no
snapshot=
on_exit() {
  local rc=$?
  [ "$rc" -eq 0 ] && return
  if [ -n "$restore_snapshot" ] && [ "$restored" = no ] && [ "$switched" = no ]; then
    log "the restore of $restore_snapshot failed; $COGRA_INSTANCE stays stopped, its data possibly half restored: run the same command again"
  elif [ "$restored" = yes ] && [ "$switched" = no ]; then
    log "the data is restored from $restore_snapshot, but the switch to $hash did not happen; $COGRA_INSTANCE stays stopped: finish with $COGRA_LIB/deploy.sh --rollback-to $hash (without --restore)"
  elif [ "$switched" = no ]; then
    log "the deploy failed before the switch to $hash: starting $COGRA_INSTANCE again on its previous images"
    systemctl start "$(unit api)" "$(unit ranker)" "$(unit web)" "$(unit proxy)" \
      || log "ERROR: $COGRA_INSTANCE did not start again; see systemctl status $(unit api)"
  else
    log "the deploy failed after the switch to $hash; $COGRA_INSTANCE may be down. The way back:"
    if [ -n "$previous" ]; then
      log "  $COGRA_LIB/deploy.sh --rollback-to ${previous:0:12}${snapshot:+ --restore $snapshot}"
      log "  (--restore only if $hash applied a migration; see $COGRA_STATE/deploys.log)"
    else
      log "  none: $hash was the instance's first deploy; fix the cause and run deploy.sh again"
    fi
  fi
}
trap on_exit EXIT
timed "stop" systemctl stop "$(unit web)" "$(unit ranker)" "$(unit api)"

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
if [ "$rollback" = no ] && [ "$backup" = yes ]; then
  snapshot=$(timed "pre-deploy backup pair" "$COGRA_LIB/backup.sh" --tag pre-deploy) \
    || die "the pre-deploy backup pair failed: no restore point, so no switch"
  [ -n "$snapshot" ] || die "the pre-deploy backup pair named no snapshot: no restore point, so no switch"
  printf '%s deploy %s previous=%s snapshot=%s\n' "$(now)" "$hash" "${previous:-none}" "$snapshot" >>"$COGRA_STATE/deploys.log"
  log "pre-deploy pair: $snapshot, the restore point if this deploy migrates and must roll back"
elif [ "$rollback" = no ]; then
  printf '%s deploy %s previous=%s snapshot=NONE(--no-backup)\n' "$(now)" "$hash" "${previous:-none}" >>"$COGRA_STATE/deploys.log"
elif [ -n "$restore_snapshot" ]; then
  timed "restore of $restore_snapshot" "$COGRA_LIB/restore.sh" production "$restore_snapshot" --overwrite-production
  restored=yes
  printf '%s rollback %s restored=%s\n' "$(now)" "$hash" "$restore_snapshot" >>"$COGRA_STATE/deploys.log"
else
  printf '%s rollback %s\n' "$(now)" "$hash" >>"$COGRA_STATE/deploys.log"
fi

switched=yes
for c in "${components[@]}"; do
  podman tag "localhost/cogra-$c:$hash" "$(deployed_image "$c")"
done

# Notify=healthy: the start returns once the API is healthy, migrations
# included.
timed "api start (migrations)" systemctl start "$(unit api)"
applied=$(migrations_applied) || die "cannot read _sqlx_migrations after the API's start"
log "migrations: image carries $expected, database has $applied applied"
[ "$applied" -eq "$expected" ] || die "the database has $applied migrations applied, the image carries $expected"
timed "ranker, web and proxy start" systemctl start "$(unit ranker)" "$(unit web)" "$(unit proxy)"

# The smoke goes to the instance's own address whatever DNS says, so it
# tests this instance's proxy. Under TLS=internal it trusts Caddy's own CA.
curl_args=(-sS --max-time 20 --resolve "$COGRA_DOMAIN:443:[$LISTEN_ADDR]")
if [ "$TLS" = internal ]; then
  curl_args+=(--cacert "$COGRA_DATA/caddy-data/caddy/pki/authorities/local/root.crt")
fi
gql() {
  curl "${curl_args[@]}" "https://$COGRA_DOMAIN/graphql" -H 'Content-Type: application/json' --data "$1"
}
# Smoke, health: end to end through the proxy. The proxy may still be
# getting its certificate: a minute of retries.
health=
for _ in $(seq 1 30); do
  health=$(gql '{"query":"{ health { backendVersion postgresConnected mirrorEpoch } }"}' 2>/dev/null) && break
  sleep 2
done
log "smoke, health: $health"
case $health in
  *'"postgresConnected":true'*) ;;
  *) die "smoke, health failed: the API does not report its database through the proxy" ;;
esac
# Smoke, release posture.
status=$(curl "${curl_args[@]}" -o /dev/null -w '%{http_code}' "https://$COGRA_DOMAIN/playground")
[ "$status" = 404 ] || die "smoke, release posture failed: /playground answered $status, not 404"
intro=$(gql '{"query":"{ __schema { queryType { name } } }"}')
case $intro in
  *'"queryType":{"name"'*) die "smoke, release posture failed: introspection answered" ;;
esac

log "deployed $hash in $((SECONDS - total_start)) s"
if [ "$rollback" = no ]; then
  log "next, once the web build serves: podman exec -i $(ctr api) release publish --component web --version <v> --notes-file /dev/stdin < notes.txt"
fi
