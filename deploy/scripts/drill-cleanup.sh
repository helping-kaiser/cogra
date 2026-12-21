#!/bin/bash
# drill-cleanup.sh: removes what a restore drill of this instance left
# (lib.sh remove_drill_leftovers; deployment.md "Restore drill"). Run by
# the drill's unit after every run (ExecStopPost=, which systemd runs also
# when the drill was killed, timed out or failed to start;
# systemd.service(5)) and at boot by cogra-<i>-drill-cleanup.service, for
# a drill a power loss cut off. restore.sh calls the same function itself.
# Under the instance lock, so it never removes a running drill's or a
# production restore's work: it waits up to a minute for a holder (a
# backup the timer started right after the drill), then fails and
# alerts, and the next drill or boot removes them.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"
COGRA_LOCK_WAIT=60 lock_instance
remove_drill_leftovers "a drill's"
