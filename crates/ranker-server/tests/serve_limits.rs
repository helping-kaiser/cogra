//! The pod's own HTTP bounds (development.md `RANKER_SERVE_MAX_IN_FLIGHT`,
//! `RANKER_SERVE_TIMEOUT_MS`): a request past the in-flight cap is shed
//! at once with 503 and `Retry-After`, a request held past the timeout
//! is stopped with 503, and the liveness probe answers either way. The
//! held request is a body that never finishes, written by hand on a raw
//! socket.

use std::net::SocketAddr;
use std::time::{Duration, Instant};

use ranker_server::api::ApiClient;
use ranker_server::{ServeLimits, app_with_limits, schema};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

/// The pod under `limits`; its api is never asked here.
async fn pod(limits: ServeLimits) -> SocketAddr {
    let api = ApiClient::new("http://127.0.0.1:9/graphql", Duration::from_secs(1)).expect("client");
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("a port");
    let address = listener.local_addr().expect("bound");
    tokio::spawn(async move {
        let _ = axum::serve(listener, app_with_limits(schema::build(api), limits)).await;
    });
    address
}

/// Opens a `/graphql` request whose body declares more than it sends, so
/// the pod holds it, reading, until the socket closes or its timeout ends.
async fn held_request(address: SocketAddr) -> TcpStream {
    let mut stream = TcpStream::connect(address).await.expect("connect");
    stream
        .write_all(
            b"POST /graphql HTTP/1.1\r\nhost: pod\r\ncontent-type: application/json\r\ncontent-length: 100\r\n\r\n{",
        )
        .await
        .expect("write");
    stream
}

fn limits(max_in_flight: usize, timeout_ms: u64) -> ServeLimits {
    ServeLimits {
        max_in_flight,
        request_timeout: Duration::from_millis(timeout_ms),
    }
}

/// The pod sheds a request past its in-flight cap at once with 503 and a Retry-After header, and its liveness probe stays outside the cap.
/// ´claim:pod:a-request-past-the-cap-is-shed´
#[tokio::test]
async fn a_request_past_the_cap_is_shed_at_once() {
    let address = pod(limits(1, 60_000)).await;
    let _held = held_request(address).await;
    tokio::time::sleep(Duration::from_millis(200)).await;

    let started = Instant::now();
    let shed = reqwest::Client::new()
        .post(format!("http://{address}/graphql"))
        .header("content-type", "application/json")
        .body(r#"{"query":"{ __typename }"}"#)
        .send()
        .await
        .expect("answers");
    assert_eq!(shed.status(), reqwest::StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(
        shed.headers().get("retry-after").map(|v| v.as_bytes()),
        Some(&b"1"[..])
    );
    assert!(
        started.elapsed() < Duration::from_secs(2),
        "shed, not queued"
    );

    let health = reqwest::get(format!("http://{address}/health"))
        .await
        .expect("answers");
    assert_eq!(health.status(), reqwest::StatusCode::OK);
}

/// A request held past the pod's timeout is stopped with 503 at the bound.
/// ´claim:pod:a-slow-request-is-stopped-at-the-bound´
#[tokio::test]
async fn a_held_request_is_stopped_at_the_timeout() {
    let address = pod(limits(4, 1_000)).await;
    let mut held = held_request(address).await;
    let started = Instant::now();
    let mut answer = Vec::new();
    let mut buffer = [0u8; 512];
    while !answer.windows(4).any(|w| w == b"\r\n\r\n") {
        let read = tokio::time::timeout(Duration::from_secs(10), held.read(&mut buffer))
            .await
            .expect("answered within the test's own bound")
            .expect("read");
        if read == 0 {
            break;
        }
        answer.extend_from_slice(&buffer[..read]);
    }
    let took = started.elapsed();
    let head = String::from_utf8_lossy(&answer);
    assert!(head.starts_with("HTTP/1.1 503"), "{head}");
    assert!(
        took >= Duration::from_millis(900) && took < Duration::from_secs(10),
        "stopped at the bound, took {took:?}"
    );
}
