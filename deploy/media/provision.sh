#!/bin/bash
# media-provision.sh live|held: provisioning of one media store
# (deployment.md "Media stores"), run on the host at every boot by
# cogra-<instance>-media-init.service / -media-held-init.service.
# Idempotent.
#
#   live  the live bucket (website access: the proxy's anonymous reads)
#         and the carried bucket
#   held  the held bucket
#
# and on each store the API's own key, read and write on those buckets
# only, never owner (lib.sh garage_provision has the steps).
#
# On the host, not in a container: the store's image has no shell to run
# a script in, so this drives the store's own binary through
# `podman exec`, and its admin API through curl in the store's network
# namespace. What shows on a command line any host account can list: the
# bucket names, the store's container name, and the CLI's subcommands; the
# API key's id and secret and the admin token never do.
set -euo pipefail
# shellcheck source=../scripts/lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"
load_env buckets.env

case ${1:-} in
  live)
    : "${MEDIA_BUCKET:?}" "${MEDIA_CARRIED_BUCKET:?}"
    timed "live store provisioning" garage_provision "$(ctr media)" "$P-media" \
      "$MEDIA_BUCKET" "$MEDIA_BUCKET" "$MEDIA_CARRIED_BUCKET"
    ;;
  held)
    : "${MEDIA_HELD_BUCKET:?}"
    timed "held store provisioning" garage_provision "$(ctr media-held)" "$P-held" \
      - "$MEDIA_HELD_BUCKET"
    ;;
  *)
    die "usage: media-provision.sh live|held"
    ;;
esac
