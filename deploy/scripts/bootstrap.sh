#!/bin/bash
# bootstrap.sh: the one-time genesis bootstrap of this instance (B-12;
# architecture.md "Genesis bootstrap"), run by hand in a terminal, never by
# a unit. Over SSH that means `ssh -t`, so sudo has a terminal.
#
# Its one-time recovery code is printed to THIS terminal: a unit would put
# it in the journal. Copy it into the password manager before closing the
# terminal. Idempotent: a re-run on a bootstrapped instance writes nothing.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"
lock_instance

[ -t 1 ] || die "run this in an interactive terminal (ssh -t): it prints the recovery code once"
[ -r "$COGRA_ETC/bootstrap.env" ] || die "$COGRA_ETC/bootstrap.env is missing"
podman secret exists "$P-genesis-password" \
  || die "create the secret first: $COGRA_LIB/secret.sh genesis-password"
systemctl is-active --quiet "$(unit api)" || die "$(unit api) must be running (it migrates the database)"

podman run --rm -it --pull=never "${HELPER[@]}" --network "$P-internal" \
  --env-file "$COGRA_ETC/buckets.env" \
  --env-file "$COGRA_ETC/api.env" \
  --env-file "$COGRA_ETC/bootstrap.env" \
  --secret "$P-postgres-password,type=env,target=PGPASSWORD" \
  --secret "$P-genesis-password,type=env,target=GENESIS_PASSWORD" \
  --entrypoint /usr/local/bin/bootstrap \
  "$(deployed_image api)"
