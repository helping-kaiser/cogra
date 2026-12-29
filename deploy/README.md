# The production tree · `guide:repo:deploy`

Everything that runs CoGra on a production host: the images, the
Quadlet units, the proxy, the env and instance templates, the host
firewall, and the operator scripts. One tree serves both instances,
`prod` and `staging`: `scripts/install.sh <instance>` renders a copy
for one. The reasoning, the topology and the bring-up checklist are in
[docs/implementation/deployment.md](../docs/implementation/deployment.md);
this file is the map and the commands. `<i>` is the instance, `<c>`
the 12-hex commit tag of the images.

## Layout

| Path | Installed to | What |
|---|---|---|
| `Containerfile.api`, `Containerfile.web`, `web.containerignore` | — | the two app images (the ranker's is `crates/ranker-server/Containerfile`) |
| `instances/<i>.env.example` | `/etc/cogra/<i>/instance.env` (0600), only when the administrator has placed none | the instance file's template, documentation values only; install.sh stops until they are replaced |
| `quadlet/` | `/etc/containers/systemd/cogra-<i>/` | one `.container` per service and the two networks, rendered as `cogra-<i>-*` |
| `proxy/Caddyfile` | `/etc/cogra/<i>/Caddyfile` | routing and TLS |
| `env/*.env.example` | `/etc/cogra/<i>/*.env` (0600) | every unit's configuration; no secrets |
| `media/provision.sh` | `/usr/local/libexec/cogra/<i>/media-provision.sh` | the stores' provisioning, run on the host by the two init services |
| `media/garage-media.toml`, `media/garage-held.toml` | `/etc/cogra/<i>/` | the two Garage stores' configuration; no secrets |
| `health/http-health.sh` | `/usr/local/bin/http-health` in the API image; `/usr/local/libexec/cogra/<i>/http-health` for the ranker | the HTTP health probe |
| `web/healthcheck.mjs` | `/app/healthcheck.mjs` in the web image | the web health probe |
| `scripts/` | `/usr/local/libexec/cogra/<i>/` | install, secrets, bootstrap, deploy, backup, restore, downloads, alerts |
| `systemd/` | `/etc/systemd/system/cogra-<i>-*` | the backup, restore-drill, disk-watch, log-alert and media-cleanup timers; the stores' provisioning; the data check; the drill's cleanup at boot; the alert hook |
| `host/journald-cogra.conf` | `/etc/systemd/journald.conf.d/cogra.conf` | the journal's retention and size cap, one for the host |
| `host/history-cogra.sh` | `/etc/profile.d/cogra-history.sh`, by the administrator | how many typed commands a shell's history keeps |
| `host/nftables.conf` | `/etc/sysconfig/nftables.conf`, by the administrator | the host firewall, beside podman's tables |
| `host/nftables-own-table.conf` | `/etc/systemd/system/nftables.service.d/10-own-table.conf`, by the administrator | a reload or stop of `nftables.service` touches only the host's table |

An instance's data lives under `<data root>/cogra/` on its own
filesystem; its scripts' state, `deploys.log` included, under
`<data root>/cogra/state/`, and the files it serves at `/downloads`
under `<data root>/cogra/downloads/`.

## Build and ship (off the box)

```bash
make deploy-images            # cogra-{api,web,ranker}:<c>, from a clean tree
podman save -m cogra-api:<c> cogra-web:<c> cogra-ranker:<c> | ssh <host> sudo podman load
git archive <c> deploy | ssh <host> 'rm -rf ~/cogra-<c> && mkdir -p ~/cogra-<c> && tar -x -C ~/cogra-<c>'
```

## Once per host (as the administrator, through sudo)

```bash
sudo install -m 0600 ~/cogra-<c>/deploy/host/nftables.conf /etc/sysconfig/nftables.conf
sudo install -d /etc/systemd/system/nftables.service.d
sudo install -m 0644 ~/cogra-<c>/deploy/host/nftables-own-table.conf /etc/systemd/system/nftables.service.d/10-own-table.conf
sudo restorecon -R /etc/sysconfig/nftables.conf /etc/systemd/system/nftables.service.d
sudo systemctl daemon-reload && sudo systemctl reload nftables
sudo install -m 0644 ~/cogra-<c>/deploy/host/history-cogra.sh /etc/profile.d/cogra-history.sh
sudo sed -i -e '1{/^# CoGra/!s/^/# CoGra pins the three limits of the log files (deployment.md "Logs").\n/}' \
  -e 's/^max_log_file = .*/max_log_file = 8/' -e 's/^num_logs = .*/num_logs = 5/' \
  -e 's/^max_log_file_action = .*/max_log_file_action = ROTATE/' /etc/audit/auditd.conf
sudo restorecon /etc/profile.d/cogra-history.sh /etc/audit/auditd.conf
sudo auditctl --signal reload
sudo systemctl disable var-srv-prod.mount var-srv-test.mount              # the data filesystems: wanted,
sudo systemctl add-wants local-fs.target var-srv-prod.mount var-srv-test.mount  # never required
sudo podman pull docker.io/library/postgres:19-alpine docker.io/dxflrs/garage:v2.6.0 \
  docker.io/library/caddy:2.11.7-alpine docker.io/restic/restic:0.18.1 docker.io/rclone/rclone:1.76.1
```

Each instance's address sits on the host's interface (NetworkManager:
`nmcli connection modify <connection> +ipv6.addresses <address>/64`,
then `nmcli device reapply <device>`), with an `AAAA` record for the
instance's domain.

## First install of an instance (staging first, then prod)

```bash
sudo install -d -m 0755 /etc/cogra/<i>
sudo install -m 0600 <the instance file> /etc/cogra/<i>/instance.env   # the administrator's, never in the repository
sudo bash ~/cogra-<c>/deploy/scripts/install.sh <i>                   # units, scripts, templates into place
sudoedit /etc/cogra/<i>/*.env                                          # GENESIS_EMAIL, the ntfy topic in alert.env
sudo /usr/local/libexec/cogra/<i>/secret.sh --generate-missing
sudo /usr/local/libexec/cogra/<i>/secret.sh smtp-url                   # over ssh -t: a silent prompt
sudo /usr/local/libexec/cogra/<i>/secret.sh genesis-password
sudo /usr/lib/systemd/system-generators/podman-system-generator --dryrun >/dev/null && echo units ok
sudo /usr/local/libexec/cogra/<i>/bootstrap.sh <c>                     # over ssh -t, before the API ever starts; keep the recovery code
sudo /usr/local/libexec/cogra/<i>/deploy.sh --no-backup <c>            # while there is no backup target (D-5)
sudo systemctl enable --now cogra-<i>-disk-watch.timer cogra-<i>-log-alert.timer
```

Once a backup target exists (D-5):

```bash
sudoedit /etc/cogra/<i>/backup.env                                     # RESTIC_REPOSITORY
sudo /usr/local/libexec/cogra/<i>/secret.sh restic-password --random 32
sudo /usr/local/libexec/cogra/<i>/backup.sh --init
sudo systemctl enable --now cogra-<i>-backup.timer cogra-<i>-restore-drill.timer   # nightly pair; monthly drill
sudo /usr/local/libexec/cogra/<i>/backup.sh --tag first && sudo /usr/local/libexec/cogra/<i>/restore.sh drill
```

## Every release

After build and ship. `install.sh` re-renders every file; a changed
unit or mounted file takes effect when its unit restarts, and
`deploy.sh` restarts only web, ranker and the API: a release that
changes the proxy's or the database's unit or files needs `sudo
systemctl restart cogra-<i>-proxy` or `cogra-<i>-postgres` (the
database's in a deploy window). `install.sh` enables the restore
drill's timer wherever the backup timer is enabled. To keep the drill
off, mask its timer by hand (`systemctl mask` refuses while the
rendered file is there), and `install.sh` leaves it masked:

```bash
sudo systemctl disable --now cogra-<i>-restore-drill.timer
sudo ln -sf /dev/null /etc/systemd/system/cogra-<i>-restore-drill.timer && sudo systemctl daemon-reload
```

```bash
sudo bash ~/cogra-<c>/deploy/scripts/install.sh staging && sudo bash ~/cogra-<c>/deploy/scripts/install.sh prod
sudo /usr/local/libexec/cogra/staging/deploy.sh <c>   # backup, retag, migrate, smoke; --no-backup without a target
sudo /usr/local/libexec/cogra/staging/download.sh ~/<app file> app-debug.apk   # where the instance serves the phone app
# hand test staging, then:
sudo /usr/local/libexec/cogra/prod/deploy.sh <c>
sudo podman exec -i cogra-prod-api release publish --component web --version <v> --notes-file /dev/stdin < notes.txt
```

## The phone app's download

The web's link is `/downloads/app-debug.apk`; the proxy serves what was
put up under that name, and 404 when nothing was. No restart:

```bash
sudo /usr/local/libexec/cogra/<i>/download.sh <file> app-debug.apk     # put up or replace; logs size and sha256
sudo /usr/local/libexec/cogra/<i>/download.sh --remove app-debug.apk   # take down
```

## Rollback

```bash
sudo /usr/local/libexec/cogra/<i>/deploy.sh --rollback-to <previous>                          # no migration since
sudo /usr/local/libexec/cogra/<i>/deploy.sh --rollback-to <previous> --restore <snapshot>     # across a migration: ends stopped
# check what happened since the snapshot, as the restore lists it (deployment.md "Rollback"), then the line it printed, on the commit it names:
sudo /usr/local/libexec/cogra/<i>/deploy.sh --rollback-to <previous>
# delete and remove again what the list names, then drop the replaced database:
sudo /usr/local/libexec/cogra/<i>/restore.sh clean
```

The pre-deploy snapshot of every deploy is in
`<data root>/cogra/state/deploys.log`.

## Changing a secret

```bash
sudo /usr/local/libexec/cogra/<i>/secret.sh smtp-url --replace              # over ssh -t: a silent prompt
sudo /usr/local/libexec/cogra/<i>/secret.sh media-rpc-secret --replace --random 32
sudo /usr/local/libexec/cogra/<i>/secret.sh media-api-key --replace          # a new API key for the live store
```

It stops the units that read the secret, replaces it and starts them
again; never `podman secret rm` a secret a running unit reads. It
refuses `postgres-password`, `restic-password`, and `genesis-password`
once the instance is bootstrapped (deployment.md "Configuration").

## Looking around

```bash
systemctl list-units 'cogra-*'
sudo journalctl -u cogra-prod-api -f
sudo podman exec -it cogra-prod-postgres psql -U cogra -d cogra
sudo podman exec cogra-prod-media /garage bucket list
sudo podman exec cogra-prod-media-held /garage bucket info cogra-media-held
```
