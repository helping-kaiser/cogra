//! A password reset and a password change land whole or not at all
//! (architecture.md "Atomicity"; auth.md "Password reset", "Password
//! change"), through the real HTTP surface. A later step is made to fail
//! by a trigger in the test's own throwaway database, which the server
//! meets as an ordinary storage fault. Requires a live Postgres
//! (`make up`).

use api::ratelimit::RateLimitConfig;
use chrono::{DateTime, Utc};
use postgres_store::PgPool;
use postgres_store::freeze::{self, Act};
use serde_json::{Value, json};

mod rig;
use rig::{MEMBER_PASSWORD, WireRig};

const EMAIL: &str = "alice@example.com";
const NEW_PASSWORD: &str = "a fresh strong password";
const OTHER_PASSWORD: &str = "another strong password";

const LOG_IN: &str = "mutation($input: LogInInput!) {
    logIn(input: $input) { auth { accessToken } userErrors { code } }
}";
const REQUEST_RESET: &str = "mutation($input: RequestPasswordResetInput!) {
    requestPasswordReset(input: $input) { ok }
}";
const CONFIRM_RESET: &str = "mutation($input: ConfirmPasswordResetInput!) {
    confirmPasswordReset(input: $input) { ok userErrors { code } }
}";
const CHANGE_PASSWORD: &str = "mutation($input: ChangePasswordInput!) {
    changePassword(input: $input) { ok userErrors { code } }
}";
const LINK_LIVE: &str = "query($token: String!) { passwordResetLink(token: $token) { email } }";

/// The step of the flow the test database refuses.
#[derive(Clone, Copy)]
enum FailingStep {
    SetHash,
    EndSessions,
}

impl FailingStep {
    /// The table the step writes and the event the trigger fires on.
    fn target(self) -> (&'static str, &'static str) {
        match self {
            FailingStep::SetHash => ("user_credentials", "UPDATE OF password_hash"),
            FailingStep::EndSessions => ("auth_refresh_tokens", "UPDATE"),
        }
    }
}

async fn refuse_step(pool: &PgPool, step: FailingStep) {
    let (table, event) = step.target();
    for statement in [
        "CREATE FUNCTION refuse_step() RETURNS trigger LANGUAGE plpgsql
         AS $$ BEGIN RAISE EXCEPTION 'step refused by the test'; END $$"
            .to_string(),
        format!(
            "CREATE TRIGGER refuse_step BEFORE {event} ON {table}
             FOR EACH STATEMENT EXECUTE FUNCTION refuse_step()"
        ),
    ] {
        sqlx::query(&statement)
            .execute(pool)
            .await
            .expect("the step refuses");
    }
}

async fn allow_step(pool: &PgPool, step: FailingStep) {
    let (table, _) = step.target();
    for statement in [
        format!("DROP TRIGGER refuse_step ON {table}"),
        "DROP FUNCTION refuse_step()".to_string(),
    ] {
        sqlx::query(&statement)
            .execute(pool)
            .await
            .expect("the step runs again");
    }
}

fn rig(pool: PgPool) -> WireRig {
    WireRig::new(pool, RateLimitConfig::unlimited())
}

/// An access token for the password, or None where it does not log in.
async fn log_in(rig: &WireRig, password: &str) -> Option<String> {
    let data = rig
        .gql(
            None,
            LOG_IN,
            json!({ "input": { "email": EMAIL, "password": password } }),
        )
        .await;
    data["logIn"]["auth"]["accessToken"]
        .as_str()
        .map(str::to_string)
}

async fn signed_in(rig: &WireRig, access: &str) -> bool {
    !rig.gql(Some(access), "{ me { id } }", json!({})).await["me"].is_null()
}

async fn mailed_reset_token(rig: &WireRig) -> String {
    rig.gql(None, REQUEST_RESET, json!({ "input": { "email": EMAIL } }))
        .await;
    rig.mailer.latest_token_for(EMAIL)
}

async fn link_live(rig: &WireRig, token: &str) -> bool {
    !rig.gql(None, LINK_LIVE, json!({ "token": token })).await["passwordResetLink"].is_null()
}

async fn confirm_reset(rig: &WireRig, token: &str) -> Value {
    rig.gql_raw(
        None,
        CONFIRM_RESET,
        json!({ "input": { "resetToken": token, "newPassword": NEW_PASSWORD } }),
    )
    .await
}

async fn change_password(rig: &WireRig, access: &str) -> Value {
    change_password_to(rig, access, NEW_PASSWORD).await
}

async fn change_password_to(rig: &WireRig, access: &str, new: &str) -> Value {
    rig.gql_raw(
        Some(access),
        CHANGE_PASSWORD,
        json!({ "input": { "currentPassword": MEMBER_PASSWORD, "newPassword": new } }),
    )
    .await
}

async fn password_set_at(pool: &PgPool, user: uuid::Uuid) -> DateTime<Utc> {
    postgres_store::auth::password_changed_at(pool, user)
        .await
        .expect("query")
        .expect("row")
}

/// The answer a storage fault gets, and nothing beside it.
fn is_a_fault(answer: &Value) -> bool {
    answer["errors"][0]["extensions"]["code"] == "INTERNAL"
}

/// The whole contract of a reset one of whose steps failed: nothing
/// moved, and the same link then resets the password in full.
async fn a_failed_reset_leaves_nothing_behind(pool: PgPool, step: FailingStep) {
    let rig = rig(pool.clone());
    let (user, _) = rig.seed_member("alice", EMAIL).await;
    let access = log_in(&rig, MEMBER_PASSWORD).await.expect("logs in");
    let token = mailed_reset_token(&rig).await;
    let set_at = password_set_at(&pool, user).await;

    refuse_step(&pool, step).await;
    let failed = confirm_reset(&rig, &token).await;
    assert!(is_a_fault(&failed), "the reset did not fail");
    allow_step(&pool, step).await;

    assert!(link_live(&rig, &token).await, "the link was spent");
    assert_eq!(password_set_at(&pool, user).await, set_at);
    assert!(signed_in(&rig, &access).await, "the session ended");
    assert!(log_in(&rig, NEW_PASSWORD).await.is_none());
    assert!(log_in(&rig, MEMBER_PASSWORD).await.is_some());

    let done = confirm_reset(&rig, &token).await;
    assert!(
        done["data"]["confirmPasswordReset"]["ok"] == json!(true),
        "the same link did not reset the password"
    );
    assert!(!link_live(&rig, &token).await);
    assert!(!signed_in(&rig, &access).await);
    assert!(log_in(&rig, MEMBER_PASSWORD).await.is_none());
    assert!(log_in(&rig, NEW_PASSWORD).await.is_some());
}

/// The new hash cannot be stored: the link stays live.
///
/// A password reset whose new hash cannot be stored spends no link, ends no session and keeps the old password.
/// ´claim:auth:a-reset-that-cannot-set-the-hash-spends-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_reset_whose_hash_step_fails_keeps_the_link(pool: PgPool) {
    a_failed_reset_leaves_nothing_behind(pool, FailingStep::SetHash).await;
}

/// The sessions cannot be ended: neither the link nor the hash moves, so
/// no reset stands beside sessions it should have ended.
///
/// A password reset that cannot end the sessions spends no link and keeps the old password.
/// ´claim:auth:a-reset-that-cannot-end-sessions-changes-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_reset_whose_session_step_fails_keeps_the_old_password(pool: PgPool) {
    a_failed_reset_leaves_nothing_behind(pool, FailingStep::EndSessions).await;
}

/// The other sessions cannot be ended: the old password stands, and the
/// same change then lands whole.
///
/// A password change that cannot end the other sessions keeps the old password.
/// ´claim:auth:a-change-that-cannot-end-sessions-changes-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_change_whose_session_step_fails_keeps_the_old_password(pool: PgPool) {
    let rig = rig(pool.clone());
    let (user, _) = rig.seed_member("alice", EMAIL).await;
    let here = log_in(&rig, MEMBER_PASSWORD).await.expect("logs in");
    let elsewhere = log_in(&rig, MEMBER_PASSWORD).await.expect("logs in");
    let set_at = password_set_at(&pool, user).await;

    refuse_step(&pool, FailingStep::EndSessions).await;
    let failed = change_password(&rig, &here).await;
    assert!(is_a_fault(&failed), "the change did not fail");
    allow_step(&pool, FailingStep::EndSessions).await;

    assert_eq!(password_set_at(&pool, user).await, set_at);
    assert!(signed_in(&rig, &elsewhere).await, "the session ended");
    assert!(log_in(&rig, NEW_PASSWORD).await.is_none());
    assert!(log_in(&rig, MEMBER_PASSWORD).await.is_some());

    let done = change_password(&rig, &here).await;
    assert!(
        done["data"]["changePassword"]["ok"] == json!(true),
        "the change did not land"
    );
    assert!(signed_in(&rig, &here).await);
    assert!(!signed_in(&rig, &elsewhere).await);
    assert!(log_in(&rig, MEMBER_PASSWORD).await.is_none());
    assert!(log_in(&rig, NEW_PASSWORD).await.is_some());
}

/// Returns once `count` connections to the test's database wait for a lock,
/// or after twenty seconds; the assertions then judge what happened.
async fn until_locks_are_waited_for(pool: &PgPool, count: i64) {
    for _ in 0..400 {
        let waiting: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'",
        )
        .fetch_one(pool)
        .await
        .expect("activity");
        if waiting >= count {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
}

/// An executing deletion holds the credentials row and then deletes the
/// account's reset links. A reset that took the link first and the
/// credentials second would meet it the other way round, a lock cycle
/// PostgreSQL breaks by aborting one of the two. The interleaving is
/// forced: the other transaction holds the credentials row before the
/// reset starts and deletes the link while the reset waits.
///
/// A password reset waiting on an account whose links are being deleted is refused as a dead link, and neither side faults.
/// ´claim:auth:a-reset-queues-behind-a-deletion-without-a-lock-cycle´
#[sqlx::test(migrations = "../../migrations")]
async fn a_reset_meeting_a_deletion_is_refused_without_a_fault(pool: PgPool) {
    let rig = rig(pool.clone());
    let (user, _) = rig.seed_member("alice", EMAIL).await;
    let token = mailed_reset_token(&rig).await;

    let mut deletion = pool.begin().await.expect("tx");
    assert!(
        postgres_store::auth::lock_account(&mut deletion, user)
            .await
            .expect("holds the credentials row")
    );
    let deleting = async {
        until_locks_are_waited_for(&pool, 1).await;
        sqlx::query("DELETE FROM auth_password_resets WHERE user_id = $1")
            .bind(user)
            .execute(&mut *deletion)
            .await
            .expect("the deletion takes the link");
        deletion.commit().await.expect("the deletion commits");
    };
    let (answer, ()) = tokio::join!(confirm_reset(&rig, &token), deleting);

    let payload = &answer["data"]["confirmPasswordReset"];
    assert!(payload["ok"].is_null(), "a deleted link reset the password");
    assert_eq!(
        payload["userErrors"][0]["code"],
        json!("RESET_TOKEN_INVALID")
    );
    assert!(log_in(&rig, NEW_PASSWORD).await.is_none());
    assert!(log_in(&rig, MEMBER_PASSWORD).await.is_some());
}

/// The account's deletion executes while its password changes. The
/// interleaving is forced: the test holds the deletion's own row, so the
/// real claim takes the account and stops there; the change then arrives,
/// queues behind the claim, and goes on once the claim has emptied the
/// credentials.
///
/// A password change that finds its account deleted writes nothing and answers as a signed-out session.
/// ´claim:auth:a-change-meeting-a-deletion-writes-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_change_meeting_a_deletion_leaves_the_credentials_empty(pool: PgPool) {
    let rig = rig(pool.clone());
    let (user, _) = rig.seed_member("alice", EMAIL).await;
    let access = log_in(&rig, MEMBER_PASSWORD).await.expect("logs in");
    let set_at = password_set_at(&pool, user).await;
    sqlx::query(
        "INSERT INTO auth_account_deletions
             (user_id, deletion_token_hash, token_expires_at, confirmed_at, scheduled_for)
         VALUES ($1, '\\x01', NOW(), NOW() - INTERVAL '7 days', NOW() - INTERVAL '1 second')",
    )
    .bind(user)
    .execute(&pool)
    .await
    .expect("a deletion is due");

    let mut held = pool.begin().await.expect("tx");
    sqlx::query("SELECT 1 FROM auth_account_deletions WHERE user_id = $1 FOR UPDATE")
        .bind(user)
        .execute(&mut *held)
        .await
        .expect("holds the deletion's row");
    let changing = async {
        until_locks_are_waited_for(&pool, 1).await;
        change_password(&rig, &access).await
    };
    let releasing = async {
        until_locks_are_waited_for(&pool, 2).await;
        held.commit().await.expect("lets the deletion go on");
    };
    let (claimed, answer, ()) = tokio::join!(
        postgres_store::deletion::claim(&pool, user),
        changing,
        releasing
    );
    assert!(claimed.expect("claim").is_some(), "the deletion executed");

    let empty: bool = sqlx::query_scalar(
        "SELECT password_hash IS NULL FROM user_credentials WHERE actor_id = $1",
    )
    .bind(user)
    .fetch_one(&pool)
    .await
    .expect("the credentials row stays");
    assert!(empty, "the emptied credentials got a password again");
    assert_eq!(password_set_at(&pool, user).await, set_at);
    assert_eq!(
        rig::transport_code(&answer),
        Some("UNAUTHENTICATED"),
        "{answer}"
    );
}

/// An applicant's own deletion removes the credentials row, where a
/// member's empties it. The interleaving is forced: the test holds the
/// session-chain lock, so the real deletion takes the account and stops
/// there, and the change queues behind it.
///
/// A password change that finds its account's row removed answers as a signed-out session.
/// ´claim:auth:a-change-meeting-a-removed-account-is-signed-out´
#[sqlx::test(migrations = "../../migrations")]
async fn a_change_meeting_a_removed_account_is_signed_out(pool: PgPool) {
    let rig = rig(pool.clone());
    let (user, _) = rig.seed_member("alice", EMAIL).await;
    sqlx::query("UPDATE user_credentials SET account_state = 'applicant' WHERE actor_id = $1")
        .bind(user)
        .execute(&pool)
        .await
        .expect("an applicant");
    let access = log_in(&rig, MEMBER_PASSWORD).await.expect("logs in");

    let mut held = pool.begin().await.expect("tx");
    postgres_store::auth::lock_session_chains(&mut held, user)
        .await
        .expect("holds the session chains");
    let changing = async {
        until_locks_are_waited_for(&pool, 1).await;
        change_password(&rig, &access).await
    };
    let releasing = async {
        until_locks_are_waited_for(&pool, 2).await;
        held.commit().await.expect("lets the deletion go on");
    };
    let (deleted, answer, ()) = tokio::join!(
        postgres_store::auth::delete_applicant_account(&pool, user),
        changing,
        releasing
    );
    assert_eq!(
        deleted.expect("the deletion ran"),
        postgres_store::auth::ApplicantDeletion::Deleted
    );
    assert_eq!(
        rig::transport_code(&answer),
        Some("UNAUTHENTICATED"),
        "{answer}"
    );
}

/// The owner resets the password while a change from an older session is
/// under way, its old password already verified. The interleaving is
/// forced: the test holds the session-chain lock, so the real reset takes
/// the account, sets its hash and stops there; the change queues behind
/// it.
///
/// A password change overtaken by a reset leaves the reset's password standing and answers as a signed-out session.
/// ´claim:auth:a-change-never-overwrites-a-reset´
#[sqlx::test(migrations = "../../migrations")]
async fn a_change_overtaken_by_a_reset_writes_nothing(pool: PgPool) {
    let rig = rig(pool.clone());
    let (user, _) = rig.seed_member("alice", EMAIL).await;
    let access = log_in(&rig, MEMBER_PASSWORD).await.expect("logs in");
    let token = mailed_reset_token(&rig).await;

    let mut held = pool.begin().await.expect("tx");
    postgres_store::auth::lock_session_chains(&mut held, user)
        .await
        .expect("holds the session chains");
    let changing = async {
        until_locks_are_waited_for(&pool, 1).await;
        change_password_to(&rig, &access, OTHER_PASSWORD).await
    };
    let releasing = async {
        until_locks_are_waited_for(&pool, 2).await;
        held.commit().await.expect("lets the reset go on");
    };
    let (reset, answer, ()) = tokio::join!(confirm_reset(&rig, &token), changing, releasing);

    assert_eq!(
        reset["data"]["confirmPasswordReset"]["ok"],
        json!(true),
        "{reset}"
    );
    assert!(
        log_in(&rig, NEW_PASSWORD).await.is_some(),
        "the change overwrote the reset's password"
    );
    assert!(log_in(&rig, OTHER_PASSWORD).await.is_none());
    assert_eq!(
        rig::transport_code(&answer),
        Some("UNAUTHENTICATED"),
        "{answer}"
    );
}

/// Two changes from one session, both verified against the old password
/// before either writes: the test holds the account until both queue. The
/// first keeps the session it came from, so only the password itself
/// tells the second that it is late.
///
/// Of two password changes racing from one session, the later is told its current password did not match and writes nothing.
/// ´claim:auth:a-change-never-overwrites-a-change´
#[sqlx::test(migrations = "../../migrations")]
async fn the_later_of_two_racing_changes_writes_nothing(pool: PgPool) {
    let rig = rig(pool.clone());
    let (user, _) = rig.seed_member("alice", EMAIL).await;
    let access = log_in(&rig, MEMBER_PASSWORD).await.expect("logs in");

    let mut held = pool.begin().await.expect("tx");
    assert!(
        postgres_store::auth::lock_account(&mut held, user)
            .await
            .expect("holds the credentials row")
    );
    let releasing = async {
        until_locks_are_waited_for(&pool, 2).await;
        held.commit().await.expect("lets both go on");
    };
    let (one, other, ()) = tokio::join!(
        change_password_to(&rig, &access, NEW_PASSWORD),
        change_password_to(&rig, &access, OTHER_PASSWORD),
        releasing
    );

    let landed = |answer: &Value| answer["data"]["changePassword"]["ok"] == json!(true);
    assert!(
        landed(&one) != landed(&other),
        "not exactly one change landed: {one} {other}"
    );
    let (late, standing, refused) = if landed(&one) {
        (&other, NEW_PASSWORD, OTHER_PASSWORD)
    } else {
        (&one, OTHER_PASSWORD, NEW_PASSWORD)
    };
    assert_eq!(
        late["data"]["changePassword"]["userErrors"][0]["code"],
        json!("INVALID_CREDENTIALS"),
        "{late}"
    );
    assert!(signed_in(&rig, &access).await, "the session ended");
    assert!(log_in(&rig, standing).await.is_some());
    assert!(log_in(&rig, refused).await.is_none());
}

/// A freeze lands after the gate let the change pass. The interleaving is
/// forced: the test holds the account until the real freeze queues, and
/// behind it the change. The answer is compared with the gate's own, which
/// the next change gets.
///
/// A password change that meets a freeze under the account lock writes nothing and answers what the write gate answers.
/// ´claim:freeze:a-password-change-asks-under-the-lock´
#[sqlx::test(migrations = "../../migrations")]
async fn a_change_meeting_a_freeze_answers_as_the_gate(pool: PgPool) {
    let rig = rig(pool.clone());
    let (user, _) = rig.seed_member("alice", EMAIL).await;
    let access = log_in(&rig, MEMBER_PASSWORD).await.expect("logs in");
    let set_at = password_set_at(&pool, user).await;

    for (act, kind) in [(Act::Freeze, "ORDINARY"), (Act::Hold, "HOLD")] {
        let mut held = pool.begin().await.expect("tx");
        assert!(
            postgres_store::auth::lock_account(&mut held, user)
                .await
                .expect("holds the credentials row")
        );
        let changing = async {
            until_locks_are_waited_for(&pool, 1).await;
            change_password(&rig, &access).await
        };
        let releasing = async {
            until_locks_are_waited_for(&pool, 2).await;
            held.commit().await.expect("lets the freeze go on");
        };
        let (frozen, answer, ()) =
            tokio::join!(freeze::apply(&pool, user, act), changing, releasing);
        frozen.expect("the freeze lands");

        assert_eq!(
            rig::transport_code(&answer),
            Some("ACCOUNT_FROZEN"),
            "{answer}"
        );
        assert_eq!(password_set_at(&pool, user).await, set_at);
        let gate = change_password(&rig, &access).await;
        let (met, refused) = (&answer["errors"][0], &gate["errors"][0]);
        assert_eq!(met["extensions"]["accountFreeze"], json!(kind));
        assert_eq!(met["extensions"], refused["extensions"]);
        assert_eq!(met["message"], refused["message"]);
        assert_eq!(met["path"], refused["path"]);

        freeze::apply(&pool, user, Act::Unfreeze)
            .await
            .expect("the freeze ends");
    }
}
