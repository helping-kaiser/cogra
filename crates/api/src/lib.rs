//! Schema and router construction, the L1 seam, ingestion, and the
//! bootstrap orchestration.
//!
//! These live in the library rather than the binaries so tests and the
//! tools can drive them without a running server.

pub mod age;
pub mod attempts;
pub mod auth;
pub mod bearer_gate;
pub mod bookmarks;
pub mod boot;
pub mod bootstrap;
pub mod breach;
pub mod content;
mod cursor;
pub mod deletion;
pub mod dotenv;
pub mod hidden;
pub mod history;
pub mod http_limits;
pub mod ingest;
pub mod l1;
pub mod loaders;
pub mod mailer;
pub mod media;
pub mod multipart;
pub mod nodes;
pub mod onboarding;
pub mod operator_cli;
pub mod operator_removal;
pub mod prepare;
pub mod profile;
pub mod ranker_pod;
pub mod ratelimit;
pub mod redaction;
pub mod references;
pub mod registry;
pub mod relay;
pub mod removal;
pub mod report;
pub mod reserved;
pub mod schema;
pub mod search;
pub mod shutdown;
pub mod stance;
pub mod topics;
pub mod write_gate;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use async_graphql::futures_util::TryStreamExt;
use async_graphql_axum::GraphQLResponse;
use async_graphql_axum::rejection::GraphQLRejection;
use axum::body::Bytes;
use axum::error_handling::HandleErrorLayer;
use axum::extract::{DefaultBodyLimit, Path, Request, State};
use axum::http::{Extensions, HeaderMap, StatusCode, Version};
use axum::middleware::{self, Next};
use axum::response::IntoResponse;
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router, response::Html};
use axum_client_ip::{ClientIp, ClientIpSource};
use postgres_store::PgPool;
use serde_json::{Value, json};
use tokio_util::compat::TokioAsyncReadCompatExt;
use tokio_util::io::StreamReader;
use tower::limit::GlobalConcurrencyLimitLayer;
use tower_http::compression::CompressionLayer;
use tower_http::compression::predicate::{DefaultPredicate, Predicate};
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::timeout::RequestBodyTimeoutLayer;
use uuid::Uuid;

use crate::auth::{AuthConfig, Viewer};
use crate::bearer_gate::DeadBearer;
use crate::http_limits::HttpLimits;
use crate::media::resumable::{self, SessionError};
use crate::media::{BlobStore, MediaConfig};
use crate::ratelimit::RequestIp;
use crate::schema::ApiSchema;
use crate::write_gate::{Refusal, standing_refusal};

/// An environment variable, or the fallback the caller names.
///
/// It lives in the library because the server, the bootstrap tool and the
/// media configuration all read their settings the same way; three private
/// copies of one line drift apart the moment one of them grows a trim or a
/// case rule.
pub fn env_or(key: &str, default: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| default.to_string())
}

/// Process liveness only — store connectivity is the GraphQL `health`
/// query's job.
async fn health() -> Json<Value> {
    Json(json!({ "status": "ok" }))
}

async fn playground() -> Html<String> {
    use async_graphql::http::{GraphQLPlaygroundConfig, playground_source};
    Html(playground_source(GraphQLPlaygroundConfig::new("/graphql")))
}

/// What the part route needs and the GraphQL schema keeps to itself.
///
/// The schema owns its context privately, so a second route cannot reach
/// through it for a pool or a store; these travel beside it instead of
/// the router growing a way to unpick a `Schema`.
#[derive(Clone)]
pub struct UploadRouting {
    pub pool: PgPool,
    pub blobs: Arc<dyn BlobStore>,
    pub media: MediaConfig,
    /// The attempt rate limit the schema charges: a part is one write.
    pub attempts: attempts::AttemptLimiter,
    /// The account's upload rate limit (`RateLimitConfig::upload_account`),
    /// counted at the `/graphql` upload door before a multipart body is
    /// read ([`upload_door_refusal`]).
    pub upload_rate_limit: ratelimit::Window,
}

/// What the `/graphql` upload door already charged for a multipart
/// request, carried into execution so the same unit is not charged
/// twice: the door's write attempt stands for the request's first
/// `uploadMedia` root field, and its count of the upload rate limit for
/// that field's resolver. Each is taken once; a second `uploadMedia` in
/// the same request is charged as any other.
pub struct UploadDoorCharges {
    attempt: AtomicBool,
    upload: AtomicBool,
}

impl UploadDoorCharges {
    fn new() -> Self {
        Self {
            attempt: AtomicBool::new(true),
            upload: AtomicBool::new(true),
        }
    }

    /// Whether the door's write attempt is still unclaimed; claims it.
    pub fn take_attempt(&self) -> bool {
        self.attempt.swap(false, Ordering::AcqRel)
    }

    /// Whether the door's count of the upload rate limit is still
    /// unclaimed; claims it.
    pub fn take_upload(&self) -> bool {
        self.upload.swap(false, Ordering::AcqRel)
    }
}

#[derive(Clone)]
struct AppState {
    schema: ApiSchema,
    auth: AuthConfig,
    multipart: multipart::MultipartLimits,
    anonymous_upload_absorb_bytes: usize,
    /// How much of a refused part's body [`part_door`] absorbs: one part.
    part_absorb_bytes: usize,
    /// The longest a refusal waits for the body it absorbs: the request
    /// timeout, so a refused upload trickled slowly holds no slot longer
    /// than any other request.
    absorb_deadline: std::time::Duration,
    uploads: UploadRouting,
}

/// Resolves the request's viewer from `Authorization: Bearer <token>`
/// before execution (auth.md "Access token") and rides it, with the
/// derived client IP, into the GraphQL context — resolvers read
/// `Option<Viewer>` and `RequestIp`. A token whose session has ended, or
/// whose account has no login any more — its deletion executed — resolves
/// to no viewer, though the token itself lives on to its expiry
/// ([`auth::live_viewer`]: one statement per request that carries a
/// bearer, none for a guest's).
///
/// The body is parsed here rather than through the library's own
/// extractor because that extractor hard-codes `MultipartOptions`
/// defaults, and the defaults are *no limits at all*: an unbounded file
/// size and an unbounded file count. `uploadMedia` is the one mutation
/// that carries a binary, so leaving that as it comes would make a
/// single request an unbounded write. A JSON body takes the extractor's
/// own pipeline — body stream, `StreamReader`, the compatibility shim,
/// `receive_batch_body`; a multipart body takes [`multipart`]'s parse,
/// because the library's gives the `operations` and `map` fields the
/// file's limit.
///
/// The whole body is bounded a layer above, by
/// `RequestBodyLimitLayer` on the route (see [`app`]): consuming the body
/// stream directly is precisely the case axum documents `DefaultBodyLimit`
/// as *not* covering, so the limit has to wrap the body rather than ride
/// an extractor. That ceiling is sized for an upload; every body that is
/// not one answers to [`GRAPHQL_JSON_BODY_LIMIT_BYTES`] instead, wrapped
/// here in `http_body_util::Limited` before the library reads a byte,
/// because the library reads a JSON body whole before it parses it. A
/// multipart body holds its `operations` and `map` fields to the same
/// ceiling, and the rest of its envelope to
/// [`multipart::MULTIPART_ENVELOPE_BYTES`].
///
/// A multipart body is parsed only for a member who may upload now. Every
/// multipart request is an `uploadMedia`, which needs a member, and its
/// parse spools the file to a temporary file before any resolver could
/// refuse it; so a request whose headers carry no viewer — no bearer, one
/// that does not verify, or one whose session has ended — is answered by
/// [`refuse_anonymous_upload`], and a viewer who is not a member, or whose
/// write attempts or uploads are spent, by [`upload_door_refusal`], in
/// both cases without a byte of its body reaching the parser.
///
/// Any other request whose bearer is dead reaches the schema marked so, and
/// [`bearer_gate`] refuses its operations.
async fn graphql_handler(
    State(state): State<AppState>,
    client_ip: Result<ClientIp, axum_client_ip::Rejection>,
    req: Request,
) -> axum::response::Response {
    let ip = match client_ip {
        Ok(ClientIp(ip)) => ip,
        Err(rejection) => return client_ip_refusal(rejection),
    };
    let (parts, body) = req.into_parts();
    let content_type = parts
        .headers
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let multipart_type = multipart_type(content_type.as_deref());
    if multipart_type.is_none()
        && declared_length(&parts.headers).is_some_and(|n| n > GRAPHQL_JSON_BODY_LIMIT_BYTES)
    {
        return body_too_large();
    }
    let bearer = live_bearer(&state, &parts.headers).await;
    let viewer = bearer.viewer();

    let mut door = None;
    let parsed = match (multipart_type, viewer) {
        (Some(_), None) => {
            return refuse_anonymous_upload(
                &parts.headers,
                body,
                state.anonymous_upload_absorb_bytes,
                state.absorb_deadline,
            )
            .await;
        }
        (Some(mime), Some(uploader)) => {
            if let Some(refusal) = upload_door_refusal(&state.uploads, uploader).await {
                return refuse_unread(
                    refusal,
                    &parts.headers,
                    body,
                    state.anonymous_upload_absorb_bytes,
                    state.absorb_deadline,
                )
                .await;
            }
            door = Some(UploadDoorCharges::new());
            match multipart::receive_batch_multipart(
                &mime,
                body.into_data_stream(),
                state.multipart,
            )
            .await
            {
                Ok(batch) => batch.into_single(),
                Err(multipart::MultipartRefusal::TooLarge) => return body_too_large(),
                Err(multipart::MultipartRefusal::Malformed(e)) => Err(e),
            }
        }
        (None, _) => {
            let body = axum::body::Body::new(http_body_util::Limited::new(
                body,
                GRAPHQL_JSON_BODY_LIMIT_BYTES,
            ));
            let reader =
                StreamReader::new(body.into_data_stream().map_err(std::io::Error::other)).compat();
            async_graphql::http::receive_batch_body(
                content_type,
                reader,
                async_graphql::http::MultipartOptions::default(),
            )
            .await
            .and_then(async_graphql::BatchRequest::into_single)
        }
    };
    let mut request = match parsed {
        Ok(request) => request,
        Err(e) if over_the_body_limit(&e) => return body_too_large(),
        Err(e) => return GraphQLRejection(e).into_response(),
    };

    let compressible = is_query(&mut request);
    request = request.data(viewer).data(RequestIp(ip));
    if matches!(bearer, Bearer::Dead) {
        request = request.data(DeadBearer);
    }
    if let Some(door) = door {
        request = request.data(door);
    }
    let response: GraphQLResponse = state.schema.execute(request).await.into();
    let mut response = response.into_response();
    if !compressible {
        response.extensions_mut().insert(NeverCompress);
    }
    response
}

/// The answer to a request the configured `CLIENT_IP_SOURCE` names no
/// client address for (auth.md "Rate limiting").
///
/// A header source that is absent or malformed — under
/// `RightmostXForwardedFor`, a request that did not come through the
/// proxy the deployment trusts — is the request's fault, so it is refused
/// as a 400 `BAD_INPUT` transport fault, in the shape every other one
/// takes. The crate's own rejection answers 500 ("Proxy Server
/// Misconfiguration"), which reads as the server breaking and teaches a
/// caller nothing.
///
/// The socket peer is never substituted. A deployment that names a
/// forwarded header has said the peer is the proxy, not the client: a
/// fallback would key every such request's rate limit by the
/// proxy's or a sibling container's address, one shared limit an
/// attacker could exhaust for everyone, and would hide a proxy that
/// stopped setting the header instead of saying so.
///
/// The log leaves the error out: it quotes the header's value, which can
/// carry an address. Only the caller is told.
///
/// A missing request extension — no source configured, or `ConnectInfo`
/// absent under the socket-peer source — is the router built wrong, a
/// server fault that stays `INTERNAL`, logged as an error.
fn client_ip_refusal(rejection: axum_client_ip::Rejection) -> axum::response::Response {
    let (status, code, message) = match rejection {
        axum_client_ip::Rejection::ClientIp(e) => {
            tracing::warn!("refused a request with no client address in the configured source");
            (
                StatusCode::BAD_REQUEST,
                "BAD_INPUT",
                format!("the request names no client address in the configured source: {e}"),
            )
        }
        other => {
            tracing::error!(error = %other, "client-IP extraction is misconfigured");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                "INTERNAL",
                "internal error".to_owned(),
            )
        }
    };
    (
        status,
        Json(json!({
            "data": null,
            "errors": [{ "message": message, "extensions": { "code": code } }],
        })),
    )
        .into_response()
}

/// Marks a `/graphql` answer the compression layer must leave as it is.
#[derive(Clone, Copy)]
struct NeverCompress;

/// Whether the request's operation is a query — the only operations whose
/// answers are compressed (see [`not_marked_never`]). The parse is the one
/// execution reuses (`Request::parsed_query` caches it), so asking costs
/// no second parse. A document that does not parse, or does not single out
/// one of its operations, is not a query here; execution answers it with
/// its own error.
fn is_query(request: &mut async_graphql::Request) -> bool {
    use async_graphql::parser::types::{DocumentOperations, OperationType};
    let name = request.operation_name.clone();
    let Ok(document) = request.parsed_query() else {
        return false;
    };
    let operation = match (&document.operations, name) {
        (DocumentOperations::Single(operation), _) => Some(operation),
        (DocumentOperations::Multiple(operations), Some(name)) => operations.get(name.as_str()),
        (DocumentOperations::Multiple(_), None) => None,
    };
    operation.is_some_and(|operation| operation.node.ty == OperationType::Query)
}

/// The handler's half of the `/graphql` compression posture
/// (ranked-feed-api §4.13, the BREACH check); [`DefaultPredicate`]'s size
/// and content-type rules are the other half, and the client's
/// `Accept-Encoding` decides the rest.
///
/// **Only queries compress; no mutation answer ever does.** Compressing a
/// response that carries a secret beside attacker-influenced text lets
/// the compressed length leak the secret (the BREACH class), and every
/// piece of session material this api hands out — the access and refresh
/// tokens, a device lock's secret — rides a mutation's payload on this
/// same route. So the scope is cut at the operation type rather than
/// argued response by response: nothing a query can reach carries session
/// material (pinned by `no_query_reaches_session_material`), and a
/// mutation is never compressed whatever it returns. The feed answer —
/// the bytes the obligation exists for — is a query.
///
/// What a query does return to its own viewer (an email address, say)
/// stays out of reach for a second reason: the attack needs the victim's
/// client to send many authenticated requests carrying the attacker's
/// guesses, and this api takes credentials from the `Authorization`
/// header alone — never a cookie — so no other origin can make a browser
/// send an authenticated request at all.
fn not_marked_never(_: StatusCode, _: Version, _: &HeaderMap, ext: &Extensions) -> bool {
    ext.get::<NeverCompress>().is_none()
}

/// Whether a parse failure is the body ceiling being hit rather than a
/// malformed request.
///
/// A body cut by `RequestBodyLimitLayer` surfaces as a stream error
/// several wrappers down — the limited body's own error, boxed by axum,
/// carried through an `io::Error` into async-graphql's parse error — so
/// the whole `source()` chain is walked. This is the same downcast axum's
/// `Bytes` extractor performs to answer 413 instead of 500; without it a
/// client that sends no `Content-Length` (chunked transfer) is told the
/// server broke rather than that the body was too large.
fn over_the_body_limit(err: &(dyn std::error::Error + 'static)) -> bool {
    let mut cause = Some(err);
    while let Some(e) = cause {
        if e.is::<http_body_util::LengthLimitError>() {
            return true;
        }
        cause = e.source();
    }
    false
}

/// The ceiling on a `/graphql` body that is not a multipart upload
/// (api-spec.md "Query budgets").
///
/// Measured, not chosen, the way the depth and complexity ceilings are.
/// The longest operation either client sends is the web history page at
/// 6 116 bytes with its fragments, comments included. The widest content
/// gesture is a media post at every text cap — title 100, description
/// 500, sensitive reason 140, ten descriptions of 1 000 — so 10 740
/// scalar values, each at most six bytes once JSON-encoded (a `\u00XX`
/// escape): about 75 KB with its document, topics and citations. The
/// widest request of all is a relay carrying the longest batch one
/// prepare can stage under the shipped signing rate limit
/// ([`ratelimit::SigningRateLimit::longest_batch`], 1 000): about 256 bytes
/// an entry — a staged-write id and a base64 pre-commitment of two 32-byte
/// nonces and a 64-byte signature — so about 258 KB. 384 KiB is the
/// smallest multiple of 64 KiB above the 1.5× floor over it, and it
/// bounds what an anonymous caller makes the server hold before the parse.
/// `the_widest_legitimate_request_fits_under_the_json_ceiling` re-measures
/// both against it.
pub const GRAPHQL_JSON_BODY_LIMIT_BYTES: usize = 384 * 1024;

/// The body's content type when it is a multipart upload. The same parse
/// and the same test the library's `receive_batch_body` applies, so the
/// upload ceiling never covers a body the library reads as JSON: an
/// absent or unparseable content type is JSON there too.
fn multipart_type(content_type: Option<&str>) -> Option<mime::Mime> {
    content_type
        .and_then(|value| value.parse::<mime::Mime>().ok())
        .filter(|value| value.type_() == mime::MULTIPART)
}

/// The body length the request declares, when it declares one.
fn declared_length(headers: &HeaderMap) -> Option<usize> {
    headers
        .get(axum::http::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
}

/// The refusal of a body past the ceiling its request answers to.
fn body_too_large() -> axum::response::Response {
    upload_error(
        StatusCode::PAYLOAD_TOO_LARGE,
        "PAYLOAD_TOO_LARGE",
        "the request body is larger than this endpoint accepts",
        &[],
    )
}

/// The answer to a multipart request with no verified viewer
/// (api-spec.md "Uploads need a session at the door").
///
/// **The answer is the one an unauthenticated `uploadMedia` always got**:
/// a `200` GraphQL response, `data: null`, one error coded
/// `UNAUTHENTICATED`, in the library's own response type and media type.
/// Both clients refresh and replay on exactly that code in the `errors`
/// array — and on nothing else: a non-2xx status reaches neither client
/// as a GraphQL error, so a `401` here would turn "your access token
/// expired" into "the network failed".
///
/// **Refusing is not the same as not reading.** The decision is made from
/// the headers; but an HTTP/1.1 server that answers and closes while the
/// client is still sending makes its TCP stack reset the connection, and
/// "the reset packet might erase the client's unacknowledged input
/// buffers before they can be read" (RFC 9112 §9.6) — the response
/// written for the client never arrives. OkHttp and the browsers send a
/// request whole before reading its answer, and the web's uploads pass
/// through the Next.js proxy, which answers a reset upstream with its own
/// `500`. So the body is *absorbed* — each frame pulled and dropped, never
/// parsed, never spooled, never held — up to `absorb_bytes`, and the
/// answer goes out on a connection left clean for its next request.
///
/// A body that declares more than that, or turns out to carry more, is
/// answered at once with `Connection: close`: no client of this API sends
/// an upload that large in one request, so only a caller that has already
/// left the contract meets the reset.
async fn refuse_anonymous_upload(
    headers: &HeaderMap,
    body: axum::body::Body,
    absorb_bytes: usize,
    deadline: std::time::Duration,
) -> axum::response::Response {
    refuse_unread(
        unauthenticated_upload(),
        headers,
        body,
        absorb_bytes,
        deadline,
    )
    .await
}

/// Sends `response`, the refusal of a request decided from its headers
/// alone, once its body has been absorbed up to `absorb_bytes` within
/// `deadline` — or at
/// once with `Connection: close` when the body declares or carries more
/// (see [`refuse_anonymous_upload`] for why a refusal still absorbs).
async fn refuse_unread(
    mut response: axum::response::Response,
    headers: &HeaderMap,
    body: axum::body::Body,
    absorb_bytes: usize,
    deadline: std::time::Duration,
) -> axum::response::Response {
    let fits = declared_length(headers).is_none_or(|declared| declared <= absorb_bytes);
    let absorbed = fits
        && tokio::time::timeout(deadline, absorb(body, absorb_bytes))
            .await
            .unwrap_or(false);
    if !absorbed {
        response.headers_mut().insert(
            axum::http::header::CONNECTION,
            axum::http::HeaderValue::from_static("close"),
        );
    }
    response
}

/// Pulls a body to its end and drops every frame, unless it carries more
/// than `limit` bytes or fails first; whether it reached its end.
async fn absorb(mut body: axum::body::Body, limit: usize) -> bool {
    use http_body_util::BodyExt;
    let mut seen = 0usize;
    while let Some(frame) = body.frame().await {
        let Ok(frame) = frame else {
            return false;
        };
        if let Some(data) = frame.data_ref() {
            seen = seen.saturating_add(data.len());
            if seen > limit {
                return false;
            }
        }
    }
    true
}

/// The `UNAUTHENTICATED` answer [`refuse_anonymous_upload`] gives, in the
/// shape the resolvers' own refusal takes once the library serialises it
/// (`the_upload_door_answers_as_the_resolvers_do` in the integration suite
/// pins the two together).
fn unauthenticated_upload() -> axum::response::Response {
    graphql_refusal("UNAUTHENTICATED", "authentication required")
}

/// A refusal the `/graphql` door gives before execution, in the shape a
/// resolver's transport-tier refusal takes once the library serialises
/// it: a `200` GraphQL response, `data: null`, one error carrying `code`.
fn graphql_refusal(code: &str, message: &str) -> axum::response::Response {
    let mut error = async_graphql::ServerError::new(message, None);
    let mut extensions = async_graphql::ErrorExtensionValues::default();
    extensions.set("code", code);
    error.extensions = Some(extensions);
    refused_with(error)
}

/// [`graphql_refusal`] of an error already shaped.
fn refused_with(error: async_graphql::ServerError) -> axum::response::Response {
    let response: GraphQLResponse = async_graphql::Response::from_errors(vec![error]).into();
    let mut response = response.into_response();
    response.extensions_mut().insert(NeverCompress);
    response
}

/// What the `/graphql` door checks of a signed-in uploader before a byte
/// of the multipart body is read (api-spec.md "Uploads need a session at
/// the door") — the checks the part route's door makes, so the two doors
/// agree — or none when the body may be read.
///
/// In order: the request's write attempt ([`attempts`]), charged first
/// and in memory so a caller past it costs no statement; what stands
/// against the account's writes, a freeze ([`write_gate`]); membership, the
/// state `uploadMedia` itself demands, refused with the codes its
/// resolver gives (`EMAIL_NOT_VERIFIED` for an unproven address,
/// `FORBIDDEN` otherwise); and the account's upload rate limit, counted
/// as `uploadMedia` counts it. The two charges ride into execution as
/// [`UploadDoorCharges`], so the operation does not pay them again.
async fn upload_door_refusal(
    uploads: &UploadRouting,
    viewer: Viewer,
) -> Option<axum::response::Response> {
    let key = attempts::AttemptKey::Account(viewer.user_id);
    if !uploads
        .attempts
        .charge(&key, attempts::AttemptClass::Write, 1)
    {
        return Some(graphql_refusal("RATE_LIMITED", attempts::REFUSAL_MESSAGE));
    }
    match standing_refusal(&uploads.pool, viewer.user_id).await {
        Ok(None) => {}
        Ok(Some(refusal)) => return Some(refused_with(refusal.into_server_error())),
        Err(e) => {
            tracing::error!(error = %e, "upload door freeze lookup failed");
            return Some(graphql_refusal("INTERNAL", "internal error"));
        }
    }
    match postgres_store::auth::credentials_by_actor(&uploads.pool, viewer.user_id).await {
        Ok(Some(credentials))
            if credentials.account_state == postgres_store::auth::AccountState::Member => {}
        Ok(Some(credentials)) if credentials.email_verified_at.is_none() => {
            return Some(graphql_refusal(
                "EMAIL_NOT_VERIFIED",
                "email verification required before acting",
            ));
        }
        Ok(Some(_)) => return Some(graphql_refusal("FORBIDDEN", "member account required")),
        Ok(None) => return Some(unauthenticated_upload()),
        Err(e) => {
            tracing::error!(error = %e, "upload door viewer lookup failed");
            return Some(graphql_refusal("INTERNAL", "internal error"));
        }
    }
    match ratelimit::within(
        &uploads.pool,
        ratelimit::scope::UPLOAD_ACCOUNT,
        &ratelimit::LimitKey::id(viewer.user_id),
        uploads.upload_rate_limit,
    )
    .await
    {
        Ok(true) => None,
        Ok(false) => Some(graphql_refusal("RATE_LIMITED", attempts::REFUSAL_MESSAGE)),
        Err(e) => {
            tracing::error!(error = %e, "upload door rate-limit count failed");
            Some(graphql_refusal("INTERNAL", "internal error"))
        }
    }
}

/// How much of a refused upload's body the server pulls and drops before
/// it answers (see [`refuse_anonymous_upload`]): the largest single
/// request either client sends, plus its envelope.
///
/// Both clients send a still in one request up to its cap, and a video in
/// one request only below [`media::RESUMABLE_THRESHOLD_BYTES`]; the
/// envelope is the `operations` and `map` fields at their ceiling and the
/// rest at [`multipart::MULTIPART_ENVELOPE_BYTES`]. At the defaults this
/// is 10 MiB + 832 KiB.
fn anonymous_upload_absorb_bytes(media: &MediaConfig) -> usize {
    media
        .max_upload_bytes
        .max(media::RESUMABLE_THRESHOLD_BYTES)
        .saturating_add(GRAPHQL_JSON_BODY_LIMIT_BYTES.saturating_mul(2))
        .saturating_add(multipart::MULTIPART_ENVELOPE_BYTES)
}

/// What a request's `Authorization` header says about its caller (auth.md
/// "Access token").
#[derive(Clone, Copy)]
enum Bearer {
    /// No bearer: a visitor.
    Absent,
    /// A bearer that speaks for nobody, for whatever reason.
    Dead,
    Live(Viewer),
}

impl Bearer {
    fn viewer(self) -> Option<Viewer> {
        match self {
            Self::Live(viewer) => Some(viewer),
            Self::Absent | Self::Dead => None,
        }
    }
}

/// The token of a request's `Authorization: Bearer <token>` header, for
/// every route that reads one; None when the header is absent or names
/// another scheme.
///
/// The scheme name is matched case-insensitively — RFC 9110 §11.1 makes
/// every authentication scheme name case-insensitive, and RFC 6750 §2.1's
/// `Bearer` is one — and is separated from the token by spaces. A header
/// that names the scheme and carries no readable token presents an empty
/// one, which never verifies.
fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    let value = headers.get(axum::http::header::AUTHORIZATION)?.as_bytes();
    let (scheme, token) = match value.iter().position(|b| *b == b' ') {
        Some(at) => value.split_at(at),
        None => (value, &[][..]),
    };
    scheme
        .eq_ignore_ascii_case(b"Bearer")
        .then(|| std::str::from_utf8(token).unwrap_or_default())
        .map(|token| token.trim_start_matches(' '))
}

/// The request's bearer, live while its token verifies and its session
/// stands ([`auth::live_viewer`]). A request without a verifying bearer
/// reads nothing from the store.
async fn live_bearer(state: &AppState, headers: &HeaderMap) -> Bearer {
    let Some(token) = bearer_token(headers) else {
        return Bearer::Absent;
    };
    let Some(viewer) = auth::verify_access_token(&state.auth, token) else {
        return Bearer::Dead;
    };
    auth::live_viewer(&state.uploads.pool, viewer)
        .await
        .map_or(Bearer::Dead, Bearer::Live)
}

/// A refusal in the same vocabulary a GraphQL `UserError` uses, so a
/// client handling one shape handles both.
fn upload_error(
    status: StatusCode,
    code: &str,
    message: &str,
    field: &[&str],
) -> axum::response::Response {
    (
        status,
        Json(json!({ "code": code, "message": message, "field": field })),
    )
        .into_response()
}

/// One part of a resumable upload.
///
/// **Why this is a route and not a mutation.** A GraphQL multipart
/// request carries an operations document and a file map beside every
/// binary; repeating that envelope for each of a dozen parts is overhead
/// on the one exchange in the system that is pure bytes. async-graphql
/// also spools each multipart file through a temporary file before a
/// resolver sees it, which is the right trade for one whole upload and
/// the wrong one for a part that exists only to be handed straight to
/// the object store. So the parts ride a plain authenticated `PUT` with
/// the bytes as the body, and GraphQL keeps the two ends — begin and
/// complete — where the rest of the contract lives.
///
/// This does not make the API a media origin. Reads still leave through
/// the store's own host; what crosses here is an upload in progress,
/// exactly as `uploadMedia`'s bytes already do.
///
/// The session id is the only capability, and it is not enough on its
/// own: the viewer's token must resolve to the account that opened the
/// session, so a leaked id buys nothing.
///
/// The caller is admitted by [`part_door`] before this runs, so the `Bytes`
/// extractor — the last one, and the only one that reads the body — reads
/// a part only for its session's owner.
async fn upload_part(
    State(state): State<AppState>,
    Path((session_id, part_number)): Path<(Uuid, u32)>,
    Extension(viewer): Extension<Viewer>,
    body: Bytes,
) -> axum::response::Response {
    let uploads = &state.uploads;
    match resumable::receive_part(
        &uploads.pool,
        uploads.blobs.as_ref(),
        viewer.user_id,
        session_id,
        part_number,
        body.to_vec(),
    )
    .await
    {
        Ok(receipt) => Json(json!({
            "partNumber": receipt.part_number,
            "receivedParts": receipt.received_parts,
            "partCount": receipt.part_count,
        }))
        .into_response(),
        Err(e) => part_refusal(e),
    }
}

/// The part route's door: everything that can refuse a part without its
/// bytes is decided here, from the path and the headers, before a byte of
/// the body is read (api-spec.md "Uploads need a session at the door").
///
/// The bearer must verify and its sign-in session be live, the part must
/// fit the account's attempt rate limit as one write ([`attempts`]) —
/// charged before the account or the upload session is read, so a part
/// past the limit costs no further statement — nothing may stand against
/// the account's writes ([`write_gate`]), its account must be a member, and the upload session
/// must be the viewer's, open, and take the part's number. A caller that
/// fails any of these gets the refusal it always got; its body is absorbed
/// and dropped up to one part — the largest body a client sends here —
/// and never buffered, so the answer reaches a client that sends a part
/// whole before it reads (see [`refuse_anonymous_upload`]). A body that
/// declares or carries more is answered at once with `Connection: close`.
/// The admitted viewer rides to [`upload_part`] as a request extension.
///
/// It is a `route_layer`, not a `layer`, so a request with another method
/// is still answered 405 by the method router rather than met here.
async fn part_door(
    State(state): State<AppState>,
    Path((session_id, part_number)): Path<(Uuid, u32)>,
    request: Request,
    next: Next,
) -> axum::response::Response {
    let (mut parts, body) = request.into_parts();
    let refusal = match live_bearer(&state, &parts.headers).await.viewer() {
        None => upload_error(
            StatusCode::UNAUTHORIZED,
            "UNAUTHENTICATED",
            "this endpoint needs an access token",
            &[],
        ),
        Some(viewer)
            if !state.uploads.attempts.charge(
                &attempts::AttemptKey::Account(viewer.user_id),
                attempts::AttemptClass::Write,
                1,
            ) =>
        {
            upload_error(
                StatusCode::TOO_MANY_REQUESTS,
                "RATE_LIMITED",
                attempts::REFUSAL_MESSAGE,
                &[],
            )
        }
        Some(viewer) => {
            match uploader_refusal(&state.uploads.pool, viewer, session_id, part_number).await {
                None => {
                    parts.extensions.insert(viewer);
                    return next.run(Request::from_parts(parts, body)).await;
                }
                Some(refusal) => refusal,
            }
        }
    };
    refuse_unread(
        refusal,
        &parts.headers,
        body,
        state.part_absorb_bytes,
        state.absorb_deadline,
    )
    .await
}

/// The refusal the part route answers a verified viewer with, or none when
/// the viewer may send this part.
async fn uploader_refusal(
    pool: &PgPool,
    viewer: Viewer,
    session_id: Uuid,
    part_number: u32,
) -> Option<axum::response::Response> {
    match standing_refusal(pool, viewer.user_id).await {
        Ok(None) => {}
        Ok(Some(refusal)) => return Some(part_gate_refusal(refusal)),
        Err(e) => {
            tracing::error!(error = %e, "upload part freeze lookup failed");
            return Some(upload_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "INTERNAL",
                "internal error",
                &[],
            ));
        }
    }
    match postgres_store::auth::credentials_by_actor(pool, viewer.user_id).await {
        Ok(Some(credentials))
            if credentials.account_state == postgres_store::auth::AccountState::Member => {}
        Ok(_) => {
            return Some(upload_error(
                StatusCode::FORBIDDEN,
                "FORBIDDEN",
                "only a member may upload",
                &[],
            ));
        }
        Err(e) => {
            tracing::error!(error = %e, "upload part viewer lookup failed");
            return Some(upload_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "INTERNAL",
                "internal error",
                &[],
            ));
        }
    }
    resumable::admit_part(pool, viewer.user_id, session_id, part_number)
        .await
        .err()
        .map(part_refusal)
}

/// The part route's answer to an account the write gate refuses, in the
/// vocabulary of [`upload_error`] with the refusal's detail beside it.
fn part_gate_refusal(refusal: Refusal) -> axum::response::Response {
    let (name, value) = refusal.detail();
    (
        StatusCode::FORBIDDEN,
        Json(json!({
            "code": refusal.code(),
            "message": refusal.message(),
            "field": [],
            (name): value,
        })),
    )
        .into_response()
}

/// The part route's answer to a session refusal, in the vocabulary of
/// [`upload_error`].
fn part_refusal(error: SessionError) -> axum::response::Response {
    match error {
        SessionError::NotFound => upload_error(
            StatusCode::NOT_FOUND,
            "NOT_FOUND",
            "no such upload session",
            &["uploadId"],
        ),
        SessionError::BadInput(e) => {
            let field: Vec<&str> = e.path.iter().map(String::as_str).collect();
            upload_error(StatusCode::BAD_REQUEST, "BAD_INPUT", &e.message, &field)
        }
        SessionError::Refused(e) => upload_error(
            StatusCode::BAD_REQUEST,
            "BAD_INPUT",
            &e.to_string(),
            &["part"],
        ),
        SessionError::Internal(e) => {
            tracing::error!(error = %e, "upload part failed");
            upload_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "INTERNAL",
                "internal error",
                &[],
            )
        }
    }
}

/// Builds the HTTP surface: POST /graphql, PUT /media/uploads/…/parts/…,
/// GET /health, and — in dev builds only — GET /playground. Media bytes
/// are not *served* here: reads leave through the media service's own
/// origin, so this process never sits in the path of a picture. Writes
/// are the other direction and always have been.
///
/// `ip_source` is how the client IP is derived (auth.md "Rate
/// limiting"): the socket peer by default; a forwarded header only when
/// a trusted proxy is the sole ingress (`CLIENT_IP_SOURCE`,
/// development.md).
///
/// The part route carries a body limit of twice a part, set apart from
/// the exact size a part must have for the same reason the multipart
/// transport's ceiling is set apart from the upload caps: a body limit
/// refuses before a handler exists and can only answer with a status
/// code, so the readable refusal naming the expected byte count is left
/// to the handler and this catches only what is wildly out of range. The
/// limit is a signed-in owner's to meet: [`part_door`] sits in front of the
/// extractor that applies it, as axum's own middleware does for a layer
/// that must run before a handler's extractors.
///
/// `/graphql` carries the same kind of ceiling one layer out. The
/// multipart limits bound the fields of a multipart request and nothing
/// else — a plain JSON body passes them untouched — and `DefaultBodyLimit` cannot
/// help, because it reaches only extractors that read the body through
/// `Bytes` and this handler consumes the body stream itself.
/// `tower_http`'s `RequestBodyLimitLayer` wraps the body instead of the
/// extractor, which is what axum's own documentation points at for a
/// handler in this shape. The bound sits one part above the multipart
/// transport ceiling so that the file part is always refused by the
/// readable multipart error rather than by the connection being cut. It
/// is the upload's ceiling only: a body that is not multipart answers to
/// [`GRAPHQL_JSON_BODY_LIMIT_BYTES`] inside the handler.
///
/// `/graphql` answers compressed itself (ranked-feed-api §4.13): gzip, to
/// any client that accepts it, so the feed's wire obligation holds in
/// every deployment, dev included, and an edge proxy in front adds no
/// second encoding. Which answers may compress is [`not_marked_never`]'s.
///
/// Every route but `/health` and the playground answers to the stack's
/// own bounds ([`http_limits`]), here at their defaults; the server reads
/// them from the environment through [`app_with_limits`].
pub fn app(
    schema: ApiSchema,
    auth: AuthConfig,
    ip_source: ClientIpSource,
    uploads: UploadRouting,
) -> Router {
    app_with_limits(schema, auth, ip_source, uploads, HttpLimits::default())
}

/// [`app`] under explicit HTTP bounds. Outermost first: the in-flight cap,
/// which sheds a request past it with `503` at once (tower's `load_shed`
/// over `GlobalConcurrencyLimitLayer`, one semaphore for every capped
/// route); then the total time of a request that is not an upload; then
/// the idle bound on every request body (tower-http's
/// `RequestBodyTimeoutLayer`, which restarts at each frame). `/health`
/// sits outside all three, so a liveness probe answers while the cap is
/// full.
pub fn app_with_limits(
    schema: ApiSchema,
    auth: AuthConfig,
    ip_source: ClientIpSource,
    uploads: UploadRouting,
    limits: HttpLimits,
) -> Router {
    let media = &uploads.media;
    let multipart = multipart::MultipartLimits {
        json_field_bytes: GRAPHQL_JSON_BODY_LIMIT_BYTES,
        file_bytes: media.transport_limit_bytes(),
        max_files: 1,
    };
    let part_limit = media.upload_part_size_bytes.saturating_mul(2);
    let graphql_limit = media
        .transport_limit_bytes()
        .saturating_add(media.upload_part_size_bytes);
    let state = AppState {
        schema,
        auth,
        multipart,
        anonymous_upload_absorb_bytes: anonymous_upload_absorb_bytes(media),
        part_absorb_bytes: media.upload_part_size_bytes,
        absorb_deadline: limits.request_timeout,
        uploads,
    };
    let shed = tower::ServiceBuilder::new()
        .layer(HandleErrorLayer::new(|_: tower::BoxError| async {
            http_limits::overloaded()
        }))
        .load_shed()
        .layer(GlobalConcurrencyLimitLayer::new(limits.max_in_flight));
    let mut router = Router::new()
        .route(
            "/graphql",
            post(graphql_handler)
                .layer::<_, std::convert::Infallible>(RequestBodyLimitLayer::new(graphql_limit))
                .layer(
                    CompressionLayer::new()
                        .compress_when(DefaultPredicate::new().and(not_marked_never)),
                ),
        )
        .route(
            "/media/uploads/{session_id}/parts/{part_number}",
            put(upload_part)
                .route_layer(middleware::from_fn_with_state(state.clone(), part_door))
                .layer(DefaultBodyLimit::max(part_limit)),
        )
        .layer(RequestBodyTimeoutLayer::new(limits.body_idle_timeout))
        .layer(middleware::from_fn_with_state(
            limits,
            http_limits::bound_request_time,
        ))
        .layer(shed)
        .route("/health", get(health));
    if cfg!(debug_assertions) {
        router = router.route("/playground", get(playground));
    }
    router.layer(ip_source.into_extension()).with_state(state)
}
