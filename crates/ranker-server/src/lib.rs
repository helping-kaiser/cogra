//! The server's ranker pod (ranker-core §4): the pure `ranker` crate behind
//! a small GraphQL schema, in a process and container of its own — never
//! inside the backend (PR-9). The api's relay calls `rank`; the pod fetches
//! the viewer's slice and the governed parameters back from the api itself,
//! ranks, and answers at the id level.
//!
//! Its posture is the miner's (miner-api.md "Delegation and trust"): no
//! credential, no database, no secret, no volume, no state — to the api it
//! is any anonymous reader. Internal network only: it publishes no host
//! port in production, so it has no rate-limiter scope of its own.

pub mod api;
pub mod schema;
pub mod shutdown;

use std::time::Duration;

use async_graphql_axum::{GraphQLRequest, GraphQLResponse};
use axum::extract::State;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{Value, json};

use crate::schema::RankerSchema;

/// The pod's configuration (ranker-core §4.4).
#[derive(Debug, Clone)]
pub struct Config {
    /// Where the pod reads the slice and the parameters (`API_URL`).
    pub api_url: String,
    /// The listen address (`RANKER_BIND`).
    pub bind: String,
    /// The bound on one api request.
    pub api_timeout: Duration,
    /// The bounds on the pod's own HTTP surface.
    pub serve: ServeLimits,
}

impl Config {
    /// The dev api: the api's own `/graphql` on its dev port.
    pub const DEFAULT_API_URL: &str = "http://localhost:8080/graphql";
    /// 8090 avoids the dev ports 3000, 8080, 5432 and 9000/9001, which
    /// share one port space with WSL under mirrored networking.
    pub const DEFAULT_BIND: &str = "0.0.0.0:8090";
    pub const DEFAULT_API_TIMEOUT_MS: u64 = 30_000;

    /// The configuration the environment names, the dev defaults beneath.
    pub fn from_env() -> anyhow::Result<Self> {
        use anyhow::Context;
        let env_or =
            |key: &str, default: &str| std::env::var(key).unwrap_or_else(|_| default.to_string());
        let timeout_ms: u64 = env_or(
            "RANKER_API_TIMEOUT_MS",
            &Self::DEFAULT_API_TIMEOUT_MS.to_string(),
        )
        .parse()
        .context("RANKER_API_TIMEOUT_MS must be a number of milliseconds")?;
        Ok(Self {
            api_url: env_or("API_URL", Self::DEFAULT_API_URL),
            bind: env_or("RANKER_BIND", Self::DEFAULT_BIND),
            api_timeout: Duration::from_millis(timeout_ms),
            serve: ServeLimits::from_env()?,
        })
    }
}

/// Process liveness only: the pod holds nothing whose health it could
/// report beyond answering.
async fn health() -> Json<Value> {
    Json(json!({ "status": "ok" }))
}

async fn graphql(State(schema): State<RankerSchema>, request: GraphQLRequest) -> GraphQLResponse {
    schema.execute(request.into_inner()).await.into()
}

/// The bounds on the pod's own HTTP surface (development.md "Ranker pod
/// environment"): how many requests it serves at once, and how long one
/// may take, its body included. Its one caller is the api, which holds at
/// most `RANKER_MAX_IN_FLIGHT` calls to it (eight by default) and gives
/// each up after `RANKER_TIMEOUT_MS` (ten seconds by default); both
/// bounds sit well above that, so they never cut an honest relay and
/// still free the pod from a caller that is not the api.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ServeLimits {
    /// Requests served at once on `/graphql` (`RANKER_SERVE_MAX_IN_FLIGHT`).
    pub max_in_flight: usize,
    /// The longest one request may take (`RANKER_SERVE_TIMEOUT_MS`).
    pub request_timeout: Duration,
}

impl ServeLimits {
    /// Ten times the api's own cap on calls to the pod.
    pub const DEFAULT_MAX_IN_FLIGHT: usize = 80;
    /// Three times the api's wait for one relay: past it no caller is
    /// listening any more.
    pub const DEFAULT_REQUEST_TIMEOUT_MS: u64 = 30_000;
    /// What an overload answer asks the caller to wait.
    pub const RETRY_AFTER_SECS: u64 = 1;

    /// The bounds the environment names, the defaults beneath.
    pub fn from_env() -> anyhow::Result<Self> {
        use anyhow::Context;
        let env_or =
            |key: &str, default: &str| std::env::var(key).unwrap_or_else(|_| default.to_string());
        let max_in_flight: usize = env_or(
            "RANKER_SERVE_MAX_IN_FLIGHT",
            &Self::DEFAULT_MAX_IN_FLIGHT.to_string(),
        )
        .parse()
        .context("RANKER_SERVE_MAX_IN_FLIGHT must be a whole number")?;
        anyhow::ensure!(
            max_in_flight > 0,
            "RANKER_SERVE_MAX_IN_FLIGHT must be at least 1"
        );
        let timeout_ms: u64 = env_or(
            "RANKER_SERVE_TIMEOUT_MS",
            &Self::DEFAULT_REQUEST_TIMEOUT_MS.to_string(),
        )
        .parse()
        .context("RANKER_SERVE_TIMEOUT_MS must be a number of milliseconds")?;
        anyhow::ensure!(timeout_ms > 0, "RANKER_SERVE_TIMEOUT_MS must be at least 1");
        Ok(Self {
            max_in_flight,
            request_timeout: Duration::from_millis(timeout_ms),
        })
    }
}

impl Default for ServeLimits {
    fn default() -> Self {
        Self {
            max_in_flight: Self::DEFAULT_MAX_IN_FLIGHT,
            request_timeout: Duration::from_millis(Self::DEFAULT_REQUEST_TIMEOUT_MS),
        }
    }
}

/// The answer to a request the full cap shed: `503` with `Retry-After`.
fn overloaded() -> axum::response::Response {
    use axum::response::IntoResponse;
    (
        axum::http::StatusCode::SERVICE_UNAVAILABLE,
        [(
            axum::http::header::RETRY_AFTER,
            axum::http::HeaderValue::from(ServeLimits::RETRY_AFTER_SECS),
        )],
        Json(json!({
            "data": null,
            "errors": [{ "message": "the ranker is busy", "extensions": { "code": "UNAVAILABLE" } }],
        })),
    )
        .into_response()
}

/// The pod's HTTP surface: `POST /graphql` and `GET /health`, under the
/// default [`ServeLimits`].
pub fn app(schema: RankerSchema) -> Router {
    app_with_limits(schema, ServeLimits::default())
}

/// [`app`] under explicit bounds, outermost first: the in-flight cap,
/// which sheds a request past it with `503` at once (tower's `load_shed`
/// over `GlobalConcurrencyLimitLayer`, as axum's middleware guide asks of
/// a layer that applies backpressure), then tower-http's `TimeoutLayer`
/// on the whole request, body included — the pod takes no uploads, so
/// one total bound serves. `/health` is outside both.
pub fn app_with_limits(schema: RankerSchema, limits: ServeLimits) -> Router {
    let shed = tower::ServiceBuilder::new()
        .layer(axum::error_handling::HandleErrorLayer::new(
            |_: tower::BoxError| async { overloaded() },
        ))
        .load_shed()
        .layer(tower::limit::GlobalConcurrencyLimitLayer::new(
            limits.max_in_flight,
        ));
    Router::new()
        .route("/graphql", post(graphql))
        .layer(tower_http::timeout::TimeoutLayer::with_status_code(
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            limits.request_timeout,
        ))
        .layer(shed)
        .route("/health", get(health))
        .with_state(schema)
}
