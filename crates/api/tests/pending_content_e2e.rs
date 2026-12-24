//! The pending-content canon, end to end through the real HTTP surface
//! (substrate.md §6; api-spec.md "The graph is a chronicle"): a prepared
//! record is its author's content from the moment they sign it, so it
//! reads to **every** viewer — anonymous included — marked pending and
//! ahead of the newest landed entry; it keeps its authoring date when it
//! lands; and it leaves every view if it expires unlanded. The handshake
//! behind it stays the author's own business throughout.

use std::sync::Arc;

use api::l1::{BoundaryError, L1Boundary};
use axum::body::Body;
use axum::http::Request;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use common::l1::client::ActorKey;
use common::l1::handshake::{
    AccountBalance, ApprovalWitness, BurnSettlement, BurnTicket, EpochPackage, Micro, Proposal,
};
use common::l1::identifier::ActId;
use common::l1::proposal::{SealedAct, Submission};
use common::l1::wire;
use http_body_util::BodyExt;
use l1_standin::StandIn;
use postgres_store::PgPool;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

mod rig;
use rig::{MEMBER_PASSWORD, TestMailer};

/// Far enough past every prepared epoch that one sweep collects the lot.
const FAR_FUTURE_EPOCH: i64 = 1_000;
const GC: i64 = 8;

struct Rig {
    app: axum::Router,
    pool: PgPool,
    standin: StandIn,
}

/// One write past its pre-commitment: the staged handle, the exact
/// signed proposal, and the act the host sealed over it.
struct Signed {
    id: String,
    pre: common::l1::proposal::PreSigned,
    act: common::l1::proposal::SealedAct,
}

impl Rig {
    async fn new(pool: PgPool) -> Self {
        let mailer = Arc::new(TestMailer::default());
        let (app, standin) = rig::connect_info_app_with_standin(
            pool.clone(),
            mailer,
            api::ratelimit::RateLimitConfig::unlimited(),
        );
        Self { app, pool, standin }
    }

    async fn gql_raw(&self, token: Option<&str>, query: &str, variables: Value) -> Value {
        let mut builder = Request::builder()
            .method("POST")
            .uri("/graphql")
            .header("content-type", "application/json");
        if let Some(token) = token {
            builder = builder.header("authorization", format!("Bearer {token}"));
        }
        let body = json!({ "query": query, "variables": variables }).to_string();
        let response = self
            .app
            .clone()
            .oneshot(builder.body(Body::from(body)).expect("request"))
            .await
            .expect("response");
        let bytes = response
            .into_body()
            .collect()
            .await
            .expect("body")
            .to_bytes();
        serde_json::from_slice(&bytes).unwrap_or_else(|e| {
            panic!(
                "non-JSON response ({e}): {}",
                String::from_utf8_lossy(&bytes)
            )
        })
    }

    async fn gql(&self, token: Option<&str>, query: &str, variables: Value) -> Value {
        let json = self.gql_raw(token, query, variables).await;
        assert!(
            json.get("errors").is_none(),
            "unexpected transport errors: {json}"
        );
        json["data"].clone()
    }

    async fn seed_member(&self, handle: &str, email: &str) -> (Uuid, ActorKey) {
        let key = ActorKey::generate();
        let id = Uuid::new_v4();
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

    async fn log_in(&self, email: &str) -> String {
        let login = self
            .gql(
                None,
                r#"mutation($input: LogInInput!) {
                     logIn(input: $input) { auth { accessToken } userErrors { code } }
                   }"#,
                json!({ "input": { "email": email, "password": MEMBER_PASSWORD }}),
            )
            .await;
        login["logIn"]["auth"]["accessToken"]
            .as_str()
            .expect("session")
            .to_string()
    }

    async fn close_and_ingest(&self) {
        self.standin.close_epoch().await.expect("closes");
        let outcome = api::ingest::ingest_pending(
            &api::l1::StandInBoundary(self.standin.clone()),
            &self.pool,
            GC,
        )
        .await
        .expect("ingests");
        assert!(
            outcome.promotion_failures.is_empty(),
            "confirm-side promotion failed: {:?}",
            outcome.promotion_failures
        );
    }

    /// The pre-commitment leg alone — the anchor the canon names. The
    /// write stops mid-handshake, which is exactly the state pending
    /// content is read in. The signed parts come back so the same write
    /// can be driven on to landing later: the device's nonce is fresh per
    /// signature, so re-signing a sealed write is a replay mismatch.
    async fn pre_sign(&self, token: &str, key: &ActorKey, writes: &Value) -> Vec<Signed> {
        let mut signed = Vec::new();
        for write in writes.as_array().expect("writes") {
            let id = write["id"].as_str().expect("id").to_string();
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
                    json!({ "input": { "proposals": [{
                        "stagedWriteId": id,
                        "signature": B64.encode(pre.pre_commitment_blob().encode()),
                    }]}}),
                )
                .await;
            let act = common::l1::proposal::SealedAct::decode(
                &B64.decode(
                    sealed["submitProposals"]["stagedWrites"][0]["verifiedAct"]
                        .as_str()
                        .unwrap_or_else(|| panic!("seal refused: {sealed}")),
                )
                .expect("b64"),
            )
            .expect("decodes");
            signed.push(Signed { id, pre, act });
        }
        signed
    }

    /// Submits one raw pre-commitment blob for a staged write — the leg
    /// the rig's `pre_sign` drives with a good signature, exposed so a
    /// test can drive it with a refused one.
    async fn submit_pre_commitment(&self, token: &str, staged_id: &str, blob: &[u8]) -> Value {
        self.gql(
            Some(token),
            "mutation($input: SubmitProposalsInput!) {
               submitProposals(input: $input) {
                 stagedWrites { id } userErrors { code message }
               }
             }",
            json!({ "input": { "proposals": [{
                "stagedWriteId": staged_id,
                "signature": B64.encode(blob),
            }]}}),
        )
        .await
    }

    /// Approval, epoch close and ingestion — the rest of the path, from
    /// already pre-signed writes, so the content lands.
    async fn approve_and_close(&self, token: &str, key: &ActorKey, signed: &[Signed]) {
        self.approve(token, key, signed).await;
        self.close_and_ingest().await;
    }

    /// The approval leg alone — the act becomes orderable, but nothing
    /// has landed until an epoch closes over it.
    async fn approve(&self, token: &str, key: &ActorKey, signed: &[Signed]) {
        let host_key = self.standin.host_public_key().await.expect("host key");
        for write in signed {
            let witness = write
                .pre
                .approve(key, &write.act, &host_key)
                .expect("approves");
            let approved = self
                .gql(
                    Some(token),
                    "mutation($input: ApproveActsInput!) {
                   approveActs(input: $input) {
                     stagedWrites { state } userErrors { code message }
                   }
                 }",
                    json!({ "input": { "approvals": [{
                        "stagedWriteId": write.id,
                        "signature": B64.encode(witness.approval_signature),
                    }]}}),
                )
                .await;
            assert_eq!(
                approved["approveActs"]["userErrors"]
                    .as_array()
                    .expect("array"),
                &Vec::<Value>::new(),
                "approval refused: {approved}"
            );
        }
    }

    /// Pre-commitment, approval, epoch close and ingestion — the whole
    /// path, so the content lands.
    async fn land(&self, token: &str, key: &ActorKey, writes: &Value) {
        let signed = self.pre_sign(token, key, writes).await;
        self.approve_and_close(token, key, &signed).await;
    }

    /// Prepares a post and stops at the pre-commitment: pending content.
    async fn pending_post(
        &self,
        token: &str,
        key: &ActorKey,
        title: &str,
        body: &str,
    ) -> (String, String) {
        let prepared = self.prepare_post(token, title, body).await;
        let node = prepared["preparePost"]["node"]
            .as_str()
            .expect("node")
            .to_string();
        let staged = self
            .pre_sign(token, key, &prepared["preparePost"]["writes"])
            .await;
        (node, staged[0].id.clone())
    }

    /// A pending post whose signed write the test keeps, to land it later
    /// — plus the act that mints it, the dependency a gesture on it owes.
    async fn pending_post_held(
        &self,
        token: &str,
        key: &ActorKey,
        title: &str,
    ) -> (String, ActId, Vec<Signed>) {
        let prepared = self.prepare_post(token, title, "body").await;
        let writes = &prepared["preparePost"]["writes"];
        let mint = proposals(writes)[0].body.act_id();
        let signed = self.pre_sign(token, key, writes).await;
        let node = prepared["preparePost"]["node"]
            .as_str()
            .expect("node")
            .to_string();
        (node, mint, signed)
    }

    async fn staged_state(&self, token: &str, id: &str) -> Value {
        self.gql(
            Some(token),
            r#"query($id: UUID!) { stagedWrite(id: $id) { state } }"#,
            json!({ "id": id }),
        )
        .await["stagedWrite"]["state"]
            .clone()
    }

    /// Prepares a post and drives it all the way to landed.
    async fn landed_post(&self, token: &str, key: &ActorKey, title: &str, body: &str) -> String {
        let prepared = self.prepare_post(token, title, body).await;
        let node = prepared["preparePost"]["node"]
            .as_str()
            .expect("node")
            .to_string();
        self.land(token, key, &prepared["preparePost"]["writes"])
            .await;
        node
    }

    async fn prepare_post(&self, token: &str, title: &str, body: &str) -> Value {
        let prepared = self
            .gql(
                Some(token),
                PREPARE_POST,
                json!({ "input": {
                    "title": title,
                    "content": body,
                    "license": { "attribution": 1.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                }}),
            )
            .await;
        assert_eq!(
            prepared["preparePost"]["userErrors"]
                .as_array()
                .expect("array"),
            &Vec::<Value>::new(),
            "prepare refused: {prepared}"
        );
        prepared
    }

    /// One GC sweep past every prepared epoch — every unlanded write
    /// expires, and its pending content goes with it.
    async fn expire_everything(&self) {
        postgres_store::staged::expire_due(&self.pool, FAR_FUTURE_EPOCH, GC)
            .await
            .expect("expires");
    }

    async fn listed(&self, token: Option<&str>, args: &str) -> Vec<Value> {
        let listing = self
            .gql(
                token,
                &format!(
                    r#"{{ posts({args}) {{ edges {{ cursor node {{
                         id title {{ value }} content {{ value }}
                         author {{ handle }} createdAt
                         landing {{ state epoch }}
                       }} }} }} }}"#
                ),
                json!({}),
            )
            .await;
        listing["posts"]["edges"].as_array().expect("edges").clone()
    }

    /// The profile chronicle: one author's records, newest-first. The
    /// connection takes no `includePending` — the record set has no
    /// pending namespace to opt out of.
    async fn chronicle(&self, author: &Uuid) -> Vec<Value> {
        let listing = self
            .gql(None, CHRONICLE, json!({ "a": author.to_string() }))
            .await;
        listing["records"]["edges"]
            .as_array()
            .expect("edges")
            .clone()
    }

    /// Every record on one node — the same chronicle, filtered to a
    /// target.
    async fn records_on(&self, target: &str) -> Vec<Value> {
        let listing = self
            .gql(
                None,
                r#"query($t: UUID!) {
                     records(target: $t, first: 10) { edges { node { id } } }
                   }"#,
                json!({ "t": target }),
            )
            .await;
        listing["records"]["edges"]
            .as_array()
            .expect("edges")
            .clone()
    }
}

/// The proposals a prepare handed back, decoded as the device decodes them.
fn proposals(writes: &Value) -> Vec<Proposal> {
    writes
        .as_array()
        .expect("writes array")
        .iter()
        .map(|w| {
            wire::decode_proposal(
                &B64.decode(w["canonicalProposal"].as_str().expect("proposal"))
                    .expect("b64"),
            )
            .expect("decodes")
        })
        .collect()
}

const CHRONICLE: &str = r#"query($a: UUID!) {
  records(author: $a, first: 10) {
    edges { node {
      id family landingEpoch
      target { id landing { state epoch } ... on Post { title { value } } }
    } }
  }
}"#;

const PREPARE_POST: &str = r#"mutation($input: PreparePostInput!) {
  preparePost(input: $input) {
    node
    writes { id canonicalProposal }
    userErrors { code message field }
  }
}"#;

const PREPARE_COMMENT: &str = r#"mutation($input: PrepareCommentInput!) {
  prepareComment(input: $input) {
    node
    writes { id canonicalProposal }
    userErrors { code message field }
  }
}"#;

const PREPARE_REFERENCE: &str = r#"mutation($input: PrepareReferenceInput!) {
  prepareReference(input: $input) {
    writes { id canonicalProposal }
    userErrors { code message field }
  }
}"#;

const PREPARE_POST_EDIT: &str = r#"mutation($input: PreparePostEditInput!) {
  preparePostEdit(input: $input) {
    node
    writes { id canonicalProposal }
    userErrors { code message field }
  }
}"#;

/// Anonymously — no session at all — the listing serves pending content
/// whole, marked pending and with no epoch, because a pending write has
/// no causal key. The typed reads agree. The chronicle holds only ordered
/// fact, so for a node whose record has not landed it is well-formed and
/// empty: not an actor match, and not an error.
///
/// Pending content serves whole to every viewer, marked pending and without an epoch, while the chronicle stays well-formed and empty for it.
/// ´claim:pending:pending-content-reads-to-everyone´
#[sqlx::test(migrations = "../../migrations")]
async fn pending_content_reads_in_full_to_every_viewer(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (post_id, _) = rig
        .pending_post(&token, &key, "Still settling", "Signed, not yet ordered.")
        .await;

    let edges = rig.listed(None, "first: 10").await;
    assert_eq!(edges.len(), 1, "the pending post is in the listing");
    let node = &edges[0]["node"];
    assert_eq!(node["id"], post_id);
    assert_eq!(node["title"]["value"], "Still settling");
    assert_eq!(node["content"]["value"], "Signed, not yet ordered.");
    assert_eq!(node["author"]["handle"], "author");
    assert_eq!(node["landing"]["state"], "PENDING");
    assert!(
        node["landing"]["epoch"].is_null(),
        "a pending node has no epoch: {node}"
    );

    let single = rig
        .gql(
            None,
            r#"query($id: UUID!) {
                 post(id: $id) { id landing { state epoch } }
                 node(id: $id) { __typename id landing { state } }
               }"#,
            json!({ "id": post_id }),
        )
        .await;
    assert_eq!(single["post"]["landing"]["state"], "PENDING");
    assert_eq!(single["node"]["__typename"], "Post");
    assert_eq!(single["node"]["landing"]["state"], "PENDING");

    let records = rig
        .gql(
            None,
            r#"query($t: UUID!) { records(target: $t, first: 10) { edges { node { id } } } }"#,
            json!({ "t": post_id }),
        )
        .await;
    assert_eq!(
        records["records"]["edges"].as_array().expect("edges").len(),
        0
    );
}

/// The content is public; the handshake handle is not. Nothing on the
/// content surface carries the staged-write id.
///
/// The content is public and the handshake behind it is not, so nothing on the content surface carries the staged-write handle.
/// ´claim:pending:the-handshake-never-reaches-the-content-surface´
#[sqlx::test(migrations = "../../migrations")]
async fn the_handshake_stays_the_authors_own_business(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    rig.seed_member("stranger", "stranger@example.com").await;
    let stranger = rig.log_in("stranger@example.com").await;
    let (_, staged_id) = rig
        .pending_post(&token, &key, "Public content", "Private ceremony.")
        .await;

    const STAGED: &str = r#"query($id: UUID!) { stagedWrite(id: $id) { id state } }"#;

    let anonymous = rig.gql(None, STAGED, json!({ "id": staged_id })).await;
    assert!(anonymous["stagedWrite"].is_null());
    let other = rig
        .gql(Some(&stranger), STAGED, json!({ "id": staged_id }))
        .await;
    assert!(other["stagedWrite"].is_null());
    let own = rig
        .gql(Some(&token), STAGED, json!({ "id": staged_id }))
        .await;
    assert_eq!(own["stagedWrite"]["id"], staged_id);

    let leak = rig
        .gql_raw(
            None,
            r#"{ posts(first: 1) { edges { node { stagedWriteId } } } }"#,
            json!({}),
        )
        .await;
    assert!(
        leak["errors"][0]["message"]
            .as_str()
            .expect("message")
            .contains("stagedWriteId"),
        "a Post must not expose the staged-write handle: {leak}"
    );
}

/// Landing clears the pending mark and leaves the authoring date where it was.
/// ´claim:pending:landing-clears-the-mark-and-keeps-the-date´
#[sqlx::test(migrations = "../../migrations")]
async fn landing_drops_the_mark_without_moving_the_authoring_date(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let prepared = rig.prepare_post(&token, "Dated at authoring", "body").await;
    let post_id = prepared["preparePost"]["node"].as_str().expect("node");
    let signed = rig
        .pre_sign(&token, &key, &prepared["preparePost"]["writes"])
        .await;

    let pending = rig.listed(None, "first: 10").await;
    let created_at = pending[0]["node"]["createdAt"].clone();
    assert_eq!(pending[0]["node"]["landing"]["state"], "PENDING");

    rig.approve_and_close(&token, &key, &signed).await;

    let landed = rig.listed(None, "first: 10").await;
    assert_eq!(landed.len(), 1, "landing does not duplicate the entry");
    let node = &landed[0]["node"];
    assert_eq!(node["id"], post_id);
    assert_eq!(node["landing"]["state"], "LANDED");
    assert!(
        node["landing"]["epoch"].is_i64(),
        "a landed node carries the graph's clock: {node}"
    );
    assert_eq!(
        node["createdAt"], created_at,
        "the epoch dates the content, it never redates it"
    );
}

/// Expiry takes the content out of every view unmarked, because on the
/// graph nothing ever existed to redact. The author's own staged row
/// stays observable in its terminal state until the reap — that surface
/// is the handshake, not the content.
///
/// Expiry takes content out of every view unmarked, nothing having existed on the graph to redact, while the author's own staged row stays observable until the reap.
/// ´claim:pending:expiry-leaves-no-mark-on-the-graph´
#[sqlx::test(migrations = "../../migrations")]
async fn expired_pending_content_leaves_every_view(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let landed = rig.landed_post(&token, &key, "Survivor", "landed").await;
    let (doomed, staged_id) = rig
        .pending_post(&token, &key, "Never lands", "gone shortly")
        .await;

    assert_eq!(rig.listed(None, "first: 10").await.len(), 2);

    rig.expire_everything().await;

    let edges = rig.listed(None, "first: 10").await;
    assert_eq!(edges.len(), 1, "only the landed post remains: {edges:?}");
    assert_eq!(edges[0]["node"]["id"], landed);

    let gone = rig
        .gql(
            None,
            r#"query($id: UUID!) { post(id: $id) { id } node(id: $id) { id } }"#,
            json!({ "id": doomed }),
        )
        .await;
    assert!(gone["post"].is_null(), "the post row is gone: {gone}");
    assert!(gone["node"].is_null());

    let staged = rig
        .gql(
            Some(&token),
            r#"query($id: UUID!) { stagedWrite(id: $id) { state } }"#,
            json!({ "id": staged_id }),
        )
        .await;
    assert_eq!(staged["stagedWrite"]["state"], "EXPIRED");
}

/// A structurally valid pre-commitment whose signature covers nothing:
/// the relay records it and stages the content, and then the substrate
/// refuses the seal. Nothing that pre-commitment staged is readable — the
/// content was never the author's, because the substrate never took it.
/// The write is back in the device's hands, retryable, and a proper
/// signature re-stages the very same content.
///
/// Content the substrate refused to seal is readable to nobody, the write returning to the device's hands where a proper signature re-stages the very same content.
/// ´claim:pending:a-refused-seal-leaves-nothing-readable´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_seal_leaves_no_readable_pending_content(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let prepared = rig.prepare_post(&token, "Never seals", "body").await;
    let post_id = prepared["preparePost"]["node"].as_str().expect("node");
    let write = &prepared["preparePost"]["writes"][0];
    let staged_id = write["id"].as_str().expect("id");

    let proposal = wire::decode_proposal(
        &B64.decode(write["canonicalProposal"].as_str().expect("proposal"))
            .expect("b64"),
    )
    .expect("decodes");
    let mut forged = common::l1::proposal::PreSigned::sign(&key, proposal).pre_commitment_blob();
    forged.pre_signature[0] ^= 0xff;
    let refused = rig
        .submit_pre_commitment(&token, staged_id, &forged.encode())
        .await;
    assert_eq!(
        refused["submitProposals"]["userErrors"][0]["code"], "SIGNATURE_INVALID",
        "the seal must refuse a forged pre-commitment: {refused}"
    );

    let gone = rig
        .gql(
            None,
            r#"query($id: UUID!) { post(id: $id) { id } node(id: $id) { id } }"#,
            json!({ "id": post_id }),
        )
        .await;
    assert!(
        gone["post"].is_null(),
        "a write that failed to seal publishes nothing: {gone}"
    );
    assert!(gone["node"].is_null());
    assert!(rig.listed(None, "first: 10").await.is_empty());

    let staged = rig
        .gql(
            Some(&token),
            r#"query($id: UUID!) { stagedWrite(id: $id) { state } }"#,
            json!({ "id": staged_id }),
        )
        .await;
    assert_eq!(staged["stagedWrite"]["state"], "AWAITING_PRE_SIGN");

    rig.pre_sign(&token, &key, &prepared["preparePost"]["writes"])
        .await;
    let retried = rig.listed(None, "first: 10").await;
    assert_eq!(retried.len(), 1, "the retry re-stages the content");
    assert_eq!(retried[0]["node"]["id"], post_id);
}

impl Rig {
    /// Asserts a refused `submitProposals` entry left nothing behind: the
    /// write still awaits its pre-signature, no content was staged on
    /// screen, and the stand-in holds no row for the act.
    async fn assert_refused_before_the_host(&self, token: &str, staged_id: &str, post_id: &str) {
        let staged = self
            .gql(
                Some(token),
                r#"query($id: UUID!) { stagedWrite(id: $id) { state } }"#,
                json!({ "id": staged_id }),
            )
            .await;
        assert_eq!(staged["stagedWrite"]["state"], "AWAITING_PRE_SIGN");
        let post = self
            .gql(
                None,
                r#"query($id: UUID!) { post(id: $id) { id } }"#,
                json!({ "id": post_id }),
            )
            .await;
        assert!(post["post"].is_null(), "nothing was staged: {post}");
        let host_rows: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM l1_acts a JOIN staged_writes s ON s.act_id = a.act_id
             WHERE s.id = $1::uuid",
        )
        .bind(staged_id)
        .fetch_one(&self.pool)
        .await
        .expect("counts");
        assert_eq!(host_rows, 0, "nothing reached the host");
    }
}

/// A one-nonce pre-commitment blob — version 1, as a client that predates
/// the two-nonce handshake sends it — is refused as BAD_INPUT, the same
/// terminal refusal as any blob that does not decode: the API reads both
/// nonces from the blob, and a version-1 frame has one. Nothing is
/// recorded or relayed; the same write signed with a version-2 blob seals.
///
/// A version-1 pre-commitment blob is refused as bad input before anything reaches the host.
/// ´claim:pending:a-one-nonce-blob-is-refused-as-bad-input´
#[sqlx::test(migrations = "../../migrations")]
async fn a_one_nonce_blob_is_refused_as_bad_input(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let prepared = rig.prepare_post(&token, "Old client", "body").await;
    let post_id = prepared["preparePost"]["node"].as_str().expect("node");
    let write = &prepared["preparePost"]["writes"][0];
    let staged_id = write["id"].as_str().expect("id");
    let proposal = wire::decode_proposal(
        &B64.decode(write["canonicalProposal"].as_str().expect("proposal"))
            .expect("b64"),
    )
    .expect("decodes");
    let pre = common::l1::proposal::PreSigned::sign(&key, proposal);

    let mut one_nonce = common::l1::encoding::Encoder::new();
    one_nonce
        .array(3)
        .uint(1)
        .bytes(&pre.content_nonce)
        .bytes(&pre.pre_signature);
    let refused = rig
        .submit_pre_commitment(&token, staged_id, &one_nonce.finish())
        .await;
    let error = &refused["submitProposals"]["userErrors"][0];
    assert_eq!(error["code"], "BAD_INPUT", "{refused}");
    assert_eq!(error["message"], "not a pre-commitment blob");
    rig.assert_refused_before_the_host(&token, staged_id, post_id)
        .await;

    let sealed = rig
        .submit_pre_commitment(&token, staged_id, &pre.pre_commitment_blob().encode())
        .await;
    assert_eq!(
        sealed["submitProposals"]["userErrors"],
        json!([]),
        "the version-2 blob seals: {sealed}"
    );
}

/// A content nonce reused across two of one author's writes is refused as
/// BAD_INPUT over the wire, before anything reaches the host — the API
/// carries the pair and checks it (layer1-interface.md §8.2, "Entropy
/// custody") — and the device's re-signature under fresh nonces seals.
///
/// A reused content nonce is refused as bad input over the wire, and the write re-signed under fresh nonces seals.
/// ´claim:pending:a-reused-content-nonce-is-refused-as-bad-input´
#[sqlx::test(migrations = "../../migrations")]
async fn a_reused_content_nonce_is_refused_as_bad_input(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let first = rig.prepare_post(&token, "First", "body").await;
    let used = rig
        .pre_sign(&token, &key, &first["preparePost"]["writes"])
        .await;
    let second = rig.prepare_post(&token, "Second", "body").await;
    let post_id = second["preparePost"]["node"].as_str().expect("node");
    let write = &second["preparePost"]["writes"][0];
    let staged_id = write["id"].as_str().expect("id");
    let proposal = wire::decode_proposal(
        &B64.decode(write["canonicalProposal"].as_str().expect("proposal"))
            .expect("b64"),
    )
    .expect("decodes");
    let reused = common::l1::proposal::PreSigned::sign_with_nonces(
        &key,
        proposal.clone(),
        used[0].pre.content_nonce.clone(),
        vec![0x5a; 32],
    );
    let refused = rig
        .submit_pre_commitment(&token, staged_id, &reused.pre_commitment_blob().encode())
        .await;
    assert_eq!(
        refused["submitProposals"]["userErrors"][0]["code"], "BAD_INPUT",
        "{refused}"
    );
    rig.assert_refused_before_the_host(&token, staged_id, post_id)
        .await;

    let fresh = common::l1::proposal::PreSigned::sign(&key, proposal);
    let sealed = rig
        .submit_pre_commitment(&token, staged_id, &fresh.pre_commitment_blob().encode())
        .await;
    assert_eq!(
        sealed["submitProposals"]["userErrors"],
        json!([]),
        "{sealed}"
    );
}

/// A comment prepared against a pending post whose parent then expires:
/// staging it can never succeed, because the parent it would hang under
/// is gone. The refusal leaves the write where the device can act on it,
/// rather than stranded in `sealing` until GC.
///
/// A staging failure hands the write back to the device to act on rather than stranding it until collection.
/// ´claim:pending:a-staging-failure-hands-the-write-back´
#[sqlx::test(migrations = "../../migrations")]
async fn a_staging_failure_hands_the_write_back_instead_of_wedging_it(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (post_id, post_staged) = rig.pending_post(&token, &key, "host", "b").await;

    let (_, commenter_key) = rig.seed_member("commenter", "commenter@example.com").await;
    let commenter = rig.log_in("commenter@example.com").await;
    let prepared = rig
        .gql(
            Some(&commenter),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": post_id,
                "content": "Orphaned before it was signed.",
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.1,
            }}),
        )
        .await;
    let write = &prepared["prepareComment"]["writes"][0];
    let staged_id = write["id"].as_str().expect("id").to_string();

    postgres_store::staged::expire_one(
        &rig.pool,
        Uuid::parse_str(&post_staged).expect("uuid"),
        FAR_FUTURE_EPOCH,
    )
    .await
    .expect("expires the parent");

    let proposal = wire::decode_proposal(
        &B64.decode(write["canonicalProposal"].as_str().expect("proposal"))
            .expect("b64"),
    )
    .expect("decodes");
    let pre = common::l1::proposal::PreSigned::sign(&commenter_key, proposal);
    let refused = rig
        .submit_pre_commitment(&commenter, &staged_id, &pre.pre_commitment_blob().encode())
        .await;
    assert!(
        !refused["submitProposals"]["userErrors"]
            .as_array()
            .expect("errors")
            .is_empty(),
        "staging a comment with no parent must fail the leg: {refused}"
    );

    let staged = rig
        .gql(
            Some(&commenter),
            r#"query($id: UUID!) { stagedWrite(id: $id) { state } }"#,
            json!({ "id": staged_id }),
        )
        .await;
    assert_eq!(
        staged["stagedWrite"]["state"], "AWAITING_PRE_SIGN",
        "a failed staging must not wedge the write: {staged}"
    );
}

/// Both pending entries sort ahead of the newest landed one, newest
/// authored first among themselves. The cursor namespace carries a walk
/// across that boundary: page one ends inside the pending set and page
/// two crosses into the landed one, while walking backward from the same
/// cursor serves the newer neighbours — the pending set — still
/// newest-first.
///
/// Pending entries lead the listing, newest authored first, and one cursor namespace carries a walk across the boundary into the landed set in both directions.
/// ´claim:pending:one-cursor-namespace-spans-pending-and-landed´
#[sqlx::test(migrations = "../../migrations")]
async fn pending_entries_lead_the_listing_and_page_by_their_own_cursor(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let old = rig.landed_post(&token, &key, "landed-old", "b").await;
    let new = rig.landed_post(&token, &key, "landed-new", "b").await;
    let (pending_first, _) = rig.pending_post(&token, &key, "pending-1", "b").await;
    let (pending_second, _) = rig.pending_post(&token, &key, "pending-2", "b").await;

    let all = rig.listed(None, "first: 10").await;
    let order: Vec<&str> = all
        .iter()
        .map(|e| e["node"]["id"].as_str().expect("id"))
        .collect();
    assert_eq!(
        order,
        vec![
            pending_second.as_str(),
            pending_first.as_str(),
            new.as_str(),
            old.as_str()
        ]
    );

    let page1 = rig.listed(None, "first: 2").await;
    assert_eq!(page1.len(), 2);
    let cursor = page1[1]["cursor"].as_str().expect("cursor");
    let page2 = rig
        .listed(None, &format!("first: 2, after: \"{cursor}\""))
        .await;
    let page2_ids: Vec<&str> = page2
        .iter()
        .map(|e| e["node"]["id"].as_str().expect("id"))
        .collect();
    assert_eq!(page2_ids, vec![new.as_str(), old.as_str()]);

    let back = rig
        .listed(None, &format!("last: 2, before: \"{cursor}\""))
        .await;
    let back_ids: Vec<&str> = back
        .iter()
        .map(|e| e["node"]["id"].as_str().expect("id"))
        .collect();
    assert_eq!(back_ids, vec![pending_second.as_str()]);
}

/// The default is the canon — pending content shows — and the opt-out
/// serves only what has landed.
///
/// The canon is the default view and the settled graph is the opt-out.
/// ´claim:pending:the-canon-is-the-default-view´
#[sqlx::test(migrations = "../../migrations")]
async fn include_pending_false_serves_only_what_landed(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let landed = rig.landed_post(&token, &key, "landed", "b").await;
    rig.pending_post(&token, &key, "pending", "b").await;

    let settled = rig.listed(None, "first: 10, includePending: false").await;
    assert_eq!(settled.len(), 1);
    assert_eq!(settled[0]["node"]["id"], landed);
    assert_eq!(settled[0]["node"]["landing"]["state"], "LANDED");

    assert_eq!(rig.listed(None, "first: 10").await.len(), 2);
}

/// The default view is the canon: the pending edit's text, marked pending
/// on a node whose own record landed (D4). The opt-out is the settled
/// graph — the version that landed, and a landing state that says so. The
/// epoch contract holds there, because nothing on screen is unlanded any
/// more.
///
/// (´claim:pending:the-canon-is-the-default-view´)
#[sqlx::test(migrations = "../../migrations")]
async fn include_pending_false_serves_the_version_that_landed(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post_id = rig.landed_post(&token, &key, "Old title", "Old body").await;

    let edit = rig
        .gql(
            Some(&token),
            PREPARE_POST_EDIT,
            json!({ "input": { "id": post_id, "title": "New title", "content": "Old body" }}),
        )
        .await;
    rig.pre_sign(&token, &key, &edit["preparePostEdit"]["writes"])
        .await;

    let default = rig.listed(None, "first: 10").await;
    assert_eq!(default[0]["node"]["title"]["value"], "New title");
    assert_eq!(default[0]["node"]["landing"]["state"], "PENDING");

    let settled = rig.listed(None, "first: 10, includePending: false").await;
    assert_eq!(settled.len(), 1);
    let node = &settled[0]["node"];
    assert_eq!(node["id"], post_id);
    assert_eq!(
        node["title"]["value"], "Old title",
        "the opt-out must not serve an unlanded edit: {node}"
    );
    assert_eq!(node["landing"]["state"], "LANDED");
    assert!(
        node["landing"]["epoch"].is_i64(),
        "a LANDED node carries its epoch: {node}"
    );
}

/// The record set carries no pending namespace — a record is in the
/// chronicle exactly when it is ordered fact — so the listing needs no
/// opt-out to serve the settled graph, and a signed-but-unordered Publish
/// is simply not there. The pending node's own chronicle is well-formed
/// and empty; landing is what puts a record in it.
///
/// A record is in the chronicle exactly when it is ordered fact, so the record set needs no opt-out to serve the settled graph.
/// ´claim:pending:the-chronicle-holds-only-ordered-fact´
#[sqlx::test(migrations = "../../migrations")]
async fn the_chronicle_omits_a_pending_record_until_it_lands(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let landed = rig.landed_post(&token, &key, "Landed", "b").await;

    let prepared = rig.prepare_post(&token, "Pending", "b").await;
    let pending = prepared["preparePost"]["node"]
        .as_str()
        .expect("node")
        .to_string();
    let signed = rig
        .pre_sign(&token, &key, &prepared["preparePost"]["writes"])
        .await;

    let edges = rig.chronicle(&author).await;
    assert_eq!(edges.len(), 1, "only ordered fact is listed: {edges:#?}");
    assert_eq!(edges[0]["node"]["family"], "PUBLISH");
    assert_eq!(edges[0]["node"]["target"]["id"], landed.as_str());
    assert!(
        edges[0]["node"]["landingEpoch"].is_i64(),
        "a chronicle row always carries its landing epoch: {edges:#?}"
    );

    assert!(
        rig.records_on(&pending).await.is_empty(),
        "a pending node has no record yet"
    );

    rig.approve_and_close(&token, &key, &signed).await;
    let edges = rig.chronicle(&author).await;
    assert_eq!(edges.len(), 2);
    let targets: Vec<&str> = edges
        .iter()
        .map(|e| e["node"]["target"]["id"].as_str().expect("id"))
        .collect();
    assert!(targets.contains(&pending.as_str()), "{targets:?}");
    assert_eq!(rig.records_on(&pending).await.len(), 1);
}

/// With the edit signed but unordered, the chronicle still holds only the
/// one Publish that landed, at its own landing epoch. A row does point at
/// the node, and a node read is always current, so the target carries the
/// pending edit's text marked PENDING: the chronicle's landed-only
/// guarantee is over which records exist, not over which version the node
/// they name serves. Landing the edit is what adds the edit's own row.
///
/// The chronicle's landed-only guarantee is over which records exist, never over which version the node they name serves.
/// ´claim:pending:the-guarantee-is-over-records-not-versions´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unlanded_edit_adds_no_chronicle_row(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post_id = rig.landed_post(&token, &key, "Old title", "Old body").await;

    let edit = rig
        .gql(
            Some(&token),
            PREPARE_POST_EDIT,
            json!({ "input": { "id": post_id, "title": "New title", "content": "Old body" }}),
        )
        .await;
    let signed = rig
        .pre_sign(&token, &key, &edit["preparePostEdit"]["writes"])
        .await;

    let edges = rig.chronicle(&author).await;
    assert_eq!(edges.len(), 1, "the unlanded edit is not fact: {edges:#?}");
    let row = &edges[0]["node"];
    assert_eq!(row["family"], "PUBLISH");
    assert!(row["landingEpoch"].is_i64());

    assert_eq!(row["target"]["id"], post_id.as_str());
    assert_eq!(row["target"]["title"]["value"], "New title");
    assert_eq!(row["target"]["landing"]["state"], "PENDING");

    rig.approve_and_close(&token, &key, &signed).await;
    let edges = rig.chronicle(&author).await;
    assert_eq!(edges.len(), 2, "the landed edit is its own record");
    assert_eq!(edges[0]["node"]["target"]["landing"]["state"], "LANDED");
}

/// A person's chronicle as the Everything view reads it, by an anonymous
/// reader.
const PROFILE_CHRONICLE: &str = r#"query($id: UUID!, $p: Boolean!) {
  user(id: $id) {
    chronicle(first: 10, includePending: $p) {
      edges { cursor node {
        __typename
        ... on Record { family act target { id } }
        ... on Post { id landing { state } title { value } }
        ... on Comment { id landing { state } content { value } }
      } }
    }
  }
}"#;

impl Rig {
    async fn profile_chronicle(&self, author: &Uuid, include_pending: bool) -> Vec<Value> {
        let read = self
            .gql(
                None,
                PROFILE_CHRONICLE,
                json!({ "id": author.to_string(), "p": include_pending }),
            )
            .await;
        read["user"]["chronicle"]["edges"]
            .as_array()
            .expect("edges")
            .clone()
    }
}

/// One entry as the test names it: its typename and the id it carries —
/// a record by its target, a settling post or comment by its own.
fn entry(edge: &Value) -> (String, String) {
    let node = &edge["node"];
    let kind = node["__typename"].as_str().expect("typename").to_string();
    let id = match kind.as_str() {
        "Record" => node["target"]["id"].as_str(),
        _ => node["id"].as_str(),
    };
    (kind, id.expect("id").to_string())
}

/// A person's chronicle leads with the post and the comment they signed
/// that are still settling, newest signed first, each wearing PENDING,
/// to every reader — the signed-but-unordered citation beside them is
/// not there, because only posts and comments list while they settle.
/// The settled read and the record set (`records`, today's Everything
/// read) serve the landed record alone. Landed, the post stands once,
/// as its minting record.
///
/// A person's chronicle leads with their settling posts and comments, wearing PENDING, to every reader; every other act lists once it has landed.
/// ´claim:pending:the-chronicle-lists-settling-posts-and-comments´
#[sqlx::test(migrations = "../../migrations")]
async fn the_chronicle_lists_settling_posts_and_comments(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (_, other_key) = rig.seed_member("other", "other@example.com").await;
    let other = rig.log_in("other@example.com").await;
    let host = rig.landed_post(&token, &key, "Host", "b").await;
    let cited = rig.landed_post(&other, &other_key, "Cited", "b").await;

    let (post, _, held) = rig.pending_post_held(&token, &key, "Settling").await;
    let comment = rig
        .gql(
            Some(&token),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": host,
                "content": "Settling too.",
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.1,
            }}),
        )
        .await;
    let comment_id = comment["prepareComment"]["node"]
        .as_str()
        .expect("node")
        .to_string();
    rig.pre_sign(&token, &key, &comment["prepareComment"]["writes"])
        .await;
    let citation = rig
        .gql(
            Some(&token),
            PREPARE_REFERENCE,
            json!({ "input": {
                "artifact": host, "target": cited, "relevance": 0.1, "support": 0.1,
            }}),
        )
        .await;
    rig.pre_sign(&token, &key, &citation["prepareReference"]["writes"])
        .await;

    let edges = rig.profile_chronicle(&author, true).await;
    assert_eq!(
        edges.iter().map(entry).collect::<Vec<_>>(),
        vec![
            ("Comment".to_string(), comment_id.clone()),
            ("Post".to_string(), post.clone()),
            ("Record".to_string(), host.clone()),
        ],
        "{edges:#?}"
    );
    assert_eq!(edges[0]["node"]["landing"]["state"], "PENDING");
    assert_eq!(edges[0]["node"]["content"]["value"], "Settling too.");
    assert_eq!(edges[1]["node"]["landing"]["state"], "PENDING");
    assert_eq!(edges[1]["node"]["title"]["value"], "Settling");
    assert_eq!(edges[2]["node"]["act"], "GENESIS");

    let settled = rig.profile_chronicle(&author, false).await;
    assert_eq!(
        settled.iter().map(entry).collect::<Vec<_>>(),
        vec![("Record".to_string(), host.clone())]
    );
    assert_eq!(
        rig.chronicle(&author).await.len(),
        1,
        "the record set still lists only ordered fact"
    );

    rig.approve_and_close(&token, &key, &held).await;
    let edges = rig.profile_chronicle(&author, true).await;
    assert_eq!(
        edges.iter().map(entry).collect::<Vec<_>>(),
        vec![
            ("Comment".to_string(), comment_id),
            ("Record".to_string(), post),
            ("Record".to_string(), host),
        ],
        "the landed post stands once, as its record: {edges:#?}"
    );
    assert_eq!(edges[1]["node"]["family"], "PUBLISH");
    assert_eq!(edges[1]["node"]["act"], "GENESIS");
}

/// (´claim:pending:pending-content-reads-to-everyone´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_pending_comment_reads_in_its_thread(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post_id = rig.landed_post(&token, &key, "host", "b").await;

    let (_, commenter_key) = rig.seed_member("commenter", "commenter@example.com").await;
    let commenter = rig.log_in("commenter@example.com").await;
    let prepared = rig
        .gql(
            Some(&commenter),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": post_id,
                "content": "Settling too.",
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.1,
            }}),
        )
        .await;
    let comment_id = prepared["prepareComment"]["node"].as_str().expect("node");
    rig.pre_sign(
        &commenter,
        &commenter_key,
        &prepared["prepareComment"]["writes"],
    )
    .await;

    let thread = rig
        .gql(
            None,
            r#"query($id: UUID!) { post(id: $id) {
                 comments(first: 10) { totalCount edges { node {
                   id content { value } author { handle } landing { state epoch }
                 } } }
                 settled: comments(first: 10, includePending: false) {
                   totalCount edges { node { id } }
                 }
               } }"#,
            json!({ "id": post_id }),
        )
        .await;
    let edges = thread["post"]["comments"]["edges"]
        .as_array()
        .expect("edges");
    assert_eq!(edges.len(), 1);
    assert_eq!(edges[0]["node"]["id"], comment_id);
    assert_eq!(edges[0]["node"]["content"]["value"], "Settling too.");
    assert_eq!(edges[0]["node"]["author"]["handle"], "commenter");
    assert_eq!(edges[0]["node"]["landing"]["state"], "PENDING");
    assert!(edges[0]["node"]["landing"]["epoch"].is_null());
    assert_eq!(thread["post"]["comments"]["totalCount"], 1);
    assert_eq!(
        thread["post"]["settled"]["edges"]
            .as_array()
            .expect("edges")
            .len(),
        0,
        "the opt-out reaches the thread read too"
    );
    assert_eq!(
        thread["post"]["settled"]["totalCount"], 0,
        "the count answers under the same opt-out its edges did"
    );
}

/// An edit is a record, and a prepared record is its author's content
/// from the moment they sign it: the new title is on screen at once, the
/// node reads pending, and the body reads as the snapshot has it. The
/// node keeps its landing position — an edit never moves it.
///
/// A signed edit is its author's content from that moment: the new text is on screen marked pending, and the node keeps its landing position.
/// ´claim:pending:a-signed-edit-shows-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pending_edit_shows_its_new_text_marked_pending(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post_id = rig.landed_post(&token, &key, "Old title", "Old body").await;

    let edit = rig
        .gql(
            Some(&token),
            PREPARE_POST_EDIT,
            json!({ "input": { "id": post_id, "title": "New title", "content": "Old body" }}),
        )
        .await;
    assert_eq!(
        edit["preparePostEdit"]["userErrors"]
            .as_array()
            .expect("array"),
        &Vec::<Value>::new(),
        "prepare refused: {edit}"
    );
    let signed = rig
        .pre_sign(&token, &key, &edit["preparePostEdit"]["writes"])
        .await;

    const READ: &str = r#"query($id: UUID!) { post(id: $id) {
         title { value } content { value } landing { state epoch }
       } }"#;

    let pending = rig.gql(None, READ, json!({ "id": post_id })).await;
    assert_eq!(pending["post"]["title"]["value"], "New title");
    assert_eq!(pending["post"]["content"]["value"], "Old body");
    assert_eq!(pending["post"]["landing"]["state"], "PENDING");
    assert!(pending["post"]["landing"]["epoch"].is_null());

    let listing = rig.listed(None, "first: 10").await;
    assert_eq!(listing.len(), 1);
    assert_eq!(listing[0]["node"]["id"], post_id);

    rig.approve_and_close(&token, &key, &signed).await;

    let landed = rig.gql(None, READ, json!({ "id": post_id })).await;
    assert_eq!(landed["post"]["title"]["value"], "New title");
    assert_eq!(landed["post"]["landing"]["state"], "LANDED");
    assert!(landed["post"]["landing"]["epoch"].is_i64());
}

/// The act is approved — orderable, but not yet ordered — and its write is
/// expired in that window, as a collection that ignored the approval would
/// have: the content leaves every view while the staged row stays behind,
/// unreaped. Then the epoch closes over the act after all. The mirror
/// governs, so the content comes back, this time with its real landing
/// order.
///
/// The mirror governs, so an act ordered after its write expired but before the reap brings the content back at its real landing order.
/// ´claim:pending:a-late-landing-still-promotes´
#[sqlx::test(migrations = "../../migrations")]
async fn a_record_landing_after_expiry_but_before_the_reap_still_promotes(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let prepared = rig
        .prepare_post(&token, "Late lander", "slow to order")
        .await;
    let post_id = prepared["preparePost"]["node"].as_str().expect("node");
    let signed = rig
        .pre_sign(&token, &key, &prepared["preparePost"]["writes"])
        .await;

    rig.approve(&token, &key, &signed).await;

    rig.expire_regardless_of_sends().await;
    assert!(
        rig.listed(None, "first: 10").await.is_empty(),
        "expiry takes the content off screen"
    );

    rig.close_and_ingest().await;

    let edges = rig.listed(None, "first: 10").await;
    assert_eq!(edges.len(), 1, "the late landing promotes: {edges:?}");
    let node = &edges[0]["node"];
    assert_eq!(node["id"], post_id);
    assert_eq!(node["title"]["value"], "Late lander");
    assert_eq!(node["content"]["value"], "slow to order");
    assert_eq!(node["landing"]["state"], "LANDED");
    assert!(
        node["landing"]["epoch"].is_i64(),
        "the rebuilt rows carry the record's own landing order: {node}"
    );
}

/// The same late landing, past the reap. The act is approved, so the reap
/// moved its content pair into carriage and kept the row as the act's
/// structure. The record lands marked, and its post comes back whole, at
/// its real landing order.
///
/// An approved act ordered after the reap lands marked and whole, its display rows rebuilt from custody.
/// ´claim:pending:a-landing-past-the-reap-lands-whole´
#[sqlx::test(migrations = "../../migrations")]
async fn a_record_landing_after_the_reap_lands_whole_from_custody(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (post_id, act_id) = rig.approved_then_reaped(&token, &key).await;
    assert_eq!(rig.carriage_state(&act_id).await.as_deref(), Some("full"));

    rig.close_and_ingest().await;

    assert!(rig.payload_marked(&act_id).await, "the record reads marked");
    let edges = rig.listed(None, "first: 10").await;
    assert_eq!(
        edges.len(),
        1,
        "the landing past the reap promotes: {edges:?}"
    );
    let node = &edges[0]["node"];
    assert_eq!(node["id"], post_id);
    assert_eq!(node["title"]["value"], "Late lander");
    assert_eq!(node["content"]["value"], "slow to order");
    assert_eq!(node["landing"]["state"], "LANDED");
    assert!(node["landing"]["epoch"].is_i64(), "{node}");
}

/// A redaction reaches a pair the reap moved into carriage before any
/// record landed: the unit is archived with the witness the structural row
/// kept, and the carriage row is reduced. The record that lands later
/// reads marked and reduced, and no display row comes back.
///
/// A redaction reduces a custodied pair whose record has not landed, and the later landing reads reduced.
/// ´claim:pending:a-redaction-reduces-a-custodied-pair´
#[sqlx::test(migrations = "../../migrations")]
async fn a_redaction_reduces_a_custodied_pair_before_its_record_lands(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor_id, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (_, act_id) = rig.approved_then_reaped(&token, &key).await;

    let done = api::redaction::redact_act(
        &rig.pool,
        &api::redaction::Redaction {
            actor_id,
            act_id: &act_id,
            reason: "custody test",
            redacted_by: &actor_id.to_string(),
        },
    )
    .await
    .expect("redacts");
    assert!(done.reduced, "{done:?}");
    assert!(done.archived.is_some(), "archived with the kept witness");
    assert_eq!(
        rig.carriage_state(&act_id).await.as_deref(),
        Some("reduced")
    );

    rig.close_and_ingest().await;

    assert!(rig.payload_marked(&act_id).await, "the record reads marked");
    assert_eq!(
        rig.carriage_state(&act_id).await.as_deref(),
        Some("reduced")
    );
    assert!(
        rig.listed(None, "first: 10").await.is_empty(),
        "nothing the redaction removed comes back"
    );
}

/// The custody move and a redaction of the same act meet: the redaction
/// reads no carriage row, then waits on the staged row the GC holds, and
/// the GC moves the pair into carriage and commits. The redaction still
/// archives the unit and reduces the carriage row the move wrote.
///
/// A redaction that waited on the GC's custody move archives and reduces the pair the move wrote.
/// ´claim:pending:a-redaction-behind-the-custody-move-finds-the-pair´
#[sqlx::test(migrations = "../../migrations")]
async fn a_redaction_waiting_on_the_custody_move_archives_and_reduces_it(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor_id, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (_, act_id) = rig.approved_then_expired(&token, &key).await;

    let mut gc = rig.pool.begin().await.expect("tx");
    sqlx::query("SELECT 1 FROM staged_writes WHERE act_id = $1 FOR UPDATE")
        .bind(&act_id)
        .execute(&mut *gc)
        .await
        .expect("locks the staged row");
    let pool = rig.pool.clone();
    let act = act_id.clone();
    let redaction = tokio::spawn(async move {
        let by = actor_id.to_string();
        api::redaction::redact_act(
            &pool,
            &api::redaction::Redaction {
                actor_id,
                act_id: &act,
                reason: "custody race",
                redacted_by: &by,
            },
        )
        .await
    });
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    assert!(
        !redaction.is_finished(),
        "the redaction waits on the staged row"
    );
    postgres_store::staged::reap_expired_in(&mut gc, FAR_FUTURE_EPOCH + GC, GC)
        .await
        .expect("reaps");
    gc.commit().await.expect("commits");

    let done = redaction.await.expect("joins").expect("redacts");
    assert!(
        done.archived.is_some(),
        "the moved pair is archived: {done:?}"
    );
    assert!(done.reduced, "{done:?}");
    assert_eq!(
        rig.carriage_state(&act_id).await.as_deref(),
        Some("reduced")
    );
}

/// A host whose answer to an approval is lost in transit: it answers every
/// approval with a transport failure, after taking it (`takes`) or without
/// ever seeing it. Everything else is the stand-in's.
struct LostAnswer {
    inner: api::l1::StandInBoundary,
    takes: bool,
}

impl L1Boundary for LostAnswer {
    async fn seal(&self, submission: Submission) -> Result<SealedAct, BoundaryError> {
        self.inner.seal(submission).await
    }

    async fn approve(&self, witness: ApprovalWitness) -> Result<(), BoundaryError> {
        if self.takes {
            self.inner.approve(witness).await?;
        }
        Err(BoundaryError::Substrate("timed out".into()))
    }

    async fn epochs_since(&self, after: i64) -> Result<Vec<EpochPackage>, BoundaryError> {
        self.inner.epochs_since(after).await
    }

    async fn balance(&self, address: &str) -> Result<AccountBalance, BoundaryError> {
        self.inner.balance(address).await
    }

    async fn host_public_key(&self) -> Result<Vec<u8>, BoundaryError> {
        self.inner.host_public_key().await
    }

    async fn current_theta(&self) -> Result<Micro, BoundaryError> {
        self.inner.current_theta().await
    }

    async fn max_payload_bytes(&self) -> Result<usize, BoundaryError> {
        self.inner.max_payload_bytes().await
    }

    async fn request_admission_burn(
        &self,
        address: &str,
        amount_micro: i64,
        key: Uuid,
    ) -> Result<BurnTicket, BoundaryError> {
        self.inner
            .request_admission_burn(address, amount_micro, key)
            .await
    }

    async fn burn_settlement(&self, ticket: &BurnTicket) -> Result<BurnSettlement, BoundaryError> {
        self.inner.burn_settlement(ticket).await
    }

    async fn drop_carriage(&self, act_ids: &[String]) -> Result<u64, BoundaryError> {
        self.inner.drop_carriage(act_ids).await
    }
}

/// The crash window of the approval relay, end to end: the host takes the
/// approval and its answer is lost, so the server never records it. The
/// send it marked before the call stands, so when such a write is expired
/// all the same the reap keeps custody, and the act ordered after the reap
/// lands whole.
///
/// An approval the host took but whose answer was lost keeps custody at the reap, and its act lands whole.
/// ´claim:pending:a-lost-approval-answer-keeps-custody´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approval_whose_answer_was_lost_keeps_custody_and_lands_whole(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (post_id, act_id) = rig.approved_over(&token, &key, true, true).await;
    assert_eq!(
        rig.approval_marks(&act_id).await,
        (false, 1),
        "no approval recorded, the send's mark stands"
    );

    rig.expire_regardless_of_sends().await;
    rig.reap().await;
    assert_eq!(rig.carriage_state(&act_id).await.as_deref(), Some("full"));
    rig.close_and_ingest().await;

    assert!(rig.payload_marked(&act_id).await, "the record reads marked");
    let edges = rig.listed(None, "first: 10").await;
    assert_eq!(edges.len(), 1, "the act lands whole: {edges:?}");
    assert_eq!(edges[0]["node"]["id"], post_id);
    assert_eq!(edges[0]["node"]["content"]["value"], "slow to order");
    assert_eq!(edges[0]["node"]["landing"]["state"], "LANDED");
}

/// An approval whose outcome is unknown keeps its mark even when the host
/// never received it: the relay cannot tell the two apart, so the reap
/// keeps such a write when it was expired all the same. A wrong keep is
/// one hidden row; a wrong delete would lose a published act's content.
///
/// An approval send whose outcome is unknown keeps its mark, and the reap keeps the write.
/// ´claim:pending:an-unknown-approval-outcome-keeps-the-mark´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approval_with_an_unknown_outcome_keeps_its_mark(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (_, act_id) = rig.approved_over(&token, &key, false, true).await;
    assert_eq!(rig.approval_marks(&act_id).await, (false, 1));

    rig.expire_regardless_of_sends().await;
    rig.reap().await;
    assert_eq!(rig.carriage_state(&act_id).await.as_deref(), Some("full"));
    assert!(rig.staged_row_kept(&act_id).await, "the row is kept");
}

/// A definite refusal takes the send's mark back: the host refused a
/// witness that does not verify, so nothing is left it could order, and
/// the reap deletes the write with no carriage row.
///
/// A definitely refused approval leaves no mark, and the reap deletes the write.
/// ´claim:pending:a-refused-approval-is-deleted-at-the-reap´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_approval_takes_its_mark_back_and_the_reap_deletes_the_write(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (_, act_id) = rig.approved_over(&token, &key, true, false).await;
    assert_eq!(rig.approval_marks(&act_id).await, (false, 0));

    rig.expire_everything().await;
    rig.reap().await;
    assert_eq!(rig.carriage_state(&act_id).await, None);
    let rows: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM staged_writes WHERE act_id = $1")
        .bind(&act_id)
        .fetch_one(&rig.pool)
        .await
        .expect("counts");
    assert_eq!(rows, 0, "the write is deleted");
}

/// The double landing a lost approval answer allowed (sequence S2 of the
/// 2026-11-30 research): the host takes the approval, and recording its
/// answer fails. The write must read APPROVAL_UNCONFIRMED and the answer
/// must be APPROVAL_OUTCOME_UNKNOWN — with AWAITING_APPROVAL and INTERNAL,
/// a device whose user changed the words retires the write and prepares
/// a fresh one, and both acts land, as the end of this test shows.
///
/// An approval the host took without a recorded answer reads unconfirmed and is answered as unknown, never as did-not-work.
/// ´claim:pending:an-approval-taken-without-a-recorded-answer-reads-unconfirmed´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approval_taken_without_a_recorded_answer_reads_unconfirmed(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let first = rig
        .prepare_post(&token, "First words", "as first signed")
        .await;
    let signed = rig
        .pre_sign(&token, &key, &first["preparePost"]["writes"])
        .await;
    rig.refuse_the_relaying_transition().await;

    for write in &signed {
        let answer = rig.approve_raw(&token, &key, write).await;
        assert_eq!(
            answer["approveActs"]["userErrors"][0]["code"], "APPROVAL_OUTCOME_UNKNOWN",
            "{answer}"
        );
        assert_eq!(
            rig.staged_state(&token, &write.id).await,
            "APPROVAL_UNCONFIRMED"
        );
    }

    rig.lift_the_relaying_refusal().await;
    let changed = rig
        .prepare_post(&token, "Changed words", "as signed again")
        .await;
    rig.land(&token, &key, &changed["preparePost"]["writes"])
        .await;
    let landed: Vec<Value> = rig
        .listed(None, "first: 10")
        .await
        .into_iter()
        .filter(|edge| edge["node"]["landing"]["state"] == "LANDED")
        .collect();
    assert_eq!(
        landed.len(),
        2,
        "the first act was taken too, so a retired write lands beside its successor: {landed:?}"
    );
    assert_eq!(rig.staged_state(&token, &signed[0].id).await, "LANDED");
}

/// A transport failure on the approval reads APPROVAL_UNCONFIRMED whether
/// the host took the approval or never saw it: the server cannot tell the
/// two apart, so it never serves either as AWAITING_APPROVAL.
///
/// An approval with an unknown outcome reads unconfirmed whether or not the host took it.
/// ´claim:pending:an-unknown-approval-outcome-reads-unconfirmed´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unknown_approval_outcome_reads_unconfirmed(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    for takes in [true, false] {
        let (_, act_id) = rig.approved_over(&token, &key, takes, true).await;
        let id = rig.staged_id(&act_id).await;
        assert_eq!(
            rig.staged_state(&token, &id).await,
            "APPROVAL_UNCONFIRMED",
            "takes: {takes}"
        );
    }
}

/// A definite refusal of the approval is "did not work": the host holds
/// nothing, the send's mark is taken back, and the write reads
/// AWAITING_APPROVAL again.
///
/// A definitely refused approval reads awaiting approval again.
/// ´claim:pending:a-refused-approval-reads-awaiting-approval´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_approval_reads_awaiting_approval(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (_, act_id) = rig.approved_over(&token, &key, true, false).await;
    let id = rig.staged_id(&act_id).await;
    assert_eq!(rig.staged_state(&token, &id).await, "AWAITING_APPROVAL");
}

/// The reconciliation the boundary allows: re-sending the same approval of
/// an unconfirmed write is idempotent at the host and records the answer,
/// so the write reads RELAYING and nothing second is formed.
///
/// Re-sending the same approval settles an unconfirmed write as relaying.
/// ´claim:pending:resending-the-same-approval-settles-an-unconfirmed-write´
#[sqlx::test(migrations = "../../migrations")]
async fn resending_the_same_approval_settles_an_unconfirmed_write(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let prepared = rig.prepare_post(&token, "Asked again", "same words").await;
    let signed = rig
        .pre_sign(&token, &key, &prepared["preparePost"]["writes"])
        .await;
    let host_key = rig.standin.host_public_key().await.expect("host key");
    let lossy = LostAnswer {
        inner: api::l1::StandInBoundary(rig.standin.clone()),
        takes: false,
    };
    for write in &signed {
        let witness = write
            .pre
            .approve(&key, &write.act, &host_key)
            .expect("approves");
        let id = Uuid::parse_str(&write.id).expect("staged id");
        assert!(matches!(
            api::relay::submit_approval(&lossy, &rig.pool, id, witness.approval_signature).await,
            Err(api::relay::RelayError::OutcomeUnknown { .. })
        ));
        assert_eq!(
            rig.staged_state(&token, &write.id).await,
            "APPROVAL_UNCONFIRMED"
        );
    }

    rig.approve(&token, &key, &signed).await;
    for write in &signed {
        assert_eq!(rig.staged_state(&token, &write.id).await, "RELAYING");
    }
}

/// The double landing through the slower door (bite B-RELAY-EXPIRED-SENT):
/// an approval the host took with no answer recorded, and the collection
/// running far past the horizon. The write still reads
/// APPROVAL_UNCONFIRMED — never EXPIRED, never null — so no device retires
/// it; its content stays on screen, pending; and the same approval sent
/// again is taken, after which the post lands exactly once.
///
/// A write whose approval left reads unconfirmed past the collection's horizon, and the same approval re-sent lands it once.
/// ´claim:pending:an-unconfirmed-write-outlives-the-horizon´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unconfirmed_write_past_the_horizon_reads_unconfirmed_and_lands_once(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let prepared = rig
        .prepare_post(&token, "Taken words", "kept waiting")
        .await;
    let signed = rig
        .pre_sign(&token, &key, &prepared["preparePost"]["writes"])
        .await;
    let host_key = rig.standin.host_public_key().await.expect("host key");
    let lossy = LostAnswer {
        inner: api::l1::StandInBoundary(rig.standin.clone()),
        takes: true,
    };
    for write in &signed {
        let witness = write
            .pre
            .approve(&key, &write.act, &host_key)
            .expect("approves");
        let id = Uuid::parse_str(&write.id).expect("staged id");
        assert!(matches!(
            api::relay::submit_approval(&lossy, &rig.pool, id, witness.approval_signature).await,
            Err(api::relay::RelayError::OutcomeUnknown { .. })
        ));
    }

    rig.expire_everything().await;
    rig.reap().await;
    for write in &signed {
        assert_eq!(
            rig.staged_state(&token, &write.id).await,
            "APPROVAL_UNCONFIRMED",
            "the collection settles nothing whose approval left"
        );
    }
    assert_eq!(
        rig.listed(None, "first: 10").await.len(),
        1,
        "the content stays on screen, pending"
    );

    rig.approve(&token, &key, &signed).await;
    rig.close_and_ingest().await;
    let landed: Vec<Value> = rig
        .listed(None, "first: 10")
        .await
        .into_iter()
        .filter(|edge| edge["node"]["landing"]["state"] == "LANDED")
        .collect();
    assert_eq!(landed.len(), 1, "one post lands: {landed:?}");
    for write in &signed {
        assert_eq!(rig.staged_state(&token, &write.id).await, "LANDED");
    }
}

/// An approved act has no expiry at the host, so the collection never
/// takes its write: past the horizon it reads RELAYING, its content stays
/// on screen marked pending, and the epoch that orders it at last lands
/// it whole.
///
/// An approved write is never collected, and lands whenever its act is ordered.
/// ´claim:pending:an-approved-write-is-never-collected´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approved_write_is_never_collected(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let prepared = rig
        .prepare_post(&token, "Slow lander", "ordered late")
        .await;
    let signed = rig
        .pre_sign(&token, &key, &prepared["preparePost"]["writes"])
        .await;
    rig.approve(&token, &key, &signed).await;

    rig.expire_everything().await;
    rig.reap().await;
    for write in &signed {
        assert_eq!(rig.staged_state(&token, &write.id).await, "RELAYING");
    }
    let edges = rig.listed(None, "first: 10").await;
    assert_eq!(edges.len(), 1, "the content stays on screen: {edges:?}");
    assert_ne!(edges[0]["node"]["landing"]["state"], "LANDED");

    rig.close_and_ingest().await;
    let edges = rig.listed(None, "first: 10").await;
    assert_eq!(edges.len(), 1, "{edges:?}");
    assert_eq!(edges[0]["node"]["content"]["value"], "ordered late");
    assert_eq!(edges[0]["node"]["landing"]["state"], "LANDED");
}

/// An approved write its author redacted before the GC keeps its row at
/// the reap, as a custodied write does, so the act ordered afterwards lands
/// the way a redacted act lands: its staged row promotes, its carriage
/// stays reduced, the record reads marked, and nothing the redaction
/// removed comes back.
///
/// An approved write redacted before the GC keeps its row, and its late landing lands reduced.
/// ´claim:pending:an-approved-redacted-write-lands-reduced-past-the-reap´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approved_write_redacted_before_the_reap_lands_reduced_from_its_kept_row(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor_id, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (_, act_id) = rig.approved_then_expired(&token, &key).await;
    let done = api::redaction::redact_act(
        &rig.pool,
        &api::redaction::Redaction {
            actor_id,
            act_id: &act_id,
            reason: "removed before the reap",
            redacted_by: &actor_id.to_string(),
        },
    )
    .await
    .expect("redacts");
    assert!(done.staged_reaped && done.reduced, "{done:?}");

    rig.reap().await;
    assert!(rig.staged_row_kept(&act_id).await, "the row is kept");
    rig.close_and_ingest().await;

    let state: String = sqlx::query_scalar("SELECT state FROM staged_writes WHERE act_id = $1")
        .bind(&act_id)
        .fetch_one(&rig.pool)
        .await
        .expect("the row promoted");
    assert_eq!(state, "landed", "the late landing promoted the kept row");
    assert!(rig.payload_marked(&act_id).await, "the record reads marked");
    assert_eq!(
        rig.carriage_state(&act_id).await.as_deref(),
        Some("reduced")
    );
    assert!(
        rig.listed(None, "first: 10").await.is_empty(),
        "nothing the redaction removed comes back"
    );
}

impl Rig {
    /// A post pre-signed and its approval relayed over a host that loses
    /// the answer ([`LostAnswer`]): `takes` says whether the host took the
    /// approval first. With `valid` false the witness does not verify, and
    /// the stand-in itself refuses it. Returns the post's id and its act.
    async fn approved_over(
        &self,
        token: &str,
        key: &ActorKey,
        takes: bool,
        valid: bool,
    ) -> (String, String) {
        let prepared = self
            .prepare_post(token, "Late lander", "slow to order")
            .await;
        let post_id = prepared["preparePost"]["node"]
            .as_str()
            .expect("node")
            .to_string();
        let signed = self
            .pre_sign(token, key, &prepared["preparePost"]["writes"])
            .await;
        let write = &signed[0];
        let act_id = write.pre.proposal.body.act_id().to_string();
        let host_key = self.standin.host_public_key().await.expect("host key");
        let mut signature = write
            .pre
            .approve(key, &write.act, &host_key)
            .expect("approves")
            .approval_signature;
        let standin = api::l1::StandInBoundary(self.standin.clone());
        let id = Uuid::parse_str(&write.id).expect("staged id");
        let relayed = if valid {
            let lossy = LostAnswer {
                inner: standin,
                takes,
            };
            api::relay::submit_approval(&lossy, &self.pool, id, signature).await
        } else {
            signature[0] ^= 0xFF;
            api::relay::submit_approval(&standin, &self.pool, id, signature).await
        };
        match (valid, relayed) {
            (true, Err(api::relay::RelayError::OutcomeUnknown { .. })) => {}
            (false, Err(api::relay::RelayError::SignatureInvalid(_))) => {}
            (_, other) => panic!("unexpected relay outcome: {other:?}"),
        }
        (post_id, act_id)
    }

    /// One approval through `approveActs`, answered as it comes back.
    async fn approve_raw(&self, token: &str, key: &ActorKey, write: &Signed) -> Value {
        let host_key = self.standin.host_public_key().await.expect("host key");
        let witness = write
            .pre
            .approve(key, &write.act, &host_key)
            .expect("approves");
        self.gql(
            Some(token),
            "mutation($input: ApproveActsInput!) {
               approveActs(input: $input) {
                 stagedWrites { state } userErrors { code message }
               }
             }",
            json!({ "input": { "approvals": [{
                "stagedWriteId": write.id,
                "signature": B64.encode(witness.approval_signature),
            }]}}),
        )
        .await
    }

    /// Fails every `awaiting_approval → relaying` transition, as a storage
    /// fault right after the host accepted an approval would.
    async fn refuse_the_relaying_transition(&self) {
        sqlx::raw_sql(
            "CREATE FUNCTION refuse_relaying() RETURNS trigger LANGUAGE plpgsql AS $$
             BEGIN RAISE EXCEPTION 'injected: the relaying transition fails'; END $$;
             CREATE TRIGGER refuse_relaying BEFORE UPDATE ON staged_writes
                 FOR EACH ROW WHEN (NEW.state = 'relaying' AND OLD.state = 'awaiting_approval')
                 EXECUTE FUNCTION refuse_relaying();",
        )
        .execute(&self.pool)
        .await
        .expect("injects");
    }

    async fn lift_the_relaying_refusal(&self) {
        sqlx::raw_sql("DROP TRIGGER refuse_relaying ON staged_writes")
            .execute(&self.pool)
            .await
            .expect("lifts");
    }

    /// The staged write that carries an act.
    async fn staged_id(&self, act_id: &str) -> String {
        let id: Uuid = sqlx::query_scalar("SELECT id FROM staged_writes WHERE act_id = $1")
            .bind(act_id)
            .fetch_one(&self.pool)
            .await
            .expect("reads");
        id.to_string()
    }

    /// Whether the host's acceptance is recorded, and how many sends are
    /// open, on the act's staged row.
    async fn approval_marks(&self, act_id: &str) -> (bool, i32) {
        sqlx::query_as(
            "SELECT approved_at IS NOT NULL, approval_sends_open
             FROM staged_writes WHERE act_id = $1",
        )
        .bind(act_id)
        .fetch_one(&self.pool)
        .await
        .expect("reads")
    }

    async fn staged_row_kept(&self, act_id: &str) -> bool {
        sqlx::query_scalar("SELECT kept_at IS NOT NULL FROM staged_writes WHERE act_id = $1")
            .bind(act_id)
            .fetch_optional(&self.pool)
            .await
            .expect("reads")
            .unwrap_or(false)
    }

    async fn reap(&self) {
        postgres_store::staged::reap_expired(&self.pool, FAR_FUTURE_EPOCH + GC, GC)
            .await
            .expect("reaps");
    }

    /// A post approved at the host and not yet ordered, whose write the
    /// GC then expires and reaps. Returns the post's id and its act.
    async fn approved_then_reaped(&self, token: &str, key: &ActorKey) -> (String, String) {
        let reaped = self.approved_then_expired(token, key).await;
        postgres_store::staged::reap_expired(&self.pool, FAR_FUTURE_EPOCH + GC, GC)
            .await
            .expect("reaps");
        reaped
    }

    /// A post approved at the host and not yet ordered, whose write is
    /// then expired whatever its approval says. Returns the post's id and
    /// its act.
    async fn approved_then_expired(&self, token: &str, key: &ActorKey) -> (String, String) {
        let prepared = self
            .prepare_post(token, "Late lander", "slow to order")
            .await;
        let post_id = prepared["preparePost"]["node"]
            .as_str()
            .expect("node")
            .to_string();
        let signed = self
            .pre_sign(token, key, &prepared["preparePost"]["writes"])
            .await;
        let act_id = signed[0].pre.proposal.body.act_id().to_string();
        self.approve(token, key, &signed).await;
        self.expire_regardless_of_sends().await;
        assert!(self.listed(None, "first: 10").await.is_empty());
        (post_id, act_id)
    }

    /// Expires every unlanded write as a collection that ignored the
    /// approval's sends would: the state and the pending display rows, in
    /// one transaction. `staged::expire_due` never leaves such a row; the
    /// reap's keeps still serve one, so their tests build it here.
    async fn expire_regardless_of_sends(&self) {
        let mut tx = self.pool.begin().await.expect("tx");
        let rows: Vec<(Option<Uuid>, Option<chrono::DateTime<chrono::Utc>>)> = sqlx::query_as(
            "UPDATE staged_writes
             SET state = 'expired', expired_epoch = $1, updated_at = NOW()
             WHERE state NOT IN ('landed', 'expired', 'carried')
             RETURNING node_id, pre_signed_at",
        )
        .bind(FAR_FUTURE_EPOCH)
        .fetch_all(&mut *tx)
        .await
        .expect("expires");
        let (nodes, instants): (Vec<Uuid>, Vec<_>) = rows
            .into_iter()
            .filter_map(|(node, at)| node.zip(at))
            .unzip();
        postgres_store::content::discard_pending_many(&mut tx, &nodes, &instants)
            .await
            .expect("discards");
        tx.commit().await.expect("commits");
    }

    async fn carriage_state(&self, act_id: &str) -> Option<String> {
        sqlx::query_scalar("SELECT payload_state FROM act_payloads WHERE act_id = $1")
            .bind(act_id)
            .fetch_optional(&self.pool)
            .await
            .expect("reads")
    }

    async fn payload_marked(&self, act_id: &str) -> bool {
        sqlx::query_scalar("SELECT payload_marked FROM mirror_records WHERE record_id = $1")
            .bind(act_id)
            .fetch_one(&self.pool)
            .await
            .expect("the record landed")
    }
}

/// An expired edit leaves the version that landed on screen.
/// ´claim:pending:an-expired-edit-leaves-the-landed-version´
#[sqlx::test(migrations = "../../migrations")]
async fn an_expired_edit_leaves_the_previous_version_rendered(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post_id = rig.landed_post(&token, &key, "Old title", "Old body").await;

    let edit = rig
        .gql(
            Some(&token),
            PREPARE_POST_EDIT,
            json!({ "input": { "id": post_id, "title": "Doomed title", "content": "Old body" }}),
        )
        .await;
    rig.pre_sign(&token, &key, &edit["preparePostEdit"]["writes"])
        .await;
    rig.expire_everything().await;

    const READ: &str = r#"query($id: UUID!) { post(id: $id) {
         id title { value } landing { state epoch }
       } }"#;
    let after = rig.gql(None, READ, json!({ "id": post_id })).await;
    assert_eq!(
        after["post"]["title"]["value"], "Old title",
        "the expired version leaves the view; the node itself stays"
    );
    assert_eq!(after["post"]["landing"]["state"], "LANDED");
    assert!(after["post"]["landing"]["epoch"].is_i64());
}

/// Seam 045.2, end to end: a citation of someone else's pending post is
/// signed, approved and offered to an epoch close — and the close holds it
/// back, because its target has not landed. It lands in the close that
/// lands its target, ordered behind it.
///
/// A gesture on still-pending content is never ordered ahead of the record that mints it.
/// ´claim:pending:a-gesture-waits-for-the-node-it-names´
#[sqlx::test(migrations = "../../migrations")]
async fn a_citation_lands_only_after_its_pending_target(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, author_key) = rig.seed_member("author", "author@example.com").await;
    let author = rig.log_in("author@example.com").await;
    let (citer_id, citer_key) = rig.seed_member("citer", "citer@example.com").await;
    let citer = rig.log_in("citer@example.com").await;
    let carrier = rig.landed_post(&citer, &citer_key, "carrier", "b").await;
    let (target, mint, held) = rig
        .pending_post_held(&author, &author_key, "still settling")
        .await;

    let prepared = rig
        .gql(
            Some(&citer),
            PREPARE_REFERENCE,
            json!({ "input": {
                "artifact": carrier, "target": target, "relevance": 0.1, "support": 0.1,
            }}),
        )
        .await;
    let writes = &prepared["prepareReference"]["writes"];
    assert_eq!(proposals(writes)[0].deps, vec![mint]);
    let citation = writes[0]["id"].as_str().expect("id").to_string();
    rig.land(&citer, &citer_key, writes).await;
    assert_ne!(
        rig.staged_state(&citer, &citation).await,
        json!("LANDED"),
        "the close holds the citation back while its target is pending"
    );

    rig.approve_and_close(&author, &author_key, &held).await;
    assert_eq!(rig.staged_state(&citer, &citation).await, json!("LANDED"));
    let records = rig
        .gql(
            None,
            r#"query($a: UUID!, $t: UUID!) {
                 citation: records(author: $a, first: 10) {
                   edges { node { family landingEpoch } }
                 }
                 post(id: $t) { landing { epoch } }
               }"#,
            json!({ "a": citer_id.to_string(), "t": target }),
        )
        .await;
    let citing = records["citation"]["edges"]
        .as_array()
        .expect("edges")
        .iter()
        .find(|e| e["node"]["family"] == "REFERENCE")
        .expect("the citation landed")
        .clone();
    assert_eq!(
        citing["node"]["landingEpoch"], records["post"]["landing"]["epoch"],
        "it lands in the close that lands its target"
    );
}

/// The same defect one site over (seam 045.2 fold-in): a reply to a
/// still-pending post waits for the post, rather than landing as a
/// comment on a parent that may never exist.
///
/// (´claim:pending:a-gesture-waits-for-the-node-it-names´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_reply_lands_only_after_its_pending_parent(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, author_key) = rig.seed_member("author", "author@example.com").await;
    let author = rig.log_in("author@example.com").await;
    let (_, replier_key) = rig.seed_member("replier", "replier@example.com").await;
    let replier = rig.log_in("replier@example.com").await;
    let (parent, mint, held) = rig
        .pending_post_held(&author, &author_key, "still settling")
        .await;

    let prepared = rig
        .gql(
            Some(&replier),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": parent,
                "content": "Early reply.",
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.1,
            }}),
        )
        .await;
    let writes = &prepared["prepareComment"]["writes"];
    assert_eq!(proposals(writes)[0].deps, vec![mint]);
    let reply = writes[0]["id"].as_str().expect("id").to_string();
    rig.land(&replier, &replier_key, writes).await;
    assert_ne!(rig.staged_state(&replier, &reply).await, json!("LANDED"));

    rig.approve_and_close(&author, &author_key, &held).await;
    assert_eq!(rig.staged_state(&replier, &reply).await, json!("LANDED"));
}

/// A comment on `target`, driven to landed (`land`) or stopped at its
/// pre-commitment. Returns the comment's id.
async fn reply(
    rig: &Rig,
    token: &str,
    key: &ActorKey,
    target: &str,
    text: &str,
    land: bool,
) -> String {
    let prepared = rig
        .gql(
            Some(token),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": target,
                "content": text,
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.1,
            }}),
        )
        .await;
    let writes = &prepared["prepareComment"]["writes"];
    if land {
        rig.land(token, key, writes).await;
    } else {
        rig.pre_sign(token, key, writes).await;
    }
    prepared["prepareComment"]["node"]
        .as_str()
        .expect("node")
        .to_string()
}

/// A thread with two top-level comments and, under the first, two landed
/// replies and one pending one — what the reply-order tests read.
struct Thread {
    host: String,
    top: [String; 2],
    landed_replies: [String; 2],
    pending_reply: String,
}

async fn thread(rig: &Rig, token: &str, key: &ActorKey) -> Thread {
    let host = rig.landed_post(token, key, "host", "b").await;
    let first = reply(rig, token, key, &host, "first", true).await;
    let second = reply(rig, token, key, &host, "second", true).await;
    let r1 = reply(rig, token, key, &first, "r1", true).await;
    let r2 = reply(rig, token, key, &first, "r2", true).await;
    let pending = reply(rig, token, key, &first, "r3", false).await;
    Thread {
        host,
        top: [first, second],
        landed_replies: [r1, r2],
        pending_reply: pending,
    }
}

fn edge_ids(connection: &Value) -> Vec<String> {
    connection["edges"]
        .as_array()
        .expect("edges")
        .iter()
        .map(|e| e["node"]["id"].as_str().expect("id").to_string())
        .collect()
}

const THREAD_READ: &str = r#"query($host: UUID!, $branch: UUID!) {
  post(id: $host) { comments(first: 10) { edges { node { id } } } }
  comment(id: $branch) {
    byDefault: replies(first: 10) { edges { node { id landing { state } } } }
    oldest: replies(order: OLDEST_FIRST, first: 10) { edges { node { id } } }
    newest: replies(order: NEWEST_FIRST, first: 10) { edges { node { id } } }
  }
}"#;

/// K5.1: a branch reads as a conversation does — oldest first — while
/// the thread's top level keeps reading newest-first.
///
/// A branch's replies read oldest-first by default while the thread's top level stays newest-first.
/// ´claim:pending:a-branch-reads-oldest-first´
#[sqlx::test(migrations = "../../migrations")]
async fn replies_read_oldest_first_by_default(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let t = thread(&rig, &token, &key).await;
    let [r1, r2] = t.landed_replies.clone();

    let read = rig
        .gql(
            None,
            THREAD_READ,
            json!({ "host": t.host, "branch": t.top[0] }),
        )
        .await;
    assert_eq!(
        edge_ids(&read["comment"]["byDefault"]),
        vec![r1, r2, t.pending_reply.clone()]
    );
    assert_eq!(
        edge_ids(&read["comment"]["byDefault"]),
        edge_ids(&read["comment"]["oldest"]),
        "OLDEST_FIRST is the default"
    );
    let [first, second] = t.top;
    assert_eq!(
        edge_ids(&read["post"]["comments"]),
        vec![second, first],
        "the top level is unchanged: newest-first"
    );
}

/// (´claim:pending:a-branch-reads-oldest-first´)
#[sqlx::test(migrations = "../../migrations")]
async fn replies_newest_first_on_request(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let t = thread(&rig, &token, &key).await;
    let [r1, r2] = t.landed_replies.clone();

    let read = rig
        .gql(
            None,
            THREAD_READ,
            json!({ "host": t.host, "branch": t.top[0] }),
        )
        .await;
    assert_eq!(
        edge_ids(&read["comment"]["newest"]),
        vec![t.pending_reply, r2, r1]
    );
}

/// Under oldest-first the pending replies are the newest, so they close
/// the branch — and paging there by the connection's own cursors reaches
/// them last, after every landed reply.
///
/// (´claim:pending:a-branch-reads-oldest-first´)
#[sqlx::test(migrations = "../../migrations")]
async fn pending_replies_close_an_oldest_first_branch(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let t = thread(&rig, &token, &key).await;
    let [r1, r2] = t.landed_replies.clone();

    let read = rig
        .gql(
            None,
            THREAD_READ,
            json!({ "host": t.host, "branch": t.top[0] }),
        )
        .await;
    let states: Vec<Value> = read["comment"]["byDefault"]["edges"]
        .as_array()
        .expect("edges")
        .iter()
        .map(|e| e["node"]["landing"]["state"].clone())
        .collect();
    assert_eq!(
        states,
        vec![json!("LANDED"), json!("LANDED"), json!("PENDING")]
    );

    const PAGE: &str = r#"query($branch: UUID!, $after: String) {
      comment(id: $branch) {
        replies(first: 2, after: $after) {
          edges { node { id } } pageInfo { hasNextPage endCursor }
        }
      }
    }"#;
    let page1 = rig
        .gql(None, PAGE, json!({ "branch": t.top[0], "after": null }))
        .await;
    let replies = &page1["comment"]["replies"];
    assert_eq!(edge_ids(replies), vec![r1, r2]);
    assert_eq!(replies["pageInfo"]["hasNextPage"], json!(true));
    let page2 = rig
        .gql(
            None,
            PAGE,
            json!({ "branch": t.top[0], "after": replies["pageInfo"]["endCursor"] }),
        )
        .await;
    assert_eq!(
        edge_ids(&page2["comment"]["replies"]),
        vec![t.pending_reply],
        "the pending reply closes the branch"
    );
    assert_eq!(
        page2["comment"]["replies"]["pageInfo"]["hasNextPage"],
        json!(false)
    );
}

/// A standalone tag and a stance on still-pending content declare its
/// minting act too — every gesture resolves its node through the one
/// resolver that knows whether the node has landed.
///
/// (´claim:pending:a-gesture-waits-for-the-node-it-names´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_tag_or_stance_on_pending_content_declares_its_mint(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, author_key) = rig.seed_member("author", "author@example.com").await;
    let author = rig.log_in("author@example.com").await;
    rig.seed_member("reader", "reader@example.com").await;
    let reader = rig.log_in("reader@example.com").await;
    let (post, mint, _) = rig
        .pending_post_held(&author, &author_key, "still settling")
        .await;

    let tag = rig
        .gql(
            Some(&reader),
            r#"mutation($input: PrepareTagInput!) {
                 prepareTag(input: $input) { writes { canonicalProposal } userErrors { message } }
               }"#,
            json!({ "input": { "target": post, "name": "rust", "pDirected": 0.1, "pInterest": 1.0 }}),
        )
        .await;
    assert_eq!(
        proposals(&tag["prepareTag"]["writes"])[0].deps,
        vec![mint.clone()],
        "{tag}"
    );

    let stance = rig
        .gql(
            Some(&reader),
            r#"mutation($input: PrepareStanceInput!) {
                 prepareStance(input: $input) { writes { canonicalProposal } userErrors { message } }
               }"#,
            json!({ "input": { "target": post, "pDirected": 0.2, "pInterest": 0.2 }}),
        )
        .await;
    assert_eq!(
        proposals(&stance["prepareStance"]["writes"])[0].deps,
        vec![mint],
        "{stance}"
    );
}

/// A tag on content that never lands goes with it. The tag, signed and
/// approved, is orderable but waits on the content's minting act, so an
/// epoch close passes it over; the content's write is never approved, and
/// one sweep collects both — the tag's write reads `EXPIRED`, the state a
/// later submit or approve answers as `STAGED_WRITE_EXPIRED` — and no
/// later close lands it.
///
/// A tag on content that never lands expires with it and never lands on its own.
/// ´claim:pending:a-tag-expires-with-the-content-it-names´
#[sqlx::test(migrations = "../../migrations")]
async fn a_tag_on_content_that_never_lands_expires_with_it(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, author_key) = rig.seed_member("author", "author@example.com").await;
    let author = rig.log_in("author@example.com").await;
    let (_, reader_key) = rig.seed_member("reader", "reader@example.com").await;
    let reader = rig.log_in("reader@example.com").await;
    let (post, _, held) = rig
        .pending_post_held(&author, &author_key, "never settles")
        .await;

    let tag = rig
        .gql(
            Some(&reader),
            r#"mutation($input: PrepareTagInput!) {
                 prepareTag(input: $input) { writes { id canonicalProposal } userErrors { message } }
               }"#,
            json!({ "input": { "target": post, "name": "rust", "pDirected": 0.1, "pInterest": 1.0 }}),
        )
        .await;
    let signed = rig
        .pre_sign(&reader, &reader_key, &tag["prepareTag"]["writes"])
        .await;
    rig.approve_and_close(&reader, &reader_key, &signed).await;
    assert_ne!(
        rig.staged_state(&reader, &signed[0].id).await,
        "LANDED",
        "a tag never lands ahead of the content it names"
    );

    rig.expire_everything().await;
    assert_eq!(rig.staged_state(&author, &held[0].id).await, "EXPIRED");
    assert_eq!(rig.staged_state(&reader, &signed[0].id).await, "EXPIRED");
    rig.close_and_ingest().await;
    assert_eq!(
        rig.staged_state(&reader, &signed[0].id).await,
        "EXPIRED",
        "an expired tag never lands later"
    );

    let host_key = rig.standin.host_public_key().await.expect("host key");
    let witness = signed[0]
        .pre
        .approve(&reader_key, &signed[0].act, &host_key)
        .expect("approves");
    let late = rig
        .gql(
            Some(&reader),
            "mutation($input: ApproveActsInput!) {
               approveActs(input: $input) { stagedWrites { state } userErrors { code field } }
             }",
            json!({ "input": { "approvals": [{
                "stagedWriteId": signed[0].id,
                "signature": B64.encode(witness.approval_signature),
            }]}}),
        )
        .await;
    assert_eq!(
        late["approveActs"]["userErrors"],
        json!([{ "code": "STAGED_WRITE_EXPIRED", "field": ["approvals", "0"] }]),
        "{late}"
    );
}

/// A finding, pinned as the server answers today (the retry hazard,
/// audit defect 5): `preparePost` keeps no in-flight guard, so a second
/// prepare of the same post while the first awaits its approval stages a
/// second write under a fresh node, and the first stays where it was.
/// Approving both lands the post twice. No sentence in the docs makes the
/// server refuse it; the client's Retry is what re-prepares
/// (SigningAfterClose.md: "the same signing is asked again").
///
/// A second post prepare while the first awaits approval stages a second write under a fresh node, and both land as two posts.
/// ´claim:pending:a-second-post-prepare-stages-a-second-write´
#[sqlx::test(migrations = "../../migrations")]
async fn a_second_post_prepare_while_the_first_awaits_approval_stages_a_second_write(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let first = rig.prepare_post(&token, "Same post", "Same body").await;
    let first_node = first["preparePost"]["node"].clone();
    let first_signed = rig
        .pre_sign(&token, &key, &first["preparePost"]["writes"])
        .await;
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "AWAITING_APPROVAL",
        "the first attempt is sealed and waits for its approval"
    );

    let second = rig.prepare_post(&token, "Same post", "Same body").await;
    let second_node = second["preparePost"]["node"].clone();
    assert_ne!(second_node, first_node, "a fresh node for the same post");
    let second_ids: Vec<&str> = second["preparePost"]["writes"]
        .as_array()
        .expect("writes")
        .iter()
        .map(|w| w["id"].as_str().expect("id"))
        .collect();
    assert!(
        !second_ids.contains(&first_signed[0].id.as_str()),
        "a second staged write, not the first handed back"
    );
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "AWAITING_APPROVAL",
        "the first attempt stays parked beside the second"
    );

    rig.approve(&token, &key, &first_signed).await;
    rig.land(&token, &key, &second["preparePost"]["writes"])
        .await;
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "LANDED"
    );
    assert_eq!(rig.staged_state(&token, second_ids[0]).await, "LANDED");

    let listing = rig.listed(None, "first: 10").await;
    let landed: Vec<&Value> = listing
        .iter()
        .map(|e| &e["node"])
        .filter(|n| n["title"]["value"] == "Same post")
        .collect();
    assert_eq!(
        landed.len(),
        2,
        "the reader sees the post twice: {listing:?}"
    );
    assert!(
        landed.iter().all(|n| n["landing"]["state"] == "LANDED"),
        "{landed:?}"
    );
    let ids: Vec<&Value> = landed.iter().map(|n| &n["id"]).collect();
    assert!(ids.contains(&&first_node) && ids.contains(&&second_node));
}

/// A finding, pinned as the server answers today: `prepareComment` keeps
/// no in-flight guard either, so a second reply prepare while the first
/// awaits its approval stages a second comment, and approving both lands
/// the reply twice under its parent.
///
/// A second reply prepare while the first awaits approval stages a second comment, and both land in the thread.
/// ´claim:pending:a-second-reply-prepare-stages-a-second-write´
#[sqlx::test(migrations = "../../migrations")]
async fn a_second_reply_prepare_while_the_first_awaits_approval_stages_a_second_write(
    pool: PgPool,
) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let host = rig.landed_post(&token, &key, "host", "body").await;
    let prepare = || {
        rig.gql(
            Some(&token),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": host,
                "content": "Same reply.",
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.1,
            }}),
        )
    };

    let first = prepare().await;
    assert_eq!(first["prepareComment"]["userErrors"], json!([]), "{first}");
    let first_signed = rig
        .pre_sign(&token, &key, &first["prepareComment"]["writes"])
        .await;
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "AWAITING_APPROVAL"
    );

    let second = prepare().await;
    assert_eq!(
        second["prepareComment"]["userErrors"],
        json!([]),
        "{second}"
    );
    let second_id = second["prepareComment"]["writes"][0]["id"]
        .as_str()
        .expect("id")
        .to_string();
    assert_ne!(second_id, first_signed[0].id, "a second staged write");
    assert_ne!(
        second["prepareComment"]["node"], first["prepareComment"]["node"],
        "a fresh comment node"
    );
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "AWAITING_APPROVAL",
        "the first attempt stays parked beside the second"
    );

    rig.approve(&token, &key, &first_signed).await;
    rig.land(&token, &key, &second["prepareComment"]["writes"])
        .await;
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "LANDED"
    );
    assert_eq!(rig.staged_state(&token, &second_id).await, "LANDED");

    let thread = rig
        .gql(
            None,
            r#"query($id: UUID!) { post(id: $id) {
                 comments(first: 10) { edges { node { id content { value } } } }
               } }"#,
            json!({ "id": host }),
        )
        .await;
    let comments = thread["post"]["comments"]["edges"]
        .as_array()
        .expect("edges");
    let same: Vec<&Value> = comments
        .iter()
        .filter(|e| e["node"]["content"]["value"] == "Same reply.")
        .collect();
    assert_eq!(same.len(), 2, "the reply reads twice: {thread}");
}

/// The one content prepare that does hold a second attempt back: edits
/// are serialized per (node, author) (substrate.md §9), so a second
/// `preparePostEdit` while the first is sealed and awaits its approval is
/// refused, and approving the first lands it alone. The unsigned case —
/// the second supersedes the first — is pinned in `content_path.rs`
/// (`an_unsigned_edit_is_superseded_by_the_next`).
///
/// A second edit prepare while the first is sealed and awaits approval is refused as already in flight, and the first lands alone.
/// ´claim:pending:a-second-edit-prepare-is-refused-while-one-awaits-approval´
#[sqlx::test(migrations = "../../migrations")]
async fn a_second_edit_prepare_while_the_first_awaits_approval_is_refused(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post_id = rig.landed_post(&token, &key, "Old title", "Body").await;
    let edit = |title: &'static str| {
        rig.gql(
            Some(&token),
            PREPARE_POST_EDIT,
            json!({ "input": { "id": post_id, "title": title, "content": "Body" }}),
        )
    };

    let first = edit("First title").await;
    assert_eq!(first["preparePostEdit"]["userErrors"], json!([]), "{first}");
    let first_signed = rig
        .pre_sign(&token, &key, &first["preparePostEdit"]["writes"])
        .await;
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "AWAITING_APPROVAL"
    );

    let second = edit("Second title").await;
    let errors = second["preparePostEdit"]["userErrors"]
        .as_array()
        .expect("array");
    assert_eq!(errors.len(), 1, "{second}");
    assert_eq!(errors[0]["code"], "BAD_INPUT", "{second}");
    assert_eq!(
        errors[0]["message"], "an edit of this content is already in flight",
        "{second}"
    );
    assert!(
        second["preparePostEdit"]["writes"]
            .as_array()
            .is_none_or(Vec::is_empty),
        "nothing staged: {second}"
    );
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "AWAITING_APPROVAL",
        "the refusal leaves the first attempt as it was"
    );

    rig.approve_and_close(&token, &key, &first_signed).await;
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "LANDED"
    );
    let post = rig
        .gql(
            None,
            r#"query($id: UUID!) { post(id: $id) { title { value } } }"#,
            json!({ "id": post_id }),
        )
        .await;
    assert_eq!(post["post"]["title"]["value"], "First title");
}

/// How a [`Scripted`] host answers an approval.
#[derive(Clone, Copy)]
enum HostScript {
    /// As the stand-in answers.
    Answers,
    /// A transport failure, the host never seeing the approval.
    Lost,
    /// A definite refusal: the act is unknown to the host.
    Refuses,
}

/// A host that answers every approval as its script says, after pausing
/// `pause` — wide enough for two callers to meet — and counting the
/// approvals that reach it. Everything else is the stand-in's.
struct Scripted {
    inner: api::l1::StandInBoundary,
    script: HostScript,
    pause: std::time::Duration,
    calls: Arc<std::sync::atomic::AtomicUsize>,
}

impl Scripted {
    fn new(rig: &Rig, script: HostScript) -> Self {
        Self {
            inner: api::l1::StandInBoundary(rig.standin.clone()),
            script,
            pause: std::time::Duration::ZERO,
            calls: Arc::default(),
        }
    }

    fn calls(&self) -> usize {
        self.calls.load(std::sync::atomic::Ordering::SeqCst)
    }
}

impl L1Boundary for Scripted {
    async fn seal(&self, submission: Submission) -> Result<SealedAct, BoundaryError> {
        self.inner.seal(submission).await
    }

    async fn approve(&self, witness: ApprovalWitness) -> Result<(), BoundaryError> {
        tokio::time::sleep(self.pause).await;
        self.calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        match self.script {
            HostScript::Answers => self.inner.approve(witness).await,
            HostScript::Lost => Err(BoundaryError::Substrate("timed out".into())),
            HostScript::Refuses => Err(BoundaryError::UnknownAct(witness.act_id.to_string())),
        }
    }

    async fn epochs_since(&self, after: i64) -> Result<Vec<EpochPackage>, BoundaryError> {
        self.inner.epochs_since(after).await
    }

    async fn balance(&self, address: &str) -> Result<AccountBalance, BoundaryError> {
        self.inner.balance(address).await
    }

    async fn host_public_key(&self) -> Result<Vec<u8>, BoundaryError> {
        self.inner.host_public_key().await
    }

    async fn current_theta(&self) -> Result<Micro, BoundaryError> {
        self.inner.current_theta().await
    }

    async fn max_payload_bytes(&self) -> Result<usize, BoundaryError> {
        self.inner.max_payload_bytes().await
    }

    async fn request_admission_burn(
        &self,
        address: &str,
        amount_micro: i64,
        key: Uuid,
    ) -> Result<BurnTicket, BoundaryError> {
        self.inner
            .request_admission_burn(address, amount_micro, key)
            .await
    }

    async fn burn_settlement(&self, ticket: &BurnTicket) -> Result<BurnSettlement, BoundaryError> {
        self.inner.burn_settlement(ticket).await
    }

    async fn drop_carriage(&self, act_ids: &[String]) -> Result<u64, BoundaryError> {
        self.inner.drop_carriage(act_ids).await
    }
}

/// What a staged row holds for the server's re-send.
#[derive(Debug, PartialEq, Eq)]
struct ResendRow {
    bytes: Option<Vec<u8>>,
    delay_secs: Option<i32>,
    sends_open: i32,
    due: bool,
}

impl Rig {
    /// One post pre-signed, its write and its device's approval witness.
    async fn signed_post(&self, token: &str, key: &ActorKey) -> (Uuid, Vec<u8>, String) {
        let prepared = self.prepare_post(token, "Sent once", "asked again").await;
        let signed = self
            .pre_sign(token, key, &prepared["preparePost"]["writes"])
            .await;
        let host_key = self.standin.host_public_key().await.expect("host key");
        let write = &signed[0];
        let witness = write
            .pre
            .approve(key, &write.act, &host_key)
            .expect("approves");
        (
            Uuid::parse_str(&write.id).expect("staged id"),
            witness.approval_signature,
            write.pre.proposal.body.act_id().to_string(),
        )
    }

    async fn resend_row(&self, id: Uuid) -> ResendRow {
        let (bytes, delay_secs, sends_open, due): (Option<Vec<u8>>, Option<i32>, i32, bool) =
            sqlx::query_as(
                "SELECT sent_approval_signature, approval_resend_delay_secs,
                        approval_sends_open, COALESCE(approval_resend_at <= NOW(), FALSE)
                 FROM staged_writes WHERE id = $1",
            )
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .expect("reads");
        ResendRow {
            bytes,
            delay_secs,
            sends_open,
            due,
        }
    }

    /// Lets every re-send back-off run out now, as the clock would.
    async fn let_back_off_run_out(&self) {
        sqlx::query(
            "UPDATE staged_writes SET approval_resend_at = NOW() - INTERVAL '1 second'
             WHERE approval_resend_at IS NOT NULL",
        )
        .execute(&self.pool)
        .await
        .expect("advances");
    }

    async fn host_status(&self, act_id: &str) -> Option<String> {
        sqlx::query_scalar("SELECT status FROM l1_acts WHERE act_id = $1")
            .bind(act_id)
            .fetch_optional(&self.pool)
            .await
            .expect("reads")
    }
}

/// The server keeps a relayed approval and asks the host again by itself:
/// a write whose device's send got no answer settles at the first due
/// pass, without the device, and its bytes are deleted. The stored bytes
/// are the device's own, stored with the send's mark.
///
/// An unconfirmed write settles by the server's own re-send, without the device.
/// ´claim:pending:the-server-re-send-settles-an-unconfirmed-write´
#[sqlx::test(migrations = "../../migrations")]
async fn the_server_resend_settles_an_unconfirmed_write(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (id, signature, act_id) = rig.signed_post(&token, &key).await;
    let lost = Scripted::new(&rig, HostScript::Lost);
    assert!(matches!(
        api::relay::submit_approval(&lost, &rig.pool, id, signature.clone()).await,
        Err(api::relay::RelayError::OutcomeUnknown { .. })
    ));
    assert_eq!(
        rig.resend_row(id).await,
        ResendRow {
            bytes: Some(signature),
            delay_secs: Some(api::relay::RESEND_FIRST_DELAY_SECS),
            sends_open: 1,
            due: false,
        }
    );
    assert_eq!(
        rig.staged_state(&token, &id.to_string()).await,
        "APPROVAL_UNCONFIRMED"
    );

    let host = api::l1::StandInBoundary(rig.standin.clone());
    let early = api::relay::resend_approvals(&host, &rig.pool).await;
    assert!(early.accepted.is_empty(), "nothing is due yet: {early:?}");
    rig.let_back_off_run_out().await;
    let pass = api::relay::resend_approvals(&host, &rig.pool).await;
    assert_eq!(pass.accepted, vec![id], "{pass:?}");
    assert_eq!(rig.staged_state(&token, &id.to_string()).await, "RELAYING");
    assert_eq!(rig.host_status(&act_id).await.as_deref(), Some("approved"));
    assert_eq!(
        rig.resend_row(id).await.bytes,
        None,
        "the bytes are deleted"
    );

    rig.close_and_ingest().await;
    assert_eq!(rig.staged_state(&token, &id.to_string()).await, "LANDED");
}

/// The crash between the store and the send: the mark and the bytes are
/// one committed statement, and the server dies before the host is
/// called. Nothing reached the host, yet the stored bytes let the next
/// due pass send the approval — no device needed.
///
/// A send marked and never made is made by the server's re-send.
/// ´claim:pending:a-send-marked-and-never-made-is-made-by-the-re-send´
#[sqlx::test(migrations = "../../migrations")]
async fn a_send_marked_and_never_made_is_made_by_the_resend(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (id, signature, act_id) = rig.signed_post(&token, &key).await;
    postgres_store::staged::mark_approval_sent(
        &rig.pool,
        id,
        &signature,
        api::relay::RESEND_FIRST_DELAY_SECS,
    )
    .await
    .expect("marks");
    assert_eq!(rig.host_status(&act_id).await.as_deref(), Some("sealed"));

    rig.let_back_off_run_out().await;
    let pass =
        api::relay::resend_approvals(&api::l1::StandInBoundary(rig.standin.clone()), &rig.pool)
            .await;
    assert_eq!(pass.accepted, vec![id], "{pass:?}");
    assert_eq!(rig.host_status(&act_id).await.as_deref(), Some("approved"));
    assert_eq!(rig.staged_state(&token, &id.to_string()).await, "RELAYING");
}

/// A definite refusal of a re-send is recorded as a device's refused
/// relay records it: the send's mark is taken back, the write reads
/// AWAITING_APPROVAL, and the bytes are deleted, so it is never sent again.
///
/// A refused re-send takes the mark back and deletes the bytes.
/// ´claim:pending:a-refused-re-send-takes-the-mark-back-and-deletes-the-bytes´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_resend_takes_the_mark_back_and_deletes_the_bytes(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (id, signature, _) = rig.signed_post(&token, &key).await;
    let lost = Scripted::new(&rig, HostScript::Lost);
    let _ = api::relay::submit_approval(&lost, &rig.pool, id, signature).await;

    rig.let_back_off_run_out().await;
    let refusing = Scripted::new(&rig, HostScript::Refuses);
    let pass = api::relay::resend_approvals(&refusing, &rig.pool).await;
    assert_eq!(pass.refused, vec![id], "{pass:?}");
    assert_eq!(
        rig.resend_row(id).await,
        ResendRow {
            bytes: None,
            delay_secs: None,
            sends_open: 0,
            due: false,
        }
    );
    assert_eq!(
        rig.staged_state(&token, &id.to_string()).await,
        "AWAITING_APPROVAL"
    );
    rig.let_back_off_run_out().await;
    api::relay::resend_approvals(&refusing, &rig.pool).await;
    assert_eq!(refusing.calls(), 1, "a refused approval is not sent again");
}

/// An unreachable host is not asked every pass: each unknown outcome
/// doubles the write's delay from the pass interval up to the five-minute
/// cap, a pass before the delay runs out sends nothing, and the schedule
/// lives in the row, so a pass of a freshly started process keeps it.
///
/// The re-send backs off from the pass interval to its cap, and the back-off survives a restart.
/// ´claim:pending:the-re-send-backs-off-to-its-cap-across-restarts´
#[sqlx::test(migrations = "../../migrations")]
async fn the_resend_backs_off_to_its_cap_across_restarts(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (id, signature, _) = rig.signed_post(&token, &key).await;
    let lost = Scripted::new(&rig, HostScript::Lost);
    let _ = api::relay::submit_approval(&lost, &rig.pool, id, signature).await;
    assert_eq!(lost.calls(), 1);

    let mut delays = Vec::new();
    for _ in 0..10 {
        rig.let_back_off_run_out().await;
        let pass = api::relay::resend_approvals(&lost, &rig.pool).await;
        assert_eq!(pass.unknown, vec![id], "{pass:?}");
        let row = rig.resend_row(id).await;
        assert!(!row.due, "the next re-send waits its delay");
        delays.push(row.delay_secs.expect("a delay"));
    }
    assert_eq!(delays, vec![4, 8, 16, 32, 64, 128, 256, 300, 300, 300]);
    assert_eq!(lost.calls(), 11);

    let restarted = Scripted::new(&rig, HostScript::Answers);
    let pass = api::relay::resend_approvals(&restarted, &rig.pool).await;
    assert!(pass.accepted.is_empty(), "{pass:?}");
    assert_eq!(restarted.calls(), 0, "the delay outlives the process");
    assert_eq!(
        rig.staged_state(&token, &id.to_string()).await,
        "APPROVAL_UNCONFIRMED"
    );
}

/// Two passes at once — two processes, or the loop and a CLI — never send
/// the same write twice: the claim commits the next delay under the row
/// version both read, so the second finds nothing to claim.
///
/// Two passes at once re-send a write once.
/// ´claim:pending:two-passes-at-once-re-send-a-write-once´
#[sqlx::test(migrations = "../../migrations")]
async fn two_passes_at_once_resend_a_write_once(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (id, signature, _) = rig.signed_post(&token, &key).await;
    let _ = api::relay::submit_approval(
        &Scripted::new(&rig, HostScript::Lost),
        &rig.pool,
        id,
        signature,
    )
    .await;
    rig.let_back_off_run_out().await;

    let mut host = Scripted::new(&rig, HostScript::Answers);
    host.pause = std::time::Duration::from_millis(300);
    let (first, second) = tokio::join!(
        api::relay::resend_approvals(&host, &rig.pool),
        api::relay::resend_approvals(&host, &rig.pool),
    );
    assert_eq!(host.calls(), 1, "{first:?} {second:?}");
    assert_eq!(first.accepted.len() + second.accepted.len(), 1);
    assert_eq!(rig.staged_state(&token, &id.to_string()).await, "RELAYING");
}

/// The device's own re-send stays valid beside the server's: both send
/// the same approval at once, the host's approve is idempotent, each
/// answer is recorded as itself, the write reads RELAYING with no send
/// left open, the next pass deletes the bytes, and the act lands once.
///
/// A device re-send racing the server's settles the write once.
/// ´claim:pending:a-device-re-send-racing-the-server-s-settles-the-write-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_device_resend_racing_the_servers_settles_the_write_once(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let (id, signature, act_id) = rig.signed_post(&token, &key).await;
    let _ = api::relay::submit_approval(
        &Scripted::new(&rig, HostScript::Lost),
        &rig.pool,
        id,
        signature.clone(),
    )
    .await;
    rig.let_back_off_run_out().await;

    let mut host = Scripted::new(&rig, HostScript::Answers);
    host.pause = std::time::Duration::from_millis(300);
    let (device, server) = tokio::join!(
        api::relay::submit_approval(&host, &rig.pool, id, signature),
        api::relay::resend_approvals(&host, &rig.pool),
    );
    device.expect("the device's re-send is answered");
    assert!(server.errors.is_empty(), "{server:?}");
    assert!(host.calls() >= 1);
    assert_eq!(rig.staged_state(&token, &id.to_string()).await, "RELAYING");
    assert_eq!(rig.host_status(&act_id).await.as_deref(), Some("approved"));
    assert!(
        rig.approval_marks(&act_id).await.0,
        "the acceptance is recorded"
    );

    let host = api::l1::StandInBoundary(rig.standin.clone());
    api::relay::resend_approvals(&host, &rig.pool).await;
    assert_eq!(rig.resend_row(id).await.bytes, None);
    rig.close_and_ingest().await;
    assert_eq!(rig.staged_state(&token, &id.to_string()).await, "LANDED");
    let landed: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM mirror_records WHERE record_id = $1")
            .bind(&act_id)
            .fetch_one(&rig.pool)
            .await
            .expect("counts");
    assert_eq!(landed, 1);
}

/// The bytes go at every stop the row records, without a send: an
/// acceptance recorded by the device's own relay, the act's landing, the
/// write's expiry. A redaction's reap is no stop: the reduced act can
/// still land, and its bytes stay.
///
/// The bytes are deleted at every stop the row records, without a re-send.
/// ´claim:pending:the-bytes-are-deleted-at-every-recorded-stop´
#[sqlx::test(migrations = "../../migrations")]
async fn the_bytes_are_deleted_at_every_recorded_stop(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, key) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let host = Scripted::new(&rig, HostScript::Answers);

    let (accepted, signature, _) = rig.signed_post(&token, &key).await;
    api::relay::submit_approval(&host, &rig.pool, accepted, signature)
        .await
        .expect("relays");
    assert!(rig.resend_row(accepted).await.bytes.is_some());
    let pass = api::relay::resend_approvals(&host, &rig.pool).await;
    assert_eq!(
        pass.stopped,
        vec![(accepted, api::relay::ResendStop::Accepted)]
    );
    assert_eq!(rig.resend_row(accepted).await.bytes, None);

    let (landed, signature, _) = rig.signed_post(&token, &key).await;
    let taken = LostAnswer {
        inner: api::l1::StandInBoundary(rig.standin.clone()),
        takes: true,
    };
    let _ = api::relay::submit_approval(&taken, &rig.pool, landed, signature).await;
    rig.close_and_ingest().await;
    assert_eq!(
        rig.staged_state(&token, &landed.to_string()).await,
        "LANDED"
    );
    assert_eq!(
        rig.resend_row(landed).await.bytes,
        None,
        "the ingestion pass that promoted it deleted them"
    );

    let (reaped, signature, reaped_act) = rig.signed_post(&token, &key).await;
    let lost = Scripted::new(&rig, HostScript::Lost);
    let _ = api::relay::submit_approval(&lost, &rig.pool, reaped, signature).await;
    let mut conn = rig.pool.acquire().await.expect("conn");
    postgres_store::staged::reap_payload(&mut conn, &reaped_act)
        .await
        .expect("reaps");
    drop(conn);
    let (expired, signature, _) = rig.signed_post(&token, &key).await;
    let _ = api::relay::submit_approval(&lost, &rig.pool, expired, signature).await;
    sqlx::query("UPDATE staged_writes SET state = 'expired', expired_epoch = 0 WHERE id = $1")
        .bind(expired)
        .execute(&rig.pool)
        .await
        .expect("expires");
    rig.let_back_off_run_out().await;
    let pass = api::relay::resend_approvals(&host, &rig.pool).await;
    assert_eq!(
        pass.stopped,
        vec![(expired, api::relay::ResendStop::Expired)],
        "{pass:?}"
    );
    assert_eq!(rig.resend_row(expired).await.bytes, None);
    assert_eq!(pass.accepted, vec![reaped], "a reaped write is re-sent");
    assert!(
        rig.resend_row(reaped).await.bytes.is_none(),
        "and stops on its answer"
    );
    assert_eq!(
        host.calls(),
        2,
        "the first write's own relay, and the reaped one's re-send"
    );
}
