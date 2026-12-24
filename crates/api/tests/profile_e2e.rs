//! Slice 2.1 — the profile surface through the real HTTP router
//! (roadmap "Slice 2.1": edit your bio from your own profile): the
//! `user` / `actor` lookups by id and handle with their argument rule,
//! the grown profile fields, and a bio edit signed by the device key
//! end to end, read back anonymously.

use std::sync::Arc;

use axum::body::Body;
use axum::http::Request;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use common::l1::census::Family;
use common::l1::client::ActorKey;
use common::l1::identifier::NodeId;
use common::l1::wire;
use http_body_util::BodyExt;
use l1_standin::StandIn;
use postgres_store::PgPool;
use postgres_store::staged::{self, PreSignedParts};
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

    fn boundary(&self) -> api::l1::StandInBoundary {
        api::l1::StandInBoundary(self.standin.clone())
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

    /// A member with a landed anchoring Registration — the shape every
    /// profile update chains from.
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
        postgres_store::genesis::insert_profile_version(&mut conn, id, handle, None)
            .await
            .expect("seed profile");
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
        let anchor = api::prepare::prepare(
            &self.boundary(),
            &self.pool,
            GC,
            id,
            api::prepare::Gesture {
                author: key.address(),
                family: Family::Registration,
                middle: None,
                target: api::prepare::Target::Node(NodeId::Prof(key.address())),
                p_d: 1.0,
                p_i: 1.0,
                settlement_ref: None,
                license: None,
                asserted_parents: vec![],
                deps: vec![],
                payload: vec![],
                node: None,
            },
        )
        .await
        .expect("prepares anchor");
        let write = staged::load(&self.pool, anchor.id).await.expect("loads");
        let pre = common::l1::proposal::PreSigned::sign(&key, write.proposal);
        let parts = PreSignedParts::from(&pre);
        let sealed = api::relay::submit_pre_signed(&self.boundary(), &self.pool, anchor.id, parts)
            .await
            .expect("seals");
        let host_key = self.standin.host_public_key().await.expect("host key");
        let witness = pre.approve(&key, &sealed, &host_key).expect("approves");
        api::relay::submit_approval(
            &self.boundary(),
            &self.pool,
            anchor.id,
            witness.approval_signature,
        )
        .await
        .expect("relays");
        self.close_and_ingest().await;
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
        let outcome = api::ingest::ingest_pending(&self.boundary(), &self.pool, GC)
            .await
            .expect("ingests");
        assert!(
            outcome.promotion_failures.is_empty(),
            "confirm-side promotion failed: {:?}",
            outcome.promotion_failures
        );
    }

    /// The device's two signing steps over a `PreparePayload`'s writes,
    /// through the session-authorized relay mutations.
    async fn sign_prepared(&self, token: &str, key: &ActorKey, writes: &Value) {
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
                    json!({ "input": { "proposals": [{
                        "stagedWriteId": id,
                        "signature": B64.encode(pre.pre_commitment_blob().encode()),
                    }]}}),
                )
                .await;
            let staged_write = &sealed["submitProposals"]["stagedWrites"][0];
            let act = common::l1::proposal::SealedAct::decode(
                &B64.decode(staged_write["verifiedAct"].as_str().expect("sealed"))
                    .expect("b64"),
            )
            .expect("decodes");
            let witness = pre.approve(key, &act, &host_key).expect("approves");
            self.gql(
                Some(token),
                "mutation($input: ApproveActsInput!) {
                   approveActs(input: $input) {
                     stagedWrites { state } userErrors { code message }
                   }
                 }",
                json!({ "input": { "approvals": [{
                    "stagedWriteId": id,
                    "signature": B64.encode(witness.approval_signature),
                }]}}),
            )
            .await;
        }
    }
}

const USER_QUERY: &str = r#"query($id: UUID, $handle: String) {
    user(id: $id, handle: $handle) {
        id
        handle
        displayName { value status }
        bio { value status }
        websiteUrl { value status }
    }
}"#;

/// Both lookups reach the same user, and handle resolution is
/// case-insensitive and trimmed (auth.md "Handle and email format"). A
/// handle that matches nothing resolves to null, as does one that could
/// never have been registered.
///
/// A user resolves by identifier and by handle alike, handle lookup folding case and trimming, and a handle nothing answers to resolves to null rather than erroring.
/// ´claim:profile:a-user-resolves-by-id-and-by-handle´
#[sqlx::test(migrations = "../../migrations")]
async fn user_resolves_by_id_and_handle(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (id, _key) = rig.seed_member("ada", "ada@example.com").await;

    let by_handle = rig.gql(None, USER_QUERY, json!({ "handle": "ada" })).await;
    assert_eq!(
        by_handle["user"]["id"].as_str(),
        Some(id.to_string().as_str())
    );
    assert_eq!(by_handle["user"]["displayName"]["value"], "ada");
    assert_eq!(by_handle["user"]["displayName"]["status"], "NORMAL");
    assert_eq!(by_handle["user"]["bio"]["value"], Value::Null);

    let folded = rig
        .gql(None, USER_QUERY, json!({ "handle": "  AdA " }))
        .await;
    assert_eq!(folded["user"]["id"].as_str(), Some(id.to_string().as_str()));

    let by_id = rig.gql(None, USER_QUERY, json!({ "id": id })).await;
    assert_eq!(by_id["user"]["handle"], "ada");

    assert_eq!(
        rig.gql(None, USER_QUERY, json!({ "handle": "nobody" }))
            .await["user"],
        Value::Null
    );
    assert_eq!(
        rig.gql(None, USER_QUERY, json!({ "handle": "not-a-handle!" }))
            .await["user"],
        Value::Null
    );
}

/// `actor` resolves to the concrete type behind the interface, and takes
/// exactly one argument: passing both or neither is a transport fault,
/// not a userError.
///
/// The actor lookup resolves to the concrete type behind the interface and takes exactly one argument, both and neither being transport faults.
/// ´claim:profile:the-actor-lookup-takes-exactly-one-argument´
#[sqlx::test(migrations = "../../migrations")]
async fn actor_resolves_and_argument_rule_holds(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (id, _key) = rig.seed_member("ada", "ada@example.com").await;

    let actor = rig
        .gql(
            None,
            r#"query($handle: String) {
                 actor(handle: $handle) { __typename id handle displayName { value } }
               }"#,
            json!({ "handle": "ada" }),
        )
        .await;
    assert_eq!(actor["actor"]["__typename"], "User");
    assert_eq!(actor["actor"]["id"].as_str(), Some(id.to_string().as_str()));

    let both = rig
        .gql_raw(
            None,
            r#"query($id: UUID, $handle: String) { actor(id: $id, handle: $handle) { id } }"#,
            json!({ "id": id, "handle": "ada" }),
        )
        .await;
    assert!(both.get("errors").is_some(), "expected errors: {both}");
    let neither = rig
        .gql_raw(None, r#"query { user { id } }"#, json!({}))
        .await;
    assert!(
        neither.get("errors").is_some(),
        "expected errors: {neither}"
    );
}

/// An authored bio edit goes the whole way — prepare, sign, relay,
/// ingest — and then reads back to an anonymous caller, because the
/// shared graph is public.
///
/// An authored profile edit goes the whole way through prepare, sign, relay and ingest, and then reads back to an anonymous caller.
/// ´claim:profile:a-profile-edit-lands-and-reads-back-publicly´
#[sqlx::test(migrations = "../../migrations")]
async fn bio_edit_lands_through_the_write_path(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_id, key) = rig.seed_member("ada", "ada@example.com").await;
    let token = rig.log_in("ada@example.com").await;

    let prepared = rig
        .gql(
            Some(&token),
            r#"mutation($input: PrepareProfileUpdateInput!) {
                 prepareProfileUpdate(input: $input) {
                   writes { id canonicalProposal }
                   userErrors { code message }
                 }
               }"#,
            json!({ "input": { "bio": "Hello from the hand test." }}),
        )
        .await;
    assert_eq!(
        prepared["prepareProfileUpdate"]["userErrors"],
        json!([]),
        "unexpected userErrors"
    );
    rig.sign_prepared(&token, &key, &prepared["prepareProfileUpdate"]["writes"])
        .await;
    rig.close_and_ingest().await;

    let user = rig.gql(None, USER_QUERY, json!({ "handle": "ada" })).await;
    assert_eq!(user["user"]["bio"]["value"], "Hello from the hand test.");
    assert_eq!(user["user"]["displayName"]["value"], "ada");
}

/// A signed edit reads back to every viewer before it lands — another
/// member's session and an anonymous caller alike — with the profile
/// PENDING and `updatedAt` at the signature; landing flips the state and
/// leaves the date where it was.
///
/// A signed profile edit reads back to every viewer before it lands, the profile pending and dated by the signature, and landing leaves that date where it was.
/// ´claim:profile:a-pending-edit-reads-back-to-every-viewer´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pending_edit_reads_back_to_every_viewer(pool: PgPool) {
    const PROFILE: &str = r#"query($handle: String) {
        user(handle: $handle) {
            bio { value }
            updatedAt
            landing { state epoch }
        }
    }"#;
    let rig = Rig::new(pool).await;
    let (_ada, key) = rig.seed_member("ada", "ada@example.com").await;
    let (_bob, _bob_key) = rig.seed_member("bob", "bob@example.com").await;
    let ada = rig.log_in("ada@example.com").await;
    let bob = rig.log_in("bob@example.com").await;

    let before = rig.gql(None, PROFILE, json!({ "handle": "ada" })).await;
    assert_eq!(before["user"]["landing"]["state"], "LANDED");

    let prepared = rig
        .gql(
            Some(&ada),
            r#"mutation($input: PrepareProfileUpdateInput!) {
                 prepareProfileUpdate(input: $input) {
                   writes { id canonicalProposal }
                   userErrors { code message }
                 }
               }"#,
            json!({ "input": { "bio": "Signed, not landed." }}),
        )
        .await;
    let writes = &prepared["prepareProfileUpdate"]["writes"];
    rig.sign_prepared(&ada, &key, writes).await;
    let staged_id: Uuid = writes[0]["id"].as_str().expect("id").parse().expect("uuid");
    let authored = staged::load(&rig.pool, staged_id)
        .await
        .expect("loads")
        .pre_signed_at
        .expect("signed");

    for viewer in [Some(bob.as_str()), None] {
        let read = rig.gql(viewer, PROFILE, json!({ "handle": "ada" })).await;
        assert_eq!(read["user"]["bio"]["value"], "Signed, not landed.");
        assert_eq!(read["user"]["landing"]["state"], "PENDING");
        assert_eq!(read["user"]["landing"]["epoch"], Value::Null);
        let updated: chrono::DateTime<chrono::Utc> = read["user"]["updatedAt"]
            .as_str()
            .expect("updatedAt")
            .parse()
            .expect("timestamp");
        assert_eq!(updated, authored, "the profile dates from the signature");
    }

    rig.close_and_ingest().await;

    let landed = rig
        .gql(Some(&bob), PROFILE, json!({ "handle": "ada" }))
        .await;
    assert_eq!(landed["user"]["bio"]["value"], "Signed, not landed.");
    assert_eq!(landed["user"]["landing"]["state"], "LANDED");
    assert!(landed["user"]["landing"]["epoch"].is_i64());
    let updated: chrono::DateTime<chrono::Utc> = landed["user"]["updatedAt"]
        .as_str()
        .expect("updatedAt")
        .parse()
        .expect("timestamp");
    assert_eq!(updated, authored, "landing leaves the date where it was");
}

/// (´claim:profile:an-empty-update-is-refused´)
#[sqlx::test(migrations = "../../migrations")]
async fn empty_update_refuses_with_a_user_error(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_id, _key) = rig.seed_member("ada", "ada@example.com").await;
    let token = rig.log_in("ada@example.com").await;

    let refused = rig
        .gql(
            Some(&token),
            r#"mutation($input: PrepareProfileUpdateInput!) {
                 prepareProfileUpdate(input: $input) {
                   writes { id }
                   userErrors { code field message }
                 }
               }"#,
            json!({ "input": {} }),
        )
        .await;
    let payload = &refused["prepareProfileUpdate"];
    assert_eq!(payload["writes"], Value::Null);
    assert_eq!(payload["userErrors"][0]["code"], "BAD_INPUT");
}

const PREPARE_PROFILE: &str = r#"mutation($input: PrepareProfileUpdateInput!) {
    prepareProfileUpdate(input: $input) {
      writes { id }
      userErrors { code field message }
    }
  }"#;

/// The spellings of a reserved display name a person might type, each
/// folding to it once case and spacing are folded.
fn display_spellings(name: &str) -> [String; 4] {
    [
        name.to_string(),
        name.to_uppercase(),
        format!("  {} ", name.to_lowercase()),
        name.replace(' ', " \u{a0}\t"),
    ]
}

/// Every reserved display name, in every spelling that folds to it, is refused on the display name before anything is staged.
/// ´claim:profile:a-reserved-display-name-is-refused´
#[sqlx::test(migrations = "../../migrations")]
async fn a_reserved_display_name_is_refused_before_anything_is_staged(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_id, _key) = rig.seed_member("ada", "ada@example.com").await;
    let token = rig.log_in("ada@example.com").await;

    for reserved in api::reserved::RESERVED_DISPLAY_NAMES {
        for spelling in display_spellings(reserved) {
            let refused = rig
                .gql(
                    Some(&token),
                    PREPARE_PROFILE,
                    json!({ "input": { "displayName": spelling, "bio": "a bio" }}),
                )
                .await;
            let payload = &refused["prepareProfileUpdate"];
            assert_eq!(
                payload["writes"],
                Value::Null,
                "`{spelling}` stages nothing"
            );
            assert_eq!(
                payload["userErrors"],
                json!([{
                    "code": "DISPLAY_NAME_RESERVED",
                    "field": ["displayName"],
                    "message": "the display name is reserved",
                }]),
                "`{spelling}`"
            );
        }
    }
}

/// A reserved name inside a longer display name, or run together without its spaces, is not reserved and prepares.
/// ´claim:profile:a-reserved-word-inside-a-display-name-stays-free´
#[sqlx::test(migrations = "../../migrations")]
async fn a_reserved_word_inside_a_longer_display_name_stays_free(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (_id, _key) = rig.seed_member("ada", "ada@example.com").await;
    let token = rig.log_in("ada@example.com").await;

    for name in ["CoGra fan", "Not The Moderator", "TheTreasury"] {
        let prepared = rig
            .gql(
                Some(&token),
                PREPARE_PROFILE,
                json!({ "input": { "displayName": name }}),
            )
            .await;
        let payload = &prepared["prepareProfileUpdate"];
        assert_eq!(payload["userErrors"], json!([]), "`{name}`");
        assert!(payload["writes"].is_array(), "`{name}` prepares");
    }
}

/// An account that already holds a reserved display name may re-save it in any folding of it and edit its other fields, but cannot move to another reserved name.
/// ´claim:profile:a-reserved-display-name-stays-with-its-holder´
#[sqlx::test(migrations = "../../migrations")]
async fn a_reserved_display_name_stays_with_its_holder(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (id, _key) = rig.seed_member("holder", "holder@example.com").await;
    let mut conn = rig.pool.acquire().await.expect("conn");
    postgres_store::genesis::insert_profile_version(&mut conn, id, "The Moderator", None)
        .await
        .expect("held name");
    drop(conn);
    let token = rig.log_in("holder@example.com").await;

    for input in [
        json!({ "bio": "still the moderator" }),
        json!({ "displayName": "The Moderator", "bio": "re-saved" }),
        json!({ "displayName": " the  MODERATOR" }),
    ] {
        let prepared = rig
            .gql(Some(&token), PREPARE_PROFILE, json!({ "input": input }))
            .await;
        let payload = &prepared["prepareProfileUpdate"];
        assert_eq!(payload["userErrors"], json!([]), "{input}");
        assert!(payload["writes"].is_array(), "{input} prepares");
    }

    let moved = rig
        .gql(
            Some(&token),
            PREPARE_PROFILE,
            json!({ "input": { "displayName": "The Treasury" }}),
        )
        .await;
    assert_eq!(
        moved["prepareProfileUpdate"]["userErrors"][0]["code"],
        "DISPLAY_NAME_RESERVED"
    );
}
