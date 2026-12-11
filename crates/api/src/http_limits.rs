//! ´mod:module:http-limits´
//!
//! The HTTP stack's own bounds on the work in flight: how many requests
//! the process serves at once, how long a request that is not an upload
//! may take, and how long any request body may stall between two
//! frames. They are the documented tower layers — tower's
//! `GlobalConcurrencyLimitLayer` behind `load_shed`, as axum's middleware
//! guide asks of a layer that cares about backpressure, and tower-http's
//! `RequestBodyTimeoutLayer` — and one axum `from_fn` middleware for the
//! total time, because that bound must skip uploads and a layer cannot
//! tell them apart.
//!
//! **What they bound and what they leave.** The cap keeps a flood from
//! growing the process's work without end: past it, a request is
//! answered at once with `503` and `Retry-After` rather than queued. It
//! is one cap for every caller, so one caller who fills it starves the
//! rest; telling callers apart is the per-address rate limit's work, not
//! this one's. The timeouts free a slot a request would otherwise hold
//! forever: a slow body, a stuck store call.

use std::time::Duration;

use axum::Json;
use axum::extract::{Request, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use serde_json::json;

use crate::env_or;

/// The HTTP stack's bounds, read from the environment
/// (development.md "API environment").
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HttpLimits {
    /// Requests served at once on `/graphql` and the upload part route
    /// together (`API_MAX_IN_FLIGHT`). `/health` is outside the cap, so a
    /// liveness probe still answers while the cap is full.
    pub max_in_flight: usize,
    /// The longest a request that is not an upload may take, its body
    /// included (`API_REQUEST_TIMEOUT_SECS`).
    pub request_timeout: Duration,
    /// The longest any request body may go without delivering a frame
    /// (`API_BODY_IDLE_TIMEOUT_SECS`).
    pub body_idle_timeout: Duration,
}

impl HttpLimits {
    /// Ten times the most requests honest use holds open at once: a feed
    /// opened (about twelve requests, the clients' reads in parallel) plus
    /// the ranker container's slice reads (at most eight, the api's own
    /// cap on calls to it, `RANKER_MAX_IN_FLIGHT`), rounded up to a power
    /// of two.
    pub const DEFAULT_MAX_IN_FLIGHT: usize = 256;
    /// Above every wait a client keeps: the clients give a request 30
    /// seconds without progress and a mail-sending one 90 seconds, which
    /// covers two mails at the SMTP timeout of 30 seconds
    /// (`SMTP_TIMEOUT_SECS`). Past the clients' longest wait an answer
    /// reaches no one, so nothing honest is cut.
    pub const DEFAULT_REQUEST_TIMEOUT_SECS: u64 = 120;
    /// Twice the clients' own idle bound of 30 seconds: a link that keeps
    /// moving never meets it, however slow, and a client that has gone
    /// quiet this long has already given up on its side.
    pub const DEFAULT_BODY_IDLE_TIMEOUT_SECS: u64 = 60;
    /// What an overload answer asks the client to wait.
    pub const RETRY_AFTER_SECS: u64 = 1;

    /// The bounds the environment names, the defaults beneath.
    pub fn from_env() -> anyhow::Result<Self> {
        use anyhow::Context;
        let max_in_flight: usize = env_or(
            "API_MAX_IN_FLIGHT",
            &Self::DEFAULT_MAX_IN_FLIGHT.to_string(),
        )
        .parse()
        .context("API_MAX_IN_FLIGHT must be a whole number")?;
        anyhow::ensure!(max_in_flight > 0, "API_MAX_IN_FLIGHT must be at least 1");
        let seconds = |key: &str, default: u64| -> anyhow::Result<Duration> {
            let secs: u64 = env_or(key, &default.to_string())
                .parse()
                .with_context(|| format!("{key} must be a whole number of seconds"))?;
            anyhow::ensure!(secs > 0, "{key} must be at least 1");
            Ok(Duration::from_secs(secs))
        };
        Ok(Self {
            max_in_flight,
            request_timeout: seconds(
                "API_REQUEST_TIMEOUT_SECS",
                Self::DEFAULT_REQUEST_TIMEOUT_SECS,
            )?,
            body_idle_timeout: seconds(
                "API_BODY_IDLE_TIMEOUT_SECS",
                Self::DEFAULT_BODY_IDLE_TIMEOUT_SECS,
            )?,
        })
    }
}

impl Default for HttpLimits {
    fn default() -> Self {
        Self {
            max_in_flight: Self::DEFAULT_MAX_IN_FLIGHT,
            request_timeout: Duration::from_secs(Self::DEFAULT_REQUEST_TIMEOUT_SECS),
            body_idle_timeout: Duration::from_secs(Self::DEFAULT_BODY_IDLE_TIMEOUT_SECS),
        }
    }
}

/// The answer to a request the full cap shed: `503`, `Retry-After`, and
/// the transport-fault body every other refusal at this layer carries.
pub fn overloaded() -> Response {
    let mut response = unavailable("the server is busy; try again shortly");
    response.headers_mut().insert(
        header::RETRY_AFTER,
        HeaderValue::from(HttpLimits::RETRY_AFTER_SECS),
    );
    response
}

/// The answer to a request that ran past [`HttpLimits::request_timeout`].
pub fn timed_out() -> Response {
    unavailable("the request took too long and was stopped")
}

fn unavailable(message: &str) -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({
            "data": null,
            "errors": [{ "message": message, "extensions": { "code": "UNAVAILABLE" } }],
        })),
    )
        .into_response()
}

/// Whether a request carries an upload: a multipart body, the one shape
/// `uploadMedia` takes on `/graphql`, or a part on the part route.
fn is_upload(request: &Request) -> bool {
    request.method() == axum::http::Method::PUT
        || request
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| {
                v.trim_start()
                    .to_ascii_lowercase()
                    .starts_with("multipart/")
            })
}

/// Holds a request that is not an upload to
/// [`HttpLimits::request_timeout`], its body and its execution together.
///
/// An upload is exempt: its body runs as long as the link needs, and a
/// slow link that keeps moving is working. It is held instead to the
/// idle bound between frames (`RequestBodyTimeoutLayer`), and its
/// processing to the media limits of its own.
pub async fn bound_request_time(
    State(limits): State<HttpLimits>,
    request: Request,
    next: Next,
) -> Response {
    if is_upload(&request) {
        return next.run(request).await;
    }
    match tokio::time::timeout(limits.request_timeout, next.run(request)).await {
        Ok(response) => response,
        Err(_) => {
            tracing::warn!(
                timeout_secs = limits.request_timeout.as_secs(),
                "stopped a request that ran past the request timeout"
            );
            timed_out()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(method: &str, content_type: Option<&str>) -> Request {
        let mut builder = Request::builder().method(method).uri("/graphql");
        if let Some(content_type) = content_type {
            builder = builder.header(header::CONTENT_TYPE, content_type);
        }
        builder.body(axum::body::Body::empty()).expect("request")
    }

    /// Only a multipart body or a part counts as an upload; a JSON body,
    /// whatever its case or parameters, is held to the total bound.
    ///
    /// An upload is told from every other request by its body's shape, so only an upload escapes the total bound.
    /// ´claim:http:only-an-upload-escapes-the-total-bound´
    #[test]
    fn only_an_upload_escapes_the_total_bound() {
        assert!(is_upload(&request(
            "POST",
            Some("multipart/form-data; boundary=x")
        )));
        assert!(is_upload(&request("POST", Some(" Multipart/Form-Data"))));
        assert!(is_upload(&request("PUT", None)));
        assert!(!is_upload(&request("POST", Some("application/json"))));
        assert!(!is_upload(&request("POST", None)));
        assert!(!is_upload(&request(
            "POST",
            Some("application/json; charset=utf-8")
        )));
    }

    /// The defaults sit above every wait an honest client keeps.
    ///
    /// The default bounds leave every honest wait untouched: above the clients' mail wait and twice their idle bound.
    /// ´claim:http:the-default-bounds-clear-honest-waits´
    #[test]
    fn the_default_bounds_clear_honest_waits() {
        let limits = HttpLimits::default();
        assert!(limits.request_timeout > Duration::from_secs(90));
        assert!(limits.body_idle_timeout >= Duration::from_secs(2 * 30));
        assert!(limits.max_in_flight >= 10 * (12 + 8));
    }

    /// The overload answer names when to retry; the timeout answer does
    /// not, because a request that timed out would time out again.
    ///
    /// A shed request is told when to come back; a timed-out one is not.
    /// ´claim:http:a-shed-request-is-told-when-to-retry´
    #[test]
    fn a_shed_request_is_told_when_to_retry() {
        let shed = overloaded();
        assert_eq!(shed.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(
            shed.headers().get(header::RETRY_AFTER),
            Some(&HeaderValue::from_static("1"))
        );
        let slow = timed_out();
        assert_eq!(slow.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert!(slow.headers().get(header::RETRY_AFTER).is_none());
    }
}
