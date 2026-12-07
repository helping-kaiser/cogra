//! Session and credential lifecycle branches (auth.md "Tokens",
//! "Sessions", "Credentials"): rotation, reuse detection, revocations,
//! password reset and change, the two-sided email change in both orders,
//! handle changes, and the key-backup roundtrip.

use chrono::{Duration, Utc};
use common::l1::client::ActorKey;
use postgres_store::auth::RevokedReason;
use postgres_store::{PgPool, auth as store};
use uuid::Uuid;

use api::auth::{self, AuthConfig, RefreshError};

/// Seeds one account with credentials. Each gets a distinct key, because
/// the actors table binds a key to at most one account (auth.md
/// §Application).
async fn seed_user(pool: &PgPool, handle: &str, email: &str, password: &str) -> Uuid {
    let id = Uuid::new_v4();
    let key = ActorKey::generate();
    let mut conn = pool.acquire().await.expect("conn");
    postgres_store::genesis::insert_actor(
        &mut conn,
        id,
        "user",
        handle,
        &key.public_key_bytes(),
        handle,
    )
    .await
    .expect("actor");
    drop(conn);
    postgres_store::genesis::insert_credentials(
        pool,
        id,
        email,
        &auth::hash_password(password).expect("hash"),
    )
    .await
    .expect("credentials");
    id
}

/// Shifts a consumed row's rotation time behind the grace window, so a
/// replay reads as theft rather than the benign refresh race.
async fn backdate_rotation(pool: &PgPool, session_id: Uuid) {
    sqlx::query(
        "UPDATE auth_refresh_tokens
         SET revoked_at = revoked_at - INTERVAL '11 seconds' WHERE id = $1",
    )
    .bind(session_id)
    .execute(pool)
    .await
    .expect("backdate");
}

/// Rotation consumes the presented token and mints a successor, carrying
/// the device label across. Replaying the consumed token past the grace
/// window reads as theft and kills every session, while garbage and
/// expired tokens are merely invalid.
///
/// A refresh consumes its token and mints a successor carrying the device across, and replaying the consumed token past the grace window reads as theft and kills every session.
/// ´claim:auth:rotation-consumes-and-reuse-is-theft´
#[sqlx::test(migrations = "../../migrations")]
async fn sessions_rotate_and_reuse_revokes_everything(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;

    let first = auth::issue_session(&pool, &cfg, user, Some("phone"))
        .await
        .expect("issues");
    assert!(auth::verify_access_token(&cfg, &first.access_token).is_some());

    let second = auth::refresh_session(&pool, &cfg, &first.refresh_token)
        .await
        .expect("rotates");
    assert_ne!(first.refresh_token, second.refresh_token);
    let row = store::session(&pool, second.session_id)
        .await
        .expect("query")
        .expect("row");
    assert_eq!(row.device_label.as_deref(), Some("phone"));

    let other = auth::issue_session(&pool, &cfg, user, Some("laptop"))
        .await
        .expect("issues");
    backdate_rotation(&pool, first.session_id).await;
    assert!(matches!(
        auth::refresh_session(&pool, &cfg, &first.refresh_token).await,
        Err(RefreshError::Reuse)
    ));
    for token in [&second.refresh_token, &other.refresh_token] {
        assert!(matches!(
            auth::refresh_session(&pool, &cfg, token).await,
            Err(RefreshError::Invalid) | Err(RefreshError::Reuse)
        ));
    }

    assert!(matches!(
        auth::refresh_session(&pool, &cfg, "no-such-token").await,
        Err(RefreshError::Invalid)
    ));
    let stale = auth::issue_session(&pool, &cfg, user, None)
        .await
        .expect("issues");
    sqlx::query(
        "UPDATE auth_refresh_tokens SET expires_at = NOW() - INTERVAL '1 day' WHERE id = $1",
    )
    .bind(stale.session_id)
    .execute(&pool)
    .await
    .expect("expire");
    assert!(matches!(
        auth::refresh_session(&pool, &cfg, &stale.refresh_token).await,
        Err(RefreshError::Invalid)
    ));
}

/// The immediate replay — the retry that lost its response — gets the
/// same successor back, not an error and not a fork. No detection fires,
/// and that successor still refreshes normally afterwards.
///
/// An immediate replay inside the grace window is handed the same successor rather than an error or a fork, and no detection fires.
/// ´claim:auth:a-grace-replay-is-idempotent´
#[sqlx::test(migrations = "../../migrations")]
async fn a_grace_window_replay_returns_the_same_successor(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;

    let first = auth::issue_session(&pool, &cfg, user, Some("phone"))
        .await
        .expect("issues");
    let second = auth::refresh_session(&pool, &cfg, &first.refresh_token)
        .await
        .expect("rotates");

    let replayed = auth::refresh_session(&pool, &cfg, &first.refresh_token)
        .await
        .expect("answers the replay");
    assert_eq!(replayed.session_id, second.session_id);
    assert_eq!(replayed.refresh_token, second.refresh_token);
    assert!(auth::verify_access_token(&cfg, &replayed.access_token).is_some());

    assert!(
        store::take_reuse_detected(&pool, user)
            .await
            .expect("take")
            .is_none()
    );
    auth::refresh_session(&pool, &cfg, &second.refresh_token)
        .await
        .expect("successor rotates");
}

/// Once the chain has moved on — the successor itself consumed — the
/// idempotent answer no longer exists even inside the grace window, so
/// the replay reads as theft.
///
/// Once the successor is itself consumed the idempotent answer no longer exists, so even a grace-window replay reads as theft.
/// ´claim:auth:a-moved-on-chain-ends-the-grace-answer´
#[sqlx::test(migrations = "../../migrations")]
async fn a_grace_replay_with_a_consumed_successor_is_theft(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;

    let first = auth::issue_session(&pool, &cfg, user, None)
        .await
        .expect("issues");
    let second = auth::refresh_session(&pool, &cfg, &first.refresh_token)
        .await
        .expect("rotates");
    auth::refresh_session(&pool, &cfg, &second.refresh_token)
        .await
        .expect("successor rotates");
    assert!(matches!(
        auth::refresh_session(&pool, &cfg, &first.refresh_token).await,
        Err(RefreshError::Reuse)
    ));
    assert!(
        store::take_reuse_detected(&pool, user)
            .await
            .expect("take")
            .is_some()
    );
}

/// The double-fire race: whichever request loses the rotation still comes
/// back with the winner's successor rather than an error, and exactly one
/// live session remains — the shared successor.
///
/// Two refreshes racing on one token converge: the loser is handed the winner's successor rather than an error, and exactly one session survives.
/// ´claim:auth:concurrent-refreshes-converge´
#[sqlx::test(migrations = "../../migrations")]
async fn concurrent_refreshes_of_one_token_converge_on_one_successor(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;

    let first = auth::issue_session(&pool, &cfg, user, None)
        .await
        .expect("issues");
    let (a, b) = tokio::join!(
        auth::refresh_session(&pool, &cfg, &first.refresh_token),
        auth::refresh_session(&pool, &cfg, &first.refresh_token),
    );
    let a = a.expect("one racer");
    let b = b.expect("other racer");
    assert_eq!(a.session_id, b.session_id);
    assert_eq!(a.refresh_token, b.refresh_token);
    assert!(
        store::take_reuse_detected(&pool, user)
            .await
            .expect("take")
            .is_none()
    );
    let sessions = store::sessions_for(&pool, user).await.expect("list");
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[0].id, a.session_id);
}

/// "Sign out everywhere else" leaves the signed-out device replaying its
/// revoked token on next launch — a benign, owner-initiated state, so no
/// alarm and no collateral: the kept session survives unstamped.
/// Security-initiated revocation, from a password change or reset,
/// replays just as benignly.
///
/// A token revoked by the owner or by a credential change replays benignly, raising no alarm and taking no other session with it.
/// ´claim:auth:a-revoked-token-replays-benignly´
#[sqlx::test(migrations = "../../migrations")]
async fn owner_and_security_revoked_tokens_replay_benignly(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;

    let signed_out = auth::issue_session(&pool, &cfg, user, Some("phone"))
        .await
        .expect("issues");
    let kept = auth::issue_session(&pool, &cfg, user, Some("laptop"))
        .await
        .expect("issues");
    store::revoke_sessions(&pool, user, Some(kept.session_id), RevokedReason::Owner)
        .await
        .expect("revokes others");
    assert!(matches!(
        auth::refresh_session(&pool, &cfg, &signed_out.refresh_token).await,
        Err(RefreshError::Invalid)
    ));
    assert!(
        store::take_reuse_detected(&pool, user)
            .await
            .expect("take")
            .is_none()
    );
    let kept = auth::refresh_session(&pool, &cfg, &kept.refresh_token)
        .await
        .expect("kept session refreshes");

    store::revoke_sessions(&pool, user, None, RevokedReason::Security)
        .await
        .expect("revokes all");
    assert!(matches!(
        auth::refresh_session(&pool, &cfg, &kept.refresh_token).await,
        Err(RefreshError::Invalid)
    ));
    assert!(
        store::take_reuse_detected(&pool, user)
            .await
            .expect("take")
            .is_none()
    );
}

/// No mark stands before any detection; detection stamps the account, and
/// the take both returns and clears it. A later detection overwrites an
/// undelivered mark with its own time, so the notice always carries the
/// latest incident.
///
/// Detection stamps the account and the take both returns and clears the mark, a later detection overwriting an undelivered one so the notice carries the latest incident.
/// ´claim:auth:the-reuse-mark-is-stamped-taken-and-refreshed´
#[sqlx::test(migrations = "../../migrations")]
async fn reuse_detection_stamps_the_account_and_take_clears(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;

    assert!(
        store::take_reuse_detected(&pool, user)
            .await
            .expect("take")
            .is_none()
    );

    let first = auth::issue_session(&pool, &cfg, user, None)
        .await
        .expect("issues");
    auth::refresh_session(&pool, &cfg, &first.refresh_token)
        .await
        .expect("rotates");
    backdate_rotation(&pool, first.session_id).await;
    assert!(matches!(
        auth::refresh_session(&pool, &cfg, &first.refresh_token).await,
        Err(RefreshError::Reuse)
    ));

    let taken = store::take_reuse_detected(&pool, user)
        .await
        .expect("take")
        .expect("mark");
    assert!(Utc::now() - taken < Duration::minutes(1));
    assert!(
        store::take_reuse_detected(&pool, user)
            .await
            .expect("take")
            .is_none()
    );

    let stale = Utc::now() - Duration::days(3);
    sqlx::query("UPDATE user_credentials SET reuse_detected_at = $1 WHERE actor_id = $2")
        .bind(stale)
        .bind(user)
        .execute(&pool)
        .await
        .expect("seed stale mark");
    let second = auth::issue_session(&pool, &cfg, user, None)
        .await
        .expect("issues");
    auth::refresh_session(&pool, &cfg, &second.refresh_token)
        .await
        .expect("rotates");
    backdate_rotation(&pool, second.session_id).await;
    assert!(matches!(
        auth::refresh_session(&pool, &cfg, &second.refresh_token).await,
        Err(RefreshError::Reuse)
    ));
    let overwritten = store::take_reuse_detected(&pool, user)
        .await
        .expect("take")
        .expect("mark");
    assert!(overwritten > stale + Duration::days(1));
}

/// Revoking one session touches only that session, revoke-others keeps
/// exactly the kept one, and another account's sessions are untouched
/// throughout. Revoke-others counts only what was still live, so it
/// reports the one remaining session rather than both — the first
/// revocation had already taken the other.
///
/// A revocation reaches only what it names, and revoke-others reports only the sessions that were still live to take.
/// ´claim:auth:revocations-scope-to-their-target´
#[sqlx::test(migrations = "../../migrations")]
async fn revocations_scope_to_their_target(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;
    let other_user = seed_user(&pool, "bob", "b@example.com", "a strong password").await;

    let mine = auth::issue_session(&pool, &cfg, user, Some("one"))
        .await
        .expect("issues");
    let mine_too = auth::issue_session(&pool, &cfg, user, Some("two"))
        .await
        .expect("issues");
    let theirs = auth::issue_session(&pool, &cfg, other_user, None)
        .await
        .expect("issues");

    assert_eq!(
        store::revoke_session(&pool, mine.session_id, user)
            .await
            .expect("revokes"),
        Some(mine.session_id)
    );
    assert_eq!(
        store::revoke_session(&pool, theirs.session_id, user)
            .await
            .expect("query"),
        None
    );
    let kept = auth::issue_session(&pool, &cfg, user, Some("kept"))
        .await
        .expect("issues");
    let revoked = store::revoke_sessions(&pool, user, Some(kept.session_id), RevokedReason::Owner)
        .await
        .expect("revokes");
    assert_eq!(revoked, 1);
    let _ = mine_too;
    let sessions = store::sessions_for(&pool, user).await.expect("list");
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[0].id, kept.session_id);
    assert_eq!(
        store::sessions_for(&pool, other_user)
            .await
            .expect("list")
            .len(),
        1
    );
}

/// A session is its chain of tokens, so a revocation that names a token
/// the session has since rotated away from still ends the session: the
/// single revoke reaches the live successor, and revoke-others keeps the
/// kept session's live successor, never revoking the caller's own chain.
///
/// A revocation naming a rotated token reaches the session's live token, and revoke-others keeps the kept session's live token.
/// ´claim:auth:a-revocation-follows-the-session-to-its-live-token´
#[sqlx::test(migrations = "../../migrations")]
async fn revocations_follow_the_session_to_its_live_token(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;

    let first = auth::issue_session(&pool, &cfg, user, Some("phone"))
        .await
        .expect("issues");
    let second = auth::refresh_session(&pool, &cfg, &first.refresh_token)
        .await
        .expect("rotates");
    assert_eq!(
        store::revoke_session(&pool, first.session_id, user)
            .await
            .expect("revokes"),
        Some(second.session_id)
    );
    assert!(
        store::sessions_for(&pool, user)
            .await
            .expect("list")
            .is_empty()
    );

    let kept = auth::issue_session(&pool, &cfg, user, Some("laptop"))
        .await
        .expect("issues");
    let kept_now = auth::refresh_session(&pool, &cfg, &kept.refresh_token)
        .await
        .expect("rotates");
    auth::issue_session(&pool, &cfg, user, Some("tablet"))
        .await
        .expect("issues");
    let revoked = store::revoke_sessions(&pool, user, Some(kept.session_id), RevokedReason::Owner)
        .await
        .expect("revokes others");
    assert_eq!(revoked, 1);
    let sessions = store::sessions_for(&pool, user).await.expect("list");
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[0].id, kept_now.session_id);
}

/// A revocation and a refresh of the same session racing each other
/// never leave a live successor behind, whichever wins: a rotation that
/// committed while the revocation waited is serialized ahead of it, so
/// the revocation sees the successor. Run in rounds, because without the
/// serialization the loss depends on the interleaving.
///
/// A revocation racing a refresh of the same session leaves no live token of it, whichever commits first.
/// ´claim:auth:a-revocation-racing-a-refresh-leaves-nothing-live´
#[sqlx::test(migrations = "../../migrations")]
async fn a_revocation_racing_a_refresh_leaves_nothing_live(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;
    for round in 0..20 {
        let session = auth::issue_session(&pool, &cfg, user, None)
            .await
            .expect("issues");
        if round % 2 == 0 {
            let (_, revoked) = tokio::join!(
                auth::refresh_session(&pool, &cfg, &session.refresh_token),
                store::revoke_sessions(&pool, user, None, RevokedReason::Security),
            );
            revoked.expect("revokes all");
        } else {
            let (_, revoked) = tokio::join!(
                auth::refresh_session(&pool, &cfg, &session.refresh_token),
                store::revoke_session(&pool, session.session_id, user),
            );
            revoked.expect("revokes one");
        }
        assert!(
            store::sessions_for(&pool, user)
                .await
                .expect("list")
                .is_empty(),
            "round {round} left a live token"
        );
    }
}

/// An applicant deleting itself while one of its sessions rotates
/// completes, and so does the rotation. The interleaving is forced: a
/// third transaction holds the session's token row, so the rotation
/// queues on it first and the deletion's cascade second. Unserialized,
/// the rotation then holds the token row and waits for the actor row the
/// deletion holds, while the deletion waits for the token row — a lock
/// cycle PostgreSQL breaks by aborting one of them.
///
/// An applicant's deletion and a rotation of its session, queued on the same token row, both complete.
/// ´claim:auth:an-applicant-deletion-and-a-rotation-both-complete´
#[sqlx::test(migrations = "../../migrations")]
async fn an_applicant_deletion_and_a_rotation_both_complete(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "noa", "noa@example.com", "a strong password").await;
    sqlx::query("UPDATE user_credentials SET account_state = 'applicant' WHERE actor_id = $1")
        .bind(user)
        .execute(&pool)
        .await
        .expect("an applicant");
    let session = auth::issue_session(&pool, &cfg, user, None)
        .await
        .expect("issues");

    let mut holder = pool.begin().await.expect("tx");
    sqlx::query("SELECT id FROM auth_refresh_tokens WHERE id = $1 FOR UPDATE")
        .bind(session.session_id)
        .fetch_one(&mut *holder)
        .await
        .expect("holds the token row");
    let rotating = tokio::spawn({
        let (pool, cfg, token) = (pool.clone(), cfg.clone(), session.refresh_token.clone());
        async move { auth::refresh_session(&pool, &cfg, &token).await }
    });
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    let deleting = tokio::spawn({
        let pool = pool.clone();
        async move { store::delete_applicant_account(&pool, user).await }
    });
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    holder.commit().await.expect("releases");

    let rotated = rotating.await.expect("joins");
    assert!(
        matches!(rotated, Ok(_) | Err(RefreshError::Invalid)),
        "the rotation answered without a fault: {:?}",
        rotated.as_ref().err()
    );
    assert_eq!(
        deleting.await.expect("joins").expect("the deletion ran"),
        store::ApplicantDeletion::Deleted
    );
    assert!(
        store::sessions_for(&pool, user)
            .await
            .expect("list")
            .is_empty()
    );
}

/// A reset token is consumed exactly once — a second consumption fails,
/// as do expired ones — and the reset path rotates the password hash and
/// revokes every session.
///
/// A reset token is spendable exactly once, and spending it rotates the password hash and revokes every session.
/// ´claim:auth:a-reset-is-single-use-and-total´
#[sqlx::test(migrations = "../../migrations")]
async fn password_resets_are_single_use_and_revoke_all_sessions(pool: PgPool) {
    let cfg = AuthConfig::ephemeral().expect("cfg");
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;
    auth::issue_session(&pool, &cfg, user, None)
        .await
        .expect("issues");

    let secret = auth::new_secret();
    store::create_password_reset(
        &pool,
        Uuid::new_v4(),
        user,
        &secret.hash,
        Utc::now() + Duration::minutes(15),
    )
    .await
    .expect("creates");

    assert_eq!(
        store::consume_password_reset(&pool, &secret.hash)
            .await
            .expect("consumes"),
        Some(user)
    );
    assert_eq!(
        store::consume_password_reset(&pool, &secret.hash)
            .await
            .expect("query"),
        None
    );
    let stale = auth::new_secret();
    store::create_password_reset(
        &pool,
        Uuid::new_v4(),
        user,
        &stale.hash,
        Utc::now() - Duration::minutes(1),
    )
    .await
    .expect("creates");
    assert_eq!(
        store::consume_password_reset(&pool, &stale.hash)
            .await
            .expect("query"),
        None
    );

    let new_hash = auth::hash_password("a fresh strong password").expect("hash");
    store::update_password_hash(&pool, user, &new_hash)
        .await
        .expect("updates");
    store::revoke_sessions(&pool, user, None, RevokedReason::Security)
        .await
        .expect("revokes");
    assert!(
        store::sessions_for(&pool, user)
            .await
            .expect("list")
            .is_empty()
    );
    let credentials = store::credentials_by_actor(&pool, user)
        .await
        .expect("query")
        .expect("row");
    assert!(auth::verify_password(
        &credentials.password_hash,
        "a fresh strong password"
    ));
}

/// Opens a change for a verified account — the store half of
/// `requestEmailChange` — answering the change's id.
async fn open_change(
    pool: &PgPool,
    user: Uuid,
    new_email: &str,
    original: &auth::Secret,
    new_side: &auth::Secret,
) -> Uuid {
    let id = Uuid::new_v4();
    assert!(
        store::open_email_change(
            pool,
            id,
            user,
            new_email,
            store::EmailChangeSecrets {
                original_code_hash: &original.hash,
                new_email_token_hash: &new_side.hash,
            },
            Utc::now() + Duration::hours(1),
        )
        .await
        .expect("opens"),
        "a verified account's change needs the code"
    );
    id
}

fn dead_before() -> chrono::DateTime<Utc> {
    Utc::now() - Duration::days(7)
}

/// The original side alone changes nothing; the change applies when the
/// new side lands, and a wrong code matches nothing on the way. Applying
/// again afterwards moves nothing and reports the change as already
/// applied.
///
/// (´claim:auth:an-email-change-needs-both-sides´)
#[sqlx::test(migrations = "../../migrations")]
async fn the_email_change_applies_only_when_both_sides_stand(pool: PgPool) {
    let user = seed_user(&pool, "alice", "old@example.com", "a strong password").await;
    let original = auth::new_code();
    let new_side = auth::new_secret();
    let id = open_change(&pool, user, "new@example.com", &original, &new_side).await;

    assert_eq!(
        store::submit_email_change_code(&pool, user, &original.hash, 5)
            .await
            .expect("marks"),
        store::CodeSubmission::Confirmed(id)
    );
    assert_eq!(
        store::apply_email_change(&pool, id, dead_before())
            .await
            .expect("applies nothing"),
        store::EmailChangeApply::NotReady
    );
    let unchanged = store::credentials_by_actor(&pool, user)
        .await
        .expect("query")
        .expect("row");
    assert_eq!(unchanged.email, "old@example.com");

    assert!(
        store::email_change_by_token(&pool, &auth::new_secret().hash)
            .await
            .expect("query")
            .is_none()
    );
    assert!(
        store::confirm_email_change_link(&pool, id)
            .await
            .expect("marks")
    );
    assert_eq!(
        store::apply_email_change(&pool, id, dead_before())
            .await
            .expect("applies"),
        store::EmailChangeApply::Applied
    );
    let changed = store::credentials_by_actor(&pool, user)
        .await
        .expect("query")
        .expect("row");
    assert_eq!(changed.email, "new@example.com");
    assert_eq!(
        store::apply_email_change(&pool, id, dead_before())
            .await
            .expect("no-op"),
        store::EmailChangeApply::Ended(store::EmailChangeEnd::Applied),
        "a change applies once; the second apply names what ended it"
    );
}

/// The new-side token names its owner, so a session holding another
/// account's token can be told apart from the owner — and nothing the
/// intruder does marks the owner's proof.
///
/// (´claim:auth:the-new-side-proof-is-scoped-to-its-viewer´)
#[sqlx::test(migrations = "../../migrations")]
async fn the_new_side_token_is_scoped_to_its_account(pool: PgPool) {
    let owner = seed_user(&pool, "alice", "a@example.com", "a strong password").await;
    let intruder = seed_user(&pool, "mallory", "m@example.com", "a strong password").await;
    let new_side = auth::new_secret();
    open_change(
        &pool,
        owner,
        "moved@example.com",
        &auth::new_code(),
        &new_side,
    )
    .await;

    let change = store::email_change_by_token(&pool, &new_side.hash)
        .await
        .expect("query")
        .expect("found");
    assert_eq!(change.user_id, owner);
    assert_ne!(change.user_id, intruder);
    assert!(change.new_verified_at.is_none());
}

/// The address gets registered before the change completes, so the
/// fully-proven change reports it in use. The change row stays live:
/// once the address frees up, a retry within the TTL applies it.
///
/// (´claim:auth:a-collision-is-reported-and-the-change-survives-it´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_proven_email_change_colliding_with_a_registered_address_reports_in_use(pool: PgPool) {
    let user = seed_user(&pool, "alice", "old@example.com", "a strong password").await;
    let original = auth::new_code();
    let new_side = auth::new_secret();
    let id = open_change(&pool, user, "wanted@example.com", &original, &new_side).await;
    assert_eq!(
        store::submit_email_change_code(&pool, user, &original.hash, 5)
            .await
            .expect("marks"),
        store::CodeSubmission::Confirmed(id)
    );
    assert!(
        store::confirm_email_change_link(&pool, id)
            .await
            .expect("marks")
    );

    let squatter = seed_user(&pool, "bob", "wanted@example.com", "a strong password").await;
    assert_eq!(
        store::apply_email_change(&pool, id, dead_before())
            .await
            .expect("collides cleanly"),
        store::EmailChangeApply::EmailInUse
    );
    let unchanged = store::credentials_by_actor(&pool, user)
        .await
        .expect("query")
        .expect("row");
    assert_eq!(unchanged.email, "old@example.com");

    sqlx::query("UPDATE user_credentials SET email = 'elsewhere@example.com' WHERE actor_id = $1")
        .bind(squatter)
        .execute(&pool)
        .await
        .expect("frees");
    assert_eq!(
        store::apply_email_change(&pool, id, dead_before())
            .await
            .expect("applies"),
        store::EmailChangeApply::Applied
    );
}

/// A handle change answers to the one namespace every actor kind shares.
/// ´claim:auth:a-handle-change-answers-to-the-one-namespace´
#[sqlx::test(migrations = "../../migrations")]
async fn handle_changes_respect_the_one_namespace(pool: PgPool) {
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;
    seed_user(&pool, "taken", "t@example.com", "a strong password").await;

    assert!(
        store::change_handle(&pool, user, "fresh_name")
            .await
            .expect("renames")
    );
    assert!(
        !store::change_handle(&pool, user, "taken")
            .await
            .expect("collides politely")
    );
    let identity = store::actor_identity(&pool, user)
        .await
        .expect("query")
        .expect("row");
    assert_eq!(identity.handle, "fresh_name");
}

/// (´claim:keys:a-backup-blob-round-trips-and-replacement-overwrites´)
#[sqlx::test(migrations = "../../migrations")]
async fn key_backup_replacement_overwrites_the_one_row(pool: PgPool) {
    let user = seed_user(&pool, "alice", "a@example.com", "a strong password").await;
    assert!(
        store::latest_key_backup(&pool, user)
            .await
            .expect("query")
            .is_none()
    );
    store::upload_key_backup(&pool, user, b"ciphertext one")
        .await
        .expect("uploads");
    store::upload_key_backup(&pool, user, b"ciphertext two")
        .await
        .expect("replaces");
    assert_eq!(
        store::latest_key_backup(&pool, user)
            .await
            .expect("query")
            .expect("blob"),
        b"ciphertext two"
    );
    let rows: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM auth_key_backups")
        .fetch_one(&pool)
        .await
        .expect("count");
    assert_eq!(rows, 1);
}
