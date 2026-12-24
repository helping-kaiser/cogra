//! Citations, end to end through the real HTTP surface (roadmap.md slice
//! 2.4): the Reference hyper-edge riding a creation batch, the whole-batch
//! solvency pre-check that either stages all of it or none of it, the
//! standalone citation and its withdrawal, and the reference row as the
//! read surface serves it — including the mention that must type as a
//! person for the render to reach a profile.

use std::sync::Arc;

use axum::body::Body;
use axum::http::Request;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use common::l1::client::ActorKey;
use common::l1::handshake::{Proposal, canonical_dep_list};
use common::l1::identifier::ActId;
use common::l1::wire;
use http_body_util::BodyExt;
use l1_standin::StandIn;
use postgres_store::PgPool;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

mod rig;
use rig::{MEMBER_PASSWORD, TestMailer};

const GC: i64 = 8;

/// The stand-in's act price in micro-units. The solvency tests fund an
/// author in multiples of it, so they state what they mean — "enough for
/// two acts, not three" — instead of a magic number.
const THETA_MICRO: i64 = l1_standin::REFERENCE_THETA_MICRO;

struct Citer {
    app: axum::Router,
    pool: PgPool,
    standin: StandIn,
}

struct SignedWrite {
    id: String,
    pre: common::l1::proposal::PreSigned,
    act: common::l1::proposal::SealedAct,
}

impl Citer {
    async fn new(pool: PgPool) -> Self {
        let mailer = Arc::new(TestMailer::default());
        let (app, standin) = rig::connect_info_app_with_standin(
            pool.clone(),
            mailer,
            api::ratelimit::RateLimitConfig::unlimited(),
        );
        Self { app, pool, standin }
    }

    async fn gql(&self, token: Option<&str>, query: &str, variables: Value) -> Value {
        let json = self.gql_raw(token, query, variables).await;
        assert!(
            json.get("errors").is_none(),
            "unexpected transport errors: {json}"
        );
        json["data"].clone()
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

    /// A member with a chosen θ endowment, in whole acts.
    async fn member_funded_for(&self, handle: &str, email: &str, acts: i64) -> (Uuid, ActorKey) {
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
            .credit_burn(&key.address(), acts * THETA_MICRO)
            .await
            .expect("burn");
        (id, key)
    }

    async fn member(&self, handle: &str, email: &str) -> (Uuid, ActorKey) {
        self.member_funded_for(handle, email, 200).await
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

    async fn pre_sign(&self, token: &str, key: &ActorKey, writes: &Value) -> Vec<SignedWrite> {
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
            signed.push(SignedWrite { id, pre, act });
        }
        signed
    }

    async fn approve(&self, token: &str, key: &ActorKey, signed: &[SignedWrite]) {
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

    async fn land(&self, token: &str, key: &ActorKey, writes: &Value) {
        let signed = self.pre_sign(token, key, writes).await;
        self.approve(token, key, &signed).await;
        self.close_and_ingest().await;
    }

    async fn prepare_post_citing(&self, token: &str, title: &str, references: Value) -> Value {
        self.gql(
            Some(token),
            PREPARE_POST,
            json!({ "input": {
                "title": title,
                "content": "a body",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "references": references,
            }}),
        )
        .await
    }

    /// A post carrying citations, driven all the way to landed.
    async fn landed_post_citing(
        &self,
        token: &str,
        key: &ActorKey,
        title: &str,
        references: Value,
    ) -> String {
        let prepared = self.prepare_post_citing(token, title, references).await;
        assert_eq!(
            refusals(&prepared, "preparePost"),
            Vec::<Value>::new(),
            "post refused: {prepared}"
        );
        let node = prepared["preparePost"]["node"]
            .as_str()
            .expect("node")
            .to_string();
        self.land(token, key, &prepared["preparePost"]["writes"])
            .await;
        node
    }

    async fn plain_post(&self, token: &str, key: &ActorKey, title: &str) -> String {
        self.landed_post_citing(token, key, title, json!([])).await
    }

    async fn cite_from(&self, token: &str, artifact: &str, target: &str, extra: Value) -> Value {
        let mut input = json!({ "artifact": artifact, "target": target });
        if let Some(fields) = extra.as_object() {
            let object = input.as_object_mut().expect("input object");
            for (k, v) in fields {
                object.insert(k.clone(), v.clone());
            }
        }
        self.gql(Some(token), PREPARE_REFERENCE, json!({ "input": input }))
            .await
    }

    /// One standalone citation, landed.
    async fn land_citation(
        &self,
        token: &str,
        key: &ActorKey,
        artifact: &str,
        target: &str,
        extra: Value,
    ) {
        let prepared = self.cite_from(token, artifact, target, extra).await;
        assert_eq!(
            refusals(&prepared, "prepareReference"),
            Vec::<Value>::new(),
            "citation refused: {prepared}"
        );
        self.land(token, key, &prepared["prepareReference"]["writes"])
            .await;
    }

    async fn references_of_post(&self, token: Option<&str>, post: &str) -> Value {
        let data = self
            .gql(token, POST_REFERENCES, json!({ "id": post }))
            .await;
        data["post"]["references"].clone()
    }

    /// A post stopped at its pre-commitment: pending content, readable to
    /// everyone, whose minting act has not landed. Returns the post's id
    /// and that act, plus the signed write so a test can land it later.
    async fn pending_post(
        &self,
        token: &str,
        key: &ActorKey,
        title: &str,
    ) -> (String, ActId, Vec<SignedWrite>) {
        let prepared = self.prepare_post_citing(token, title, json!([])).await;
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

    async fn landed_references_of_post(&self, token: &str, post: &str) -> Value {
        self.gql(
            Some(token),
            r#"query($id: UUID!) {
                 post(id: $id) { references(includePending: false) { targetId } }
               }"#,
            json!({ "id": post }),
        )
        .await["post"]["references"]
            .clone()
    }

    /// How many staged writes this author has in flight — the assertion
    /// behind "a refused batch leaves nothing behind".
    async fn writes_in_flight(&self, actor: Uuid) -> i64 {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1")
            .bind(actor)
            .fetch_one(&self.pool)
            .await
            .expect("counts")
    }
}

fn refusals(payload: &Value, mutation: &str) -> Vec<Value> {
    payload[mutation]["userErrors"]
        .as_array()
        .expect("userErrors array")
        .clone()
}

/// The proposals a prepare handed back, decoded as the device decodes
/// them before signing — what the deps assertions read.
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

fn families(payload: &Value, mutation: &str) -> Vec<String> {
    payload[mutation]["writes"]
        .as_array()
        .expect("writes array")
        .iter()
        .map(|w| w["family"].as_str().expect("family").to_string())
        .collect()
}

const PREPARE_POST: &str = r#"mutation($input: PreparePostInput!) {
  preparePost(input: $input) {
    node writes { id family canonicalProposal } userErrors { code message field }
  }
}"#;

const PREPARE_COMMENT: &str = r#"mutation($input: PrepareCommentInput!) {
  prepareComment(input: $input) {
    node writes { id family canonicalProposal } userErrors { code message field }
  }
}"#;

const PREPARE_REFERENCE: &str = r#"mutation($input: PrepareReferenceInput!) {
  prepareReference(input: $input) {
    writes { id family canonicalProposal } userErrors { code message field }
  }
}"#;

const WITHDRAW_REFERENCE: &str = r#"mutation($input: PrepareReferenceWithdrawalInput!) {
  prepareReferenceWithdrawal(input: $input) {
    writes { id family canonicalProposal } userErrors { code message field }
  }
}"#;

/// The reference row as a client renders it: enough of each target to
/// draw a chip, plus the raw identifier that is always there.
const POST_REFERENCES: &str = r#"query($id: UUID!) {
  post(id: $id) {
    references {
      targetId relevance support pending
      target {
        __typename
        ... on Post { id title { value } }
        ... on Comment { id }
        ... on User { id handle }
      }
    }
  }
}"#;

/// One priced act per citation, on top of the minting record — and the
/// citations come after the mint in relay order, because each declares it
/// as a dependency.
///
/// A creation batch stages one priced act per citation on top of the minting record, and the citations follow the mint in relay order because each depends on it.
/// ´claim:references:citations-ride-the-mint-in-relay-order´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_stages_one_act_per_declared_citation(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let (bob, _) = rig.member("bob", "bob@example.test").await;
    let cited = rig.plain_post(&token, &key, "cited").await;

    let prepared = rig
        .prepare_post_citing(
            &token,
            "citing",
            json!([{ "target": cited, "relevance": 0.1, "support": 0.1 }, { "target": bob, "relevance": 0.1, "support": 0.1 }]),
        )
        .await;

    assert_eq!(refusals(&prepared, "preparePost"), Vec::<Value>::new());
    assert_eq!(
        families(&prepared, "preparePost"),
        vec!["PUBLISH", "REFERENCE", "REFERENCE"],
        "the minting record leads; each citation is its own priced act"
    );
}

/// A Comment is a citing artifact like any other passive node, so the
/// same batch rides a reply.
///
/// (´claim:references:citations-ride-the-mint-in-relay-order´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_comment_stages_its_citations_too(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let parent = rig.plain_post(&token, &key, "parent").await;
    let cited = rig.plain_post(&token, &key, "cited").await;

    let prepared = rig
        .gql(
            Some(&token),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": parent,
                "content": "a reply that cites",
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.1,
                "references": [{ "target": cited, "relevance": 0.1, "support": 0.1 }],
            }}),
        )
        .await;

    assert_eq!(refusals(&prepared, "prepareComment"), Vec::<Value>::new());
    assert_eq!(
        families(&prepared, "prepareComment"),
        vec!["REVIEW", "REFERENCE"],
    );
}

/// Tags and citations batch together, and the whole thing is one gesture
/// to the author: 1 + 2 + 2 = 5 priced acts through one prepare.
///
/// Tags and citations batch into one gesture, priced together and prepared once.
/// ´claim:references:tags-and-citations-batch-into-one-gesture´
#[sqlx::test(migrations = "../../migrations")]
async fn tags_and_citations_batch_into_one_gesture(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let (bob, _) = rig.member("bob", "bob@example.test").await;
    let cited = rig.plain_post(&token, &key, "cited").await;

    let prepared = rig
        .gql(
            Some(&token),
            PREPARE_POST,
            json!({ "input": {
                "title": "both",
                "content": "a body",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "tags": [{ "name": "rust", "pDirected": 0.1, "pInterest": 1.0 }, { "name": "graphs", "pDirected": 0.1, "pInterest": 1.0 }],
                "references": [{ "target": cited, "relevance": 0.1, "support": 0.1 }, { "target": bob, "relevance": 0.1, "support": 0.1 }],
            }}),
        )
        .await;

    assert_eq!(refusals(&prepared, "preparePost"), Vec::<Value>::new());
    assert_eq!(
        families(&prepared, "preparePost"),
        vec!["PUBLISH", "TAG", "TAG", "REFERENCE", "REFERENCE"],
    );
}

/// A malformed batch must not leave half its acts in flight: the citation
/// check runs before the minting record is staged, so a refusal leaves
/// the author with nothing at all — not a post whose citations went
/// missing.
///
/// The citation check runs before the minting record is staged, so a refused batch leaves the author with nothing at all rather than a post whose citations went missing.
/// ´claim:references:a-refused-batch-stages-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_batch_refused_for_one_citation_stages_none_of_itself(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let before = rig.writes_in_flight(alice).await;

    let prepared = rig
        .prepare_post_citing(
            &token,
            "doomed",
            json!([{ "target": cited, "relevance": 0.1, "support": 0.1 }, { "target": Uuid::new_v4(), "relevance": 0.1, "support": 0.1 }]),
        )
        .await;

    let errors = refusals(&prepared, "preparePost");
    assert_eq!(errors.len(), 1, "{prepared}");
    assert_eq!(errors[0]["code"], "BAD_INPUT");
    assert_eq!(
        errors[0]["field"],
        json!(["references", "1", "target"]),
        "the refusal names the offending entry"
    );
    assert!(prepared["preparePost"]["writes"].is_null());
    assert_eq!(
        rig.writes_in_flight(alice).await,
        before,
        "not even the minting record was staged"
    );
}

/// The ten-citation cap is a batch fault, reported against the whole
/// field rather than against whichever entry sits at the limit.
///
/// (´claim:references:the-batch-cap-is-a-whole-batch-fault´)
#[sqlx::test(migrations = "../../migrations")]
async fn the_citation_cap_refuses_the_batch_as_a_batch(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let mut targets = Vec::new();
    for i in 0..11 {
        let target = rig.plain_post(&token, &key, &format!("t{i}")).await;
        targets.push(json!({ "target": target, "relevance": 0.1, "support": 0.1 }));
    }
    let before = rig.writes_in_flight(alice).await;

    let prepared = rig
        .prepare_post_citing(&token, "too many", json!(targets))
        .await;

    let errors = refusals(&prepared, "preparePost");
    assert_eq!(errors[0]["field"], json!(["references"]), "{prepared}");
    assert_eq!(rig.writes_in_flight(alice).await, before);
}

/// Either the balance carries the whole gesture or none of it is staged.
/// Without this the author reads one gesture and gets an arbitrary prefix
/// of it — a post whose citations silently went missing.
///
/// Bob is funded for exactly two acts, which is what makes the pair of
/// attempts a clean split: a post with one citation is two acts and goes
/// through, a post with two is three and is refused entire.
///
/// Either the balance carries the whole gesture or none of it stages, so an author never reads one gesture and gets an arbitrary prefix of it.
/// ´claim:references:the-balance-carries-the-whole-gesture-or-none´
#[sqlx::test(migrations = "../../migrations")]
async fn a_balance_that_cannot_carry_the_batch_refuses_all_of_it(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, alice_key) = rig.member("alice", "alice@example.test").await;
    let alice_token = rig.log_in("alice@example.test").await;
    let one = rig.plain_post(&alice_token, &alice_key, "one").await;
    let two = rig.plain_post(&alice_token, &alice_key, "two").await;

    let (bob, _) = rig.member_funded_for("bob", "bob@example.test", 2).await;
    let bob_token = rig.log_in("bob@example.test").await;

    let refused = rig
        .prepare_post_citing(
            &bob_token,
            "three acts",
            json!([{ "target": one, "relevance": 0.1, "support": 0.1 }, { "target": two, "relevance": 0.1, "support": 0.1 }]),
        )
        .await;
    let errors = refusals(&refused, "preparePost");
    assert_eq!(errors.len(), 1, "{refused}");
    assert_eq!(errors[0]["code"], "WRITE_RULE_FAILED");
    assert!(
        errors[0]["message"]
            .as_str()
            .expect("message")
            .contains("3 acts"),
        "the refusal quotes the batch it priced: {}",
        errors[0]["message"]
    );
    assert_eq!(
        rig.writes_in_flight(bob).await,
        0,
        "a batch refused for solvency stages nothing"
    );

    let accepted = rig
        .prepare_post_citing(
            &bob_token,
            "two acts",
            json!([{ "target": one, "relevance": 0.1, "support": 0.1 }]),
        )
        .await;
    assert_eq!(
        refusals(&accepted, "preparePost"),
        Vec::<Value>::new(),
        "what the balance does carry still goes through: {accepted}"
    );
}

/// Citing after publishing is what post.md §3 promises with "or later",
/// and the pair lands exactly as sent — the clients' pre-fill is a value
/// the user saw and signed, not one the server supplied.
///
/// (´claim:references:parameters-are-written-as-sent´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_standalone_citation_lands_its_parameters_as_signed(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;

    rig.land_citation(
        &token,
        &key,
        &carrier,
        &cited,
        json!({ "relevance": 0.1, "support": 0.1 }),
    )
    .await;

    let row = &rig.references_of_post(Some(&token), &carrier).await[0];
    assert_eq!(row["relevance"], json!(0.1), "as signed");
    assert_eq!(row["support"], json!(0.1));
}

/// A finding, pinned as the server answers today (the retry hazard,
/// audit defect 5): `prepareReference` keeps no in-flight guard, so a
/// second identical citation prepare while the first is sealed and awaits
/// its approval stages a second Reference, and both land. The fold sums
/// the author's (artifact, target) bundle before the clip, so the reader
/// still sees one citation, but at twice the signed pair: one choice of
/// (0.1, 0.1) reads back as (0.2, 0.2).
///
/// A second identical citation prepare while the first awaits approval stages a second Reference, and the row reads the sum of both once they land.
/// ´claim:references:a-second-prepare-in-flight-sums-the-citation-twice´
#[sqlx::test(migrations = "../../migrations")]
async fn a_second_citation_prepare_while_the_first_awaits_approval_sums_twice(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let pair = json!({ "relevance": 0.1, "support": 0.1 });

    let first = rig.cite_from(&token, &carrier, &cited, pair.clone()).await;
    assert_eq!(refusals(&first, "prepareReference"), Vec::<Value>::new());
    let first_signed = rig
        .pre_sign(&token, &key, &first["prepareReference"]["writes"])
        .await;
    assert_eq!(first_signed.len(), 1);
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "AWAITING_APPROVAL"
    );

    let second = rig.cite_from(&token, &carrier, &cited, pair).await;
    assert_eq!(refusals(&second, "prepareReference"), Vec::<Value>::new());
    let second_writes = &second["prepareReference"]["writes"];
    assert_eq!(second_writes.as_array().expect("writes").len(), 1);
    assert_eq!(second_writes[0]["family"], "REFERENCE");
    let second_id = second_writes[0]["id"].as_str().expect("id").to_string();
    assert_ne!(second_id, first_signed[0].id, "a second staged Reference");
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "AWAITING_APPROVAL",
        "the first attempt stays parked beside the second"
    );

    rig.approve(&token, &key, &first_signed).await;
    rig.land(&token, &key, second_writes).await;
    assert_eq!(
        rig.staged_state(&token, &first_signed[0].id).await,
        "LANDED"
    );
    assert_eq!(rig.staged_state(&token, &second_id).await, "LANDED");

    let rows = rig.references_of_post(None, &carrier).await;
    let rows = rows.as_array().expect("rows");
    assert_eq!(rows.len(), 1, "one citation row: {rows:?}");
    assert_eq!(rows[0]["target"]["id"], cited);
    assert_eq!(rows[0]["relevance"], json!(0.2), "the pair summed twice");
    assert_eq!(rows[0]["support"], json!(0.2));
    let count = rig
        .gql(
            None,
            r#"query($id: UUID!) { post(id: $id) { referenceCount } }"#,
            json!({ "id": carrier }),
        )
        .await;
    assert_eq!(count["post"]["referenceCount"], 1, "{count}");
}

/// The user signs only values they chose, so a citation missing either
/// parameter — standalone or in a creation batch — is refused by the
/// schema before any resolver runs, and nothing is staged.
///
/// A citation with a stance parameter left out is refused whole and nothing is staged.
/// ´claim:references:an-omitted-parameter-is-refused-whole´
#[sqlx::test(migrations = "../../migrations")]
async fn an_omitted_citation_parameter_refuses_the_whole_request(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let before = rig.writes_in_flight(alice).await;

    for (present, missing) in [
        (json!({ "support": 0.1 }), "relevance"),
        (json!({ "relevance": 0.1 }), "support"),
    ] {
        let mut standalone = json!({ "artifact": carrier, "target": cited });
        let mut nested = json!({ "target": cited });
        for object in [&mut standalone, &mut nested] {
            for (k, v) in present.as_object().expect("object") {
                object[k] = v.clone();
            }
        }

        let refused = rig
            .gql_raw(
                Some(&token),
                PREPARE_REFERENCE,
                json!({ "input": standalone }),
            )
            .await;
        assert!(refused["data"].is_null(), "no resolver ran: {refused}");
        assert!(
            refused["errors"][0]["message"]
                .as_str()
                .expect("message")
                .contains(missing),
            "the refusal names {missing}: {refused}"
        );

        let batch = rig
            .gql_raw(
                Some(&token),
                PREPARE_POST,
                json!({ "input": {
                    "title": "batch",
                    "content": "a body",
                    "license": { "attribution": 1.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                    "references": [nested],
                }}),
            )
            .await;
        assert!(batch["data"].is_null(), "no resolver ran: {batch}");
    }

    assert_eq!(
        rig.writes_in_flight(alice).await,
        before,
        "a refused request stages nothing"
    );
}

/// Withdrawal nets rather than declares, so its cost is the batch length —
/// and quoting that count is why the batch is assembled server-side
/// instead of letting a client author one negating record that would
/// silently under-net.
///
/// (´claim:references:withdrawal-costs-the-netting-batch´)
#[sqlx::test(migrations = "../../migrations")]
async fn withdrawing_a_citation_quotes_its_counter_record_count(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;

    for _ in 0..3 {
        rig.land_citation(
            &token,
            &key,
            &carrier,
            &cited,
            json!({ "relevance": 0.8, "support": 0.4 }),
        )
        .await;
    }

    let withdrawal = rig
        .gql(
            Some(&token),
            WITHDRAW_REFERENCE,
            json!({ "input": { "artifact": carrier, "target": cited }}),
        )
        .await;
    assert_eq!(
        refusals(&withdrawal, "prepareReferenceWithdrawal"),
        Vec::<Value>::new()
    );
    assert_eq!(
        families(&withdrawal, "prepareReferenceWithdrawal"),
        vec!["REFERENCE", "REFERENCE", "REFERENCE"],
        "⌈max(2.4, 1.2)⌉ counter-records, each its own priced act"
    );

    rig.land(
        &token,
        &key,
        &withdrawal["prepareReferenceWithdrawal"]["writes"],
    )
    .await;
    assert_eq!(
        rig.references_of_post(Some(&token), &carrier).await,
        json!([]),
        "a netted bundle leaves the reference row"
    );
}

/// A withdrawal's counter-records read WITHDRAWAL on the chronicle, every
/// one of the batch, while the citations they netted stay ORDINARY — the
/// act read off the bundle's shape, with no marker on the record. The
/// chronicle speaks it as `Withdrew a citation` (copy-voice), never as a
/// citation against.
///
/// A citation's withdrawal reads as its own act on every counter-record, read off the bundle's shape alone.
/// ´claim:references:a-withdrawal-reads-as-its-own-act´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawals_counter_records_read_as_withdrawal(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    for _ in 0..2 {
        rig.land_citation(
            &token,
            &key,
            &carrier,
            &cited,
            json!({ "relevance": 0.8, "support": 0.6 }),
        )
        .await;
    }
    let withdrawal = rig
        .gql(
            Some(&token),
            WITHDRAW_REFERENCE,
            json!({ "input": { "artifact": carrier, "target": cited }}),
        )
        .await;
    assert_eq!(
        families(&withdrawal, "prepareReferenceWithdrawal"),
        vec!["REFERENCE", "REFERENCE"],
        "⌈max(1.6, 1.2)⌉ counter-records"
    );
    rig.land(
        &token,
        &key,
        &withdrawal["prepareReferenceWithdrawal"]["writes"],
    )
    .await;

    let listing = rig
        .gql(
            None,
            r#"query($a: UUID!) {
                 records(author: $a, family: REFERENCE, first: 20) {
                   edges { node { act legs { role pDirected pInterest } } }
                 }
               }"#,
            json!({ "a": alice.to_string() }),
        )
        .await;
    let mut acts: Vec<(String, bool)> = listing["records"]["edges"]
        .as_array()
        .expect("edges")
        .iter()
        .map(|edge| {
            let node = &edge["node"];
            let negative = node["legs"]
                .as_array()
                .expect("legs")
                .iter()
                .any(|leg| leg["pDirected"].as_f64().expect("pDirected") < 0.0);
            (node["act"].as_str().expect("act").to_string(), negative)
        })
        .collect();
    acts.sort();
    assert_eq!(
        acts,
        vec![
            ("ORDINARY".to_string(), false),
            ("ORDINARY".to_string(), false),
            ("WITHDRAWAL".to_string(), true),
            ("WITHDRAWAL".to_string(), true),
        ],
        "the citations stay ordinary, their counter-records read the withdrawal: {listing}"
    );
}

/// (´claim:references:an-absent-citing-artifact-names-its-field´)
#[sqlx::test(migrations = "../../migrations")]
async fn citing_an_artifact_that_is_not_there_names_the_artifact_field(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let cited = rig.plain_post(&token, &key, "cited").await;

    let refused = rig
        .cite_from(
            &token,
            &Uuid::new_v4().to_string(),
            &cited,
            json!({ "relevance": 0.1, "support": 0.1 }),
        )
        .await;
    let errors = refusals(&refused, "prepareReference");
    assert_eq!(errors[0]["field"], json!(["artifact"]), "{refused}");
}

/// Both citation parameters span exactly the `Dimension` range, so an
/// out-of-range value is refused by the scalar before any resolver sees
/// it — and nothing is staged. This is the same reason `TagInput` range-
/// checks only its confidence, which is narrower than its scalar.
///
/// A citation parameter outside the range is refused by the scalar before any resolver sees it, so nothing is staged.
/// ´claim:references:an-out-of-range-parameter-never-reaches-the-resolver´
#[sqlx::test(migrations = "../../migrations")]
async fn a_parameter_outside_the_census_range_never_reaches_the_write_path(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let before = rig.writes_in_flight(alice).await;

    let refused = rig
        .gql_raw(
            Some(&token),
            PREPARE_REFERENCE,
            json!({ "input": {
                "artifact": carrier, "target": cited, "relevance": 0.1, "support": -1.5,
            }}),
        )
        .await;

    let message = refused["errors"][0]["message"]
        .as_str()
        .unwrap_or_else(|| panic!("expected a scalar refusal: {refused}"));
    assert!(message.contains("Dimension"), "{message}");
    assert_eq!(rig.writes_in_flight(alice).await, before);
}

/// The orientation trap, asserted through the whole stack: a citation
/// authored at (relevance, support) must read back at exactly that pair,
/// which it can only do if the gesture writes the act tuple and the fold
/// un-transposes the T-leg.
///
/// A citation authored at a pair of parameters reads back at exactly that pair, which holds only if the gesture writes the act tuple and the fold un-transposes the terminal leg.
/// ´claim:references:a-citation-reads-back-as-authored´
#[sqlx::test(migrations = "../../migrations")]
async fn the_reference_row_serves_relevance_and_support_the_right_way_round(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let carrier = rig
        .landed_post_citing(
            &token,
            &key,
            "carrier",
            json!([{ "target": cited, "relevance": -0.75, "support": 0.25 }]),
        )
        .await;

    let rows = rig.references_of_post(Some(&token), &carrier).await;
    assert_eq!(rows.as_array().expect("rows").len(), 1);
    assert_eq!(rows[0]["relevance"], json!(-0.75));
    assert_eq!(rows[0]["support"], json!(0.25));
    assert_eq!(rows[0]["target"]["__typename"], "Post");
    assert_eq!(rows[0]["target"]["title"]["value"], "cited");
}

/// The orientation, checked from the side the resolver never touches.
///
/// `the_reference_row_serves_relevance_and_support_the_right_way_round`
/// writes through the gesture builder and reads through the fold, so a
/// transposition present in *both* halves cancels and the assertion still
/// passes. This one writes through the API and reads the mirror raw,
/// asserting each of the three renderings the census fixes separately:
/// the staged act tuple and the A-leg carry `(relevance, support)`
/// verbatim, and the T-leg carries them transposed. A single-sided error
/// moves exactly one of the three.
///
/// Each of the three renderings the census fixes is asserted apart from the others, so a single-sided transposition cannot cancel itself out of sight.
/// ´claim:references:each-rendering-is-checked-apart´
#[sqlx::test(migrations = "../../migrations")]
async fn the_stored_legs_carry_the_census_orientation(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;

    let prepared = rig
        .cite_from(
            &token,
            &carrier,
            &cited,
            json!({ "relevance": -0.75, "support": 0.25 }),
        )
        .await;

    let staged: (f64, f64) =
        sqlx::query_as("SELECT p_d, p_i FROM staged_writes WHERE family = 'reference'")
            .fetch_one(&rig.pool)
            .await
            .expect("staged write");
    assert_eq!(
        staged,
        (-0.75, 0.25),
        "the staged act tuple is (relevance, support), never a leg rendering"
    );

    rig.land(&token, &key, &prepared["prepareReference"]["writes"])
        .await;

    let legs: Vec<(String, f64, f64)> = sqlx::query_as(
        "SELECT leg, p_d, p_i FROM mirror_record_legs
         WHERE family = 'reference' ORDER BY leg",
    )
    .fetch_all(&rig.pool)
    .await
    .expect("legs");
    assert_eq!(
        legs,
        vec![
            ("a".to_string(), -0.75, 0.25),
            ("t".to_string(), 0.25, -0.75),
        ],
        "the A-leg renders the act tuple verbatim and the T-leg transposes \
         it (layer1-interface.md §9.6)"
    );
}

/// The hand test's second half: a mention must type as a person, or the
/// render has nothing to send the reader to.
///
/// (´claim:references:a-mentions-far-end-is-the-person´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_mention_types_as_the_person_it_names(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let (bob, _) = rig.member("bob", "bob@example.test").await;
    let carrier = rig
        .landed_post_citing(
            &token,
            &key,
            "carrier",
            json!([{ "target": bob, "relevance": 0.1, "support": 0.1 }]),
        )
        .await;

    let rows = rig.references_of_post(Some(&token), &carrier).await;
    assert_eq!(rows[0]["target"]["__typename"], "User");
    assert_eq!(rows[0]["target"]["handle"], "bob");
    assert_eq!(rows[0]["target"]["id"], json!(bob));
    assert!(
        rows[0]["relevance"].as_f64().expect("relevance") > 0.0
            && rows[0]["support"].as_f64().expect("support") > 0.0,
        "the pre-filled mention vouches weakly"
    );
}

/// A topic is tagged, never referenced (D21) — refused on every write
/// shape that names a target, and refused *before* anything is staged.
///
/// The topic is tagged onto a throwaway post first, because a Type's L2
/// id is what a client would cite it by and the registry row is what
/// makes that id resolvable at all. So this is the strongest form of the
/// refusal: a topic that plainly exists, named by the id the finder
/// itself would once have handed back.
///
/// (´claim:references:a-topic-is-no-reference-target´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_topic_is_refused_as_a_citation_target(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;

    let tagged = rig
        .gql(
            Some(&token),
            PREPARE_POST,
            json!({ "input": {
                "title": "tagged",
                "content": "a body",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "tags": [{ "name": "rust", "pDirected": 0.1, "pInterest": 1.0 }],
            }}),
        )
        .await;
    rig.land(&token, &key, &tagged["preparePost"]["writes"])
        .await;

    let topic = rig
        .gql(
            Some(&token),
            "query { hashtag(name: \"rust\") { id } }",
            json!({}),
        )
        .await["hashtag"]["id"]
        .as_str()
        .expect("topic id")
        .to_string();

    let in_flight_before = rig.writes_in_flight(alice).await;

    let batch = rig
        .prepare_post_citing(
            &token,
            "carrier",
            json!([{ "target": topic, "relevance": 0.1, "support": 0.1 }]),
        )
        .await;
    let refused = refusals(&batch, "preparePost");
    assert_eq!(refused.len(), 1, "creation batch refused: {batch}");
    assert_eq!(
        refused[0]["field"],
        json!(["references", "0", "target"]),
        "the refusal names the entry the client sent: {batch}"
    );
    assert_eq!(
        rig.writes_in_flight(alice).await,
        in_flight_before,
        "a refused batch stages nothing"
    );

    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let standalone = rig
        .cite_from(
            &token,
            &carrier,
            &topic,
            json!({ "relevance": 0.1, "support": 0.1 }),
        )
        .await;
    let refused = refusals(&standalone, "prepareReference");
    assert_eq!(refused.len(), 1, "standalone refused: {standalone}");
    assert_eq!(refused[0]["field"], json!(["target"]));

    let withdrawal = rig
        .gql(
            Some(&token),
            WITHDRAW_REFERENCE,
            json!({ "input": { "artifact": carrier, "target": topic }}),
        )
        .await;
    let refused = refusals(&withdrawal, "prepareReferenceWithdrawal");
    assert_eq!(refused.len(), 1, "withdrawal refused: {withdrawal}");
    assert_eq!(refused[0]["field"], json!(["target"]));
}

/// The mirror reaches further than CoGra's own target policy: L1's
/// incidence admits a Type-target Reference, so one authored where this
/// narrowing does not run can still land in the mirror. The read side
/// must degrade rather than fail — a null `target` beside a `targetId`
/// that still names the far end, exactly as an untypeable node does.
///
/// The gesture is staged straight at the boundary because the planning
/// layer is precisely what refuses it; nothing reachable through the
/// GraphQL write path can produce this record.
///
/// The mirror reaches further than this policy, so a record it holds whose target the read side may not serve degrades to a null target beside an identifier that still names the far end.
/// ´claim:references:an-unservable-target-degrades-rather-than-fails´
#[sqlx::test(migrations = "../../migrations")]
async fn a_topic_target_record_serves_a_null_target_beside_its_id(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;

    let carrier_id = Uuid::parse_str(&carrier).expect("carrier uuid");
    let middle = postgres_store::content::post(&rig.pool, carrier_id)
        .await
        .expect("post")
        .expect("row")
        .l1_node_id;
    let reference = api::references::PlannedReference {
        target_id: Uuid::nil(),
        target: common::l1::identifier::NodeId::name("rust").expect("node"),
        awaits: None,
        relevance: 0.5,
        support: 0.5,
    };
    let gesture = api::references::reference_gesture(
        &key.address(),
        common::l1::identifier::NodeId::parse(&middle).expect("node"),
        &reference,
        &[],
    );
    let prepared = api::prepare::prepare(
        &api::l1::StandInBoundary(rig.standin.clone()),
        &rig.pool,
        GC,
        alice,
        gesture,
    )
    .await
    .expect("the substrate admits what CoGra declines to prepare");

    rig.land(
        &token,
        &key,
        &json!([{
            "id": prepared.id,
            "canonicalProposal": B64.encode(wire::encode_proposal(&prepared.proposal)),
        }]),
    )
    .await;

    let rows = rig.references_of_post(Some(&token), &carrier).await;
    assert_eq!(rows.as_array().expect("rows").len(), 1, "{rows}");
    assert_eq!(rows[0]["target"], json!(null), "{rows}");
    assert!(
        rows[0]["targetId"]
            .as_str()
            .expect("targetId")
            .starts_with("name:"),
        "the citation still names its far end: {rows}"
    );
}

/// Only the carrier author's own citations (D12). A stranger's citation
/// off someone else's post reaches a viewer through the citer, at a
/// forward-path weight the ranker computes — and the ranker is slice 3.
///
/// (´claim:references:a-third-party-citation-is-its-own-bundle´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_strangers_citation_stays_off_the_carriers_row(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, alice_key) = rig.member("alice", "alice@example.test").await;
    let alice_token = rig.log_in("alice@example.test").await;
    let (_, mallory_key) = rig.member("mallory", "mallory@example.test").await;
    let mallory_token = rig.log_in("mallory@example.test").await;

    let cited = rig.plain_post(&alice_token, &alice_key, "cited").await;
    let carrier = rig
        .landed_post_citing(
            &alice_token,
            &alice_key,
            "carrier",
            json!([{ "target": cited, "relevance": 0.1, "support": 0.1 }]),
        )
        .await;
    let elsewhere = rig
        .plain_post(&mallory_token, &mallory_key, "elsewhere")
        .await;

    rig.land_citation(
        &mallory_token,
        &mallory_key,
        &carrier,
        &elsewhere,
        json!({ "relevance": 1.0, "support": 1.0 }),
    )
    .await;

    let rows = rig.references_of_post(Some(&alice_token), &carrier).await;
    assert_eq!(
        rows.as_array().expect("rows").len(),
        1,
        "the stranger's citation is not on the row: {rows}"
    );
    assert_eq!(rows[0]["target"]["title"]["value"], "cited");
}

/// A staged citation is the viewer's own act in flight: visible to its
/// author from the pre-commitment onward, invisible to everyone else and
/// to the L1 view.
///
/// (´claim:references:a-staged-citation-shows-to-its-author-alone´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_pending_citation_shows_to_its_author_alone(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let (_, bystander_key) = rig.member("bystander", "bystander@example.test").await;
    let _ = &bystander_key;
    let bystander_token = rig.log_in("bystander@example.test").await;

    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;

    let prepared = rig
        .cite_from(
            &token,
            &carrier,
            &cited,
            json!({ "relevance": 0.1, "support": 0.1 }),
        )
        .await;
    rig.pre_sign(&token, &key, &prepared["prepareReference"]["writes"])
        .await;

    let own = rig.references_of_post(Some(&token), &carrier).await;
    assert_eq!(own.as_array().expect("rows").len(), 1);
    assert_eq!(own[0]["pending"], json!(true));

    let others = rig
        .references_of_post(Some(&bystander_token), &carrier)
        .await;
    assert_eq!(
        others,
        json!([]),
        "an in-flight act belongs to whoever staged it"
    );

    let landed_view = rig
        .gql(
            Some(&token),
            r#"query($id: UUID!) {
                 post(id: $id) { references(includePending: false) { targetId } }
               }"#,
            json!({ "id": carrier }),
        )
        .await;
    assert_eq!(
        landed_view["post"]["references"],
        json!([]),
        "includePending: false serves only what has landed"
    );
}

/// Claim 84: before the Profile arm, a mention's terminal leg served null
/// on the chronicle and the record read as pointing at nothing.
///
/// (´claim:references:a-mentions-far-end-is-the-person´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_mentions_record_terminal_resolves_to_the_person(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let (bob, _) = rig.member("bob", "bob@example.test").await;
    rig.landed_post_citing(
        &token,
        &key,
        "carrier",
        json!([{ "target": bob, "relevance": 0.1, "support": 0.1 }]),
    )
    .await;

    let data = rig
        .gql(
            Some(&token),
            r#"query {
                 records(family: REFERENCE, first: 10) {
                   edges { node {
                     terminalId
                     terminal { __typename ... on User { id handle } }
                   } }
                 }
               }"#,
            json!({}),
        )
        .await;
    let node = &data["records"]["edges"][0]["node"];
    assert_eq!(node["terminal"]["__typename"], "User", "{data}");
    assert_eq!(node["terminal"]["handle"], "bob");
    assert_eq!(node["terminal"]["id"], json!(bob));
    assert!(
        node["terminalId"]
            .as_str()
            .expect("terminalId")
            .starts_with("prof:"),
        "the raw identifier is the Profile's"
    );
}

/// The finder's candidate as the picker renders it: the same union the
/// reference row draws, plus the id a `ReferenceInput` will name.
const REFERENCE_CANDIDATES: &str = r#"query($query: String!, $limit: Int) {
  referenceCandidates(query: $query, limit: $limit) {
    targetId
    target {
      __typename
      ... on Post { id title { value } }
      ... on Comment { id }
      ... on User { id handle }
    }
  }
}"#;

/// A person is findable by the handle as typed — bare, `@`-sigilled, or
/// in whatever case and padding the field carries. `actor(handle:)` folds
/// case but rejects the sigil outright, so the finder strips it the way
/// `hashtag(name:)` strips its own `#`; a picker whose first keystroke is
/// `@` would otherwise never resolve.
///
/// A person is findable by the handle as typed, sigil, case and padding included, a picker's first keystroke otherwise never resolving.
/// ´claim:references:the-finder-takes-a-handle-as-typed´
#[sqlx::test(migrations = "../../migrations")]
async fn the_finder_offers_a_person_by_bare_or_sigilled_handle(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, _) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;

    for typed in ["alice", "@alice", "  @Alice  "] {
        let found = rig
            .gql(
                Some(&token),
                REFERENCE_CANDIDATES,
                json!({ "query": typed }),
            )
            .await["referenceCandidates"]
            .clone();
        let candidates = found.as_array().expect("candidates");
        assert_eq!(candidates.len(), 1, "for {typed}: {found}");
        assert_eq!(found[0]["target"]["__typename"], "User", "for {typed}");
        assert_eq!(found[0]["target"]["handle"], "alice", "for {typed}");
        assert_eq!(found[0]["targetId"], json!(alice), "for {typed}");
    }
}

/// Every class the citation union carries is findable by its own L2 id,
/// and the id comes back unchanged — the picker hands the composer
/// exactly what `prepareReference` takes.
///
/// Every class the citation union carries is findable by its own identifier, and the identifier comes back unchanged for the composer to hand straight on.
/// ´claim:references:the-finder-offers-every-citable-class´
#[sqlx::test(migrations = "../../migrations")]
async fn the_finder_offers_each_target_class_by_its_id(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;

    let post = rig.plain_post(&token, &key, "findable").await;
    let prepared = rig
        .gql(
            Some(&token),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": post,
                "content": "a reply",
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.1,
            }}),
        )
        .await;
    let comment = prepared["prepareComment"]["node"]
        .as_str()
        .expect("comment node")
        .to_string();
    rig.land(&token, &key, &prepared["prepareComment"]["writes"])
        .await;

    for (query, expected) in [
        (post.clone(), "Post"),
        (comment.clone(), "Comment"),
        (alice.to_string(), "User"),
    ] {
        let found = rig
            .gql(
                Some(&token),
                REFERENCE_CANDIDATES,
                json!({ "query": query }),
            )
            .await["referenceCandidates"]
            .clone();
        assert_eq!(
            found.as_array().expect("candidates").len(),
            1,
            "for {query}: {found}"
        );
        assert_eq!(found[0]["target"]["__typename"], expected, "for {query}");
        assert_eq!(found[0]["targetId"], json!(query), "for {query}");
    }
}

/// The finder may only offer what `prepareReference` accepts, so a topic
/// is unofferable however it is named (D21) — by its `#name` and by the
/// very L2 id the registry makes resolvable. A topic that plainly
/// exists is the case worth pinning: the miss test covers names nothing
/// answers to, and an absence that held only for unregistered topics
/// would be no narrowing at all.
///
/// The finder offers only what the citation gesture accepts, so a topic is unofferable however it is named.
/// ´claim:references:the-finder-offers-only-what-can-be-cited´
#[sqlx::test(migrations = "../../migrations")]
async fn the_finder_never_offers_a_topic(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;

    let tagged = rig
        .gql(
            Some(&token),
            PREPARE_POST,
            json!({ "input": {
                "title": "tagged",
                "content": "a body",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "tags": [{ "name": "rust", "pDirected": 0.1, "pInterest": 1.0 }],
            }}),
        )
        .await;
    rig.land(&token, &key, &tagged["preparePost"]["writes"])
        .await;

    let topic = rig
        .gql(
            Some(&token),
            "query { hashtag(name: \"rust\") { id } }",
            json!({}),
        )
        .await["hashtag"]["id"]
        .as_str()
        .expect("topic id")
        .to_string();

    for query in ["#rust", topic.as_str()] {
        let found = rig
            .gql(
                Some(&token),
                REFERENCE_CANDIDATES,
                json!({ "query": query }),
            )
            .await;
        assert_eq!(
            found["referenceCandidates"],
            json!([]),
            "a topic is not offerable, for {query}"
        );
    }
}

/// A finder runs on every keystroke, so most of what it is handed is a
/// prefix of something still being typed. None of it may be an error:
/// an empty list is the answer, whatever the shape of the miss.
///
/// A finder runs on every keystroke, so a miss of any shape is an empty list and never an error.
/// ´claim:references:a-finder-miss-is-an-empty-list´
#[sqlx::test(migrations = "../../migrations")]
async fn the_finder_answers_a_miss_with_an_empty_list_never_an_error(pool: PgPool) {
    let rig = Citer::new(pool).await;
    rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;

    let unknown = Uuid::new_v4().to_string();
    for typed in [
        "",
        "   ",
        "@",
        "nobody",
        "@nobody",
        "#",
        "#never-tagged",
        "not a handle at all!",
        "ab",
        unknown.as_str(),
    ] {
        let answer = rig
            .gql_raw(
                Some(&token),
                REFERENCE_CANDIDATES,
                json!({ "query": typed }),
            )
            .await;
        assert!(
            answer.get("errors").is_none(),
            "a miss must not error, for {typed:?}: {answer}"
        );
        assert_eq!(
            answer["data"]["referenceCandidates"],
            json!([]),
            "for {typed:?}"
        );
    }
}

/// `limit` carries the list contract the topic surfaces already use:
/// bounded by it, and over-asking refuses rather than silently clamping.
///
/// The finder is bounded by the list limit and refuses over-asking rather than silently clamping.
/// ´claim:references:the-finder-refuses-over-asking´
#[sqlx::test(migrations = "../../migrations")]
async fn the_finder_bounds_itself_by_the_list_limit(pool: PgPool) {
    let rig = Citer::new(pool).await;
    rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;

    let none = rig
        .gql(
            Some(&token),
            REFERENCE_CANDIDATES,
            json!({ "query": "alice", "limit": 0 }),
        )
        .await;
    assert_eq!(none["referenceCandidates"], json!([]));

    let one = rig
        .gql(
            Some(&token),
            REFERENCE_CANDIDATES,
            json!({ "query": "alice", "limit": 1 }),
        )
        .await;
    assert_eq!(
        one["referenceCandidates"].as_array().expect("list").len(),
        1
    );

    let refused = rig
        .gql_raw(
            Some(&token),
            REFERENCE_CANDIDATES,
            json!({ "query": "alice", "limit": 101 }),
        )
        .await;
    assert!(
        refused.get("errors").is_some(),
        "over-asking refuses: {refused}"
    );
}

/// Reads are public — the shared graph is (api-spec.md) — and the finder
/// adds no gate of its own: an anonymous picker resolves what an
/// authenticated one does, with the private fields still authorized on
/// the types themselves.
///
/// Reads are public and the finder adds no gate of its own, the private fields staying authorized on the types themselves.
/// ´claim:references:the-finder-adds-no-gate´
#[sqlx::test(migrations = "../../migrations")]
async fn the_finder_resolves_for_an_anonymous_viewer_too(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, _) = rig.member("alice", "alice@example.test").await;

    let found = rig
        .gql(None, REFERENCE_CANDIDATES, json!({ "query": "alice" }))
        .await;
    assert_eq!(found["referenceCandidates"][0]["targetId"], json!(alice));
}

/// Seam 045.2: citing someone else's still-pending post is design-intended,
/// and the citation must not be ordered ahead of what it cites. The
/// creation batch keeps its own-mint dependency and adds the target's
/// minting act beside it.
///
/// (´claim:references:a-pending-target-is-a-dependency´)
#[sqlx::test(migrations = "../../migrations")]
async fn citing_another_authors_pending_post_declares_its_mint_as_a_dependency(pool: PgPool) {
    let rig = Citer::new(pool).await;
    rig.member("alice", "alice@example.test").await;
    let alice = rig.log_in("alice@example.test").await;
    let (_, bob_key) = rig.member("bob", "bob@example.test").await;
    let bob = rig.log_in("bob@example.test").await;
    let (cited, bobs_mint, _) = rig.pending_post(&bob, &bob_key, "still settling").await;

    let prepared = rig
        .prepare_post_citing(
            &alice,
            "citing",
            json!([{ "target": cited, "relevance": 0.1, "support": 0.1 }]),
        )
        .await;
    assert_eq!(refusals(&prepared, "preparePost"), Vec::<Value>::new());

    let batch = proposals(&prepared["preparePost"]["writes"]);
    let own_mint = batch[0].body.act_id();
    assert_eq!(
        batch[1].deps,
        canonical_dep_list([own_mint, bobs_mint]),
        "the citation waits for the artifact it cites from and for its target"
    );
}

/// D17's own case — citing one's own in-flight post from content that has
/// already landed — which no staging path declared before.
///
/// (´claim:references:a-pending-target-is-a-dependency´)
#[sqlx::test(migrations = "../../migrations")]
async fn citing_my_own_pending_post_declares_its_mint_as_a_dependency(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let (cited, mint, _) = rig.pending_post(&token, &key, "still settling").await;

    let prepared = rig
        .cite_from(
            &token,
            &carrier,
            &cited,
            json!({ "relevance": 0.1, "support": 0.1 }),
        )
        .await;
    assert_eq!(refusals(&prepared, "prepareReference"), Vec::<Value>::new());
    assert_eq!(
        proposals(&prepared["prepareReference"]["writes"])[0].deps,
        vec![mint]
    );
}

/// The standalone citation's other endpoint: hung off a citing artifact
/// that is itself still pending, it waits for that artifact's mint.
///
/// (´claim:references:a-pending-target-is-a-dependency´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_citation_hung_off_a_pending_artifact_declares_its_mint(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let (carrier, carrier_mint, _) = rig.pending_post(&token, &key, "carrier").await;

    let prepared = rig
        .cite_from(
            &token,
            &carrier,
            &cited,
            json!({ "relevance": 0.1, "support": 0.1 }),
        )
        .await;
    assert_eq!(refusals(&prepared, "prepareReference"), Vec::<Value>::new());
    assert_eq!(
        proposals(&prepared["prepareReference"]["writes"])[0].deps,
        vec![carrier_mint]
    );
}

/// Between two landed endpoints there is nothing to wait for, and nothing
/// is declared — a dependency on a landed act orders nothing and still
/// spends the act's dependency budget.
///
/// (´claim:references:a-pending-target-is-a-dependency´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_citation_between_landed_nodes_declares_nothing(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;

    let prepared = rig
        .cite_from(
            &token,
            &carrier,
            &cited,
            json!({ "relevance": 0.1, "support": 0.1 }),
        )
        .await;
    assert!(
        proposals(&prepared["prepareReference"]["writes"])[0]
            .deps
            .is_empty()
    );
}

/// A target that never lands takes the citation with it: the citation is
/// signed and approved, yet no epoch orders it, and the sweep that
/// collects the target collects it too — the staged write the seal reads
/// as did-not-land (`STAGED_WRITE_EXPIRED` on the client's handshake).
///
/// A citation whose target never lands is never ordered, and expires with it.
/// ´claim:references:a-citation-expires-with-its-target´
#[sqlx::test(migrations = "../../migrations")]
async fn a_citation_whose_target_never_lands_expires(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let (_, bob_key) = rig.member("bob", "bob@example.test").await;
    let bob = rig.log_in("bob@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let (cited, _, _) = rig.pending_post(&bob, &bob_key, "never lands").await;

    let prepared = rig
        .cite_from(
            &token,
            &carrier,
            &cited,
            json!({ "relevance": 0.1, "support": 0.1 }),
        )
        .await;
    let writes = &prepared["prepareReference"]["writes"];
    let citation = writes[0]["id"].as_str().expect("id").to_string();
    rig.land(&token, &key, writes).await;

    assert_eq!(
        rig.landed_references_of_post(&token, &carrier).await,
        json!([]),
        "no epoch orders a citation ahead of its target"
    );
    assert_ne!(rig.staged_state(&token, &citation).await, json!("LANDED"));

    postgres_store::staged::expire_due(&rig.pool, 1_000, GC)
        .await
        .expect("expires");
    assert_eq!(rig.staged_state(&token, &citation).await, json!("EXPIRED"));
}

/// The withdrawal's counter-records carry the same dependency the records
/// they net carried — and the in-flight citation itself: free of either,
/// they could land while what they net expires, leaving a refutation
/// nobody authored.
///
/// (´claim:references:a-pending-target-is-a-dependency´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawal_toward_a_pending_target_declares_its_mint(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let (cited, mint, _) = rig.pending_post(&token, &key, "still settling").await;
    let citation = rig
        .cite_from(
            &token,
            &carrier,
            &cited,
            json!({ "relevance": 0.1, "support": 0.1 }),
        )
        .await;
    let citation_act = proposals(&citation["prepareReference"]["writes"])[0]
        .body
        .act_id();
    rig.pre_sign(&token, &key, &citation["prepareReference"]["writes"])
        .await;

    let withdrawal = rig
        .gql(
            Some(&token),
            WITHDRAW_REFERENCE,
            json!({ "input": { "artifact": carrier, "target": cited }}),
        )
        .await;
    assert_eq!(
        refusals(&withdrawal, "prepareReferenceWithdrawal"),
        Vec::<Value>::new()
    );
    let counters = proposals(&withdrawal["prepareReferenceWithdrawal"]["writes"]);
    assert!(!counters.is_empty());
    for counter in counters {
        assert_eq!(
            counter.deps,
            canonical_dep_list([citation_act.clone(), mint.clone()])
        );
    }
}

/// Stages one standalone citation and stops it at its pre-commitment: in
/// the author's pending-inclusive bundle, never approved, so it can only
/// expire. Returns its act id.
async fn in_flight_citation(
    rig: &Citer,
    token: &str,
    key: &ActorKey,
    artifact: &str,
    target: &str,
    params: Value,
) -> ActId {
    let prepared = rig.cite_from(token, artifact, target, params).await;
    assert_eq!(
        refusals(&prepared, "prepareReference"),
        Vec::<Value>::new(),
        "citation refused: {prepared}"
    );
    let writes = &prepared["prepareReference"]["writes"];
    rig.pre_sign(token, key, writes).await;
    proposals(writes)[0].body.act_id()
}

/// The landed half of a post's reference row, with the folded parameters.
async fn landed_stances_of_post(rig: &Citer, token: &str, post: &str) -> Value {
    rig.gql(
        Some(token),
        r#"query($id: UUID!) {
             post(id: $id) { references(includePending: false) { targetId relevance support } }
           }"#,
        json!({ "id": post }),
    )
    .await["post"]["references"]
        .clone()
}

/// Ruling on seam 072: the counter-records net the pending-inclusive
/// bundle, so every still-in-flight record in it is one they net, and each
/// is declared — the landed record is not, since it orders nothing.
///
/// (´claim:references:a-walk-back-lands-only-behind-what-it-nets´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawal_declares_the_in_flight_citations_it_nets(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let weak = json!({ "relevance": 0.2, "support": 0.2 });
    rig.land_citation(&token, &key, &carrier, &cited, weak.clone())
        .await;
    let first = in_flight_citation(&rig, &token, &key, &carrier, &cited, weak.clone()).await;
    let second = in_flight_citation(&rig, &token, &key, &carrier, &cited, weak).await;

    let withdrawal = rig
        .gql(
            Some(&token),
            WITHDRAW_REFERENCE,
            json!({ "input": { "artifact": carrier, "target": cited }}),
        )
        .await;
    assert_eq!(
        refusals(&withdrawal, "prepareReferenceWithdrawal"),
        Vec::<Value>::new()
    );
    let counters = proposals(&withdrawal["prepareReferenceWithdrawal"]["writes"]);
    assert_eq!(counters.len(), 1, "⌈0.6⌉ counter-records");
    assert_eq!(
        counters[0].deps,
        canonical_dep_list([second, first]),
        "both in-flight citations, in canonical order, and nothing landed"
    );
}

/// A gesture awaiting two in-flight acts carries them as one canonical
/// list through the device's pre-signature and the host's act checks, and
/// lands behind both once they are approved: the withdrawal counter
/// netting two in-flight citations is the case that builds such a list.
///
/// A gesture declaring two in-flight acts seals with a canonical list and lands behind both.
/// ´claim:references:a-gesture-awaiting-two-acts-lands-behind-both´
#[sqlx::test(migrations = "../../migrations")]
async fn a_gesture_awaiting_two_in_flight_acts_lands_behind_both(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let weak = json!({ "relevance": 0.2, "support": 0.2 });
    let mut in_flight = Vec::new();
    for _ in 0..2 {
        let prepared = rig.cite_from(&token, &carrier, &cited, weak.clone()).await;
        let writes = &prepared["prepareReference"]["writes"];
        in_flight.extend(rig.pre_sign(&token, &key, writes).await);
    }
    let netted: Vec<ActId> = in_flight.iter().map(|w| w.pre.act_id()).collect();

    let withdrawal = rig
        .gql(
            Some(&token),
            WITHDRAW_REFERENCE,
            json!({ "input": { "artifact": carrier, "target": cited }}),
        )
        .await;
    let writes = &withdrawal["prepareReferenceWithdrawal"]["writes"];
    let counters = proposals(writes);
    assert_eq!(counters.len(), 1, "⌈0.4⌉ counter-records");
    assert_eq!(counters[0].deps, canonical_dep_list(netted));
    let counter = writes[0]["id"].as_str().expect("id").to_string();
    let signed = rig.pre_sign(&token, &key, writes).await;
    rig.approve(&token, &key, &signed).await;
    rig.approve(&token, &key, &in_flight).await;
    rig.close_and_ingest().await;

    for write in &in_flight {
        assert_eq!(rig.staged_state(&token, &write.id).await, json!("LANDED"));
    }
    assert_eq!(rig.staged_state(&token, &counter).await, json!("LANDED"));
}

/// The behavior the declaration buys. The bundle stands at one landed
/// citation plus one in flight; the withdrawal nets both, and is signed
/// and approved. The in-flight citation never lands — so no epoch orders
/// the counter-record either, the sweep expires the two together, and the
/// landed bundle stays exactly where it stood before the withdrawal. A
/// counter-record free of the dependency lands alone and drives the bundle
/// to `(−0.5, −0.5)`: a refutation the author never made.
///
/// A withdrawal's counter-records land only behind the in-flight citations they net, and expire with them.
/// ´claim:references:a-walk-back-lands-only-behind-what-it-nets´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawal_of_a_citation_that_never_lands_never_lands_either(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let half = json!({ "relevance": 0.5, "support": 0.5 });
    rig.land_citation(&token, &key, &carrier, &cited, half.clone())
        .await;
    let landed_bundle = || landed_stances_of_post(&rig, &token, &carrier);
    let landed_net = landed_bundle().await;
    assert_eq!(landed_net.as_array().expect("row").len(), 1);
    assert_eq!(
        (&landed_net[0]["relevance"], &landed_net[0]["support"]),
        (&json!(0.5), &json!(0.5))
    );

    let netted = in_flight_citation(&rig, &token, &key, &carrier, &cited, half).await;
    let withdrawal = rig
        .gql(
            Some(&token),
            WITHDRAW_REFERENCE,
            json!({ "input": { "artifact": carrier, "target": cited }}),
        )
        .await;
    let writes = &withdrawal["prepareReferenceWithdrawal"]["writes"];
    let counters = proposals(writes);
    assert_eq!(counters.len(), 1, "⌈1.0⌉ counter-records net (1, 1)");
    assert_eq!(counters[0].deps, vec![netted]);
    let counter = writes[0]["id"].as_str().expect("id").to_string();
    rig.land(&token, &key, writes).await;

    assert_ne!(
        rig.staged_state(&token, &counter).await,
        json!("LANDED"),
        "no epoch orders the walk-back ahead of the citation it nets"
    );
    assert_eq!(
        landed_bundle().await,
        landed_net,
        "the landed bundle is untouched while the citation is in flight"
    );

    postgres_store::staged::expire_due(&rig.pool, 1_000, GC)
        .await
        .expect("expires");
    rig.close_and_ingest().await;
    assert_eq!(rig.staged_state(&token, &counter).await, json!("EXPIRED"));
    assert_eq!(
        landed_bundle().await,
        landed_net,
        "the bundle stays at its pre-withdrawal net, never past (0, 0)"
    );
}

/// The epoch a staged act was prepared in, by its act id.
async fn prepared_epoch_of(rig: &Citer, act: &str) -> i64 {
    sqlx::query_scalar::<_, i64>("SELECT prepared_epoch FROM staged_writes WHERE act_id = $1")
        .bind(act)
        .fetch_one(&rig.pool)
        .await
        .expect("reads the epoch")
}

/// The withdrawal of a citation that never lands is collected the moment
/// the citation is, not at its own later horizon: kept pending beside an
/// expired citation, the counter-record alone would net the author's own
/// read to the negation of what was withdrawn.
///
/// A withdrawal is collected together with the in-flight citation it nets.
/// ´claim:references:a-walk-back-is-collected-with-what-it-nets´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawal_whose_citation_died_is_collected_with_it(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let half = json!({ "relevance": 0.5, "support": 0.5 });
    rig.land_citation(&token, &key, &carrier, &cited, half.clone())
        .await;
    let landed_net = landed_stances_of_post(&rig, &token, &carrier).await;
    let netted = in_flight_citation(&rig, &token, &key, &carrier, &cited, half).await;
    rig.close_and_ingest().await;

    let withdrawal = rig
        .gql(
            Some(&token),
            WITHDRAW_REFERENCE,
            json!({ "input": { "artifact": carrier, "target": cited }}),
        )
        .await;
    let writes = &withdrawal["prepareReferenceWithdrawal"]["writes"];
    let counter = writes[0]["id"].as_str().expect("id").to_string();
    rig.land(&token, &key, writes).await;

    let horizon = prepared_epoch_of(&rig, &netted.to_string()).await + GC;
    let counter_act = proposals(writes)[0].body.act_id().to_string();
    assert!(
        prepared_epoch_of(&rig, &counter_act).await + GC > horizon,
        "the counter-record's own horizon is later, so only the cascade collects it now"
    );
    postgres_store::staged::expire_due(&rig.pool, horizon, GC)
        .await
        .expect("expires");
    assert_eq!(rig.staged_state(&token, &counter).await, json!("EXPIRED"));
    let own = rig
        .gql(
            Some(&token),
            r#"query($id: UUID!) {
                 post(id: $id) { references(includePending: true) { targetId relevance support } }
               }"#,
            json!({ "id": carrier }),
        )
        .await["post"]["references"]
        .clone();
    assert_eq!(
        own, landed_net,
        "the author's own read is the landed bundle, never its negation"
    );
}

/// Seam 046.10: the count a client showed can differ from the batch
/// prepared, because the bundle may move in between — here, another
/// device's citation staging after the read. The prepared batch nets the
/// bundle as it stands at prepare, and that is the truth.
///
/// A withdrawal prepares the batch that nets the bundle as it stands at prepare, not the count read earlier.
/// ´claim:references:the-prepared-withdrawal-is-the-truth´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawal_prepared_after_the_bundle_moved_stages_the_current_count(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    let strong = json!({ "relevance": 0.8, "support": 0.4 });
    rig.land_citation(&token, &key, &carrier, &cited, strong.clone())
        .await;

    let shown = rig
        .gql(
            Some(&token),
            r#"query($id: UUID!) { post(id: $id) { references { withdrawalCost } } }"#,
            json!({ "id": carrier }),
        )
        .await;
    assert_eq!(shown["post"]["references"][0]["withdrawalCost"], json!(1));

    let elsewhere = rig.cite_from(&token, &carrier, &cited, strong).await;
    rig.pre_sign(&token, &key, &elsewhere["prepareReference"]["writes"])
        .await;

    let withdrawal = rig
        .gql(
            Some(&token),
            WITHDRAW_REFERENCE,
            json!({ "input": { "artifact": carrier, "target": cited }}),
        )
        .await;
    assert_eq!(
        families(&withdrawal, "prepareReferenceWithdrawal").len(),
        2,
        "⌈1.6⌉ counter-records, not the one shown before the bundle moved"
    );
}

/// The other drift: the bundle netted to `(0, 0)` meanwhile — here, a
/// first withdrawal already signed — and the second refuses at `target`.
///
/// (´claim:references:the-prepared-withdrawal-is-the-truth´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawal_of_an_already_netted_bundle_refuses_at_target(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let carrier = rig.plain_post(&token, &key, "carrier").await;
    let cited = rig.plain_post(&token, &key, "cited").await;
    rig.land_citation(
        &token,
        &key,
        &carrier,
        &cited,
        json!({ "relevance": 0.1, "support": 0.1 }),
    )
    .await;

    let input = json!({ "input": { "artifact": carrier, "target": cited }});
    let first = rig
        .gql(Some(&token), WITHDRAW_REFERENCE, input.clone())
        .await;
    rig.pre_sign(&token, &key, &first["prepareReferenceWithdrawal"]["writes"])
        .await;

    let second = rig.gql(Some(&token), WITHDRAW_REFERENCE, input).await;
    let errors = refusals(&second, "prepareReferenceWithdrawal");
    assert_eq!(errors.len(), 1, "{second}");
    assert_eq!(errors[0]["code"], json!("BAD_INPUT"));
    assert_eq!(errors[0]["field"], json!(["target"]));
}

/// The finder with the picker's filter bound: the same candidate shape,
/// narrowed by `kinds`.
const REFERENCE_CANDIDATES_OF_KINDS: &str = r#"query($query: String!, $kinds: [NodeKind!]) {
  referenceCandidates(query: $query, kinds: $kinds) {
    targetId
    target { __typename }
  }
}"#;

/// What the finder offers for `query` under `kinds`: each candidate's
/// type name and id, sorted so the comparison is order-free. A transport
/// error fails the test — no filter may turn a miss into one.
async fn candidates_of(
    rig: &Citer,
    token: &str,
    query: &str,
    kinds: Value,
) -> Vec<(String, String)> {
    let answer = rig
        .gql_raw(
            Some(token),
            REFERENCE_CANDIDATES_OF_KINDS,
            json!({ "query": query, "kinds": kinds }),
        )
        .await;
    assert!(
        answer.get("errors").is_none(),
        "for {query} {kinds}: {answer}"
    );
    let mut found: Vec<(String, String)> = answer["data"]["referenceCandidates"]
        .as_array()
        .expect("candidates")
        .iter()
        .map(|c| {
            (
                c["target"]["__typename"]
                    .as_str()
                    .expect("type")
                    .to_string(),
                c["targetId"].as_str().expect("id").to_string(),
            )
        })
        .collect();
    found.sort();
    found
}

/// `kinds` narrows the finder by the search law — kinds subtract: the
/// picker's filter drops the kinds it leaves out and keeps the rest's
/// matching, by words and by id alike; null or empty narrows nothing; and
/// a kind the finder never offers by words reads empty, never an error.
///
/// The finder's kinds argument subtracts kinds by the search law, by words and by id, and a kind it never offers reads empty.
/// ´claim:references:the-finder-narrows-by-kind´
#[sqlx::test(migrations = "../../migrations")]
async fn the_finder_narrows_its_candidates_by_kind(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (alice, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    let post = rig.plain_post(&token, &key, "alice notes").await;
    let alice = alice.to_string();
    let user = ("User".to_string(), alice.clone());
    let the_post = ("Post".to_string(), post.clone());
    let none: Vec<(String, String)> = Vec::new();

    for unnarrowed in [Value::Null, json!([])] {
        assert_eq!(
            candidates_of(&rig, &token, "alice", unnarrowed.clone()).await,
            [the_post.clone(), user.clone()],
            "for {unnarrowed}"
        );
    }
    assert_eq!(
        candidates_of(&rig, &token, "alice", json!(["USER"])).await,
        std::slice::from_ref(&user)
    );
    assert_eq!(
        candidates_of(&rig, &token, "alice", json!(["POST"])).await,
        std::slice::from_ref(&the_post)
    );
    assert_eq!(
        candidates_of(&rig, &token, "alice", json!(["POST", "COMMENT"])).await,
        std::slice::from_ref(&the_post),
        "a comment is never offered by its words"
    );
    for nothing in [json!(["COMMENT"]), json!(["HASHTAG"]), json!(["ITEM"])] {
        assert_eq!(
            candidates_of(&rig, &token, "alice", nothing.clone()).await,
            none,
            "for {nothing}"
        );
    }
    assert_eq!(
        candidates_of(&rig, &token, "@alice", json!(["POST"])).await,
        none,
        "the person cue offers people alone, and the filter drops them"
    );
    assert_eq!(
        candidates_of(&rig, &token, &post, json!(["USER"])).await,
        none
    );
    assert_eq!(
        candidates_of(&rig, &token, &post, json!(["POST"])).await,
        [the_post]
    );
    assert_eq!(
        candidates_of(&rig, &token, &alice, json!(["USER", "POST"])).await,
        [user]
    );
}

const REMOVE_CONTENT: &str = r#"mutation($input: RemoveContentInput!) {
  removeContent(input: $input) { userErrors { code message field } }
}"#;

const POST_COUNT_AND_LIST: &str = r#"query($id: UUID!, $p: Boolean!) {
  post(id: $id) {
    references(includePending: $p) { targetId }
    referenceCount(includePending: $p)
  }
}"#;

const COMMENT_COUNT_AND_LIST: &str = r#"query($id: UUID!, $p: Boolean!) {
  comment(id: $id) {
    references(includePending: $p) { targetId }
    referenceCount(includePending: $p)
  }
}"#;

impl Citer {
    /// `(rows references serves, referenceCount)` for one node under one
    /// viewer and one `includePending`.
    async fn list_and_count(
        &self,
        token: Option<&str>,
        query: &str,
        root: &str,
        id: &str,
        include_pending: bool,
    ) -> (usize, i64) {
        let data = self
            .gql(token, query, json!({ "id": id, "p": include_pending }))
            .await;
        let node = &data[root];
        (
            node["references"].as_array().expect("rows").len(),
            node["referenceCount"].as_i64().expect("count"),
        )
    }

    /// Removes a post the author owns — its genesis record, every
    /// revision with it, as the product's Remove sends it.
    async fn remove_post(&self, token: &str, post: &str) {
        let data = self
            .gql(
                Some(token),
                r#"query($id: UUID!) { post(id: $id) { genesisRecordId } }"#,
                json!({ "id": post }),
            )
            .await;
        let record = data["post"]["genesisRecordId"]
            .as_str()
            .expect("genesis record")
            .to_string();
        let removed = self
            .gql(
                Some(token),
                REMOVE_CONTENT,
                json!({ "input": { "record": record, "includeRevisions": true }}),
            )
            .await;
        assert_eq!(
            removed["removeContent"]["userErrors"],
            json!([]),
            "removal refused: {removed}"
        );
    }
}

/// The count a card prints is the length of the list the sheet opens, in
/// every case the fold has: a landed citation, a pending one (its author's
/// pending view only), a withdrawn one, one whose target was removed, one
/// off a removed artifact, and none at all — for the author, a stranger
/// and no session, under both views, on a post and on a comment. The
/// pending citation is staged last, so no later close ages it out of
/// flight.
///
/// A node's reference count is exactly the number of rows its reference list serves, for the same viewer and view.
/// ´claim:references:the-count-is-the-lists-length´
#[sqlx::test(migrations = "../../migrations")]
async fn the_reference_count_is_the_length_of_the_reference_list(pool: PgPool) {
    let rig = Citer::new(pool).await;
    let (_, key) = rig.member("alice", "alice@example.test").await;
    let token = rig.log_in("alice@example.test").await;
    rig.member("bystander", "bystander@example.test").await;
    let stranger = rig.log_in("bystander@example.test").await;

    let cited = rig.plain_post(&token, &key, "cited").await;
    let other = rig.plain_post(&token, &key, "other").await;
    let cite = |target: &str| json!([{ "target": target, "relevance": 0.1, "support": 0.1 }]);

    let carrier = rig
        .landed_post_citing(&token, &key, "landed and pending", cite(&cited))
        .await;
    let withdrawn = rig
        .landed_post_citing(&token, &key, "withdrawn", cite(&cited))
        .await;
    let withdrawal = rig
        .gql(
            Some(&token),
            WITHDRAW_REFERENCE,
            json!({ "input": { "artifact": withdrawn, "target": cited }}),
        )
        .await;
    rig.land(
        &token,
        &key,
        &withdrawal["prepareReferenceWithdrawal"]["writes"],
    )
    .await;

    let doomed = rig.plain_post(&token, &key, "doomed").await;
    let cites_removed = rig
        .landed_post_citing(&token, &key, "cites a removed post", cite(&doomed))
        .await;
    rig.remove_post(&token, &doomed).await;

    let removed_carrier = rig
        .landed_post_citing(&token, &key, "removed itself", cite(&cited))
        .await;
    rig.remove_post(&token, &removed_carrier).await;

    let comment = rig
        .gql(
            Some(&token),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": cited,
                "content": "a reply that cites",
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.1,
                "references": [{ "target": other, "relevance": 0.1, "support": 0.1 }],
            }}),
        )
        .await;
    let comment_id = comment["prepareComment"]["node"]
        .as_str()
        .expect("comment node")
        .to_string();
    rig.land(&token, &key, &comment["prepareComment"]["writes"])
        .await;

    let pending = rig
        .cite_from(
            &token,
            &carrier,
            &other,
            json!({ "relevance": 0.1, "support": 0.1 }),
        )
        .await;
    rig.pre_sign(&token, &key, &pending["prepareReference"]["writes"])
        .await;

    let posts = [
        &carrier,
        &withdrawn,
        &cites_removed,
        &removed_carrier,
        &cited,
    ];
    for viewer in [Some(token.as_str()), Some(stranger.as_str()), None] {
        for include_pending in [true, false] {
            for post in posts {
                let (listed, counted) = rig
                    .list_and_count(viewer, POST_COUNT_AND_LIST, "post", post, include_pending)
                    .await;
                assert_eq!(
                    counted as usize, listed,
                    "post {post}, pending {include_pending}"
                );
            }
            let (listed, counted) = rig
                .list_and_count(
                    viewer,
                    COMMENT_COUNT_AND_LIST,
                    "comment",
                    &comment_id,
                    include_pending,
                )
                .await;
            assert_eq!(
                counted as usize, listed,
                "comment, pending {include_pending}"
            );
        }
    }

    let expected = [
        (
            Some(token.as_str()),
            &carrier,
            true,
            2,
            "landed plus the author's pending",
        ),
        (Some(token.as_str()), &carrier, false, 1, "landed only"),
        (
            Some(stranger.as_str()),
            &carrier,
            true,
            1,
            "a stranger never counts it",
        ),
        (
            Some(token.as_str()),
            &withdrawn,
            true,
            0,
            "a netted bundle counts nothing",
        ),
        (
            Some(token.as_str()),
            &cites_removed,
            true,
            1,
            "a removed target's citation stands",
        ),
        (
            Some(token.as_str()),
            &cited,
            true,
            0,
            "a post citing nothing",
        ),
    ];
    for (viewer, post, include_pending, count, why) in expected {
        let (_, counted) = rig
            .list_and_count(viewer, POST_COUNT_AND_LIST, "post", post, include_pending)
            .await;
        assert_eq!(counted, count, "{why}");
    }
    let (_, counted) = rig
        .list_and_count(
            Some(&token),
            COMMENT_COUNT_AND_LIST,
            "comment",
            &comment_id,
            true,
        )
        .await;
    assert_eq!(counted, 1, "a comment counts its own citation");

    let defaulted = rig
        .gql(
            Some(&token),
            r#"query($id: UUID!) { post(id: $id) { referenceCount } }"#,
            json!({ "id": carrier }),
        )
        .await;
    assert_eq!(
        defaulted["post"]["referenceCount"],
        json!(2),
        "includePending defaults to true, as on the list"
    );
}
