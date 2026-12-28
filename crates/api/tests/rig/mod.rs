//! ´mod:module:rig´
//!
//! The shared HTTP test rig: every integration suite builds the same
//! ApiContext and router over a throwaway database; the mailer, the
//! rate limits, and the client-IP source are the per-suite knobs.
#![allow(
    dead_code,
    reason = "compiled per test binary; each suite uses a subset of the rig"
)]

pub mod operations;
pub mod pod;
pub mod rows;
pub mod service;

use std::sync::{Arc, Mutex};

use api::auth::AuthConfig;
use api::mailer::{Mail, Mailer, WebOrigin};
use api::media::MediaConfig;
use api::ranker_pod::{RankerClient, RankerConfig};
use api::ratelimit::RateLimitConfig;
use api::schema::ApiContext;
use api::schema::feed::SliceReadLog;
use axum_client_ip::ClientIpSource;
use l1_standin::{StandIn, StandInConfig};
use postgres_store::PgPool;

/// The session-signing seed every rig context is built under, so a suite
/// can mint a token the server itself could have minted — an expired one.
pub const SESSION_SEED: [u8; 32] = [7; 32];

/// A date of birth the age check passes, for suites that register an
/// applicant and are about something else.
pub const ADULT_BIRTH: &str = "1991-07-23";

/// An access token for `user_id`, signed with the rig's session key, that
/// expired an hour ago: well-formed and genuine, refused only for its age.
pub fn expired_access_token(user_id: uuid::Uuid) -> String {
    access_token(
        SESSION_SEED,
        user_id,
        uuid::Uuid::new_v4(),
        chrono::Duration::minutes(75),
    )
}

/// An access token of the server's own form for `user_id`'s session, issued
/// `age` ago and signed with the key of `seed`.
pub fn access_token(
    seed: [u8; 32],
    user_id: uuid::Uuid,
    session: uuid::Uuid,
    age: chrono::Duration,
) -> String {
    use ed25519_dalek::pkcs8::EncodePrivateKey;
    use ed25519_dalek::pkcs8::spki::der::pem::LineEnding;
    let pem = ed25519_dalek::SigningKey::from_bytes(&seed)
        .to_pkcs8_pem(LineEnding::LF)
        .expect("pem");
    let key = jsonwebtoken::EncodingKey::from_ed_pem(pem.as_bytes()).expect("key");
    let issued = chrono::Utc::now() - age;
    let claims = serde_json::json!({
        "sub": user_id,
        "iat": issued.timestamp(),
        "exp": (issued + chrono::Duration::minutes(15)).timestamp(),
        "jti": session,
    });
    jsonwebtoken::encode(
        &jsonwebtoken::Header::new(jsonwebtoken::Algorithm::EdDSA),
        &claims,
        &key,
    )
    .expect("token")
}

/// The full ApiContext over a test pool, with the rig's session key it
/// was built under — `api::app` wants both. The ranker pod is the dev
/// default address, which no suite but the ranked feed's ever calls.
pub fn api_context(
    pool: PgPool,
    mailer: Arc<dyn Mailer>,
    rate_limits: RateLimitConfig,
) -> (ApiContext, AuthConfig) {
    api_context_with_ranker(pool, mailer, rate_limits, &RankerConfig::default())
}

/// `api_context` relaying `feedRanking` to the given pod.
pub fn api_context_with_ranker(
    pool: PgPool,
    mailer: Arc<dyn Mailer>,
    rate_limits: RateLimitConfig,
    ranker: &RankerConfig,
) -> (ApiContext, AuthConfig) {
    let standin = StandIn::new(pool.clone(), StandInConfig::default());
    let auth = AuthConfig::from_seed(SESSION_SEED).expect("auth config");
    (
        ApiContext {
            pool,
            boundary: api::l1::StandInBoundary(standin.clone()),
            auth: auth.clone(),
            mailer,
            web_origin: WebOrigin("http://localhost:3000".into()),
            onboarding: api::onboarding::OnboardingConfig::default(),
            rate_limits,
            breach: Arc::new(api::breach::DisabledCorpus),
            media: MediaConfig::default(),
            areas: api::media::MediaAreas::in_memory(),
            ranker: RankerClient::new(ranker).expect("ranker client"),
            slice_reads: SliceReadLog::default(),
            attempts: api::attempts::AttemptLimiter::new(api::attempts::AttemptLimits::default()),
        },
        auth,
    )
}

/// The router with a fixed socket peer. The fixed ConnectInfo stands in
/// for the peer — axum-client-ip reads the extension directly, so
/// axum's MockConnectInfo fallback (which only axum's own extractor
/// consults) does not apply here.
pub fn connect_info_app(
    pool: PgPool,
    mailer: Arc<dyn Mailer>,
    rate_limits: RateLimitConfig,
) -> axum::Router {
    connect_info_app_with_standin(pool, mailer, rate_limits).0
}

/// `connect_info_app`, also handing back the stand-in behind the
/// context for suites that drive epochs directly.
pub fn connect_info_app_with_standin(
    pool: PgPool,
    mailer: Arc<dyn Mailer>,
    rate_limits: RateLimitConfig,
) -> (axum::Router, StandIn) {
    let (app, standin, _) =
        connect_info_app_with_ranker(pool, mailer, rate_limits, &RankerConfig::default());
    (app, standin)
}

/// `connect_info_app_with_standin` relaying to the given pod, also handing
/// back the slice supply's read log.
pub fn connect_info_app_with_ranker(
    pool: PgPool,
    mailer: Arc<dyn Mailer>,
    rate_limits: RateLimitConfig,
    ranker: &RankerConfig,
) -> (axum::Router, StandIn, SliceReadLog) {
    let (ctx, auth) = api_context_with_ranker(pool, mailer, rate_limits, ranker);
    let standin = ctx.boundary.0.clone();
    let slice_reads = ctx.slice_reads.clone();
    let uploads = upload_routing(&ctx);
    let app = api::app(
        api::schema::build(ctx),
        auth,
        ClientIpSource::ConnectInfo,
        uploads,
    )
    .layer(axum::Extension(axum::extract::ConnectInfo(
        std::net::SocketAddr::from(([127, 0, 0, 1], 9999)),
    )));
    (app, standin, slice_reads)
}

/// The part route's state, taken off the context the schema is about to
/// consume.
pub fn upload_routing(ctx: &api::schema::ApiContext) -> api::UploadRouting {
    api::UploadRouting {
        pool: ctx.pool.clone(),
        blobs: ctx.areas.live.clone(),
        media: ctx.media.clone(),
        attempts: ctx.attempts.clone(),
        upload_rate_limit: ctx.rate_limits.upload_account,
    }
}

/// The router deriving the client IP from `X-Real-Ip`, for suites where
/// each request names its own address — varying the socket peer is
/// impossible through `oneshot`.
pub fn x_real_ip_app(
    pool: PgPool,
    mailer: Arc<dyn Mailer>,
    rate_limits: RateLimitConfig,
) -> axum::Router {
    let (ctx, auth) = api_context(pool, mailer, rate_limits);
    let uploads = upload_routing(&ctx);
    api::app(
        api::schema::build(ctx),
        auth,
        ClientIpSource::XRealIp,
        uploads,
    )
}

/// One RIFF chunk: the four-character code, the little-endian payload
/// size, the payload, and the pad byte an odd size takes.
pub fn webp_chunk(fourcc: &[u8; 4], payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(fourcc);
    out.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    out.extend_from_slice(payload);
    if payload.len() % 2 == 1 {
        out.push(0);
    }
    out
}

/// A WebP container around a chunk sequence.
pub fn webp_container(body: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&((4 + body.len()) as u32).to_le_bytes());
    out.extend_from_slice(b"WEBP");
    out.extend_from_slice(body);
    out
}

/// A 1×1 lossless WebP carrying an EXIF chunk with a location in it —
/// the shape a phone camera hands over, and the shape that must never
/// reach public storage intact.
///
/// Both upload suites want the same bytes and for the same reason: the
/// strip changes them, so a path that stored what arrived instead of
/// what the pipeline produced shows up as a different digest.
pub fn photo_with_location() -> Vec<u8> {
    let mut body = webp_chunk(b"VP8L", &[0x2F, 0x00, 0x00, 0x00, 0x00, 0x88, 0x88, 0x08]);
    body.extend_from_slice(&webp_chunk(b"EXIF", b"GPS 52.5200 N 13.4050 E"));
    webp_container(&body)
}

/// A two-frame animated WebP, built to the container specification's
/// `ANMF` layout: x, y, width-minus-one and height-minus-one as 24-bit
/// little-endian triples, then the frame duration, then a flag byte,
/// then the frame's own image chunk.
///
/// A second still that is genuinely a second still: the strip removes
/// EXIF, so two photos differing only in their location metadata
/// deduplicate to one asset.
pub fn animated_webp() -> Vec<u8> {
    let mut vp8x = vec![0x02, 0, 0, 0];
    vp8x.extend_from_slice(&[0, 0, 0]);
    vp8x.extend_from_slice(&[0, 0, 0]);
    let mut body = webp_chunk(b"VP8X", &vp8x);
    body.extend_from_slice(&webp_chunk(b"ANIM", &[0, 0, 0, 0, 0, 0]));
    for duration in [40u32, 60] {
        let mut frame = Vec::new();
        for triple in [0u32, 0, 0, 0, duration] {
            frame.extend_from_slice(&triple.to_le_bytes()[..3]);
        }
        frame.push(0);
        frame.extend_from_slice(&webp_chunk(
            b"VP8L",
            &[0x2F, 0x00, 0x00, 0x00, 0x00, 0x88, 0x88, 0x08],
        ));
        body.extend_from_slice(&webp_chunk(b"ANMF", &frame));
    }
    webp_container(&body)
}

/// Collects a response body as JSON.
pub async fn body_json(response: axum::response::Response) -> serde_json::Value {
    use http_body_util::BodyExt;
    let bytes = response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();
    serde_json::from_slice(&bytes).expect("json body")
}

/// The transport-tier code of a refused request.
pub fn transport_code(response: &serde_json::Value) -> Option<&str> {
    response["errors"][0]["extensions"]["code"].as_str()
}

/// Every transport-tier code of a response, empty when it carries no
/// errors.
pub fn error_codes(response: &serde_json::Value) -> Vec<String> {
    response["errors"]
        .as_array()
        .map(|errors| {
            errors
                .iter()
                .map(|e| e["extensions"]["code"].as_str().unwrap_or("").to_string())
                .collect()
        })
        .unwrap_or_default()
}

/// The user-error codes one mutation's payload answers with.
pub fn payload_codes(payload: &serde_json::Value) -> Vec<&str> {
    payload["userErrors"]
        .as_array()
        .expect("userErrors")
        .iter()
        .map(|e| e["code"].as_str().expect("code"))
        .collect()
}

/// Asserts a mutation's payload refused nothing.
pub fn no_errors(payload: &serde_json::Value) {
    assert_eq!(
        payload["userErrors"],
        serde_json::json!([]),
        "refused: {payload}"
    );
}

/// A device's-eye client of the whole HTTP surface: the router over a
/// throwaway database, the stand-in behind it for epoch control, and the
/// inbox the mailer writes to. Every request goes through the real
/// router with a real bearer token, and every signature is made by the
/// device-side `ActorKey`.
pub struct WireRig {
    pub app: axum::Router,
    pub pool: PgPool,
    pub standin: StandIn,
    pub mailer: Arc<TestMailer>,
    pub slice_reads: SliceReadLog,
}

/// The password every seeded member logs in with.
pub const MEMBER_PASSWORD: &str = "a strong password";

impl WireRig {
    pub fn new(pool: PgPool, rate_limits: RateLimitConfig) -> Self {
        Self::with_ranker(pool, rate_limits, &RankerConfig::default())
    }

    /// A rig with every rate limit off, for suites about something else.
    pub fn unlimited(pool: PgPool) -> Self {
        Self::new(pool, RateLimitConfig::unlimited())
    }

    /// A rig whose `feedRanking` relays to the given pod.
    pub fn with_ranker(pool: PgPool, rate_limits: RateLimitConfig, ranker: &RankerConfig) -> Self {
        let mailer = Arc::new(TestMailer::default());
        let (app, standin, slice_reads) =
            connect_info_app_with_ranker(pool.clone(), mailer.clone(), rate_limits, ranker);
        Self {
            app,
            pool,
            standin,
            mailer,
            slice_reads,
        }
    }

    /// A rig whose media limits are the given ones.
    pub fn with_media(pool: PgPool, rate_limits: RateLimitConfig, media: MediaConfig) -> Self {
        let mailer = Arc::new(TestMailer::default());
        let (mut ctx, auth) = api_context(pool.clone(), mailer.clone(), rate_limits);
        ctx.media = media;
        let standin = ctx.boundary.0.clone();
        let slice_reads = ctx.slice_reads.clone();
        let uploads = upload_routing(&ctx);
        let app = api::app(
            api::schema::build(ctx),
            auth,
            ClientIpSource::ConnectInfo,
            uploads,
        )
        .layer(axum::Extension(axum::extract::ConnectInfo(
            std::net::SocketAddr::from(([127, 0, 0, 1], 9999)),
        )));
        Self {
            app,
            pool,
            standin,
            mailer,
            slice_reads,
        }
    }

    /// One request, returned whole — transport errors included.
    pub async fn send(&self, request: axum::http::Request<axum::body::Body>) -> serde_json::Value {
        use tower::ServiceExt;
        let response = self.app.clone().oneshot(request).await.expect("response");
        body_json(response).await
    }

    /// One GraphQL request, returned whole — transport errors included.
    pub async fn gql_raw(
        &self,
        token: Option<&str>,
        query: &str,
        variables: serde_json::Value,
    ) -> serde_json::Value {
        let mut builder = axum::http::Request::builder()
            .method("POST")
            .uri("/graphql")
            .header("content-type", "application/json");
        if let Some(token) = token {
            builder = builder.header("authorization", format!("Bearer {token}"));
        }
        let body = serde_json::json!({ "query": query, "variables": variables }).to_string();
        self.send(builder.body(axum::body::Body::from(body)).expect("request"))
            .await
    }

    /// One GraphQL request that must not fault at the transport; returns
    /// `data`.
    pub async fn gql(
        &self,
        token: Option<&str>,
        query: &str,
        variables: serde_json::Value,
    ) -> serde_json::Value {
        let json = self.gql_raw(token, query, variables).await;
        assert!(
            json.get("errors").is_none(),
            "unexpected transport errors: {json}"
        );
        json["data"].clone()
    }

    /// A funded member with a device key, able to log in with
    /// [`MEMBER_PASSWORD`].
    pub async fn seed_member(
        &self,
        handle: &str,
        email: &str,
    ) -> (uuid::Uuid, common::l1::client::ActorKey) {
        let key = common::l1::client::ActorKey::generate();
        let id = uuid::Uuid::new_v4();
        let mut conn = self.pool.acquire().await.expect("conn");
        postgres_store::genesis::insert_actor(
            &mut conn,
            id,
            "user",
            handle,
            &key.public_key_bytes(),
            &key.address(),
        )
        .await
        .expect("actor");
        drop(conn);
        postgres_store::genesis::insert_credentials(
            &self.pool,
            id,
            email,
            &api::auth::hash_password(MEMBER_PASSWORD).expect("hash"),
        )
        .await
        .expect("credentials");
        self.standin
            .credit_burn(&key.address(), 10_000_000)
            .await
            .expect("burn");
        (id, key)
    }

    /// Deletes an account the way production does, so a suite reads the
    /// husk the executor writes rather than one built by hand: a deletion
    /// opened and confirmed through the store's own verbs with no grace,
    /// then one tick of the real executor (`api::deletion::tick`), which
    /// claims it, redacts the identity and closes it. A person seeded
    /// without a login gets one first, since a deletion belongs to an
    /// account; an existing login is left as it is.
    pub async fn execute_deletion(&self, user_id: uuid::Uuid) {
        postgres_store::genesis::insert_credentials(
            &self.pool,
            user_id,
            &format!("{user_id}@deleted.test"),
            &api::auth::hash_password(MEMBER_PASSWORD).expect("hash"),
        )
        .await
        .expect("credentials");
        let token_hash = user_id.as_bytes().to_vec();
        let opened = postgres_store::auth::open_account_deletion(
            &self.pool,
            uuid::Uuid::new_v4(),
            user_id,
            &token_hash,
            false,
            chrono::Utc::now() + chrono::Duration::hours(1),
        )
        .await
        .expect("opens");
        assert!(
            matches!(opened, Some(postgres_store::auth::DeletionRequest::Opened)),
            "the deletion opened: {opened:?}"
        );
        postgres_store::auth::confirm_account_deletion(&self.pool, &token_hash, false, 0.0)
            .await
            .expect("confirms")
            .expect("the link confirms");
        let tick = api::deletion::tick(
            &api::l1::StandInBoundary(self.standin.clone()),
            &self.pool,
            &api::media::MediaAreas::in_memory(),
        )
        .await
        .expect("ticks");
        assert_eq!(tick.executed, vec![user_id], "the executor ran: {tick:?}");
    }

    /// A session for a seeded account.
    pub async fn log_in(&self, email: &str) -> String {
        let login = self
            .gql(
                None,
                "mutation($input: LogInInput!) {
                   logIn(input: $input) { auth { accessToken } userErrors { code } }
                 }",
                serde_json::json!({ "input": { "email": email, "password": MEMBER_PASSWORD }}),
            )
            .await;
        login["logIn"]["auth"]["accessToken"]
            .as_str()
            .expect("session")
            .to_string()
    }

    /// Whether the access token speaks for a viewer on its next request:
    /// `me` answers one while it does. Once it does not, the request is
    /// refused, never answered as a visitor's.
    pub async fn signed_in(&self, access: &str) -> bool {
        let read = self
            .gql_raw(Some(access), "{ me { id } }", serde_json::json!({}))
            .await;
        if read["data"]["me"]["id"].is_string() {
            return true;
        }
        assert_eq!(
            error_codes(&read),
            ["UNAUTHENTICATED"],
            "an ended session is refused: {read}"
        );
        false
    }

    /// Closes an epoch and ingests it under the given staged-write GC
    /// bound.
    pub async fn close_and_ingest_under(&self, gc_after_epochs: i64) {
        self.standin.close_epoch().await.expect("closes");
        let outcome = api::ingest::ingest_pending(
            &api::l1::StandInBoundary(self.standin.clone()),
            &self.pool,
            gc_after_epochs,
        )
        .await
        .expect("ingests");
        assert!(
            outcome.promotion_failures.is_empty(),
            "confirm-side promotion failed: {:?}",
            outcome.promotion_failures
        );
    }

    /// Closes an epoch and ingests it under the default GC bound.
    pub async fn close_and_ingest(&self) {
        self.close_and_ingest_under(api::ingest::DEFAULT_GC_AFTER_EPOCHS)
            .await;
    }

    /// The device's two signing steps over a prepare payload's writes,
    /// through the session-authorized relay mutations. Both legs must
    /// succeed.
    pub async fn sign_prepared(
        &self,
        token: &str,
        key: &common::l1::client::ActorKey,
        writes: &serde_json::Value,
    ) {
        use base64::Engine;
        use base64::engine::general_purpose::STANDARD as B64;
        use common::l1::wire;
        let host_key = self.standin.host_public_key().await.expect("host key");
        for write in writes.as_array().expect("writes") {
            let id = write["id"].as_str().expect("id");
            let proposal = wire::decode_proposal(
                &B64.decode(write["canonicalProposal"].as_str().expect("proposal"))
                    .expect("b64"),
            )
            .expect("decodes");
            let pre = common::l1::proposal::PreSigned::sign(key, proposal);
            let sealed = self
                .gql(
                    Some(token),
                    "mutation($input: SubmitProposalsInput!) {
                       submitProposals(input: $input) {
                         stagedWrites { id verifiedAct } userErrors { code message }
                       }
                     }",
                    serde_json::json!({ "input": { "proposals": [{
                        "stagedWriteId": id,
                        "signature": B64.encode(pre.pre_commitment_blob().encode()),
                    }]}}),
                )
                .await;
            assert_eq!(
                sealed["submitProposals"]["userErrors"],
                serde_json::json!([]),
                "the seal leg refused: {sealed}"
            );
            let staged = &sealed["submitProposals"]["stagedWrites"][0];
            let act = common::l1::proposal::SealedAct::decode(
                &B64.decode(staged["verifiedAct"].as_str().expect("sealed"))
                    .expect("b64"),
            )
            .expect("decodes");
            let witness = pre.approve(key, &act, &host_key).expect("approves");
            let approved = self
                .gql(
                    Some(token),
                    "mutation($input: ApproveActsInput!) {
                       approveActs(input: $input) {
                         stagedWrites { state } userErrors { code message }
                       }
                     }",
                    serde_json::json!({ "input": { "approvals": [{
                        "stagedWriteId": id,
                        "signature": B64.encode(witness.approval_signature),
                    }]}}),
                )
                .await;
            assert_eq!(
                approved["approveActs"]["userErrors"],
                serde_json::json!([]),
                "the approval leg refused: {approved}"
            );
        }
    }

    /// The device's two signing legs over one staged write, taken straight
    /// through the relay rather than the session mutations.
    pub async fn sign_staged(&self, key: &common::l1::client::ActorKey, staged_id: uuid::Uuid) {
        let boundary = api::l1::StandInBoundary(self.standin.clone());
        let write = postgres_store::staged::load(&self.pool, staged_id)
            .await
            .expect("loads");
        let pre = common::l1::proposal::PreSigned::sign(key, write.proposal.clone());
        let sealed = api::relay::submit_pre_signed(
            &boundary,
            &self.pool,
            staged_id,
            postgres_store::staged::PreSignedParts::from(&pre),
        )
        .await
        .expect("seals");
        let host_key = self.standin.host_public_key().await.expect("host key");
        let witness = pre.approve(key, &sealed, &host_key).expect("approves");
        api::relay::submit_approval(&boundary, &self.pool, staged_id, witness.approval_signature)
            .await
            .expect("relays");
    }

    /// One `uploadMedia` multipart request, built to the multipart-request
    /// specification `Upload` implements; returned whole.
    pub async fn upload_media_raw(&self, token: &str, file: &[u8]) -> serde_json::Value {
        const BOUNDARY: &str = "cogra-test-boundary";
        let operations = serde_json::json!({
            "query": "mutation($input: UploadMediaInput!) {
                        uploadMedia(input: $input) { media { id } userErrors { code } }
                      }",
            "variables": { "input": { "file": null }},
        })
        .to_string();
        let mut body: Vec<u8> = Vec::new();
        let mut part = |headers: &str, payload: &[u8]| {
            body.extend_from_slice(format!("--{BOUNDARY}\r\n{headers}\r\n\r\n").as_bytes());
            body.extend_from_slice(payload);
            body.extend_from_slice(b"\r\n");
        };
        part(
            "Content-Disposition: form-data; name=\"operations\"",
            operations.as_bytes(),
        );
        part(
            "Content-Disposition: form-data; name=\"map\"",
            br#"{"0":["variables.input.file"]}"#,
        );
        part(
            "Content-Disposition: form-data; name=\"0\"; filename=\"photo.webp\"\r\n\
             Content-Type: image/webp",
            file,
        );
        body.extend_from_slice(format!("--{BOUNDARY}--\r\n").as_bytes());
        self.send(
            axum::http::Request::builder()
                .method("POST")
                .uri("/graphql")
                .header(
                    "content-type",
                    format!("multipart/form-data; boundary={BOUNDARY}"),
                )
                .header("authorization", format!("Bearer {token}"))
                .body(axum::body::Body::from(body))
                .expect("request"),
        )
        .await
    }
}

/// Captures outbound mail so a test can read tokens like a user reads
/// their inbox.
#[derive(Default)]
pub struct TestMailer(Mutex<Vec<Mail>>);

impl Mailer for TestMailer {
    fn send(
        &self,
        mail: Mail,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + '_>> {
        Box::pin(async move {
            self.0.lock().expect("mailbox").push(mail);
        })
    }
}

impl TestMailer {
    pub fn count(&self) -> usize {
        self.0.lock().expect("mailbox").len()
    }

    /// Every subject sent to an address, in send order.
    pub fn subjects_for(&self, to: &str) -> Vec<String> {
        self.0
            .lock()
            .expect("mailbox")
            .iter()
            .filter(|m| m.to == to)
            .map(|m| m.subject.clone())
            .collect()
    }

    /// The newest message's body to `to`, whole.
    pub fn latest_body_for(&self, to: &str) -> String {
        self.0
            .lock()
            .expect("mailbox")
            .iter()
            .rev()
            .find(|m| m.to == to)
            .map(|m| m.body.clone())
            .unwrap_or_else(|| panic!("no mail for {to}"))
    }

    /// Every link token mailed to `to`, in send order — each message's
    /// `token=` parameter (auth.md "Link URLs").
    pub fn tokens_for(&self, to: &str) -> Vec<String> {
        self.0
            .lock()
            .expect("mailbox")
            .iter()
            .filter(|m| m.to == to)
            .filter_map(|m| {
                m.body
                    .lines()
                    .find_map(|l| l.split("token=").nth(1))
                    .map(|t| t.trim().to_string())
            })
            .collect()
    }

    /// The token out of the newest message to `to` — read from the
    /// link's `token=` parameter (auth.md "Link URLs").
    pub fn latest_token_for(&self, to: &str) -> String {
        let mails = self.0.lock().expect("mailbox");
        let mail = mails
            .iter()
            .rev()
            .find(|m| m.to == to)
            .unwrap_or_else(|| panic!("no mail for {to}"));
        mail.body
            .lines()
            .find_map(|l| l.split("token=").nth(1))
            .expect("token line")
            .trim()
            .to_string()
    }
}
