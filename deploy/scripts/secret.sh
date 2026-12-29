#!/bin/bash
# secret.sh NAME [--random HEXBYTES]: create one podman secret of this
# instance, cogra-<instance>-NAME (deployment.md "Configuration").
# secret.sh NAME --replace [--random HEXBYTES]: replace an existing one and
# restart the units that read it.
# secret.sh media-api-key|held-api-key --replace: a new API key for that
# store, both halves generated, imported, proven by one signed S3 call, the
# old key deleted; a refused pair puts the old one back.
# secret.sh --generate-missing: create every secret whose value is a random
# credential and that does not exist yet; prints only the names.
#
# The value is read from a silent prompt, or generated, and stored WITHOUT
# a trailing newline. That matters: `echo x | podman secret create` stores
# "x\n", and a credential that differs by a newline between its two
# consumers fails: the API and the store its key was imported into then
# disagree about the key and every request is refused. Nothing
# is echoed, the value never reaches the shell history, and it reaches
# podman on stdin, never as an argument.
#
# The media stores' secrets, in the forms Garage uses (its quick start and
# `garage key create`): the RPC secret 32 random bytes as 64 hex
# characters (Garage requires exactly that), the admin token the same, an
# API key id `GK` and 24 hex characters, its secret 64 hex characters.
# The key is imported into the store under that id (media-provision.sh);
# a store never accepts an id twice, so a new key is a new id, and both
# halves change together.
#
# Why a replacement stops its readers first: a container reads its secrets
# when it is created, and a running container whose `type=env` secret is
# gone fails every `podman exec`, its health check included, so three
# checks later HealthOnFailure=kill ends it and every restart fails until
# the secret exists again. --replace therefore stops every unit whose
# Quadlet file names the secret, replaces it in one step (`podman secret
# create --replace`, podman-secret-create(1)), and starts the units again;
# systemd orders the starts by the units' After= lines. From the stop on,
# every way out (a failure, Ctrl-C, a kill) starts again what ran.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$(readlink -f "$0")")/lib.sh"

usage="usage: secret.sh NAME [--replace] [--random HEXBYTES] | secret.sh --generate-missing"

# NAME HEXBYTES [PREFIX] for every credential nobody has to know by heart.
random_secrets=(
  "postgres-password 24"
  "media-rpc-secret 32" "media-admin-token 32"
  "media-api-key 12 GK" "media-api-secret 32"
  "held-rpc-secret 32" "held-admin-token 32"
  "held-api-key 12 GK" "held-api-secret 32"
  "session-signing-seed 32"
)

create() {
  local name=$P-$1 value=$2
  [ -n "$value" ] || die "an empty value is not a secret"
  printf '%s' "$value" | podman secret create "$name" - >/dev/null
  log "created $name"
}

# The secrets a replacement alone cannot change: something else holds the
# old value, and swapping the podman secret would leave the two disagreeing.
refuse_replace() {
  local actors
  case $1 in
    postgres-password)
      die "$P-$1 is not replaced here: Postgres keeps the password in its own catalogue (set once, when the database was created), so the new secret would no longer match it. Change the role's password inside Postgres first (ALTER ROLE), in the same sitting" ;;
    media-api-secret|held-api-secret)
      die "$P-$1 changes only with its key id: secret.sh ${1%-secret}-key --replace" ;;
    restic-password)
      die "$P-$1 is not replaced here: it unlocks the backup repository, whose own key would still need the old one. Add the new password to the repository first (restic key add), then remove the old key" ;;
    genesis-password)
      # deploy.sh's test: the three system actors the bootstrap creates.
      actors=$(genesis_actors) \
        || die "cannot tell whether $COGRA_INSTANCE is bootstrapped ($(ctr postgres) does not answer); $P-$1 is unchanged"
      if [ "$actors" = 3 ]; then
        die "$P-$1 is not replaced here: the bootstrap has read it, and since then it is the genesis account's ordinary password, kept in the database. Change it in the app; the secret can then be removed"
      fi ;;
  esac
}

# The units whose Quadlet file names the secret: the Secret= lines of the
# instance's installed units are the one list of who reads what.
readers() {
  local f
  for f in /etc/containers/systemd/"$P"/*.container; do
    [ -e "$f" ] || continue
    if grep -Eq "^Secret=$P-$1(,|\$)" "$f"; then
      basename "$f" .container
    fi
  done | sed 's/$/.service/'
}

if [ "${1:-}" = --generate-missing ]; then
  for entry in "${random_secrets[@]}"; do
    prefix=
    read -r name bytes prefix <<<"$entry"
    if podman secret exists "$P-$name"; then
      log "$P-$name exists, kept"
    else
      create "$name" "$prefix$(openssl rand -hex "$bytes")"
    fi
  done
  exit 0
fi

name=${1:?$usage}
shift
replace=no
bytes=
while [ $# -gt 0 ]; do
  case $1 in
    --replace) replace=yes; shift ;;
    --random) bytes=${2:?--random needs a byte count}; shift 2 ;;
    *) die "$usage" ;;
  esac
done
case $name in
  cogra-*) die "give the name without the cogra-$COGRA_INSTANCE- prefix: secret.sh ${name#cogra-*-}" ;;
  -*) die "$usage" ;;
esac
# Typed secrets: a generated value is one their reader cannot use (hex is
# no SMTP URL), a password nobody was shown, or the backup store's: made
# on the server and kept nowhere else, it is lost with the server, and every
# backup and spare with it.
case $name in
  smtp-url|genesis-password|restic-password)
    [ -z "$bytes" ] || die "$P-$name is typed, never generated: give no --random and type it at the prompt" ;;
esac

if [ "$replace" = no ]; then
  if podman secret exists "$P-$name"; then
    die "$P-$name exists; to change it: secret.sh $name --replace (it restarts the units that read it)"
  fi
else
  podman secret exists "$P-$name" || die "$P-$name does not exist: create it with secret.sh $name"
  refuse_replace "$name"
  lock_instance
  if [ "$name" = session-signing-seed ]; then
    log "a new session signing seed signs nobody of $COGRA_INSTANCE out: the access tokens already issued stop verifying (they live 15 minutes) and each client refreshes its session. It restarts the rate limits counted by a mail or network address (auth.md \"Tokens\", \"Per-endpoint rate limits\")"
    read -rp "type the instance's name ($COGRA_INSTANCE) to go on: " answer || answer=
    [ "$answer" = "$COGRA_INSTANCE" ] || die "not confirmed; $P-$name is unchanged"
  fi
fi

# A store's API key: both halves are new and generated, nothing is typed.
store=
case $name in
  media-api-key) store=media ;;
  held-api-key) store=media-held ;;
esac
if [ -n "$store" ] && [ "$replace" = yes ]; then
  [ -z "$bytes" ] || die "an API key is generated in Garage's form; give no --random"
  key_prefix=$P-${name%-api-key}
  old_id=$(secret_value "$key_prefix-api-key")
  # Held for the way back when the store refuses the new pair; a shell
  # variable only, never an argument or a log line.
  old_secret=$(secret_value "$key_prefix-api-secret")
  new_id=GK$(openssl rand -hex 12)
  new_secret=$(openssl rand -hex 32)
  mapfile -t units < <({ readers "${name%-key}-key"; readers "${name%-key}-secret"; } | sort -u)
else
  if [ -n "$bytes" ]; then
    value=$(openssl rand -hex "$bytes")
  else
    IFS= read -rsp "value for $P-$name: " value
    echo >&2
  fi
  [ -n "$value" ] || die "an empty value is not a secret"
  # A value pasted from a CRLF source keeps its carriage return, which
  # `read` does not strip and no reader expects.
  [[ $value != *$'\r'* ]] || die "the value holds a carriage return (pasted from a CRLF source?); nothing was stored in $P-$name"
  case $name in
    *-rpc-secret)
      [[ $value =~ ^[0-9a-f]{64}$ ]] || die "a store's RPC secret is 64 hex characters (Garage requires 32 bytes): secret.sh $name --replace --random 32" ;;
    # The API decodes it as hex and requires 32 bytes, or refuses to start
    # (crates/api/src/main.rs, auth_config).
    session-signing-seed)
      [[ $value =~ ^[0-9a-fA-F]{64}$ ]] || die "the session signing seed is 64 hex characters (the API requires 32 bytes of hex): secret.sh $name --replace --random 32" ;;
    # garage_admin hands the token to curl inside a quoted config line.
    *-admin-token)
      [[ $value =~ ^[0-9a-f]{64}$ ]] || die "a store's admin token is 64 hex characters, the form --generate-missing makes: secret.sh $name --replace --random 32" ;;
    smtp-url)
      [[ $value =~ ^smtps?:// ]] || die "the SMTP URL starts with smtp:// or smtps:// (deployment.md \"Configuration\")" ;;
  esac
  if [ "$replace" = no ]; then
    create "$name" "$value"
    exit 0
  fi
  mapfile -t units < <(readers "$name")
fi

# Only what ran is started again; a reader stopped on purpose stays so.
running=()
for u in "${units[@]}"; do
  case $(systemctl is-active "$u" || true) in
    active|activating|reloading) running+=("$u") ;;
    *) log "$u is not running; it reads the new value when it is next started" ;;
  esac
done

# From here on every exit starts again what ran, and says which unit did
# not come back. A signal ends the script through the same exit.
finished=no
bring_back() {
  local rc=$? u down=()
  trap - EXIT
  # A second Ctrl-C must not cut the way back short.
  trap '' INT TERM HUP
  if [ "$finished" = no ] && [ "${#running[@]}" -gt 0 ]; then
    log "starting again what ran: ${running[*]}"
    systemctl start "${running[@]}" || true
    for u in "${running[@]}"; do
      [ "$(systemctl is-active "$u" || true)" = active ] || down+=("$u")
    done
    if [ "${#down[@]}" -gt 0 ]; then
      log "ERROR: not running again: ${down[*]}; see systemctl status ${down[*]}"
      [ "$rc" -ne 0 ] || rc=1
    fi
  fi
  if [ "$rotation" = partial ]; then
    log "ERROR: the rotation stopped part way (old key $old_id, new key $new_id): the API's secrets and $(ctr "$store")'s keys may disagree. Run secret.sh $name --replace again; it ends with the store holding exactly the API's key"
  fi
  exit "$rc"
}
rotation=
trap bring_back EXIT
trap 'log "interrupted"; exit 130' INT TERM HUP

if [ "${#units[@]}" -eq 0 ]; then
  log "no unit of $COGRA_INSTANCE reads $P-$name; the new value counts where it is next read"
else
  log "units that read $P-$name, stopped for the replacement: ${units[*]}"
  timed "stop" systemctl stop "${units[@]}" \
    || die "${units[*]} did not all stop, so $P-$name was not replaced: $(for u in "${units[@]}"; do printf '%s=%s ' "$u" "$(systemctl is-active "$u" || true)"; done)"
fi

if [ -n "$store" ]; then
  # One step per half, so neither is ever missing. The store's init
  # imports the new key and grants it the buckets (media-provision.sh).
  # Then every other key the provisioning made goes: the init imports
  # under the name `cogra-api` only, so that name is what attributes a key
  # to it; a key of any other name is never touched. A run that stopped
  # part way and runs again ends in the same state: one key, the API's.
  log "old key $old_id, new key $new_id"
  # The way back from any failure once a secret holds the new pair: the
  # old pair into the secrets before the API starts again (bring_back), so
  # it returns on a key the store still holds; no key is deleted.
  #   way_back <what failed>
  way_back() {
    { printf '%s' "$old_id" | podman secret create --replace "$key_prefix-api-key" - >/dev/null \
      && printf '%s' "$old_secret" | podman secret create --replace "$key_prefix-api-secret" - >/dev/null; } \
      || die "$1, and putting the old pair $old_id back failed too: the API restarts on a pair the store may refuse"
    rotation=reverted
    die "$1; the old pair $old_id is back in the API's secrets and no key was deleted. Run secret.sh $name --replace again once the cause is fixed; it also removes the key $new_id if the store imported it"
  }
  rotation=partial
  printf '%s' "$new_id" | podman secret create --replace "$key_prefix-api-key" - >/dev/null \
    || die "the replacement of $key_prefix-api-key failed"
  printf '%s' "$new_secret" | podman secret create --replace "$key_prefix-api-secret" - >/dev/null \
    || way_back "the replacement of $key_prefix-api-secret failed after its key id was replaced"
  unset new_secret
  log "replaced $key_prefix-api-key and $key_prefix-api-secret (new key $new_id)"
  timed "import of the new key $new_id ($(unit "$store-init"))" systemctl restart "$(unit "$store-init")" \
    || way_back "the store did not import the new key $new_id (systemctl status $(unit "$store-init"))"
  out=$(garage_admin "$(ctr "$store")" "$key_prefix" GET /v2/ListKeys) || way_back "cannot list $(ctr "$store")'s keys"
  [ "$(admin_status "$out")" = 200 ] || way_back "ListKeys on $(ctr "$store") answered $(admin_status "$out")"
  # The new id reaches jq through its environment (jq's $ENV), never as an
  # argument: no key id on a command line.
  mapfile -t stale < <(admin_body "$out" | NEW_ID=$new_id jq -r '.[] | select(.name == "cogra-api" and .id != $ENV.NEW_ID) | .id')
  admin_body "$out" | NEW_ID=$new_id jq -e 'any(.[]; .id == $ENV.NEW_ID)' >/dev/null \
    || way_back "$(ctr "$store") does not hold the new key $new_id after the import"
  # One signed S3 call with the new pair, as the API will make it (rclone
  # reads both halves from the podman secrets), before any old key goes.
  # A listing proves read on one bucket; the init grants read and write
  # together. The small bucket, so the listing stays short while the API
  # is stopped: the carried one on the live store.
  load_env buckets.env
  case $store in
    media) probe_bucket=$MEDIA_CARRIED_BUCKET ;;
    media-held) probe_bucket=$MEDIA_HELD_BUCKET ;;
  esac
  timed "signed S3 listing with the new key $new_id" \
    rclone_run "$key_prefix" "$P-internal" "cogra-$store" -- lsf --max-depth 1 --s3-no-check-bucket "s:$probe_bucket" >/dev/null \
    || way_back "the signed S3 call with the new key $new_id failed"
  unset old_secret
  for k in "${stale[@]}"; do
    out=$(garage_admin "$(ctr "$store")" "$key_prefix" POST "/v2/DeleteKey?id=$k") || die "cannot delete key $k from $(ctr "$store")"
    [ "$(admin_status "$out")" = 200 ] || die "deleting key $k from $(ctr "$store") answered $(admin_status "$out")"
    log "deleted key $k from $(ctr "$store")"
  done
  rotation=
  log "$(ctr "$store") holds one cogra-api key, $new_id"
else
  # One step, so the secret is never missing: a failed replacement leaves
  # the old value, and the units start again on it.
  printf '%s' "$value" | podman secret create --replace "$P-$name" - >/dev/null \
    || die "the replacement of $P-$name failed; it holds its old value"
  unset value
  log "replaced $P-$name"
fi

if [ "${#running[@]}" -gt 0 ]; then
  timed "start" systemctl start "${running[@]}" || die "a reader did not start again"
fi
finished=yes
