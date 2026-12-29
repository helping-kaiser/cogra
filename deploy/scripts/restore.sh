#!/bin/bash
# restore.sh drill [SNAPSHOT]
# restore.sh production SNAPSHOT --overwrite-production [COMMIT]
# restore.sh changes
# restore.sh clean
#
# For the instance this copy belongs to.
# drill       (deployment.md "Restore drill") restores a snapshot into
#             a scratch Postgres, a scratch media store and a scratch API on
#             a scratch internal network, runs read-only checks, and tears
#             everything down. The instance's units are never touched. A
#             backup whose drill was never run counts as no backup.
# production  replaces the instance's live database and media with a
#             snapshot: the rollback across a migration and the disaster
#             restore. Web, ranker and API are stopped before anything is
#             loaded, so nothing is written that the operator does not know
#             of. The dump goes into a side database, which is exchanged
#             with the live one once it has loaded. The three are left
#             stopped: a restored database carries out its due deletion
#             requests as soon as the API starts, so the operator
#             checks first what happened since the snapshot. The last line
#             says how to start it: on COMMIT's images (deploy.sh names it),
#             without COMMIT on the deployed ones. deploy.sh takes no
#             other commit unasked, and none until a restore cut off after
#             the exchange was repeated to its end. The replaced database is
#             kept beside the restored one: it alone knows what happened
#             since the snapshot.
# changes     lists that again, from every replaced database still there:
#             what CoGra did, and what account holders did themselves.
# clean       drops the replaced databases and what a cut-off restore left,
#             and changes nothing else. The operator's step once the
#             instance is started and the deletions are done again.
# Every scratch container runs under the instance's id map, named
# cogra-<instance>-drill-*, so two instances' drills never meet.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"
lock_instance

usage() { die "usage: restore.sh drill [SNAPSHOT] | restore.sh production SNAPSHOT --overwrite-production [COMMIT] | restore.sh changes | restore.sh clean"; }
mode=${1:-}
snapshot=${2:-latest}
case $mode in
  drill|changes|clean) ;;
  production)
    if [ -z "${2:-}" ] || [ "${3:-}" != --overwrite-production ]; then usage; fi
    ;;
  *) usage ;;
esac

case $mode in changes|clean) true ;; *) backup_configured ;; esac || die "no backup target is configured for $COGRA_INSTANCE ($COGRA_ETC/backup.env): there is nothing to restore from"
load_env buckets.env
umask 077
total_start=$SECONDS

# A drill or restore killed hard (SIGKILL, the OOM killer, a power loss)
# skips its EXIT trap; the drill's ExecStopPost= and the boot-time cleanup
# (drill-cleanup.sh) remove what it left, and so does this, before
# anything else, for a run by hand.
remove_drill_leftovers "an earlier run's"

# ---- the databases of a production restore ----
# The dump is loaded into <database>_restore_new, beside the live one. The
# exchange renames the live one to <database>_replaced_<UTC time>, a name of
# its own for every restore, so no restore can take an earlier one's away.
# Its comment holds the moment the snapshot's dump began and the snapshot.
stamp=$(date -u +%Y%m%d%H%M%S)
since=
#
# SQL on standard input, which may name the three as the psql variables
# live, side and old. In the server's `postgres` database, or the one
# named: a session cannot rename or drop the database it is connected to
# (PostgreSQL docs, ALTER DATABASE, DROP DATABASE).
#   db_admin [database]
db_admin() {
  # shellcheck disable=SC2016
  podman exec -i -e "IN_DB=${1:-postgres}" -e "STAMP=$stamp" -e "SINCE=$since" -e "SNAPSHOT=$snapshot" \
    "$(ctr postgres)" sh -c 'exec psql -XqtA -v ON_ERROR_STOP=1 \
    -v live="$POSTGRES_DB" -v side="${POSTGRES_DB}_restore_new" -v old="${POSTGRES_DB}_replaced_$STAMP" \
    -v since="$SINCE" -v snapshot="$SNAPSHOT" -U "$POSTGRES_USER" -d "$IN_DB"'
}
# Each drops nothing while there is no live database: then what is left
# could be the only copy. WITH (FORCE) ends the connections a killed run's
# pg_restore may still hold (PostgreSQL docs, DROP DATABASE).
drop_side() {
  db_admin <<'SQL'
SELECT format('DROP DATABASE %I WITH (FORCE)', s.datname)
  FROM pg_database s, pg_database l WHERE s.datname = :'side' AND l.datname = :'live'
\gexec
SQL
}
drop_replaced() {
  db_admin <<'SQL'
SELECT format('DROP DATABASE %I WITH (FORCE)', o.datname)
  FROM pg_database o, pg_database l
 WHERE starts_with(o.datname, :'live' || '_replaced_') AND l.datname = :'live'
\gexec
SQL
}

# What happened since the snapshot, read from every replaced database: ids
# only, as the operator's commands take them. A table or column the
# replaced release did not have yet recorded nothing. What the rows date is
# taken from a minute before the dump's moment on: a transaction open when
# the dump began carries an earlier time, and what is listed twice is only
# seen to be done already.
# What holders did is found by comparing the two databases: the API sweeps a
# cancelled request away after a week, an applicant's own deletion leaves no
# row at all, and what matters is what the restored database does not know.
# So a holder's act that is done again after the start leaves the list, and
# so does a freeze or hold ended again: the two lists of those name the
# freezes that stand in the restored database and are over in the replaced
# one. Where another freeze followed, the lists of what was set name it;
# those leave out every freeze the restored database knows.
KINDS=(
  "accounts CoGra deleted"
  "posts and comments CoGra removed"
  "legal holds set"
  "ordinary freezes set"
  "ordinary freezes ended"
  "legal holds lifted"
  "deletion requests cancelled"
  "accounts deleted at their holder's request"
  "deletion requests holders made or confirmed, not carried out yet"
  "posts and comments their author removed"
)
#
# A database made after the snapshot is not the one the snapshot was taken
# from: an instance installed anew after its server was lost. It knows
# nothing of what happened since, and its list would be false: `none` for
# what it cannot know, and what it lacks as cancelled or deleted. So none
# is printed. The sign is exact: the first migration's row carries the moment it
# was applied, a dump carries the row along, and no snapshot of a database
# is older than that. A database never migrated is new as well; there is
# nothing in it to read, which `changes` answers with its exit code.
made_since() {
  db_admin "$1" <<'SQL'
SELECT to_regclass('_sqlx_migrations') IS NULL AS never_migrated
\gset
\if :never_migrated
SELECT 'never migrated';
\else
SELECT 'yes' FROM _sqlx_migrations HAVING coalesce(min(installed_on), 'infinity') > :'since'::timestamptz + interval '1 second';
\endif
SQL
}
changes() {
  local kept db note live new restored found of i rc=0
  kept=$(db_admin <<<"SELECT datname, coalesce(shobj_description(oid, 'pg_database'), '') FROM pg_database
    WHERE starts_with(datname, :'live' || '_replaced_') ORDER BY datname") || return 1
  if [ -z "$kept" ]; then
    log "no replaced database is kept: nothing to read the changes from"
    return 0
  fi
  live=$(db_admin <<<"SELECT :'live'") || return 1
  while IFS='|' read -r db note; do
    since=${note%% *}
    new=
    if [ -n "$since" ]; then new=$(made_since "$db") || new=; fi
    if [ -n "$new" ]; then
      log "WARNING: $db was made after the snapshot ${note#* } (its dump began $since): it does not know what happened since, and nobody can tell from here. Go by the operator's own record (deployment.md \"Rollback\")"
      log "no list from $db: it would be false, because that database never held what the snapshot holds"
      [ "$new" = yes ] || rc=1
      continue
    fi
    if [ -z "$since" ] || ! restored=$(db_admin "$live" <<'SQL'
SELECT to_regclass('auth_account_freezes') IS NOT NULL AS has_freezes
\gset
\set freezes '''{}''::jsonb'
\if :has_freezes
\set freezes '(SELECT coalesce(jsonb_object_agg(id, ended_at IS NULL), ''{}'') FROM auth_account_freezes)'
\endif
SELECT jsonb_build_object(
  'freezes', :freezes,
  'requests', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'user_id', user_id, 'scheduled_for', scheduled_for,
                 'content', include_content, 'confirmed', confirmed_at IS NOT NULL,
                 'open', cancelled_at IS NULL AND superseded_at IS NULL AND executed_at IS NULL)), '[]')
     FROM auth_account_deletions WHERE requested_at < :'since'::timestamptz + interval '1 minute'),
  'applicants', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', actor_id, 'verified', email_verified_at IS NOT NULL)), '[]')
     FROM user_credentials
    WHERE account_state = 'applicant' AND created_at < :'since'::timestamptz + interval '1 minute'),
  'removed', (SELECT coalesce(jsonb_agg(kind || version_id), '[]')
     FROM (SELECT 'post' AS kind, version_id, redaction_reason, created_at FROM post_versions
           UNION ALL SELECT 'comment', version_id, redaction_reason, created_at FROM comment_versions) v
    WHERE redaction_reason IS NOT NULL AND created_at < :'since'::timestamptz + interval '1 minute'));
SQL
    ) || ! found=$({ printf '%s\n' 'CREATE TEMP TABLE restored (j jsonb);' 'COPY restored FROM STDIN;' "$restored" '\.'; cat; } <<'SQL' | db_admin "$db"
SET timezone = 'UTC';
SELECT EXISTS (SELECT FROM information_schema.columns
                WHERE table_name = 'auth_account_deletions' AND column_name = 'cause') AS has_cause,
       EXISTS (SELECT FROM information_schema.columns
                WHERE table_name = 'act_payloads' AND column_name = 'reduced_at') AS has_reductions,
       to_regclass('content_removals') IS NOT NULL AS has_removals,
       to_regclass('auth_account_freezes') IS NOT NULL AS has_freezes,
       :'since'::timestamptz - interval '1 minute' AS from_then,
       'TRUE' AS by_holder
\gset
CREATE TEMP TABLE request AS
  SELECT r.* FROM restored, jsonb_to_recordset(j -> 'requests')
      AS r(id uuid, user_id uuid, scheduled_for timestamptz, content bool, confirmed bool, open bool);
\if :has_cause
\set by_holder 'd.cause IS NULL'
SELECT format('0 %s, cause %s, %s', user_id, cause, date_trunc('second', executed_at))
  FROM auth_account_deletions
 WHERE cause IS NOT NULL AND executed_at >= :'from_then' ORDER BY executed_at;
\endif
\if :has_removals
SELECT format('1 %s %s, cause %s, case %s, %s', kind, content_id, cause, case_number, date_trunc('second', ordered_at))
  FROM content_removals
 WHERE ordered_at >= :'from_then' ORDER BY ordered_at;
\endif
\if :has_freezes
SELECT format('2 account %s, %s%s', f.user_id, date_trunc('second', f.began_at), ', ended ' || date_trunc('second', f.ended_at))
  FROM restored, auth_account_freezes f
 WHERE f.kind = 'hold' AND f.began_at >= :'from_then' AND NOT j -> 'freezes' ? f.id::text ORDER BY f.began_at;
-- Not the ordinary freeze that a hold from before the snapshot became: the
-- lifted holds name it, and `release-hold` is what makes it again.
SELECT format('3 account %s, %s%s', f.user_id, date_trunc('second', f.began_at), ', ended ' || date_trunc('second', f.ended_at))
  FROM restored, auth_account_freezes f
 WHERE f.kind = 'ordinary' AND f.began_at >= :'from_then' AND NOT j -> 'freezes' ? f.id::text
   AND NOT EXISTS (SELECT FROM auth_account_freezes h WHERE h.user_id = f.user_id AND h.kind = 'hold'
                      AND h.ended_at = f.began_at AND j -> 'freezes' ? h.id::text) ORDER BY f.began_at;
SELECT format('4 account %s, %s', f.user_id, date_trunc('second', f.ended_at))
  FROM restored JOIN auth_account_freezes f ON j -> 'freezes' -> f.id::text = 'true'
 WHERE f.kind = 'ordinary' AND f.ended_at IS NOT NULL
   AND NOT EXISTS (SELECT FROM auth_account_freezes s WHERE s.user_id = f.user_id AND s.ended_at IS NULL) ORDER BY f.ended_at;
SELECT format('5 account %s, %s, %s', f.user_id, date_trunc('second', f.ended_at),
              CASE WHEN s.kind IS NULL THEN 'not frozen any more' ELSE 'under an ordinary freeze instead' END)
  FROM restored JOIN auth_account_freezes f ON j -> 'freezes' -> f.id::text = 'true'
  LEFT JOIN auth_account_freezes s ON s.user_id = f.user_id AND s.ended_at IS NULL
 WHERE f.kind = 'hold' AND f.ended_at IS NOT NULL AND s.kind IS DISTINCT FROM 'hold' ORDER BY f.ended_at;
\endif
SELECT format('6 account %s, in the snapshot it is due %s', r.user_id, date_trunc('second', r.scheduled_for))
  FROM request r LEFT JOIN auth_account_deletions d ON d.id = r.id
 WHERE r.open AND r.confirmed
   AND (d.id IS NULL OR d.cancelled_at IS NOT NULL OR d.superseded_at IS NOT NULL) ORDER BY r.scheduled_for;
SELECT format('7 %s, %s, %s; %s', d.user_id, date_trunc('second', d.executed_at),
              CASE WHEN d.include_content THEN 'with its posts and comments' ELSE 'without its posts and comments' END,
              CASE WHEN r.confirmed IS NOT TRUE THEN 'the restored database does not know that it was confirmed'
                   WHEN d.include_content AND NOT r.content THEN 'the restored database knows it, and not that the posts and comments go too'
                   ELSE 'the restored database knows it: the API carries it out again as soon as it starts' END)
  FROM auth_account_deletions d LEFT JOIN request r ON r.id = d.id
 WHERE :by_holder AND d.executed_at >= :'from_then'
   AND (r.open IS NOT FALSE OR (d.include_content AND NOT r.content)) ORDER BY d.executed_at;
SELECT format('7 %s, an applicant, deleted at once%s', a.id,
              CASE WHEN NOT a.verified THEN '; its mail address was never verified, so the clean-up may have deleted it' END)
  FROM restored, jsonb_to_recordset(j -> 'applicants') AS a(id uuid, verified bool)
 WHERE NOT EXISTS (SELECT FROM actors WHERE actors.id = a.id) ORDER BY a.id;
SELECT format('8 account %s, %s, %s; the restored database %s', d.user_id,
              CASE WHEN d.confirmed_at IS NULL THEN format('requested %s, not confirmed, its link open until %s',
                                                           date_trunc('second', d.requested_at), date_trunc('second', d.token_expires_at))
                   ELSE format('confirmed %s, due %s', date_trunc('second', d.confirmed_at), date_trunc('second', d.scheduled_for)) END,
              CASE WHEN d.include_content THEN 'with its posts and comments' ELSE 'without its posts and comments' END,
              CASE WHEN r.id IS NULL THEN 'does not know it, and its mailed link is dead there'
                   WHEN d.confirmed_at IS NOT NULL AND NOT r.confirmed
                     THEN format('knows it unconfirmed, its mailed link open until %s', date_trunc('second', d.token_expires_at))
                   ELSE 'knows it, and not that the posts and comments go too' END)
  FROM auth_account_deletions d LEFT JOIN request r ON r.id = d.id
 WHERE :by_holder AND d.executed_at IS NULL AND d.cancelled_at IS NULL AND d.superseded_at IS NULL
   AND (r.id IS NULL OR (d.confirmed_at IS NOT NULL AND NOT r.confirmed) OR (d.include_content AND NOT r.content))
 ORDER BY d.requested_at;
\if :has_reductions
-- A version the author had written by the snapshot and has removed since.
-- The moment is the reduction of its act or, on a piece removed whole, the
-- tombstone's.
WITH version AS (
  SELECT 'post' AS kind, post_id AS id, version_id, redaction_reason, pending, landed_epoch, position, created_at
    FROM post_versions
  UNION ALL
  SELECT 'comment', comment_id, version_id, redaction_reason, pending, landed_epoch, position, created_at
    FROM comment_versions
), removed AS (
  SELECT v.kind, v.id, max(a.reduced_at) AS reduced_at
    FROM version v
    LEFT JOIN mirror_records m ON m.epoch = v.landed_epoch AND m.position = v.position
    LEFT JOIN act_payloads a ON a.act_id = m.record_id
   WHERE v.redaction_reason = 'user-content-removal' AND v.created_at < :'since'::timestamptz + interval '1 minute'
     AND NOT EXISTS (SELECT FROM restored WHERE j -> 'removed' ? (v.kind || v.version_id))
   GROUP BY v.kind, v.id
)
SELECT format('9 %s %s%s, %s', r.kind, r.id,
              CASE WHEN head.redaction_reason IS NULL THEN ', an earlier version only' END,
              date_trunc('second', CASE WHEN head.redaction_reason IS NULL THEN r.reduced_at ELSE head.created_at END))
  FROM removed r
  CROSS JOIN LATERAL (SELECT redaction_reason, created_at FROM version v WHERE v.kind = r.kind AND v.id = r.id
                       ORDER BY pending DESC, landed_epoch DESC NULLS LAST, position DESC NULLS LAST,
                                created_at DESC, version_id DESC LIMIT 1) head
 ORDER BY head.created_at;
\endif
SQL
    ); then
      log "ERROR: what happened since the snapshot cannot be read from $db: go by the operator's own record"
      rc=1
      continue
    fi
    log "since the snapshot ${note#* } (its dump began $since), read from $db:"
    for i in "${!KINDS[@]}"; do
      of=$(sed -n "s/^$i /    /p" <<<"$found")
      if [ -z "$of" ]; then
        printf '  %s: none\n' "${KINDS[$i]}"
      else
        printf '  %s: %s\n%s\n' "${KINDS[$i]}" "$(wc -l <<<"$of")" "$of"
      fi
    done >&2
  done <<<"$kept"
  return "$rc"
}

if [ "$mode" = changes ]; then
  changes || die "not everything could be read"
  exit 0
fi

if [ "$mode" = clean ]; then
  # Until the operator has started the instance, the check is open and the
  # replaced database is what it is made from.
  if instance_held; then die "$COGRA_INSTANCE is not started since its restore: check and start it first (restore.sh changes; deployment.md \"Rollback\"); nothing was removed"; fi
  left=$(restore_databases) || die "$(ctr postgres) does not answer: nothing was removed"
  if [ -z "$left" ]; then
    log "no restore left a database"
    exit 0
  fi
  if ! drop_side || ! drop_replaced; then die "not everything could be removed; run it again"; fi
  still=$(restore_databases) || die "$(ctr postgres) does not answer"
  [ -z "$still" ] || die "there is no live database beside ${still//$'\n'/, }: nothing was removed, it may be the only copy"
  log "removed: ${left//$'\n'/, }"
  exit 0
fi

if [ "$mode" = production ]; then
  # The commit the instance is started on afterwards, as the last line
  # prints it and the hold remembers it. Empty when none was given and
  # nothing is deployed here.
  commit=${4:-$(revision_of "$(deployed_image api)" || true)}
  commit=${commit:0:12}
  if ! [[ $commit =~ ^[0-9A-Za-z_][0-9A-Za-z_.-]*$ ]]; then
    [ -z "${4:-}" ] || die "$4 is no commit: nothing was changed"
    commit=
  fi
  hold_text() { printf 'commit=%s\nsnapshot=%s\nfinished=%s' "$commit" "$snapshot" "$1"; }
  # Everything the restore needs up, before anything is changed.
  for c in "$(ctr postgres)" "$(ctr media)" "$(ctr media-held)"; do
    [ "$(podman container inspect --format '{{.State.Running}}' "$c" 2>/dev/null)" = true ] \
      || die "$c is not running: start $c.service first; nothing was changed"
  done
  # What a cut-off restore loaded is a copy of a snapshot that never
  # served, and goes. What one replaced stays, for the operator to drop.
  side_there() { db_admin <<<"SELECT datname FROM pg_database WHERE datname = :'side'"; }
  left=$(side_there) || die "$(ctr postgres) does not answer: nothing was changed"
  if [ -n "$left" ]; then
    drop_side || die "cannot remove $left, which a cut-off restore loaded; the live database was not changed"
    left=$(side_there) || die "$(ctr postgres) does not answer: nothing was changed"
    [ -z "$left" ] || die "there is no live database beside $left: it may be the only copy, so nothing was changed"
    log "removed the database a cut-off restore had loaded"
  fi
else
  # The drill runs the instance's own images: without its containers it
  # has nothing to run, so it says so before restoring anything.
  for c in "$(ctr postgres)" "$(ctr media)"; do
    podman container exists "$c" || die "$c does not exist (is $COGRA_INSTANCE running?): the drill runs its image"
  done
  podman image exists "$(deployed_image api)" || die "$(deployed_image api) does not exist: nothing deployed to drill with"
fi

work=$(mktemp -d "$COGRA_DATA/restore.XXXXXX")
to_mapped_root "$work"
# How far a production restore came, for the line its failure ends with:
# checking (nothing touched), stopped (the units are, nothing live is
# changed), exchanging (the server knows whether it was committed),
# replaced (the database is), finished.
phase=checking
# Held already: an earlier restore's data waits for the operator, so a
# failure of this one leaves it held, with the earlier one's record.
was_held=no
earlier_hold=
if instance_held; then
  was_held=yes
  earlier_hold=$(hold_record)
fi
production_failed() {
  local side=1
  # The server knows whether the exchange was committed; a psql that failed
  # may not.
  if [ "$phase" = exchanging ]; then
    side=$(db_admin <<<"SELECT count(*) FROM pg_database WHERE datname = :'side'") || side=unknown
  fi
  case $phase:$side in
    replaced:*|exchanging:0)
      log "the database is $snapshot's, the media may not be yet; the api, web and ranker of $COGRA_INSTANCE stay stopped: run the same command again"
      return ;;
    exchanging:unknown)
      log "$(ctr postgres) does not answer: the live database is whole, either as it was or as $snapshot has it; the api, web and ranker stay stopped: start $(unit postgres), then run the same command again"
      return ;;
  esac
  if [ "$phase" = checking ]; then
    log "nothing of $COGRA_INSTANCE was changed; this restore stopped no unit"
    return
  fi
  drop_side || log "the side database could not be removed; the next restore removes it"
  if [ "$was_held" = yes ]; then
    if [ "$phase" = exchanging ]; then put_hold "$earlier_hold"; fi
    if [ "$(hold_value finished)" = no ]; then
      log "the database and media of $COGRA_INSTANCE are as an earlier restore left them, which was cut off before its end; its api, web and ranker stay stopped until a restore reaches its end"
    else
      log "the database and media of $COGRA_INSTANCE are as the earlier restore left them; its api, web and ranker stay stopped until deploy.sh --rollback-to starts them"
    fi
    return
  fi
  if [ "$phase" = exchanging ]; then release_instance; fi
  log "the live database and media of $COGRA_INSTANCE were not changed; its api, web and ranker are stopped. To go on without the restore: systemctl start $(unit api) $(unit ranker) $(unit web)"
}
cleanup() {
  if [ "$mode" = drill ]; then
    remove_drill_leftovers
  else
    rm -rf "$work"
    if [ "$phase" != finished ]; then production_failed; fi
  fi
}
trap cleanup EXIT

# The snapshot holds /backup (backup.sh); it lands in $work/backup.
# Only this instance's snapshots: a repository may hold another instance's
# (another restic host), and `latest` alone or a bare id would restore it
# (restic, "Restoring from backup": `latest` takes --host to narrow it).
if [ "$mode:$snapshot" = production:latest ]; then
  # By its id from here on: the hold's record and the line that repeats a
  # cut-off restore must name this one, whatever is backed up meanwhile.
  snapshot=$(restic_run -- snapshots --json --host "$P" latest | jq -r '.[0].short_id // empty') \
    || die "cannot read the latest snapshot"
  [ -n "$snapshot" ] || die "$P has no snapshot"
fi
if [ "$snapshot" = latest ]; then
  select=(latest --host "$P")
else
  owner=$(restic_run -- snapshots --json "$snapshot" | jq -r '.[0].hostname // empty') \
    || die "cannot read snapshot $snapshot"
  [ "$owner" = "$P" ] || die "snapshot $snapshot belongs to ${owner:-no known host}, not $P: refusing to restore another instance's data into $COGRA_INSTANCE"
  select=("$snapshot")
fi
# Room first: both modes put the snapshot, a second copy of its media (the
# drill's scratch store; in production, at most, the objects the live
# stores no longer hold) and a second database on the instance's own data
# filesystem, beside the live database and stores. restic's
# `stats --mode restore-size` is the size a restore writes (restic docs,
# "Getting information about repository data"). The second database
# holds the snapshot's rows, which are at most the live database's
# (a fresh restore carries no dead rows; an instance installed anew holds
# fewer, and has nothing to lose to a full disk), plus the WAL the restore
# writes, at most as much again: twice the live database's directory.
# The margin (default 1 GiB, COGRA_RESTORE_MARGIN in bytes) is the room
# left for the live instance meanwhile.
size=$(restic_run -- stats --json --mode restore-size "${select[@]}" | jq -r .total_size) \
  || die "cannot read the size of snapshot $snapshot"
[[ $size =~ ^[0-9]+$ ]] || die "restic gave no restore size for snapshot $snapshot"
# du still totals when a file vanishes under it (the live server
# recycles WAL), but then exits 1.
db=$(du -sb "$COGRA_DATA/postgres" 2>/dev/null | cut -f 1 || true)
[[ $db =~ ^[0-9]+$ ]] || die "cannot read the size of $COGRA_DATA/postgres"
margin=${COGRA_RESTORE_MARGIN:-1073741824}
[[ $margin =~ ^[0-9]+$ ]] || die "COGRA_RESTORE_MARGIN is bytes, not $margin"
free=$(df -B1 --output=avail "$COGRA_DATA" | tail -n 1 | tr -d ' ')
need=$((2 * size + 2 * db + margin))
[ "$free" -ge "$need" ] \
  || die "the $mode restore needs $((need >> 20)) MiB free on $DATA_ROOT (twice the snapshot's $((size >> 20)) MiB, twice the live database's $((db >> 20)) MiB, plus $((margin >> 20)) MiB), it has $((free >> 20)) MiB; nothing was restored"
log "room: $((free >> 20)) MiB free, $((need >> 20)) MiB needed"
if [ "$mode" = production ]; then
  # Before the snapshot is fetched, not only before the exchange: an account
  # deleted or a post removed while the load runs would be on no list the
  # operator made. The API is the one writer of the database and the stores
  # (its uploads, its background loops, and the operator's commands, which
  # run in its container); web and ranker reach both only through it, and
  # starting either would start it again (Wants=). The proxy stays up and
  # answers 502. The timers that write (backup, drill) wait for the lock;
  # the upload clean-up only aborts what was never finished.
  phase=stopped
  log "stopping $(unit web), $(unit ranker) and $(unit api)"
  timed "stop" systemctl stop "$(unit web)" "$(unit ranker)" "$(unit api)"
fi
timed "restic restore" restic_run -v "$work:/restore:z" -- restore --quiet "${select[@]}" --target /restore
restored=$work/backup
[ -s "$restored/db/cogra.dump" ] || die "snapshot $snapshot holds no database dump"

if [ "$mode" = production ]; then
  # shellcheck disable=SC2317 # called through timed
  load_side() {
    # An empty database (template0, as the PostgreSQL docs' pg_restore page
    # has it), not `pg_restore --clean` into the live one: --clean drops
    # only what the dump holds, so a table a later migration added stays,
    # and its foreign key stops the restore half way.
    db_admin <<<'CREATE DATABASE :"side" TEMPLATE template0;' || return 1
    # shellcheck disable=SC2016
    podman exec -i "$(ctr postgres)" sh -c \
      'pg_restore --no-owner --exit-on-error -U "$POSTGRES_USER" -d "${POSTGRES_DB}_restore_new"' \
      <"$restored/db/cogra.dump"
  }
  timed "database load, beside the old one" load_side \
    || die "the dump of $snapshot does not load; if it is damaged, restore another snapshot"
  migrations=$(printf '%s\n' '\connect :side' 'SELECT count(*) FROM _sqlx_migrations WHERE success' | db_admin) \
    || die "the dump of $snapshot holds no migrations table: not an instance's database"
  [ "$migrations" -gt 0 ] || die "the dump of $snapshot has no migration applied: not an instance's database"
  log "$snapshot's database is loaded: $migrations migrations"
  # When the dump began, from the archive's own header; the snapshot is
  # stamped only after the media copy that follows the dump. The listing
  # needs only the head of the dump; the rest is read too, because podman
  # can lose the output of a command that ends with input unread.
  since=$(podman exec -i "$(ctr postgres)" sh -c 'pg_restore -l && cat >/dev/null' <"$restored/db/cogra.dump" \
    | sed -n 's/^; *Archive created at //p') \
    || die "cannot read when the dump of $snapshot was made"
  [ -n "$since" ] || die "the dump of $snapshot does not say when it was made"

  phase=exchanging
  hold_instance "$(hold_text no)"
  # shellcheck disable=SC2317 # called through timed
  exchange() {
    # One transaction, so there is no moment with no live database, however
    # the script or the server ends. A rename is refused while anyone is
    # connected: whoever still is (an operator's psql) is ended and named
    # (PostgreSQL docs, "Server Signaling Functions", pg_terminate_backend);
    # one that comes back at once makes the transaction fail, with nothing
    # renamed.
    db_admin <<'SQL' | while read -r line; do log "$line"; done
BEGIN;
SELECT CASE WHEN pg_terminate_backend(pid, 5000) THEN 'ended' ELSE 'could not end' END
       || format(' a connection to the live database: %s "%s" from %s',
                 backend_type, application_name, coalesce(host(client_addr), 'the container itself'))
  FROM pg_stat_activity WHERE datname = :'live';
SELECT format('ALTER DATABASE %I RENAME TO %I', datname, :'old')
  FROM pg_database WHERE datname = :'live'
\gexec
ALTER DATABASE :"side" RENAME TO :"live";
SELECT format('COMMENT ON DATABASE %I IS %L', datname,
              to_char(:'since'::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || ' ' || :'snapshot')
  FROM pg_database WHERE datname = :'old'
\gexec
COMMIT;
SQL
  }
  timed "database exchange" exchange || die "the databases were not exchanged"
  phase=replaced
  # --remove: objects newer than the snapshot are referenced by no
  # restored row, so the stores end exactly as the pair had them.
  net=$P-internal
  timed "live bucket restore" mirror_bucket "$P-media" "$MEDIA_BUCKET" "$restored/media" push "$net" cogra-media
  timed "carried bucket restore" mirror_bucket "$P-media" "$MEDIA_CARRIED_BUCKET" "$restored/media" push "$net" cogra-media
  timed "held bucket restore" mirror_bucket "$P-held" "$MEDIA_HELD_BUCKET" "$restored/held" push "$net" cogra-media-held
  put_hold "$(hold_text yes)" || die "cannot write $HOLD, which says that this restore reached its end"
  phase=finished
  log "$COGRA_INSTANCE restored from $snapshot in $((SECONDS - total_start)) s; its api, web and ranker stay stopped"
  changes || true
  log "check first what happened since the snapshot, as listed above (again: sudo $COGRA_LIB/restore.sh changes). A deletion request that is due is carried out as soon as it starts (deployment.md \"Rollback\")"
  log "the replaced database is kept, beside the restored one: $(restore_databases | paste -sd, -)"
  if [ -n "$commit" ]; then
    log "then start it: sudo $COGRA_LIB/deploy.sh --rollback-to $commit"
  else
    log "then start it: no images are deployed here, so you name the commit: sudo $COGRA_LIB/deploy.sh --rollback-to <commit> --start-other-commit"
  fi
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
