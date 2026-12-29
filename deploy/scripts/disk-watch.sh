#!/bin/bash
# disk-watch.sh: the disk alarm of this instance (deployment.md
# "Monitoring"): its data filesystem under DISK_MIN_FREE_PERCENT free, or
# its live media past MEDIA_ALERT_BYTES. Media is the growth term: uploads
# are rate-limited per account, not priced. Run by
# cogra-<instance>-disk-watch.timer.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"
load_env alert.env
: "${DISK_MIN_FREE_PERCENT:?}" "${MEDIA_ALERT_BYTES:?}"

if ! mountpoint -q "$DATA_ROOT"; then
  "$COGRA_LIB/alert.sh" --once data-root-missing 6 "CoGra $COGRA_INSTANCE data filesystem missing on $(hostname)" \
    "$DATA_ROOT is not mounted: the instance's database, stores and proxy are held back. Check: systemctl status $(systemd-escape -p --suffix=mount "$DATA_ROOT")."
  exit 0
fi

used=$(df -P "$DATA_ROOT" | awk 'NR == 2 { sub("%", "", $5); print $5 }')
free=$((100 - used))
log "data filesystem ($DATA_ROOT): $free% free"
if [ "$free" -lt "$DISK_MIN_FREE_PERCENT" ]; then
  "$COGRA_LIB/alert.sh" --once disk-free 6 "CoGra $COGRA_INSTANCE disk low on $(hostname)" \
    "$DATA_ROOT has $free% free (alarm below $DISK_MIN_FREE_PERCENT%). Check: df -h $DATA_ROOT; du -sh $COGRA_DATA/* $BACKUP_STORE."
fi

# The live store's whole directory: its data blocks (the objects, split
# into blocks) plus its metadata and the metadata's snapshots.
bytes=$(du -sb "$COGRA_DATA/media" | cut -f1)
log "live media: $bytes bytes"
if [ "$bytes" -gt "$MEDIA_ALERT_BYTES" ]; then
  "$COGRA_LIB/alert.sh" --once media-size 24 "CoGra $COGRA_INSTANCE media past its threshold on $(hostname)" \
    "The live media store holds $bytes bytes (threshold $MEDIA_ALERT_BYTES)."
fi
