//! Whose view a reader borrows (`design/readme.md` §13). A feed is rooted
//! in the viewer's own outgoing stances, so a reader with none is served
//! someone else's — and `borrowedView` is what the borrowed-view band
//! reads to name it. A member borrows the view of the issuer of the invite
//! link they registered through until they hold a live Opinion edge
//! (neither parameter zero once the bundle nets), signed toward any
//! target (VouchBack.md:15); null is the end of the ladder on purpose.
//!
//! The vouch-back prompt is a separate question with its own account
//! state: `vouchBackDismissed`, set by `dismissVouchBack`.

use std::sync::Arc;

use chrono::{Duration, Utc};
use common::l1::census::Family;
use common::l1::client::ActorKey;
use l1_standin::{StandIn, StandInConfig};
use postgres_store::{PgPool, auth as store, genesis, mirror, staged};
use serde_json::{Value, json};
use uuid::Uuid;

use api::auth::Viewer;
use api::l1::StandInBoundary;
use api::onboarding::{self, Approval, OnboardingConfig};
use api::ratelimit::SigningRateLimit;
use api::schema::{ApiSchema, QueryBudgets, build_with};

mod rig;
use rig::{MEMBER_PASSWORD, WireRig};

const QUERY: &str = "{ borrowedView { ... on User { handle } } }";

const PREPARE_STANCE: &str = r#"mutation($input: PrepareStanceInput!) {
  prepareStance(input: $input) {
    writes { id family canonicalProposal } userErrors { code message field }
  }
}"#;

const PREPARE_POST: &str = r#"mutation($input: PreparePostInput!) {
  preparePost(input: $input) {
    node writes { id canonicalProposal } userErrors { code message field }
  }
}"#;

const DISMISS: &str = "mutation { dismissVouchBack { user { vouchBackDismissed } } }";

fn schema(pool: PgPool) -> ApiSchema {
    let (ctx, _auth) = rig::api_context(
        pool,
        Arc::new(api::mailer::DevMailer::new(None)),
        api::ratelimit::RateLimitConfig::unlimited(),
    );
    build_with(ctx, QueryBudgets::release())
}

/// The handle the field names for this viewer; None when it resolves null.
/// `Option<Viewer>` is the request datum the HTTP handler injects, so
/// passing None here is exactly an anonymous request.
async fn borrowed_handle(schema: &ApiSchema, viewer: Option<Viewer>) -> Option<String> {
    let response = schema
        .execute(async_graphql::Request::new(QUERY).data(viewer))
        .await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
    let json = response.data.into_json().expect("json");
    json["borrowedView"]["handle"].as_str().map(str::to_owned)
}

/// The bootstrap's Genesis Moderator: a user-kind actor holding a
/// custodied genesis key, which is what tells it apart from every other
/// account without knowing the runtime handle.
async fn seed_genesis_moderator(pool: &PgPool, handle: &str) -> Uuid {
    let id = Uuid::new_v4();
    let key = ActorKey::generate();
    let mut conn = pool.acquire().await.expect("conn");
    genesis::insert_actor(
        &mut conn,
        id,
        "user",
        handle,
        &key.public_key_bytes(),
        &key.address(),
    )
    .await
    .expect("actor");
    genesis::insert_system_key(&mut conn, id, &key.seed())
        .await
        .expect("system key");
    id
}

/// One of the system cast — same custodied key, `system` kind.
async fn seed_system_actor(pool: &PgPool, handle: &str) {
    let key = ActorKey::generate();
    let mut conn = pool.acquire().await.expect("conn");
    genesis::insert_actor(
        &mut conn,
        Uuid::new_v4(),
        "system",
        handle,
        &key.public_key_bytes(),
        &key.address(),
    )
    .await
    .expect("actor");
}

/// A member who can issue invites.
async fn seed_inviter(pool: &PgPool, handle: &str) -> Uuid {
    let id = Uuid::new_v4();
    let key = ActorKey::generate();
    let mut conn = pool.acquire().await.expect("conn");
    genesis::insert_actor(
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
    genesis::insert_credentials(
        pool,
        id,
        &format!("{handle}@example.com"),
        "argon2-placeholder",
    )
    .await
    .expect("credentials");
    id
}

/// Registers an account through `inviter`'s link, exactly as step 2 of the
/// application does: no email proof, no key, `applicant` state.
async fn register(pool: &PgPool, inviter: Uuid, handle: &str, password_hash: &str) -> Uuid {
    let link = Uuid::new_v4();
    store::create_invite_link(pool, link, inviter, false, Utc::now() + Duration::days(7))
        .await
        .expect("link");
    let account = Uuid::new_v4();
    let outcome = store::register_account(
        pool,
        account,
        Uuid::new_v4(),
        link,
        handle,
        &format!("{handle}@example.com"),
        password_hash,
        b"token-hash",
        Utc::now() - Duration::days(1),
    )
    .await
    .expect("register");
    assert_eq!(outcome, store::RegisterOutcome::Created);
    account
}

async fn seed_applicant(pool: &PgPool, inviter: Uuid, handle: &str) -> Uuid {
    register(pool, inviter, handle, "argon2-placeholder").await
}

/// The key ceremony's server half: the device-minted key and address
/// attached while the account is still an applicant.
async fn attach_key(pool: &PgPool, account: Uuid) -> ActorKey {
    let key = ActorKey::generate();
    assert_eq!(
        store::attach_actor_key(pool, account, &key.public_key_bytes(), &key.address())
            .await
            .expect("attach"),
        store::AttachOutcome::Attached
    );
    key
}

/// Lands the account through its registration path with no ceremony
/// behind it — the rig's shortcut to the `member` state these tests start
/// from; the ceremony itself is `tests/entry_landing.rs`'s.
async fn land(pool: &PgPool, account: Uuid) {
    let path = store::current_application_for(pool, account)
        .await
        .expect("query")
        .expect("path");
    assert!(
        store::land_path_directly(pool, path.id)
            .await
            .expect("land")
    );
}

fn viewer(user_id: Uuid) -> Option<Viewer> {
    Some(Viewer {
        user_id,
        session_id: Uuid::new_v4(),
    })
}

/// Proves the account's email, as the verification link would.
async fn verify_email(pool: &PgPool, account: Uuid) {
    sqlx::query("UPDATE user_credentials SET email_verified_at = NOW() WHERE actor_id = $1")
        .bind(account)
        .execute(pool)
        .await
        .expect("verify");
}

/// A member who can vouch: keyed and funded, with the key returned.
async fn seed_funded_inviter(pool: &PgPool, standin: &StandIn, handle: &str) -> (Uuid, ActorKey) {
    let id = seed_inviter(pool, handle).await;
    let key = ActorKey::generate();
    sqlx::query("UPDATE actors SET actor_pubkey = $2, realization_address = $3 WHERE id = $1")
        .bind(id)
        .bind(key.public_key_bytes())
        .bind(key.address())
        .execute(pool)
        .await
        .expect("rekey");
    standin
        .credit_burn(&key.address(), 10_000_000)
        .await
        .expect("burn");
    (id, key)
}

/// The applicant stages an opinion toward `target` the way the app does —
/// `prepareStance` as the applicant — and it comes back carried with the
/// application.
async fn carry_opinion(schema: &ApiSchema, account: Uuid, target: Uuid) {
    let response = schema
        .execute(
            async_graphql::Request::new(PREPARE_STANCE)
                .variables(async_graphql::Variables::from_json(json!({ "input": {
                    "target": target, "pDirected": 0.1, "pInterest": 0.1,
                }})))
                .data(viewer(account)),
        )
        .await;
    assert!(response.errors.is_empty(), "{:?}", response.errors);
    let data = response.data.into_json().expect("json");
    assert_eq!(data["prepareStance"]["userErrors"], json!([]), "{data}");
    assert_eq!(
        data["prepareStance"]["writes"][0]["family"], "OPINION",
        "{data}"
    );
}

/// The device's two signing legs over one staged write, through the relay.
async fn sign(
    pool: &PgPool,
    standin: &StandIn,
    boundary: &StandInBoundary,
    key: &ActorKey,
    staged_id: Uuid,
) {
    let write = staged::load(pool, staged_id).await.expect("loads");
    let pre = common::l1::proposal::PreSigned::sign(key, write.proposal.clone());
    let sealed = api::relay::submit_pre_signed(
        boundary,
        pool,
        staged_id,
        staged::PreSignedParts::from(&pre),
    )
    .await
    .expect("seals");
    let host_key = standin.host_public_key().await.expect("host key");
    let witness = pre.approve(key, &sealed, &host_key).expect("approves");
    api::relay::submit_approval(boundary, pool, staged_id, witness.approval_signature)
        .await
        .expect("relays");
}
/// A landed member reachable over the HTTP surface: registered through
/// `issuer`'s link, key attached, funded, landed, logged in.
async fn wire_member(rig: &WireRig, issuer: Uuid, handle: &str) -> (Uuid, ActorKey, String) {
    let hash = api::auth::hash_password(MEMBER_PASSWORD).expect("hash");
    let account = register(&rig.pool, issuer, handle, &hash).await;
    let key = attach_key(&rig.pool, account).await;
    rig.standin
        .credit_burn(&key.address(), 10_000_000)
        .await
        .expect("burn");
    land(&rig.pool, account).await;
    let token = rig.log_in(&format!("{handle}@example.com")).await;
    (account, key, token)
}

async fn wire_borrowed(rig: &WireRig, token: &str) -> Option<String> {
    let data = rig.gql(Some(token), QUERY, json!({})).await;
    data["borrowedView"]["handle"].as_str().map(str::to_owned)
}

async fn wire_reciprocated(rig: &WireRig, token: &str) -> Value {
    let data = rig
        .gql(Some(token), "{ me { hasReciprocated } }", json!({}))
        .await;
    data["me"]["hasReciprocated"].clone()
}

/// Prepares a stance and returns its staged writes; refusals fail the test.
async fn prepare_stance(rig: &WireRig, token: &str, target: Value) -> Value {
    let mut input = json!({ "pDirected": 0.1, "pInterest": 0.1 });
    for (k, v) in target.as_object().expect("target object") {
        input[k] = v.clone();
    }
    let data = rig
        .gql(Some(token), PREPARE_STANCE, json!({ "input": input }))
        .await;
    assert_eq!(
        data["prepareStance"]["userErrors"],
        json!([]),
        "stance refused: {data}"
    );
    data["prepareStance"]["writes"].clone()
}

/// One write signed once: what the device keeps to approve it with.
struct SignedOnce {
    id: Value,
    pre: common::l1::proposal::PreSigned,
    act: common::l1::proposal::SealedAct,
}

/// The device's pre-commitment over each write, and nothing more: the
/// first of its two signatures is in, the approval is not.
async fn pre_sign_only(
    rig: &WireRig,
    token: &str,
    key: &ActorKey,
    writes: &Value,
) -> Vec<SignedOnce> {
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD as B64;
    use common::l1::wire;
    let mut signed = Vec::new();
    for write in writes.as_array().expect("writes") {
        let proposal = wire::decode_proposal(
            &B64.decode(write["canonicalProposal"].as_str().expect("proposal"))
                .expect("b64"),
        )
        .expect("decodes");
        let pre = common::l1::proposal::PreSigned::sign(key, proposal);
        let sealed = rig
            .gql(
                Some(token),
                "mutation($input: SubmitProposalsInput!) {
                   submitProposals(input: $input) {
                     stagedWrites { verifiedAct } userErrors { code message }
                   }
                 }",
                json!({ "input": { "proposals": [{
                    "stagedWriteId": write["id"],
                    "signature": B64.encode(pre.pre_commitment_blob().encode()),
                }]}}),
            )
            .await;
        assert_eq!(
            sealed["submitProposals"]["userErrors"],
            json!([]),
            "the seal leg refused: {sealed}"
        );
        let act = sealed["submitProposals"]["stagedWrites"][0]["verifiedAct"]
            .as_str()
            .expect("sealed");
        signed.push(SignedOnce {
            id: write["id"].clone(),
            pre,
            act: common::l1::proposal::SealedAct::decode(&B64.decode(act).expect("b64"))
                .expect("decodes"),
        });
    }
    signed
}

/// The second signature over writes signed once.
async fn approve(rig: &WireRig, token: &str, key: &ActorKey, signed: &[SignedOnce]) {
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD as B64;
    let host_key = rig.standin.host_public_key().await.expect("host key");
    for write in signed {
        let witness = write
            .pre
            .approve(key, &write.act, &host_key)
            .expect("approves");
        let approved = rig
            .gql(
                Some(token),
                "mutation($input: ApproveActsInput!) {
                   approveActs(input: $input) { userErrors { code message } }
                 }",
                json!({ "input": { "approvals": [{
                    "stagedWriteId": write.id,
                    "signature": B64.encode(witness.approval_signature),
                }]}}),
            )
            .await;
        assert_eq!(
            approved["approveActs"]["userErrors"],
            json!([]),
            "the approval leg refused: {approved}"
        );
    }
}

async fn staged_state(rig: &WireRig, token: &str, id: &Value) -> Value {
    let data = rig
        .gql(
            Some(token),
            "query($id: UUID!) { stagedWrite(id: $id) { state } }",
            json!({ "id": id }),
        )
        .await;
    data["stagedWrite"]["state"].clone()
}

/// A stance driven all the way to landed, and checked landed — a test
/// whose act silently never landed would prove nothing.
async fn land_stance(rig: &WireRig, token: &str, key: &ActorKey, target: Value) -> Value {
    let writes = prepare_stance(rig, token, target).await;
    rig.sign_prepared(token, key, &writes).await;
    rig.close_and_ingest().await;
    for write in writes.as_array().expect("writes") {
        assert_eq!(staged_state(rig, token, &write["id"]).await, "LANDED");
    }
    writes
}

fn first_error_code(json: &Value) -> Value {
    json["errors"][0]["extensions"]["code"].clone()
}

/// The Genesis Moderator is found by the custodied key, not by handle —
/// the handle is the operator's runtime input and the API never sees it —
/// and the system cast holding the same kind of key is passed over for
/// being system-kind.
///
/// A signed-out reader borrows the Genesis Moderator's view, and the system cast is never offered as the vantage.
/// ´claim:borrowed:a-signed-out-reader-borrows-the-genesis-moderator´
#[sqlx::test(migrations = "../../migrations")]
async fn a_signed_out_reader_borrows_the_genesis_moderator(pool: PgPool) {
    for handle in [
        genesis::PUBLISHER_HANDLE,
        genesis::MODERATOR_HANDLE,
        genesis::TREASURY_HANDLE,
    ] {
        seed_system_actor(&pool, handle).await;
    }
    seed_genesis_moderator(&pool, "genesis_mod").await;
    let schema = schema(pool);

    assert_eq!(
        borrowed_handle(&schema, None).await.as_deref(),
        Some("genesis_mod")
    );
}

/// The account exists from step 2 of the application, before either proof
/// lands, and the band must name the vantage from that moment — the defect
/// this pins is a fresh, email-unverified account seeing no band at all.
///
/// An applicant borrows their inviter's view from the moment the account exists, unverified and keyless.
/// ´claim:borrowed:an-unverified-applicant-borrows-their-inviter´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unverified_applicant_borrows_their_inviter(pool: PgPool) {
    seed_genesis_moderator(&pool, "genesis_mod").await;
    let inviter = seed_inviter(&pool, "mira").await;
    let applicant = seed_applicant(&pool, inviter, "noa").await;

    let credentials = store::credentials_by_actor(&pool, applicant)
        .await
        .expect("query")
        .expect("row");
    assert_eq!(credentials.account_state, store::AccountState::Applicant);
    assert!(credentials.email_verified_at.is_none());

    let schema = schema(pool);
    assert_eq!(
        borrowed_handle(&schema, viewer(applicant)).await.as_deref(),
        Some("mira")
    );
}

/// Landing is not the handover: membership is granted by a vouch, while
/// the view becomes the member's own only once they have pointed somewhere
/// themselves (§13). Between the two the feed is still ranked from the
/// issuer's vantage, so the band must still name them.
///
/// A member who has landed but signed no opinion is still borrowing their issuer's view.
/// ´claim:borrowed:a-landed-member-borrows-until-their-first-opinion´
#[sqlx::test(migrations = "../../migrations")]
async fn a_landed_member_borrows_until_their_first_opinion(pool: PgPool) {
    seed_genesis_moderator(&pool, "genesis_mod").await;
    let inviter = seed_inviter(&pool, "mira").await;
    let account = seed_applicant(&pool, inviter, "noa").await;
    attach_key(&pool, account).await;
    land(&pool, account).await;

    let credentials = store::credentials_by_actor(&pool, account)
        .await
        .expect("query")
        .expect("row");
    assert_eq!(credentials.account_state, store::AccountState::Member);

    let schema = schema(pool);
    assert_eq!(
        borrowed_handle(&schema, viewer(account)).await.as_deref(),
        Some("mira")
    );
}

/// The first opinion need not be the vouch-back: any target ends the
/// borrowing (VouchBack.md:15). Once landed it latches, and the latch is
/// what holds while the mirror is rebuilt — the band must not flicker back
/// over a cache catching up.
///
/// A member's first opinion on someone other than their issuer ends the borrowing, and the landed opinion latches.
/// ´claim:borrowed:an-opinion-toward-any-target-ends-the-borrowing´
#[sqlx::test(migrations = "../../migrations")]
async fn an_opinion_on_a_stranger_ends_the_borrowing(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (stranger, _) = rig.seed_member("sol", "sol@example.com").await;
    let (account, key, token) = wire_member(&rig, mira, "noa").await;
    assert_eq!(wire_borrowed(&rig, &token).await.as_deref(), Some("mira"));

    land_stance(&rig, &token, &key, json!({ "target": stranger })).await;
    assert_eq!(wire_borrowed(&rig, &token).await, None);
    assert!(
        store::landed_vouch_state(&rig.pool, account)
            .await
            .expect("query")
            .expect("landed")
            .first_opinion_latched,
        "a landed opinion latches"
    );

    mirror::reset(&rig.pool).await.expect("reset");
    sqlx::query("DELETE FROM staged_writes WHERE actor_id = $1")
        .bind(account)
        .execute(&rig.pool)
        .await
        .expect("clear");
    assert_eq!(
        wire_borrowed(&rig, &token).await,
        None,
        "the latch answers while the mirror rebuilds"
    );
}

/// Whether the account's landed application row holds the first-opinion latch.
async fn latched(rig: &WireRig, account: Uuid) -> bool {
    store::landed_vouch_state(&rig.pool, account)
        .await
        .expect("query")
        .expect("landed")
        .first_opinion_latched
}

/// A routing-inert Opinion (either parameter zero, edges.md §1) gives the
/// member a feed that ranks nothing, so it leaves the borrowed view in
/// place — landed or merely signed and in flight — and never latches.
///
/// A member whose Opinions are all routing-inert keeps the borrowed view.
/// ´claim:borrowed:an-inert-opinion-keeps-the-borrowing´
#[sqlx::test(migrations = "../../migrations")]
async fn an_inert_opinion_keeps_the_borrowing(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (sol, _) = rig.seed_member("sol", "sol@example.com").await;
    let (ada, _) = rig.seed_member("ada", "ada@example.com").await;
    let (kit, _) = rig.seed_member("kit", "kit@example.com").await;
    let (account, key, token) = wire_member(&rig, mira, "noa").await;

    land_stance(
        &rig,
        &token,
        &key,
        json!({ "target": sol, "pDirected": 0.0, "pInterest": 0.4 }),
    )
    .await;
    land_stance(
        &rig,
        &token,
        &key,
        json!({ "target": ada, "pDirected": 0.4, "pInterest": 0.0 }),
    )
    .await;
    assert_eq!(
        wire_borrowed(&rig, &token).await.as_deref(),
        Some("mira"),
        "landed inert opinions end nothing"
    );
    assert!(!latched(&rig, account).await);

    let writes = prepare_stance(
        &rig,
        &token,
        json!({ "target": kit, "pDirected": 0.0, "pInterest": 0.0 }),
    )
    .await;
    rig.sign_prepared(&token, &key, &writes).await;
    assert_eq!(
        wire_borrowed(&rig, &token).await.as_deref(),
        Some("mira"),
        "a signed inert opinion in flight ends nothing"
    );
}

/// The end is a live edge, wherever it sits among inert ones: the member's
/// own view starts the moment one Opinion carries both parameters, and a
/// landed one latches.
///
/// A landed live Opinion among inert ones ends the borrowing and latches.
/// ´claim:borrowed:a-live-opinion-among-inert-ones-ends-the-borrowing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_live_opinion_among_inert_ones_ends_the_borrowing(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (sol, _) = rig.seed_member("sol", "sol@example.com").await;
    let (ada, _) = rig.seed_member("ada", "ada@example.com").await;
    let (account, key, token) = wire_member(&rig, mira, "noa").await;

    land_stance(
        &rig,
        &token,
        &key,
        json!({ "target": sol, "pDirected": 0.0, "pInterest": 0.4 }),
    )
    .await;
    assert_eq!(wire_borrowed(&rig, &token).await.as_deref(), Some("mira"));

    land_stance(&rig, &token, &key, json!({ "target": ada })).await;
    assert_eq!(wire_borrowed(&rig, &token).await, None);
    assert!(
        latched(&rig, account).await,
        "a landed live opinion latches"
    );
}

/// The in-flight half follows the same rule: an approved live Opinion ends the
/// borrowing without latching, an inert one beside it changes nothing.
///
/// An approved, in-flight live Opinion among inert ones ends the borrowing without latching.
/// ´claim:borrowed:an-in-flight-live-opinion-among-inert-ones-ends-the-borrowing´
#[sqlx::test(migrations = "../../migrations")]
async fn an_in_flight_live_opinion_among_inert_ones_ends_the_borrowing(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (sol, _) = rig.seed_member("sol", "sol@example.com").await;
    let (ada, _) = rig.seed_member("ada", "ada@example.com").await;
    let (account, key, token) = wire_member(&rig, mira, "noa").await;

    let inert = prepare_stance(
        &rig,
        &token,
        json!({ "target": sol, "pDirected": 0.4, "pInterest": 0.0 }),
    )
    .await;
    rig.sign_prepared(&token, &key, &inert).await;
    assert_eq!(wire_borrowed(&rig, &token).await.as_deref(), Some("mira"));

    let live = prepare_stance(&rig, &token, json!({ "target": ada })).await;
    let live = pre_sign_only(&rig, &token, &key, &live).await;
    assert_eq!(
        wire_borrowed(&rig, &token).await.as_deref(),
        Some("mira"),
        "signed once, not approved"
    );
    approve(&rig, &token, &key, &live).await;
    assert_eq!(wire_borrowed(&rig, &token).await, None);
    assert!(
        !latched(&rig, account).await,
        "an in-flight opinion never latches"
    );
}

/// The edge is the netted bundle, not the record: two Opinions toward one
/// target that sum to zero leave an inert edge, however live each was.
///
/// An Opinion bundle netted to zero is no live edge and keeps the borrowing.
/// ´claim:borrowed:a-bundle-netted-to-zero-keeps-the-borrowing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_bundle_netted_to_zero_keeps_the_borrowing(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (sol, _) = rig.seed_member("sol", "sol@example.com").await;
    let (account, key, token) = wire_member(&rig, mira, "noa").await;

    for pick in [0.25, -0.25] {
        land_stance(
            &rig,
            &token,
            &key,
            json!({ "target": sol, "pDirected": pick, "pInterest": pick }),
        )
        .await;
    }
    assert_eq!(
        wire_borrowed(&rig, &token).await.as_deref(),
        Some("mira"),
        "two records, one netted-out edge"
    );
    assert!(!latched(&rig, account).await);
}

/// The borrowing and the pair are two questions now (VouchBack.md:3 vs
/// :21): an opinion on a stranger ends the first, but the pair with the
/// member who vouched the account in stays incomplete, so the vouch card
/// keeps standing beside a band that has left.
///
/// A member's opinion on someone other than their voucher ends the borrowing and still reads as not reciprocated.
/// ´claim:vouch:an-opinion-on-a-stranger-leaves-the-pair-incomplete´
#[sqlx::test(migrations = "../../migrations")]
async fn an_opinion_on_a_stranger_leaves_has_reciprocated_false(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (stranger, _) = rig.seed_member("sol", "sol@example.com").await;
    let (_, key, token) = wire_member(&rig, mira, "noa").await;
    let read = "{ me { invitedBy { id } hasReciprocated } }";

    land_stance(&rig, &token, &key, json!({ "target": stranger })).await;
    assert_eq!(wire_borrowed(&rig, &token).await, None);
    let me = rig.gql(Some(&token), read, json!({})).await;
    assert_eq!(me["me"]["invitedBy"]["id"], mira.to_string());
    assert_eq!(
        me["me"]["hasReciprocated"], false,
        "an opinion on a stranger is not the vouch-back"
    );
}

/// "Toward any target" covers content as much as people: a first opinion
/// on a post ends the borrowing too.
///
/// (´claim:borrowed:an-opinion-toward-any-target-ends-the-borrowing´)
#[sqlx::test(migrations = "../../migrations")]
async fn an_opinion_on_a_post_ends_the_borrowing(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (_, sol_key) = rig.seed_member("sol", "sol@example.com").await;
    let sol = rig.log_in("sol@example.com").await;
    let prepared = rig
        .gql(
            Some(&sol),
            PREPARE_POST,
            json!({ "input": {
                "title": "a post",
                "content": "a body",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
            }}),
        )
        .await;
    let post = prepared["preparePost"]["node"].clone();
    rig.sign_prepared(&sol, &sol_key, &prepared["preparePost"]["writes"])
        .await;
    rig.close_and_ingest().await;

    let (_, key, token) = wire_member(&rig, mira, "noa").await;
    assert_eq!(wire_borrowed(&rig, &token).await.as_deref(), Some("mira"));
    land_stance(&rig, &token, &key, json!({ "target": post })).await;
    assert_eq!(wire_borrowed(&rig, &token).await, None);
}

/// Following a topic is the Affinity family, not an opinion, and only an
/// opinion starts the member's own view (VouchBack.md:19).
///
/// A landed Affinity never ends the borrowing.
/// ´claim:borrowed:an-affinity-never-ends-the-borrowing´
#[sqlx::test(migrations = "../../migrations")]
async fn an_affinity_never_ends_the_borrowing(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (account, key, token) = wire_member(&rig, mira, "noa").await;

    let writes = land_stance(&rig, &token, &key, json!({ "topicName": "gardening" })).await;
    assert_eq!(writes[0]["family"], "AFFINITY");
    assert_eq!(wire_borrowed(&rig, &token).await.as_deref(), Some("mira"));
    assert!(
        !store::landed_vouch_state(&rig.pool, account)
            .await
            .expect("query")
            .expect("landed")
            .first_opinion_latched
    );
}

/// "Signed" is the approval: a prepared write nobody has signed ends
/// nothing, one the device only pre-signed ends nothing either, and the
/// moment its approval is in, the borrowing is over, before anything lands
/// (VouchBack.md:15).
///
/// An approved, in-flight first opinion ends the borrowing; an unsigned one and one only pre-signed do not.
/// ´claim:borrowed:an-in-flight-first-opinion-ends-the-borrowing´
#[sqlx::test(migrations = "../../migrations")]
async fn an_in_flight_first_opinion_ends_the_borrowing(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (stranger, _) = rig.seed_member("sol", "sol@example.com").await;
    let (account, key, token) = wire_member(&rig, mira, "noa").await;

    let writes = prepare_stance(&rig, &token, json!({ "target": stranger })).await;
    assert_eq!(
        wire_borrowed(&rig, &token).await.as_deref(),
        Some("mira"),
        "an unsigned prepare ends nothing"
    );

    let signed = pre_sign_only(&rig, &token, &key, &writes).await;
    assert_eq!(
        wire_borrowed(&rig, &token).await.as_deref(),
        Some("mira"),
        "the first of the two signatures ends nothing"
    );

    approve(&rig, &token, &key, &signed).await;
    assert_eq!(wire_borrowed(&rig, &token).await, None);
    assert!(
        !store::landed_vouch_state(&rig.pool, account)
            .await
            .expect("query")
            .expect("landed")
            .first_opinion_latched,
        "an in-flight opinion never latches"
    );
}

/// The in-flight answer does not latch, which is what lets an expiry hand
/// the borrowing back: nothing of the member's ever reached the graph
/// (VouchBack.md:17). An approved opinion expires with what it waits on:
/// here the member's own post, signed once and never approved.
///
/// A first opinion that expires with none landed returns the borrowing.
/// ´claim:borrowed:an-expired-first-opinion-returns-the-borrowing´
#[sqlx::test(migrations = "../../migrations")]
async fn an_expired_first_opinion_returns_the_borrowing(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (_, key, token) = wire_member(&rig, mira, "noa").await;
    let post = rig
        .gql(
            Some(&token),
            PREPARE_POST,
            json!({ "input": {
                "content": "a body",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
            }}),
        )
        .await;
    pre_sign_only(&rig, &token, &key, &post["preparePost"]["writes"]).await;

    let target = json!({ "target": post["preparePost"]["node"] });
    let writes = prepare_stance(&rig, &token, target).await;
    rig.sign_prepared(&token, &key, &writes).await;
    assert_eq!(wire_borrowed(&rig, &token).await, None);

    walk_until_expired(&rig, &token, &writes[0]["id"]).await;
    assert_eq!(wire_borrowed(&rig, &token).await.as_deref(), Some("mira"));
}

/// Steps the clock with another member's posts until the GC collects the
/// member's write: one never approved, or one waiting on such a write. An
/// epoch closed meanwhile lands nothing of theirs.
async fn walk_until_expired(rig: &WireRig, token: &str, id: &Value) {
    let (_, walker_key) = rig.seed_member("walker", "walker@example.com").await;
    let walker = rig.log_in("walker@example.com").await;
    let mut state = Value::Null;
    for n in 0..6 {
        let walk = rig
            .gql(
                Some(&walker),
                PREPARE_POST,
                json!({ "input": {
                    "content": format!("a step of the clock, {n}"),
                    "license": { "attribution": 0.0, "provenance": 0.0 },
                    "pDirected": 0.1,
                }}),
            )
            .await;
        rig.sign_prepared(&walker, &walker_key, &walk["preparePost"]["writes"])
            .await;
        rig.close_and_ingest_under(1).await;
        state = staged_state(rig, token, id).await;
        if state == "EXPIRED" || state.is_null() {
            break;
        }
    }
    assert!(
        state == "EXPIRED" || state.is_null(),
        "the GC collected the opinion: {state}"
    );
}

/// An opinion staged during the application is carried with it and signs
/// with the vouch-in batch, so the borrowing is already over at landing:
/// the band never stands (VouchBack.md:21), even before the device has
/// signed the released batch. Before landing the same carried opinion ends
/// nothing — the applicant keeps the issuer's view. The opinion is staged
/// through the real path, `prepareStance` as the applicant, and the account
/// lands through the real ceremony.
///
/// An opinion carried from the application ends the borrowing at the landing itself.
/// ´claim:borrowed:a-carried-opinion-ends-the-borrowing-at-landing´
#[sqlx::test(migrations = "../../migrations")]
async fn an_opinion_carried_from_the_application_ends_the_borrowing_at_landing(pool: PgPool) {
    seed_genesis_moderator(&pool, "genesis_mod").await;
    let standin = StandIn::new(pool.clone(), StandInConfig::default());
    let boundary = StandInBoundary(standin.clone());
    let (inviter, inviter_key) = seed_funded_inviter(&pool, &standin, "mira").await;
    let stranger = seed_inviter(&pool, "sol").await;
    let account = seed_applicant(&pool, inviter, "noa").await;
    verify_email(&pool, account).await;
    let key = attach_key(&pool, account).await;
    let schema = schema(pool.clone());
    carry_opinion(&schema, account, stranger).await;
    assert_eq!(
        borrowed_handle(&schema, viewer(account)).await.as_deref(),
        Some("mira")
    );

    let path = store::current_application_for(&pool, account)
        .await
        .expect("query")
        .expect("path")
        .id;
    let vouch = onboarding::approve_applicants(
        &pool,
        &boundary,
        &OnboardingConfig::default(),
        &SigningRateLimit::UNLIMITED,
        inviter,
        &[Approval {
            application: path,
            p_d: 0.2,
            p_i: 0.2,
        }],
    )
    .await
    .expect("vouches")
    .remove(0);
    sign(&pool, &standin, &boundary, &inviter_key, vouch.id).await;
    let registration = staged::list_for_actor(&pool, account)
        .await
        .expect("lists")
        .into_iter()
        .find(|w| w.proposal.body.family == Family::Registration)
        .expect("the admission Registration");
    sign(&pool, &standin, &boundary, &key, registration.id).await;
    standin.close_epoch().await.expect("closes");
    api::ingest::ingest_pending(&boundary, &pool, api::ingest::DEFAULT_GC_AFTER_EPOCHS)
        .await
        .expect("ingests");
    assert_eq!(
        store::credentials_by_actor(&pool, account)
            .await
            .expect("query")
            .expect("row")
            .account_state,
        store::AccountState::Member
    );
    assert_eq!(borrowed_handle(&schema, viewer(account)).await, None);
}

/// Whatever an applicant stages — the vouch-back included — the issuer's
/// view holds until landing: the probe is never consulted before it. The
/// opinion is carried through the real path, `prepareStance` as the
/// applicant.
///
/// An applicant keeps their issuer's view whatever they have staged and signed.
/// ´claim:borrowed:an-applicant-keeps-the-issuers-view´
#[sqlx::test(migrations = "../../migrations")]
async fn an_applicants_staged_opinion_does_not_end_the_borrowing(pool: PgPool) {
    seed_genesis_moderator(&pool, "genesis_mod").await;
    let inviter = seed_inviter(&pool, "mira").await;
    let account = seed_applicant(&pool, inviter, "noa").await;
    verify_email(&pool, account).await;
    attach_key(&pool, account).await;
    let schema = schema(pool);
    carry_opinion(&schema, account, inviter).await;
    assert_eq!(
        borrowed_handle(&schema, viewer(account)).await.as_deref(),
        Some("mira")
    );
}
/// The vouch-back is an opinion like any other here: it ends the
/// borrowing, and it is also the one that answers the prompt.
///
/// A member's landed vouch-back ends the borrowing and reads as reciprocated.
/// ´claim:borrowed:the-vouch-back-ends-the-borrowing´
#[sqlx::test(migrations = "../../migrations")]
async fn the_vouch_back_ends_the_borrowing(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (account, key, token) = wire_member(&rig, mira, "noa").await;

    land_stance(&rig, &token, &key, json!({ "target": mira })).await;
    assert_eq!(wire_borrowed(&rig, &token).await, None);
    let me = rig
        .gql(
            Some(&token),
            "{ me { invitedBy { id } hasReciprocated } }",
            json!({}),
        )
        .await;
    assert_eq!(me["me"]["hasReciprocated"], true);
    assert_eq!(me["me"]["invitedBy"]["id"], mira.to_string());
    assert!(
        store::admitting_voucher_of(&rig.pool, account)
            .await
            .expect("query")
            .is_some()
    );
}

/// The vouch card leaves at the approval, not at the prepare and not at the
/// first of the two signatures, and comes back when a signed vouch-back
/// expires instead of landing (VouchBack.md:66): `hasReciprocated` counts a
/// staged Opinion toward the voucher only once the member approved it (auth.md
/// "Reciprocation is the joiner's own act"), the same moment the borrowing
/// beside it ends (VouchBack.md:30).
///
/// A vouch-back unsigned or only pre-signed does not read as reciprocated, an approved one does, and an expired one no longer does.
/// ´claim:vouch:a-vouch-back-reads-as-reciprocated-from-its-approval-until-it-expires´
#[sqlx::test(migrations = "../../migrations")]
async fn a_vouch_back_reads_as_reciprocated_from_its_approval_until_it_expires(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (account, key, token) = wire_member(&rig, mira, "noa").await;
    let before = rig
        .gql(
            Some(&token),
            "{ me { invitedBy { id } hasReciprocated } }",
            json!({}),
        )
        .await;
    assert_eq!(before["me"]["invitedBy"]["id"], mira.to_string());
    assert_eq!(
        before["me"]["hasReciprocated"], false,
        "the pair starts incomplete"
    );

    let writes = prepare_stance(&rig, &token, json!({ "target": mira })).await;
    assert_eq!(writes.as_array().expect("writes").len(), 1, "{writes}");
    assert_eq!(writes[0]["family"], "OPINION");
    assert_eq!(
        staged_state(&rig, &token, &writes[0]["id"]).await,
        "AWAITING_PRE_SIGN",
        "the vouch-back is prepared and nothing of it is signed"
    );
    assert_eq!(
        wire_reciprocated(&rig, &token).await,
        false,
        "an unsigned prepare does not answer the prompt"
    );
    assert_eq!(wire_borrowed(&rig, &token).await.as_deref(), Some("mira"));

    let signed = pre_sign_only(&rig, &token, &key, &writes).await;
    assert_eq!(
        wire_reciprocated(&rig, &token).await,
        false,
        "the first of the two signatures does not answer it either"
    );
    assert_eq!(wire_borrowed(&rig, &token).await.as_deref(), Some("mira"));

    approve(&rig, &token, &key, &signed).await;
    assert_eq!(
        wire_reciprocated(&rig, &token).await,
        true,
        "the approval answers the prompt"
    );
    assert_eq!(wire_borrowed(&rig, &token).await, None);
    assert!(
        !store::reciprocation_latched(&rig.pool, account)
            .await
            .expect("query"),
        "the in-flight answer never latches"
    );

    let id = writes[0]["id"].as_str().expect("id").parse().expect("uuid");
    staged::expire_one(&rig.pool, id, 0).await.expect("expires");
    assert_eq!(
        wire_reciprocated(&rig, &token).await,
        false,
        "a signed vouch-back that expired hands the card back"
    );
}

/// The genesis account came through no invite at all, so there is no
/// vantage to hand over and none to name.
///
/// An account with no inviter borrows nobody's view from the start.
/// ´claim:borrowed:an-account-with-no-inviter-borrows-nobody´
#[sqlx::test(migrations = "../../migrations")]
async fn an_account_with_no_inviter_borrows_nobody(pool: PgPool) {
    let genesis_id = seed_genesis_moderator(&pool, "genesis_mod").await;

    let schema = schema(pool);
    assert_eq!(borrowed_handle(&schema, viewer(genesis_id)).await, None);
}

/// The dismissal is account state, never a device-local bit: put away on
/// one session, it stays away on every other (VouchBack.md:27), and a
/// repeat is harmless. The prompt's own question is untouched.
///
/// Dismissing the vouch-back prompt holds on every session of the account, and dismissing again changes nothing.
/// ´claim:vouch:the-dismissal-is-account-state´
#[sqlx::test(migrations = "../../migrations")]
async fn dismissing_the_vouch_back_holds_on_every_session(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let (_, _, phone) = wire_member(&rig, mira, "noa").await;
    let laptop = rig.log_in("noa@example.com").await;
    let read = "{ me { vouchBackDismissed hasReciprocated } }";

    let before = rig.gql(Some(&laptop), read, json!({})).await;
    assert_eq!(before["me"]["vouchBackDismissed"], false);

    let dismissed = rig.gql(Some(&phone), DISMISS, json!({})).await;
    assert_eq!(
        dismissed["dismissVouchBack"]["user"]["vouchBackDismissed"],
        true
    );
    let after = rig.gql(Some(&laptop), read, json!({})).await;
    assert_eq!(after["me"]["vouchBackDismissed"], true);
    assert_eq!(after["me"]["hasReciprocated"], false);

    let again = rig.gql(Some(&laptop), DISMISS, json!({})).await;
    assert_eq!(
        again["dismissVouchBack"]["user"]["vouchBackDismissed"],
        true
    );
}

/// Like `hasReciprocated`, the field exists only for the account's own
/// prompt; another viewer reads false rather than learning it.
///
/// Another viewer always reads the dismissal as false.
/// ´claim:vouch:the-dismissal-is-viewer-only´
#[sqlx::test(migrations = "../../migrations")]
async fn vouch_back_dismissed_is_viewer_only(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let mira_token = rig.log_in("mira@example.com").await;
    let (account, _, token) = wire_member(&rig, mira, "noa").await;
    rig.gql(Some(&token), DISMISS, json!({})).await;

    let read = "query($id: UUID!) { user(id: $id) { vouchBackDismissed } }";
    let own = rig.gql(Some(&token), read, json!({ "id": account })).await;
    assert_eq!(own["user"]["vouchBackDismissed"], true);
    let other = rig
        .gql(Some(&mira_token), read, json!({ "id": account }))
        .await;
    assert_eq!(other["user"]["vouchBackDismissed"], false);
    let anonymous = rig.gql(None, read, json!({ "id": account })).await;
    assert_eq!(anonymous["user"]["vouchBackDismissed"], false);
}

/// Dismissing is the account's own act, so it needs the account's session.
///
/// Dismissing without a session is refused as unauthenticated.
/// ´claim:vouch:dismissing-needs-a-session´
#[sqlx::test(migrations = "../../migrations")]
async fn dismiss_without_a_session_is_unauthenticated(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let json = rig.gql_raw(None, DISMISS, json!({})).await;
    assert_eq!(first_error_code(&json), "UNAUTHENTICATED", "{json}");
}

/// An applicant has no prompt and no landed row to keep the dismissal on,
/// so the call is refused rather than answered with a success that would
/// not survive landing.
///
/// An applicant's dismissal is refused as forbidden and leaves nothing behind.
/// ´claim:vouch:an-applicant-cannot-dismiss´
#[sqlx::test(migrations = "../../migrations")]
async fn an_applicant_cannot_dismiss(pool: PgPool) {
    let rig = WireRig::new(pool, api::ratelimit::RateLimitConfig::unlimited());
    let (mira, _) = rig.seed_member("mira", "mira@example.com").await;
    let hash = api::auth::hash_password(MEMBER_PASSWORD).expect("hash");
    let account = register(&rig.pool, mira, "noa", &hash).await;
    let token = rig.log_in("noa@example.com").await;

    let json = rig.gql_raw(Some(&token), DISMISS, json!({})).await;
    assert_eq!(first_error_code(&json), "FORBIDDEN", "{json}");

    land(&rig.pool, account).await;
    let me = rig
        .gql(Some(&token), "{ me { vouchBackDismissed } }", json!({}))
        .await;
    assert_eq!(me["me"]["vouchBackDismissed"], false);
}
