//! API entry point — the Axum HTTP server hosting the async-graphql
//! schema, with the L1 stand-in behind the seam and the background loops
//! running alongside it.

use std::sync::Arc;

use anyhow::Context;
use api::auth::AuthConfig;
use api::breach::{BreachCorpus, DisabledCorpus, HibpCorpus};
use api::env_or;
use api::l1::StandInBoundary;
use api::mailer::{MailerConfig, WebOrigin};
use api::onboarding::OnboardingConfig;
use api::ratelimit::RateLimitConfig;
use api::schema::ApiContext;
use api::shutdown::{self, Drained, Signals};
use l1_standin::StandIn;
use tokio_util::sync::CancellationToken;
use tokio_util::task::TaskTracker;
use tracing_subscriber::EnvFilter;

/// The session-signing key (auth.md "Access token"): from
/// `SESSION_SIGNING_SEED` (32 bytes, hex). A release build refuses to
/// start without it ([`api::boot::session_seed_required`]). Absent in a
/// dev build, an ephemeral key is generated — every restart then makes the
/// access tokens already issued unusable (sessions stay and refresh),
/// which is harmless locally.
fn auth_config() -> anyhow::Result<AuthConfig> {
    match std::env::var("SESSION_SIGNING_SEED") {
        Ok(hex_seed) => {
            let bytes = hex::decode(hex_seed.trim()).context("SESSION_SIGNING_SEED must be hex")?;
            let seed: [u8; 32] = bytes
                .as_slice()
                .try_into()
                .map_err(|_| anyhow::anyhow!("SESSION_SIGNING_SEED must be 32 bytes of hex"))?;
            Ok(AuthConfig::from_seed(seed)?)
        }
        Err(_) if api::boot::session_seed_required() => anyhow::bail!(
            "SESSION_SIGNING_SEED must be set in a release build: an ephemeral key would make \
             every issued access token unusable and restart the address rate limits at each \
             restart"
        ),
        Err(_) => {
            tracing::warn!(
                "SESSION_SIGNING_SEED not set; using an ephemeral session key — \
                 access tokens will not survive a restart (sessions stay and refresh)"
            );
            Ok(AuthConfig::ephemeral()?)
        }
    }
}

/// Builds the server from the environment and serves it: the GraphQL
/// surface, the L1 stand-in behind the seam, and the background loops —
/// mirror ingestion, the dev epoch clock, the account reaper (auth.md
/// "Reaper"), the auth-throttle GC sweep (auth.md "Rate limiting"), the
/// media orphan sweep, the executors of account deletions and of CoGra's
/// own removals (erasure.md §5), and the media ingest workers.
///
/// The server serves without ffmpeg too: every upload already within the
/// video target is unaffected, and one that needs re-encoding fails with
/// a reason its author reads. What an operator reads is the error logged
/// here at startup.
///
/// `.env` is read before anything else, so a plain `cargo run` matches the
/// make targets; real environment variables still win, because dotenvy
/// never overrides. A line it cannot parse ends its read there, which is
/// logged as soon as the subscriber is up. Every knob read here is an operational parameter
/// documented in development.md, and each has a deployable default except
/// where absence is itself the setting: an unset
/// `L1_EPOCH_CLOSE_INTERVAL_SECS` runs no epoch clock, leaving epochs to
/// close on a manual `l1-dev close`, and `BREACH_CHECK=off` exists only so
/// offline dev can skip the live HIBP range API (auth.md "Password
/// requirements").
///
/// The stop signals are installed once the ingest workers are about to
/// start (`api::shutdown`): from there on there is work to drain, and
/// before it a stop ends the process at once. The request drain and the
/// worker drain are joined, so both are polled from the start and both
/// graces are measured from the signal itself; the workers' bound carries
/// the seconds their hand-back write needs past their own grace.
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let dotenv = api::dotenv::read();
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env())
        .init();
    dotenv.report();
    let auth = auth_config()?;
    let ip_source = api::boot::client_ip_source(&env_or("CLIENT_IP_SOURCE", "ConnectInfo"))?;
    let http_limits = api::http_limits::HttpLimits::from_env()?;

    let pool = api::boot::database().await?;
    tracing::info!("PostgreSQL connected, migrations applied");

    let standin = StandIn::new(pool.clone(), api::boot::standin_config()?);
    let boundary = StandInBoundary(standin.clone());
    let ingest_interval = api::boot::env_positive_secs("L1_INGEST_INTERVAL_SECS", 2)?;
    let stranded_check_interval = api::boot::env_positive_secs(
        "L1_STRANDED_CHECK_INTERVAL_SECS",
        api::ingest::DEFAULT_STRANDED_CHECK_SECS,
    )?;
    let gc_after_epochs: i64 = env_or(
        "STAGED_WRITE_GC_EPOCHS",
        &api::ingest::DEFAULT_GC_AFTER_EPOCHS.to_string(),
    )
    .parse()
    .context("STAGED_WRITE_GC_EPOCHS must be a number of epochs")?;
    api::boot::spawn_supervised(
        "mirror ingestion",
        api::ingest::ingest_loop(
            boundary.clone(),
            pool.clone(),
            ingest_interval,
            stranded_check_interval,
            gc_after_epochs,
        ),
    );

    if let Some(close_interval) = standin.config().epoch_clock_secs {
        api::boot::spawn_supervised("epoch clock", l1_standin::close_loop(standin.clone()));
        tracing::info!(
            interval_secs = close_interval,
            "epoch interval close active"
        );
    }

    let reaper_interval = api::boot::env_positive_secs("ACCOUNT_REAPER_INTERVAL_SECS", 600)?;
    api::boot::spawn_supervised(
        "account reaper",
        api::onboarding::reaper_loop(pool.clone(), reaper_interval),
    );

    let admission_burn_micro: i64 = env_or(
        "ADMISSION_BURN_MICRO",
        &OnboardingConfig::default().admission_burn_micro.to_string(),
    )
    .parse()
    .context("ADMISSION_BURN_MICRO must be an integer of micro-units")?;

    let rate_limit_gc_interval = api::boot::env_positive_secs("RATE_LIMIT_GC_INTERVAL_SECS", 3600)?;
    api::boot::spawn_supervised(
        "throttle-row GC",
        api::ratelimit::gc_loop(pool.clone(), rate_limit_gc_interval),
    );

    let breach: Arc<dyn BreachCorpus> = match env_or("BREACH_CHECK", "hibp").as_str() {
        "hibp" => Arc::new(HibpCorpus::new().context("building the HIBP client")?),
        "off" => {
            tracing::warn!("BREACH_CHECK=off: passwords are not breach-checked");
            Arc::new(DisabledCorpus)
        }
        other => anyhow::bail!("BREACH_CHECK must be 'hibp' or 'off', got '{other}'"),
    };

    let media = api::media::MediaConfig::from_env()?;
    let areas = api::media::MediaAreas::s3(&media).context("building the media store clients")?;
    let blobs: Arc<dyn api::media::BlobStore> = areas.live.clone();
    tracing::info!(
        endpoint = %media.s3.endpoint,
        bucket = %media.s3.bucket,
        carried_bucket = %media.carried_bucket,
        held_endpoint = %media.held.endpoint,
        held_bucket = %media.held.bucket,
        base_url = %media.base_url,
        "media service configured"
    );
    api::boot::spawn_supervised(
        "media orphan reaper",
        api::media::orphan_reaper_loop(
            pool.clone(),
            areas.clone(),
            media.orphan_reaper_interval_secs,
            media.orphan_max_age_secs,
        ),
    );

    let deletion_interval = api::operator_removal::interval_secs()?;
    api::boot::spawn_supervised(
        "account-deletion executor",
        api::deletion::executor_loop(
            boundary.clone(),
            pool.clone(),
            areas.clone(),
            deletion_interval,
        ),
    );
    api::boot::spawn_supervised(
        "executor of CoGra's removals",
        api::operator_removal::executor_loop(
            boundary.clone(),
            pool.clone(),
            areas.clone(),
            deletion_interval,
        ),
    );

    let ffmpeg = match api::media::transcode::Ffmpeg::detect(&media.ffmpeg).await {
        Ok(ffmpeg) => {
            tracing::info!(
                encoder = ffmpeg.h264_encoder(),
                tone_map = ffmpeg.tone_maps(),
                workers = media.ingest_workers,
                "media ingest re-encodes through ffmpeg"
            );
            if !ffmpeg.tone_maps() {
                tracing::error!(
                    "ffmpeg lacks zscale, tonemap or h264_metadata (a build without zimg?): \
                     HDR videos will fail processing until it has them"
                );
            }
            Some(Arc::new(ffmpeg))
        }
        Err(e) => {
            tracing::error!(
                error = %e,
                "ffmpeg unavailable (MEDIA_FFMPEG): videos over the served target will fail \
                 processing until it is installed"
            );
            None
        }
    };
    let stop = CancellationToken::new();
    Signals::install()
        .context("installing the SIGTERM/SIGINT handlers")?
        .cancel_on_signal(stop.clone());
    let draining = TaskTracker::new();
    for _ in 0..media.ingest_workers {
        api::boot::watch(
            "media ingest worker",
            draining.spawn(api::media::ingest_queue::ingest_loop(
                pool.clone(),
                blobs.clone(),
                media.clone(),
                ffmpeg.clone(),
                stop.clone(),
                shutdown::GRACE,
            )),
        );
    }
    draining.close();

    let ranker_config = api::ranker_pod::RankerConfig::from_env()?;
    let ranker = api::ranker_pod::RankerClient::new(&ranker_config)
        .context("building the ranker pod client")?;
    tracing::info!(
        url = %ranker_config.url,
        timeout_ms = ranker_config.timeout.as_millis(),
        max_in_flight = ranker_config.max_in_flight,
        "feedRanking relays to the ranker pod"
    );

    let mailer = api::mailer::build(MailerConfig::from_env()?)
        .context("building the SMTP transport from SMTP_URL")?;
    let attempts = api::attempts::AttemptLimiter::new(api::attempts::AttemptLimits::from_env()?);
    tracing::info!(limits = ?attempts, "attempt rate limit");
    api::boot::spawn_supervised(
        "attempt-cell sweep",
        api::attempts::gc_loop(attempts.clone(), 60),
    );
    let rate_limits = RateLimitConfig::from_env()?;
    let uploads = api::UploadRouting {
        pool: pool.clone(),
        blobs,
        media: media.clone(),
        attempts: attempts.clone(),
        upload_rate_limit: rate_limits.upload_account,
    };
    let schema = api::schema::build(ApiContext {
        pool,
        boundary,
        auth: auth.clone(),
        mailer,
        web_origin: WebOrigin(env_or("WEB_ORIGIN", "http://localhost:3000")),
        onboarding: OnboardingConfig {
            admission_burn_micro,
            gc_after_epochs,
        },
        rate_limits,
        breach,
        media: media.clone(),
        areas,
        ranker,
        slice_reads: Default::default(),
        attempts,
    });
    let addr = format!(
        "{}:{}",
        env_or("API_HOST", "0.0.0.0"),
        env_or("API_PORT", "8080")
    );
    let listener = tokio::net::TcpListener::bind(&addr)
        .await
        .with_context(|| format!("binding {addr}"))?;
    tracing::info!(
        "listening on http://{addr} — /graphql, /media/uploads, /health, /playground (dev)"
    );
    let server = axum::serve(
        listener,
        api::app_with_limits(schema, auth, ip_source, uploads, http_limits)
            .into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .with_graceful_shutdown(stop.clone().cancelled_owned());
    let (requests, workers) = tokio::join!(
        shutdown::drain(server, stop.clone(), shutdown::GRACE),
        shutdown::within(draining.wait(), stop, shutdown::GRACE + HAND_BACK),
    );
    match requests? {
        Drained::Clean => tracing::info!("shutdown: every in-flight request finished"),
        Drained::DeadlinePassed => tracing::warn!(
            grace_secs = shutdown::GRACE.as_secs(),
            "shutdown: requests still open at the end of the grace were dropped"
        ),
    }
    match workers {
        Drained::Clean => tracing::info!("shutdown complete"),
        Drained::DeadlinePassed => {
            tracing::warn!("shutdown: an ingest worker did not stop; its lease will lapse")
        }
    }
    Ok(())
}

/// What a stopping ingest worker gets past the grace to write its
/// hand-back, keeping the whole stop inside the unit's 30-second timeout.
const HAND_BACK: std::time::Duration = std::time::Duration::from_secs(5);
