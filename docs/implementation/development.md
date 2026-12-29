# Development Guide · `guide:implementation:development`

## Prerequisites

| Tool | Purpose | Install |
|---|---|---|
| rustup | Language toolchain. The version is pinned in `rust-toolchain.toml`, and rustup installs it on first use — nothing here selects a channel by hand | https://rustup.rs |
| Docker + Compose | Local databases (any compose-compatible runtime works — see `DOCKER_COMPOSE` below) | https://docs.docker.com/get-docker |
| sqlx-cli | Running migrations | Auto-installed by `make init`; manual: `cargo install sqlx-cli --no-default-features --features postgres` |
| mkcert | The dev server's certificate, for phones that reach it by address ([below](#reaching-the-web-dev-server-from-the-phone)) | https://github.com/FiloSottile/mkcert |
| lychee | The markdown link check in `make ci` | `cargo install lychee` |
| ffmpeg | The API's media ingest worker re-encodes videos over the served target with it ([api-spec.md "Upload and gallery limits"](api-spec.md#content-authoring)); the ingest tests drive it. Needs an H.264 encoder (`libx264`, or `libopenh264` in builds without x264) and `aac`; tone-mapping HDR uploads also needs the `zscale` filter (a build linked against zimg), `tonemap` and the `h264_metadata` bitstream filter, which Fedora's `ffmpeg-free` and Ubuntu's `ffmpeg` both carry. Without it the API still runs, logs an error at startup, and fails over-target uploads with a reason (HDR ones alone, when only the tone map is missing); the tests that need it skip locally and fail under `CI` | Your distribution's `ffmpeg` package |
| Node | The web app and the design tree (`make web-ci`, `make design-ci`) | The version in `web/.nvmrc` |
| python3 | Only for `make fuzz-interchange`, whose seed script expands the RFC 8949 vectors with it | Any 3.x |

Verify everything is in place:
```bash
cargo --version        # the version rust-toolchain.toml pins
docker compose version
sqlx --version
```

---

## First-Time Setup

```bash
# Everything in one command: copies .env, installs sqlx-cli, starts DBs,
# runs migrations, starts the API
make run
```

Or step by step:
```bash
make init         # copy .env, check/install dependencies
make dev          # start DBs + migrate + start API
```

The API will be available at `http://localhost:8080`.
GraphQL playground: `http://localhost:8080/playground`.

---

## Environment Variables

All variables are in `.env` (gitignored, copied from `.env.example`).
Every binary loads `.env` at startup (dotenvy), so plain `cargo run`
behaves like the make targets; variables already set in the shell win
over file values. A value with spaces is double-quoted: dotenvy stops
reading at the first line it cannot parse, leaving every later variable
unset, and the binary logs an error at startup naming that line's
variable. Every interval and timeout the API reads is a positive number of
seconds (or milliseconds), and every age and lifetime a positive, finite
one: zero, a negative value, `NaN` or `inf` refuses to start rather than
breaking the loop or the bound it sets.

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `postgres://gnp:gnp_secret@localhost:5432/gnp_db` | Full Postgres connection URL (used by sqlx-cli and the app) |
| `DOCKER_COMPOSE` | `docker compose -f docker/docker-compose.yml` | Compose command the make targets drive (make-only; the binaries never read it) — override to use another compose-compatible runtime, e.g. `"wsl.exe -d claude-podman --cd /mnt/c/Users/<name>/dev/cogra -- podman compose -f docker/docker-compose.yml"`. `make init` probes this command rather than a binary name, so the check is right on every runtime |
| `COMPOSE_PROJECT` | `gnp` | Container-name prefix (compose-only). The default is what the `docker exec` recipes below name; set it, and move the ports, to run a second checkout's stack beside the first |
| `WAIT_TIMEOUT` | `300` | Seconds `make wait-db` and `make wait-media` allow before failing with a message (make-only) |
| `CONTAINER` | `podman` | The container CLI `make deploy-images` builds the production images with (make-only) — override like `DOCKER_COMPOSE`, e.g. `"wsl.exe -d claude-podman --cd /mnt/c/Users/<name>/dev/cogra -- podman"` ([deployment.md "Images"](deployment.md#images)) |
| `POSTGRES_USER` | `gnp` | Postgres username (used by Docker and Makefile) |
| `POSTGRES_PASSWORD` | `gnp_secret` | Postgres password |
| `POSTGRES_DB` | `gnp_db` | Postgres database name |
| `POSTGRES_PORT` | `5432` | Exposed host port |
| `API_HOST` | `0.0.0.0` | API bind address |
| `API_PORT` | `8080` | API bind port |
| `API_MAX_IN_FLIGHT` | `256` | Requests `/graphql` and the upload part route serve at once, together ([api-spec.md "The HTTP stack bounds the work in flight"](api-spec.md#the-http-stack-bounds-the-work-in-flight)); a request past it is refused at once with 503 and `Retry-After`. Ten times the most honest use holds open — a feed opened, about ten requests, plus the ranker's eight slice reads. `/health` is outside it |
| `API_REQUEST_TIMEOUT_SECS` | `120` | The longest a request that is not an upload may take, body included; past it the answer is 503. Above every wait a client keeps (30 s without progress, 90 s for an operation that sends mail) |
| `API_BODY_IDLE_TIMEOUT_SECS` | `60` | The longest any request body, uploads included, may go without a frame. Twice the clients' own idle bound, so a slow link that keeps moving never meets it |
| `L1_INGEST_INTERVAL_SECS` | `2` | Mirror-ingestion poll interval of the API server |
| `L1_STRANDED_CHECK_INTERVAL_SECS` | `60` | Longest an ingestion pass that brings no epoch skips the search for landed writes left unpromoted; a pass with an epoch, the pass after a failure and the first pass always search ([data-model.md "Staged writes"](data-model.md#staged-writes)) |
| `L1_EPOCH_CLOSE_INTERVAL_SECS` | *(unset)* | The stand-in's epoch clock, and the maximum duration every epoch package publishes: the API host closes an epoch on this interval whether or not anything is orderable, so writes land without a manual `l1-dev close` and an idle interval is an epoch of zero acts — at 3 s, 28,800 epochs a day. Everything counted in epochs therefore counts wall time. Unset, there is no clock: an epoch closes only on `l1-dev close`, so a small instance's writes wait indefinitely. Production on the stand-in sets it too ([deployment.md "Configuration"](deployment.md#configuration)) |
| `STAGED_WRITE_GC_EPOCHS` | `1200` | Epochs before an unlanded staged write is collected — never one whose approval was sent, unless a dependency it declares is dead ([data-model.md "Staged writes"](data-model.md#staged-writes)) — about one hour at a 3-second epoch clock |
| `L1_STANDIN_SETTLEMENT_DELAY_EPOCHS` | `0` | Epoch closes a stand-in admission burn waits before it settles; `0` settles at the request. Above zero it opens the pending window a real realization's settlement depth has — the applicant's Registration then reads `RELAYING` until the burn settles ([auth.md "Approval and landing"](auth.md#approval-and-landing)) |
| `SESSION_SIGNING_SEED` | *(unset)* | 32-byte hex seed of the Ed25519 session-signing key ([auth.md](auth.md#tokens)), and the source of the key that hashes the addresses rate limits count by ([auth.md](auth.md#per-endpoint-rate-limits)); a new seed makes every access token already issued unusable and restarts those limits, while sessions stay and refresh. A release build refuses to start without it; unset in a dev build, an ephemeral key is generated and every restart is a new seed |
| `DEV_MAILER_LOG` | *(unset)* | Dev mailer log file (`tmp_dev/mailer.log` in `.env.example`, gitignored): every outbound message is also appended there, so hand tests read out-of-band secrets from one file; unset, no file logging |
| `MAILER` | `dev` | Outbound mail: `dev` logs every message and sends none; `smtp` delivers through `SMTP_URL` from `MAIL_FROM`, outside the request, and logs the recipient's domain and the subject but never the body. Any other value refuses to start, and so does `SMTP_URL` set while `MAILER` is `dev` |
| `SMTP_URL` | *(unset)* | The SMTP server, in lettre's URL form `scheme://user:pass@host:port/ehlo-name?tls=…` with the user and password percent-encoded. `smtps://` is TLS from the first byte (default port 465), `smtp://…?tls=required` is STARTTLS or no session (587). `smtp://…?tls=opportunistic` (587) and bare `smtp://` (25) are refused with credentials, which would cross the link unencrypted. Certificates are checked against the OS trust store, so the host needs its CA bundle. A secret: it carries the provider's password, and the server never prints it |
| `MAIL_FROM` | *(unset)* | The sender every message carries: an address with an optional display name, `CoGra <no-reply@example.org>` (quoted whole in `.env`, which needs quotes around a space). Required with `MAILER=smtp` |
| `SMTP_TIMEOUT_SECS` | `30` | The bound on one delivery, the connection and every SMTP command included; past it the send is logged as failed. Provisional until the first production send is measured |
| `WEB_ORIGIN` | `http://localhost:3000` | The per-environment web origin emailed links ride on ([auth.md "Link URLs"](auth.md#link-urls)) |
| `ADMISSION_BURN_MICRO` | `100000000000000` | The community-funded admission burn per approved applicant, micro-units — operational until the economics slice wires the subsidy machinery. 10^14 µ buys about 1.99 billion acts at the reference θ (50,186 µ), so no account runs out while the stand-in runs; the genesis cast is burned the same. The once-per-address funding guard means a changed value reaches only addresses funded after it; an existing account's budget is raised by the operator's `l1-dev burn` |
| `ACCOUNT_REAPER_INTERVAL_SECS` | `600` | Sweep interval of the account reaper — never-verified accounts past their 7-day bound are deleted whole ([auth.md](auth.md#account-lifecycle)) |
| `ACCOUNT_DELETION_INTERVAL_SECS` | `60` | Tick interval of the account-deletion executor — each tick finishes any execution left open, then executes up to 16 confirmed deletions past their 7-day grace ([erasure.md §5](../instances/erasure.md#5-the-self-service-triggers)). The executor of CoGra's own removals of a post or comment ticks at the same interval |
| `RATE_LIMIT_LOGIN_PER_IP` | `30` | Login attempts per IP per 15 min ([auth.md "Rate limiting"](auth.md#rate-limiting)). Every `RATE_LIMIT_*` count, this one and those below, is a positive integer: `0`, a negative number or a word refuses the API's start with the variable named |
| `RATE_LIMIT_REGISTER_PER_IP` | `5` | Application submits per IP per hour |
| `RATE_LIMIT_REGISTER_PER_LINK` | `20` | Application submits per invite link per day |
| `RATE_LIMIT_RESET_PER_IP` | `10` | Password-reset requests per IP per hour |
| `RATE_LIMIT_RESET_PER_EMAIL` | `3` | Password-reset requests per submitted email per hour (trips silently) |
| `RATE_LIMIT_RESEND_PER_EMAIL` | `5` | Verification resends per submitted email per hour (trips silently) |
| `RATE_LIMIT_CONFIRM_PER_IP` | `30` | Token confirmations per IP per 15 min |
| `RATE_LIMIT_EMAIL_CHANGE_REQUEST_PER_ACCOUNT` | `5` | Email-change requests per account per hour — the mail rate limit, refused visibly as `RATE_LIMITED` |
| `RATE_LIMIT_EMAIL_CHANGE_RESEND_PER_ACCOUNT` | `5` | Email-change resends per account per hour, refused the same way |
| `RATE_LIMIT_DELETION_REQUEST_PER_ACCOUNT` | `5` | Account-deletion requests (Resend included) per account per hour — the mail rate limit, refused visibly as `RATE_LIMITED` ([auth.md "Rate limiting"](auth.md#rate-limiting)) |
| `RATE_LIMIT_EMAIL_CHANGE_CODE_TRIES` | `5` | Wrong codes before an email-change code is disabled until a resend ([auth.md "Email change"](auth.md#email-change)) |
| `RATE_LIMIT_DEVICE_LOCK_ISSUE_PER_ACCOUNT` | `10` | Device-lock issues per account per hour, refused visibly as `RATE_LIMITED` ([auth.md "Device lock"](auth.md#device-lock)) |
| `RATE_LIMIT_DEVICE_LOCK_LIVE_CAP` | `32` | Live device locks one account may hold at once, refused the same way |
| `RATE_LIMIT_KEY_BACKUP_REPLACE_PER_ACCOUNT` | `5` | Key-backup replacements (`uploadKeyBackup` over a stored blob) per account per hour — each one mails the account's address a security notice; refused as `RATE_LIMITED`, nothing stored or mailed ([auth.md "Rate limiting"](auth.md#rate-limiting)) |
| `RATE_LIMIT_ATTEMPT_READ_PER_MINUTE` | `2400` | The attempt rate limit ([auth.md "The attempt rate limit"](auth.md#the-attempt-rate-limit)), charged per signed-in account before any operation's work and refused as `RATE_LIMITED`: read attempts per minute (burst), about ten times Explore typing at its debounce |
| `RATE_LIMIT_ATTEMPT_READ_PER_HOUR` | `30000` | Read attempts per hour |
| `RATE_LIMIT_ATTEMPT_CHECK_PER_MINUTE` | `60` | Check attempts — a password, code, token or link tested — per minute |
| `RATE_LIMIT_ATTEMPT_CHECK_PER_HOUR` | `200` | Check attempts per hour |
| `RATE_LIMIT_ATTEMPT_WRITE_PER_MINUTE` | `300` | Write attempts per minute (burst), about three times the heaviest honest minute — every other mutation, one per entry for the handshake legs and `approveApplicants`, and one per upload part |
| `RATE_LIMIT_ATTEMPT_WRITE_PER_HOUR` | `5000` | Write attempts per hour |
| `RATE_LIMIT_ATTEMPT_ANONYMOUS` | `off` | `address` keys a caller without a live session by its client address; `off` leaves it unkeyed. It stays `off` until the production proxy passes on each caller's real address ([open-questions.md](../open-questions.md) Q75) |
| `RATE_LIMIT_GC_INTERVAL_SECS` | `3600` | Sweep interval of the throttle-row GC, which deletes a row idle for a day; the login backoff's shape (threshold 5, 1 s doubling, 15 min cap) and the re-authentication backoff's (threshold 10, same doubling and cap) change in code, not env |
| `RATE_LIMIT_UPLOAD_PER_ACCOUNT` | `60` | Media uploads per account per hour — uploading is not an act, so this is the only cost control media has |
| `RATE_LIMIT_MARK_SEEN_PER_ACCOUNT` | `600` | `markSeen` calls per account per hour — the seen-list never compacts, so this bounds how fast a script can grow it; refused as `RATE_LIMITED` ([api-spec.md "Private viewer state"](api-spec.md#private-viewer-state)) |
| `RATE_LIMIT_REPORT_PER_ACCOUNT` | `10` | Content reports (`sendReport`) per account per day — each one mails an inbox people read; refused as `RATE_LIMITED`, nothing mailed ([api-spec.md "Auth and accounts"](api-spec.md#auth-and-accounts)) |
| `RATE_LIMIT_SIGN_POST` | `200` | The signing rate limit ([api-spec.md "Conventions"](api-spec.md#conventions)), refused as `WRITE_RULE_FAILED`: Post genesis acts per account per hour |
| `RATE_LIMIT_SIGN_COMMENT` | `300` | Comment genesis acts per account per hour |
| `RATE_LIMIT_SIGN_EDIT` | `200` | Edit records (Post, Comment, profile) per account per hour |
| `RATE_LIMIT_SIGN_STANCE` | `1000` | Opinion and Affinity acts, severance counter-records included, per account per hour |
| `RATE_LIMIT_SIGN_CLAIM` | `1000` | Tag and Reference acts — withdrawal counter-records and a creation batch's topics and citations included — per account per hour |
| `RATE_LIMIT_SIGN_APPROVAL` | `200` | Applicant approvals per account per day |
| `RATE_LIMIT_SIGN_ANY` | `10000` | The backstop: every staged act per account per day |
| `RATE_LIMIT_ADMISSION_FUNDING` | `20` | Fresh admission fundings per voucher per day — approvals of an already-funded applicant spend none; refused with the approval batch as `WRITE_RULE_FAILED` ([auth.md "Rate limiting"](auth.md#rate-limiting)) |
| `MEDIA_S3_ENDPOINT` | `http://localhost:9000` | The media service's S3 API endpoint. `stamp-net.sh` stamps it to the machine's LAN address like `DATABASE_URL` — the API and the store can live in separate WSL distros, where cross-distro localhost is dead — while the host firewall keeps the port closed to other devices; a phone reaches media through the web origin's `/media` proxy, never the store itself |
| `MEDIA_BUCKET` | `cogra-media` | The live bucket, world-readable by design; created by the `media-init` one-shot |
| `MEDIA_CARRIED_BUCKET` | `cogra-media-carried` | The carried area's bucket — an applicant's media waits here until the landing publishes it; no anonymous policy, no proxy route ([data-model.md "Media areas"](data-model.md#media-areas)) |
| `MEDIA_HELD_BUCKET` | `cogra-media-held` | The held area's bucket — the operator-only store a deleted asset's bytes leave the live bucket for; no anonymous policy, no proxy route, reached from the host alone |
| `MEDIA_HELD_S3_ENDPOINT` | `MEDIA_S3_ENDPOINT` | The held store's own service. Unset, the held bucket sits on the live service, as in compose; production runs a separate store on no published port ([deployment.md "The held store"](deployment.md#the-held-store)). Set, it needs both keys below, or the API refuses to start |
| `MEDIA_HELD_ACCESS_KEY_ID` | `MEDIA_ACCESS_KEY_ID` | The held service's access key |
| `MEDIA_HELD_SECRET_ACCESS_KEY` | `MEDIA_SECRET_ACCESS_KEY` | The held service's secret key |
| `MEDIA_HELD_REGION` | `MEDIA_REGION` | The region held-store requests are signed for |
| `MEDIA_ACCESS_KEY_ID` | `cogra_media` | Media store access key (also the store's root user in compose) |
| `MEDIA_SECRET_ACCESS_KEY` | `cogra_media_secret` | Media store secret key |
| `MEDIA_REGION` | `us-east-1` | S3 region the requests are signed for; any value the store accepts |
| `MEDIA_PORT` | `9000` | Exposed host port of the media S3 API |
| `MEDIA_CONSOLE_PORT` | `9001` | Exposed host port of the media store's web console |
| `MEDIA_BASE_URL` | `http://localhost:3000/media` | The public origin every `MediaAttachment.url` is minted against. In development the web dev server's `/media` proxy, so a phone loads bytes from the https origin it already trusts; in production the media origin or the CDN in front of it. The web client normalizes `/media/` URLs to same-origin relative paths, so any origin that proxies `/media` serves them |
| `MEDIA_ORIGIN` | `http://localhost:9000/cogra-media` | The web front's `/media` proxy target — the store's bucket URL (web-only; the binaries never read it). `stamp-net.sh` stamps it to the LAN address like `MEDIA_S3_ENDPOINT`, because the web server and the store can live in separate WSL distros where cross-distro localhost is dead |
| `MEDIA_MAX_UPLOAD_BYTES` | `10485760` | Per-picture upload cap. An ordinary over-cap upload gets a field-level `userError` naming `file` |
| `MEDIA_MAX_VIDEO_UPLOAD_BYTES` | `104857600` | Per-video upload cap — parity with the picture body, a post being ten pictures or one video. The multipart transport refuses at twice the larger of the two caps, which cap applies being a fact about bytes it has not sniffed yet |
| `MEDIA_ORPHAN_REAPER_INTERVAL_SECS` | `600` | Sweep interval of the media orphan reaper |
| `MEDIA_ORPHAN_MAX_AGE_SECS` | `86400` | How long an asset no parent references survives before the reaper collects it and its object |
| `MEDIA_UPLOAD_PART_SIZE_BYTES` | `8388608` | How large a piece a resumable upload is cut into ([api-spec.md "Resuming a large upload"](api-spec.md#content-authoring)). Refused below 5 MiB, the floor S3 puts under every part but the last — a smaller cut would accept every part and then fail to assemble. It also decides what a blip costs: a dropped connection loses at most the part in flight |
| `MEDIA_UPLOAD_SESSION_TTL_SECS` | `86400` | How long an unfinished upload survives before the media reaper aborts it and releases its parts. A day, matching `MEDIA_ORPHAN_MAX_AGE_SECS` — an upload nobody finished and an asset nobody attached are the same abandoned compose |
| `MEDIA_FFMPEG` | `ffmpeg` | The ffmpeg the ingest worker drives — a name looked up on `PATH`, or a path. Probed once at startup for an H.264 and an AAC encoder, and for the HDR tone map's filters. It runs with `PATH` as its whole environment, reads its input through the `file` protocol alone, and stops writing one byte past the destination's video cap |
| `MEDIA_TRANSCODE_TIMEOUT_SECS` | `1800` | The longest one re-encode may run before ffmpeg is killed and the job retried; a job is failed after its third attempt |
| `MEDIA_INGEST_POLL_SECS` | `2` | How long an idle ingest worker waits before looking for a `processing` asset again. A worker that just settled one claims the next at once |
| `MEDIA_INGEST_LEASE_SECS` | `60` | How long a worker's claim on a job holds without renewal; renewed every third of itself while the job runs. The most a crash delays the job that was in flight; a graceful stop hands it back at once. At least 3 |
| `MEDIA_INGEST_WORKERS` | `1` | Ingest workers in this process. Each runs one ffmpeg at a time and ffmpeg spreads an encode over every core, so more only help once uploads queue behind each other |
| `MEDIA_PROCESS_PERMITS` | `8` | Uploads held in memory for processing at once, process-wide; at least 1. An upload takes a permit once its bytes have fully arrived and holds it until its asset is stored, so a slow sender never holds one, and an upload with none free waits its turn. One upload in memory is at most twice the larger byte cap (200 MiB at the defaults), so eight bound upload processing at 1.6 GiB, a fifth of the API unit's 8 GiB memory limit |
| `MEDIA_STALE_UPLOADS_EXPIRY` | `24h` | The store-side backstop, for the uploads a crash orphans before their session row exists (compose-only). MinIO implements it as a server setting, not as an S3 `AbortIncompleteMultipartUpload` lifecycle rule — it rejects such a rule — and the expiry matches the TTL above: the same abandoned upload, seen from both sides. Another store needs the lifecycle rule instead |
| `MEDIA_STALE_UPLOADS_CLEANUP_INTERVAL` | `6h` | How often the store looks for them (compose-only) |
| `RANKER_URL` | `http://localhost:8090/graphql` | The server ranker pod `feedRanking` relays to ([miner-api.md](miner-api.md)); ranking never runs in the API process |
| `RANKER_TIMEOUT_MS` | `10000` | The bound on one relay call, the wait for an in-flight slot included; a slower pod answers `INTERNAL`. Provisional until the first warm round trip is measured |
| `RANKER_MAX_IN_FLIGHT` | `8` | Concurrent pod calls at most; a call that gets no slot within the timeout answers `INTERNAL`. Provisional |
| `RANKER_SERVE_MAX_IN_FLIGHT` | `80` | Read by the ranker pod, not the API: requests its `/graphql` serves at once, ten times the API's own `RANKER_MAX_IN_FLIGHT`; past it, 503 with `Retry-After` |
| `RANKER_SERVE_TIMEOUT_MS` | `30000` | Read by the ranker pod: the longest one request to it may take, three times the API's `RANKER_TIMEOUT_MS`, past which no caller is waiting |
| `BREACH_CHECK` | `hibp` | The password breach corpus ([auth.md "Password requirements"](auth.md#password-requirements)): `hibp` (live range API) or `off` (offline dev — no lookup) |
| `CLIENT_IP_SOURCE` | `ConnectInfo` | Client-IP derivation ([auth.md "Rate limiting"](auth.md#rate-limiting)): `ConnectInfo` (socket peer) by default; `RightmostXForwardedFor` only behind a reverse proxy that is the sole ingress. Any other value refuses to start: every other source reads a header a client can set |
| `GENESIS_HANDLE` | `genesis` | The Genesis Moderator's handle (`make bootstrap`) |
| `GENESIS_DISPLAY_NAME` | `Genesis Moderator` | The Genesis Moderator's display name |
| `GENESIS_EMAIL` | `genesis@cogra.local` | The operator login that reaches the genesis account |
| `GENESIS_PASSWORD` | *(none)* | Its password. No default: `make bootstrap` refuses without one, the posture `DATABASE_URL` takes, so a deployment that forgets it gets an error instead of an instance on a publicly-known password |
| `RUST_LOG` | `debug` | Log level filter (`trace`, `debug`, `info`, `warn`, `error`) |

The web front reads three variables of its own. They are listed here and
in `.env.example` because a developer copying that file cannot otherwise
learn they exist; no Rust binary reads any of them.

| Variable | Default | Description |
|---|---|---|
| `GRAPHQL_URL` | `http://localhost:8080/graphql` | Where the web server's `/graphql` rewrite sends requests (`web/next.config.ts`) |
| `PORT` | `3000` | The port the web server listens on (`web/scripts/prod.mjs`) |
| `WEB_UPSTREAM_PORT` | `3001` | The port the https front proxies to |

---

## Helper scripts

`scripts/` holds standalone dev helper scripts. Current inventory:

- `scripts/stamp-net.sh` — rewrites the `DATABASE_URL` host and
  `WEB_ORIGIN` in `.env` to the machine's current LAN IPv4, re-issues
  the dev server's certificate for that address, and stages the mkcert
  root CA behind it at
  `android/app/src/devCa/res/raw/cogra_dev_ca.pem` (gitignored — the CA
  is per-machine). Run it after every network change on setups where
  the DB, the API, or the phones sit on different network namespaces
  and rendezvous on the host's LAN address. It needs iproute2 for the
  address, so it runs on Linux — inside the dev shell, not on a Windows
  host.

  Its exit codes say how far it got: **0** stamped and certified, **1**
  nothing was done (a variable it stamps is missing from `.env`, or one
  did not take the stamp — either way `.env` is left as it was), **3**
  stamped but not certified, because mkcert is not on `PATH`. After a 3
  the web servers still start, on a certificate Next issues for
  `localhost` alone, and only the tunnel route works; `make web-dev` and
  `make web-prod` say so.

---

## Make Commands

`make help` prints every target with its description, generated from the
Makefile itself. It is the list — a second copy here would only drift
away from it, and did.

The three that decide the shape of a session:

- `make run` — first time: `init`, then `dev`.
- `make dev` — start the databases, migrate, start the API.
- `make ci` — the Rust gates, before pushing. `make ci-all` adds the
  client and design jobs, which need a JDK pair, the Android SDK, and
  Node.

### The contract artifacts

Five generated files carry these contracts — four at the repo root, the
palette's scheme under `design/tokens/` — and they all work the same
way: the side that owns the fact writes the file, every consumer pins to
it by test, and nothing transcribes a value out of it into code. A
regeneration that changes a byte fails the exporter's own drift test and
runs both client jobs, so a client can never quietly disagree with the
server about a number it enforces.

| Artifact | Owner | Regenerate |
|---|---|---|
| `schema.graphql` | the Rust schema | `make schema` |
| `client-crypto-vectors.json` | `common::l1` | `make vectors` |
| `client-constants.json` | `api` — caps, page size, registration grammar, write-handshake constants | `make constants` |
| `stance-fold-vectors.json` | `common::l1::fold` | `make fold-vectors` |
| `design/tokens/scheme.json` | the generator in `web/src/lib/ui/design-tokens.test.ts`, via web ([readme §4 Colour](../../design/readme.md#colour)) | `make tokens` |

### What the gates cost

Every recurring action gets an expected duration and a tolerance
([engineering-process.md](engineering-process.md) — a commissioned
surface has a measured, recorded budget). Exceeding one is a finding,
not a cost to absorb. Measured on the Home PC's WSL toolboxes
(`claude-cogra`, `claude-android`) with warm dependency builds unless
noted; a cold build pays its dependency graph on top.

| Action | Budget | Measured |
|---|---|---|
| `make lint-corpus` | 30 s | 10–17 s (2026-09-04, 1947 sources) |
| `cargo test -p cogra-linter` | 3 min | 61–90 s (2026-09-04) |
| `cargo fmt --all -- --check` | 30 s | 6–11 s (2026-09-04) |
| `cargo test --all` | 12 min | 6 m 36 s (2026-09-04, warm, own test database) |
| `make constants` | 60 s | 23 s (2026-09-04, cold `api` build) |
| `make vectors` | 30 s | 3 s (2026-09-04) |
| `make fold-vectors` | 30 s | 9 s (2026-09-04) |
| `cargo clippy -p cogra-linter --all-targets` | 2 min | 36 s (2026-09-04) |
| `cargo test -p api --test client_operations` | 2 min | 31–40 s (2026-09-04, warm, own test database) |
| `make docs-link-check` | 60 s | 8.5 s (2026-09-04, 150 files / 1520 links) |
| `make android-build` | 20 min | 13 min 2 s cold (2026-08-20); 12 min 21 s warm (2026-09-04) |
| `make android-lint` | 3 min | 61 s (2026-09-04, warm) |
| android module unit tests (5 modules) | 5 min | 115 s (2026-09-04, warm) |
| `make wait-db` / `make wait-media` | `WAIT_TIMEOUT`, 300 s | seconds on a warm stack; the timeout is the bound, not the expectation |

CI jobs carry the same discipline as `timeout-minutes`, which is the
budget the runner enforces: a job with none runs to GitHub's six-hour
default. The measurements are one run of every job on 2026-09-04, with
the action caches warm; a run that invalidates them — a `Cargo.lock`
bump, a new Gradle or npm dependency — pays its whole graph on top,
which is the case the headroom is for.

| Job | timeout-minutes | Measured |
|---|---|---|
| Detect code changes | 5 | 9 s |
| Corpus lint | 20 | 2 m 37 s |
| Lint | 30 | 2 m 19 s |
| Test | 45 | 12 m 34 s |
| Query budgets | 30 | 2 m 40 s |
| Android | 45 | 1 m 31 s |
| Web | 30 | 7 m 1 s |
| Design | 20 | 1 m 54 s |
| Markdown link check | 15 | 6 s |

`Test` dominates because it builds sqlx-cli from source; `Query budgets`
reaches the same database in a fifth of the time by letting
`#[sqlx::test]` apply the migrations instead. `Test` also installs
ffmpeg for the media ingest tests, which is not in the measurement
above.

### Reaching the web dev server from the phone

The page must arrive in a
[secure context](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts):
without one `crypto.subtle` is undefined, the key-custody code throws on
first paint, and nothing hydrates. Two origins qualify — `localhost`,
trusted as secure whatever the scheme, and any `https` origin, trusted by
scheme regardless of who signed the certificate. That gives two routes.

**A cabled phone: the tunnel.** Nothing to configure, and the origin is
the one the server started on:

```bash
adb reverse tcp:3000 tcp:3000    # then browse https://localhost:3000
```

**A phone on the LAN or the hotspot, and any guest's phone: https.**
`make web-dev` runs `next dev --experimental-https` and Next's dev server
listens on every interface by default. The certificate it serves is the
one `scripts/stamp-net.sh` issued through
[mkcert](https://github.com/FiloSottile/mkcert), naming `localhost` and
the machine's current address; where no stamped pair exists Next
generates its own, which names only `localhost` and so serves the tunnel
route alone. `WEB_ORIGIN` follows the same address, so emailed links
resolve for guests too: `https://<address>:3000`.

Guests browse `https://<the dev machine's LAN or hotspot address>:3000`
and step past the certificate warning — their browser does not trust
that CA, and a bypassed warning still leaves an https origin, which is
what the secure context depends on. They land on the login page, which
offers the Android app as a download from `web/public/downloads/`
(gitignored): `make web-apk` stages whatever `make android-build`
produced, and `make guest-apk` builds and stages the one a guest can
actually sign in with.

Requests for dev-only assets then come from a private-range origin rather
than the address the server started on, so `next.config.ts` allowlists the
RFC 1918 ranges under `allowedDevOrigins`; without it Next blocks `/_next/*`
and the HMR socket. If the dev server runs inside a WSL distro, the LAN
route additionally needs that distro's ports exposed on the host's
interfaces — WSL's NAT keeps them private otherwise.

The phone never talks to the API directly: the dev server proxies
`/graphql` to `GRAPHQL_URL`, default `http://localhost:8080/graphql`,
which is right whenever the API runs beside it. That hop is server-side,
so it stays plain http without mixing content into the https page — the
phone only ever talks to the web origin.

**The guest APK.** A browser can be told to proceed past an untrusted
certificate; an installed app cannot. `make guest-apk` therefore builds
the debug APK against `WEB_ORIGIN` — `cogra.graphqlUrl` becomes
`https://<address>:3000/graphql`, so the app rides the same `/graphql`
proxy the browser does, over the same https origin — and the debug
variant trusts the mkcert root CA that stamp-net.sh staged, as a
[debug-only trust anchor](https://developer.android.com/privacy-and-security/security-config#TrustingDebugCa)
Android ignores unless the build is debuggable. Nothing the phone sends
leaves TLS, and a release build cannot inherit that trust: the CA rides
a source set the debug variant alone compiles, and the anchor sits in a
`debug-overrides` block that a non-debuggable build discards.

Both the address and the CA are compiled in, so a guest phone that
followed the dev machine onto a different network needs a new APK:
re-run `scripts/stamp-net.sh`, restart the dev server, `make guest-apk`,
and have the guest download and install it again.

### Hand-testing against a production build

Hand tests run against the production build, not the dev server. The dev
server compiles each route the first time it is asked for, so on a phone
over the LAN the first visit to every screen is a wait rather than a
test; `next build` output answers at once and is what the app ships as.

```bash
make web-prod    # codegen, next build, then serve https on :3000
```

One command, and it stays in the foreground serving until interrupted.
The origin is the same one the dev server uses —
`https://<the machine's LAN address>:3000` — so a phone that already
stepped past the certificate warning, and a guest APK built against that
address, both keep working.

`next start` serves plain http only, and
[Next's self-hosting guide](https://nextjs.org/docs/app/guides/self-hosting)
puts a reverse proxy in front of it rather than teaching the server TLS.
`web/scripts/prod.mjs` is that proxy, built from `node:https` and
`node:http` alone: it terminates TLS with the mkcert pair
`scripts/stamp-net.sh` stamped into `web/certificates/` — the same pair
`next dev` is handed — and forwards to `next start` bound to the
loopback, so only the TLS front is ever on the LAN. Responses are piped
rather than collected, because the App Router streams them.

There is no stamped pair on a fresh clone, and the script says so and
stops rather than generating one: a self-signed stand-in would name
neither this machine's address nor the CA the guest APK pins. Run
`scripts/stamp-net.sh` first.

Ports come from the environment where the defaults collide: `PORT` is
the https port (3000), `WEB_UPSTREAM_PORT` the loopback port `next start`
takes (3001). The dev path is untouched — `make web-dev` still runs
`next dev --experimental-https` against the same certificates.

---

## Database Tools

### The l1-dev CLI

The slice-0 hand-test driver: it plays the device (key generation, both
signing steps of the admission handshake) and drives the stand-in's
dev-only surfaces (burn credit, epoch close) plus mirror ingestion.

```bash
cargo run -p api --bin l1-dev keygen
cargo run -p api --bin l1-dev burn <address> <micro>
cargo run -p api --bin l1-dev submit <seed-hex> <family> <target> [middle] [p_d] [p_i] [payload]
cargo run -p api --bin l1-dev close     # close the current epoch, empty or not
cargo run -p api --bin l1-dev ingest    # pull published epochs into the mirror
cargo run -p api --bin l1-dev rebuild   # wipe the mirror and re-ingest everything
cargo run -p api --bin l1-dev balance <address>
cargo run -p api --bin l1-dev status    # mirror cursor + records per epoch
```

### The release CLI

The one writer of the release registry `appVersions` serves
([api-spec.md](api-spec.md), Application versions). A release row is
operator state, so it is written by this binary against whatever
`DATABASE_URL` names, never through the API.

```bash
cargo run -p api --bin release -- publish \
    --component android|web|backend|ios [--component …] \
    --version 0.1.3 --notes-file notes.txt \
    [--patch-notes-url URL] [--released-by UUID …] [--released-at RFC3339]
cargo run -p api --bin release -- list [--component …]
make release-publish ARGS="--component web --version 0.1.3 --notes-file notes.txt"
```

- `notes.txt` holds one note per line; each line is one paragraph on
  the release's card. A blank line refuses the publish.
- The release page defaults to
  `https://github.com/helping-kaiser/cogra/releases/tag/v<version>`.
- `--released-at` backfills; the default is now.
- Naming several components writes one row each in one transaction: a
  component that already has the version refuses the whole publish.

**The ordering law.** A component's row is published only once that
component's artifact is live, because the row is what tells a running
client it is behind, and Update now must lead somewhere that has the
release:

- **web**: as the deploy's last step, after the new build serves — a
  reload then lands in the new version;
- **android**: once the store track shows the release available to the
  cohort, so the listing Update now opens offers it;
- **before either**: the public GitHub release `v<version>` exists,
  since every card's door opens it.

One version string per release on every shipped client keeps the
components' lists the same release line.

For a hand test, the same CLI seeds a dev database: an `android` row
matching the debug build's `versionName`, then a newer one, shows the
behind state.

### The account CLI

Freezes an account, ends the freeze
([auth.md "A frozen account"](auth.md#a-frozen-account)), and deletes a
frozen account for good
([auth.md "Deletion by CoGra"](auth.md#deletion-by-cogra)). It also cancels
the deletion a holder asked for. Operator state like a release row, so it is
written by this binary against whatever `DATABASE_URL` names; the running
server follows a freeze at the account's next request, and finishes a
deletion within about a minute.

```bash
cargo run -p api --bin account -- freeze <handle|id>        # an ordinary freeze
cargo run -p api --bin account -- hold <handle|id>          # a legal hold, from either other state
cargo run -p api --bin account -- release-hold <handle|id>  # the hold becomes an ordinary freeze
cargo run -p api --bin account -- unfreeze <handle|id>      # ends whichever stands
cargo run -p api --bin account -- show [id]                 # what stands, every earlier freeze, its deletion
cargo run -p api --bin account -- delete <handle|id> --cause <rules|legal>  # a frozen account, for good
cargo run -p api --bin account -- cancel-deletion <id>      # ends the deletion its holder asked for
```

Each act can be repeated. `freeze` on a held account and `release-hold`
on an account that is not frozen change nothing and exit with an error;
`release-hold` on an ordinary freeze answers `unchanged`. The output
names the handle, the id, the states with their times, and a confirmed
deletion's date if one is running.

`show` without an id asks for the handle and reads it from standard input,
so the handle is in no command line: that stays in the shell's history and
the host's logs. A handle given as an argument is refused with a line that
says this. In a container the question needs the input attached (`exec -i`);
`show <id>` asks nothing.

`delete` prints what it will do, that it cannot be undone, and that
CoGra loses the holder's mail address with it, so anything they must be
told is sent first. Its question names the account by handle and id. It
reads the account's full handle from standard input, and deletes only if
that is what was typed; there is no flag that skips it. An input that
ends before any answer, and five minutes without one, end the command
with an error and nothing changed. A container needs its input attached
(`exec -i`).

Deleting again changes nothing and is no error, as long as the account is
still found: by its id always, by its handle only until the deletion is
finished. The handle is redacted then: the command answers
`no such account` with an error, or finds whoever has taken the freed
handle since. So copy the id from the first line, and use it for `show`
and every later act.

`cancel-deletion` ends the deletion the holder asked for, confirmed or not
yet, as the holder's own cancel does. It prints which deletion is pending and
when it is due, and reads the account's full handle from standard input under
the same rules as `delete`. The mailed link stops working, and CoGra tells
the holder nothing. While a freeze or a legal hold stands it is refused with
an error, like the holder's own cancel, and nothing is written. With no
deletion pending it answers `unchanged`; on an account that was deleted
already it exits with an error. It takes the id alone.

It is for an account whose holder cancelled after the backup a database was
restored from. A deletion past its date is carried out as soon as the API
starts, so the order after a restore is: `make migrate`, `cancel-deletion`
with `DATABASE_URL` naming the restored database, and only then the API.

**Do not use `delete` before the released web and Android clients know
the removal agent `PLATFORM`**: an older one tells readers that the
author removed the posts.

The command never migrates, `show` included. Before it reads or writes
an account it compares the database's applied migrations with the ones
in its own binary, and refuses with an error when the database is
behind, is ahead, or has applied another text of a migration; the line
says which, and what to do. A dev database is migrated first with
`make migrate`.

### The content CLI

Removes one post or one comment, whoever wrote it, while the author's
account stands ([erasure.md §5](../instances/erasure.md#5-the-self-service-triggers)).
It writes the order to whatever `DATABASE_URL` names, and the running
server carries it out within about a minute.

```bash
cargo run -p api --bin content -- remove <post|comment> <id> --cause <rules|legal> --case <C-2026-1> --by <op1>
cargo run -p api --bin content -- show   <post|comment> <id>   # the order, whether it is finished, whose mark stands
```

A post's `<id>` is in its address, `/posts/<id>`. A comment's is the
`comment=` part of its link, `/posts/<post id>?comment=<id>`. The cause, the
case number and the operator are all required, in this order. A case number is
`C-`, a year and a number, and an operator is `op` and a number: nothing
about a person fits in either. The file number of a court or an authority
belongs in the case file kept by hand.

`remove` prints which piece it is, whose, when it was written, how many
versions and pictures go, and how many of the pictures stay because other
posts, comments or profiles show them. A video counts among the pictures,
and its poster counts too. A picture that is itself the problem is gone only
once every piece that shows it is removed. It says whether the author's
account is under a legal hold, which forbids nothing here, and whether the
account has a verified mail address, never the address. It never prints the
words or the title. Then it asks for the piece's id again and writes the
order only if that is what was typed; there is no flag that skips it. An
input that ends before any answer, and five minutes without one, end the
command with an error and nothing changed. A container needs its input
attached (`exec -i`).

**The author is not told by CoGra.** Whoever has to be told is written to by
hand, with the case number of the order.

It refuses, with an error and nothing written, an unknown id, an id of the
other kind, a piece that was removed before and of which nothing is left,
and one that still waits with an application. It refuses too when the
piece's mark is no longer the one it printed, be it a new one or none: run
the command again. Ordering a piece a second time
is no error: it answers `unchanged` with the first order's case number.
There is no way back.

While the author's account is being deleted by its holder with its content,
the first removal's mark stands, so `remove` says that readers will see it as
removed by its author or by CoGra. Where CoGra deletes the account they see
CoGra's removal in either case; `show` tells the two apart.

A piece can wear a mark and have parts standing: an author who removes only
the newest version leaves the older ones and their pictures. `remove` takes
such a piece. It says whose removal the mark is, how readers are told of it,
and how much still stands.
The rest is removed and archived under CoGra's name, and readers keep seeing
the mark the piece has. The mark of an edit that never landed stops showing
when the edit expires while a version under it still reads. If that is
before the run, readers see CoGra's mark.

`show` says how long an open order has been open. The server runs every open
order once per `ACCOUNT_DELETION_INTERVAL_SECS`. After five such intervals
`show` says that the order is not finishing: no server is running, its run
fails each time, or a part of the piece still stands after each run. A
running server's log then has a warning at every tick with the class of what
stops them and the number of such orders, and no id. The command reads the
interval from its own environment, which must match the server's.

**Do not use `remove` before the released web and Android clients know the
removal agent `PLATFORM`**: an older one tells readers that the author
removed the piece.

Like the account CLI, it never migrates, and refuses a database whose
migrations are not its own, `show` included.

### Postgres

Connect with any Postgres client using credentials from `.env`:
```
host:     localhost
port:     5432
user:     gnp
password: gnp_secret
database: gnp_db
```

Or through the container (`gnp` is `COMPOSE_PROJECT`'s default):
```bash
docker exec -it gnp_postgres psql -U gnp -d gnp_db
```

---

## Migrations

Migrations live in `migrations/` and are managed by sqlx-cli.

```bash
# Create a new migration
sqlx migrate add <name>

# Run pending migrations
make migrate

# Revert is not supported by SQLx by default — write down migrations manually
```

Migration files are numbered and named, e.g. `20240101000000_create_users.sql`.

## Compile-time-checked queries

`postgres-store` uses the `sqlx::query!` / `query_as!` / `query_scalar!`
macros: SQL is parsed, columns and types are matched against the Rust side,
and bind counts are verified **at compile time**. A column rename or a
struct/schema mismatch is a build error, not a runtime surprise.

The macros need the schema at compile time, from one of two sources:

- a **live database** (`DATABASE_URL` set, migrations applied), or
- the committed **`.sqlx/` offline cache** at the repo root.

So the build works without a database — CI's lint job and any DB-less
`cargo build` read from `.sqlx/`. The cost is that `.sqlx/` must be kept in
sync with the queries:

```bash
make sqlx-prepare   # after changing any query or migration; commit the result
make sqlx-check     # verify .sqlx/ is current (what CI's test job runs)
```

Two CI jobs enforce this from both directions: the **lint** job builds with
`SQLX_OFFLINE=true` (no database), so a query changed without re-running
`sqlx-prepare` fails with "no cached data for this query"; the **test** job
runs `cargo sqlx prepare --check` against the freshly-migrated live schema,
catching a migration that shifted a column under an unchanged query string.

When iterating with a live DB up (`make up`), the macros check against it
directly, so transient mismatches surface immediately — regenerate `.sqlx/`
before committing.

---

## Running Tests

```bash
# All tests
make test

# Single crate
cargo test -p l1-standin

# Single test
cargo test -p postgres-store test_name

# With output
cargo test -- --nocapture
```

Integration tests that hit the database require Postgres to be running (`make up`).

---

## Code Style

- `cargo fmt` enforced in CI — run `make fmt` before committing
- `clippy -D warnings` enforced in CI — run `make lint` to check
- No `unwrap()` in library code — use `thiserror` / `anyhow` appropriately
- SQL in `postgres-store` only — except the `l1-standin` crate, which
  owns its own `l1_*` tables (it plays the substrate, not CoGra's store;
  the whole set is dropped at the swap)
