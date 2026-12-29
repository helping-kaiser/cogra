//! A frozen account over the real HTTP surface (auth.md "A frozen
//! account"): every write refused with one code that names the kind, the
//! session and the reads left alone, the device locks a legal hold keeps
//! shut, the mailed links, and what a freeze keeps from being deleted.
//! Requires a live Postgres (`make up`).

use api::deletion;
use api::l1::StandInBoundary;
use api::media::MediaAreas;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use postgres_store::freeze::{self, Act, Freeze, FreezeKind, Outcome};
use postgres_store::{MIGRATOR, PgPool, auth as store};
use serde_json::{Value, json};
use sqlx::migrate::{Migrate, Migration, MigrationType};
use std::collections::BTreeSet;
use tower::ServiceExt;
use uuid::Uuid;

mod rig;
use rig::operations::every_operation;
use rig::{MEMBER_PASSWORD, WireRig, body_json, photo_with_location};

const ME: &str = "query { me { id accountState accountFreeze } }";
const LOG_IN: &str = "mutation($input: LogInInput!) { logIn(input: $input) {
    auth { accessToken refreshToken user { accountFreeze } } userErrors { code } } }";
const REFRESH: &str = "mutation($input: RefreshSessionInput!) { refreshSession(input: $input) {
    auth { accessToken refreshToken user { accountFreeze } } userErrors { code } } }";
const ISSUE: &str = "mutation { issueDeviceLock { lock { id secret } userErrors { code } } }";
const RELEASE: &str = "mutation($input: ReleaseDeviceLockInput!) {
    releaseDeviceLock(input: $input) { secret userErrors { code } } }";
const DISCARD: &str = "mutation($input: DiscardDeviceLockInput!) {
    discardDeviceLock(input: $input) { ok userErrors { code } } }";
const REQUEST_DELETION: &str =
    "mutation { requestAccountDeletion(input: { includeContent: false }) {
    userErrors { code } } }";
const CONFIRM_DELETION: &str = "mutation($input: ConfirmAccountDeletionInput!) {
    confirmAccountDeletion(input: $input) {
        accountDeletion { scheduledFor } userErrors { code } } }";
const VERIFY: &str = "mutation($input: VerifyEmailInput!) {
    verifyEmail(input: $input) { ok userErrors { code } } }";
const RESEND: &str = "mutation($input: ResendVerificationEmailInput!) {
    resendVerificationEmail(input: $input) { ok } }";
const REGISTER: &str = "mutation($input: RegisterInput!) { register(input: $input) {
    auth { accessToken } userErrors { code field } } }";

const KINDS: [(Act, &str); 2] = [(Act::Freeze, "ORDINARY"), (Act::Hold, "HOLD")];

async fn act(rig: &WireRig, user: Uuid, act: Act) -> Outcome {
    freeze::apply(&rig.pool, user, act).await.expect("applies")
}

/// Applies an act that must change the state.
async fn change(rig: &WireRig, user: Uuid, what: Act) -> Option<Freeze> {
    match act(rig, user, what).await {
        Outcome::Changed { now, .. } => now,
        other => panic!("{what:?} changed nothing: {other:?}"),
    }
}

fn assert_frozen(response: &Value, kind: &str, what: &str) {
    let extensions = &response["errors"][0]["extensions"];
    assert_eq!(extensions["code"], "ACCOUNT_FROZEN", "{what}: {response}");
    assert_eq!(extensions["accountFreeze"], kind, "{what}: {response}");
}

async fn log_in(rig: &WireRig, email: &str) -> Value {
    rig.gql(
        None,
        LOG_IN,
        json!({ "input": { "email": email, "password": MEMBER_PASSWORD } }),
    )
    .await["logIn"]["auth"]
        .clone()
}

fn text(value: &Value) -> &str {
    value
        .as_str()
        .unwrap_or_else(|| panic!("no text in {value}"))
}

async fn count(rig: &WireRig, sql: &str, id: Uuid) -> i64 {
    sqlx::query_scalar(sql)
        .bind(id)
        .fetch_one(&rig.pool)
        .await
        .unwrap_or_else(|e| panic!("{sql}: {e}"))
}

/// Every mutation of the schema is sent by a frozen member, under each
/// kind. What stays open is named here in full, so opening one more is a
/// change to this test. The last five of them decide by the lock, link or
/// address they are given, and here that names nothing of the account.
/// `revokeSession` is left out: naming no session would end this one, and
/// its own test covers it. An open mutation has to answer with `data`, the
/// proof that it got past validation and met the gate.
///
/// Under either freeze every mutation is refused with ACCOUNT_FROZEN naming the kind, save the ones that sign in, refresh, end a session or keep a device lock.
/// ´claim:freeze:every-write-is-refused´
#[sqlx::test(migrations = "../../migrations")]
async fn every_write_of_a_frozen_account_is_refused(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    let token = rig.log_in("mia@example.com").await;
    let open = BTreeSet::from([
        "confirmPasswordReset",
        "issueDeviceLock",
        "logIn",
        "refreshSession",
        "register",
        "requestPasswordReset",
        "revokeSession",
        "confirmAccountDeletion",
        "discardDeviceLock",
        "releaseDeviceLock",
        "resendVerificationEmail",
        "verifyEmail",
    ]);
    let mutations = every_operation("Mutation");
    assert!(mutations.len() > open.len());
    for (kind, name) in KINDS {
        change(&rig, user, kind).await;
        for (mutation, request) in &mutations {
            if mutation == "revokeSession" {
                continue;
            }
            let response = rig.gql_raw(Some(&token), request, json!({})).await;
            if open.contains(mutation.as_str()) {
                assert_ne!(
                    response["errors"][0]["extensions"]["code"], "ACCOUNT_FROZEN",
                    "{mutation}: {response}"
                );
                assert!(
                    response.get("data").is_some(),
                    "{mutation} did not run: {response}"
                );
            } else {
                assert_frozen(&response, name, mutation);
                assert_eq!(response["errors"][0]["path"], json!([mutation]));
            }
        }
    }
    change(&rig, user, Act::Unfreeze).await;
    let after = rig
        .gql_raw(
            Some(&token),
            "mutation { markNotificationsSeen { __typename } }",
            json!({}),
        )
        .await;
    assert_ne!(
        after["errors"][0]["extensions"]["code"], "ACCOUNT_FROZEN",
        "{after}"
    );
}

/// A request without a session keeps its own refusal, and a write aliased
/// in a request is refused under the alias.
///
/// The freeze is asked only of a request with a session; without one a write stays unauthenticated.
/// ´claim:freeze:a-guest-keeps-its-own-refusal´
#[sqlx::test(migrations = "../../migrations")]
async fn a_guest_keeps_its_own_refusal(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    let token = rig.log_in("mia@example.com").await;
    change(&rig, user, Act::Freeze).await;
    let write = "mutation { mine: cancelAccountDeletion { __typename } }";
    let guest = rig.gql_raw(None, write, json!({})).await;
    assert_eq!(guest["errors"][0]["extensions"]["code"], "UNAUTHENTICATED");
    let own = rig.gql_raw(Some(&token), write, json!({})).await;
    assert_frozen(&own, "ORDINARY", "aliased");
    assert_eq!(own["errors"][0]["path"], json!(["mine"]));
}

/// The session from before the freeze reads and refreshes, a new sign-in
/// works, both answers and `me` name the kind, and the session ends when
/// its holder ends it.
///
/// Under either freeze the holder reads, refreshes, signs in and ends a session, and each answer names the kind.
/// ´claim:freeze:the-session-lives-on´
#[sqlx::test(migrations = "../../migrations")]
async fn the_session_lives_on_and_names_the_kind(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    let mut session = log_in(&rig, "mia@example.com").await;
    assert_eq!(session["user"]["accountFreeze"], Value::Null);
    for (kind, name) in KINDS {
        change(&rig, user, kind).await;
        let me = rig
            .gql(Some(text(&session["accessToken"])), ME, json!({}))
            .await;
        assert_eq!(me["me"]["accountFreeze"], name);
        assert_eq!(me["me"]["accountState"], "MEMBER", "the state is untouched");
        let refreshed = rig
            .gql(
                None,
                REFRESH,
                json!({ "input": { "refreshToken": session["refreshToken"] } }),
            )
            .await;
        session = refreshed["refreshSession"]["auth"].clone();
        assert_eq!(session["user"]["accountFreeze"], name, "{refreshed}");
        let fresh = log_in(&rig, "mia@example.com").await;
        assert_eq!(fresh["user"]["accountFreeze"], name);
        let token = text(&fresh["accessToken"]);
        let ended = rig
            .gql(
                Some(token),
                "mutation { revokeSession(input: {}) { session { id } userErrors { code } } }",
                json!({}),
            )
            .await;
        assert_eq!(ended["revokeSession"]["userErrors"], json!([]));
        assert!(!rig.signed_in(token).await);
    }
    change(&rig, user, Act::Unfreeze).await;
    let me = rig
        .gql(Some(text(&session["accessToken"])), ME, json!({}))
        .await;
    assert_eq!(me["me"]["accountFreeze"], Value::Null);
}

/// Another viewer reads nothing of the freeze.
///
/// An account's freeze reads as null to every other viewer.
/// ´claim:freeze:the-freeze-is-viewer-only´
#[sqlx::test(migrations = "../../migrations")]
async fn the_freeze_is_viewer_only(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    rig.seed_member("noa", "noa@example.com").await;
    let other = rig.log_in("noa@example.com").await;
    change(&rig, user, Act::Hold).await;
    for token in [None, Some(other.as_str())] {
        let read = rig
            .gql(
                token,
                "query($id: UUID!) { user(id: $id) { handle accountFreeze } }",
                json!({ "id": user }),
            )
            .await;
        assert_eq!(read["user"]["handle"], "mia", "{read}");
        assert_eq!(read["user"]["accountFreeze"], Value::Null);
    }
}

/// Both ways bytes come in answer before a resolver runs, and both refuse.
///
/// The upload form and the part route refuse a frozen account's bytes with ACCOUNT_FROZEN and the kind.
/// ´claim:freeze:both-upload-doors-refuse´
#[sqlx::test(migrations = "../../migrations")]
async fn both_upload_doors_refuse(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    let token = rig.log_in("mia@example.com").await;
    let file = photo_with_location();
    let begun = rig
        .gql(
            Some(&token),
            "mutation($input: BeginMediaUploadInput!) { beginMediaUpload(input: $input) {
               upload { id } userErrors { code } } }",
            json!({ "input": { "declaredBytes": file.len(), "kind": "STILL" } }),
        )
        .await;
    let session = text(&begun["beginMediaUpload"]["upload"]["id"]).to_owned();
    for (kind, name) in KINDS {
        change(&rig, user, kind).await;
        let form = rig.upload_media_raw(&token, &file).await;
        assert_frozen(&form, name, "the form");
        let part = rig
            .app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri(format!("/media/uploads/{session}/parts/1"))
                    .header("authorization", format!("Bearer {token}"))
                    .body(Body::from(file.clone()))
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(part.status(), StatusCode::FORBIDDEN);
        let body = body_json(part).await;
        assert_eq!(body["code"], "ACCOUNT_FROZEN", "{body}");
        assert_eq!(body["accountFreeze"], name, "{body}");
    }
}

/// A lock and its secret, as the device holds them.
async fn issue(rig: &WireRig, token: &str) -> (String, String) {
    let data = rig.gql(Some(token), ISSUE, json!({})).await;
    let lock = &data["issueDeviceLock"]["lock"];
    (
        text(&lock["id"]).to_owned(),
        text(&lock["secret"]).to_owned(),
    )
}

async fn release(rig: &WireRig, token: &str, lock: &str, password: &str) -> Value {
    rig.gql_raw(
        Some(token),
        RELEASE,
        json!({ "input": { "lock": lock, "password": password } }),
    )
    .await
}

fn assert_opens(response: &Value, secret: &str) {
    assert_eq!(
        response["data"]["releaseDeviceLock"]["secret"], secret,
        "{response}"
    );
}

/// A lock from before the hold stays shut, and survives a discard; one
/// issued under the hold opens. The earlier lock opens again when the hold
/// becomes an ordinary freeze. The password is asked for first, as ever.
///
/// Under a legal hold a device lock made before it neither opens nor is discarded, one made under it works, and the earlier one opens once the hold ends.
/// ´claim:freeze:a-hold-keeps-earlier-locks-shut´
#[sqlx::test(migrations = "../../migrations")]
async fn a_hold_keeps_earlier_device_locks_shut(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    let token = rig.log_in("mia@example.com").await;
    let (before, before_secret) = issue(&rig, &token).await;

    change(&rig, user, Act::Freeze).await;
    let (between, between_secret) = issue(&rig, &token).await;
    let opened = release(&rig, &token, &before, MEMBER_PASSWORD).await;
    assert_opens(&opened, &before_secret);

    change(&rig, user, Act::Hold).await;
    for lock in [&before, &between] {
        let shut = release(&rig, &token, lock, MEMBER_PASSWORD).await;
        assert_frozen(&shut, "HOLD", "release");
        assert!(!shut.to_string().contains(&before_secret));
        let kept = rig
            .gql_raw(Some(&token), DISCARD, json!({ "input": { "lock": lock } }))
            .await;
        assert_frozen(&kept, "HOLD", "discard");
    }
    let wrong = release(&rig, &token, &before, "not the password").await;
    assert!(wrong.get("errors").is_none(), "{wrong}");
    assert_eq!(wrong["data"]["releaseDeviceLock"]["secret"], Value::Null);

    let (under, under_secret) = issue(&rig, &token).await;
    let opened = release(&rig, &token, &under, MEMBER_PASSWORD).await;
    assert_opens(&opened, &under_secret);

    change(&rig, user, Act::ReleaseHold).await;
    let opened = release(&rig, &token, &before, MEMBER_PASSWORD).await;
    assert_opens(&opened, &before_secret);
    let opened = release(&rig, &token, &between, MEMBER_PASSWORD).await;
    assert_opens(&opened, &between_secret);
}

/// A lock that is not the account's still reads as gone under a hold, so
/// the hold says nothing about another account's locks.
///
/// Under a legal hold an unknown lock, or another account's, still reads as not found.
/// ´claim:freeze:a-foreign-lock-still-reads-as-gone´
#[sqlx::test(migrations = "../../migrations")]
async fn a_foreign_lock_still_reads_as_gone(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    rig.seed_member("noa", "noa@example.com").await;
    let (foreign, _) = issue(&rig, &rig.log_in("noa@example.com").await).await;
    let token = rig.log_in("mia@example.com").await;
    change(&rig, user, Act::Hold).await;
    for lock in [foreign, Uuid::new_v4().to_string()] {
        let response = release(&rig, &token, &lock, MEMBER_PASSWORD).await;
        assert_eq!(
            response["data"]["releaseDeviceLock"]["userErrors"][0]["code"], "NOT_FOUND",
            "{response}"
        );
    }
}

async fn tick(rig: &WireRig) -> Vec<Uuid> {
    deletion::tick(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
    )
    .await
    .expect("ticks")
    .executed
}

/// Requests a deletion through the real verb; returns the mailed token.
async fn deletion_link(rig: &WireRig, token: &str, email: &str) -> String {
    let asked = rig.gql(Some(token), REQUEST_DELETION, json!({})).await;
    assert_eq!(asked["requestAccountDeletion"]["userErrors"], json!([]));
    rig.mailer.latest_token_for(email)
}

async fn confirm(rig: &WireRig, link: &str) -> Value {
    rig.gql_raw(
        None,
        CONFIRM_DELETION,
        json!({ "input": { "deletionToken": link } }),
    )
    .await
}

async fn pass_deadline(rig: &WireRig, user: Uuid) {
    sqlx::query(
        "UPDATE auth_account_deletions SET scheduled_for = NOW() - INTERVAL '1 second'
         WHERE user_id = $1 AND scheduled_for IS NOT NULL",
    )
    .bind(user)
    .execute(&rig.pool)
    .await
    .expect("backdates");
}

/// The mailed link of a request from before the freeze confirms nothing
/// while it stands, without a session too; a dead link keeps its own
/// answer, and the live one works again afterwards.
///
/// A frozen account's live deletion link answers ACCOUNT_FROZEN and starts nothing, and confirms once the freeze ended.
/// ´claim:freeze:a-deletion-link-confirms-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_deletion_link_confirms_nothing_while_frozen(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    let token = rig.log_in("mia@example.com").await;
    let link = deletion_link(&rig, &token, "mia@example.com").await;
    let scheduled = "SELECT COUNT(*) FROM auth_account_deletions
                     WHERE user_id = $1 AND confirmed_at IS NOT NULL";
    for (kind, name) in KINDS {
        change(&rig, user, kind).await;
        assert_frozen(&confirm(&rig, &link).await, name, "confirm");
        assert_eq!(count(&rig, scheduled, user).await, 0);
        let dead = confirm(&rig, "no such link").await;
        assert_eq!(
            dead["data"]["confirmAccountDeletion"]["userErrors"][0]["code"],
            "DELETION_TOKEN_INVALID"
        );
    }
    change(&rig, user, Act::Unfreeze).await;
    let confirmed = confirm(&rig, &link).await;
    assert_eq!(
        confirmed["data"]["confirmAccountDeletion"]["userErrors"],
        json!([]),
        "{confirmed}"
    );
    assert_eq!(count(&rig, scheduled, user).await, 1);
}

/// A deletion confirmed before the hold waits past its deadline, at the
/// sweep and at the claim, and is carried out once the hold ends. The
/// account's freezes go with it.
///
/// A deletion confirmed earlier is not carried out while a legal hold stands, and is once it ends, the freeze rows with it.
/// ´claim:freeze:a-hold-stops-a-confirmed-deletion´
#[sqlx::test(migrations = "../../migrations")]
async fn a_hold_stops_a_confirmed_deletion(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    let token = rig.log_in("mia@example.com").await;
    let link = deletion_link(&rig, &token, "mia@example.com").await;
    confirm(&rig, &link).await;
    change(&rig, user, Act::Hold).await;
    pass_deadline(&rig, user).await;

    assert_eq!(tick(&rig).await, Vec::<Uuid>::new());
    let claimed = postgres_store::deletion::claim(&rig.pool, user)
        .await
        .expect("asks");
    assert!(claimed.is_none(), "the claim re-reads the hold");
    let me = rig.gql(Some(&token), ME, json!({})).await;
    assert_eq!(me["me"]["accountFreeze"], "HOLD", "the account is whole");

    change(&rig, user, Act::ReleaseHold).await;
    assert_eq!(tick(&rig).await, vec![user]);
    let rows = "SELECT COUNT(*) FROM auth_account_freezes WHERE user_id = $1";
    assert_eq!(count(&rig, rows, user).await, 0);
    assert_eq!(act(&rig, user, Act::Hold).await, Outcome::NoAccount);
}

/// Registers through a real invite link; the address stays unproven.
async fn applicant(rig: &WireRig, handle: &str) -> (Uuid, Value) {
    let inviter = rig.log_in("mia@example.com").await;
    let link = rig
        .gql(
            Some(&inviter),
            "mutation { createInviteLink(input: { expiresAt: \"2099-01-01T00:00:00Z\",
               singleUse: false }) { inviteLink { id } userErrors { code } } }",
            json!({}),
        )
        .await;
    let form = json!({ "input": {
        "inviteLink": link["createInviteLink"]["inviteLink"]["id"],
        "handle": handle,
        "email": format!("{handle}@example.com"),
        "password": MEMBER_PASSWORD,
        "dateOfBirth": rig::ADULT_BIRTH,
    }});
    let registered = rig.gql(None, REGISTER, form.clone()).await;
    assert_eq!(registered["register"]["userErrors"], json!([]));
    let id = sqlx::query_scalar("SELECT id FROM actors WHERE handle = $1")
        .bind(handle)
        .fetch_one(&rig.pool)
        .await
        .expect("registered");
    (id, form)
}

/// The verification link proves nothing while the applicant is frozen, a
/// resend mails nothing and says nothing, and the same link works again
/// once the freeze ended.
///
/// A frozen applicant's verification link answers ACCOUNT_FROZEN, a resend mails nothing without saying so, and the link works once the freeze ended.
/// ´claim:freeze:a-verification-link-proves-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_verification_link_proves_nothing_while_frozen(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("mia", "mia@example.com").await;
    let (user, _) = applicant(&rig, "noa").await;
    let link = rig.mailer.latest_token_for("noa@example.com");
    let verify = json!({ "input": { "verificationToken": link } });
    let mails = rig.mailer.count();
    for (kind, name) in KINDS {
        change(&rig, user, kind).await;
        let refused = rig.gql_raw(None, VERIFY, verify.clone()).await;
        assert_frozen(&refused, name, "verify");
        let resent = rig
            .gql(
                None,
                RESEND,
                json!({ "input": { "email": "noa@example.com" } }),
            )
            .await;
        assert_eq!(resent["resendVerificationEmail"]["ok"], true);
        assert_eq!(rig.mailer.count(), mails);
    }
    change(&rig, user, Act::Unfreeze).await;
    let verified = rig.gql(None, VERIFY, verify).await;
    assert_eq!(verified["verifyEmail"]["ok"], true, "{verified}");
}

/// An unverified account past its lifetime is deleted neither by the reaper
/// nor by a registration that wants its handle, under either freeze, and is
/// once the freeze ended.
///
/// An unverified account past its lifetime is not reaped, nor replaced by a new registration, while a freeze stands.
/// ´claim:freeze:a-frozen-account-is-not-reaped´
#[sqlx::test(migrations = "../../migrations")]
async fn a_frozen_account_is_not_reaped(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("mia", "mia@example.com").await;
    let (user, form) = applicant(&rig, "noa").await;
    sqlx::query(
        "UPDATE user_credentials SET created_at = NOW() - INTERVAL '30 days' WHERE actor_id = $1",
    )
    .bind(user)
    .execute(&rig.pool)
    .await
    .expect("ages");
    let dead_before = chrono::Utc::now() - chrono::Duration::days(8);
    for (kind, _) in KINDS {
        change(&rig, user, kind).await;
        let reaped = store::reap_unverified_accounts(&rig.pool, dead_before)
            .await
            .expect("reaps");
        assert_eq!(reaped, 0);
        let again = rig.gql(None, REGISTER, form.clone()).await;
        assert_eq!(again["register"]["auth"], Value::Null, "{again}");
        assert_eq!(
            count(&rig, "SELECT COUNT(*) FROM actors WHERE id = $1", user).await,
            1
        );
    }
    change(&rig, user, Act::Unfreeze).await;
    let reaped = store::reap_unverified_accounts(&rig.pool, dead_before)
        .await
        .expect("reaps");
    assert_eq!(reaped, 1);
}

/// The store's own deletion of an applicant asks again under the account
/// lock, so a freeze that landed after the gate still stops it.
///
/// An applicant's immediate deletion is refused under the account lock while a freeze stands.
/// ´claim:freeze:an-applicant-deletion-asks-under-the-lock´
#[sqlx::test(migrations = "../../migrations")]
async fn an_applicant_deletion_asks_under_the_lock(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("mia", "mia@example.com").await;
    let (user, _) = applicant(&rig, "noa").await;
    change(&rig, user, Act::Hold).await;
    assert_eq!(
        store::delete_applicant_account(&rig.pool, user)
            .await
            .expect("asks"),
        store::ApplicantDeletion::Frozen(FreezeKind::Hold)
    );
}

/// The states one after the other: each keeps the instant it began when an
/// act is repeated, an ended one keeps its row, and one begins as the one
/// before it ends.
///
/// Repeating an act changes nothing, and every freeze keeps its row with when it began and ended.
/// ´claim:freeze:every-freeze-keeps-its-row´
#[sqlx::test(migrations = "../../migrations")]
async fn every_freeze_keeps_its_row(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    assert_eq!(
        act(&rig, user, Act::Unfreeze).await,
        Outcome::Unchanged(None)
    );
    assert_eq!(act(&rig, user, Act::ReleaseHold).await, Outcome::NoHold);

    let first = change(&rig, user, Act::Freeze).await;
    assert_eq!(
        act(&rig, user, Act::Freeze).await,
        Outcome::Unchanged(first)
    );
    let hold = change(&rig, user, Act::Hold).await.expect("held");
    assert_eq!(
        act(&rig, user, Act::Hold).await,
        Outcome::Unchanged(Some(hold))
    );
    assert_eq!(
        act(&rig, user, Act::Freeze).await,
        Outcome::HoldStands(hold)
    );
    change(&rig, user, Act::ReleaseHold).await;
    assert_eq!(change(&rig, user, Act::Unfreeze).await, None);

    let kept = freeze::history(&rig.pool, user).await.expect("reads");
    let kinds: Vec<_> = kept.iter().map(|f| f.kind).collect();
    use FreezeKind::{Hold, Ordinary};
    assert_eq!(kinds, [Ordinary, Hold, Ordinary]);
    assert_eq!(kept[0].began_at, first.expect("frozen").began_at);
    assert_eq!(kept[0].ended_at, Some(kept[1].began_at));
    assert_eq!(kept[1].ended_at, Some(kept[2].began_at));
    assert!(kept[2].ended_at.is_some());
    assert_eq!(
        act(&rig, Uuid::new_v4(), Act::Freeze).await,
        Outcome::NoAccount
    );
}

/// Runs the operator's command on the pool's database, as the operator
/// does: whether it succeeded, and everything it printed.
async fn operate(pool: &PgPool, command: &str, account: &str) -> (bool, String) {
    use sqlx::ConnectOptions;
    let ran = tokio::process::Command::new(env!("CARGO_BIN_EXE_account"))
        .args([command, account])
        .args(if command == "delete" {
            &["--cause", "rules"][..]
        } else {
            &[]
        })
        .stdin(std::process::Stdio::null())
        .env(
            "DATABASE_URL",
            pool.connect_options().to_url_lossy().as_str(),
        )
        .output()
        .await
        .expect("runs");
    let said = format!(
        "{}{}",
        String::from_utf8_lossy(&ran.stdout),
        String::from_utf8_lossy(&ran.stderr)
    );
    (ran.status.success(), said)
}

/// The operator's command as the operator runs it: the handle or the id,
/// the states it prints, a refusal's exit code, and nothing printed that is
/// private to the holder.
///
/// The operator's command carries an account through every state, exits with an error when it refuses, and prints no address.
/// ´claim:freeze:the-operator-command-moves-the-states´
#[sqlx::test(migrations = "../../migrations")]
async fn the_operator_command_moves_the_states(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia", "mia@example.com").await;
    let id = user.to_string();
    for (command, account, succeeds, says) in [
        ("show", id.as_str(), true, "now: not frozen"),
        ("release-hold", "mia", false, "under no legal hold"),
        ("freeze", "@Mia", true, "now: ordinary freeze since "),
        ("freeze", "mia", true, "unchanged: ordinary freeze since "),
        ("hold", &id, true, "was: ordinary freeze"),
        ("freeze", "mia", false, "`release-hold`"),
        ("release-hold", "mia", true, "now: ordinary freeze since "),
        (
            "release-hold",
            "mia",
            true,
            "unchanged: ordinary freeze since ",
        ),
        ("unfreeze", "mia", true, "now: not frozen"),
        ("show", &id, true, "    legal hold: "),
        ("unfreeze", "nobody", false, "no such account"),
    ] {
        let (succeeded, said) = operate(&rig.pool, command, account).await;
        assert_eq!(succeeded, succeeds, "{command} {account}: {said}");
        assert!(said.contains(says), "{command} {account}: {said}");
        assert!(!said.contains("example.com"), "{command} {account}: {said}");
    }
}

/// `show` asks for the handle and reads it from its input, so the handle
/// stands in no command line, which a shell, sudo and the host's audit log
/// keep. As an argument it is refused before the database is asked, and
/// the refusal does not print it. An id is no handle and stays an argument.
///
/// The operator's show reads the handle from its input, refuses one as an argument, and takes an id as before.
/// ´claim:freeze:show-reads-the-handle-from-its-input´
#[sqlx::test(migrations = "../../migrations")]
async fn show_reads_the_handle_from_its_input(pool: PgPool) {
    use sqlx::ConnectOptions;
    use tokio::io::AsyncWriteExt;
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("mia_brine", "mia@example.com").await;
    let id = user.to_string();
    let named = format!("mia_brine ({id})\n");
    let asks = "Type the account's handle to show it, within 5 minutes:\n";
    let unread = "no answer could be read. The command's input may not be attached; in a \
                  container it needs `exec -i`";
    for (args, typed, succeeds, says) in [
        (&["show"][..], "mia_brine\n", true, &named[..]),
        (&["show"], "@Mia_Brine\n", true, "now: not frozen"),
        (&["show"], "nobody\n", false, "no such account"),
        (&["show"], "", false, unread),
        (&["show", &id], "", true, "now: not frozen"),
        (
            &["show", "mia_brine"],
            "mia_brine\n",
            false,
            "run `account show` alone and type the handle when it asks",
        ),
    ] {
        let mut child = tokio::process::Command::new(env!("CARGO_BIN_EXE_account"))
            .args(args)
            .env(
                "DATABASE_URL",
                rig.pool.connect_options().to_url_lossy().as_str(),
            )
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .expect("runs");
        let mut stdin = child.stdin.take().expect("stdin");
        let _ = stdin.write_all(typed.as_bytes()).await;
        drop(stdin);
        let ran = child.wait_with_output().await.expect("ends");
        let said = format!(
            "{}{}",
            String::from_utf8_lossy(&ran.stdout),
            String::from_utf8_lossy(&ran.stderr)
        );
        assert_eq!(ran.status.success(), succeeds, "{args:?} {typed:?}: {said}");
        assert!(said.contains(says), "{args:?} {typed:?}: {said}");
        assert_eq!(said.contains(asks), args.len() == 1, "{args:?}: {said}");
        assert!(!said.contains("example.com"), "{said}");
        if !succeeds {
            assert!(!said.contains("mia_brine"), "{args:?}: {said}");
        }
    }
}

const COMMANDS: [&str; 7] = [
    "freeze",
    "hold",
    "release-hold",
    "unfreeze",
    "show",
    "delete",
    "cancel-deletion",
];

/// Every subcommand exits with an error and prints `line`. Two of them take
/// no handle, and any id does: the database is refused before the account
/// is looked for.
async fn every_command_refuses(pool: &PgPool, account: &str, line: &str) {
    let id = Uuid::new_v4().to_string();
    for command in COMMANDS {
        let account = match command {
            "show" | "cancel-deletion" => id.as_str(),
            _ => account,
        };
        let (succeeded, said) = operate(pool, command, account).await;
        assert!(!succeeded, "{command} {account}: {said}");
        assert!(said.contains(line), "{command} {account}: {said}");
    }
}

/// The migrations the database has applied, with their checksums.
async fn applied(pool: &PgPool) -> Vec<(i64, Vec<u8>)> {
    let mut conn = pool.acquire().await.expect("conn");
    conn.list_applied_migrations()
        .await
        .expect("the applied migrations")
        .into_iter()
        .map(|m| (m.version, m.checksum.into_owned()))
        .collect()
}

/// Two databases are behind: one nothing has migrated, and one that lacks
/// only the newest migration. Neither gains a table or a migration.
///
/// On a database behind it the operator's command refuses, names both sides and migrates nothing.
/// ´claim:freeze:the-operator-command-refuses-a-database-behind-it´
#[sqlx::test(migrations = false)]
async fn the_operator_command_refuses_a_database_behind_it(pool: PgPool) {
    let carried: Vec<&Migration> = MIGRATOR.iter().collect();
    let (newest, earlier) = carried.split_last().expect("migrations");
    let command_side = format!("{} migrations, newest {}", carried.len(), newest.version);
    let ending = "Starting the API of the same version migrates it; \
                  on a dev machine: `make migrate`";

    let line = format!(
        "refused, nothing changed: the database is behind this command: migration {} is not \
         applied (database: no migrations; command: {command_side}). {ending}\n",
        carried[0].version
    );
    every_command_refuses(&pool, "mia", &line).await;
    let tables: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public'",
    )
    .fetch_one(&pool)
    .await
    .expect("counts");
    assert_eq!(tables, 0);

    let mut conn = pool.acquire().await.expect("conn");
    conn.ensure_migrations_table().await.expect("the table");
    for migration in earlier {
        conn.apply(migration).await.expect("applies");
    }
    drop(conn);
    let before = applied(&pool).await;
    let line = format!(
        "refused, nothing changed: the database is behind this command: migration {} is not \
         applied (database: {} migrations, newest {}; command: {command_side}). {ending}\n",
        newest.version,
        earlier.len(),
        earlier.last().expect("an earlier one").version
    );
    every_command_refuses(&pool, "mia", &line).await;
    assert_eq!(applied(&pool).await, before);
}

/// The state after an older image meets a newer database, and the one after
/// an applied migration's file was changed. One account is held and one is
/// free, so that every act would have something to write.
///
/// On a database that is ahead of it or holds another text of a migration the operator's command refuses, says which, and leaves every freeze as it was.
/// ´claim:freeze:the-operator-command-refuses-a-database-it-does-not-know´
#[sqlx::test(migrations = "../../migrations")]
async fn the_operator_command_refuses_a_database_it_does_not_know(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (held, _) = rig.seed_member("mia", "mia@example.com").await;
    let (free, _) = rig.seed_member("noa", "noa@example.com").await;
    change(&rig, held, Act::Hold).await;
    let history = freeze::history(&rig.pool, held).await.expect("reads");
    let newest = MIGRATOR.iter().last().expect("migrations").version;
    let count = MIGRATOR.iter().count();

    let later = Migration::new(
        99990101000000,
        "later".into(),
        MigrationType::Simple,
        "SELECT 1".into(),
        false,
    );
    let mut conn = rig.pool.acquire().await.expect("conn");
    conn.apply(&later).await.expect("applies");
    drop(conn);
    let ahead = format!(
        "refused, nothing changed: the database is ahead of this command: it has migration \
         99990101000000, which this command does not know (database: {} migrations, newest \
         99990101000000; command: {count} migrations, newest {newest}). Use the image that \
         matches the database\n",
        count + 1
    );
    for account in ["mia", "noa"] {
        every_command_refuses(&rig.pool, account, &ahead).await;
    }

    sqlx::query("DELETE FROM _sqlx_migrations WHERE version = $1")
        .bind(later.version)
        .execute(&rig.pool)
        .await
        .expect("deletes");
    sqlx::query("UPDATE _sqlx_migrations SET checksum = '\\x00' WHERE version = $1")
        .bind(newest)
        .execute(&rig.pool)
        .await
        .expect("updates");
    let changed = format!(
        "refused, nothing changed: migration {newest} in the database differs from the one this \
         command carries (checksum). Use the image that matches the database\n"
    );
    for account in ["mia", "noa"] {
        every_command_refuses(&rig.pool, account, &changed).await;
    }

    assert_eq!(
        freeze::history(&rig.pool, held).await.expect("reads"),
        history
    );
    assert_eq!(
        freeze::history(&rig.pool, free).await.expect("reads"),
        vec![]
    );
}
