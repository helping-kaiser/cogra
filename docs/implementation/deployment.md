# Deployment · `spec:implementation:deployment`

How CoGra runs in production: as **instances**, each one container
per service under systemd with its own Caddy as the only door in.
There are two, **prod** and **staging**, and today one rented host
carries both: the present arrangement, not a constraint, since the
two share nothing but the host. The artifacts live in
[`deploy/`](../../deploy/README.md); this doc is their reasoning and
the procedures that use them — deploy, rollback, backup, restore,
and the bring-up checklist that turns a rented box into an instance.
Development runs the same services through compose
([development.md](development.md)); the production units mirror its
services and names one for one, so the two stay comparable.

Both instances run on the L1 stand-in
([roadmap.md](roadmap.md)): each instance's `l1_*` tables live in the
same Postgres as everything else of that instance, which shapes the
backup rules below.

---

## Topology

One instance:

```
                 Internet
                    │ 80/443 on the instance's own address (and 22 for ssh, key-only)
           ┌────────▼─────────┐
           │   cogra-proxy    │  Caddy: ACME TLS, HTTP→HTTPS, the one ingress
           └─┬──────┬───────┬─┘
  /graphql   │      │       │  everything else
  /media/uploads*   │ /media/* (GET/HEAD)
           ┌─▼───┐  │   ┌───▼─────┐
           │ api │  │   │   web   │  next start; SSR GraphQL via the proxy's :8081
           └┬┬┬┬─┘  │   └─────────┘
            │││└────▼──────────┐
            │││  cogra-media   │  live + carried buckets
            ││└─► cogra-media-held   held bucket, its own instance
            │└──► cogra-postgres     the one store, l1_* included
            ├───► cogra-ranker       its own pod; slice reads via :8081
            └───► SMTP submission    egress only
   host timers: backup pair, backup watch, restore drill, disk watch, log alert; data check at boot; off-box probe
```

The boxes carry the containers' short names: each container answers
to its compose name inside its instance's networks. `<i>` below is the
instance, `prod` or `staging`.

| Unit | Image | Networks | Host ports |
|---|---|---|---|
| `cogra-<i>-proxy` | `caddy:2.11.7-alpine` | edge, internal | 80, 443/tcp, 443/udp on the instance's address |
| `cogra-<i>-web` | `cogra-web:deployed-<i>` | edge | none |
| `cogra-<i>-api` | `cogra-api:deployed-<i>` | edge, internal | none |
| `cogra-<i>-ranker` | `cogra-ranker:deployed-<i>` | internal | none |
| `cogra-<i>-postgres` | `postgres:19-alpine` | internal | none |
| `cogra-<i>-media` | `dxflrs/garage:v2.6.0` | internal | none |
| `cogra-<i>-media-held` | `dxflrs/garage:v2.6.0` | internal | none |
| `cogra-<i>-media-init`, `cogra-<i>-media-held-init` | none: host one-shots that drive the stores through `podman exec` | none | none |

Every service is a **Quadlet** unit — a `.container` or `.network`
file the podman systemd generator turns into a service, the form
podman documents in place of the deprecated `podman generate
systemd` (`podman-systemd.unit(5)`). systemd orders, restarts and
boots them; nothing depends on compose in production. The host runs
Fedora CoreOS with podman 6.2; podman runs rootful, the units are
root's system units, and every container's ids are mapped into its
instance's service account (below), with non-root users inside the
application images.

The ranker is its own container on the internal network, never part
of the API process ([miner-api.md](miner-api.md)). The API relays
`feedRanking` to it over `RANKER_URL`; it reads the slice back
through the proxy (see [Routing](#routing)).

### The host

Each instance takes three things from the host, set up by its
administrator outside this tree; `install.sh` checks each before it
renders anything:

- **A service account** (`svc-prod`, `svc-test`) with exactly one
  subordinate id range of at least 65 536 ids in `/etc/subuid` and
  `/etc/subgid`. Every container of the instance maps its ids into
  that range (`SubUIDMap=`, `SubGIDMap=`), and so does every helper
  container the scripts start: container root is not host root, and
  what the instance writes belongs to its account's ids alone.
- **A slice** (`production.slice`, `testbuild.slice`) every unit
  and helper container of the instance runs in: the instance's
  resource ceiling, so staging cannot starve prod.
- **A data filesystem** of its own, mounted at the instance's data
  root (`/var/srv/prod`, `/var/srv/test`), owned by the account, mode
  `0700`. Every byte of the instance's data lives under
  `<data root>/cogra`: the database, both stores, Caddy's
  certificates, the backup staging, the deploy log, the files served
  for download, and the API's `/tmp` (upload parts, transcoding
  scratch). Its backups lie beside that, in `<data root>/backups`
  ([The store](#the-store)). A burst of uploads or a
  full staging disk therefore fills that instance's filesystem, never
  another instance's and never the root filesystem's `/var`, which
  the OS and the engine share.

The data is bind-mounted, not kept in podman's named volumes: the
engine keeps those under its one storage root on the root
filesystem, and moving that path is one setting for every instance,
so it cannot give each instance a filesystem of its own.
`install.sh` creates the directories owned by the account's mapped
root (the range's first id); each container sets its own ownership
below that. Each data mount carries `z`, the shared SELinux container
label, and every unit that mounts data carries
`RequiresMountsFor=<data root>`: when the filesystem is missing, the
unit holds back instead of writing to the root filesystem.

The data filesystems are **wanted, not required**, by
`local-fs.target`. A required filesystem that fails to mount takes the
whole host into emergency mode, every instance and SSH with it;
wanted, it holds back only the units that need it. A mount unit's own
`[Install]` section may say `RequiredBy=local-fs.target`, so an
`enable` or a preset brings the requirement back: `install.sh` warns
whenever systemd has the requirement loaded.

### Two instances

| | prod | staging |
|---|---|---|
| Role | production | where a release is hand-tested before prod gets it: open on the internet, registration by invite, made-up data |
| Front | its own domain, on its own address | its own domain, on its own address |
| Service account | `svc-prod` | `svc-test` |
| Slice | `production.slice` | `testbuild.slice` |
| Data root | `/var/srv/prod` | `/var/srv/test` |

Each has its own proxy, database, stores, secrets and container
networks; the host, which carries both today, is all they share.
**One unit set serves both.** The repository holds one set
of units, scripts and templates carrying `@TOKEN@`s; `install.sh
<instance>` reads the instance's file
([Configuration](#configuration)) and renders a complete copy for
that instance alone:

| Rendered to | What |
|---|---|
| `/etc/cogra/<i>/` | the instance file, the env files, the Caddyfile, `well-known/` |
| `/etc/containers/systemd/cogra-<i>/` | the Quadlet units, `cogra-<i>-*.service` |
| `/etc/systemd/system/cogra-<i>-*` | the timers, the data check and the alert hook |
| `/usr/local/libexec/cogra/<i>/` | the operator scripts and the helpers the units mount |
| `<data root>/cogra/` | the data directories |
| `<data root>/backups/` | the backup store's two folders |

Nothing outside paths that carry the instance is written except the
shared journal cap, so installing staging never changes a file prod
runs from, and staging is where a changed unit is tried first. Quadlet
templates (`foo@.container` with per-instance drop-ins) would serve
both instances from one file: a unit changed for staging would change
prod's at the next daemon-reload. `install.sh` also refuses an
instance file that shares a domain, address, data root, account,
slice or subnet with another instance's.

Run again on an installed instance, `install.sh` re-renders every file
in place; a changed unit or mounted file (the Caddyfile, the stores'
configuration) takes effect when its unit next restarts. `deploy.sh`
restarts only web, ranker and the API, so a change to the proxy's or
the database's unit or files needs `systemctl restart cogra-<i>-proxy`
or `cogra-<i>-postgres` by the administrator, the database's in a
deploy window (the API's connections drop). Where the backup timer is
enabled, `install.sh` also enables the restore drill's timer.

**Names.** Every name an instance owns carries it: units
(`cogra-<i>-api.service`), containers (`cogra-<i>-api`), networks
(`cogra-<i>-edge`, `cogra-<i>-internal`), secrets
(`cogra-<i>-<name>`), the image tag (`:deployed-<i>`), restic's host
and tag (`cogra-<i>`), and the restore drill's scratch names
(`cogra-<i>-drill-*`). Inside its own networks each container also
answers to its short name (`NetworkAlias=cogra-api`, and so on), so
the Caddyfile, the env files and the web image's built-in upstreams
are the same for every instance; an alias is scoped to its network,
and the instances share none.

### Networks and the host firewall

Two networks per instance split what may reach what. **Internal** is
a podman `--internal` network — no route off the host — holding
Postgres, both stores, the ranker, and the API and proxy that reach
them. **Edge** holds the proxy, the web server and the API: the
members that take the proxy's traffic or need a way out (ACME, SMTP
submission, the HIBP range API). Postgres and the stores therefore
cannot dial out at all, and nothing but the proxy is published.

The networks are **IPv6 only**, like the host, which has no IPv4:
each carries one subnet from the instance file and no `IPv6=true`,
which podman reads as dual stack and answers with an IPv4 subnet
beside the given one. The services listen on IPv6 (`API_HOST=[::]`,
`RANKER_BIND=[::]:8090`, the web image's `--hostname ::`). netavark
masquerades the edge subnet, so the members' outbound connections
leave through the host's address.

**Two fronts.** Each proxy publishes 80 and 443 (TCP, and UDP for
HTTP/3) on its instance's address only (`PublishPort=[<address>]:443:443`),
so the two proxies share the host without sharing a socket. Each
domain has an `AAAA` record on its instance's address and no `A`
record.

**The host firewall** is
[`deploy/host/nftables.conf`](../../deploy/host/nftables.conf), the
administrator's, shared by everything on the host; `install.sh` warns
when the host's copy differs. It owns one table, `inet host`, and
replaces it with `destroy table` and the table: a `flush ruleset`
would also delete netavark's tables, and every published port and
every container's way out would stay dead until `podman network
reload --all`. Fedora's `nftables.service` reloads and stops with a
`flush ruleset` of its own, so the drop-in
[`nftables-own-table.conf`](../../deploy/host/nftables-own-table.conf)
makes a reload load the host file alone and a stop remove the host
table alone. The rules:

- **input** admits SSH, ICMP, DHCP replies, and DNS from the
  containers: they ask aardvark-dns, podman's resolver, on their
  network's gateway address — only from podman's bridges, only on
  port 53, and only to an address of the bridge the query came in on,
  so a container asks its own network's resolver and never the other
  instance's. The proxies' 80 and 443 never reach this chain: netavark
  rewrites them in prerouting, and they cross the forward hook, where
  its rules open exactly what a unit publishes.
- **forward** drops every new connection routed into a podman bridge
  except to a published port, whether it comes from another bridge
  or from the uplink, and anything conntrack calls invalid or leaves
  untracked. netavark isolates the edge networks from each other, but
  an internal network has no forward rules of its own; this is what
  keeps one instance out of the other's database. Replies to the
  containers' own outbound connections pass.
- **output** rejects a connection from a host process other than
  root into the container networks: the host's other accounts reach
  an instance through its public address, as anyone else does.

---

## Images

| Image | Built from | Contents |
|---|---|---|
| `cogra-api` | [`deploy/Containerfile.api`](../../deploy/Containerfile.api) | `api`, `bootstrap`, `release`, `account`, `content` on Ubuntu 24.04 with its `ffmpeg` and `ca-certificates`; the migrations directory, read only; user `cogra` (10001) |
| `cogra-web` | [`deploy/Containerfile.web`](../../deploy/Containerfile.web) | the `next build` output and production dependencies on Node 24.18.0 (`web/.nvmrc`); user `node` |
| `cogra-ranker` | [`crates/ranker-server/Containerfile`](../../crates/ranker-server/Containerfile) | `cogra-ranker` on Debian slim; user `ranker` |

`make deploy-images` builds all three from a clean tree, tagged with
the commit (`cogra-api:<12-hex>`), and stamps the full hash into each
image's `org.opencontainers.image.revision` label. `CONTAINER`
selects the CLI ([development.md](development.md#environment-variables)).
The images are built off the box and shipped as an archive, the
administrator loading them through sudo:

```bash
podman save -m cogra-api:<c> cogra-web:<c> cogra-ranker:<c> | ssh <host> sudo podman load
```

The `deploy/` tree travels the same way, `git archive <c> deploy`
unpacked in the administrator's home, so the host needs no route to
the repository's remote.

`l1-dev` is not in the API image: its money and clock surfaces are
development tools. The runtime is Ubuntu for its `ffmpeg`, which
carries the encoders and filters the ingest worker's startup probe
asks for; `ca-certificates` is required because the SMTP transport
and the breach check verify TLS against the OS trust store. The web
image runs `next start` directly, on IPv6 (`--hostname ::`) — TLS is
the proxy's, and `web/scripts/prod.mjs` is the dev machine's TLS
front. Its build bakes the production upstreams into
`next.config.ts`'s rewrites, which the proxy pre-empts, so they are
only a correct fallback.

**Units never name a commit.** Each application unit runs
`localhost/cogra-<component>:deployed-<i>`; a deploy of an instance
retags a loaded commit image as that instance's `:deployed-<i>` and
restarts the unit. The unit files stay identical across releases,
and a staging deploy never moves the tag prod runs. The public images
(Postgres, Garage, Caddy, and restic and rclone for the backups) are pinned in
the units and `backup.env` and pulled by hand from `docker.io` at
bring-up; every unit sets `Pull=never`, and nothing auto-updates.
Both instances run from the same images; only their tags differ.

---

## Configuration

Each instance's configuration is a directory of its own,
`/etc/cogra/<i>/` (root, files `0600`).

**The instance file**, `instance.env`, is what makes an instance:
`INSTANCE`, `COGRA_DOMAIN`, `ACME_EMAIL`, `LISTEN_ADDR` (the address
its proxy publishes on), `TLS`, `DATA_ROOT`, `SERVICE_ACCOUNT`,
`SLICE`, and the two subnets `EDGE_SUBNET` and `INTERNAL_SUBNET`
(unique local addresses, one `/64` per network). The repository holds
only templates,
[`deploy/instances/<i>.env.example`](../../deploy/instances/), with
documentation values (addresses in `2001:db8::/32`, `example.org`);
the real file, with the server's address and the domain, is the
administrator's and stays out of the repository. Without one,
`install.sh` copies the template into place and stops until its
documentation values are replaced. The host's copy is the instance's
truth and is never overwritten. `TLS=acme` has Caddy obtain a public
certificate; `TLS=internal` has it issue its own, for a machine the
public CA cannot reach.

Non-secret configuration is one env file per unit beside it,
installed from the templates in [`deploy/env/`](../../deploy/env/),
which document every value they set; `install.sh` writes a template
only where the instance has no file yet and fills in the instance's
domain as it does. `proxy.env` alone is rewritten from the instance
file on every run. Bucket names live in `buckets.env` alone and are
read by every unit that names a bucket. Podman reads these files
literally: no quotes around values. The few the scripts also source
(`instance.env`, `backup.env`, `alert.env`, `buckets.env`) carry no
spaces either.

Secrets are **podman secrets**, one set per instance, named
`cogra-<i>-<name>` and handed to containers as environment variables
through Quadlet's `Secret=…,type=env,target=…` (restic's password and
the stores' RPC secrets and admin tokens as `0600` files). They never
sit in the repository, an env file, a unit file or a program's
arguments. Every secret has an off-box copy in the
operator's password manager: a rebuilt box must be able to read its
own backups.

| Secret `<name>` | Read by | Notes |
|---|---|---|
| `postgres-password` | postgres (`POSTGRES_PASSWORD`), api (`PGPASSWORD`) | The API's `DATABASE_URL` names no password; sqlx reads libpq's `PGPASSWORD` under it, so one secret serves both sides |
| `media-rpc-secret`, `media-admin-token` | cogra-media (files), its init | The live store's RPC secret (what its CLI authenticates with) and admin API token; 64 hex characters each |
| `media-api-key`, `media-api-secret` | api (`MEDIA_ACCESS_KEY_ID`, `MEDIA_SECRET_ACCESS_KEY`), the backup | Imported into the live store by its init: read and write on the live and carried buckets, never owner. The id is `GK` and 24 hex characters, the secret 64 |
| `held-rpc-secret`, `held-admin-token` | cogra-media-held (files), its init | The held store's own |
| `held-api-key`, `held-api-secret` | api (`MEDIA_HELD_ACCESS_KEY_ID`, `MEDIA_HELD_SECRET_ACCESS_KEY`), the backup | Imported into the held store: read and write on the held bucket |
| `session-signing-seed` | api (`SESSION_SIGNING_SEED`) | 32 bytes of hex. A new seed ends no session: the access tokens already issued stop verifying (they live 15 minutes) and each client refreshes ([auth.md](auth.md#tokens)). It restarts the rate limits counted by a mail or network address ([auth.md](auth.md#per-endpoint-rate-limits)) |
| `smtp-url` | api (`SMTP_URL`) | The mail provider's credential; it names the server by host name, not by an IPv6 literal. Where the hosting provider blocks outgoing ports 25 and 465, it submits on 587 with STARTTLS required: `smtp://<user>:<password>@<host>:587?tls=required` |
| `genesis-password` | bootstrap, once | Afterwards an ordinary account password |
| `restic-password` | the backup pair, the restore | Mounted as a file in the restic container; without it every backup is unreadable |

Backend credentials for the backup repository, where its backend
reads them from the environment, sit in a root-only env file named by
`BACKUP_CREDENTIALS_FILE` in `backup.env`.

Every secret is created with `secret.sh`, from a silent prompt or
generated, so it never lands in shell history and carries **no
trailing newline**: `echo x | podman secret create` stores `x\n`, and
a credential its two consumers read differently — the API and the
store its key was imported into — refuses every request. `secret.sh
--generate-missing` creates every random credential the instance
lacks (the table's first six rows) in the forms Garage uses; the
typed ones by name, from the prompt: `secret.sh smtp-url`. The
operator makes `restic-password` in the password manager first and
pastes it in, and `secret.sh` refuses to generate it: a password that
is only on the server is lost with the server, and with it every
backup and every spare copy of one.

A secret that exists changes only through `secret.sh <name> --replace`
(prompt or `--random`): it stops the units whose Quadlet file names
the secret, replaces it in one step and starts them again, and on any
failure or interruption after the stop it starts again what ran. A
running container whose environment secret is removed fails every
`podman exec`, its health check included, so it is killed and no start
succeeds until the secret exists again. A store never accepts a key id
twice, so `secret.sh media-api-key --replace` (or `held-api-key`)
makes a new key: with the API stopped it generates both halves, has
the store's init import and grant them, lists a bucket with the new
pair over S3, deletes every other key the provisioning imported (name
`cogra-api`), and starts the API; when a step after the secrets'
replacement fails (the import, the key listing, the signed call), the
old pair goes back into the secrets and no key is deleted, so the API
returns on its old key, and the command says so. Run again after an
interruption, it ends the same way. Typed secrets (`smtp-url`,
`genesis-password`, `restic-password`) take no `--random`, and the
seed, the RPC secrets and the admin tokens must be 64 hex characters
before anything stops; a typed value holding a carriage return is
refused.
`--replace` refuses `postgres-password` and
`restic-password`, whose old value Postgres or the backup repository
still holds, and `genesis-password` once the instance is bootstrapped
(the genesis account's password then lives in the database and changes
in the app); it asks before a new `session-signing-seed`, which
restarts the address-counted rate limits and signs nobody out.

The production values that differ from development, beside the
origins and endpoints:

- `CLIENT_IP_SOURCE=RightmostXForwardedFor` — sound because the proxy
  is the sole ingress ([auth.md](auth.md#rate-limiting)).
- `L1_EPOCH_CLOSE_INTERVAL_SECS=3` — on the stand-in an unset clock
  closes no epoch at all, so writes would never land. Three seconds is
  the cadence the pending states were tested against; an epoch closes
  on every tick, empty or not.
- `MAILER=smtp` with `MAIL_FROM` on the instance's domain; no
  `DEV_MAILER_LOG`, so no token log file exists on the disk.
- `API_HOST=[::]` and `RANKER_BIND=[::]:8090`: the container networks
  are IPv6 only.
- `RUST_LOG=info` and `NO_COLOR=1`: plain info-level lines in the
  journal.
- `WEB_ORIGIN` and `MEDIA_BASE_URL` on the instance's one origin;
  `WEB_ORIGIN` defaults to the local dev server, so it is always set.

---

## Routing

[`deploy/proxy/Caddyfile`](../../deploy/proxy/Caddyfile) carries the
table the dev front and `next.config.ts` settled:

| Path | Upstream | Rule |
|---|---|---|
| `/graphql`, `/media/uploads`, `/media/uploads/*` | api:8080 | Matched before `/media/*`: below the narrower rule a part `PUT` reaches the store |
| `/media/<key>` | cogra-media:3902, the store's web endpoint, `Host` the live bucket | `GET`/`HEAD` with an object key and no query string, prefix stripped; anything else under `/media` answers 404 |
| `/.well-known/assetlinks.json` | a static file | The Android App Links statement; its fingerprints come with the release signing key |
| `/downloads/<name>` | a static file | A file `download.sh` put up, the phone app among them ([Downloads](#downloads)); no file, any other name and the folder itself answer 404 |
| everything else | web:3000 | `next start` |

Each instance's proxy serves its own domain with the same file: the
hostname, the ACME contact and, under `TLS=internal`, Caddy's
`local_certs` arrive through `proxy.env`. Every HTTPS answer of the
site carries `Strict-Transport-Security: max-age=31536000` (RFC 6797),
for its own hostname only; the HTTP-to-HTTPS redirect carries none.

**Media reads are the only store traffic from outside.** They reach
the store's web endpoint, which serves anonymous `GET` and `HEAD` of a
bucket with website access (the live one alone), picks the bucket by
the `Host` header the proxy sets, never lists, and answers ranges
(206) and conditional requests (304); the store's S3 API, with its
writes and sub-resources, is not on the public network. Responses
carry `X-Content-Type-Options: nosniff` and a sandboxing
`Content-Security-Policy`, because media shares the app's origin and
an uploaded file must never execute there as a document. The store's
`x-amz-*` headers (object metadata such as a copy tool's `mtime`)
stay inside, and a path with a `..` segment answers 404.
`MEDIA_BASE_URL` is `https://<domain>/media`: one origin, one
certificate, the shape both clients are built on.

**In-cluster GraphQL goes through the proxy.** The API's
`RightmostXForwardedFor` refuses a request that carries no
`X-Forwarded-For` (400 `BAD_INPUT`; the socket peer is never taken
for the client) — and the web server's server-side renders and the
ranker's slice reads are such requests when they dial the API
directly. The Caddyfile's second site, plain HTTP on `:8081`,
published by no unit, proxies `/graphql` alone and sets the header
to the caller's own address; `GRAPHQL_URL` (web) and `API_URL`
(ranker) point at it. Caddy ignores `X-Forwarded-*` from clients it
does not trust and sets its own, so the rightmost hop is always the
peer Caddy saw.

**No compression at the proxy.** The API compresses `/graphql` itself
and never a mutation's answer; Next compresses its own responses. A
proxy encoder would compress twice or undo that rule.

**Caching.** Next marks dynamic pages `no-store`; a statically
prerendered page carries an `s-maxage`, which a browser may read as
licence to reuse it. On those HTML responses the proxy sets
`Cache-Control: no-cache`, so a reload after a deploy revalidates the
document. Hashed `/_next/static/*` assets keep their `immutable`.
Files under `/downloads` carry `no-cache` too, with an `ETag` of
modification time and size: the next download after a replacement is
the new file, and an unchanged one costs a 304.

**Timeouts.** Caddy sets no body or write timeout, so a 100 MiB upload
over a slow link is never cut; the Caddyfile writes the header and
idle timeouts down as configured facts.

### Downloads

The web app links the phone app at `/downloads/app-debug.apk`. The
proxy serves it, with no sign-in, from the instance's own
`<data root>/cogra/downloads`; the web image never carries it. Every
instance has the route; only one that was given a file serves one.

The folder is on the data filesystem, not in `/etc/cogra/<i>` beside
`well-known/`: an app file is tens of megabytes and replaced at every
release, the root filesystem is shared, and Fedora CoreOS copies `/etc`
for every OS deployment. No backup covers it, because the app is
rebuildable.

```bash
sudo /usr/local/libexec/cogra/<i>/download.sh <file> app-debug.apk    # put up, or replace
sudo /usr/local/libexec/cogra/<i>/download.sh --remove app-debug.apk  # take down: 404
```

`download.sh` copies the file into the folder and renames the copy over
the served name: a running download finishes with the old bytes, the
next one gets the new ones, and nothing restarts. The copy takes the
folder's SELinux label, where a file moved in by hand keeps the label
of the home directory it came from and answers 403. The route serves
single file names from that folder only, with no subfolder and no
listing. Caddy's file server does follow a symbolic link, so nothing
but `download.sh`, which refuses them, puts anything there; the folder
is root's, and the proxy's mount of it is read-only.

---

## Media stores

Each store is one Garage node, configured by
[`deploy/media/garage-media.toml`](../../deploy/media/garage-media.toml)
or [`garage-held.toml`](../../deploy/media/garage-held.toml), rendered
into `/etc/cogra/<i>/` and mounted read-only; its data and metadata
live in `<data root>/cogra/media` (or `media-held`). The S3 API
(`:3900`) and, on the live store, the web endpoint (`:3902`) listen on
the internal network; RPC and the admin API listen on the container's
loopback only.

`cogra-<i>-media-init` provisions the live store on every boot
([`deploy/media/provision.sh`](../../deploy/media/provision.sh)): a
layout on a new store, the live and carried buckets, website access on
the live bucket alone, and the API's own key, imported from its podman
secrets with read and write on those two buckets and the owner
permission denied: the key can neither create a bucket nor change
one, so it cannot turn website access on or off. Its name, `cogra-api`,
is reserved on both stores: a key rotation deletes every key of that
name but the API's, so a key made by hand takes another name. The
image is a single binary with no shell, so the provisioning is a host
service that runs the store's binary through `podman exec` and calls
its admin API with curl inside the store's network namespace; the
admin token and the key reach curl on its standard input, never as
an argument. Any step that fails fails the unit, which alerts and
retries; the API's unit waits for the init's first run, not for its
success, so after a failed first run the API starts and its media
calls fail until a retry succeeds. What any host account can see on
a command line: bucket names, container names and the CLI's
subcommands. A key id once imported is never accepted again
by the same store; a store whose data directory was emptied has
forgotten it, and the same secrets import again. The administrator
runs `sudo podman exec <store> /garage …` over ssh (`bucket list`,
`bucket info <bucket>`, `key info cogra-api`).

`cogra-<i>-media-cleanup.timer` aborts multipart uploads older than a
day on all three buckets every six hours
(`garage bucket cleanup-incomplete-uploads`): the store-side backstop
for an upload a crash orphans before its session row exists. The age
is never shorter than the API's `MEDIA_UPLOAD_SESSION_TTL_SECS` (a day
by default), or a live upload would be aborted. An S3 lifecycle rule would
do the same from inside the store but needs a key that owns the
bucket to set it, and an owner key can also switch the live bucket's
website access off.

**One copy.** Each store keeps one copy of every object
(`replication_factor = 1`, which Garage describes as "no
redundancy"). The redundancy is the mirrored disks under the data
root; the [backup store](#the-store) is on the same disks. The settings
follow Garage's configuration reference for a node with no peer to
rebuild from: metadata in sqlite (LMDB can corrupt after an unclean
shutdown), `fsync` for the metadata and the data blocks, and a metadata
snapshot every six hours.

### The held store

The held area ([data-model.md](data-model.md#media-areas)) runs as a
store of its own: `cogra-<i>-media-held`, a second Garage node with
its own data directory, its own RPC secret and admin token and its own
API key, on the internal network only, with no published port, no
website access and no proxy route. A deleted asset's bytes therefore
leave the live store's process, credentials and disk area entirely.
The API reaches it through `MEDIA_HELD_S3_ENDPOINT` and the held keys;
unset, those fall back to the live store's, which is how compose runs
it. The administrator reaches it from the host through its binary:

```bash
sudo podman exec cogra-prod-media-held /garage bucket info cogra-media-held
```

### The media store

Both stores run Garage (`docker.io/dxflrs/garage:v2.6.0`, AGPLv3,
maintained by the Deuxfleurs collective), a single-binary S3 store:
the API's S3 `BlobStore` speaks to it unchanged, with path-style
requests signed for the stores' `s3_region` (`us-east-1`, the API's
`MEDIA_REGION`). The backups copy at the S3 level, so a backup
restores into any S3 store.

---

## Health

| Unit | Probe | On failure |
|---|---|---|
| cogra-postgres | `pg_isready` over TCP | restart by systemd |
| cogra-media, cogra-media-held | `/garage health` (exec form: the image has no shell): healthy once the node has a layout and its partitions have quorum | restart by systemd |
| cogra-api | `GET /health` (process liveness) | killed and restarted |
| cogra-web | `GET /favicon.ico`, served without the API | killed and restarted |
| cogra-ranker | `GET /health` | killed and restarted |

A unit with a probe counts as started only once its container is
healthy (`Notify=healthy`); the application probes run every ten
seconds, so the gate costs a deploy seconds rather than a probe
interval. The proxy has no probe: its unit is active once its
container runs. The API and the ranker stop
gracefully on SIGTERM within a grace below their unit's stop timeout
(20 of 30 seconds, 7 of 10): open requests finish, and the API's
ingest workers stop claiming and finish the job in flight or hand it
back, its attempt refunded, for the next process. Both still run under
an init (`RunInit=true`): the API installs its handlers only once
startup is done, and as PID 1 a process ignores a signal it does not
handle, so without the init a stop during migrations would end in
SIGKILL. Start ordering:
the API starts after Postgres answers and both
stores are provisioned; web and ranker after the API; the proxy last.
The API *wants* its dependencies rather than requiring them: a
dependency whose first start fails would otherwise end the API's
start for good, while started anyway it fails until its database
answers and `Restart=always` retries. Every long-running unit
restarts always, the provisioning one-shots on failure, and all
start at boot; a unit that fails outright triggers
`cogra-<i>-alert@`, an ntfy alert, at most once per unit and hour.
A stop, restart or deploy is no failure: every unit ends 0 on its
stop signal except web, whose Node ends 143 by SIGTERM and whose unit
counts that as success (`SuccessExitStatus=143`); a crash, a
health-check kill (137) and a failed start (125) still alert.
The API's `/tmp` lives on the data filesystem and outlives a
container, so the unit empties it before each start.

Readiness end to end is the GraphQL query through the proxy:

```graphql
{ health { backendVersion postgresConnected mirrorEpoch } }
```

`postgresConnected: true` is the signal. `mirrorEpoch` advances on
every tick of the epoch clock, empty epochs included, so a stalled
`mirrorEpoch` means the clock or ingestion has stopped.

---

## Logs

Containers log to the journal: `journalctl -u cogra-prod-api`. The
journal keeps thirty days (`MaxRetentionSec=30day`) and is capped at two
gigabytes (`SystemMaxUse=2G`,
[`deploy/host/journald-cogra.conf`](../../deploy/host/journald-cogra.conf)),
so logs cannot fill the disk; the cap is one for the whole host, both
instances included. The database logs at
`log_error_verbosity=terse`: its server log carries no `DETAIL`, `HINT`,
`QUERY` or `CONTEXT` lines, the ones that quote a failing row's values.
A failing statement's text is still logged (`log_min_error_statement`,
default `ERROR`); it carries placeholders, because the statements pass their
values as bind parameters, and bind values stay out of the log
(`log_parameter_max_length_on_error`, default `0`).

The proxy writes no access log: no site in
[`deploy/proxy/Caddyfile`](../../deploy/proxy/Caddyfile) has a `log`
directive. It writes about a request on its own in two cases: the error
line for an answer it gives itself with a server error (the `502` while
an upstream is down, as in every deploy's window, or when a client's
upload breaks off), and a warning when a response it was passing on is
cut. The proxy's log setting drops the request from every line, so none
carries a path, query or header; the mailed links keep their token in
the query, an invite its secret in the path. It also takes the far end's
address out of a line's `error` field, which is where the warning names
the client. One place still holds a client's address and port: the
message of the `502` line for an upload that an HTTP/1.1 client resets,
which the log setting cannot reach.

---

## Monitoring

A box cannot report its own death, so an **off-box probe** polls the
readiness query every one to five minutes and alerts the operator's
ntfy topic (where it runs is decision D-7). On the box, each instance
posts to the topic in its `alert.env`:

- **the data check** at boot — `cogra-<i>-data-check.service`, which
  `install.sh` enables, fails when the instance's data filesystem is
  not mounted, and its own `OnFailure=` sends an alert naming the
  cause. It needs no mount itself, so it does not rely on how systemd
  reports the held-back units' dependency failure;
- **the backup pair** — a failed run alerts through `OnFailure=`, and
  a nightly run alerts while a restore's database is still there
  ([Rollback](#rollback));
- **the backup watch**, every six hours, enabled by `install.sh`: the
  newest backup in the repository is two days old or older, whatever
  the reason, or there is none. It asks the repository, so a
  switched-off timer shows. An instance without a backup target gets no
  alert;
- **the disk watch**, every 15 minutes — the data filesystem missing
  or below 15% free, or the live media past a set size (media is the
  growth term: uploads are rate-limited, not priced);
- **the log alert**, every 5 minutes — new `ERROR` lines from the API
  and the ranker. A container's stdout reaches the journal at
  priority info whatever the line says, so the match is on the level
  in the text, not on `journalctl -p err`. The alert carries counts,
  never log lines.

The alerting scripts keep their state (repeat stamps, journal
cursors) under `/var/lib/cogra/<i>` on the root filesystem, so an
alert about a missing data filesystem can still be sent, and the
alert hook waits for the network, since a unit can fail early in the
boot. A disk condition repeats at most every six hours, the media
size and an old backup daily, a failed unit hourly. The topic URL is
secret-grade:
`alert.sh` hands it to curl on standard input, never as an argument,
and refuses to post while `alert.env` holds the template's topic.

---

## Backups

**What.** Each instance's whole database and all three buckets. On
the stand-in the published sequence and the host seal seed live in
Postgres, so the dump is the substrate's only copy: the rule "no
backup of the mirror is meaningful" holds against a real L1, not
here. Every dump is therefore secret-bearing. Not backed up: images
(rebuildable from git), Caddy's certificates (re-issuable), and
`/etc/cogra`. That is rebuilt from the templates in git, from the files
the administrator keeps off the server (the instance file, `alert.env`,
any other env file changed by hand, what lies in `well-known/`), and
from the secrets in the password manager.

**Where.** Each instance's backups go into its own store on the
server ([The store](#the-store)), which `RESTIC_REPOSITORY` in
`backup.env` names. A target away from the server is not chosen (D-5).

**Without a target.** An instance whose `RESTIC_REPOSITORY` is empty,
or which lacks the secret `restic-password`, has no backup target:
`backup.sh` and `restore.sh` refuse, the nightly timer is installed and
not enabled, and `deploy.sh` refuses to deploy without a pre-deploy pair
unless told `--no-backup`, which it logs in `deploys.log` as a deploy
with no restore point.

**Without genesis.** `backup.sh` refuses: a backup of an empty instance
would be the newest snapshot, and retention, which counts back from it,
would remove every backup past the window.

**The order is the pairing.** Objects are written before the row that
points at them ([architecture.md](architecture.md#infrastructure)),
so a dump taken first references only objects that already exist
when the media copy after it starts. The nightly pair needs no
downtime. An object deleted between the two steps is either an
orphan the reaper collects again, or erased content that must not
come back anyway. The pre-deploy pair is taken with the API stopped.

**Mechanics** ([`deploy/scripts/backup.sh`](../../deploy/scripts/backup.sh)):

1. `pg_dump -Fc` from `cogra-<i>-postgres` into
   `<data root>/cogra/backup` — the custom format `pg_restore`
   restores selectively;
2. `rclone sync --metadata` of each bucket to the same staging
   directory, from the pinned rclone image (`RCLONE_IMAGE`) with the
   store's own API key — an S3-level copy, restorable into any S3
   store, where a copy of the store's data directory restores only
   into the same store and version. Each object's `Content-Type` and
   `Cache-Control` travel as its file's extended attributes, which
   restic keeps; a restore writes them back onto the objects;
3. `restic backup` of the staging directory into the repository,
   which restic encrypts; each snapshot carries the instance as
   restic host and tag, and is tagged with the deployed commit, the
   pair's stamp;
4. `restic forget --prune` within the instance's own host and tag:
   every snapshot of the last 7 days stays, and one a day for 30 days
   in all (`BACKUP_KEEP_ALL_WITHIN`, `BACKUP_KEEP_DAILY_WITHIN`). So
   the pre-deploy pair of a day with several backups stays for a week.

restic runs from its pinned image (`RESTIC_IMAGE`), under the
instance's id map and in its slice: the repository arrives as an env
file (a REST or S3 URL may carry credentials), the password as the
secret mounted as a file. A remote repository is reached from the
instance's edge network, the one with a way out (the engine's default
network is IPv4 only); a local path is bind-mounted and the container
gets no network. `backup.sh --init` initialises a repository once.
A remote repository may hold both instances: their snapshots are
different hosts and tags. A local one belongs to one instance: the
other's containers run as other ids and cannot open its files.

The nightly timer runs it at 03:30, catching up after downtime.
Retention bounds how long an erasure takes to leave every backup,
and the privacy policy states the window (decision D-6). Both windows
count back from the latest snapshot, so nights without a backup keep
no older ones: the first backup after them removes what is past the
window. The clean-up is the last step of a backup. While no backup
succeeds nothing is removed, and the snapshots there grow older than
30 days. A failed run alerts; when none runs at all, the
[backup watch](#monitoring) does after two days.

### The store

`<data root>/backups/restic`, a restic repository on the instance's
own data filesystem, beside `cogra/` and not in it. `backups/` belongs
to root, mode `0700`; `restic/` to the account's mapped root, the id
restic's container runs as, mode `0700`. `install.sh` makes both with
the data directories and sets their owner and mode at every run.
`backup.sh` and `deploy.sh` refuse when one is missing or open to
anyone else.

Only restic's own container mounts the store, for as long as a backup, a
restore or a drill runs, and it has no network. No unit mounts it, and
the proxy has no path to it.

It is on the same machine and the same disks as the data:

- it helps after a bad release, a wrong command or damage to the
  database;
- it is lost with the machine, with both disks, or with the data
  filesystem;
- it does not hold against root on the server, who can read the
  password and delete the backups.

The backups are encrypted. The working copy each is made from,
`<data root>/cogra/backup`, is not: it holds the last backup's dump
and media until the next one overwrites them.

### A spare copy

The operator may take a copy of the store off the server; nothing makes
one unasked, and it is what is left when the server is not. It takes
bash, and podman where the copy lies (on Windows, in a WSL
distribution). While no backup or deploy runs:

```bash
ssh <host> 'sudo tar -C <data root>/backups -cf - restic' > cogra-spare.tar
mkdir spare && tar -xf cogra-spare.tar -C spare && rm cogra-spare.tar
R="podman run --rm -it --network none -v $PWD/spare/restic:/repo docker.io/restic/restic:0.18.1 -r /repo"
$R forget --host cogra-<i> --keep-last 1 --prune --max-unused 0   # only the newest snapshot stays
$R check --read-data                                              # "no errors were found": the copy is whole
$R snapshots
```

restic asks for the password each time, so this also shows that the one
in the password manager opens the backups. The server's retention does
not reach a spare: it holds what it held on its day until the operator
deletes it.

### Back from a spare

An instance of which the server has nothing left comes back from the
spare, the password that opens it, the administrator's files
([Backups](#backups), "What"), and the images of the commit in the spare:
the `rev:` tag that `$R snapshots` shows. The host is set up first (B-1 to
B-4). The operator keeps the spare until the instance has made a backup
of its own.

1. The instance file, `install.sh`, the env files and the images, as at a
   first install (B-5, B-7). The `deploy/` tree is as new as the lost
   server's or newer; the commit of the images may carry an older one.
   `secret.sh restic-password` and `secret.sh smtp-url` from the password
   manager, `secret.sh --generate-missing` for the rest; no
   `genesis-password`.
2. The spare into the empty store, from the folder that holds `spare`:

   ```bash
   tar -C spare -cf - restic | ssh <host> 'sudo tar -C <data root>/backups -xf - &&
     sudo chown -R --reference=<data root>/cogra/backup <data root>/backups/restic &&
     sudo chmod -R go= <data root>/backups/restic'
   ```

3. The empty database and stores, the restore, and the start:

   ```bash
   sudo systemctl start cogra-<i>-postgres cogra-<i>-media-init cogra-<i>-media-held-init
   sudo /usr/local/libexec/cogra/<i>/restore.sh production latest --overwrite-production <commit>
   # the operator's own record, before the start (Rollback)
   sudo /usr/local/libexec/cogra/<i>/deploy.sh --rollback-to <commit>
   ```

4. The timers and the first backup (B-12, B-15, without `--init`), the
   drill (B-16), the files at `/downloads`, and `restore.sh clean`.

**Neither `bootstrap.sh` nor `backup.sh --init` runs before the start.** The
restore brings its own genesis; where `deploy.sh` says that the instance is
not bootstrapped, or `backup.sh` that it has no genesis, the restore has not
run. `backup.sh --init` makes a store of its own, and the spare unpacked over
it cannot be read.

**What only the operator knows.** The database the restore replaced was
empty, so nothing on the server tells what happened after the spare was
taken, whatever `restore.sh changes` prints. The operator goes by a record
of their own: accounts deleted, frozen or held, pieces removed.

**Which secrets have to be the lost server's:** `restic-password` alone.
`smtp-url` has to be one the mail provider accepts. A new
`postgres-password` and new store secrets change nothing for anyone: the
database and the stores are new. Under a new `session-signing-seed` the
sessions go on ([Configuration](#configuration)). Passwords, sessions and
the host seal seed are in the database, and the media keep their
addresses.

### Restore drill

`restore.sh drill [snapshot]` restores a snapshot into a scratch
Postgres, a scratch Garage store and a scratch API on a scratch internal
network, under the instance's id map and in its slice, checks that
the API reads the restored database and that the media its rows name
is in the restored store, and tears it all down. The production units
are never touched. It restores only the instance's own snapshots: a
named snapshot of another restic host is refused. The drill runs at
bring-up before the first invite, and monthly:
`cogra-<i>-restore-drill.timer` runs it on the first of each month at
05:00 (up to 15 minutes later), after the nightly pair, catching up
after downtime, and is enabled with the backup timer once a target
exists; a failed drill alerts like any unit. `install.sh` enables it
wherever the backup timer is enabled, so masking it is how the drill is
kept off: its file in `/etc/systemd/system` replaced by a link to
`/dev/null` (deploy/README.md), which `install.sh` leaves in place.
Every copy the drill makes of the instance's data lives in one work
directory, `<data root>/cogra/restore.*` on the instance's data
filesystem: the restored snapshot, the scratch store's objects and the
scratch database's files. Nothing of it goes to the root filesystem,
and its containers are removed with their volumes. So before restoring
it requires free there twice the snapshot's restore size (`restic stats
--mode restore-size`), twice the live database's directory (the
restored rows and the WAL their restore writes) and 1 GiB, and
otherwise stops with one line. Its scratch Postgres, store
and API carry no memory limit of their own: the instance's slice
bounds them together with the running instance. The copies go when
the drill ends, in every ending: a drill that passes or fails removes
them itself; one killed or timed out has them removed by its unit's
`ExecStopPost=` (`drill-cleanup.sh`, which systemd runs after every
ending of the unit); one cut off by a power loss or a crash has them
removed at the next boot by `cogra-<i>-drill-cleanup.service`, before
any backup or drill. A drill started by hand that is killed leaves
them until the next drill or boot. The cleanup takes the instance
lock, so it never touches a running drill or restore; a lock held
for over a minute makes it fail and alert, and the copies go at the
next drill or boot. A drill's copy
of the data therefore lives as long as the drill runs, and when the
host loses power during one, until the host is up again. A backup
whose drill never ran counts as no backup.

---

## Bootstrap

[`deploy/scripts/bootstrap.sh <commit>`](../../deploy/scripts/bootstrap.sh)
runs the one-time genesis bootstrap
([architecture.md](architecture.md#genesis-bootstrap)) of an
instance, by hand in a terminal (`ssh -t`), **before the API's first
start**. Until the genesis records exist, the bootstrap reads any
ingested epoch as an L1 history it must not seed over, and the API's
epoch clock closes an epoch every three seconds, records or not: once
the API has served a database without genesis, that database cannot
be bootstrapped.

So the script starts Postgres alone, refuses while the API unit is
anything but inactive or failed, and refuses a database that has no
genesis but whose mirror has reached an epoch; for an instance with
no users the way back is an empty Postgres data directory
(`<data root>/cogra/postgres`) and the script again. It then runs the
image's `bootstrap` on the instance's internal network, which creates
the schema, lands the genesis records, and prints the recovery code
once, to the terminal, never to the journal: it goes into the
password manager before the terminal closes. `deploy.sh` refuses an
instance that has not been bootstrapped; a restore brings its own
genesis.

---

## Deploy

[`deploy/scripts/deploy.sh [--no-backup] <commit>`](../../deploy/scripts/deploy.sh),
the instance's own copy, after `podman load` of that commit's three
images:

1. refuse if the instance is not bootstrapped, or if the database is
   ahead of the image's migrations or its migration count cannot be
   read;
2. stop web, ranker and API;
3. take the pre-deploy backup pair, and log its snapshot id against
   the commit in `<data root>/cogra/state/deploys.log`; without a
   backup target, stop, unless `--no-backup` says to go on without a
   restore point;
4. retag the commit's images `:deployed-<i>`;
5. start the API, which applies pending migrations before it is
   healthy, and check `_sqlx_migrations` against the migrations the
   image carries;
6. start ranker, web and proxy, then smoke through the proxy on the
   instance's own address, whatever DNS says: the health query
   (retried for a minute while the proxy obtains its certificate),
   `/playground` answering 404, introspection refused.

A deploy that fails before the retag starts the instance again on its
previous images; one that fails after it prints the exact rollback
command. A release goes to staging first, is hand-tested there, and
then goes to prod with the same images. Where an instance serves the
phone app, the app built from the same commit is put up after the
deploy ([Downloads](#downloads)); a rollback puts the previous one up
the same way.

Migrations run in the API at start, which is race-free with one API
process. They are forward-only: never edit an applied migration —
the migrator checksums each one and refuses an edited file.

## Rollback

- **No migration in between:** `deploy.sh --rollback-to <previous>`
  retags and restarts.
- **Across a migration:** `deploy.sh --rollback-to <previous> --restore
  <pre-deploy snapshot>` restores the pair taken before the deploy
  and ends with the instance stopped, no image switched yet. The
  operator checks what happened since the snapshot (below), then starts
  the previous images with the same command without `--restore`. Writes
  made since that pair are lost — which is why the pair is taken
  immediately before the switch.

`restore.sh production <snapshot> --overwrite-production` is the same
restore alone, for a disaster: it replaces the instance's database
and buckets and leaves its API, web and ranker stopped. Both run in
this order:

1. check the room: the restore drill's figure
   ([Restore drill](#restore-drill)), whose last 1 GiB is
   `COGRA_RESTORE_MARGIN`, in bytes;
2. stop web, ranker and API: every write to the database and the
   stores goes through the API, the operator's commands included, so
   nothing changes from here on;
3. fetch the snapshot and load its dump into a side database,
   `<database>_restore_new`; a dump that does not load, or holds no
   applied migration, ends the restore here;
4. mask the three units, so nothing but the operator's own command
   starts them on the restored data, and record the commit to start on
   ([Starting it](#starting-a-restored-instance)); end whatever is still
   connected to the live database, naming it in the log, and exchange
   the two databases by renaming both in one transaction;
5. mirror the snapshot's buckets into the stores;
6. list what happened since the snapshot, read from the replaced
   database, which is kept as `<database>_replaced_<time>`.

A failure before step 4's transaction commits leaves the live
database and media as they were; the last lines say how far the
restore came, whether the units are stopped, and how to start them
again without the restore. A restore cut off at any point is repeated
with the same command. The repeat first removes the side database the
cut-off run loaded; the lock refuses it while that run's last statement
still runs in the container.

**Before the start.** The restored database does not know what happened
after its snapshot, and the API carries out a due deletion request as
soon as it starts. So the operator first goes through what
happened since the snapshot. The restore lists it, by id, and
`restore.sh changes` lists it again; a replaced database that cannot be
read says so, and then the operator's own record is what there is.

What CoGra did, and what a holder cancelled:

- an account put under a legal hold since gets its hold back before the
  start: under a hold no due request is carried out
  ([auth.md](auth.md#a-frozen-account));
- a deletion request its holder cancelled since is cancelled again before
  the start, in the restored database;
- an account CoGra deleted and a piece CoGra removed since are there
  again, and are deleted and removed again after the start, by the same
  commands as the first time.

What holders did themselves. No command repeats any of it in their name:
`account delete` and `content remove` mark what they take as removed by
CoGra, so neither is used for it.

- An account deleted at its holder's request since is there again, login
  included. Where the list says that the restored database knows the
  request, the API carries it out again as soon as it starts. Otherwise
  nothing does until the holder asks again; an applicant's account, too,
  is deleted again only by its holder.
- A deletion request made or confirmed since is not carried out on the
  date the list shows, which is the one its holder was given: the
  restored database does not know it. The holder asks again, and the 7
  days count from the new confirmation. A request it knows unconfirmed
  can still be confirmed by the same mailed link while that is open.
- Where the list says that the restored database does not know that the
  posts and comments go too, the request is carried out without them.
  Until then the holder can add them by opening the mailed link again.
- A post or comment its author removed since is public again from the
  start until its author removes it again. The same holds for an earlier
  version removed by itself.

The API's container is not there to run a command in while the instance
is stopped, so the hold is set from a container of its own, from the
image whose migrations are the restored database's. No command cancels
a request for its holder; the statement is the one the API runs, and
answers `UPDATE 1`:

```bash
sudo podman run --rm --pull=never --subuidname <account> --subgidname <account> \
  --network cogra-<i>-internal --env-file /etc/cogra/<i>/api.env \
  --secret cogra-<i>-postgres-password,type=env,target=PGPASSWORD \
  --entrypoint /usr/local/bin/account localhost/cogra-api:<commit> hold <account id>
echo "UPDATE auth_account_deletions SET cancelled_at = now() WHERE user_id = '<account id>'
  AND cancelled_at IS NULL AND superseded_at IS NULL AND executed_at IS NULL" |
  sudo podman exec -i cogra-<i>-postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

### Starting a restored instance

The restore's last line is the start:
`deploy.sh --rollback-to <commit>`, without `--restore`. Until then the
three units are masked, so neither a reboot nor a start of the proxy
starts them, and `deploy.sh <commit>` refuses. The hold's record,
`<data root>/cogra/state/restore-hold`, names the commit, the snapshot
and whether the restore reached its end. It is written before the units
are masked and removed when they are released.

- **Another commit is refused:** a newer one would migrate the restored
  data forward, and only another restore undoes that.
  `--start-other-commit` starts it all the same, for the disaster
  restore of an older pair onto other images. The operator then answers
  for that commit fitting the data.
- **A restore cut off after the exchange is not started at all**, with
  that word or without it: the media may not be the snapshot's yet. The
  refusal prints the command that repeats the restore.
- **Images that lack a migration of the restored database are refused**
  before anything starts, with that word or without it.
- **A hold whose record is missing** (set by scripts that wrote none, or
  the file is lost) starts only with `--start-other-commit`. Whether its
  restore reached its end cannot be known then: the operator goes by the
  restore's own last line, and without one repeats the restore.
- **A start whose API does not come up** is stopped and held again, with
  the same record.

### After the start

Once the deletions and removals are done again,
`restore.sh clean` drops the replaced database; it refuses while the
instance is still held. Nothing else ever drops one: not a later
restore, which keeps its own beside it, and not a timer. Until then it is
a whole second copy of everyone's data, as large as the database was,
deleted accounts included; it is in no backup, and it counts in the room
the next restore or drill asks for. The nightly backup sends an alert
about it once a day, and about the side database of a cut-off restore,
which `clean` drops too. No command drops either while there is no live
database.

## Release publish

The registry row for a web release is written last, once the new
build serves ([development.md](development.md#the-release-cli)):

```bash
sudo podman exec -i cogra-prod-api release publish --component web --version <v> \
  --notes-file /dev/stdin < notes.txt
```

## Account freezes and deletion

The operator's acts on an account are the image's `account` binary
([development.md](development.md#the-account-cli)), run in the
instance's API container, whose environment names the database:

```bash
sudo podman exec cogra-prod-api account show <id>
sudo podman exec cogra-prod-api account freeze <id>
sudo podman exec -i cogra-prod-api account delete <id> --cause <rules|legal>
```

`delete` reads the account's full handle from standard input, so the
container needs its input attached (`-i`). Without it the command
prints its question and ends with `nothing changed: no answer could be
read`. The question waits five minutes for its answer, then the command
ends with nothing changed. The line is pasted alone: a line pasted with
it is read as the answer. `show` with the id that `delete` prints
says when the server has finished. Every later act uses that id: the
handle is free then, and finds no account or whoever has taken it since.

The command and the API are one image. `delete` is run only once
both clients are of a release that knows the removal agent
([development.md](development.md#the-account-cli)).

The lines name the account by id, never by handle, because the command
line stays in the operator's shell history, sudo's journal entry and
sudo's audit record. The handle typed as the answer is in none of them.
`show` also takes a handle and prints its id, and then the handle is in
all three.

A restore from a snapshot older than a deletion brings the account
back, content and login included, in the freeze the snapshot holds. It
has to be deleted again.

## Removing one post or comment

CoGra's own removal of one post or comment is the image's `content`
binary ([development.md](development.md#the-content-cli)), run like
`account`:

```bash
sudo podman exec cogra-prod-api content show <post|comment> <id>
sudo podman exec -i cogra-prod-api content remove <post|comment> <id> --cause <rules|legal> --case <C-2026-1> --by <op1>
```

`remove` reads the id again from standard input, so the container needs
its input attached (`-i`). Without it the command prints its question
and ends with `nothing changed: no answer could be read`. As with
`account delete`, the line is pasted alone and the question waits five
minutes.

`ordered` means that the order is written, not that the piece is gone:
its words and pictures stay public until the server has run the order,
up to about a minute. `show` then says `finished`, and the address of a
picture that nothing else shows answers 404. `remove` is run only once
both clients know the removal agent, as `account delete` is.

The id, the cause, the case number and the operator's number stay on
the host, in the same three places as an `account` line.

A restore from a snapshot older than a removal brings the piece back,
its words and pictures public again, and the database holds no order
for it. It has to be removed again.

## Postgres upgrades

The pin is `postgres:19-alpine`. A major upgrade is a dump and
restore, never a tag bump in place: the data directory's format
changes between majors.

---

## Bring-up

Decisions the instances wait on, and what each unlocks. D-1 to D-4
and D-6 are made; D-5, D-7 and D-8 are open.

| | Decision | Unlocks |
|---|---|---|
| D-1 | The first host: one rented server running Fedora CoreOS, carrying both instances for now, each on a data filesystem of its own | B-1 onward |
| D-2 | The domain: one name per instance, with its DNS | B-4: TLS, mail authentication, App Links, the APK's baked origin |
| D-3 | Outbound mail: an SMTP submission service | B-13, `smtp-url` |
| D-4 | The media store: Garage, one node per store, one copy of each object; the redundancy is the mirrored disks | the store units as written |
| D-5 | A backup target away from the server, at a different provider or data centre; one repository for both instances, or one each. Without it the backups are in each instance's [store](#the-store) on the server, and are lost with it | backups that survive the server; `RESTIC_REPOSITORY` |
| D-6 | The backup retention window: everything of the last 7 days, one a day for 30 days in all | `BACKUP_KEEP_*`, the privacy policy's figure |
| D-7 | Where the off-box probe runs | B-17 |
| D-8 | The admission burn for the cohort, and a break-glass top-up | `ADMISSION_BURN_MICRO` |

The checklist. B-1 to B-4 are done once for the host; B-5 onward once
per instance, staging before prod. Each step records its wall time at
first execution; that measurement plus a tolerance becomes the step's
budget, written into [Budgets](#budgets).

| # | Step | Done when |
|---|---|---|
| B-1 | The host (D-1): Fedora CoreOS; per instance a service account with one subordinate range, a slice, and a data filesystem at its data root, owned by the account | ssh as the administrator works with a key; `podman --version` is 6.2.x |
| B-2 | ssh key-only, time sync; the host firewall: `deploy/host/nftables.conf` as `/etc/sysconfig/nftables.conf`, `nftables-own-table.conf` as a drop-in of `nftables.service`, then a reload | `nft list tables` shows `inet host`; an external scan shows 22 only |
| B-3 | Each data filesystem wanted, not required, by `local-fs.target`; each instance's address on the host's interface | `systemctl show local-fs.target -p Wants` lists the data mounts; `ip -6 addr` shows both addresses |
| B-4 | DNS (D-2): an `AAAA` record per instance on its address; mail DNS per D-3 (SPF, DKIM, DMARC) | `dig` resolves from outside |
| B-5 | The instance file into `/etc/cogra/<i>/instance.env`; `install.sh <i>` from the carried tree; fill the env files; `secret.sh --generate-missing`, then `smtp-url` and `genesis-password` | `install.sh` warns of nothing; `podman secret ls` lists the instance's secrets |
| B-6 | Check the generated units | `podman-system-generator --dryrun` is clean |
| B-7 | `podman pull` the pinned public images (Postgres, Garage, Caddy, restic, rclone, all from `docker.io`, which answers over IPv6); `podman load` the commit's images | `podman images` shows all eight |
| B-8 | `systemctl start cogra-<i>-postgres cogra-<i>-media-init cogra-<i>-media-held-init`; the inits start their stores, and a new store is healthy only once its init has given it a layout, so a store started alone waits until its start times out | healthy; `podman exec cogra-<i>-media /garage bucket list` shows the live and carried buckets |
| B-9 | `bootstrap.sh <commit>`, once, in a terminal, before the API has ever started; the recovery code into the password manager | `Bootstrap complete` |
| B-10 | `deploy.sh --no-backup <commit>`, before the backups of B-15 exist; ACME issues the certificate | the smoke passes; `https://<domain>` serves a valid chain; `http://` redirects |
| B-11 | Smoke: no dev credential answers; the operator login works; `mirrorEpoch` advances | all green |
| B-12 | Alerts: the topic in `alert.env`; `systemctl enable --now cogra-<i>-disk-watch.timer cogra-<i>-log-alert.timer` | an alert sent with `alert.sh` arrives |
| B-13 | Mail: a verification mail reaches an external inbox | SPF, DKIM, DMARC pass; the link is on the domain |
| B-14 | Media and feed: a picture post and a video post land and play; a `PUT` to `/media/x` is refused | all green |
| B-15 | Backups into the [store](#the-store): the password made in the operator's password manager and pasted into `secret.sh restic-password`; `backup.sh --init`; `systemctl enable --now cogra-<i>-backup.timer cogra-<i>-restore-drill.timer`; run the first pair by hand | `backup.sh` prints the snapshot's id |
| B-16 | `restore.sh drill` | it passes |
| B-17 | The off-box probe (D-7); stop the proxy and see the alert | alert received, green after restart |
| B-18 | Reboot the host | every unit of both instances returns healthy on its own; a signed-in session survives |
| B-19 | `release publish` the first web row | `appVersions` returns it |
| B-20 | The hand test, then the first invite | the operator's call |

---

## Budgets

The figures come from three places. The image builds ran on the dev
toolbox (podman 4.9.3, a shared VM, cargo at four jobs). Figures
marked "on the host" are the host's own, from staging's first
install. The rest ran on a Fedora CoreOS 45 virtual machine laid out
as the host — podman 6.2.0, SELinux enforcing, 4 CPUs, 6 GiB — with
both instances installed, made-up data and 20 MB of test media; one
production restore ran on a scratch stack on the dev toolbox. The
budget is the slowest measurement plus half again, rounded; the
host's figures replace the others as each step first runs there.

| Action | Measured | Budget |
|---|---|---|
| `cogra-api` image build, cold | 643 s; 1005 s with slow package downloads | 25 min |
| `cogra-api` image build, warm (cache mounts, no Rust change) | 20 s | 1 min |
| `cogra-web` image build, cold | 116 s, 186 s | 5 min |
| `cogra-ranker` image build, cold | 193 s, 194 s | 5 min |
| Image sizes: api / web / ranker | 593 / 665 / 87 MB | — |
| `install.sh`, one instance | 2 s on the host; 1–3 s | 5 s |
| First start of postgres, both stores and their inits | 19 s | 30 s |
| Store provisioning, new store or at boot | 4–6 s | 15 s |
| `bootstrap.sh` | about 12 s on the host, Postgres up in 10 of them; 15–16 s | 25 s |
| API start to healthy (82 migrations on an empty database) | 28 s on the host; 11–17 s | 45 s |
| Start of ranker, web and proxy | 11 s on the host and the VM | 20 s |
| Stop of web, ranker and API | under 1 s | 10 s |
| `deploy.sh --no-backup` | 48 s on the host; 25–32 s | 75 s |
| `deploy.sh`, pre-deploy pair included | 29 s | 45 s; grows with media |
| Backup pair | 4–5 s; 5 s with 20 MB | grows with media; re-measured at B-15 |
| Restore drill | 17–20 s; 26–35 s with a 163 MB snapshot (one 150 MB object) in the VM | grows with media; re-measured at B-16 |
| Production restore | 10–18 s, 29 s on a busy machine; the units are stopped from its first seconds until the operator starts them | grows with rows and media |
| Reboot to every unit of both instances active | 63 s from the kernel's start | 2 min |

---

## Operator scripts

Installed per instance to `/usr/local/libexec/cogra/<i>/` and run by
the administrator through sudo. The directory a script runs from
names its instance, and nothing in the environment changes that, so
a prod script cannot act on staging. `libexec`, not `lib`: a timer's
service that executes a file labelled `lib_t` stays in systemd's own
SELinux domain, which may not write the instance's state. Every step
logs its wall time, and none prints a secret.

Deploy, backup, restore and bootstrap run one at a time per instance
(a lock under `<data root>/cogra/state`): the timer-started backup and
restore drill wait up to 30 minutes for it, a command at the terminal
fails at once. They refuse to run while the
data filesystem is not mounted, and start their helper containers
under the instance's id map and in its slice. The alerting scripts
need no data filesystem.

| Script | Does |
|---|---|
| `install.sh <i>` | renders the carried `deploy/` tree for one instance; never overwrites an instance's env file except `proxy.env` |
| `secret.sh` | creates one podman secret, prompted or generated, without a trailing newline; `--generate-missing` the random ones |
| `bootstrap.sh` | the one-time genesis bootstrap, before the API's first start |
| `deploy.sh` | deploy and rollback; `--no-backup` to deploy without a target, `--start-other-commit` to start a restored instance on a commit its restore did not name |
| `download.sh` | puts a file up at `/downloads/<name>`, replaces it, or takes it down with `--remove` |
| `backup.sh` | one backup pair; prints the snapshot id; `--init` once per repository |
| `restore.sh` | the restore drill, and the production restore; `changes` lists what happened since the snapshot, `clean` drops the replaced database |
| `drill-cleanup.sh` | removes what a drill left; run by the drill's unit after every run and at boot |
| `alert.sh`, `disk-watch.sh`, `log-alert.sh` | monitoring |

---

## Scaling

The seams for a second host are cut: media sits behind the S3
`BlobStore`, the ranker is its own container, rate-limit state lives
in Postgres, and Postgres moves by `DATABASE_URL`. The first real
seam is the API's in-process loops — the ingest, the stand-in's epoch
clock and the reapers assume one API process. Scaling out splits a
worker role (the loops, migrations as a one-shot) from stateless
serving instances, and several web servers then share
`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` and a deployment id.
