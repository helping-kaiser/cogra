#!/bin/bash
# download.sh FILE NAME        serve FILE as https://<domain>/downloads/NAME
# download.sh --remove NAME    stop serving NAME
#
# (deployment.md "Downloads".) For the instance this copy belongs to. The
# proxy reads the folder on every request, so nothing restarts. The
# replacement is atomic: the file is copied beside its target and renamed
# over it (rename(2)), so a request gets the old file or the new one, whole,
# and a download that is running keeps the old file, which it has open.
#
# Copied, never moved: a moved file keeps the SELinux label of the home
# directory it came from, which the proxy's container may not read; a file
# created in the folder takes the folder's label.
#
# It does not take the instance lock: it touches nothing a deploy or a
# backup reads, and a release's app is placed whether or not one runs.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"

usage() { die "usage: download.sh FILE NAME | download.sh --remove NAME"; }
[ $# -eq 2 ] || usage
require_data_root
dir=$COGRA_DATA/downloads
# install.sh makes it; a link here would lead the copy elsewhere.
[ -d "$dir" ] && [ ! -L "$dir" ] || die "$dir is missing: run install.sh $COGRA_INSTANCE"

# The names the Caddyfile's route serves: one path segment, no leading dot.
name=$2
[[ $name =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] \
  || die "'$name' cannot be served: a name is letters, digits, dots, dashes and underscores, starting with a letter or digit"
target=$dir/$name
[ ! -d "$target" ] || [ -L "$target" ] || die "$target is a directory"

# One run at a time, so the incoming copy below has one writer.
exec 8<"$dir"
flock -n 8 || die "another download.sh of $COGRA_INSTANCE is running"

if [ "$1" = --remove ]; then
  [ -e "$target" ] || [ -L "$target" ] || die "$name is not served"
  rm -f -- "$target"
  log "removed $name: /downloads/$name answers 404"
  exit 0
fi

src=$1
[ -f "$src" ] && [ ! -L "$src" ] || die "$src is not a regular file"

# Never served: the route takes no name with a leading dot, and the copy is
# root's alone until it is complete. One fixed name, so a run that was
# killed leaves at most one, which the next run replaces.
incoming=$dir/.incoming
trap 'rm -f -- "$incoming"' EXIT
rm -f -- "$incoming"
place() {
  # Each step returns its own failure: `timed` runs this without errexit.
  (umask 077 && cat -- "$src" >"$incoming") || return 1
  sum=$(sha256sum <"$incoming") || return 1
  sum=${sum%% *}
  size=$(stat -c %s "$incoming") || return 1
  chmod 0644 "$incoming" || return 1
  # On the disk before the rename, so a power loss never leaves the new
  # name on a file without its bytes.
  sync -- "$incoming" || return 1
  mv -T -f -- "$incoming" "$target" || return 1
}
timed "placing $name" place || die "$name was not placed; what was served before still is"
log "serving $src as https://$COGRA_DOMAIN/downloads/$name: $size bytes, sha256 $sum"
