//! A revoked session is refused at its next request, not at its access
//! token's expiry (auth.md "Access token", "Sessions"): every revocation
//! road through the real HTTP surface, the rotation grace that must keep
//! working, and the guest request that must not pay for the check.
//! Requires a live Postgres (`make up`).

use postgres_store::PgPool;
use serde_json::{Value, json};
use uuid::Uuid;

mod rig;
use rig::{MEMBER_PASSWORD, WireRig};

const EMAIL: &str = "alice@example.com";
const NEW_PASSWORD: &str = "a fresh strong password";

const LOG_IN: &str = "mutation($input: LogInInput!) {
    logIn(input: $input) { auth { accessToken refreshToken session { id } } userErrors { code } }
}";
const REFRESH: &str = "mutation($input: RefreshSessionInput!) {
    refreshSession(input: $input) {
        auth { accessToken refreshToken session { id } } userErrors { code }
    }
}";
const REVOKE_SESSION: &str = "mutation($input: RevokeSessionInput!) {
    revokeSession(input: $input) { session { id } userErrors { code field } }
}";
const REVOKE_OTHERS: &str = "mutation { revokeOtherSessions { revokedCount userErrors { code } } }";
const ME: &str = "{ me { id } }";
const ME_SESSIONS: &str = "{ me { sessions { id isCurrent } } }";

/// One full session — both tokens and the session id.
struct Login {
    access: String,
    refresh: String,
    session: String,
}

fn login_from(auth: &Value) -> Login {
    Login {
        access: auth["accessToken"].as_str().expect("access").into(),
        refresh: auth["refreshToken"].as_str().expect("refresh").into(),
        session: auth["session"]["id"].as_str().expect("session").into(),
    }
}

async fn log_in(rig: &WireRig, password: &str) -> Login {
    let data = rig
        .gql(
            None,
            LOG_IN,
            json!({ "input": { "email": EMAIL, "password": password } }),
        )
        .await;
    login_from(&data["logIn"]["auth"])
}

async fn log_in_as(rig: &WireRig, email: &str) -> Login {
    let data = rig
        .gql(
            None,
            LOG_IN,
            json!({ "input": { "email": email, "password": MEMBER_PASSWORD } }),
        )
        .await;
    login_from(&data["logIn"]["auth"])
}

async fn refresh(rig: &WireRig, refresh: &str) -> Option<Login> {
    let data = rig
        .gql(
            None,
            REFRESH,
            json!({ "input": { "refreshToken": refresh } }),
        )
        .await;
    let auth = &data["refreshSession"]["auth"];
    (!auth.is_null()).then(|| login_from(auth))
}

/// Whether the access token still speaks for a viewer on its next
/// request: `me` reads the viewer, and is null for none.
async fn signed_in(rig: &WireRig, access: &str) -> bool {
    !rig.gql(Some(access), ME, json!({})).await["me"].is_null()
}

/// Resets the account's password through its mailed link.
async fn reset_password(rig: &WireRig) {
    rig.gql(
        None,
        "mutation($input: RequestPasswordResetInput!) { requestPasswordReset(input: $input) { ok } }",
        json!({ "input": { "email": EMAIL } }),
    )
    .await;
    let token = rig.mailer.latest_token_for(EMAIL);
    let reset = rig
        .gql(
            None,
            "mutation($input: ConfirmPasswordResetInput!) {
               confirmPasswordReset(input: $input) { ok userErrors { code } }
             }",
            json!({ "input": { "resetToken": token, "newPassword": NEW_PASSWORD } }),
        )
        .await;
    assert_eq!(reset["confirmPasswordReset"]["ok"], json!(true), "{reset}");
}

/// Signing out cuts the session's own access token at once: the very next
/// request carrying it reads no viewer, minutes before the token expires.
///
/// A signed-out session's access token is refused at its very next request.
/// ´claim:auth:a-sign-out-cuts-the-access-token-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn sign_out_cuts_its_access_token_at_the_next_request(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("alice", EMAIL).await;
    let here = log_in(&rig, MEMBER_PASSWORD).await;
    assert!(signed_in(&rig, &here.access).await);

    let out = rig
        .gql(Some(&here.access), REVOKE_SESSION, json!({ "input": {} }))
        .await;
    assert_eq!(out["revokeSession"]["userErrors"], json!([]), "{out}");
    assert!(!signed_in(&rig, &here.access).await);
}

/// A session revoked from the session list of another device is cut at
/// its next request; the device that revoked it is not.
///
/// A session revoked from another device's session list is refused at its very next request.
/// ´claim:auth:a-revoke-from-the-list-cuts-that-session-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_session_revoked_from_the_list_is_cut_at_its_next_request(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("alice", EMAIL).await;
    let here = log_in(&rig, MEMBER_PASSWORD).await;
    let gone = log_in(&rig, MEMBER_PASSWORD).await;

    let revoked = rig
        .gql(
            Some(&here.access),
            REVOKE_SESSION,
            json!({ "input": { "session": gone.session } }),
        )
        .await;
    assert_eq!(revoked["revokeSession"]["userErrors"], json!([]));
    assert!(!signed_in(&rig, &gone.access).await);
    assert!(signed_in(&rig, &here.access).await);
}

/// "Sign out everywhere else" is exactly true from the moment it answers:
/// every other device's next request reads no viewer, the caller's still
/// does.
///
/// Signing out everywhere else refuses every other session at its very next request and keeps the caller's.
/// ´claim:auth:sign-out-everywhere-else-cuts-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn sign_out_everywhere_else_cuts_every_other_session_at_once(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("alice", EMAIL).await;
    let here = log_in(&rig, MEMBER_PASSWORD).await;
    let a = log_in(&rig, MEMBER_PASSWORD).await;
    let b = log_in(&rig, MEMBER_PASSWORD).await;

    let revoked = rig.gql(Some(&here.access), REVOKE_OTHERS, json!({})).await;
    assert_eq!(revoked["revokeOtherSessions"]["revokedCount"], json!(2));
    assert!(!signed_in(&rig, &a.access).await);
    assert!(!signed_in(&rig, &b.access).await);
    assert!(signed_in(&rig, &here.access).await);
}

/// A password change signs out every other device at its next request and
/// keeps the one that made it.
///
/// A password change refuses every other session at its very next request and keeps the changing one.
/// ´claim:auth:a-password-change-cuts-the-others-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_password_change_cuts_the_other_sessions_at_once(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("alice", EMAIL).await;
    let here = log_in(&rig, MEMBER_PASSWORD).await;
    let elsewhere = log_in(&rig, MEMBER_PASSWORD).await;

    let changed = rig
        .gql(
            Some(&here.access),
            "mutation($input: ChangePasswordInput!) { changePassword(input: $input) { ok } }",
            json!({ "input": { "currentPassword": MEMBER_PASSWORD, "newPassword": NEW_PASSWORD } }),
        )
        .await;
    assert_eq!(changed["changePassword"]["ok"], json!(true));
    assert!(!signed_in(&rig, &elsewhere.access).await);
    assert!(signed_in(&rig, &here.access).await);
}

/// A password reset ends every session, each refused at its next request.
///
/// A password reset refuses every session at its very next request.
/// ´claim:auth:a-password-reset-cuts-every-session-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_password_reset_cuts_every_session_at_once(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("alice", EMAIL).await;
    let a = log_in(&rig, MEMBER_PASSWORD).await;
    let b = log_in(&rig, MEMBER_PASSWORD).await;

    reset_password(&rig).await;
    assert!(!signed_in(&rig, &a.access).await);
    assert!(!signed_in(&rig, &b.access).await);
    assert!(signed_in(&rig, &log_in(&rig, NEW_PASSWORD).await.access).await);
}

/// Reuse detection ends every session of the account, the replayer's
/// rotated chain and the bystander alike, each at its next request.
///
/// Refresh-token reuse refuses every session of the account at its very next request.
/// ´claim:auth:reuse-detection-cuts-every-session-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn reuse_detection_cuts_every_session_at_once(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("alice", EMAIL).await;
    let stolen = log_in(&rig, MEMBER_PASSWORD).await;
    let bystander = log_in(&rig, MEMBER_PASSWORD).await;
    let rotated = refresh(&rig, &stolen.refresh).await.expect("rotates");
    sqlx::query(
        "UPDATE auth_refresh_tokens
         SET revoked_at = revoked_at - INTERVAL '11 seconds' WHERE id = $1",
    )
    .bind(Uuid::parse_str(&stolen.session).expect("uuid"))
    .execute(&rig.pool)
    .await
    .expect("backdates the rotation past the grace");

    assert!(refresh(&rig, &stolen.refresh).await.is_none());
    assert!(!signed_in(&rig, &rotated.access).await);
    assert!(!signed_in(&rig, &stolen.access).await);
    assert!(!signed_in(&rig, &bystander.access).await);
}

/// The executed deletion ends every session; an access token the account
/// held reads no viewer from the claim on.
///
/// An executed deletion refuses every session of the account at its very next request.
/// ´claim:auth:an-executed-deletion-cuts-every-session-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn an_executed_deletion_cuts_every_session_at_once(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (user, _) = rig.seed_member("alice", EMAIL).await;
    let a = log_in(&rig, MEMBER_PASSWORD).await;
    let b = log_in(&rig, MEMBER_PASSWORD).await;

    rig.execute_deletion(user).await;
    assert!(!signed_in(&rig, &a.access).await);
    assert!(!signed_in(&rig, &b.access).await);
}

/// A refresh moves the session to a new token, never ends it: the access
/// token minted before the refresh — a request already in flight while it
/// ran — still speaks for the viewer, and so does the grace-window replay's
/// answer. The session is the chain, so the old token names it as the
/// session list does: current, and signing out with it ends the session
/// as it stands now, the newer token included.
///
/// An access token minted before its session's refresh keeps working, names the session as it stands now, and signs that session out.
/// ´claim:auth:a-refresh-moves-the-session-without-ending-it´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refresh_keeps_the_session_and_its_older_access_token(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("alice", EMAIL).await;
    let first = log_in(&rig, MEMBER_PASSWORD).await;
    let second = refresh(&rig, &first.refresh).await.expect("rotates");
    let replayed = refresh(&rig, &first.refresh)
        .await
        .expect("the grace replay answers");
    assert_eq!(replayed.session, second.session);

    assert!(signed_in(&rig, &first.access).await);
    assert!(signed_in(&rig, &second.access).await);
    assert!(signed_in(&rig, &replayed.access).await);

    let listed = rig.gql(Some(&first.access), ME_SESSIONS, json!({})).await;
    assert_eq!(
        listed["me"]["sessions"],
        json!([{ "id": second.session, "isCurrent": true }])
    );

    let out = rig
        .gql(Some(&first.access), REVOKE_SESSION, json!({ "input": {} }))
        .await;
    assert_eq!(
        out["revokeSession"]["session"]["id"],
        json!(second.session),
        "{out}"
    );
    assert!(!signed_in(&rig, &second.access).await);
    assert!(!signed_in(&rig, &first.access).await);
}

/// "Sign out everywhere else" sent with an access token older than the
/// caller's last refresh still keeps the caller: the kept session is the
/// chain, not the token row the access token was minted with.
///
/// Signing out everywhere else with an access token older than the caller's last refresh keeps the caller's session.
/// ´claim:auth:revoke-others-keeps-the-callers-chain´
#[sqlx::test(migrations = "../../migrations")]
async fn sign_out_everywhere_else_with_an_older_token_keeps_the_caller(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("alice", EMAIL).await;
    let first = log_in(&rig, MEMBER_PASSWORD).await;
    let other = log_in(&rig, MEMBER_PASSWORD).await;
    let second = refresh(&rig, &first.refresh).await.expect("rotates");

    let revoked = rig.gql(Some(&first.access), REVOKE_OTHERS, json!({})).await;
    assert_eq!(revoked["revokeOtherSessions"]["revokedCount"], json!(1));
    assert!(signed_in(&rig, &second.access).await);
    assert!(!signed_in(&rig, &other.access).await);
    assert!(refresh(&rig, &second.refresh).await.is_some());
}

/// The account's live sessions, as the session list reads them.
async fn live_sessions(rig: &WireRig, access: &str) -> Vec<String> {
    rig.gql(Some(access), ME_SESSIONS, json!({})).await["me"]["sessions"]
        .as_array()
        .expect("sessions")
        .iter()
        .map(|s| s["id"].as_str().expect("id").to_string())
        .collect()
}

/// "Sign out everywhere else" and a refresh of one of those other
/// sessions, sent at the same moment, never leave the other session
/// alive, whichever commits first — nor does a revoke of that one
/// session racing its refresh. Rounds, because the loss on an
/// unserialized server depends on the interleaving.
///
/// A revocation racing a refresh of the revoked session never leaves that session alive.
/// ´claim:auth:a-revocation-racing-a-refresh-ends-the-session´
#[sqlx::test(migrations = "../../migrations")]
async fn a_revocation_racing_a_refresh_ends_the_session(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("alice", EMAIL).await;
    let here = log_in(&rig, MEMBER_PASSWORD).await;
    for round in 0..20 {
        let other = log_in(&rig, MEMBER_PASSWORD).await;
        if round % 2 == 0 {
            let (_, revoked) = tokio::join!(
                refresh(&rig, &other.refresh),
                rig.gql(Some(&here.access), REVOKE_OTHERS, json!({})),
            );
            assert_eq!(revoked["revokeOtherSessions"]["userErrors"], json!([]));
        } else {
            let (_, revoked) = tokio::join!(
                refresh(&rig, &other.refresh),
                rig.gql(
                    Some(&here.access),
                    REVOKE_SESSION,
                    json!({ "input": { "session": other.session } }),
                ),
            );
            assert_eq!(
                revoked["revokeSession"]["userErrors"],
                json!([]),
                "round {round}: the revoke found the session"
            );
        }
        assert_eq!(
            live_sessions(&rig, &here.access).await,
            vec![here.session.clone()],
            "round {round} left the other session alive"
        );
    }
}

/// An applicant deleting itself while one of its sessions refreshes: the
/// deletion and the refresh are serialized, so neither dies on a lock
/// cycle — the deletion answers ok, and the refresh answers either a
/// session (it ran first and the deletion took it) or a plain refusal.
///
/// An applicant's deletion racing a refresh of its own session completes, and the refresh answers without a fault.
/// ´claim:auth:an-applicant-deletion-racing-a-refresh-completes´
#[sqlx::test(migrations = "../../migrations")]
async fn an_applicant_deletion_racing_a_refresh_completes(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    for round in 0..20 {
        let email = format!("applicant{round}@example.com");
        let (id, _) = rig.seed_member(&format!("applicant{round}"), &email).await;
        sqlx::query("UPDATE user_credentials SET account_state = 'applicant' WHERE actor_id = $1")
            .bind(id)
            .execute(&rig.pool)
            .await
            .expect("an applicant");
        let deleting = log_in_as(&rig, &email).await;
        let refreshing = log_in_as(&rig, &email).await;
        let (refreshed, deleted) = tokio::join!(
            rig.gql_raw(
                None,
                REFRESH,
                json!({ "input": { "refreshToken": refreshing.refresh } }),
            ),
            rig.gql_raw(
                Some(&deleting.access),
                "mutation { deleteApplicantAccount { ok userErrors { code } } }",
                json!({}),
            ),
        );
        assert_eq!(
            deleted["data"]["deleteApplicantAccount"]["ok"],
            json!(true),
            "round {round}: {deleted}"
        );
        assert!(
            refreshed.get("errors").is_none(),
            "round {round}: the refresh faulted: {refreshed}"
        );
        let codes = &refreshed["data"]["refreshSession"]["userErrors"];
        assert!(
            *codes == json!([]) || *codes == json!([{ "code": "REFRESH_TOKEN_INVALID" }]),
            "round {round}: {refreshed}"
        );
    }
}

/// A guest request carries no bearer and reads as the guest it is; one
/// whose bearer does not verify is a guest too, and the check that cuts
/// revoked sessions never turns either into a refusal.
///
/// A request with no bearer, or one that does not verify, reads as a guest whatever the session check would say.
/// ´claim:auth:a-guest-request-is-untouched-by-the-session-check´
#[sqlx::test(migrations = "../../migrations")]
async fn a_guest_request_is_untouched_by_the_session_check(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    rig.seed_member("alice", EMAIL).await;
    let guest = rig.gql_raw(None, ME, json!({})).await;
    assert!(guest.get("errors").is_none(), "{guest}");
    assert!(guest["data"]["me"].is_null());
    let forged = rig.gql_raw(Some("not-a-token"), ME, json!({})).await;
    assert!(forged.get("errors").is_none(), "{forged}");
    assert!(forged["data"]["me"].is_null());
}
