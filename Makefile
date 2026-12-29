-include .env
export

# ?= so a machine-local .env can point at another compose runtime
# (e.g. podman in a WSL toolbox — development.md "Environment Variables").
DOCKER_COMPOSE ?= docker compose -f docker/docker-compose.yml
# A value with spaces is double-quoted in .env, the only form dotenvy (the
# binaries read the same file) parses; make keeps the quotes as part of the
# value, so they are taken off the two command overrides here.
DOCKER_COMPOSE := $(subst ",,$(DOCKER_COMPOSE))
CARGO          = cargo

# The bucket the media one-shot provisions, so `wait-media` can probe the
# postcondition rather than a proxy for it. Same default as compose and
# .env.example (development.md "Environment Variables").
MEDIA_BUCKET ?= cogra-media
# The operator-only bucket the one-shot provisions last (data-model.md
# "Media areas"): its existence is the postcondition `wait-media` probes.
MEDIA_HELD_BUCKET ?= cogra-media-held

# How long a readiness wait may take before it fails with a message.
# Generous against a cold image pull on a slow link; the point is that an
# unreachable or misconfigured compose runtime ends in an error instead of
# hanging make forever behind one line of output.
WAIT_TIMEOUT ?= 300

# The debug APK the web app hands to hotspot guests (development.md
# "Reaching the web dev server from the phone"): built by android-build,
# staged into web/public by web-apk, gitignored at the destination.
ANDROID_DEBUG_APK = android/app/build/outputs/apk/debug/app-debug.apk
WEB_APK_DIR       = web/public/downloads

# The dev machine's mkcert root CA, staged by scripts/stamp-net.sh: the
# guest APK trusts it so it can talk https to this machine's web origin.
ANDROID_DEV_CA = android/app/src/devCa/res/raw/cogra_dev_ca.pem

.PHONY: help init up down reset-db migrate wait-db wait-media api ranker api-release bootstrap release-publish run ci ci-all lint lint-corpus regenerate fmt test build deploy-images logs dev docs-link-check schema ranker-schema vectors constants fold-vectors intent-vectors envelope-vectors ranker-vectors tokens sqlx-prepare sqlx-check android-ci android-lint android-format android-test android-build web-dev web-prod web-apk guest-apk web-ci design-ci fuzz-interchange fuzz-linter

help: ## Show available commands
	@grep -hE '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-15s\033[0m %s\n", $$1, $$2}'

init: ## First-time setup: copy .env, check & install dependencies
	@if [ ! -f .env ]; then \
		cp .env.example .env; \
		echo "Created .env from .env.example"; \
	else \
		echo ".env already exists, skipping"; \
	fi
	@$(DOCKER_COMPOSE) version >/dev/null 2>&1 || { echo "Error: the configured compose runtime does not answer: $(DOCKER_COMPOSE)"; exit 1; }
	@command -v cargo >/dev/null 2>&1 || { echo "Error: cargo is not installed (install via https://rustup.rs)"; exit 1; }
	@if ! command -v sqlx >/dev/null 2>&1; then \
		echo "Installing sqlx-cli..."; \
		cargo install sqlx-cli --no-default-features --features postgres; \
	else \
		echo "sqlx-cli already installed"; \
	fi
	@echo "All dependencies ready."

up: ## Start all services (Postgres, the media object store)
	$(DOCKER_COMPOSE) up -d

down: ## Stop all services
	$(DOCKER_COMPOSE) down

reset-db: ## Wipe all data volumes and restart fresh
	$(DOCKER_COMPOSE) down -v
	$(DOCKER_COMPOSE) up -d
	$(MAKE) wait-db
	$(MAKE) migrate
	$(MAKE) wait-media
	@echo "Done. Databases are clean and migrated."

migrate: ## Run pending Postgres migrations
	sqlx migrate run --source migrations --database-url $(DATABASE_URL)

wait-db: ## Block until Postgres accepts connections
	@echo "Waiting for Postgres to be ready..."
	@deadline=$$(( $$(date +%s) + $(WAIT_TIMEOUT) )); \
	until $(DOCKER_COMPOSE) exec -T postgres pg_isready -U $(POSTGRES_USER) > /dev/null 2>&1; do \
		[ $$(date +%s) -lt $$deadline ] || { echo "Error: Postgres was not ready within $(WAIT_TIMEOUT)s — see 'make logs'"; exit 1; }; \
		sleep 1; \
	done

# The postcondition, not a proxy for it: `mc stat` on the held bucket
# succeeds only after the media-init one-shot created the live bucket and
# opened anonymous download on it, then created the carried and held
# buckets with no anonymous policy — the held one last, so its existence
# is the whole of what provisioning does. Waiting on
# the SERVER instead let `make dev` start the API in the window between a
# ready store and a provisioned one — widest right after `reset-db`, which
# destroys the volume and guarantees the one-shot has real work to do.
wait-media: ## Block until the media object store has its buckets
	@echo "Waiting for the media store's buckets to be provisioned..."
	@deadline=$$(( $$(date +%s) + $(WAIT_TIMEOUT) )); \
	until $(DOCKER_COMPOSE) exec -T media mc stat local/$(MEDIA_HELD_BUCKET) > /dev/null 2>&1; do \
		[ $$(date +%s) -lt $$deadline ] || { echo "Error: the bucket $(MEDIA_HELD_BUCKET) was not provisioned within $(WAIT_TIMEOUT)s — see 'make logs' for the media-init one-shot"; exit 1; }; \
		sleep 1; \
	done

api: ## Start the API server
	$(CARGO) run -p api

ranker: ## Start the ranker pod beside the API (API_URL, RANKER_BIND; ranker-core §4.4)
	$(CARGO) run -p ranker-server --bin cogra-ranker

api-release: ## Start the API server (optimized build; realistic auth/crypto latency)
	$(CARGO) run --release -p api

# A target directory of this checkout's own. On /mnt/c or /mnt/d worktrees
# cargo's mtime-based fingerprints can be reused across worktrees that share
# one target dir, silently exporting stale SDL from another checkout's binary
# while reporting green. Giving the export its own directory removes the
# sharing that causes it, where forcing a full rebuild every time treated the
# symptom and charged every machine for a hazard only worktrees have.
SCHEMA_TARGET_DIR ?= target/schema

schema: ## Regenerate schema.graphql (the frontend contract) from the Rust schema
	CARGO_TARGET_DIR=$(SCHEMA_TARGET_DIR) $(CARGO) run -p api --bin export-schema > schema.graphql

ranker-schema: ## Regenerate ranker-schema.graphql (the pod's contract the api's relay generates from) from ranker-server
	CARGO_TARGET_DIR=$(SCHEMA_TARGET_DIR) $(CARGO) run -p ranker-server --bin export-ranker-schema > ranker-schema.graphql

vectors: ## Regenerate client-crypto-vectors.json (the client crypto contract) from common
	UPDATE_CLIENT_VECTORS=1 $(CARGO) test -p common --test client_vectors

constants: ## Regenerate client-constants.json (the caps, page size, registration and write-handshake constants both clients pin to) from api
	UPDATE_CLIENT_CONSTANTS=1 SQLX_OFFLINE=true $(CARGO) test -p api --test client_constants

fold-vectors: ## Regenerate stance-fold-vectors.json (the local stance fold both clients re-implement) from common
	UPDATE_STANCE_FOLD_VECTORS=1 $(CARGO) test -p common --test stance_fold_vectors

intent-vectors: ## Regenerate intent-vectors.json (the device intent check both clients implement) from common
	UPDATE_INTENT_VECTORS=1 $(CARGO) test -p common --test intent_vectors

envelope-vectors: ## Regenerate envelope-vectors.json (the payload envelope decoder both clients implement) from common
	UPDATE_ENVELOPE_VECTORS=1 $(CARGO) test -p common --test envelope_vectors

ranker-vectors: ## Regenerate crates/ranker/tests/vectors/ranker-vectors.json (the ranker's bit-exact golden vectors) from ranker
	UPDATE_RANKER_VECTORS=1 $(CARGO) test -p ranker --test vectors

tokens: ## Regenerate design/tokens/scheme.json (the M3 scheme design/tokens/colors.css transcribes) from design.md §2.2
	cd web && UPDATE_DESIGN_TOKENS=1 npx vitest run src/lib/ui/design-tokens.test.ts

sqlx-prepare: ## Regenerate the committed .sqlx/ offline metadata (needs a live, migrated DB)
	$(CARGO) sqlx prepare --workspace --database-url $(DATABASE_URL)

sqlx-check: ## Verify .sqlx/ matches the queries against the live schema (needs a live, migrated DB)
	$(CARGO) sqlx prepare --workspace --check --database-url $(DATABASE_URL)

bootstrap: up ## One-time instance setup: seed genesis and land the L1 genesis records
	$(MAKE) wait-db
	$(CARGO) run -p api --bin bootstrap

# A component's row is published only once its artifact is live
# (development.md "The release CLI"); ARGS carries the CLI's flags.
release-publish: up ## Publish a release into the registry: make release-publish ARGS="--component web --version 0.1.1 --notes-file notes.txt"
	$(MAKE) wait-db
	$(CARGO) run -p api --bin release -- publish $(ARGS)

dev: up ## Start DBs, run migrations, then start the API
	$(MAKE) wait-db
	$(MAKE) migrate
	$(MAKE) wait-media
	$(MAKE) api

run: init dev ## Full start: init + dev (first-time friendly)

ci: lint lint-corpus sqlx-check test docs-link-check ## Run the Rust gates locally: lint + corpus lint + sqlx metadata check + test + docs links

# Every gate ci.yml has. Kept separate from `ci` because the client and
# design jobs need toolchains the Rust ones do not — a JDK pair and the
# Android SDK, and Node — and because ci.yml gates each of them on its own
# tree changing, so a backend-only change pays for none of them.
ci-all: ci android-ci web-ci design-ci ## Run every gate ci.yml has, clients and design included

lint: ## Run clippy and fmt check (read-only, matches CI)
	$(CARGO) fmt --all -- --check
	SQLX_OFFLINE=true $(CARGO) clippy --all-targets --all-features -- -D warnings

# The corpus linter over its own repository (mirrors the corpus-lint job in
# ci.yml). Debug rather than release: the lane compiles the crate in debug
# for its test suite anyway, so the check binary is a by-product, where
# release would buy ~2 s of runtime for a separate optimized build of the
# crate and its dependencies (crates/cogra-linter/docs/commissioning.md).
# Exit 1 is findings on the failing set, 2 is the linter itself failing.
lint-corpus: ## Run the corpus linter over the repository (mirrors the corpus-lint job in ci.yml)
	$(CARGO) run -p cogra-linter --bin cogra-lint -- check

regenerate: ## Regenerate every generated register the corpus linter maintains, over the whole corpus
	$(CARGO) run -p cogra-linter --bin cogra-lint -- regenerate

fmt: ## Format all code
	$(CARGO) fmt --all

test: ## Run all tests
	$(CARGO) test --all

# One input glob and nothing else: every flag, and the exclusions, live in
# lychee.toml, which lychee reads by default and docs-ci.yml therefore reads
# too. The glob is recursive because the gate fires on '**/*.md' — a check
# whose trigger is wider than its coverage goes green having examined
# nothing relevant to the change.
docs-link-check: ## Check markdown link targets + anchors (mirrors docs-ci.yml; needs lychee)
	@command -v lychee >/dev/null 2>&1 || { echo "Error: lychee not found (cargo install lychee)"; exit 1; }
	lychee '**/*.md'

build: ## Build all crates
	$(CARGO) build --all

# The production images (deployment.md "Images"), tagged with the commit
# they are built from — the tag a deploy names (deploy/scripts/deploy.sh).
# A dirty tree would ship code no commit names, so it refuses one.
CONTAINER ?= podman
CONTAINER := $(subst ",,$(CONTAINER))
DEPLOY_REV  = $(shell git rev-parse HEAD)
DEPLOY_TAG  = $(shell git rev-parse --short=12 HEAD)

deploy-images: ## Build the production images: cogra-api, cogra-web, cogra-ranker, tagged with the commit (needs podman)
	@test -z "$$(git status --porcelain)" || { echo "Error: commit or stash first — an image is tagged with the commit it was built from"; exit 1; }
	$(CONTAINER) build -f deploy/Containerfile.api --build-arg GIT_SHA=$(DEPLOY_REV) -t cogra-api:$(DEPLOY_TAG) .
	$(CONTAINER) build --ulimit nofile=65536:65536 -f deploy/Containerfile.web --ignorefile deploy/web.containerignore --build-arg GIT_SHA=$(DEPLOY_REV) -t cogra-web:$(DEPLOY_TAG) .
	$(CONTAINER) build -f crates/ranker-server/Containerfile --label org.opencontainers.image.revision=$(DEPLOY_REV) -t cogra-ranker:$(DEPLOY_TAG) .
	@echo "Built cogra-{api,web,ranker}:$(DEPLOY_TAG). Ship them: $(CONTAINER) save -m cogra-api:$(DEPLOY_TAG) cogra-web:$(DEPLOY_TAG) cogra-ranker:$(DEPLOY_TAG) | ssh <host> sudo podman load"

# The audit-phase fuzz lane (docs/design.md preview:xchg:fuzz-plan).
# cargo-fuzz needs the nightly compiler's -Zsanitizer, so this is a
# separate toolchain from the one `ci` runs and is deliberately NOT a
# dependency of `ci` — run it by hand. Override FUZZ_CARGO to pin a
# nightly (e.g. FUZZ_CARGO='cargo +nightly-2026-08-01') and FUZZ_TIME
# for a longer campaign. cddl_parse is expected to end in a libfuzzer
# timeout on the recorded parser-DoS; that does not fail the lane.
FUZZ_CARGO ?= cargo +nightly
FUZZ_TIME  ?= 60

fuzz-interchange: ## Run the cogra-interchange fuzz targets (needs nightly + cargo-fuzz + python3; not a CI gate)
	@command -v cargo-fuzz >/dev/null 2>&1 || { echo "Error: cargo-fuzz not found (cargo install cargo-fuzz; needs a nightly toolchain)"; exit 1; }
	@command -v python3 >/dev/null 2>&1 || { echo "Error: python3 not found (fuzz/seed.sh expands the RFC 8949 vectors with it)"; exit 1; }
	cd crates/cogra-interchange && bash fuzz/seed.sh
	cd crates/cogra-interchange && $(FUZZ_CARGO) fuzz run decode_canonical -- -max_total_time=$(FUZZ_TIME) -timeout=10
	cd crates/cogra-interchange && $(FUZZ_CARGO) fuzz run accept_document -- -max_total_time=$(FUZZ_TIME) -timeout=10
	@echo "cddl_parse is expected to end in a timeout on the recorded parser-DoS:"
	@log=$$(mktemp); \
	( cd crates/cogra-interchange && $(FUZZ_CARGO) fuzz run cddl_parse -- -max_total_time=$(FUZZ_TIME) -timeout=10 2>&1; \
		echo $$? > "$$log.status" ) | tee "$$log"; \
	status=$$(cat "$$log.status"); \
	if [ "$$status" = 0 ]; then \
		rm -f "$$log" "$$log.status"; \
	elif grep -q 'ERROR: libFuzzer: timeout' "$$log"; then \
		echo "cddl_parse ended in the expected libfuzzer timeout (the recorded parser-DoS)"; \
		rm -f "$$log" "$$log.status"; \
	else \
		echo "cddl_parse failed and it was NOT the expected timeout — a crash, a sanitizer report, an OOM or a leak; inspect the output above"; \
		rm -f "$$log" "$$log.status"; exit 1; \
	fi

# The linter's audit-phase fuzz lane (crates/cogra-linter/docs/design.md
# preview:lint:fuzz-plan). The toolchain rule is fuzz-interchange's: nightly
# for -Zsanitizer, a separate lane from `ci`, run by hand. FUZZ_CARGO and
# FUZZ_TIME are shared with that lane. pretokenize_rust and markdown_regions
# are the two deferred hazards the design names, so a real campaign gives
# them the longer share rather than splitting FUZZ_TIME four ways.
fuzz-linter: ## Run the cogra-linter fuzz targets (needs nightly + cargo-fuzz; not a CI gate)
	@command -v cargo-fuzz >/dev/null 2>&1 || { echo "Error: cargo-fuzz not found (cargo install cargo-fuzz; needs a nightly toolchain)"; exit 1; }
	cd crates/cogra-linter && bash fuzz/seed.sh
	cd crates/cogra-linter && $(FUZZ_CARGO) fuzz run pretokenize_rust -- -max_total_time=$(FUZZ_TIME) -timeout=10
	cd crates/cogra-linter && $(FUZZ_CARGO) fuzz run scan_region -- -max_total_time=$(FUZZ_TIME) -timeout=10
	cd crates/cogra-linter && $(FUZZ_CARGO) fuzz run markdown_regions -- -max_total_time=$(FUZZ_TIME) -timeout=10
	cd crates/cogra-linter && $(FUZZ_CARGO) fuzz run adoption_load -- -max_total_time=$(FUZZ_TIME) -timeout=10

android-ci: android-lint android-test android-build ## Run the Android CI checks (mirrors the android job in ci.yml; needs JDK 17 + JDK 21 + Android SDK)

android-lint: ## Run ktlint + detekt over the Kotlin surface (~40 s)
	cd android && ./gradlew ktlintCheck detekt

android-format: ## Fix what ktlint can fix (./gradlew ktlintFormat)
	cd android && ./gradlew ktlintFormat

android-test: ## Run Android unit tests, every module even after one fails; scope to one module with m=feature:home
	cd android && ./gradlew --continue $(if $(m),:$(m):test,test)

android-build: ## Assemble the debug APK (./gradlew :app:assembleDebug)
	cd android && ./gradlew :app:assembleDebug

# Without the pair, the web scripts fall back to a certificate Next
# generates for `localhost` alone: the server starts, says nothing, and the
# LAN and hotspot routes stop working. A note rather than a refusal —
# localhost is a secure context on its own and is a legitimate way to work
# (development.md "Reaching the web dev server from the phone").
WEB_CERT     = web/certificates/localhost.pem
WEB_CERT_KEY = web/certificates/localhost-key.pem

define check_web_cert
	@[ -f $(WEB_CERT) ] && [ -f $(WEB_CERT_KEY) ] || \
		echo "Note: no certificate at web/certificates — Next will issue one for localhost only, so phones on the LAN or the hotspot will not reach this server (run scripts/stamp-net.sh)"
endef

web-dev: ## Start the web app dev server (needs Node from web/.nvmrc)
	$(call check_web_cert)
	cd web && npm run dev

web-prod: ## Build the web app and serve it over https — the hand-test path (development.md)
	$(call check_web_cert)
	cd web && npm run codegen && npm run build && npm run prod

web-apk: ## Stage the Android debug APK where the web app serves it (run make android-build first)
	@[ -f $(ANDROID_DEBUG_APK) ] || { \
		echo "Error: $(ANDROID_DEBUG_APK) not found — run 'make android-build' first"; \
		exit 1; \
	}
	@mkdir -p $(WEB_APK_DIR)
	cp $(ANDROID_DEBUG_APK) $(WEB_APK_DIR)/app-debug.apk
	@echo "Staged $(WEB_APK_DIR)/app-debug.apk — the login page links it at /downloads/app-debug.apk"

guest-apk: ## Build the debug APK for a guest's phone against this machine's dev server, and stage it
	@case '$(WEB_ORIGIN)' in \
		https://*) ;; \
		*) echo "Error: WEB_ORIGIN must be an https origin (got '$(WEB_ORIGIN)') — run scripts/stamp-net.sh"; exit 1;; \
	esac
	@[ -f $(ANDROID_DEV_CA) ] || { \
		echo "Error: $(ANDROID_DEV_CA) not found — run scripts/stamp-net.sh"; \
		exit 1; \
	}
	cd android && ./gradlew :app:assembleDebug \
		-Pcogra.graphqlUrl=$(WEB_ORIGIN)/graphql \
		-Pcogra.webOrigin=$(WEB_ORIGIN)
	$(MAKE) web-apk

web-ci: ## Run the web CI checks (mirrors the web job in ci.yml)
	cd web && npm ci && npm run codegen && npm run lint && npm test && npm run build

# The ten stages in ci.yml's order, then the same diff: the rendered
# artboards are committed, so a re-render that changes anything means the
# working tree ships stale design. `--intent-to-add` first, so a newly
# generated file that was never committed reds as a diff instead of passing
# as untracked — the workflow's own reason, kept here because this target
# exists to make that gate reproducible before a push.
# Budget: 42–57 s on a quiet machine at ~300 boards (npm ci excluded).
# render-screens is most of it and scales with board count; the other
# nine stages are ≤6 s each (check-behavior and check-help-notes ≤1 s).
# Concurrent lanes can double the total — judge regressions from quiet
# runs only.
design-ci: ## Render the design tree and check the committed outputs are current (mirrors the design job in ci.yml; needs Node 24)
	cd design/_build && npm ci
	cd design/_build && node bundle.mjs && node export-tokens.mjs && node render-screens.mjs && node gen-maps.mjs && node gen-canvases.mjs && node check-flows.mjs && node check-readouts.mjs && node check-behavior.mjs && node check-help-notes.mjs && node report-summaries.mjs
	git add --intent-to-add -- design
	git diff --exit-code -- design

logs: ## Follow docker compose logs
	$(DOCKER_COMPOSE) logs -f
