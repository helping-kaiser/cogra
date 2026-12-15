//! The HTTP stack's own bounds (api-spec.md "The HTTP stack bounds the
//! work in flight"): the cap on requests in flight, the total time of a
//! request that is not an upload, and the idle bound on a request body.
//! Each attack is provoked here — a held slot, a stalled body, a refused
//! upload trickled slowly — and each honest shape is shown untouched: a
//! slow upload that keeps moving runs past the total bound. Requires a
//! live Postgres for the context the schema is built over; no request
//! here reaches it.

use std::convert::Infallible;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::{Body, Bytes};
use axum::extract::ConnectInfo;
use axum::http::{Request, StatusCode, header};
use axum::routing::post;
use axum::{Extension, Router};
use axum_client_ip::ClientIpSource;
use http_body_util::BodyExt;
use sqlx::PgPool;
use tokio::sync::mpsc;
use tower::ServiceExt;
use tower_http::timeout::RequestBodyTimeoutLayer;

use api::http_limits::{HttpLimits, bound_request_time};

mod rig;

/// The real router under `limits`, its socket peer fixed.
fn app(pool: PgPool, limits: HttpLimits) -> Router {
    let (ctx, auth) = rig::api_context(
        pool,
        Arc::new(api::mailer::DevMailer::new(None)),
        api::ratelimit::RateLimitConfig::unlimited(),
    );
    let uploads = rig::upload_routing(&ctx);
    api::app_with_limits(
        api::schema::build(ctx),
        auth,
        ClientIpSource::ConnectInfo,
        uploads,
        limits,
    )
    .layer(Extension(ConnectInfo(std::net::SocketAddr::from((
        [127, 0, 0, 1],
        9999,
    )))))
}

/// A body fed by hand: each `Bytes` sent is one frame, and the body ends
/// when the sender is dropped.
fn fed_body() -> (mpsc::Sender<Bytes>, Body) {
    let (tx, rx) = mpsc::channel::<Bytes>(16);
    let stream = async_graphql::futures_util::stream::unfold(rx, |mut rx| async move {
        rx.recv()
            .await
            .map(|frame| (Ok::<_, Infallible>(frame), rx))
    });
    (tx, Body::from_stream(stream))
}

fn post_json(body: Body) -> Request<Body> {
    Request::post("/graphql")
        .header(header::CONTENT_TYPE, "application/json")
        .body(body)
        .expect("request")
}

fn typename() -> Request<Body> {
    post_json(Body::from(r#"{"query":"{ __typename }"}"#))
}

fn limits(max_in_flight: usize, request_secs: u64, idle_secs: u64) -> HttpLimits {
    HttpLimits {
        max_in_flight,
        request_timeout: Duration::from_secs(request_secs),
        body_idle_timeout: Duration::from_secs(idle_secs),
    }
}

/// With every slot held, the next request is refused at once with `503`
/// and `Retry-After`, never queued; the liveness probe still answers;
/// and the slot is free again the moment its holder finishes.
///
/// A request past the in-flight cap is shed at once with 503 and Retry-After, and the liveness probe stays outside the cap.
/// ´claim:http:a-request-past-the-cap-is-shed´
#[sqlx::test(migrations = "../../migrations")]
async fn a_request_past_the_cap_is_shed_at_once(pool: PgPool) {
    let app = app(pool, limits(1, 60, 60));
    let (feed, body) = fed_body();
    let holder = tokio::spawn(app.clone().oneshot(post_json(body)));
    tokio::time::sleep(Duration::from_millis(200)).await;

    let started = Instant::now();
    let shed = app.clone().oneshot(typename()).await.expect("infallible");
    assert_eq!(shed.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(
        shed.headers()
            .get(header::RETRY_AFTER)
            .map(|v| v.as_bytes()),
        Some(&b"1"[..])
    );
    assert!(
        started.elapsed() < Duration::from_secs(2),
        "shed, not queued"
    );

    let health = app
        .clone()
        .oneshot(
            Request::get("/health")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("infallible");
    assert_eq!(health.status(), StatusCode::OK);

    feed.send(Bytes::from_static(br#"{"query":"{ __typename }"}"#))
        .await
        .expect("send");
    drop(feed);
    holder.await.expect("join").expect("infallible");
    let after = app.oneshot(typename()).await.expect("infallible");
    assert_eq!(after.status(), StatusCode::OK);
}

/// A request body stalled past the total bound is stopped with `503`
/// at the bound — not at the idle bound, which is far longer here — and
/// the slot it held is free for the next request.
///
/// A request that is not an upload is stopped at the request timeout, body and execution together, and its slot is freed.
/// ´claim:http:a-slow-request-is-stopped-at-the-bound´
#[sqlx::test(migrations = "../../migrations")]
async fn a_stalled_request_is_stopped_at_the_request_timeout(pool: PgPool) {
    let app = app(pool, limits(1, 1, 60));
    let (feed, body) = fed_body();
    feed.send(Bytes::from_static(b"{")).await.expect("send");

    let started = Instant::now();
    let stopped = app
        .clone()
        .oneshot(post_json(body))
        .await
        .expect("infallible");
    assert_eq!(stopped.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert!(stopped.headers().get(header::RETRY_AFTER).is_none());
    let took = started.elapsed();
    assert!(
        took >= Duration::from_secs(1) && took < Duration::from_secs(10),
        "stopped at the bound, took {took:?}"
    );
    drop(feed);

    let after = app.oneshot(typename()).await.expect("infallible");
    assert_eq!(after.status(), StatusCode::OK);
}

/// An upload refused at the door is still absorbed so the client reads
/// the answer — but only within the request timeout: a body trickled
/// slower than that is answered with the connection closed, and holds
/// no slot longer than any other request.
///
/// A refused upload is absorbed only within the request timeout, so trickling it holds no slot longer than any request.
/// ´claim:http:a-refused-upload-holds-no-slot-past-the-bound´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_upload_trickled_slowly_is_closed_at_the_bound(pool: PgPool) {
    let app = app(pool, limits(1, 1, 60));
    let (feed, body) = fed_body();
    let trickle = tokio::spawn(async move {
        for _ in 0..40 {
            if feed.send(Bytes::from_static(b"x")).await.is_err() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    });
    let request = Request::post("/graphql")
        .header(header::CONTENT_TYPE, "multipart/form-data; boundary=b")
        .body(body)
        .expect("request");

    let started = Instant::now();
    let refused = app.clone().oneshot(request).await.expect("infallible");
    let took = started.elapsed();
    assert_eq!(refused.status(), StatusCode::OK);
    assert_eq!(
        refused
            .headers()
            .get(header::CONNECTION)
            .map(|v| v.as_bytes()),
        Some(&b"close"[..])
    );
    assert!(
        took < Duration::from_secs(3),
        "closed at the bound, took {took:?}"
    );
    trickle.abort();

    let after = app.oneshot(typename()).await.expect("infallible");
    assert_eq!(after.status(), StatusCode::OK);
}

/// The two time bounds as the api stacks them, around a handler that
/// reads its whole body the way an upload's does: whether the body
/// arrived whole, and how many bytes.
fn reading_router(limits: HttpLimits) -> Router {
    async fn read_all(body: Body) -> (StatusCode, String) {
        match body.collect().await {
            Ok(collected) => (StatusCode::OK, collected.to_bytes().len().to_string()),
            Err(e) => (StatusCode::BAD_REQUEST, e.to_string()),
        }
    }
    Router::new()
        .route("/graphql", post(read_all))
        .layer(RequestBodyTimeoutLayer::new(limits.body_idle_timeout))
        .layer(axum::middleware::from_fn_with_state(
            limits,
            bound_request_time,
        ))
}

/// Sends `frames` one-byte frames `gap` apart and ends the body.
fn trickle(feed: mpsc::Sender<Bytes>, frames: usize, gap: Duration) {
    tokio::spawn(async move {
        for _ in 0..frames {
            if feed.send(Bytes::from_static(b"x")).await.is_err() {
                return;
            }
            tokio::time::sleep(gap).await;
        }
    });
}

fn multipart(body: Body) -> Request<Body> {
    Request::post("/graphql")
        .header(header::CONTENT_TYPE, "multipart/form-data; boundary=b")
        .body(body)
        .expect("request")
}

/// An upload on a slow link that keeps moving runs past the total bound
/// to its end: three seconds of frames under a one-second total bound.
///
/// A slow upload that keeps moving is never cut by the total bound.
/// ´claim:http:a-moving-upload-is-never-cut´
#[tokio::test]
async fn a_slow_upload_that_keeps_moving_is_not_cut() {
    let router = reading_router(limits(1, 1, 2));
    let (feed, body) = fed_body();
    trickle(feed, 15, Duration::from_millis(200));
    let started = Instant::now();
    let answer = router.oneshot(multipart(body)).await.expect("infallible");
    assert!(started.elapsed() > Duration::from_secs(2));
    assert_eq!(answer.status(), StatusCode::OK);
    let read = answer.into_body().collect().await.expect("body").to_bytes();
    assert_eq!(&read[..], b"15");
}

/// An upload that stops moving is cut at the idle bound.
///
/// An upload body that stops moving is cut at the idle bound.
/// ´claim:http:a-stalled-upload-is-cut-at-the-idle-bound´
#[tokio::test]
async fn a_stalled_upload_is_cut_at_the_idle_bound() {
    let router = reading_router(limits(1, 60, 1));
    let (feed, body) = fed_body();
    feed.send(Bytes::from_static(b"x")).await.expect("send");
    let started = Instant::now();
    let answer = router.oneshot(multipart(body)).await.expect("infallible");
    let took = started.elapsed();
    assert_eq!(answer.status(), StatusCode::BAD_REQUEST);
    assert!(
        took >= Duration::from_secs(1) && took < Duration::from_secs(10),
        "cut at the idle bound, took {took:?}"
    );
    drop(feed);
}
