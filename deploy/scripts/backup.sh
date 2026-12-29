#!/bin/bash
# backup.sh [--tag TAG]: one backup pair of this instance: the database,
# then the media, into its restic repository (deployment.md "Backups"): the
# store on the server itself, unless backup.env names another.
#
# THE ORDER IS THE PAIRING. Objects are written before the row that points
# at them (architecture.md "Infrastructure"), so a dump taken FIRST only
# references objects that already exist when the media copy starts after
# it. The nightly pair therefore needs no downtime; the pre-deploy pair is
# taken with the API stopped anyway (deploy.sh).
#
# The whole database is dumped, the stand-in's l1_* tables included: on
# the stand-in they are the published sequence's only copy, and they hold
# the host seal seed: every dump is secret-bearing, and restic encrypts it.
#
# Run nightly by cogra-<instance>-backup.timer (tag `nightly`, never enabled
# until a target exists) and by deploy.sh before every deploy (tag
# `pre-deploy`). Prints the snapshot id on stdout. Refuses when no backup
# target is configured (a backup that goes nowhere is no backup) and while
# the instance has no genesis.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"
lock_instance

tag=manual
init=no
while [ $# -gt 0 ]; do
  case $1 in
    --tag) tag=${2:?--tag needs a value}; shift 2 ;;
    --init) init=yes; shift ;;
    *) die "usage: backup.sh [--tag TAG] | backup.sh --init" ;;
  esac
done

backup_configured || die "no backup target is configured for $COGRA_INSTANCE: set RESTIC_REPOSITORY in $COGRA_ETC/backup.env and create the secret with secret.sh restic-password"
require_store
if [ "$init" = yes ]; then
  # Once per repository, before the first pair.
  timed "restic init" restic_run -- init
  exit 0
fi
load_env backup.env
load_env buckets.env
# Before the pair, not after it: restic would refuse a missing or malformed
# rule only once the copy is made, and nothing would ever be removed.
for v in BACKUP_KEEP_ALL_WITHIN BACKUP_KEEP_DAILY_WITHIN; do
  [[ ${!v:-} =~ ^([0-9]+[ymdh])+$ ]] \
    || die "$COGRA_ETC/backup.env sets no valid $v (a restic duration such as 30d): take the retention lines from deploy/env/backup.env.example; no backup was taken"
done
# A backup of an empty instance would be the newest snapshot, and retention
# counts back from it: it would remove the spare such an instance is to come
# back from. deploy.sh's test; --init, which makes no snapshot, is before it.
actors=$(genesis_actors) || die "cannot read the actors table from $(ctr postgres); no backup was taken"
[ "$actors" = 3 ] \
  || die "$COGRA_INSTANCE has no genesis ($actors of 3 system actors): a backup of an empty instance would be the newest snapshot, and retention would count back from it; an instance that comes back from a spare is restored first (deployment.md \"Back from a spare\"); no backup was taken"

umask 077
mkdir -p "$BACKUP_STAGING/db" "$BACKUP_STAGING/media" "$BACKUP_STAGING/held"
# The mirror and restic containers run as the account's mapped root.
to_mapped_root "$BACKUP_STAGING"
total_start=$SECONDS
revision=$(revision_of "$(deployed_image api)" || true)
revision=${revision:-unknown}

# 1. The database, first. Custom format: pg_restore restores it selectively.
dump_db() {
  # Each step returns its own failure: under `timed` bash does not apply
  # errexit inside this function, and a failed dump must never be kept.
  podman exec "$(ctr postgres)" sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
    >"$BACKUP_STAGING/db/cogra.dump.partial" \
    || { rm -f "$BACKUP_STAGING/db/cogra.dump.partial"; return 1; }
  mv "$BACKUP_STAGING/db/cogra.dump.partial" "$BACKUP_STAGING/db/cogra.dump" || return 1
  to_mapped_root "$BACKUP_STAGING/db/cogra.dump" || return 1
}
timed "database dump" dump_db

# 2. The media, after: an S3-level mirror, restorable into any S3 store,
#    each object's Content-Type and Cache-Control kept in its file's
#    extended attributes (lib.sh mirror_bucket), which restic stores.
net=$P-internal
timed "live bucket mirror" mirror_bucket "$P-media" "$MEDIA_BUCKET" "$BACKUP_STAGING/media" pull "$net" cogra-media
timed "carried bucket mirror" mirror_bucket "$P-media" "$MEDIA_CARRIED_BUCKET" "$BACKUP_STAGING/media" pull "$net" cogra-media
timed "held bucket mirror" mirror_bucket "$P-held" "$MEDIA_HELD_BUCKET" "$BACKUP_STAGING/held" pull "$net" cogra-media-held

# 3. Into the repository, encrypted, tagged with the deployed revision: the pair's
#    stamp, as the dev ritual stamps a dump with its commit. The staging
#    directory is /backup inside the restic container.
snapshot_file=$(mktemp)
trap 'rm -f "$snapshot_file"' EXIT
send() {
  restic_run -v "$BACKUP_STAGING:/backup:ro,z" -- \
    backup --quiet --json --host "$P" --tag "$P" --tag "$tag" --tag "rev:$revision" /backup \
    | grep -o '"snapshot_id":"[0-9a-f]*"' | cut -d'"' -f4 >"$snapshot_file"
}
timed "restic backup" send
snapshot=$(cat "$snapshot_file")
[ -n "$snapshot" ] || die "restic reported no snapshot id"

# 4. Retention (D-6), within this instance's own snapshots only: another
#    instance sharing the repository is another host and tag. A snapshot
#    stays if either rule keeps it (restic, "Removing backup snapshots").
#    Both windows are durations before the latest snapshot, so nights
#    without a backup keep no older ones; --keep-daily would count only the
#    days that have one. --max-unused 0: by default prune leaves up to 5%
#    of the repository as data no snapshot refers to, erased content among it.
timed "restic forget" restic_run -- forget --quiet --host "$P" --tag "$P" \
  --keep-within "$BACKUP_KEEP_ALL_WITHIN" --keep-within-daily "$BACKUP_KEEP_DAILY_WITHIN" \
  --prune --max-unused 0

# A production restore leaves the database it replaced, and a cut-off one
# what it had loaded: whole copies of everyone's data. Nothing removes one
# unasked, so the nightly run says that it is there; not the pre-deploy
# one, which must not wait for the alert's post.
left=$(restore_databases) || left="(the list of databases could not be read)"
if [ -n "$left" ]; then
  log "beside the live database: ${left//$'\n'/, }; see deployment.md \"Rollback\""
  if [ "$tag" = nightly ]; then
    "$COGRA_LIB/alert.sh" --once restore-databases 20 "CoGra $COGRA_INSTANCE: a restore's database is still there on $(hostname)" \
      "Beside the live database: ${left//$'\n'/, }. When it is no longer needed: sudo $COGRA_LIB/restore.sh clean" \
      || log "the alert was not sent"
  fi
fi

log "backup pair $snapshot (tag $tag, rev $revision) took $((SECONDS - total_start)) s"
echo "$snapshot"
