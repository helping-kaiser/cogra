//! The stance control, end to end through the real HTTP surface
//! (roadmap.md slice 2.2): the one generic `prepareStance` toward any
//! passive node, the raw-edge semantic — a record carries exactly the
//! values picked, never a delta against the bundle (design.md §8.1) —
//! the read-side bundle fold and its projection (design.md §8.2), and
//! the severance gesture that nets a bundle to `(0,0)` with as many
//! counter-records as the conviction takes (feed-ranking.md §8.1).

use std::sync::Arc;

use axum::body::Body;
use axum::http::Request;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use common::l1::Family;
use common::l1::census::LegRole;
use common::l1::client::ActorKey;
use common::l1::handshake::{
    ActApproval, EpochPackage, PublishedLeg, PublishedRecord, SealAttestation,
};
use common::l1::identifier::{ActId, NodeId};
use common::l1::wire;
use http_body_util::BodyExt;
use l1_standin::StandIn;
use postgres_store::{PgPool, mirror};
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

mod rig;
use rig::{MEMBER_PASSWORD, TestMailer};

const GC: i64 = 8;

struct Rig {
    app: axum::Router,
    pool: PgPool,
    standin: StandIn,
}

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

    /// The whole path for a batch of prepared writes, to landed.
    async fn land(&self, token: &str, key: &ActorKey, writes: &Value) {
        let signed = self.pre_sign(token, key, writes).await;
        self.approve(token, key, &signed).await;
        self.close_and_ingest().await;
    }

    async fn landed_post(&self, token: &str, key: &ActorKey, title: &str) -> String {
        let prepared = self
            .gql(
                Some(token),
                PREPARE_POST,
                json!({ "input": {
                    "title": title,
                    "content": "a body",
                    "license": { "attribution": 1.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                }}),
            )
            .await;
        let node = prepared["preparePost"]["node"]
            .as_str()
            .expect("node")
            .to_string();
        self.land(token, key, &prepared["preparePost"]["writes"])
            .await;
        node
    }

    async fn landed_comment(&self, token: &str, key: &ActorKey, target: &str) -> String {
        let prepared = self
            .gql(
                Some(token),
                PREPARE_COMMENT,
                json!({ "input": {
                    "target": target,
                    "content": "a reply",
                    "license": { "attribution": 0.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                    "pInterest": 0.1,
                }}),
            )
            .await;
        let node = prepared["prepareComment"]["node"]
            .as_str()
            .expect("node")
            .to_string();
        self.land(token, key, &prepared["prepareComment"]["writes"])
            .await;
        node
    }

    async fn prepare_stance(&self, token: &str, target: &str, p_d: f64, p_i: f64) -> Value {
        self.gql(
            Some(token),
            PREPARE_STANCE,
            json!({ "input": { "target": target, "pDirected": p_d, "pInterest": p_i }}),
        )
        .await
    }

    /// A stance driven all the way to landed.
    async fn land_stance(&self, token: &str, key: &ActorKey, target: &str, p_d: f64, p_i: f64) {
        let prepared = self.prepare_stance(token, target, p_d, p_i).await;
        assert_eq!(
            prepared["prepareStance"]["userErrors"]
                .as_array()
                .expect("array"),
            &Vec::<Value>::new(),
            "stance refused: {prepared}"
        );
        self.land(token, key, &prepared["prepareStance"]["writes"])
            .await;
    }

    async fn prepare_severance(&self, token: &str, target: &str) -> Value {
        self.gql(
            Some(token),
            PREPARE_SEVERANCE,
            json!({ "input": { "target": target }}),
        )
        .await
    }

    /// The viewer's bundle toward a person, with an optional pick.
    async fn user_bundle(&self, token: &str, id: &str, pick: Option<(f64, f64)>) -> Value {
        let pick = match pick {
            Some((p_d, p_i)) => json!({ "pDirected": p_d, "pInterest": p_i }),
            None => Value::Null,
        };
        let data = self
            .gql(
                Some(token),
                r#"query($id: UUID!, $pick: StancePickInput) {
                     user(id: $id) { viewerStance(pick: $pick) { ...B } }
                   }
                   fragment B on StanceBundle {
                     pDirected pInterest rawPDirected rawPInterest
                     recordCount inert severed severanceCost
                     projected { pDirected pInterest inert severed }
                   }"#,
                json!({ "id": id, "pick": pick }),
            )
            .await;
        data["user"]["viewerStance"].clone()
    }

    async fn post_bundle(&self, token: &str, id: &str, include_pending: bool) -> Value {
        let data = self
            .gql(
                Some(token),
                r#"query($id: UUID!, $ip: Boolean!) {
                     post(id: $id) {
                       viewerStance(includePending: $ip) {
                         pDirected pInterest recordCount severed severanceCost
                       }
                     }
                   }"#,
                json!({ "id": id, "ip": include_pending }),
            )
            .await;
        data["post"]["viewerStance"].clone()
    }

    async fn comment_bundle(&self, token: &str, id: &str) -> Value {
        let data = self
            .gql(
                Some(token),
                r#"query($id: UUID!) {
                     comment(id: $id) {
                       viewerStance { pDirected pInterest recordCount }
                     }
                   }"#,
                json!({ "id": id }),
            )
            .await;
        data["comment"]["viewerStance"].clone()
    }

    /// The author's landed stance records toward one target, as the
    /// chronicle shows them — the raw authored parameters.
    async fn stance_records(&self, author: &Uuid) -> Vec<Value> {
        let listing = self
            .gql(
                None,
                r#"query($a: UUID!) {
                     records(author: $a, first: 50) {
                       edges { node { id family pDirected pInterest severed } }
                     }
                   }"#,
                json!({ "a": author.to_string() }),
            )
            .await;
        listing["records"]["edges"]
            .as_array()
            .expect("edges")
            .iter()
            .filter(|e| e["node"]["family"] == "OPINION" || e["node"]["family"] == "AFFINITY")
            .cloned()
            .collect()
    }
}

const PREPARE_POST: &str = r#"mutation($input: PreparePostInput!) {
  preparePost(input: $input) {
    node writes { id canonicalProposal } userErrors { code message field }
  }
}"#;

const PREPARE_COMMENT: &str = r#"mutation($input: PrepareCommentInput!) {
  prepareComment(input: $input) {
    node writes { id canonicalProposal } userErrors { code message field }
  }
}"#;

const PREPARE_STANCE: &str = r#"mutation($input: PrepareStanceInput!) {
  prepareStance(input: $input) {
    writes { id canonicalProposal } userErrors { code message field }
  }
}"#;

const PREPARE_SEVERANCE: &str = r#"mutation($input: PrepareSeveranceInput!) {
  prepareSeverance(input: $input) {
    writes { id canonicalProposal } userErrors { code message field }
  }
}"#;

fn f(v: &Value) -> f64 {
    v.as_f64().unwrap_or_else(|| panic!("not a number: {v}"))
}

/// Every passive node kind takes the same gesture; this is the Profile
/// target.
///
/// Every passive node kind takes the same stance gesture.
/// ´claim:stance:one-gesture-for-every-passive-kind´
#[sqlx::test(migrations = "../../migrations")]
async fn a_stance_lands_toward_a_profile(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;

    rig.land_stance(&token, &ak, &target_id.to_string(), 0.4, 0.6)
        .await;

    let bundle = rig.user_bundle(&token, &target_id.to_string(), None).await;
    assert_eq!(f(&bundle["pDirected"]), 0.4);
    assert_eq!(f(&bundle["pInterest"]), 0.6);
    assert_eq!(bundle["recordCount"], 1);
}

/// (´claim:stance:one-gesture-for-every-passive-kind´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_stance_lands_toward_a_post(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post").await;

    rig.land_stance(&token, &ak, &post, -0.5, 0.25).await;

    let bundle = rig.post_bundle(&token, &post, true).await;
    assert_eq!(f(&bundle["pDirected"]), -0.5);
    assert_eq!(f(&bundle["pInterest"]), 0.25);
    assert_eq!(bundle["recordCount"], 1);
}

/// (´claim:stance:one-gesture-for-every-passive-kind´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_stance_lands_toward_a_comment(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post").await;
    let comment = rig.landed_comment(&token, &ak, &post).await;

    rig.land_stance(&token, &ak, &comment, 0.75, -0.2).await;

    let bundle = rig.comment_bundle(&token, &comment).await;
    assert_eq!(f(&bundle["pDirected"]), 0.75);
    assert_eq!(f(&bundle["pInterest"]), -0.2);
}

/// A stance toward a target that is not there is refused.
/// ´claim:stance:an-unknown-target-is-refused´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unknown_target_is_refused(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let refused = rig
        .prepare_stance(&token, &Uuid::new_v4().to_string(), 0.1, 0.1)
        .await;
    assert_eq!(
        refused["prepareStance"]["userErrors"][0]["code"], "BAD_INPUT",
        "{refused}"
    );
    assert_eq!(
        refused["prepareStance"]["userErrors"][0]["field"],
        json!(["target"])
    );
    assert!(refused["prepareStance"]["writes"].is_null());
}

/// With no viewer at all, an acting mutation is a transport fault rather
/// than a userError (api-spec.md "Conventions").
///
/// With no viewer at all an acting mutation is a transport fault rather than a user error.
/// ´claim:stance:acting-without-a-viewer-is-a-transport-fault´
#[sqlx::test(migrations = "../../migrations")]
async fn a_guest_cannot_stance(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;

    let refused = rig
        .gql_raw(
            None,
            PREPARE_STANCE,
            json!({ "input": {
                "target": target_id.to_string(), "pDirected": 0.1, "pInterest": 0.1
            }}),
        )
        .await;
    assert!(refused.get("errors").is_some(), "{refused}");
}

/// The record carries the picked values verbatim. Under the superseded
/// intended-net-state semantics the second record would have carried the
/// delta (0.2, 0.2) so the bundle would net to the stated (0.7, 0.7);
/// here it carries the picked (0.7, 0.7) and the bundle sums to (1.2,
/// 1.2), clipped to (1, 1). This test fails under delta semantics.
///
/// A stance record carries the values the author picked verbatim, never a delta computed against what the bundle already nets to.
/// ´claim:stance:a-record-carries-the-pick-not-a-delta´
#[sqlx::test(migrations = "../../migrations")]
async fn a_stance_record_carries_the_picked_values_not_a_delta(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 0.5, 0.5).await;
    rig.land_stance(&token, &ak, &target, 0.7, 0.7).await;

    let records = rig.stance_records(&author_id).await;
    assert_eq!(
        records.len(),
        2,
        "two records, not one rewritten: {records:?}"
    );
    let mut authored: Vec<f64> = records.iter().map(|r| f(&r["node"]["pDirected"])).collect();
    authored.sort_by(|a, b| a.partial_cmp(b).expect("ordered"));
    assert_eq!(
        authored,
        vec![0.5, 0.7],
        "each record carries exactly what was picked"
    );

    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(f(&bundle["pDirected"]), 1.0);
    assert_eq!(bundle["recordCount"], 2);
}

/// Restating the same pick is a further record, never a refusal — the
/// backend no longer knows what the bundle "already nets to".
///
/// (´claim:stance:a-record-carries-the-pick-not-a-delta´)
#[sqlx::test(migrations = "../../migrations")]
async fn restating_the_same_pick_is_a_further_record(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 0.3, 0.3).await;
    rig.land_stance(&token, &ak, &target, 0.3, 0.3).await;

    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(bundle["recordCount"], 2);
    assert!((f(&bundle["pDirected"]) - 0.6).abs() < 1e-9);
}

/// A finding, pinned as the server answers today (the retry hazard,
/// audit defect 5): `prepareStance` keeps no in-flight guard, so a second
/// prepare of the same pick toward the same person while the first is
/// sealed and awaits its approval stages a second Opinion, and the first
/// stays where it was. Because a record carries the pick and the bundle
/// is the sum of its records, landing both doubles the pick: one choice
/// of (0.4, 0.2) reads back as (0.8, 0.2 × 2).
///
/// A second stance prepare while the first awaits approval stages a second Opinion, and the bundle reads the sum of both once they land.
/// ´claim:stance:a-second-prepare-in-flight-stages-a-second-record´
#[sqlx::test(migrations = "../../migrations")]
async fn a_second_stance_prepare_while_the_first_awaits_approval_sums_twice(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();
    const STATE: &str = r#"query($id: UUID!) { stagedWrite(id: $id) { state } }"#;

    let first = rig.prepare_stance(&token, &target, 0.4, 0.2).await;
    assert_eq!(first["prepareStance"]["userErrors"], json!([]), "{first}");
    let first_signed = rig
        .pre_sign(&token, &ak, &first["prepareStance"]["writes"])
        .await;
    assert_eq!(first_signed.len(), 1);
    let state = rig
        .gql(Some(&token), STATE, json!({ "id": first_signed[0].id }))
        .await;
    assert_eq!(state["stagedWrite"]["state"], "AWAITING_APPROVAL");

    let second = rig.prepare_stance(&token, &target, 0.4, 0.2).await;
    assert_eq!(second["prepareStance"]["userErrors"], json!([]), "{second}");
    let second_writes = &second["prepareStance"]["writes"];
    assert_eq!(second_writes.as_array().expect("writes").len(), 1);
    assert_ne!(
        second_writes[0]["id"], first_signed[0].id,
        "a second staged Opinion, not the first handed back"
    );
    let state = rig
        .gql(Some(&token), STATE, json!({ "id": first_signed[0].id }))
        .await;
    assert_eq!(
        state["stagedWrite"]["state"], "AWAITING_APPROVAL",
        "the first attempt stays parked beside the second"
    );

    rig.approve(&token, &ak, &first_signed).await;
    rig.land(&token, &ak, second_writes).await;
    for id in [json!(first_signed[0].id), second_writes[0]["id"].clone()] {
        let state = rig.gql(Some(&token), STATE, json!({ "id": id })).await;
        assert_eq!(state["stagedWrite"]["state"], "LANDED", "{id}");
    }

    let records = rig.stance_records(&author_id).await;
    assert_eq!(records.len(), 2, "two Opinion records: {records:?}");
    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(bundle["recordCount"], 2);
    assert!((f(&bundle["pDirected"]) - 0.8).abs() < 1e-9, "{bundle}");
    assert!((f(&bundle["pInterest"]) - 0.4).abs() < 1e-9, "{bundle}");
}

/// A counter-pick walks the bundle back without erasing the history.
///
/// A counter-pick walks the bundle back without erasing the history behind it.
/// ´claim:stance:a-counter-pick-walks-the-bundle-back´
#[sqlx::test(migrations = "../../migrations")]
async fn a_counter_pick_walks_the_bundle_back(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 0.5, 0.5).await;
    rig.land_stance(&token, &ak, &target, -0.5, -0.5).await;

    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(f(&bundle["pDirected"]), 0.0);
    assert_eq!(f(&bundle["pInterest"]), 0.0);
    assert_eq!(bundle["severed"], true, "the bundle nets to (0,0)");
    assert_eq!(bundle["recordCount"], 2, "both records still stand");
}

/// The `Dimension` scalar refuses out-of-range input at parse time, so
/// this never reaches the resolver: it is a transport fault, not a
/// userError.
///
/// A stance parameter outside the scalar's range is refused at parse time and never reaches the resolver.
/// ´claim:stance:an-out-of-range-parameter-is-a-transport-fault´
#[sqlx::test(migrations = "../../migrations")]
async fn stance_parameters_outside_the_range_are_refused(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let refused = rig
        .gql_raw(
            Some(&token),
            PREPARE_STANCE,
            json!({ "input": {
                "target": target_id.to_string(), "pDirected": 1.5, "pInterest": 0.1
            }}),
        )
        .await;
    assert!(refused.get("errors").is_some(), "{refused}");
}

/// User-authored values lie on the hundredths grid (edges.md §1), and the
/// server holds the line the clients' snapping draws: an off-grid pick is
/// refused at parse time, the double one step past a grid point included.
/// A grid pick — however it was typed — passes.
///
/// A stance parameter off the hundredths grid is refused at parse time, and a grid value passes.
/// ´claim:stance:an-off-grid-parameter-is-a-transport-fault´
#[sqlx::test(migrations = "../../migrations")]
async fn stance_parameters_off_the_grid_are_refused(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;

    for (p_d, p_i) in [(0.333, 0.1), (0.1, 0.005), (0.30000000000000004, 0.1)] {
        let refused = rig
            .gql_raw(
                Some(&token),
                PREPARE_STANCE,
                json!({ "input": {
                    "target": target_id.to_string(), "pDirected": p_d, "pInterest": p_i
                }}),
            )
            .await;
        assert!(refused.get("errors").is_some(), "({p_d}, {p_i}): {refused}");
    }
    let prepared = rig
        .prepare_stance(&token, &target_id.to_string(), -0.37, 1.0)
        .await;
    assert_eq!(
        prepared["prepareStance"]["userErrors"],
        json!([]),
        "{prepared}"
    );
}

/// The known-dirty pattern through the whole stack: two records of 0.1 and
/// 0.2 sum to exactly 0.3 — floating point says 0.30000000000000004 — so
/// the readout, the projection and the landed walk-back all reach exact
/// zero, and the bundle reads severed with nothing left to sever.
///
/// A bundle of dirty float members reads, projects and walks back to exact zero.
/// ´claim:stance:a-dirty-bundle-walks-back-to-exact-zero´
#[sqlx::test(migrations = "../../migrations")]
async fn a_dirty_bundle_walks_back_to_exact_zero(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 0.1, 0.1).await;
    rig.land_stance(&token, &ak, &target, 0.2, 0.2).await;
    let bundle = rig.user_bundle(&token, &target, Some((-0.3, -0.3))).await;
    assert_eq!(f(&bundle["rawPDirected"]), 0.3, "{bundle}");
    assert_eq!(f(&bundle["rawPInterest"]), 0.3);
    assert_eq!(bundle["projected"]["severed"], true, "{bundle}");

    rig.land_stance(&token, &ak, &target, -0.3, -0.3).await;
    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(f(&bundle["rawPDirected"]), 0.0, "{bundle}");
    assert_eq!(f(&bundle["rawPInterest"]), 0.0);
    assert_eq!(bundle["severed"], true);
    assert_eq!(bundle["severanceCost"], 0);
    assert_eq!(bundle["recordCount"], 3, "nothing was erased");
}

/// An empty bundle reads as zero and costs nothing to sever. It is not
/// severed: nothing was ever walked back.
///
/// An empty bundle reads as zero, is not severed, and costs nothing to sever.
/// ´claim:stance:an-empty-bundle-is-free´
#[sqlx::test(migrations = "../../migrations")]
async fn an_empty_bundle_reads_as_zero_and_costs_no_severance(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let bundle = rig.user_bundle(&token, &target_id.to_string(), None).await;
    assert_eq!(f(&bundle["pDirected"]), 0.0);
    assert_eq!(bundle["recordCount"], 0);
    assert_eq!(bundle["inert"], true);
    assert_eq!(bundle["severed"], false, "nothing was walked back");
    assert_eq!(bundle["severanceCost"], 0);
    assert!(bundle["projected"].is_null(), "no pick, no projection");
}

/// The contract after an empty sign (api-spec.md "The read-side bundle
/// fold"): a `(0, 0)`
/// opinion signed where nothing stands counts as a record, the bundle
/// stays at `(0, 0)` and is not severed, and the walk-back stays
/// available at the cost of one record — which `prepareSeverance` stages
/// as one `(0, 0)` record.
///
/// An empty sign counts as a record, leaves the bundle at zero unsevered, and its walk-back costs and stages one record.
/// ´claim:stance:an-empty-sign-reads-unsevered-at-cost-one´
#[sqlx::test(migrations = "../../migrations")]
async fn an_empty_sign_reads_unsevered_at_cost_one(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    let projected = rig.user_bundle(&token, &target, Some((0.0, 0.0))).await;
    assert_eq!(
        projected["projected"]["severed"], true,
        "the landing flag reads the pair alone: {projected}"
    );

    rig.land_stance(&token, &ak, &target, 0.0, 0.0).await;
    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(bundle["recordCount"], 1, "the record counts: {bundle}");
    assert_eq!(f(&bundle["pDirected"]), 0.0);
    assert_eq!(f(&bundle["pInterest"]), 0.0);
    assert_eq!(f(&bundle["rawPDirected"]), 0.0);
    assert_eq!(f(&bundle["rawPInterest"]), 0.0);
    assert_eq!(bundle["severed"], false, "an empty sign walks nothing back");
    assert_eq!(bundle["severanceCost"], 1, "the walk-back stays available");

    let walk_back = rig.prepare_severance(&token, &target).await;
    let writes = walk_back["prepareSeverance"]["writes"]
        .as_array()
        .unwrap_or_else(|| panic!("the walk-back is refused: {walk_back}"));
    assert_eq!(writes.len(), 1, "the quoted cost is the batch: {walk_back}");
}

/// Severance stays a `(0, 0)` landing over anything standing: an ordinary
/// walk-back reads severed and has nothing left to stage. An empty sign
/// over it — nothing stands, so the record is the empty sign's — leaves
/// the bundle saying nothing, walkable at one record. A bundle at zero on
/// one axis only is inert, standing, never severed.
///
/// An empty sign over a walk-back leaves the bundle unsevered, and a one-zero bundle is inert and never severed.
/// ´claim:stance:an-empty-sign-over-a-walk-back-reads-unsevered´
#[sqlx::test(migrations = "../../migrations")]
async fn an_empty_sign_over_a_walk_back_reads_unsevered(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let (other_id, _) = rig.seed_member("other", "other@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 1.0, 1.0).await;
    rig.land_stance(&token, &ak, &target, -1.0, -1.0).await;
    let severed = rig.user_bundle(&token, &target, None).await;
    assert_eq!(severed["recordCount"], 2);
    assert_eq!(severed["severed"], true, "{severed}");
    assert_eq!(severed["severanceCost"], 0);
    let refused = rig.prepare_severance(&token, &target).await;
    assert_eq!(
        refused["prepareSeverance"]["userErrors"][0]["code"], "BAD_INPUT",
        "nothing left to walk back: {refused}"
    );

    rig.land_stance(&token, &ak, &target, 0.0, 0.0).await;
    let over = rig.user_bundle(&token, &target, None).await;
    assert_eq!(over["recordCount"], 3);
    assert_eq!(over["severed"], false, "{over}");
    assert_eq!(over["severanceCost"], 1);

    let other = other_id.to_string();
    rig.land_stance(&token, &ak, &other, 0.1, 0.5).await;
    rig.land_stance(&token, &ak, &other, -0.1, 0.0).await;
    let one_zero = rig.user_bundle(&token, &other, None).await;
    assert_eq!(f(&one_zero["pDirected"]), 0.0);
    assert_eq!(f(&one_zero["pInterest"]), 0.5);
    assert_eq!(one_zero["inert"], true);
    assert_eq!(one_zero["severed"], false, "{one_zero}");
    assert_eq!(one_zero["severanceCost"], 1, "⌈0.5⌉");
}

/// The open case (open-questions.md Q60): an empty sign, then its
/// walk-back — a second `(0, 0)` record over a standing that says
/// nothing. Every record says nothing, so the bundle reads not severed.
///
/// (´claim:stance:an-empty-sign-reads-unsevered-at-cost-one´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_bundle_of_only_empty_records_reads_unsevered(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 0.0, 0.0).await;
    let walk_back = rig.prepare_severance(&token, &target).await;
    rig.land(&token, &ak, &walk_back["prepareSeverance"]["writes"])
        .await;
    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(bundle["recordCount"], 2, "{bundle}");
    assert_eq!(bundle["severed"], false);
    assert_eq!(bundle["severanceCost"], 1);
}

/// A row draws one record's pair without the bundle, so the record says
/// which `(0, 0)` it is: `severed` on the record that walked the bundle
/// back, never on a record that says nothing, null on a record that
/// folds into no stance bundle.
///
/// A chronicle row says whether its record walked the bundle back, and an empty sign's row never does.
/// ´claim:stance:a-chronicle-row-says-whether-it-walked-back´
#[sqlx::test(migrations = "../../migrations")]
async fn a_chronicle_row_says_whether_it_walked_back(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (author_id, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.landed_post(&token, &ak, "A post").await;
    rig.land_stance(&token, &ak, &target, 0.4, 0.4).await;
    rig.land_stance(&token, &ak, &target, -0.4, -0.4).await;
    rig.land_stance(&token, &ak, &target, 0.0, 0.0).await;

    let rows = rig.stance_records(&author_id).await;
    let read: Vec<(f64, f64, Value)> = rows
        .iter()
        .map(|e| {
            let node = &e["node"];
            (
                f(&node["pDirected"]),
                f(&node["pInterest"]),
                node["severed"].clone(),
            )
        })
        .collect();
    assert_eq!(
        read,
        vec![
            (0.0, 0.0, json!(false)),
            (-0.4, -0.4, json!(true)),
            (0.4, 0.4, json!(false)),
        ],
        "newest first: the empty sign, the walk-back, the opinion"
    );

    let all = rig
        .gql(
            None,
            r#"query($a: UUID!) {
                 records(author: $a, first: 50) { edges { node { family severed } } }
               }"#,
            json!({ "a": author_id.to_string() }),
        )
        .await;
    let others: Vec<&Value> = all["records"]["edges"]
        .as_array()
        .expect("edges")
        .iter()
        .map(|edge| &edge["node"])
        .filter(|node| node["family"] != "OPINION" && node["family"] != "AFFINITY")
        .collect();
    assert!(
        !others.is_empty(),
        "the post's Publish record is listed: {all}"
    );
    for node in others {
        assert!(
            node["severed"].is_null(),
            "folds into no stance bundle: {node}"
        );
    }
}

/// The clip is the read rule, not the storage. A bundle carrying more
/// conviction than `±1` still has to serve that history: clients fold
/// the landing locally under the drag and price severance off the sum
/// (design.md §8.3), and neither is derivable from the clipped pair. The
/// bundle here sums to (2.4, 1.5), driving both axes past the clip.
///
/// The clip is the read rule and not the storage, so a bundle past it still serves the raw history clients fold locally and price severance off.
/// ´claim:stance:the-raw-history-is-served-past-the-clip´
#[sqlx::test(migrations = "../../migrations")]
async fn the_raw_sums_serve_what_the_fold_clips(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    for _ in 0..3 {
        rig.land_stance(&token, &ak, &target, 0.8, 0.5).await;
    }

    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(f(&bundle["pDirected"]), 1.0, "the fold clips: {bundle}");
    assert_eq!(f(&bundle["pInterest"]), 1.0);
    assert!(
        (f(&bundle["rawPDirected"]) - 2.4).abs() < 1e-9,
        "the raw sum does not: {bundle}"
    );
    assert!((f(&bundle["rawPInterest"]) - 1.5).abs() < 1e-9);
    assert_eq!(bundle["recordCount"], 3);
}

/// Severance is priced off the sum: `⌈max(|Σ_d|, |Σ_i|)⌉`. Serving the
/// raw pair is what lets a cost surface state that number without
/// asking the backend to price a bundle it is already showing. Checked
/// inside the clip, past it, and past it on the negative side.
///
/// Severance is priced off the raw sum, so a cost surface can state the number without asking the backend to price a bundle it is already showing.
/// ´claim:stance:severance-is-priced-off-the-raw-sum´
#[sqlx::test(migrations = "../../migrations")]
async fn severance_cost_agrees_with_the_served_raw_sums(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    for (handle, p_d, p_i, reps) in [("a", 0.4, 0.6, 1), ("b", 0.8, 0.5, 3), ("c", -0.9, -0.2, 3)] {
        let (id, _) = rig
            .seed_member(handle, &format!("{handle}@example.com"))
            .await;
        let target = id.to_string();
        for _ in 0..reps {
            rig.land_stance(&token, &ak, &target, p_d, p_i).await;
        }

        let bundle = rig.user_bundle(&token, &target, None).await;
        let raw_d = f(&bundle["rawPDirected"]);
        let raw_i = f(&bundle["rawPInterest"]);
        let expected = raw_d.abs().max(raw_i.abs()).ceil() as i64;
        assert_eq!(
            bundle["severanceCost"], expected,
            "⌈max(|{raw_d}|, |{raw_i}|)⌉ for {handle}: {bundle}"
        );
    }
}

/// The projection answers where a candidate stance would land the bundle,
/// and asking leaves current standing untouched.
///
/// A projection answers where a candidate stance would land the bundle, and asking leaves current standing untouched.
/// ´claim:stance:a-projection-asks-without-committing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pick_projects_where_the_bundle_lands(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 0.5, 0.5).await;

    let bundle = rig.user_bundle(&token, &target, Some((0.1, 0.1))).await;
    assert_eq!(f(&bundle["pDirected"]), 0.5);
    let projected = &bundle["projected"];
    assert!((f(&projected["pDirected"]) - 0.6).abs() < 1e-9);
    assert_eq!(projected["inert"], false);
    assert_eq!(projected["severed"], false);
}

/// One `(+1, +1)` edge plus a new `(-1, -1)` nets to zero, and the
/// control has to say so before the pick is committed (design.md §8.2).
///
/// A projection names a severance before it is authored, so a control can say a pick would net to nothing before it is committed.
/// ´claim:stance:a-projection-names-severance-in-advance´
#[sqlx::test(migrations = "../../migrations")]
async fn a_projection_can_name_severance_before_it_is_authored(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 1.0, 1.0).await;

    let bundle = rig.user_bundle(&token, &target, Some((-1.0, -1.0))).await;
    assert_eq!(bundle["projected"]["severed"], true);
    assert_eq!(bundle["projected"]["inert"], true);
}

/// Connection returns to zero while valence stays live: the stance then
/// carries nothing, and the projection has to say so (edges.md §1).
///
/// A projection flags an axis returned to zero, the stance then carrying nothing on it.
/// ´claim:stance:a-projection-flags-an-inert-axis´
#[sqlx::test(migrations = "../../migrations")]
async fn a_projection_flags_an_inert_axis(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 0.4, 0.4).await;

    let bundle = rig.user_bundle(&token, &target, Some((0.1, -0.4))).await;
    assert_eq!(bundle["projected"]["inert"], true);
    assert_eq!(bundle["projected"]["severed"], false);
}

/// The fold never nets across authors (layer1-interface.md §11.3), so one
/// viewer's stance toward a target leaves another's bundle at zero.
///
/// The fold never nets across authors, so one viewer's stance leaves another's bundle at zero.
/// ´claim:stance:a-bundle-is-per-viewer´
#[sqlx::test(migrations = "../../migrations")]
async fn the_bundle_is_per_viewer(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    rig.seed_member("other", "other@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let other = rig.log_in("other@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 0.8, 0.8).await;

    let theirs = rig.user_bundle(&other, &target, None).await;
    assert_eq!(f(&theirs["pDirected"]), 0.0);
    assert_eq!(theirs["recordCount"], 0);
}

/// A bundle is somebody's, so a viewerless read has none to serve.
/// ´claim:stance:a-viewerless-read-has-no-bundle´
#[sqlx::test(migrations = "../../migrations")]
async fn a_guest_reads_no_bundle(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;

    let data = rig
        .gql(
            None,
            r#"query($id: UUID!) { user(id: $id) { viewerStance { pDirected } } }"#,
            json!({ "id": target_id.to_string() }),
        )
        .await;
    assert!(data["user"]["viewerStance"].is_null());
}

/// The L1 view and the L2 view are the reader's choice: a stance still in
/// flight counts in the pending-inclusive read and not in the landed one.
/// It is in flight from the approval: pre-signed alone it is in neither
/// view.
///
/// The landed view and the pending-inclusive one are the reader's choice, a stance still in flight counting in the second and not the first.
/// ´claim:stance:the-two-views-are-the-readers-choice´
#[sqlx::test(migrations = "../../migrations")]
async fn the_pending_view_counts_what_is_still_in_flight(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post").await;

    let prepared = rig.prepare_stance(&token, &post, 0.6, 0.6).await;
    let signed = rig
        .pre_sign(&token, &ak, &prepared["prepareStance"]["writes"])
        .await;
    let unapproved = rig.post_bundle(&token, &post, true).await;
    assert_eq!(unapproved["recordCount"], 0, "not approved: {unapproved}");

    rig.approve(&token, &ak, &signed).await;
    let l2 = rig.post_bundle(&token, &post, true).await;
    assert_eq!(f(&l2["pDirected"]), 0.6, "the L2 view counts it");
    assert_eq!(l2["recordCount"], 1);

    let l1 = rig.post_bundle(&token, &post, false).await;
    assert_eq!(f(&l1["pDirected"]), 0.0, "the L1 view does not");
    assert_eq!(l1["recordCount"], 0);
}

/// A signing whose approval is refused leaves the pick out of the shown
/// standing and of the landing a pick projects. The staged write lives on
/// and its approval can still be taken, so a walk-back nets it all the
/// same, and the raw sums and the cost say so.
///
/// A pick whose approval was refused is not in the shown standing but in what a walk-back nets, and is shown once its approval is taken.
/// ´claim:stance:a-refused-pick-is-shown-nowhere-and-still-netted´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pick_whose_approval_was_refused_is_not_shown_and_still_netted(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();
    let prepared = rig.prepare_stance(&token, &target, 0.4, 0.4).await;
    let signed = rig
        .pre_sign(&token, &ak, &prepared["prepareStance"]["writes"])
        .await;
    let refused = rig
        .gql(
            Some(&token),
            "mutation($input: ApproveActsInput!) {
               approveActs(input: $input) { userErrors { code } }
             }",
            json!({ "input": { "approvals": [{
                "stagedWriteId": signed[0].id,
                "signature": B64.encode([0u8; 64]),
            }]}}),
        )
        .await;
    assert_eq!(
        refused["approveActs"]["userErrors"][0]["code"], "SIGNATURE_INVALID",
        "{refused}"
    );

    let bundle = rig.user_bundle(&token, &target, Some((-0.4, -0.4))).await;
    assert_eq!(rig.staged_state(&signed[0].id).await, "awaiting_approval");
    assert_eq!(bundle["recordCount"], 0, "{bundle}");
    assert_eq!(f(&bundle["pDirected"]), 0.0);
    assert_eq!(f(&bundle["projected"]["pDirected"]), -0.4);
    assert_eq!(bundle["projected"]["severed"], false);
    assert_eq!(f(&bundle["rawPDirected"]), 0.4, "to net: {bundle}");
    assert_eq!(bundle["severanceCost"], 1);
    let severed = rig.prepare_severance(&token, &target).await;
    let counters = proposals(&severed["prepareSeverance"]["writes"]);
    assert_eq!(counters.len(), 1, "{severed}");
    assert_eq!((counters[0].body.p_d, counters[0].body.p_i), (-0.4, -0.4));

    rig.approve(&token, &ak, &signed).await;
    let bundle = rig.user_bundle(&token, &target, Some((-0.4, -0.4))).await;
    assert_eq!(bundle["recordCount"], 1, "{bundle}");
    assert_eq!(f(&bundle["pDirected"]), 0.4);
    assert_eq!(bundle["projected"]["severed"], true);
}

/// A landed record is counted once, not twice — the staged row stays
/// behind in `landed` state and must not be added to the mirror's sum.
///
/// A landed record is counted once: the staged row stays behind in its landed state and must not be added to the mirror's sum.
/// ´claim:stance:a-landed-record-counts-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_landed_stance_is_not_double_counted(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post").await;

    rig.land_stance(&token, &ak, &post, 0.4, 0.4).await;

    let bundle = rig.post_bundle(&token, &post, true).await;
    assert_eq!(f(&bundle["pDirected"]), 0.4);
    assert_eq!(bundle["recordCount"], 1);
}

/// (´claim:stance:severance-stages-as-many-records-as-it-needs´)
#[sqlx::test(migrations = "../../migrations")]
async fn severance_nets_a_short_bundle_in_one_record(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 0.5, 0.5).await;

    let severed = rig.prepare_severance(&token, &target).await;
    let writes = severed["prepareSeverance"]["writes"]
        .as_array()
        .expect("writes");
    assert_eq!(writes.len(), 1, "one counter-record suffices: {severed}");
    rig.land(&token, &ak, &severed["prepareSeverance"]["writes"])
        .await;

    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(f(&bundle["pDirected"]), 0.0);
    assert_eq!(f(&bundle["pInterest"]), 0.0);
    assert_eq!(bundle["severed"], true);
}

/// A bundle carrying more conviction than one record can walk back needs
/// several, each its own priced act (feed-ranking.md §8.1). The valence
/// sum here is 2.4, past what a single record can cancel.
///
/// Severance stages as many priced counter-records as the bundle's conviction requires, one being enough only when one is enough.
/// ´claim:stance:severance-stages-as-many-records-as-it-needs´
#[sqlx::test(migrations = "../../migrations")]
async fn severance_of_a_long_bundle_stages_a_batch(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    for _ in 0..3 {
        rig.land_stance(&token, &ak, &target, 0.8, 0.5).await;
    }
    let before = rig.user_bundle(&token, &target, None).await;
    assert_eq!(before["severanceCost"], 3, "⌈2.4⌉ counter-records");

    let severed = rig.prepare_severance(&token, &target).await;
    let writes = severed["prepareSeverance"]["writes"]
        .as_array()
        .expect("writes");
    assert_eq!(
        writes.len(),
        3,
        "the batch is the gesture's cost: {severed}"
    );

    rig.land(&token, &ak, &severed["prepareSeverance"]["writes"])
        .await;
    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(f(&bundle["pDirected"]), 0.0, "netted exactly");
    assert_eq!(f(&bundle["pInterest"]), 0.0);
    assert_eq!(bundle["severed"], true);
    assert_eq!(bundle["recordCount"], 6, "nothing was erased");
}

/// Severing a bundle that has already netted away is refused, there being nothing left to walk back.
/// ´claim:stance:severing-a-netted-bundle-is-refused´
#[sqlx::test(migrations = "../../migrations")]
async fn severing_an_already_netted_bundle_is_refused(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let refused = rig.prepare_severance(&token, &target_id.to_string()).await;
    assert_eq!(
        refused["prepareSeverance"]["userErrors"][0]["code"], "BAD_INPUT",
        "{refused}"
    );
    assert!(refused["prepareSeverance"]["writes"].is_null());
}

/// (´claim:stance:an-unknown-target-is-refused´)
#[sqlx::test(migrations = "../../migrations")]
async fn severance_toward_an_unknown_target_is_refused(pool: PgPool) {
    let rig = Rig::new(pool).await;
    rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;

    let refused = rig
        .prepare_severance(&token, &Uuid::new_v4().to_string())
        .await;
    assert_eq!(
        refused["prepareSeverance"]["userErrors"][0]["field"],
        json!(["target"]),
        "{refused}"
    );
}

/// (´claim:stance:one-gesture-for-every-passive-kind´)
#[sqlx::test(migrations = "../../migrations")]
async fn severance_works_toward_content_too(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post").await;

    rig.land_stance(&token, &ak, &post, 0.9, 0.9).await;
    let severed = rig.prepare_severance(&token, &post).await;
    rig.land(&token, &ak, &severed["prepareSeverance"]["writes"])
        .await;

    let bundle = rig.post_bundle(&token, &post, true).await;
    assert_eq!(f(&bundle["pDirected"]), 0.0);
    assert_eq!(bundle["severed"], true);
}

/// A walk-back nets the author's own acts from their first signature, so
/// one asked while a stance is signed once covers it too: the sum reaches
/// 1.4 on both axes, so the batch is ⌈1.4⌉ = 2 counter-records. The raw
/// sums and the cost it is quoted by are the ones it nets, where the shown
/// pair, count and projection leave the unapproved stance out.
///
/// Severance computes against the pending-inclusive view, so a sever issued while a stance is in flight covers it too.
/// ´claim:stance:severance-covers-what-is-in-flight´
#[sqlx::test(migrations = "../../migrations")]
async fn severance_counts_a_stance_still_in_flight(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();

    rig.land_stance(&token, &ak, &target, 0.5, 0.5).await;
    let inflight = rig.prepare_stance(&token, &target, 0.9, 0.9).await;
    let signed = rig
        .pre_sign(&token, &ak, &inflight["prepareStance"]["writes"])
        .await;

    let quote = rig.user_bundle(&token, &target, Some((0.1, 0.1))).await;
    assert_eq!(f(&quote["pDirected"]), 0.5, "shown: {quote}");
    assert_eq!(quote["recordCount"], 1);
    assert_eq!(f(&quote["projected"]["pDirected"]), 0.6);
    assert_eq!(f(&quote["rawPDirected"]), 1.4, "to net: {quote}");
    assert_eq!(f(&quote["rawPInterest"]), 1.4);
    assert_eq!(quote["severanceCost"], 2);
    let severed = rig.prepare_severance(&token, &target).await;
    let counters = proposals(&severed["prepareSeverance"]["writes"]);
    assert_eq!(
        counters
            .iter()
            .map(|c| (c.body.p_d, c.body.p_i))
            .collect::<Vec<_>>(),
        [(-1.0, -1.0), (-0.4, -0.4)],
        "exactly the quoted sums, in the quoted records: {severed}"
    );

    rig.approve(&token, &ak, &signed).await;
    let quote = rig.user_bundle(&token, &target, None).await;
    assert_eq!(f(&quote["rawPDirected"]), 1.4, "the same once approved");
    assert_eq!(quote["severanceCost"], 2);
    assert_eq!(quote["recordCount"], 2);
}

/// The proposals a prepare handed back, decoded as the device decodes
/// them before signing.
fn proposals(writes: &Value) -> Vec<common::l1::handshake::Proposal> {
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

impl Rig {
    /// A pick staged and pre-signed but never approved: one a walk-back
    /// nets, and able only to expire. Returns its act id and its staged
    /// write id.
    async fn in_flight_stance(
        &self,
        token: &str,
        key: &ActorKey,
        target: &str,
        p_d: f64,
        p_i: f64,
    ) -> (ActId, String) {
        let prepared = self.prepare_stance(token, target, p_d, p_i).await;
        let writes = &prepared["prepareStance"]["writes"];
        let signed = self.pre_sign(token, key, writes).await;
        (proposals(writes)[0].body.act_id(), signed[0].id.clone())
    }

    async fn staged_state(&self, id: &str) -> String {
        sqlx::query_scalar::<_, String>("SELECT state FROM staged_writes WHERE id = $1::uuid")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .expect("reads the state")
    }

    async fn prepared_epoch(&self, id: &str) -> i64 {
        sqlx::query_scalar::<_, i64>("SELECT prepared_epoch FROM staged_writes WHERE id = $1::uuid")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .expect("reads the epoch")
    }
}

/// The counter-records net the pending-inclusive bundle, so every
/// still-in-flight record in it is one they net, and each is declared —
/// the landed record is not, since it orders nothing (the citation
/// withdrawal's rule).
///
/// (´claim:stance:a-walk-back-lands-only-behind-what-it-nets´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_walk_back_declares_the_in_flight_opinions_it_nets(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post").await;
    rig.land_stance(&token, &ak, &post, 0.5, 0.5).await;
    let (first, _) = rig.in_flight_stance(&token, &ak, &post, 0.2, 0.2).await;
    let (second, _) = rig.in_flight_stance(&token, &ak, &post, 0.2, 0.2).await;

    let severed = rig.prepare_severance(&token, &post).await;
    let counters = proposals(&severed["prepareSeverance"]["writes"]);
    assert_eq!(counters.len(), 1, "⌈0.9⌉ counter-records: {severed}");
    assert_eq!(
        counters[0].deps,
        common::l1::handshake::canonical_dep_list([first, second]),
        "both in-flight opinions, in canonical order, and nothing landed"
    );
}

/// The behaviour the declaration buys. The bundle stands at one landed
/// pick plus one in flight; the walk-back nets both and is approved. The
/// pick in flight never lands, so no close orders the walk-back either,
/// and when the pick expires the walk-back expires with it, before its
/// own horizon: the landed bundle stays where it stood, and the author's
/// own read never nets to the negation of a pick that never landed.
///
/// A walk-back lands only behind the opinions it nets, and expires with them.
/// ´claim:stance:a-walk-back-lands-only-behind-what-it-nets´
#[sqlx::test(migrations = "../../migrations")]
async fn a_walk_back_of_an_opinion_that_never_lands_never_lands_either(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post").await;
    rig.land_stance(&token, &ak, &post, 0.5, 0.5).await;
    let (_, netted) = rig.in_flight_stance(&token, &ak, &post, 0.5, 0.5).await;
    rig.close_and_ingest().await;

    let severed = rig.prepare_severance(&token, &post).await;
    let writes = &severed["prepareSeverance"]["writes"];
    assert_eq!(proposals(writes).len(), 1, "⌈1.0⌉ counter-records");
    let counter = writes[0]["id"].as_str().expect("id").to_string();
    rig.land(&token, &ak, writes).await;

    assert_ne!(
        rig.staged_state(&counter).await,
        "landed",
        "no close orders the walk-back ahead of the pick it nets"
    );
    let landed = rig.post_bundle(&token, &post, false).await;
    assert_eq!(
        f(&landed["pDirected"]),
        0.5,
        "the landed bundle is untouched"
    );

    let horizon = rig.prepared_epoch(&netted).await + GC;
    assert!(
        rig.prepared_epoch(&counter).await + GC > horizon,
        "the walk-back's own horizon is later, so only the cascade expires it now"
    );
    postgres_store::staged::expire_due(&rig.pool, horizon, GC)
        .await
        .expect("expires");
    assert_eq!(rig.staged_state(&netted).await, "expired");
    assert_eq!(rig.staged_state(&counter).await, "expired");
    let own = rig.post_bundle(&token, &post, true).await;
    assert_eq!(f(&own["pDirected"]), 0.5, "never past (0, 0) into −0.5");
    assert_eq!(
        f(&rig.post_bundle(&token, &post, false).await["pDirected"]),
        0.5
    );
}

/// The same for a pick that is itself approved: it targets a post whose own
/// approval never comes, so no close orders the pick or the walk-back that
/// nets it, and when the post expires both expire with it, before their own
/// horizon.
///
/// (´claim:stance:a-walk-back-lands-only-behind-what-it-nets´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_walk_back_of_an_approved_opinion_that_never_lands_expires_with_it(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let prepared = rig
        .gql(
            Some(&token),
            PREPARE_POST,
            json!({ "input": {
                "title": "A post",
                "content": "a body",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
            }}),
        )
        .await;
    let post = prepared["preparePost"]["node"]
        .as_str()
        .expect("node")
        .to_string();
    let minted = rig
        .pre_sign(&token, &ak, &prepared["preparePost"]["writes"])
        .await;
    rig.close_and_ingest().await;
    let pick = rig.prepare_stance(&token, &post, 0.5, 0.5).await;
    let pick = rig
        .pre_sign(&token, &ak, &pick["prepareStance"]["writes"])
        .await;
    rig.approve(&token, &ak, &pick).await;
    let netted = pick[0].id.clone();

    let severed = rig.prepare_severance(&token, &post).await;
    let writes = &severed["prepareSeverance"]["writes"];
    assert_eq!(proposals(writes).len(), 1, "⌈0.5⌉ counter-records");
    let counter = writes[0]["id"].as_str().expect("id").to_string();
    rig.land(&token, &ak, writes).await;

    assert_ne!(
        rig.staged_state(&counter).await,
        "landed",
        "no close orders the walk-back ahead of the pick it nets"
    );
    assert_ne!(rig.staged_state(&netted).await, "landed");
    let own = rig.post_bundle(&token, &post, true).await;
    assert_eq!(own["recordCount"], 2, "both are in flight: {own}");
    assert_eq!(f(&own["pDirected"]), 0.0);
    let landed = rig.post_bundle(&token, &post, false).await;
    assert_eq!(landed["recordCount"], 0, "nothing landed: {landed}");

    let horizon = rig.prepared_epoch(&minted[0].id).await + GC;
    for later in [&netted, &counter] {
        assert!(
            rig.prepared_epoch(later).await + GC > horizon,
            "its own horizon is later, so only the cascade expires it now"
        );
    }
    let target: String = sqlx::query_scalar("SELECT target FROM staged_writes WHERE id = $1::uuid")
        .bind(&netted)
        .fetch_one(&rig.pool)
        .await
        .expect("reads the target");
    postgres_store::staged::expire_due(&rig.pool, horizon, GC)
        .await
        .expect("expires");
    assert_eq!(rig.staged_state(&netted).await, "expired");
    assert_eq!(rig.staged_state(&counter).await, "expired");
    let own = postgres_store::stance::standing(
        &rig.pool,
        &ak.address(),
        Family::Opinion,
        &target,
        postgres_store::stance::BundleView::IncludingPending,
    )
    .await
    .expect("reads the standing");
    assert_eq!(
        (own.sum.p_d, own.sum.records),
        (0.0, 0),
        "never past (0, 0) into −0.5"
    );
}

/// Both are signed once when the walk-back is prepared. Approved in either
/// order, the walk-back lands behind the pick it nets in the same close,
/// and the bundle reads severed.
///
/// A walk-back approved before the pick it nets still lands, behind it.
/// ´claim:stance:a-walk-back-lands-behind-the-picks-it-nets´
#[sqlx::test(migrations = "../../migrations")]
async fn a_walk_back_lands_behind_the_opinions_it_nets(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    for walk_back_first in [true, false] {
        let post = rig.landed_post(&token, &ak, "A post").await;
        let prepared = rig.prepare_stance(&token, &post, 0.6, 0.6).await;
        let pick = rig
            .pre_sign(&token, &ak, &prepared["prepareStance"]["writes"])
            .await;

        let severed = rig.prepare_severance(&token, &post).await;
        assert_eq!(
            severed["prepareSeverance"]["userErrors"],
            json!([]),
            "a pick signed once is one to take back"
        );
        let walk_back = rig
            .pre_sign(&token, &ak, &severed["prepareSeverance"]["writes"])
            .await;
        let (first, second) = if walk_back_first {
            (&walk_back, &pick)
        } else {
            (&pick, &walk_back)
        };
        rig.approve(&token, &ak, first).await;
        rig.approve(&token, &ak, second).await;
        let own = rig.post_bundle(&token, &post, true).await;
        assert_eq!(f(&own["pDirected"]), 0.0, "both approved: {own}");
        rig.close_and_ingest().await;

        for write in pick.iter().chain(&walk_back) {
            assert_eq!(rig.staged_state(&write.id).await, "landed");
        }
        let bundle = rig.post_bundle(&token, &post, false).await;
        assert_eq!(f(&bundle["pDirected"]), 0.0);
        assert_eq!(bundle["severed"], true);
    }
}

/// A walk-back signed once and left there is still one: a second one of the
/// same opinion is refused, so the two can never both land. What is shown
/// keeps the opinion until the walk-back is approved, while the figures a
/// walk-back is quoted and checked by already have nothing left to net.
///
/// A walk-back signed once and not yet approved refuses a second one of the same opinion, and approved later it lands the bundle on nothing.
/// ´claim:stance:a-walk-back-signed-once-refuses-a-second´
#[sqlx::test(migrations = "../../migrations")]
async fn a_walk_back_signed_once_refuses_a_second(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let (target_id, _) = rig.seed_member("target", "target@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let target = target_id.to_string();
    rig.land_stance(&token, &ak, &target, 0.5, 0.5).await;
    let first = rig.prepare_severance(&token, &target).await;
    let first = rig
        .pre_sign(&token, &ak, &first["prepareSeverance"]["writes"])
        .await;

    let second = rig.prepare_severance(&token, &target).await;
    assert_eq!(
        second["prepareSeverance"]["userErrors"][0]["code"], "BAD_INPUT",
        "the first already nets it: {second}"
    );
    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(f(&bundle["pDirected"]), 0.5, "shown: {bundle}");
    assert_eq!(bundle["recordCount"], 1);
    assert_eq!(bundle["severed"], false);
    assert_eq!(f(&bundle["rawPDirected"]), 0.0, "to net: {bundle}");
    assert_eq!(f(&bundle["rawPInterest"]), 0.0);
    assert_eq!(bundle["severanceCost"], 0);

    rig.approve(&token, &ak, &first).await;
    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(bundle["severed"], true, "{bundle}");
    rig.close_and_ingest().await;
    let bundle = rig.user_bundle(&token, &target, None).await;
    assert_eq!(f(&bundle["pDirected"]), 0.0);
    assert_eq!(bundle["recordCount"], 2);
    assert_eq!(bundle["severed"], true);
}

const PREPARE_POST_EDIT: &str = r#"mutation($input: PreparePostEditInput!) {
  preparePostEdit(input: $input) {
    node writes { id canonicalProposal } userErrors { code message field }
  }
}"#;

impl Rig {
    async fn post_backing(&self, token: Option<&str>, id: &str, include_pending: bool) -> Value {
        let data = self
            .gql(
                token,
                r#"query($id: UUID!, $ip: Boolean!) {
                     post(id: $id) {
                       viewerBacking(includePending: $ip) {
                         rawPDirected pDirected recordCount
                       }
                     }
                   }"#,
                json!({ "id": id, "ip": include_pending }),
            )
            .await;
        data["post"]["viewerBacking"].clone()
    }

    async fn post_graph_id(&self, id: &str) -> String {
        let data = self
            .gql(
                None,
                "query($id: UUID!) { post(id: $id) { graphId } }",
                json!({ "id": id }),
            )
            .await;
        data["post"]["graphId"].as_str().expect("graphId").into()
    }

    /// Lands records authored by `author` straight into the mirror as the
    /// next epoch — the way to author a Publish carrying a pick, which no
    /// prepare path writes yet.
    async fn land_mirror_records(&self, author: &str, records: Vec<(u64, Family, f64)>, to: &str) {
        let epoch = mirror::last_ingested_epoch(&self.pool)
            .await
            .expect("cursor")
            + 1;
        for (seq, family, _) in &records {
            if *family == Family::Publish {
                sqlx::query(
                    "INSERT INTO act_payloads (act_id, payload, content_nonce, content_salt)
                     VALUES ($1, '\\x01', '\\x02', '\\x03')
                     ON CONFLICT (act_id) DO NOTHING",
                )
                .bind(
                    ActId::new(author, *seq, *family)
                        .expect("act id")
                        .to_string(),
                )
                .execute(&self.pool)
                .await
                .expect("a Publish is carried, so its record is payload-marked");
            }
        }
        let records = records
            .into_iter()
            .enumerate()
            .map(|(index, (seq, family, p_d))| PublishedRecord {
                act_id: ActId::new(author, seq, family).expect("act id"),
                attestation: SealAttestation::default(),
                approval: ActApproval::unverified(
                    &ActId::new(author, seq, family).expect("act id"),
                ),
                author: author.to_string(),
                family,
                epoch,
                act_time: epoch * 100 + index as i64,
                position: index as i64 + 1,
                payload_witness: vec![0; 32],
                legs: vec![PublishedLeg {
                    role: LegRole::Binary,
                    source: NodeId::Addr(author.to_string()),
                    target: NodeId::parse(to).expect("node id"),
                    p_d,
                    p_i: 1.0,
                    tau: 0.5,
                }],
            })
            .collect();
        mirror::ingest_epoch(
            &self.pool,
            &EpochPackage {
                epoch,
                asserted_at: chrono::DateTime::from_timestamp(1_850_000_000 + epoch * 60, 0)
                    .expect("instant"),
                records,
                closure: Default::default(),
            },
        )
        .await
        .expect("ingests");
    }
}

/// The creator reads the Publish bundle they authored the post with — a
/// read `viewerStance` cannot make, since it excludes the payload-marked
/// records every Publish is. The two views split on what has landed, an
/// edit adds a record to the sum, and a landed record counts once.
///
/// The author's Publish bundle counts payload-marked records and splits on the reader's view of what has landed.
/// ´claim:stance:the-authors-publish-bundle-is-readable´
#[sqlx::test(migrations = "../../migrations")]
async fn the_creator_reads_the_publish_bundle_across_both_views(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let prepared = rig
        .gql(
            Some(&token),
            PREPARE_POST,
            json!({ "input": {
                "title": "A post",
                "content": "a body",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
            }}),
        )
        .await;
    let post = prepared["preparePost"]["node"]
        .as_str()
        .expect("node")
        .to_string();
    let signed = rig
        .pre_sign(&token, &ak, &prepared["preparePost"]["writes"])
        .await;

    let l2 = rig.post_backing(Some(&token), &post, true).await;
    assert_eq!(
        f(&l2["rawPDirected"]),
        0.1,
        "the L2 view counts the Publish in flight"
    );
    assert_eq!(l2["recordCount"], 1);
    let l1 = rig.post_backing(Some(&token), &post, false).await;
    assert_eq!(f(&l1["rawPDirected"]), 0.0, "the L1 view does not");
    assert_eq!(l1["recordCount"], 0);

    rig.approve(&token, &ak, &signed).await;
    rig.close_and_ingest().await;
    for view in [true, false] {
        let landed = rig.post_backing(Some(&token), &post, view).await;
        assert_eq!(f(&landed["rawPDirected"]), 0.1, "view {view}: counted once");
        assert_eq!(landed["recordCount"], 1);
    }

    let stance = rig.post_bundle(&token, &post, true).await;
    assert_eq!(
        stance["recordCount"], 0,
        "viewerStance excludes the payload-marked Publish this read counts"
    );

    let edit = rig
        .gql(
            Some(&token),
            PREPARE_POST_EDIT,
            json!({ "input": { "id": post, "content": "an edited body" }}),
        )
        .await;
    rig.land(&token, &ak, &edit["preparePostEdit"]["writes"])
        .await;
    let edited = rig.post_backing(Some(&token), &post, false).await;
    assert_eq!(edited["recordCount"], 2, "the edit's Publish joins the sum");
    assert_eq!(f(&edited["rawPDirected"]), 0.1);
}

/// The raw sum is served unclipped beside its clip, and only the creator's
/// Publish records toward this node sum: pick-carrying records land the
/// raw sum past 1 while the folded value stops at 1; an Opinion toward the
/// same post is a different family and never joins it.
///
/// The Publish bundle serves the unclipped sum beside its clip and sums nothing but the creator's Publish records toward the post.
/// ´claim:stance:the-publish-bundle-serves-both-sides-of-the-fold´
#[sqlx::test(migrations = "../../migrations")]
async fn the_publish_bundle_serves_the_raw_sum_beside_its_clip(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    let token = rig.log_in("author@example.com").await;
    let post = rig.landed_post(&token, &ak, "A post").await;
    let graph_id = rig.post_graph_id(&post).await;

    rig.land_mirror_records(
        &ak.address(),
        vec![
            (9001, Family::Publish, 0.7),
            (9002, Family::Publish, 0.6),
            (9003, Family::Opinion, 0.9),
        ],
        &graph_id,
    )
    .await;

    let backing = rig.post_backing(Some(&token), &post, false).await;
    assert_eq!(backing["recordCount"], 3);
    let raw = f(&backing["rawPDirected"]);
    assert!(
        (raw - 1.4).abs() < 1e-9,
        "raw sum 0.1 + 0.7 + 0.6, got {raw}"
    );
    assert_eq!(f(&backing["pDirected"]), 1.0, "the fold clips at 1");
}

/// Nobody but the post's creator reads the bundle: another member and a
/// guest get null.
///
/// The Publish bundle answers only the post's creator.
/// ´claim:stance:the-publish-bundle-is-the-creators-alone´
#[sqlx::test(migrations = "../../migrations")]
async fn only_the_creator_reads_the_publish_bundle(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_, ak) = rig.seed_member("author", "author@example.com").await;
    rig.seed_member("reader", "reader@example.com").await;
    let author_token = rig.log_in("author@example.com").await;
    let reader_token = rig.log_in("reader@example.com").await;
    let post = rig.landed_post(&author_token, &ak, "A post").await;

    let own = rig.post_backing(Some(&author_token), &post, true).await;
    assert_eq!(own["recordCount"], 1);
    let other = rig.post_backing(Some(&reader_token), &post, true).await;
    assert!(other.is_null(), "a non-creator reads null, got {other}");
    let guest = rig.post_backing(None, &post, true).await;
    assert!(guest.is_null(), "a guest reads null, got {guest}");
}
