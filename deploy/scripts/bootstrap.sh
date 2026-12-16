#!/bin/bash
# bootstrap.sh HASH: the one-time genesis bootstrap of this instance (B-12;
# architecture.md "Genesis bootstrap"), run by hand in a terminal, never by
# a unit, BEFORE the API's first start: the order `make bootstrap` keeps in
# development, where the bootstrap needs only the database and migrates it
# itself. Over SSH that means `ssh -t`, so sudo has a terminal.
#
# Why before: until the genesis records exist, the bootstrap reads any
# ingested epoch as an L1 history it must not seed over
# (crates/api/src/bootstrap.rs, `run`), and the API's epoch clock closes
# an epoch every L1_EPOCH_CLOSE_INTERVAL_SECS, records or not. Once the API
# has served a database without genesis, that database cannot be
# bootstrapped.
#
# Its one-time recovery code is printed to THIS terminal: a unit would put
# it in the journal. Copy it into the password manager before closing the
# terminal. Idempotent: on a bootstrapped database it writes nothing.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"
lock_instance

hash=${1:-}
[ -n "$hash" ] || die "usage: bootstrap.sh HASH (the commit tag of the loaded images, as deploy.sh takes it)"
image=localhost/cogra-api:$hash
[ -t 1 ] || die "run this in an interactive terminal (ssh -t): it prints the recovery code once"
[ -r "$COGRA_ETC/bootstrap.env" ] || die "$COGRA_ETC/bootstrap.env is missing"
podman image exists "$image" || die "$image is not loaded (podman load it first)"
podman secret exists "$P-genesis-password" \
  || die "create the secret first: $COGRA_LIB/secret.sh genesis-password"
# Not only "not active": an API that is activating or waiting to restart
# would come up during the bootstrap and start its epoch clock.
api_state=$(systemctl show -p ActiveState --value "$(unit api)")
case $api_state in
  inactive|failed) ;;
  *) die "$(unit api) is $api_state: the bootstrap runs before the API's first start (see the head of this script); stop it first: systemctl stop $(unit api)" ;;
esac

timed "postgres up" systemctl start "$(unit postgres)"
# shellcheck disable=SC2016
sql() {
  podman exec "$(ctr postgres)" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "$1"' sh "$1"
}
# The two halves the bootstrap's gate reads: the three system actors (L2)
# and the mirror's epoch cursor (L1, while the publisher has no records).
schema=$(sql "SELECT to_regclass('mirror_epoch_cursor') IS NOT NULL AND to_regclass('actors') IS NOT NULL") \
  || die "cannot read $(ctr postgres)"
if [ "$schema" = t ]; then
  actors=$(sql "SELECT count(*) FROM actors WHERE kind = 'system' AND handle IN ('publisher', 'moderator', 'treasury')") \
    || die "cannot read the actors table"
  epoch=$(sql "SELECT last_epoch FROM mirror_epoch_cursor WHERE singleton") \
    || die "cannot read the mirror's epoch cursor"
  log "database: $actors of 3 system actors, mirror at epoch $epoch"
  if [ "$actors" -lt 3 ] && [ "$epoch" -ge 1 ]; then
    die "this database has no genesis yet but its mirror has reached epoch $epoch: the API has served it before the bootstrap, and the bootstrap reads those epochs as an L1 history it must not seed over. Only a database the API has never served can be bootstrapped; for an instance with no users that means an empty Postgres data directory ($COGRA_DATA/postgres) and this script again."
  fi
else
  log "database: empty, the bootstrap creates the schema"
fi

podman run --rm -it --pull=never "${HELPER[@]}" --network "$P-internal" \
  --env-file "$COGRA_ETC/buckets.env" \
  --env-file "$COGRA_ETC/api.env" \
  --env-file "$COGRA_ETC/bootstrap.env" \
  --secret "$P-postgres-password,type=env,target=PGPASSWORD" \
  --secret "$P-genesis-password,type=env,target=GENESIS_PASSWORD" \
  --entrypoint /usr/local/bin/bootstrap \
  "$image"
log "next: deploy.sh --no-backup $hash (or with a backup target) starts the API on the bootstrapped database"
