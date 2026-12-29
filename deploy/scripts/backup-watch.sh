#!/bin/bash
# backup-watch.sh: alerts when this instance's newest backup is older than
# two days, whatever the reason (deployment.md "Monitoring"). A failed
# backup alerts by itself; a timer that is switched off, or never fires,
# does not, and then nothing removes old backups either. So this asks the
# repository, not the timer. Silent on an instance without a backup target.
# Run by cogra-<instance>-backup-watch.timer.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"
max_hours=48

if ! backup_configured; then
  log "no backup target is configured: nothing to watch"
  exit 0
fi
# The disk watch alerts about a missing data filesystem.
if ! mountpoint -q "$DATA_ROOT"; then
  log "$DATA_ROOT is not mounted: not checked"
  exit 0
fi

# --no-lock: it only reads, and its lock would fail a prune that runs
# meanwhile. A repository that cannot be read fails the unit, which alerts.
newest=$(restic_run -- snapshots --no-lock --json --host "$P" | jq -r 'map(.time) | max // empty') \
  || die "cannot read the backups in the repository"
if [ -z "$newest" ]; then
  found="There is no backup at all"
else
  hours=$((($(date +%s) - $(date -d "$newest" +%s)) / 3600))
  log "newest backup: $hours h old"
  [ "$hours" -ge "$max_hours" ] || exit 0
  found="The newest backup is $hours hours old"
fi
"$COGRA_LIB/alert.sh" --once backup-age 20 "CoGra $COGRA_INSTANCE has no recent backup on $(hostname)" \
  "$found. Check: systemctl list-timers $P-backup.timer; journalctl -u $(unit backup)."
