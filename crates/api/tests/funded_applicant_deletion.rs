//! A funded applicant deletes at once as long as its signed approval of
//! the Registration was not sent to Layer 1 (auth.md, the deletion
//! bullets): the decisive line is the relay's own send mark, set in a
//! committed write before every call to the host. These tests pin that
//! line from both sides — a mark committed first locks the deletion, a
//! deletion committed first leaves every relay entry point nothing to
//! send — and what the deletion takes and leaves: the unsent Registration
//! goes, the voucher's Opinion is expired, the funding row and the burn
//! stay with the address, which is never funded again.

use api::l1::StandInBoundary;
use api::onboarding::{self, Approval, OnboardingConfig};
use api::ratelimit::{RateLimitConfig, SigningRateLimit};
use common::l1::census::Family;
use common::l1::client::ActorKey;
use common::l1::proposal::PreSigned;
use postgres_store::staged::{self, PreSignedParts, StagedState};
use postgres_store::{PgPool, auth as store};
use serde_json::{Value, json};
use uuid::Uuid;

mod rig;
use rig::{MEMBER_PASSWORD, WireRig};

const DELETE_APPLICANT: &str = "mutation {
    deleteApplicantAccount { ok userErrors { code field } }
}";
const REQUEST: &str = "mutation($input: RequestAccountDeletionInput!) {
    requestAccountDeletion(input: $input) { userErrors { code field } }
}";
const PATH: &str = "query { me { deletionPath } }";

fn rig(pool: PgPool) -> WireRig {
    WireRig::new(pool, RateLimitConfig::unlimited())
}

fn transport_code(response: &Value) -> Option<&str> {
    response["errors"][0]["extensions"]["code"].as_str()
}

struct Member {
    id: Uuid,
    key: ActorKey,
}

async fn member(rig: &WireRig, handle: &str) -> Member {
    let (id, key) = rig
        .seed_member(handle, &format!("{handle}@example.com"))
        .await;
    Member { id, key }
}

struct Applicant {
    id: Uuid,
    key: ActorKey,
    token: String,
}

async fn invite_link(rig: &WireRig, inviter: &Member) -> Uuid {
    let token = rig
        .log_in(
            &sqlx::query_scalar::<_, String>(
                "SELECT email FROM user_credentials WHERE actor_id = $1",
            )
            .bind(inviter.id)
            .fetch_one(&rig.pool)
            .await
            .expect("email"),
        )
        .await;
    rig.gql(
        Some(&token),
        "mutation($input: CreateInviteLinkInput!) {
           createInviteLink(input: $input) { inviteLink { id } userErrors { code } }
         }",
        json!({ "input": { "expiresAt": "2099-01-01T00:00:00Z", "singleUse": false }}),
    )
    .await["createInviteLink"]["inviteLink"]["id"]
        .as_str()
        .expect("link")
        .parse()
        .expect("uuid")
}

/// An applicant registered through `inviter`'s link, verified and keyed
/// with `key` (a fresh one when None).
async fn applicant_with(
    rig: &WireRig,
    inviter: &Member,
    handle: &str,
    key: Option<ActorKey>,
) -> Applicant {
    let link = invite_link(rig, inviter).await;
    let email = format!("{handle}@example.com");
    let registered = rig
        .gql(
            None,
            "mutation($input: RegisterInput!) {
               register(input: $input) { auth { accessToken } userErrors { code field } }
             }",
            json!({ "input": {
                "inviteLink": link, "handle": handle,
                "email": email, "password": MEMBER_PASSWORD,
                "dateOfBirth": rig::ADULT_BIRTH,
            }}),
        )
        .await;
    let token = registered["register"]["auth"]["accessToken"]
        .as_str()
        .unwrap_or_else(|| panic!("registers: {registered}"))
        .to_string();
    let id: Uuid = sqlx::query_scalar("SELECT actor_id FROM user_credentials WHERE email = $1")
        .bind(&email)
        .fetch_one(&rig.pool)
        .await
        .expect("account");
    sqlx::query("UPDATE user_credentials SET email_verified_at = NOW() WHERE actor_id = $1")
        .bind(id)
        .execute(&rig.pool)
        .await
        .expect("verifies");
    let key = key.unwrap_or_else(ActorKey::generate);
    onboarding::attach_actor_key(&rig.pool, id, key.public_key_bytes(), key.address())
        .await
        .expect("attaches");
    Applicant { id, key, token }
}

async fn applicant(rig: &WireRig, inviter: &Member, handle: &str) -> Applicant {
    applicant_with(rig, inviter, handle, None).await
}

async fn path_of(rig: &WireRig, who: Uuid) -> Uuid {
    sqlx::query_scalar(
        "SELECT id FROM auth_applications WHERE account_id = $1 ORDER BY created_at LIMIT 1",
    )
    .bind(who)
    .fetch_one(&rig.pool)
    .await
    .expect("path")
}

async fn try_approve(
    rig: &WireRig,
    voucher: &Member,
    who: Uuid,
) -> Result<Vec<api::prepare::Prepared>, Vec<onboarding::ApprovalFault>> {
    let path = path_of(rig, who).await;
    onboarding::approve_applicants(
        &rig.pool,
        &StandInBoundary(rig.standin.clone()),
        &OnboardingConfig::default(),
        &SigningRateLimit::UNLIMITED,
        voucher.id,
        &[Approval {
            application: path,
            p_d: 0.4,
            p_i: 0.2,
        }],
    )
    .await
}

/// Approves; returns the vouch Opinion's staged id.
async fn approve(rig: &WireRig, voucher: &Member, who: &Applicant) -> Uuid {
    try_approve(rig, voucher, who.id)
        .await
        .unwrap_or_else(|e| panic!("approves: {e:?}"))
        .remove(0)
        .id
}

/// The applicant's staged admission Registration.
async fn registration(rig: &WireRig, who: Uuid) -> staged::StagedWrite {
    staged::list_for_actor(&rig.pool, who)
        .await
        .expect("lists")
        .into_iter()
        .find(|w| {
            w.proposal.body.family == Family::Registration
                && w.proposal.body.asserted_parents.is_empty()
                && w.state != StagedState::Expired
        })
        .expect("a staged admission Registration")
}

/// Leg 1 only: the device's pre-commitment, sealed by the host. Returns
/// the approval signature the device would send as leg 2.
async fn seal(rig: &WireRig, key: &ActorKey, staged_id: Uuid) -> Vec<u8> {
    let boundary = StandInBoundary(rig.standin.clone());
    let write = staged::load(&rig.pool, staged_id).await.expect("loads");
    let pre = PreSigned::sign(key, write.proposal.clone());
    let sealed =
        api::relay::submit_pre_signed(&boundary, &rig.pool, staged_id, PreSignedParts::from(&pre))
            .await
            .expect("seals");
    let host_key = rig.standin.host_public_key().await.expect("host key");
    pre.approve(key, &sealed, &host_key)
        .expect("approves")
        .approval_signature
}

/// Both legs, through the relay.
async fn sign(rig: &WireRig, key: &ActorKey, staged_id: Uuid) {
    let signature = seal(rig, key, staged_id).await;
    api::relay::submit_approval(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        staged_id,
        signature,
    )
    .await
    .expect("relays");
}

async fn deletion_path(rig: &WireRig, token: &str) -> String {
    let data = rig.gql(Some(token), PATH, json!({})).await;
    data["me"]["deletionPath"]
        .as_str()
        .unwrap_or_else(|| panic!("deletionPath: {data}"))
        .to_string()
}

async fn delete(rig: &WireRig, token: &str) -> Value {
    rig.gql_raw(Some(token), DELETE_APPLICANT, json!({})).await
}

fn deleted(answer: &Value) -> bool {
    answer["data"]["deleteApplicantAccount"]["ok"] == true
}

async fn count(rig: &WireRig, sql: &str, id: Uuid) -> i64 {
    sqlx::query_scalar(sql)
        .bind(id)
        .fetch_one(&rig.pool)
        .await
        .unwrap_or_else(|e| panic!("{sql}: {e}"))
}

async fn count_text(rig: &WireRig, sql: &str, value: &str) -> i64 {
    sqlx::query_scalar(sql)
        .bind(value)
        .fetch_one(&rig.pool)
        .await
        .unwrap_or_else(|e| panic!("{sql}: {e}"))
}

async fn account_exists(rig: &WireRig, id: Uuid) -> bool {
    count(rig, "SELECT COUNT(*) FROM actors WHERE id = $1", id).await == 1
}

async fn staged_state(rig: &WireRig, id: Uuid) -> String {
    sqlx::query_scalar("SELECT state FROM staged_writes WHERE id = $1")
        .bind(id)
        .fetch_one(&rig.pool)
        .await
        .expect("state")
}

/// The stand-in's status for an act, or None when the host never saw it.
async fn host_status(rig: &WireRig, act_id: &str) -> Option<String> {
    sqlx::query_scalar("SELECT status FROM l1_acts WHERE act_id = $1")
        .bind(act_id)
        .fetch_optional(&rig.pool)
        .await
        .expect("l1_acts")
}

/// The approval funded the address and staged the Registration; nothing
/// was signed. The path reads IMMEDIATE and the deletion runs at once:
/// the account's rows and its unsent Registration go, the voucher's
/// Opinion is expired, the vouch row goes with the application. The
/// funding row stays with its account cleared, and the burn stays on the
/// address beneath L1. Nothing reaches the mirror.
///
/// An approved, unsigned applicant deletes at once; its funding and burn stay with the address.
/// ´claim:deletion:an-unsent-funded-applicant-deletes-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unsent_funded_applicant_deletes_at_once_and_the_funding_stays(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    let address = noa.key.address();
    let vouch = approve(&rig, &mira, &noa).await;
    let burned: i64 =
        sqlx::query_scalar("SELECT burned_total_micro FROM l1_accounts WHERE address = $1")
            .bind(&address)
            .fetch_one(&rig.pool)
            .await
            .expect("the burn settled on the address");
    assert_eq!(burned, OnboardingConfig::default().admission_burn_micro);
    assert_eq!(deletion_path(&rig, &noa.token).await, "IMMEDIATE");

    let answer = delete(&rig, &noa.token).await;
    assert!(deleted(&answer), "{answer}");

    for (table, column) in [
        ("actors", "id"),
        ("user_credentials", "actor_id"),
        ("actor_profile_versions", "actor_id"),
        ("staged_writes", "actor_id"),
        ("auth_applications", "account_id"),
        ("auth_ask_links", "account_id"),
        ("auth_refresh_tokens", "user_id"),
    ] {
        let sql = format!("SELECT COUNT(*) FROM {table} WHERE {column} = $1");
        assert_eq!(count(&rig, &sql, noa.id).await, 0, "{table} kept a row");
    }
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM auth_application_vouches WHERE voucher_id = $1",
            mira.id
        )
        .await,
        0,
        "the vouch row went with the application"
    );
    assert_eq!(
        staged_state(&rig, vouch).await,
        "expired",
        "the voucher's Opinion"
    );
    let funding = store::admission_funding(&rig.pool, &address)
        .await
        .expect("reads")
        .expect("the funding row stays");
    assert_eq!(funding.account_id, None, "its account is cleared");
    assert_eq!(funding.triggered_by, Some(mira.id));
    let still: i64 =
        sqlx::query_scalar("SELECT burned_total_micro FROM l1_accounts WHERE address = $1")
            .bind(&address)
            .fetch_one(&rig.pool)
            .await
            .expect("l1_accounts");
    assert_eq!(still, burned, "nothing un-burns");

    rig.close_and_ingest().await;
    assert_eq!(
        count_text(
            &rig,
            "SELECT COUNT(*) FROM mirror_records WHERE author = $1",
            &address
        )
        .await,
        0,
        "nothing of the applicant reached the graph"
    );
}

/// The voucher's expired Opinion cannot be signed any more: the relay
/// refuses the pre-commitment of an expired write.
///
/// The voucher cannot sign the Opinion expired by the applicant's deletion.
/// ´claim:deletion:the-voucher-cannot-sign-an-expired-opinion´
#[sqlx::test(migrations = "../../migrations")]
async fn the_voucher_cannot_sign_the_expired_opinion(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    let vouch = approve(&rig, &mira, &noa).await;
    assert!(deleted(&delete(&rig, &noa.token).await));

    let write = staged::load(&rig.pool, vouch).await.expect("loads");
    let pre = PreSigned::sign(&mira.key, write.proposal.clone());
    let refused = api::relay::submit_pre_signed(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        vouch,
        PreSignedParts::from(&pre),
    )
    .await;
    assert!(refused.is_err(), "the expired Opinion is refused");
    assert_eq!(
        host_status(&rig, &write.proposal.body.act_id().to_string()).await,
        None,
        "the host never saw it"
    );
}

/// The same email, handle and key come back free: the email and handle
/// register a new account, and the key attaches to it — but the address
/// is never funded twice: approving the new account burns nothing more.
///
/// After a funded applicant's deletion its email and handle are free and its address is never funded again.
/// ´claim:deletion:a-funded-address-is-never-funded-twice-after-deletion´
#[sqlx::test(migrations = "../../migrations")]
async fn a_deleted_funded_address_is_never_funded_twice(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    let address = noa.key.address();
    approve(&rig, &mira, &noa).await;
    assert!(deleted(&delete(&rig, &noa.token).await));

    let again = applicant_with(&rig, &mira, "noa", Some(noa.key)).await;
    assert_ne!(again.id, noa.id);
    approve(&rig, &mira, &again).await;
    assert_eq!(
        count_text(
            &rig,
            "SELECT COUNT(*) FROM l1_admission_burns WHERE address = $1",
            &address
        )
        .await,
        1,
        "one burn for the address, ever"
    );
    assert_eq!(
        count_text(
            &rig,
            "SELECT COUNT(*) FROM auth_admission_fundings WHERE address = $1",
            &address
        )
        .await,
        1
    );
    let funding = store::admission_funding(&rig.pool, &address)
        .await
        .expect("reads")
        .expect("row");
    assert_eq!(funding.account_id, None, "the row keeps its first claim");
    assert_eq!(
        deletion_path(&rig, &again.token).await,
        "IMMEDIATE",
        "the new account has sent nothing either"
    );
}

/// The host sealed the Registration's pre-commitment (leg 1), but no
/// approval was given: the act cannot be ordered, so the deletion is
/// immediate, and the host's sealed act stays unapproved.
///
/// A sealed Registration without an approval still deletes at once.
/// ´claim:deletion:a-sealed-unapproved-registration-deletes-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_sealed_unapproved_registration_deletes_at_once(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    approve(&rig, &mira, &noa).await;
    let reg = registration(&rig, noa.id).await;
    seal(&rig, &noa.key, reg.id).await;
    let act = reg.proposal.body.act_id().to_string();
    assert_eq!(host_status(&rig, &act).await.as_deref(), Some("sealed"));
    assert_eq!(deletion_path(&rig, &noa.token).await, "IMMEDIATE");
    assert!(deleted(&delete(&rig, &noa.token).await));
    assert_eq!(host_status(&rig, &act).await.as_deref(), Some("sealed"));
}

/// An approval held while the burn settles (`RELAYING`) has sent
/// nothing: the deletion is immediate. When the burn then settles, the
/// settlement pass finds no hold to relay, and a relay of the captured
/// witness is refused at its send mark: the host never approves the act.
///
/// A held approval is not sent: the deletion is immediate and the hold is never relayed.
/// ´claim:deletion:a-held-approval-is-not-sent´
#[sqlx::test(migrations = "../../migrations")]
async fn a_held_approval_is_not_sent(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    let address = noa.key.address();
    approve(&rig, &mira, &noa).await;
    sqlx::query(
        "UPDATE auth_admission_fundings SET settled_at = NULL, ticket = NULL WHERE address = $1",
    )
    .bind(&address)
    .execute(&rig.pool)
    .await
    .expect("back to unsettled");
    let reg = registration(&rig, noa.id).await;
    let act = reg.proposal.body.act_id().to_string();
    let signature = seal(&rig, &noa.key, reg.id).await;
    api::relay::submit_approval(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        reg.id,
        signature.clone(),
    )
    .await
    .expect("held");
    assert_eq!(staged_state(&rig, reg.id).await, "relaying");
    assert_eq!(
        count(
            &rig,
            "SELECT approval_sends_open::BIGINT FROM staged_writes WHERE id = $1",
            reg.id
        )
        .await,
        0,
        "a hold marks no send"
    );
    assert_eq!(deletion_path(&rig, &noa.token).await, "IMMEDIATE");
    assert!(deleted(&delete(&rig, &noa.token).await));

    sqlx::query("UPDATE auth_admission_fundings SET settled_at = NOW() WHERE address = $1")
        .bind(&address)
        .execute(&rig.pool)
        .await
        .expect("the burn settles");
    let pass =
        onboarding::settle_admission_fundings(&StandInBoundary(rig.standin.clone()), &rig.pool)
            .await;
    assert!(pass.relayed.is_empty(), "no hold left to relay");
    assert!(
        api::relay::relay_held(
            &StandInBoundary(rig.standin.clone()),
            &rig.pool,
            reg.id,
            signature
        )
        .await
        .is_err()
    );
    assert_eq!(host_status(&rig, &act).await.as_deref(), Some("sealed"));
}

/// A send marked and not answered — the host may hold the approval —
/// locks the deletion: both verbs refuse FORBIDDEN and nothing goes.
///
/// A marked send of the Registration's approval locks the deletion.
/// ´claim:deletion:a-marked-send-locks-the-deletion´
#[sqlx::test(migrations = "../../migrations")]
async fn a_marked_send_locks_the_deletion(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    approve(&rig, &mira, &noa).await;
    let reg = registration(&rig, noa.id).await;
    seal(&rig, &noa.key, reg.id).await;
    staged::mark_approval_sent(
        &rig.pool,
        reg.id,
        &[0x5A; 64],
        api::relay::RESEND_FIRST_DELAY_SECS,
    )
    .await
    .expect("marks");
    assert_eq!(deletion_path(&rig, &noa.token).await, "LOCKED");
    let answer = delete(&rig, &noa.token).await;
    assert_eq!(transport_code(&answer), Some("FORBIDDEN"), "{answer}");
    assert_eq!(
        answer["errors"][0]["message"],
        "the registration was sent; it can be deleted once it lands"
    );
    let mailed = rig
        .gql_raw(
            Some(&noa.token),
            REQUEST,
            json!({ "input": { "includeContent": null } }),
        )
        .await;
    assert_eq!(transport_code(&mailed), Some("FORBIDDEN"), "{mailed}");
    assert!(account_exists(&rig, noa.id).await);
    assert_eq!(staged_state(&rig, reg.id).await, "awaiting_approval");
}

/// A relayed Registration (the host's acceptance recorded) locks the
/// deletion until it lands; once ingested, the mailed path opens.
///
/// A relayed Registration locks the deletion until it lands, then the mailed path opens.
/// ´claim:deletion:a-relayed-registration-locks-until-it-lands´
#[sqlx::test(migrations = "../../migrations")]
async fn a_relayed_registration_locks_until_it_lands(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    approve(&rig, &mira, &noa).await;
    let reg = registration(&rig, noa.id).await;
    sign(&rig, &noa.key, reg.id).await;
    assert_eq!(deletion_path(&rig, &noa.token).await, "LOCKED");
    let answer = delete(&rig, &noa.token).await;
    assert_eq!(transport_code(&answer), Some("FORBIDDEN"), "{answer}");
    rig.close_and_ingest().await;
    assert_eq!(deletion_path(&rig, &noa.token).await, "BY_LINK");
}

/// The invariant the line rests on, from the relay's side: a send marked
/// while the deletion waits for the staged row is seen by the deletion,
/// which then refuses and deletes nothing. The mark holds the row from
/// its write to its commit, as the relay's own statement does.
///
/// A send marked while the deletion waits for the staged row locks the deletion.
/// ´claim:deletion:a-send-marked-while-the-deletion-waits-locks-it´
#[sqlx::test(migrations = "../../migrations")]
async fn a_send_marked_while_the_deletion_waits_locks_it(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    approve(&rig, &mira, &noa).await;
    let reg = registration(&rig, noa.id).await;
    seal(&rig, &noa.key, reg.id).await;
    assert_eq!(deletion_path(&rig, &noa.token).await, "IMMEDIATE");

    let mut tx = rig.pool.begin().await.expect("begins");
    sqlx::query(
        "UPDATE staged_writes SET approval_sends_open = approval_sends_open + 1
         WHERE id = $1 AND kept_at IS NULL AND content_commitment IS NOT NULL",
    )
    .bind(reg.id)
    .execute(&mut *tx)
    .await
    .expect("the relay marks its send");
    let verb = delete(&rig, &noa.token);
    let relay = async move {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        tx.commit().await.expect("the mark commits");
    };
    let (answer, ()) = tokio::join!(verb, relay);
    assert_eq!(transport_code(&answer), Some("FORBIDDEN"), "{answer}");
    assert!(account_exists(&rig, noa.id).await);
    assert_eq!(deletion_path(&rig, &noa.token).await, "LOCKED");
}

/// The same invariant from the deletion's side: once the deletion
/// committed, every relay entry point finds nothing to send — the send
/// mark refuses a row that is gone, the device's approval leg and the
/// settlement pass's relay of a hold both fail before the host — and the
/// host's act stays sealed, never approved.
///
/// After the deletion no relay entry point can send the Registration's approval.
/// ´claim:deletion:after-the-deletion-no-relay-entry-sends´
#[sqlx::test(migrations = "../../migrations")]
async fn after_the_deletion_no_relay_entry_sends(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    approve(&rig, &mira, &noa).await;
    let reg = registration(&rig, noa.id).await;
    let act = reg.proposal.body.act_id().to_string();
    let signature = seal(&rig, &noa.key, reg.id).await;
    assert!(deleted(&delete(&rig, &noa.token).await));

    let boundary = StandInBoundary(rig.standin.clone());
    assert!(
        matches!(
            staged::mark_approval_sent(
                &rig.pool,
                reg.id,
                &[0x5A; 64],
                api::relay::RESEND_FIRST_DELAY_SECS
            )
            .await,
            Err(staged::StagedError::NotFound(_))
        ),
        "the mark refuses a row that is gone"
    );
    assert!(
        api::relay::submit_approval(&boundary, &rig.pool, reg.id, signature.clone())
            .await
            .is_err()
    );
    assert!(
        api::relay::relay_held(&boundary, &rig.pool, reg.id, signature)
            .await
            .is_err()
    );
    assert_eq!(host_status(&rig, &act).await.as_deref(), Some("sealed"));
}

/// An approval and the deletion of an unfunded applicant race for the
/// account lock. Whichever wins, the account is deleted — nothing was
/// sent either way — and nothing dangles: no staged write of its
/// remains, and if the approval won, its funding row stays with the
/// account cleared and the voucher's Opinion is expired.
///
/// An approval racing the deletion ends deleted, with nothing left in flight.
/// ´claim:deletion:an-approval-racing-the-deletion-leaves-nothing-in-flight´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approval_racing_the_deletion_leaves_nothing_in_flight(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    let address = noa.key.address();
    let (approval, answer) =
        tokio::join!(try_approve(&rig, &mira, noa.id), delete(&rig, &noa.token));
    assert!(deleted(&answer), "{answer}");
    assert!(!account_exists(&rig, noa.id).await);
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1",
            noa.id
        )
        .await,
        0
    );
    let live_opinions = count(
        &rig,
        "SELECT COUNT(*) FROM staged_writes
         WHERE actor_id = $1 AND family = 'opinion' AND state <> 'expired'",
        mira.id,
    )
    .await;
    assert_eq!(live_opinions, 0, "no vouch Opinion dangles");
    let funding = store::admission_funding(&rig.pool, &address)
        .await
        .expect("reads");
    match approval {
        Ok(_) => {
            let funding = funding.expect("the approval won and funded");
            assert_eq!(funding.account_id, None);
        }
        Err(_) => assert!(funding.is_none(), "the deletion won; nothing funded"),
    }
}

/// Two deletions at once: the account lock serializes them, one deletes
/// and the other finds the account gone and its session with it.
///
/// Two deletions at once delete the account once.
/// ´claim:deletion:two-deletions-at-once-delete-once´
#[sqlx::test(migrations = "../../migrations")]
async fn two_deletions_at_once_delete_once(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    let vouch = approve(&rig, &mira, &noa).await;
    let (first, second) = tokio::join!(delete(&rig, &noa.token), delete(&rig, &noa.token));
    let oks = [&first, &second].iter().filter(|a| deleted(a)).count();
    assert_eq!(oks, 1, "{first} / {second}");
    let other = if deleted(&first) { &second } else { &first };
    assert_eq!(transport_code(other), Some("UNAUTHENTICATED"), "{other}");
    assert_eq!(staged_state(&rig, vouch).await, "expired");
}

/// The lost-key case: an approval nobody ever signed is collected by the
/// GC and its vouch lapses; the funding row stays. The applicant can
/// still delete at once — nothing was ever sent.
///
/// An applicant whose unsigned Registration was collected deletes at once.
/// ´claim:deletion:a-collected-unsent-registration-deletes-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_collected_unsent_registration_deletes_at_once(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let noa = applicant(&rig, &mira, "noa").await;
    approve(&rig, &mira, &noa).await;
    rig.close_and_ingest_under(0).await;
    rig.close_and_ingest_under(0).await;
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM auth_applications WHERE account_id = $1 AND approved_at IS NULL",
            noa.id
        )
        .await,
        1,
        "the vouch lapsed and the path waits again"
    );
    assert_eq!(deletion_path(&rig, &noa.token).await, "IMMEDIATE");
    assert!(deleted(&delete(&rig, &noa.token).await));
    assert!(
        store::admission_funding(&rig.pool, &noa.key.address())
            .await
            .expect("reads")
            .is_some(),
        "the funding row stays"
    );
}
