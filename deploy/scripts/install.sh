#!/bin/bash
# install.sh INSTANCE: put a checkout's deploy/ tree in place on the host for
# one instance (B-5/B-6; deployment.md "Bring-up"). Run as root (the
# administrator through sudo) from the checkout of the revision being
# installed. Idempotent.
#
# The repository holds one set of units and scripts with @TOKEN@s; this
# renders a complete copy for INSTANCE from its instance file:
#   /etc/cogra/INSTANCE/                 instance.env, the env files, Caddyfile, well-known/
#   /etc/containers/systemd/cogra-INSTANCE/   the Quadlet units (cogra-INSTANCE-*.service)
#   /etc/systemd/system/cogra-INSTANCE-*      the timers and the alert hook
#   /usr/local/libexec/cogra/INSTANCE/       the operator scripts and the mounted helpers
#   DATA_ROOT/cogra/                     the data directories, owned by the account's ids
#   DATA_ROOT/backups/                   the backup store, root's alone
# Nothing outside paths that carry INSTANCE is written, except the shared
# journald cap, so installing staging never changes a file prod runs from.
# It never overwrites an env file that exists (those hold the instance's
# values), except proxy.env, which is the instance file's own values; it
# never touches a secret.
set -euo pipefail

inst=${1:-}
case $inst in
  ''|*[!a-z0-9-]*) echo "usage: install.sh INSTANCE (lowercase letters, digits, dashes)" >&2; exit 2 ;;
  # An instance <i>-drill would own <i>'s restore-drill names
  # (cogra-<i>-drill-*, restore.sh).
  *-drill) echo "install.sh: an instance name may not end in -drill: the restore drill of ${inst%-drill} uses those names" >&2; exit 2 ;;
esac
src=$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)
[ -f "$src/quadlet/cogra-api.container" ] || { echo "install.sh: run from a checkout's deploy/scripts" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "install.sh: run as root" >&2; exit 1; }
start=$SECONDS
log() { printf '%s install.sh[%s]: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$inst" "$*" >&2; }
die() { log "ERROR: $*"; exit 1; }

etc=/etc/cogra/$inst
lib=/usr/local/libexec/cogra/$inst
units=/etc/containers/systemd/cogra-$inst

# 1. The instance file: the host's copy is the truth once it exists. The
#    repository holds only a template with documentation values; the real
#    file, with the server's address, is the administrator's to place.
install -d -m 0755 /etc/cogra "$etc"
if [ ! -e "$etc/instance.env" ]; then
  [ -f "$src/instances/$inst.env.example" ] || die "no $etc/instance.env and no deploy/instances/$inst.env.example to start from"
  install -m 0600 "$src/instances/$inst.env.example" "$etc/instance.env"
  log "wrote $etc/instance.env from deploy/instances/$inst.env.example"
fi
set -a
# shellcheck disable=SC1091
. "$etc/instance.env"
set +a
[ "$INSTANCE" = "$inst" ] || die "$etc/instance.env names INSTANCE=$INSTANCE"
for v in COGRA_DOMAIN ACME_EMAIL LISTEN_ADDR TLS DATA_ROOT SERVICE_ACCOUNT SLICE EDGE_SUBNET INTERNAL_SUBNET; do
  [ -n "${!v:-}" ] || die "$etc/instance.env lacks $v"
done
# An instance never starts on the template's documentation values: an
# address in 2001:db8::/32 (RFC 3849) or the example domain (RFC 2606).
case $LISTEN_ADDR in
  2001:db8:*|2001:0db8:*) template=yes ;;
  *) template=no ;;
esac
case $COGRA_DOMAIN@$ACME_EMAIL in
  example.org@*|*.example.org@*|*@*example.org) template=yes ;;
esac
[ "$template" = no ] || die "$etc/instance.env still holds the template's documentation values (LISTEN_ADDR=$LISTEN_ADDR, COGRA_DOMAIN=$COGRA_DOMAIN, ACME_EMAIL=$ACME_EMAIL): put the instance's real address, domain and contact there (or place the real file), then run install.sh again"
case $TLS in
  acme) caddy_extra= ;;
  internal) caddy_extra=local_certs ;;
  *) die "TLS must be acme or internal, not $TLS" ;;
esac

# 2. The account's subordinate range: the containers' ids map into it.
for f in /etc/subuid /etc/subgid; do
  n=$(awk -F: -v u="$SERVICE_ACCOUNT" '$1 == u' "$f" | wc -l)
  [ "$n" -eq 1 ] || die "$SERVICE_ACCOUNT has $n ranges in $f; exactly one is needed"
  len=$(awk -F: -v u="$SERVICE_ACCOUNT" '$1 == u { print $3 }' "$f")
  [ "$len" -ge 65536 ] || die "$SERVICE_ACCOUNT's range in $f is $len ids; the images use ids up to 10001, 65536 is the floor"
done
sub_start=$(awk -F: -v u="$SERVICE_ACCOUNT" '$1 == u { print $2 }' /etc/subuid)
gsub_start=$(awk -F: -v u="$SERVICE_ACCOUNT" '$1 == u { print $2 }' /etc/subgid)
systemctl cat "$SLICE" >/dev/null 2>&1 || die "the slice $SLICE does not exist"
mountpoint -q "$DATA_ROOT" || die "$DATA_ROOT is not a mounted filesystem: the instance's data must not land on the root filesystem"
owner=$(stat -c %U "$DATA_ROOT")
[ "$owner" = "$SERVICE_ACCOUNT" ] || die "$DATA_ROOT belongs to $owner, not $SERVICE_ACCOUNT: an instance's data root is its own account's"

# A store directory MinIO wrote (its .minio.sys) would come up as an empty
# Garage store beside MinIO's files, the objects unmigrated: such an
# instance moves only through the one-time migration, which exports the
# objects, moves MinIO's directories aside and runs this script itself.
for d in media media-held; do
  [ ! -e "$DATA_ROOT/cogra/$d/.minio.sys" ] \
    || die "$DATA_ROOT/cogra/$d holds MinIO's data (.minio.sys): this revision runs Garage there. Move the instance with the media store migration (MinIO to Garage) instead of install.sh; nothing was changed"
done

# Nothing an instance owns may be another instance's: a copied instance
# file would otherwise run two databases on one data directory.
owned() {
  (
    # shellcheck disable=SC1090
    . "$1"
    printf '%s\n' "domain $COGRA_DOMAIN" "address $LISTEN_ADDR" "data root $DATA_ROOT" \
      "account $SERVICE_ACCOUNT" "slice $SLICE" "subnet $EDGE_SUBNET" "subnet $INTERNAL_SUBNET"
  ) | sort -u
}
for other in /etc/cogra/*/instance.env; do
  [ "$other" = "$etc/instance.env" ] || [ ! -r "$other" ] && continue
  clash=$(comm -12 <(owned "$etc/instance.env") <(owned "$other"))
  [ -z "$clash" ] || die "$etc/instance.env shares with $other: $(echo "$clash" | paste -sd, -)"
done

render() {
  sed -e "s|@INST@|$inst|g" \
      -e "s|@ETC@|$etc|g" \
      -e "s|@LIB@|$lib|g" \
      -e "s|@DATA_ROOT@|$DATA_ROOT|g" \
      -e "s|@DATA@|$DATA_ROOT/cogra|g" \
      -e "s|@ADDR@|$LISTEN_ADDR|g" \
      -e "s|@SLICE@|$SLICE|g" \
      -e "s|@ACCOUNT@|$SERVICE_ACCOUNT|g" \
      -e "s|@EDGE_SUBNET@|$EDGE_SUBNET|g" \
      -e "s|@INTERNAL_SUBNET@|$INTERNAL_SUBNET|g" \
      -e "s|@COGRA_DOMAIN@|$COGRA_DOMAIN|g" \
      -e "s|@ACME_EMAIL@|$ACME_EMAIL|g" \
      -e "s|@CADDY_GLOBAL_EXTRA@|$caddy_extra|g" \
      "$1"
}
# render SRC DEST MODE: write atomically, refuse a token left unfilled.
place() {
  local tmp
  tmp=$(mktemp "$2.XXXXXX")
  render "$1" >"$tmp"
  if grep -qE '@[A-Z_]+@' "$tmp"; then rm -f "$tmp"; die "unfilled token in $1"; fi
  chmod "$3" "$tmp"
  mv -f "$tmp" "$2"
}

# 3. The data directories, on the instance's filesystem, owned by the
#    account's mapped root (container uid 0); each container sets its own
#    ownership below that (Postgres steps down to its user). State and the
#    backup staging are written by the scripts as root.
install -d -m 0700 -o "$sub_start" -g "$gsub_start" "$DATA_ROOT/cogra"
for d in media media-held caddy-data caddy-config backup; do
  install -d -m 0700 -o "$sub_start" -g "$gsub_start" "$DATA_ROOT/cogra/$d"
done
# Postgres's entrypoint creates PGDATA below this as container root, then
# re-runs as its own user, which must pass through. The host side stays
# closed: DATA_ROOT itself is the service account's, mode 0700.
install -d -m 0755 -o "$sub_start" -g "$gsub_start" "$DATA_ROOT/cogra/postgres"
# The API's /tmp: any container user writes there, as in /tmp anywhere.
install -d -m 1777 -o "$sub_start" -g "$gsub_start" "$DATA_ROOT/cogra/tmp"
install -d -m 0700 "$DATA_ROOT/cogra/state"
# What the proxy serves under /downloads (download.sh). Root's, not the
# account's: the proxy reads it and nothing in a container can change it.
install -d -m 0755 "$DATA_ROOT/cogra/downloads"
# The backup store (lib.sh BACKUP_STORE), beside cogra/: root's outside, and
# inside the id restic's container runs as. A folder found too open is
# closed; what is in it is not touched.
install -d -m 0700 -o root -g root "$DATA_ROOT/backups"
install -d -m 0700 -o "$sub_start" -g "$gsub_start" "$DATA_ROOT/backups/restic"

# 4. The Quadlet units, rendered into a directory the generator does not
#    read and then swapped in whole, so a daemon-reload at any moment sees
#    the old set or the new one; a unit dropped from the tree disappears.
install -d -m 0755 /etc/containers/systemd
next=/etc/containers/.cogra-$inst.next
rm -rf "$next"
install -d -m 0755 "$next"
for f in "$src"/quadlet/*.container "$src"/quadlet/*.network; do
  name=$(basename "$f")
  place "$f" "$next/cogra-$inst-${name#cogra-}" 0644
done
# mv --exchange swaps the two directories in one step (renameat2).
if [ -d "$units" ]; then
  mv -T --exchange "$next" "$units"
  rm -rf "$next"
else
  mv -T "$next" "$units"
fi

# 5. The timers and the alert hook.
#    A unit the administrator masked (its file here a link to /dev/null,
#    systemctl(1) "mask") stays masked: rendering over the link would
#    unmask it.
for f in "$src"/systemd/*.service "$src"/systemd/*.timer; do
  name=$(basename "$f")
  dest=/etc/systemd/system/cogra-$inst-${name#cogra-}
  if [ "$(readlink "$dest" 2>/dev/null)" = /dev/null ]; then
    log "$dest is masked: left as it is"
    continue
  fi
  place "$f" "$dest" 0644
done

# 6. Operator scripts and what the units mount from the host. libexec, not
#    lib: a timer's service that executes a file labelled lib_t keeps
#    systemd's own domain (init_t), which may not write the instance's
#    state; libexec's usr_t enters unconfined_service_t, the domain of a
#    service without a policy of its own.
install -d -m 0755 /usr/local/libexec/cogra "$lib"
place "$src/scripts/lib.sh" "$lib/lib.sh" 0644
for script in alert backup backup-watch bootstrap deploy disk-watch download drill-cleanup log-alert restore secret; do
  place "$src/scripts/$script.sh" "$lib/$script.sh" 0755
done
# The stores' provisioning runs on the host beside lib.sh, which it sources.
place "$src/media/provision.sh" "$lib/media-provision.sh" 0755
place "$src/health/http-health.sh" "$lib/http-health" 0755

# 7. Configuration: the proxy's routing and the instance's own values,
#    then the templates only where the instance has none yet.
install -d -m 0755 "$etc/well-known"
place "$src/proxy/Caddyfile" "$etc/Caddyfile" 0644
place "$src/env/proxy.env.example" "$etc/proxy.env" 0600
# The stores' configuration: no secret in it (those are podman secrets),
# mounted read-only into each store.
place "$src/media/garage-media.toml" "$etc/garage-media.toml" 0644
place "$src/media/garage-held.toml" "$etc/garage-held.toml" 0644
for template in "$src"/env/*.env.example; do
  name=$(basename "$template" .example)
  [ "$name" = proxy.env ] && continue
  if [ ! -e "$etc/$name" ]; then
    place "$template" "$etc/$name" 0600
    log "wrote $etc/$name from its template: fill in its values"
  fi
done

# 8. The journal's cap, shared by every instance.
install -d -m 0755 /etc/systemd/journald.conf.d
install -m 0644 "$src/host/journald-cogra.conf" /etc/systemd/journald.conf.d/cogra.conf

# Files take the policy's labels for where they now live.
restorecon -R "$etc" "$lib" "$units" /etc/systemd/journald.conf.d
restorecon /etc/systemd/system/cogra-"$inst"-*

# The host firewall is the administrator's, shared by everything on the
# host: this only checks it is the form that lives beside podman.
if ! cmp -s "$src/host/nftables.conf" /etc/sysconfig/nftables.conf \
  || ! cmp -s "$src/host/nftables-own-table.conf" /etc/systemd/system/nftables.service.d/10-own-table.conf; then
  log "WARNING: the host firewall is not deploy/host's: containers cannot resolve names under its input policy, and a reload or restart of nftables.service deletes podman's tables. Install deploy/host/nftables.conf and deploy/host/nftables-own-table.conf (the administrator's steps)."
fi
# A data filesystem that local-fs.target requires takes the whole host into
# emergency mode when it fails to mount, every instance and SSH with it;
# wanted, it holds back only the units that need it (RequiresMountsFor=).
# The mount unit's own [Install] still says RequiredBy=local-fs.target, so
# an `enable` or a preset brings the requirement back: this asks systemd
# for the dependency as loaded, whatever put it there.
mount_unit=$(systemd-escape -p --suffix=mount "$DATA_ROOT")
case " $(systemctl show -p Requires --value local-fs.target) " in
  *" $mount_unit "*)
    log "WARNING: local-fs.target requires $mount_unit: if it fails to mount, the host stops in emergency mode. As the administrator: systemctl disable $mount_unit && systemctl add-wants local-fs.target $mount_unit (and never enable it again)" ;;
esac

systemctl daemon-reload
# The boot-time check of the data filesystem: it is what tells the owner
# when the data is missing.
systemctl enable --now "cogra-$inst-data-check.service"
# The boot-time removal of what a drill cut off by a power loss left:
# enabled, not started (a drill that ends while the host runs is cleaned
# by its own unit).
systemctl enable "cogra-$inst-drill-cleanup.service"
# The stores' provisioning (host services, so not enabled by the Quadlet
# generator), enabled, not started: the stores start with the instance
# (deploy.sh, or the next boot). The abandoned-upload cleanup's timer runs
# from now on.
systemctl enable "cogra-$inst-media-init.service" "cogra-$inst-media-held-init.service"
systemctl enable --now "cogra-$inst-media-cleanup.timer"
# Silent until a backup target exists.
systemctl enable --now "cogra-$inst-backup-watch.timer"
# The monthly drill follows the nightly backup: wherever the backup timer
# is enabled (a target exists), the drill's timer is enabled too, at every
# install. Masking the drill's timer (step 5 leaves a masked unit as it
# is) is how the administrator keeps the drill off.
if systemctl is-enabled --quiet "cogra-$inst-backup.timer"; then
  if [ "$(systemctl is-enabled "cogra-$inst-restore-drill.timer" 2>/dev/null || true)" = masked ]; then
    log "cogra-$inst-restore-drill.timer is masked: the drill stays off"
  else
    systemctl enable --now "cogra-$inst-restore-drill.timer"
  fi
fi
systemctl try-restart systemd-journald
log "installed in $((SECONDS - start)) s; the generated units: /usr/lib/systemd/system-generators/podman-system-generator --dryrun"
