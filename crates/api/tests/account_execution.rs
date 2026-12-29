//! Account deletion's execution at the deadline (erasure.md §2, §5 step 4,
//! §6; auth.md "Self-service deletion"): the executor's claim, its
//! identity-level and content-level redaction, its close, and everything
//! that must hold around it — nothing before the deadline, nothing after a
//! cancel, a cancel racing the claim, idempotent re-runs, resumption after
//! a crash, no way back in, no landing, no late re-publication, and the
//! graph left whole. Requires a live Postgres (`make up`).
//!
//! The executor runs here by calling its tick directly, the call its
//! supervised loop makes; the deadline is reached by moving the confirmed
//! row's `scheduled_for` into the past.

use api::deletion::{self, Tick};
use api::l1::{L1Boundary, StandInBoundary};
use api::media::MediaAreas;
use api::onboarding::{self, Approval, OnboardingConfig};
use api::ratelimit::SigningRateLimit;
use chrono::{DateTime, Utc};
use common::l1::census::Family;
use common::l1::client::ActorKey;
use common::l1::identifier::NodeId;
use common::l1::proposal::PreSigned;
use common::l1::wire::decode_proposal;
use postgres_store::removal::PlatformCause;
use postgres_store::staged::{self, PreSignedParts, StagedState};
use postgres_store::{PgPool, auth as auth_store, deletion as store, freeze};
use serde_json::{Value, json};
use uuid::Uuid;

mod rig;
use rig::rows::asset;
use rig::{MEMBER_PASSWORD, WireRig, no_errors, transport_code};

const REQUEST: &str = "mutation($input: RequestAccountDeletionInput!) {
    requestAccountDeletion(input: $input) {
        accountDeletion { scheduledFor } userErrors { code field }
    }
}";
const CONFIRM: &str = "mutation($input: ConfirmAccountDeletionInput!) {
    confirmAccountDeletion(input: $input) {
        accountDeletion { scheduledFor includesContent } userErrors { code field }
    }
}";
const CANCEL: &str = "mutation {
    cancelAccountDeletion { accountDeletion { scheduledFor } userErrors { code } }
}";
const LOG_IN: &str = "mutation($input: LogInInput!) {
    logIn(input: $input) { auth { accessToken refreshToken } userErrors { code } }
}";
const REFRESH: &str = "mutation($input: RefreshSessionInput!) {
    refreshSession(input: $input) { auth { refreshToken } userErrors { code } }
}";
const ME: &str = "query { me { id } }";
const PREPARE_PROFILE: &str = r#"mutation($input: PrepareProfileUpdateInput!) {
    prepareProfileUpdate(input: $input) {
        writes { id canonicalProposal } userErrors { code message }
    }
}"#;
const PREPARE_POST: &str = r#"mutation($input: PreparePostInput!) {
    preparePost(input: $input) {
        node writes { id canonicalProposal carried } userErrors { code message }
    }
}"#;
const PREPARE_COMMENT: &str = r#"mutation($input: PrepareCommentInput!) {
    prepareComment(input: $input) {
        node writes { id canonicalProposal } userErrors { code message }
    }
}"#;
const PREPARE_STANCE: &str = "mutation($input: PrepareStanceInput!) {
    prepareStance(input: $input) { writes { id carried } userErrors { code message } }
}";
const READ_POST: &str = r#"query($id: UUID!) { post(id: $id) {
    content { value status } removal { at by }
} }"#;
const READ_COMMENT: &str = r#"query($id: UUID!) { comment(id: $id) {
    content { value status } removal { at by }
} }"#;

/// The executor's tick, as its loop runs it.
async fn tick(rig: &WireRig) -> Tick {
    deletion::tick(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
    )
    .await
    .expect("ticks")
}

/// A member with a session.
struct Member {
    id: Uuid,
    key: ActorKey,
    email: String,
    token: String,
}

/// A member as admission leaves one: the seeded profile row with the
/// handle as its name, and the landed admission Registration a profile
/// update chains onto.
async fn member(rig: &WireRig, handle: &str) -> Member {
    let email = format!("{handle}@example.com");
    let (id, key) = rig.seed_member(handle, &email).await;
    let mut conn = rig.pool.acquire().await.expect("conn");
    postgres_store::genesis::insert_profile_version(&mut conn, id, handle, None)
        .await
        .expect("seed profile");
    drop(conn);
    let anchor = api::prepare::prepare(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        api::ingest::DEFAULT_GC_AFTER_EPOCHS,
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
    .expect("prepares the admission Registration");
    rig.sign_staged(&key, anchor.id).await;
    rig.close_and_ingest().await;
    let token = rig.log_in(&email).await;
    Member {
        id,
        key,
        email,
        token,
    }
}

/// Requests and confirms a deletion through the real verbs; returns the
/// mailed link's token.
async fn confirmed(rig: &WireRig, token: &str, email: &str, include_content: bool) -> String {
    let requested = rig
        .gql(
            Some(token),
            REQUEST,
            json!({ "input": { "includeContent": include_content } }),
        )
        .await;
    no_errors(&requested["requestAccountDeletion"]);
    let link = rig.mailer.latest_token_for(email);
    let opened = confirm(rig, &link).await;
    no_errors(&opened["confirmAccountDeletion"]);
    link
}

async fn confirm(rig: &WireRig, link: &str) -> Value {
    rig.gql(None, CONFIRM, json!({ "input": { "deletionToken": link } }))
        .await
}

/// Moves the account's confirmed deadline into the past.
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

async fn count(rig: &WireRig, sql: &str, id: Uuid) -> i64 {
    sqlx::query_scalar(sql)
        .bind(id)
        .fetch_one(&rig.pool)
        .await
        .unwrap_or_else(|e| panic!("{sql}: {e}"))
}

async fn handle_of(rig: &WireRig, id: Uuid) -> String {
    sqlx::query_scalar("SELECT handle FROM actors WHERE id = $1")
        .bind(id)
        .fetch_one(&rig.pool)
        .await
        .expect("handle")
}

async fn mirrored_by(rig: &WireRig, address: &str) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM mirror_records WHERE author = $1")
        .bind(address)
        .fetch_one(&rig.pool)
        .await
        .expect("mirror count")
}

/// A profile update landed end to end.
async fn landed_profile_update(rig: &WireRig, m: &Member, input: Value) {
    let prepared = rig
        .gql(Some(&m.token), PREPARE_PROFILE, json!({ "input": input }))
        .await;
    no_errors(&prepared["prepareProfileUpdate"]);
    rig.sign_prepared(
        &m.token,
        &m.key,
        &prepared["prepareProfileUpdate"]["writes"],
    )
    .await;
    rig.close_and_ingest().await;
}

/// A post landed end to end — its node id.
async fn post(rig: &WireRig, m: &Member, body: &str) -> String {
    let prepared = rig
        .gql(
            Some(&m.token),
            PREPARE_POST,
            json!({ "input": {
                "title": "A title",
                "content": body,
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
            }}),
        )
        .await;
    let payload = &prepared["preparePost"];
    no_errors(payload);
    rig.sign_prepared(&m.token, &m.key, &payload["writes"])
        .await;
    rig.close_and_ingest().await;
    payload["node"].as_str().expect("node").to_string()
}

/// A comment landed end to end — its node id.
async fn comment(rig: &WireRig, m: &Member, target: &str, body: &str) -> String {
    let prepared = rig
        .gql(
            Some(&m.token),
            PREPARE_COMMENT,
            json!({ "input": {
                "target": target,
                "content": body,
                "license": { "attribution": 0.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "pInterest": 0.5,
            }}),
        )
        .await;
    let payload = &prepared["prepareComment"];
    no_errors(payload);
    rig.sign_prepared(&m.token, &m.key, &payload["writes"])
        .await;
    rig.close_and_ingest().await;
    payload["node"].as_str().expect("node").to_string()
}

/// A member with a landed name and bio, a confirmed deletion past its
/// deadline — executed by one tick.
async fn executed_member(rig: &WireRig, handle: &str, include_content: bool) -> Member {
    let m = member(rig, handle).await;
    landed_profile_update(
        rig,
        &m,
        json!({ "displayName": "Sol Brine", "bio": "Tides and salt." }),
    )
    .await;
    confirmed(rig, &m.token, &m.email, include_content).await;
    pass_deadline(rig, m.id).await;
    m
}

/// At the deadline the identity goes and the husk stays: the deletion row
/// reads executed, the handle takes its storage form, the credentials row
/// stays with no address and no password, every profile row is blanked
/// and the profile's current version is the account-deletion tombstone,
/// every Registration payload is reduced with its archive unit written
/// first, and the search index no longer finds the old names — while the
/// actor row, its key and address, and every record by the address stand.
///
/// Execution redacts the identity and keeps every record and the actor.
/// ´claim:deletion:execution-redacts-identity-and-keeps-every-record´
#[sqlx::test(migrations = "../../migrations")]
async fn execution_redacts_identity_and_keeps_every_record(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = executed_member(&rig, "sol", false).await;
    let address = sol.key.address();
    let records_before = mirrored_by(&rig, &address).await;
    assert!(records_before >= 1, "the profile update landed");
    let mut with_bytes: Vec<String> = sqlx::query_scalar(
        "SELECT m.record_id FROM mirror_records m
         JOIN staged_writes s ON s.act_id = m.record_id
         WHERE m.author = $1 AND m.family = 'registration' AND length(s.payload) > 0",
    )
    .bind(&address)
    .fetch_all(&rig.pool)
    .await
    .expect("the Registrations with bytes, read off the staged rows before the reap");
    with_bytes.sort();

    let done = tick(&rig).await;
    assert_eq!(done.executed, vec![sol.id]);

    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM auth_account_deletions WHERE user_id = $1 AND executed_at IS NOT NULL",
            sol.id
        )
        .await,
        1
    );
    assert_eq!(
        handle_of(&rig, sol.id).await,
        format!("redacted-user-{}", sol.id)
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM user_credentials
             WHERE actor_id = $1 AND email IS NULL AND password_hash IS NULL",
            sol.id
        )
        .await,
        1,
        "the credentials row stays, redacted in place"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM actors
             WHERE id = $1 AND actor_pubkey IS NOT NULL AND realization_address IS NOT NULL",
            sol.id
        )
        .await,
        1,
        "the actor keeps its key and address"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM actor_profile_versions
             WHERE actor_id = $1 AND (redaction_reason IS NULL OR display_name <> ''
                   OR bio IS NOT NULL OR avatar_id IS NOT NULL)",
            sol.id
        )
        .await,
        0,
        "every profile row is blanked"
    );
    let current = postgres_store::profile::current_profile(&rig.pool, sol.id)
        .await
        .expect("reads")
        .expect("a profile");
    assert_eq!(
        current.redaction_reason.as_deref(),
        Some("user-account-deletion")
    );
    assert_eq!(current.display_name, "");
    let mut registration_records: Vec<String> = sqlx::query_scalar(
        "SELECT record_id FROM mirror_records
         WHERE author = $1 AND family = 'registration' AND payload_marked",
    )
    .bind(&address)
    .fetch_all(&rig.pool)
    .await
    .expect("records");
    registration_records.sort();
    assert!(!with_bytes.is_empty(), "the admission handle carried bytes");
    assert_eq!(
        registration_records, with_bytes,
        "exactly the Registrations that carried bytes are marked"
    );
    for record in &with_bytes {
        let state: String =
            sqlx::query_scalar("SELECT payload_state FROM act_payloads WHERE act_id = $1")
                .bind(record)
                .fetch_one(&rig.pool)
                .await
                .expect("carriage");
        assert_eq!(state, "reduced", "{record}");
        let units: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM retention_archive
             WHERE original_id = $1 AND redaction_reason = 'user-account-deletion'",
        )
        .bind(record)
        .fetch_one(&rig.pool)
        .await
        .expect("archive");
        assert_eq!(units, 1, "{record} is archived before it is reduced");
    }
    assert_eq!(
        mirrored_by(&rig, &address).await,
        records_before,
        "no record is removed"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM search_index
             WHERE node_id = $1 AND (folded LIKE '%sol%' OR folded LIKE '%brine%')",
            sol.id
        )
        .await,
        0,
        "the old names are no longer findable"
    );
}

/// The identity-only default keeps the account's content: its post still
/// reads its words, with no removal mark.
///
/// An identity-only execution keeps the account's post bodies.
/// ´claim:deletion:identity-only-keeps-post-bodies´
#[sqlx::test(migrations = "../../migrations")]
async fn identity_only_keeps_post_bodies(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    confirmed(&rig, &sol.token, &sol.email, false).await;
    pass_deadline(&rig, sol.id).await;

    tick(&rig).await;

    let read = rig.gql(None, READ_POST, json!({ "id": node })).await["post"].clone();
    assert_eq!(read["content"]["value"], "The tide came in.", "{read}");
    assert!(read["removal"].is_null(), "{read}");
}

/// With the content sweep, every post and comment the account wrote goes
/// to its reduced projection behind a mark that reads `by: ACCOUNT`; the
/// nodes still resolve, another member's reply under the swept post stays
/// readable, and no record is removed.
///
/// A content-level execution removes every authored post and comment behind an ACCOUNT mark.
/// ´claim:deletion:content-level-reduces-every-authored-payload´
#[sqlx::test(migrations = "../../migrations")]
async fn content_level_reduces_every_authored_payload(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let kel = member(&rig, "kel").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    let own_comment = comment(&rig, &sol, &node, "And went out.").await;
    let reply = comment(&rig, &kel, &node, "I saw it too.").await;
    let records_before = mirrored_by(&rig, &sol.key.address()).await;
    confirmed(&rig, &sol.token, &sol.email, true).await;
    pass_deadline(&rig, sol.id).await;

    tick(&rig).await;

    let read = rig.gql(None, READ_POST, json!({ "id": node })).await["post"].clone();
    assert_eq!(read["removal"]["by"], "ACCOUNT", "{read}");
    assert_eq!(read["content"]["status"], "REDACTED", "{read}");
    assert!(read["content"]["value"].is_null(), "{read}");
    let own = rig
        .gql(None, READ_COMMENT, json!({ "id": own_comment }))
        .await["comment"]
        .clone();
    assert_eq!(own["removal"]["by"], "ACCOUNT", "{own}");
    let other = rig.gql(None, READ_COMMENT, json!({ "id": reply })).await["comment"].clone();
    assert_eq!(other["content"]["value"], "I saw it too.", "{other}");
    assert!(other["removal"].is_null(), "{other}");
    assert_eq!(mirrored_by(&rig, &sol.key.address()).await, records_before);
    let units = count(
        &rig,
        "SELECT COUNT(*) FROM retention_archive
         WHERE redacted_by = $1::text AND redaction_reason = 'user-account-deletion'",
        sol.id,
    )
    .await;
    assert!(units >= 2, "each removed act is archived: {units}");
}

/// Nothing executes before the deadline, and a request never confirmed
/// has no deadline at all.
///
/// Nothing executes before the deadline or without a confirmation.
/// ´claim:deletion:nothing-executes-before-the-deadline´
#[sqlx::test(migrations = "../../migrations")]
async fn nothing_executes_before_the_deadline(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    confirmed(&rig, &sol.token, &sol.email, false).await;
    let kel = member(&rig, "kel").await;
    let requested = rig
        .gql(Some(&kel.token), REQUEST, json!({ "input": {} }))
        .await;
    no_errors(&requested["requestAccountDeletion"]);
    sqlx::query("UPDATE auth_account_deletions SET requested_at = NOW() - INTERVAL '30 days' WHERE user_id = $1")
        .bind(kel.id)
        .execute(&rig.pool)
        .await
        .expect("ages the request");

    assert_eq!(tick(&rig).await, Tick::default());
    assert_eq!(handle_of(&rig, sol.id).await, "sol");
    assert_eq!(handle_of(&rig, kel.id).await, "kel");
    let me = rig.gql(Some(&sol.token), ME, json!({})).await;
    assert_eq!(
        me["me"]["id"],
        sol.id.to_string(),
        "the session still works"
    );
}

/// A cancelled deletion and a superseded request never execute, whatever
/// their deadline.
///
/// A cancelled or superseded deletion never executes.
/// ´claim:deletion:a-cancelled-deletion-never-executes´
#[sqlx::test(migrations = "../../migrations")]
async fn a_cancelled_or_superseded_deletion_never_executes(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    confirmed(&rig, &sol.token, &sol.email, false).await;
    let cancelled = rig.gql(Some(&sol.token), CANCEL, json!({})).await;
    no_errors(&cancelled["cancelAccountDeletion"]);
    pass_deadline(&rig, sol.id).await;

    assert_eq!(tick(&rig).await, Tick::default());
    assert_eq!(handle_of(&rig, sol.id).await, "sol");
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM auth_account_deletions WHERE user_id = $1 AND executed_at IS NOT NULL",
            sol.id
        )
        .await,
        0
    );
}

/// A superseded request never executes: the second request supersedes
/// the first, whose link then answers `DELETION_TOKEN_INVALID`; the second
/// is confirmed and comes due, and the executor runs exactly that one —
/// once, with its own content choice — leaving the superseded row
/// unexecuted.
///
/// A superseded deletion request never executes; only the request that superseded it does.
/// ´claim:deletion:a-superseded-request-never-executes´
#[sqlx::test(migrations = "../../migrations")]
async fn a_superseded_request_never_executes(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let first = rig
        .gql(
            Some(&sol.token),
            REQUEST,
            json!({ "input": { "includeContent": true } }),
        )
        .await;
    no_errors(&first["requestAccountDeletion"]);
    let superseded = rig.mailer.latest_token_for(&sol.email);
    confirmed(&rig, &sol.token, &sol.email, false).await;

    let dead = confirm(&rig, &superseded).await;
    assert_eq!(
        dead["confirmAccountDeletion"]["userErrors"],
        json!([{ "code": "DELETION_TOKEN_INVALID", "field": ["deletionToken"] }]),
        "{dead}"
    );

    pass_deadline(&rig, sol.id).await;
    let ticked = tick(&rig).await;
    assert_eq!(ticked.executed, vec![sol.id], "{ticked:?}");
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM auth_account_deletions
             WHERE user_id = $1 AND executed_at IS NOT NULL
               AND superseded_at IS NULL AND NOT include_content",
            sol.id
        )
        .await,
        1,
        "the standing request executed, with its own choice"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM auth_account_deletions
             WHERE user_id = $1 AND superseded_at IS NOT NULL AND executed_at IS NULL",
            sol.id
        )
        .await,
        1,
        "the superseded request stays unexecuted"
    );
    assert_eq!(tick(&rig).await, Tick::default(), "nothing is left due");
}

/// A cancel and the claim serialize on the deletion row. A cancel holding
/// the row when the claim arrives wins — the claim waits, re-reads, and
/// finds nothing due. A cancel arriving after the claim committed finds
/// nothing standing, answers null, and the execution stands.
///
/// A cancel racing the claim is decided by whichever commits first on the deletion row.
/// ´claim:deletion:a-cancel-racing-the-executor-is-serialized´
#[sqlx::test(migrations = "../../migrations")]
async fn a_cancel_racing_the_executor_is_serialized(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    confirmed(&rig, &sol.token, &sol.email, false).await;
    pass_deadline(&rig, sol.id).await;

    let mut cancelling = rig.pool.begin().await.expect("tx");
    sqlx::query("UPDATE auth_account_deletions SET cancelled_at = NOW() WHERE user_id = $1 AND executed_at IS NULL")
        .bind(sol.id)
        .execute(&mut *cancelling)
        .await
        .expect("cancel holds the row");
    let pool = rig.pool.clone();
    let claim = tokio::spawn(async move { store::claim(&pool, sol.id).await });
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    assert!(
        !claim.is_finished(),
        "the claim waits on the cancel's row lock"
    );
    cancelling.commit().await.expect("cancel commits");
    assert_eq!(claim.await.expect("joins").expect("claims"), None);
    assert_eq!(handle_of(&rig, sol.id).await, "sol");

    let kel = member(&rig, "kel").await;
    confirmed(&rig, &kel.token, &kel.email, false).await;
    pass_deadline(&rig, kel.id).await;
    let claimed = store::claim(&rig.pool, kel.id)
        .await
        .expect("claims")
        .expect("due");
    let late = rig.gql_raw(Some(&kel.token), CANCEL, json!({})).await;
    assert_eq!(transport_code(&late), Some("UNAUTHENTICATED"), "{late}");
    assert!(
        !auth_store::cancel_account_deletion(&rig.pool, kel.id)
            .await
            .expect("cancels"),
        "nothing stands to cancel once the claim committed"
    );
    deletion::finish(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
        &claimed,
    )
    .await
    .expect("finishes");
    assert_eq!(
        handle_of(&rig, kel.id).await,
        format!("redacted-user-{}", kel.id)
    );
}

/// Running the execution again changes nothing: no second tombstone, no
/// second archive unit, the same handle — and a later tick has nothing to
/// do.
///
/// Re-running an execution is idempotent.
/// ´claim:deletion:re-execution-is-idempotent´
#[sqlx::test(migrations = "../../migrations")]
async fn re_execution_is_idempotent(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = executed_member(&rig, "sol", true).await;
    tick(&rig).await;
    let rows = "SELECT COUNT(*) FROM actor_profile_versions WHERE actor_id = $1";
    let units = "SELECT COUNT(*) FROM retention_archive WHERE redacted_by = $1::text";
    let (rows_once, units_once) = (
        count(&rig, rows, sol.id).await,
        count(&rig, units, sol.id).await,
    );

    let execution = sqlx::query_as::<_, (Uuid, bool, chrono::DateTime<chrono::Utc>)>(
        "SELECT id, include_content, executed_at FROM auth_account_deletions
         WHERE user_id = $1 AND executed_at IS NOT NULL",
    )
    .bind(sol.id)
    .fetch_one(&rig.pool)
    .await
    .expect("executed row");
    let again = deletion::finish(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
        &store::Execution {
            deletion_id: execution.0,
            user_id: sol.id,
            address: Some(sol.key.address()),
            include_content: execution.1,
            executed_at: execution.2,
            cause: None,
        },
    )
    .await
    .expect("re-runs");
    assert!(!again.tombstoned, "no second tombstone");
    assert_eq!(count(&rig, rows, sol.id).await, rows_once);
    assert_eq!(count(&rig, units, sol.id).await, units_once);
    assert_eq!(
        handle_of(&rig, sol.id).await,
        format!("redacted-user-{}", sol.id)
    );
    assert_eq!(tick(&rig).await, Tick::default());
}

/// An executor that stopped after the claim — before any redaction, or
/// part-way through them — leaves an executed row whose account still
/// carries its handle; the next tick finishes it, and the result is the
/// same as an uninterrupted run.
///
/// An execution interrupted after its claim is resumed and completed by the next tick.
/// ´claim:deletion:an-interrupted-execution-is-resumed´
#[sqlx::test(migrations = "../../migrations")]
async fn an_interrupted_execution_is_resumed(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = executed_member(&rig, "sol", false).await;
    let claimed = store::claim(&rig.pool, sol.id)
        .await
        .expect("claims")
        .expect("due");
    let acts = store::registration_acts(&rig.pool, sol.id, &sol.key.address())
        .await
        .expect("acts");
    let first = &acts[0];
    api::redaction::redact_act(
        &rig.pool,
        &api::redaction::Redaction {
            actor_id: sol.id,
            act_id: &first.act_id,
            reason: "user-account-deletion",
            redacted_by: &sol.id.to_string(),
        },
    )
    .await
    .expect("one act redacted, then the executor stops");
    assert_eq!(
        handle_of(&rig, sol.id).await,
        "sol",
        "the run stopped before its close"
    );
    assert_eq!(
        store::incomplete(&rig.pool).await.expect("reads"),
        vec![claimed.clone()]
    );

    let done = tick(&rig).await;
    assert_eq!(done.resumed, vec![sol.id]);
    assert!(done.executed.is_empty(), "nothing is claimed twice");
    assert_eq!(
        handle_of(&rig, sol.id).await,
        format!("redacted-user-{}", sol.id)
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM actor_profile_versions WHERE actor_id = $1 AND redaction_reason IS NULL",
            sol.id
        )
        .await,
        0
    );
    for act in &acts {
        let units: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM retention_archive WHERE original_id = $1")
                .bind(&act.act_id)
                .fetch_one(&rig.pool)
                .await
                .expect("archive");
        assert!(units <= 1, "{} archived once", act.act_id);
    }
    assert!(
        store::incomplete(&rig.pool)
            .await
            .expect("reads")
            .is_empty()
    );
}

/// From the claim on there is no way back in: the old password signs
/// nothing in, the refresh token is refused, the still-live access token
/// reads no account and every verb answers UNAUTHENTICATED — so nothing
/// can be written, prepared or signed as the account — and the mailed link
/// is dead.
///
/// The executed account cannot sign in, refresh, act, or reuse its link.
/// ´claim:deletion:the-executed-account-cannot-sign-in-refresh-or-act´
#[sqlx::test(migrations = "../../migrations")]
async fn the_executed_account_cannot_sign_in_refresh_or_act(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let login = rig
        .gql(
            None,
            LOG_IN,
            json!({ "input": { "email": sol.email, "password": MEMBER_PASSWORD } }),
        )
        .await;
    let refresh = login["logIn"]["auth"]["refreshToken"]
        .as_str()
        .expect("refresh")
        .to_string();
    let link = confirmed(&rig, &sol.token, &sol.email, false).await;
    pass_deadline(&rig, sol.id).await;

    tick(&rig).await;

    let again = rig
        .gql(
            None,
            LOG_IN,
            json!({ "input": { "email": sol.email, "password": MEMBER_PASSWORD } }),
        )
        .await;
    assert!(again["logIn"]["auth"].is_null(), "{again}");
    assert_eq!(
        again["logIn"]["userErrors"][0]["code"], "INVALID_CREDENTIALS",
        "{again}"
    );
    let refreshed = rig
        .gql(
            None,
            REFRESH,
            json!({ "input": { "refreshToken": refresh } }),
        )
        .await;
    assert_eq!(
        refreshed["refreshSession"]["userErrors"][0]["code"], "REFRESH_TOKEN_INVALID",
        "{refreshed}"
    );
    assert!(
        !rig.signed_in(&sol.token).await,
        "the access token reads no account"
    );
    let write = rig
        .gql_raw(
            Some(&sol.token),
            PREPARE_PROFILE,
            json!({ "input": { "bio": "back again" } }),
        )
        .await;
    assert_eq!(transport_code(&write), Some("UNAUTHENTICATED"), "{write}");
    let seen = rig
        .gql_raw(
            Some(&sol.token),
            "mutation($input: SetPreferencesInput!) { setPreferences(input: $input) { userErrors { code } } }",
            json!({ "input": { "hasSeenOnboarding": true } }),
        )
        .await;
    assert_eq!(transport_code(&seen), Some("UNAUTHENTICATED"), "{seen}");
    let reopened = confirm(&rig, &link).await;
    assert_eq!(
        reopened["confirmAccountDeletion"]["userErrors"][0]["code"], "DELETION_TOKEN_INVALID",
        "{reopened}"
    );
}

/// The device locks, the key backup and its challenge go at execution —
/// explicitly, since the credentials row is redacted rather than deleted
/// and no cascade fires — and so does what the account kept for the
/// reader alone: its seen-list, bookmarks, hide list and preferences.
/// Another reader's hide of the account stands.
///
/// Execution deletes the device locks, key backup and private per-user state, and keeps others' rows.
/// ´claim:deletion:execution-deletes-the-device-locks´
#[sqlx::test(migrations = "../../migrations")]
async fn execution_deletes_the_device_locks(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let kel = member(&rig, "kel").await;
    let lock = rig
        .gql(
            Some(&sol.token),
            "mutation { issueDeviceLock { lock { id } userErrors { code } } }",
            json!({}),
        )
        .await;
    assert!(lock["issueDeviceLock"]["lock"]["id"].is_string(), "{lock}");
    auth_store::upload_key_backup(&rig.pool, sol.id, b"backup")
        .await
        .expect("backup");
    for statement in [
        "INSERT INTO user_preferences (user_id) VALUES ($1)",
        "INSERT INTO auth_terms_acceptances (user_id, version) VALUES ($1, 1)",
        "INSERT INTO auth_age_checks (user_id) VALUES ($1)",
        "INSERT INTO user_view_log (user_id, content_id, kind) VALUES ($1, gen_random_uuid(), 'post')",
        "INSERT INTO user_bookmarks (user_id, content_id, kind) VALUES ($1, gen_random_uuid(), 'post')",
    ] {
        sqlx::query(statement)
            .bind(sol.id)
            .execute(&rig.pool)
            .await
            .unwrap_or_else(|e| panic!("{statement}: {e}"));
    }
    sqlx::query("INSERT INTO user_hidden_actors (viewer_id, hidden_id) VALUES ($1, $2), ($2, $1)")
        .bind(sol.id)
        .bind(kel.id)
        .execute(&rig.pool)
        .await
        .expect("hides");
    confirmed(&rig, &sol.token, &sol.email, false).await;
    pass_deadline(&rig, sol.id).await;

    tick(&rig).await;

    for (table, column) in [
        ("auth_device_locks", "user_id"),
        ("auth_key_backups", "user_id"),
        ("auth_key_backup_challenges", "user_id"),
        ("user_preferences", "user_id"),
        ("auth_terms_acceptances", "user_id"),
        ("auth_age_checks", "user_id"),
        ("user_view_log", "user_id"),
        ("user_bookmarks", "user_id"),
        ("user_hidden_actors", "viewer_id"),
    ] {
        let sql = format!("SELECT COUNT(*) FROM {table} WHERE {column} = $1");
        assert_eq!(count(&rig, &sql, sol.id).await, 0, "{table} kept a row");
    }
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM user_credentials WHERE actor_id = $1",
            sol.id
        )
        .await,
        1,
        "the credentials row is redacted, not deleted"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM user_hidden_actors WHERE viewer_id = $1",
            kel.id
        )
        .await,
        1,
        "another reader's hide of the account stands"
    );
}

/// The account's own notification list and its seen pointer go at
/// execution: only the account ever read them. Another reader's row that
/// names the account as its actor stands, and so does that reader's seen
/// pointer.
///
/// Execution deletes the account's own notification list and keeps other readers' rows naming it.
/// ´claim:deletion:execution-deletes-the-own-notification-list´
#[sqlx::test(migrations = "../../migrations")]
async fn execution_deletes_the_own_notification_list(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let kel = member(&rig, "kel").await;
    let sols = post(&rig, &sol, "The tide came in.").await;
    comment(&rig, &kel, &sols, "And went out.").await;
    let kels = post(&rig, &kel, "Salt flats.").await;
    comment(&rig, &sol, &kels, "Bright ones.").await;
    sqlx::query(
        "INSERT INTO user_notification_state (user_id, seen_at) VALUES ($1, NOW()), ($2, NOW())",
    )
    .bind(sol.id)
    .bind(kel.id)
    .execute(&rig.pool)
    .await
    .expect("seen pointers");
    let own = "SELECT COUNT(*) FROM user_notifications WHERE user_id = $1";
    let naming = "SELECT COUNT(*) FROM user_notifications WHERE actor_id = $1";
    let pointer = "SELECT COUNT(*) FROM user_notification_state WHERE user_id = $1";
    assert_eq!(
        count(&rig, own, sol.id).await,
        1,
        "kel's comment reached sol"
    );
    assert_eq!(
        count(&rig, naming, sol.id).await,
        1,
        "sol's comment reached kel"
    );
    confirmed(&rig, &sol.token, &sol.email, false).await;
    pass_deadline(&rig, sol.id).await;

    assert_eq!(tick(&rig).await.executed, vec![sol.id]);

    assert_eq!(count(&rig, own, sol.id).await, 0, "the own list is deleted");
    assert_eq!(
        count(&rig, pointer, sol.id).await,
        0,
        "its seen pointer too"
    );
    let kels_row_naming_sol: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM user_notifications WHERE user_id = $1 AND actor_id = $2",
    )
    .bind(kel.id)
    .bind(sol.id)
    .fetch_one(&rig.pool)
    .await
    .expect("count");
    assert_eq!(
        kels_row_naming_sol, 1,
        "another reader's row naming the account stands"
    );
    assert_eq!(
        count(&rig, pointer, kel.id).await,
        1,
        "and its seen pointer"
    );
}

/// The execution leaves no list to refill: a comment landing after it on
/// the post the account left standing writes no row for the account.
///
/// An executed account gathers no new notification rows.
/// ´claim:deletion:an-executed-account-gathers-no-new-notifications´
#[sqlx::test(migrations = "../../migrations")]
async fn an_executed_account_gathers_no_new_notifications(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let kel = member(&rig, "kel").await;
    let sols = post(&rig, &sol, "The tide came in.").await;
    confirmed(&rig, &sol.token, &sol.email, false).await;
    pass_deadline(&rig, sol.id).await;
    assert_eq!(tick(&rig).await.executed, vec![sol.id]);

    comment(&rig, &kel, &sols, "Late, but here.").await;

    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM mirror_records r JOIN actors a ON a.realization_address = r.author
             WHERE a.id = $1 AND r.family = 'review'",
            kel.id
        )
        .await,
        1,
        "the comment landed"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM user_notifications WHERE user_id = $1",
            sol.id
        )
        .await,
        0
    );
}

/// A profile revision the account signed before the claim and that lands
/// after the execution lands reduced: no display row shows its words.
///
/// A profile revision landing after execution lands reduced.
/// ´claim:deletion:a-profile-revision-landing-after-execution-lands-reduced´
#[sqlx::test(migrations = "../../migrations")]
async fn a_profile_revision_landing_after_execution_lands_reduced(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let prepared = rig
        .gql(
            Some(&sol.token),
            PREPARE_PROFILE,
            json!({ "input": { "displayName": "Late Name" } }),
        )
        .await;
    no_errors(&prepared["prepareProfileUpdate"]);
    rig.sign_prepared(
        &sol.token,
        &sol.key,
        &prepared["prepareProfileUpdate"]["writes"],
    )
    .await;
    confirmed(&rig, &sol.token, &sol.email, false).await;
    pass_deadline(&rig, sol.id).await;
    let registrations = || async {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM mirror_records WHERE author = $1 AND family = 'registration'",
        )
        .bind(sol.key.address())
        .fetch_one(&rig.pool)
        .await
        .expect("mirror")
    };
    let before = registrations().await;

    tick(&rig).await;
    rig.close_and_ingest().await;

    assert_eq!(
        registrations().await,
        before + 1,
        "the revision landed after the execution"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM actor_profile_versions
             WHERE actor_id = $1 AND display_name = 'Late Name'",
            sol.id
        )
        .await,
        0,
        "no row shows the late name"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM act_payloads p JOIN mirror_records r ON r.record_id = p.act_id
             WHERE r.author = (SELECT realization_address FROM actors WHERE id = $1)
               AND p.payload_state <> 'reduced'",
            sol.id
        )
        .await,
        0,
        "the late record's carriage holds nothing"
    );
    let current = postgres_store::profile::current_profile(&rig.pool, sol.id)
        .await
        .expect("reads")
        .expect("profile");
    assert!(current.redaction_reason.is_some(), "{current:?}");
}

/// An avatar leaves the live store with the identity: its asset is held
/// once no live placement shows it, and its archive unit references it.
///
/// Execution holds the account's avatar.
/// ´claim:deletion:execution-holds-the-avatar´
#[sqlx::test(migrations = "../../migrations")]
async fn execution_holds_the_avatar(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let avatar = asset(&rig.pool, sol.id, 7, "1:1").await;
    landed_profile_update(&rig, &sol, json!({ "avatarMediaId": avatar })).await;
    confirmed(&rig, &sol.token, &sol.email, false).await;
    pass_deadline(&rig, sol.id).await;

    tick(&rig).await;

    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM media_attachments WHERE id = $1 AND held_at IS NOT NULL",
            avatar
        )
        .await,
        1,
        "the avatar is held"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM retention_archive_media WHERE media_id = $1",
            avatar
        )
        .await,
        1,
        "its archive unit references it"
    );
}

/// An applicant whose Registration landed (the husk path, design item 69)
/// executes like a member, and its carried acts go at execution, whatever
/// the content opt-in says (ruling PR-21). A vouch confirming after the
/// execution lands nothing (ruling PR-22): the account stays an applicant,
/// no path is booked, nothing is released — and the vouch's record stays
/// on the graph.
///
/// An executed applicant's carried acts are deleted and a late vouch never lands it.
/// ´claim:deletion:an-executed-applicant-never-lands´
#[sqlx::test(migrations = "../../migrations")]
async fn an_executed_applicant_never_lands(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let mira = member(&rig, "mira").await;
    let noa = registered_applicant(&rig, &mira, "noa").await;
    let vouch = noa.vouch;
    let carried = rig
        .gql(
            Some(&noa.token),
            PREPARE_STANCE,
            json!({ "input": { "target": mira.id, "pDirected": 0.3, "pInterest": 0.2 } }),
        )
        .await;
    no_errors(&carried["prepareStance"]);
    assert_eq!(
        carried["prepareStance"]["writes"][0]["carried"], true,
        "{carried}"
    );
    confirmed(&rig, &noa.token, &noa.email, false).await;
    pass_deadline(&rig, noa.id).await;

    let done = tick(&rig).await;
    assert_eq!(done.executed, vec![noa.id]);
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1 AND state = 'carried'",
            noa.id
        )
        .await,
        0,
        "the carried acts are deleted at execution"
    );

    rig.sign_staged(&mira.key, vouch).await;
    rig.close_and_ingest().await;
    let vouch_act: String = sqlx::query_scalar("SELECT act_id FROM staged_writes WHERE id = $1")
        .bind(vouch)
        .fetch_one(&rig.pool)
        .await
        .expect("vouch act");
    let on_graph: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM mirror_records WHERE record_id = $1")
            .bind(&vouch_act)
            .fetch_one(&rig.pool)
            .await
            .expect("mirror");
    assert_eq!(on_graph, 1, "the late vouch's record stands on the graph");
    let state: String =
        sqlx::query_scalar("SELECT account_state FROM user_credentials WHERE actor_id = $1")
            .bind(noa.id)
            .fetch_one(&rig.pool)
            .await
            .expect("state");
    assert_eq!(state, "applicant", "an executed account never lands");
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM auth_application_vouches v
             JOIN auth_applications ap ON ap.id = v.application_id
             WHERE ap.account_id = $1 AND (v.landed_at IS NOT NULL OR ap.landed_at IS NOT NULL)",
            noa.id
        )
        .await,
        0,
        "nothing is booked landed"
    );
    assert_eq!(
        auth_store::evaluate_landing(&rig.pool, noa.id, Family::Registration.as_str())
            .await
            .expect("evaluates"),
        auth_store::Landing::Deleted
    );
}

/// A decision taken on an executed applicant's application after the
/// execution writes it no row: the late vouch's taken signing does not
/// report APPLICATION_APPROVED, and a close does not report
/// APPLICATION_REJECTED.
///
/// No decision on an executed applicant's application writes it a notification row.
/// ´claim:deletion:an-executed-applicant-gathers-no-decision-rows´
#[sqlx::test(migrations = "../../migrations")]
async fn an_executed_applicant_gathers_no_decision_rows(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let mira = member(&rig, "mira").await;
    let noa = registered_applicant(&rig, &mira, "noa").await;
    confirmed(&rig, &noa.token, &noa.email, false).await;
    pass_deadline(&rig, noa.id).await;
    assert_eq!(tick(&rig).await.executed, vec![noa.id]);
    let own = "SELECT COUNT(*) FROM user_notifications WHERE user_id = $1";

    rig.sign_staged(&mira.key, noa.vouch).await;
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM staged_writes WHERE id = $1 AND state IN ('relaying', 'landed')",
            noa.vouch
        )
        .await,
        1,
        "the vouch's signing was taken"
    );
    assert_eq!(count(&rig, own, noa.id).await, 0, "no APPLICATION_APPROVED");

    let path = application_of(&rig, noa.id).await;
    sqlx::query("UPDATE auth_applications SET rejected_at = NOW() WHERE id = $1")
        .bind(path)
        .execute(&rig.pool)
        .await
        .expect("closes");
    let mut conn = rig.pool.acquire().await.expect("conn");
    let written = postgres_store::notifications::write_rejected(&mut conn, &[path])
        .await
        .expect("writes");
    drop(conn);
    assert_eq!(written, 0, "no APPLICATION_REJECTED");
    assert_eq!(count(&rig, own, noa.id).await, 0);
}

/// An executed member's queue reports nothing to it: an applicant on its
/// link becoming approvable afterwards writes no APPLICATION_APPROVABLE
/// row, and a landing on its vouch no INVITE_LANDED row.
///
/// No transition writes an executed approver a notification row.
/// ´claim:deletion:an-executed-approver-gathers-no-queue-rows´
#[sqlx::test(migrations = "../../migrations")]
async fn an_executed_approver_gathers_no_queue_rows(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let mira = member(&rig, "mira").await;
    let ivy = invited_applicant(&rig, &mira, "ivy").await;
    confirmed(&rig, &mira.token, &mira.email, false).await;
    pass_deadline(&rig, mira.id).await;
    assert_eq!(tick(&rig).await.executed, vec![mira.id]);
    let own = "SELECT COUNT(*) FROM user_notifications WHERE user_id = $1";

    let key = ActorKey::generate();
    onboarding::attach_actor_key(&rig.pool, ivy.id, key.public_key_bytes(), key.address())
        .await
        .expect("attaches");
    assert_eq!(
        count(&rig, own, mira.id).await,
        0,
        "no APPLICATION_APPROVABLE"
    );

    let path = application_of(&rig, ivy.id).await;
    let mut conn = rig.pool.acquire().await.expect("conn");
    let written =
        postgres_store::notifications::write_landed(&mut conn, path, mira.id, ivy.id, "record")
            .await
            .expect("writes");
    drop(conn);
    assert_eq!(written, 0, "no INVITE_LANDED");
    assert_eq!(count(&rig, own, mira.id).await, 0);
}

/// An applicant whose admission Registration landed, its vouch staged but
/// unsigned — the husk path's account.
struct Registered {
    id: Uuid,
    email: String,
    token: String,
    vouch: Uuid,
}

async fn registered_applicant(rig: &WireRig, inviter: &Member, handle: &str) -> Registered {
    let Invited { id, email, token } = invited_applicant(rig, inviter, handle).await;
    let key = ActorKey::generate();
    onboarding::attach_actor_key(&rig.pool, id, key.public_key_bytes(), key.address())
        .await
        .expect("attaches");
    let path = application_of(rig, id).await;
    let mut prepared = onboarding::approve_applicants(
        &rig.pool,
        &StandInBoundary(rig.standin.clone()),
        &OnboardingConfig::default(),
        &SigningRateLimit::UNLIMITED,
        inviter.id,
        &[Approval {
            application: path,
            p_d: 0.4,
            p_i: 0.2,
        }],
    )
    .await
    .unwrap_or_else(|e| panic!("approves: {e:?}"));
    let vouch = prepared.remove(0).id;
    let registration = staged::list_for_actor(&rig.pool, id)
        .await
        .expect("lists")
        .into_iter()
        .find(|w| {
            w.proposal.body.family == Family::Registration
                && w.proposal.body.asserted_parents.is_empty()
                && w.state != StagedState::Expired
        })
        .expect("a staged admission Registration");
    rig.sign_staged(&key, registration.id).await;
    rig.close_and_ingest().await;
    Registered {
        id,
        email,
        token,
        vouch,
    }
}

/// An applicant registered through the inviter's link with its address
/// verified — no key attached yet, so not approvable.
struct Invited {
    id: Uuid,
    email: String,
    token: String,
}

async fn invited_applicant(rig: &WireRig, inviter: &Member, handle: &str) -> Invited {
    let link: Uuid = rig
        .gql(
            Some(&inviter.token),
            "mutation($input: CreateInviteLinkInput!) {
               createInviteLink(input: $input) { inviteLink { id } userErrors { code } }
             }",
            json!({ "input": { "expiresAt": "2099-01-01T00:00:00Z", "singleUse": false }}),
        )
        .await["createInviteLink"]["inviteLink"]["id"]
        .as_str()
        .expect("link")
        .parse()
        .expect("uuid");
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
    Invited { id, email, token }
}

/// The account's first application.
async fn application_of(rig: &WireRig, account: Uuid) -> Uuid {
    sqlx::query_scalar(
        "SELECT id FROM auth_applications WHERE account_id = $1 ORDER BY created_at LIMIT 1",
    )
    .bind(account)
    .fetch_one(&rig.pool)
    .await
    .expect("path")
}

/// Seals a staged write and marks its approval sent with the device's
/// witness, as the relay does just before it calls the host — and nothing
/// more: the host never sees it, as after a crash right after the mark.
async fn seal_and_mark(rig: &WireRig, key: &ActorKey, staged_id: Uuid) {
    let boundary = StandInBoundary(rig.standin.clone());
    let write = staged::load(&rig.pool, staged_id).await.expect("loads");
    let pre = common::l1::proposal::PreSigned::sign(key, write.proposal.clone());
    let sealed =
        api::relay::submit_pre_signed(&boundary, &rig.pool, staged_id, PreSignedParts::from(&pre))
            .await
            .expect("seals");
    let host_key = rig.standin.host_public_key().await.expect("host key");
    let witness = pre.approve(key, &sealed, &host_key).expect("approves");
    staged::mark_approval_sent(
        &rig.pool,
        staged_id,
        &witness.approval_signature,
        api::relay::RESEND_FIRST_DELAY_SECS,
    )
    .await
    .expect("marks");
}

/// The owner's ruling (a) of 2026-12-11: an approval in doubt is re-sent
/// after its author's account was deleted. The execution reduces the
/// in-flight profile revision and post — their words leave the rows —
/// and keeps the stored approvals; the server's re-send reads only the act
/// identifier and those bytes, so the host takes both, and both land
/// reduced: no row shows the late name, the post reads removed by the
/// account, and every carriage row of theirs holds nothing.
///
/// An approval in doubt is re-sent after the author's account is deleted, and its act lands reduced.
/// ´claim:deletion:an-approval-in-doubt-is-re-sent-after-the-execution´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approval_in_doubt_is_resent_after_the_execution(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let profile = rig
        .gql(
            Some(&sol.token),
            PREPARE_PROFILE,
            json!({ "input": { "displayName": "Late Name" } }),
        )
        .await;
    no_errors(&profile["prepareProfileUpdate"]);
    let prepared = rig
        .gql(
            Some(&sol.token),
            PREPARE_POST,
            json!({ "input": {
                "title": "A title",
                "content": "Words in doubt.",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
            }}),
        )
        .await;
    no_errors(&prepared["preparePost"]);
    let node = prepared["preparePost"]["node"]
        .as_str()
        .expect("node")
        .to_string();
    let ids: Vec<Uuid> = profile["prepareProfileUpdate"]["writes"]
        .as_array()
        .expect("writes")
        .iter()
        .chain(
            prepared["preparePost"]["writes"]
                .as_array()
                .expect("writes"),
        )
        .map(|w| Uuid::parse_str(w["id"].as_str().expect("id")).expect("uuid"))
        .collect();
    for id in &ids {
        seal_and_mark(&rig, &sol.key, *id).await;
    }

    confirmed(&rig, &sol.token, &sol.email, true).await;
    pass_deadline(&rig, sol.id).await;
    assert_eq!(tick(&rig).await.executed, vec![sol.id]);
    let in_doubt = |sql: &'static str| {
        let ids = ids.clone();
        let pool = rig.pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(sql)
                .bind(&ids)
                .fetch_one(&pool)
                .await
                .expect("counts")
        }
    };
    assert_eq!(
        in_doubt(
            "SELECT COUNT(*) FROM staged_writes WHERE id = ANY($1)
               AND payload_reaped_at IS NOT NULL AND sent_approval_signature IS NOT NULL"
        )
        .await,
        ids.len() as i64,
        "the execution reduced the acts and kept their stored approvals"
    );

    sqlx::query("UPDATE staged_writes SET approval_resend_at = NOW() WHERE id = ANY($1)")
        .bind(&ids)
        .execute(&rig.pool)
        .await
        .expect("the back-off runs out");
    let pass = api::relay::resend_approvals(&StandInBoundary(rig.standin.clone()), &rig.pool).await;
    assert!(pass.errors.is_empty(), "{pass:?}");
    assert_eq!(pass.accepted.len(), ids.len(), "{pass:?}");
    rig.close_and_ingest().await;

    assert_eq!(
        in_doubt(
            "SELECT COUNT(*) FROM staged_writes WHERE id = ANY($1)
               AND state = 'landed' AND sent_approval_signature IS NULL"
        )
        .await,
        ids.len() as i64,
        "both landed, and the landing pass deleted the bytes"
    );
    assert_eq!(
        in_doubt(
            "SELECT COUNT(*) FROM act_payloads p JOIN staged_writes s ON s.act_id = p.act_id
             WHERE s.id = ANY($1) AND p.payload_state <> 'reduced'"
        )
        .await,
        0,
        "their carriage holds nothing"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM actor_profile_versions
             WHERE actor_id = $1 AND display_name = 'Late Name'",
            sol.id
        )
        .await,
        0,
        "no row shows the late name"
    );
    let read = rig.gql(None, READ_POST, json!({ "id": node })).await["post"].clone();
    assert!(read["content"]["value"].is_null(), "{read}");
    assert_eq!(read["removal"]["by"], "ACCOUNT", "{read}");
}

/// The same approvals in doubt when the account is deleted WITHOUT
/// "Also remove what I posted": the execution reduces only the identity
/// level, so the in-flight profile revision is reduced and the in-flight
/// post keeps its words. Both stored approvals are kept and re-sent, both
/// land, no row shows the late name, and the post reads with its content
/// and no removal mark — the content level stays as the person left it
/// (erasure.md §5, step 4).
///
/// Deleted without its content, an approval in doubt is re-sent: the profile revision lands reduced, the post lands with its words.
/// ´claim:deletion:without-content-an-approval-in-doubt-lands-its-post-whole´
#[sqlx::test(migrations = "../../migrations")]
async fn without_content_an_approval_in_doubt_lands_its_post_whole(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let profile = rig
        .gql(
            Some(&sol.token),
            PREPARE_PROFILE,
            json!({ "input": { "displayName": "Late Name" } }),
        )
        .await;
    no_errors(&profile["prepareProfileUpdate"]);
    let prepared = rig
        .gql(
            Some(&sol.token),
            PREPARE_POST,
            json!({ "input": {
                "title": "A title",
                "content": "Words in doubt.",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
            }}),
        )
        .await;
    no_errors(&prepared["preparePost"]);
    let node = prepared["preparePost"]["node"]
        .as_str()
        .expect("node")
        .to_string();
    let write_ids = |payload: &Value| -> Vec<Uuid> {
        payload["writes"]
            .as_array()
            .expect("writes")
            .iter()
            .map(|w| Uuid::parse_str(w["id"].as_str().expect("id")).expect("uuid"))
            .collect()
    };
    let profile_ids = write_ids(&profile["prepareProfileUpdate"]);
    let post_ids = write_ids(&prepared["preparePost"]);
    let ids: Vec<Uuid> = profile_ids.iter().chain(&post_ids).copied().collect();
    for id in &ids {
        seal_and_mark(&rig, &sol.key, *id).await;
    }

    confirmed(&rig, &sol.token, &sol.email, false).await;
    pass_deadline(&rig, sol.id).await;
    assert_eq!(tick(&rig).await.executed, vec![sol.id]);
    let counted = |sql: &'static str, ids: Vec<Uuid>| {
        let pool = rig.pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(sql)
                .bind(&ids)
                .fetch_one(&pool)
                .await
                .expect("counts")
        }
    };
    let reaped_and_kept = "SELECT COUNT(*) FROM staged_writes WHERE id = ANY($1)
           AND payload_reaped_at IS NOT NULL AND sent_approval_signature IS NOT NULL";
    let whole_and_kept = "SELECT COUNT(*) FROM staged_writes WHERE id = ANY($1)
           AND payload_reaped_at IS NULL AND sent_approval_signature IS NOT NULL";
    assert_eq!(
        counted(reaped_and_kept, profile_ids.clone()).await,
        profile_ids.len() as i64,
        "the identity level reduced the profile revision and kept its approval"
    );
    assert_eq!(
        counted(whole_and_kept, post_ids.clone()).await,
        post_ids.len() as i64,
        "the post, outside the identity level, kept its words and its approval"
    );

    sqlx::query("UPDATE staged_writes SET approval_resend_at = NOW() WHERE id = ANY($1)")
        .bind(&ids)
        .execute(&rig.pool)
        .await
        .expect("the back-off runs out");
    let pass = api::relay::resend_approvals(&StandInBoundary(rig.standin.clone()), &rig.pool).await;
    assert!(pass.errors.is_empty(), "{pass:?}");
    assert_eq!(pass.accepted.len(), ids.len(), "{pass:?}");
    rig.close_and_ingest().await;

    assert_eq!(
        counted(
            "SELECT COUNT(*) FROM staged_writes WHERE id = ANY($1)
               AND state = 'landed' AND sent_approval_signature IS NULL",
            ids.clone()
        )
        .await,
        ids.len() as i64,
        "both landed, and the landing pass deleted the bytes"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM actor_profile_versions
             WHERE actor_id = $1 AND display_name = 'Late Name'",
            sol.id
        )
        .await,
        0,
        "no row shows the late name"
    );
    let read = rig.gql(None, READ_POST, json!({ "id": node })).await["post"].clone();
    assert_eq!(read["content"]["value"], "Words in doubt.", "{read}");
    assert!(read["removal"].is_null(), "{read}");
}

/// The profile read of an account, as any reader makes it.
const READ_ACCOUNT: &str = "query($id: UUID!) { user(id: $id) {
    createdAt updatedAt displayName { status } removal { at by }
} }";

/// The account read by a guest: the mark is public.
async fn read_account(rig: &WireRig, id: Uuid) -> Value {
    let read = rig.gql(None, READ_ACCOUNT, json!({ "id": id })).await["user"].clone();
    assert!(read.is_object(), "the account resolves");
    read
}

fn instant(value: &Value) -> DateTime<Utc> {
    value
        .as_str()
        .unwrap_or_else(|| panic!("no instant: {value}"))
        .parse()
        .expect("an instant")
}

/// The instant of the tombstone the close appended — the account's newest
/// version row.
async fn tombstone_instant(rig: &WireRig, id: Uuid) -> DateTime<Utc> {
    sqlx::query_scalar(
        "SELECT created_at FROM actor_profile_versions WHERE actor_id = $1
         ORDER BY version_id DESC LIMIT 1",
    )
    .bind(id)
    .fetch_one(&rig.pool)
    .await
    .expect("tombstone")
}

/// The mark an executed account wears says the person whose account it was
/// deleted it, and when: the tombstone's instant, whatever the deletion
/// took. The rows read here are the ones every execution writes, so an
/// account deleted before the mark was served reads the same.
///
/// A deleted account says who deleted it and when.
/// ´claim:deletion:a-deleted-account-says-who-and-when´
#[sqlx::test(migrations = "../../migrations")]
async fn a_deleted_account_says_who_deleted_it_and_when(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    for (handle, include_content) in [("sol", false), ("kel", true)] {
        let m = executed_member(&rig, handle, include_content).await;
        assert_eq!(tick(&rig).await.executed, vec![m.id]);

        let read = read_account(&rig, m.id).await;
        assert_eq!(read["displayName"]["status"], "REDACTED", "{read}");
        assert_eq!(read["removal"]["by"], "HOLDER", "{read}");
        assert_eq!(
            instant(&read["removal"]["at"]),
            tombstone_instant(&rig, m.id).await,
            "{read}"
        );
    }
}

/// Nothing is marked while the account stands: before a request, with one
/// open, and through a confirmed deletion's grace.
///
/// An account that stands wears no removal mark.
/// ´claim:deletion:a-standing-account-wears-no-mark´
#[sqlx::test(migrations = "../../migrations")]
async fn a_standing_account_wears_no_removal_mark(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    assert_eq!(read_account(&rig, sol.id).await["removal"], Value::Null);

    let requested = rig
        .gql(
            Some(&sol.token),
            REQUEST,
            json!({ "input": { "includeContent": false } }),
        )
        .await;
    no_errors(&requested["requestAccountDeletion"]);
    assert_eq!(read_account(&rig, sol.id).await["removal"], Value::Null);

    confirmed(&rig, &sol.token, &sol.email, false).await;
    assert_eq!(read_account(&rig, sol.id).await["removal"], Value::Null);
}

/// An execution that stopped between its claim and its close has blanked
/// rows that carry the deletion's reason and still the instants they were
/// authored at. No mark is read off them: it is there once the close is.
///
/// An unfinished execution serves no removal mark.
/// ´claim:deletion:an-unfinished-execution-serves-no-mark´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unfinished_execution_serves_no_removal_mark(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = executed_member(&rig, "sol", false).await;
    store::claim(&rig.pool, sol.id)
        .await
        .expect("claims")
        .expect("due");
    let acts = store::registration_acts(&rig.pool, sol.id, &sol.key.address())
        .await
        .expect("acts");
    let mut blanked = 0;
    for act in &acts {
        let mut tx = rig.pool.begin().await.expect("begin");
        blanked += store::blank_profile_rows(&mut tx, sol.id, &act.rows, "user-account-deletion")
            .await
            .expect("blanks");
        tx.commit().await.expect("commit");
    }
    assert!(blanked >= 1, "a row carries the reason already");
    assert_eq!(read_account(&rig, sol.id).await["removal"], Value::Null);

    assert_eq!(tick(&rig).await.resumed, vec![sol.id]);
    let read = read_account(&rig, sol.id).await;
    assert_eq!(read["removal"]["by"], "HOLDER", "{read}");
    assert_eq!(
        instant(&read["removal"]["at"]),
        tombstone_instant(&rig, sol.id).await
    );
}

/// A profile update still in flight at the claim keeps its blanked row,
/// pending and so the current version, with its own authoring instant,
/// until its record lands. The mark says the deletion's instant before
/// that landing and after it.
///
/// An update in flight at the deletion never dates the mark.
/// ´claim:deletion:an-update-in-flight-never-dates-the-mark´
#[sqlx::test(migrations = "../../migrations")]
async fn an_update_in_flight_never_dates_the_removal_mark(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let prepared = rig
        .gql(
            Some(&sol.token),
            PREPARE_PROFILE,
            json!({ "input": { "displayName": "Late Name" } }),
        )
        .await;
    no_errors(&prepared["prepareProfileUpdate"]);
    rig.sign_prepared(
        &sol.token,
        &sol.key,
        &prepared["prepareProfileUpdate"]["writes"],
    )
    .await;
    confirmed(&rig, &sol.token, &sol.email, false).await;
    pass_deadline(&rig, sol.id).await;
    tick(&rig).await;
    let deleted_at = tombstone_instant(&rig, sol.id).await;
    let current = postgres_store::profile::current_profile(&rig.pool, sol.id)
        .await
        .expect("reads")
        .expect("profile");
    assert!(
        current.pending && current.created_at < deleted_at,
        "the update in flight is the current version: {current:?}"
    );
    let before = read_account(&rig, sol.id).await;
    assert_eq!(instant(&before["removal"]["at"]), deleted_at, "{before}");

    rig.close_and_ingest().await;
    let after = read_account(&rig, sol.id).await;
    assert_eq!(after["removal"], before["removal"]);
}

/// A tombstone whose reason names no account deletion says nothing about
/// who deleted the account, and neither does a redacted account without a
/// tombstone: both read null, never a guess.
///
/// An account whose deletion nothing records reads no mark.
/// ´claim:deletion:an-unrecorded-deletion-is-never-guessed´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unrecorded_deletion_is_never_guessed(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = executed_member(&rig, "sol", false).await;
    tick(&rig).await;
    assert_eq!(
        read_account(&rig, sol.id).await["removal"]["by"],
        "HOLDER",
        "the mark stands before its row is changed"
    );
    let newest = "version_id = (SELECT MAX(version_id) FROM actor_profile_versions
                                WHERE actor_id = $1)";

    sqlx::query(&format!(
        "UPDATE actor_profile_versions SET redaction_reason = 'policy' WHERE {newest}"
    ))
    .bind(sol.id)
    .execute(&rig.pool)
    .await
    .expect("another reason");
    let read = read_account(&rig, sol.id).await;
    assert_eq!(read["removal"], Value::Null, "{read}");
    assert_eq!(read["displayName"]["status"], "REDACTED", "{read}");

    sqlx::query(&format!(
        "DELETE FROM actor_profile_versions WHERE {newest}"
    ))
    .bind(sol.id)
    .execute(&rig.pool)
    .await
    .expect("no tombstone");
    let read = read_account(&rig, sol.id).await;
    assert_eq!(read["removal"], Value::Null, "{read}");
    assert_eq!(read["displayName"]["status"], "REDACTED", "{read}");
}

/// A deletion is no edit: `updatedAt` keeps the last profile update's
/// instant, and never reads as the deletion's.
///
/// An account's deletion never moves its updatedAt.
/// ´claim:deletion:updated-at-never-moves´
#[sqlx::test(migrations = "../../migrations")]
async fn a_deletion_never_moves_an_accounts_updated_at(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = executed_member(&rig, "sol", false).await;
    let before = read_account(&rig, sol.id).await;
    assert_ne!(
        before["updatedAt"], before["createdAt"],
        "the profile update moved it"
    );

    tick(&rig).await;
    let after = read_account(&rig, sol.id).await;
    assert_eq!(after["displayName"]["status"], "REDACTED", "{after}");
    assert_eq!(after["updatedAt"], before["updatedAt"]);
}

/// Every reason a tombstone can carry, and what a reader is told for it:
/// the person's own acts read as theirs, a deletion CoGra carried out
/// reads PLATFORM, and a reason this server does not know reads
/// MODERATION on content and nothing at all on an account.
///
/// Both platform reasons read PLATFORM on content and on the account, and no other reason does.
/// ´claim:deletion:a-reason-names-its-agent´
#[sqlx::test(migrations = "../../migrations")]
async fn a_removal_reason_names_its_agent(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    let own_comment = comment(&rig, &sol, &node, "And went out.").await;
    confirmed(&rig, &sol.token, &sol.email, true).await;
    pass_deadline(&rig, sol.id).await;
    tick(&rig).await;

    for (reason, by, account) in [
        ("user-account-deletion", "ACCOUNT", json!("HOLDER")),
        ("platform-rules", "PLATFORM", json!("PLATFORM")),
        ("platform-legal", "PLATFORM", json!("PLATFORM")),
        ("user-content-removal", "AUTHOR", Value::Null),
        ("policy", "MODERATION", Value::Null),
    ] {
        for table in [
            "post_versions",
            "comment_versions",
            "actor_profile_versions",
        ] {
            let relabelled = sqlx::query(&format!(
                "UPDATE {table} SET redaction_reason = $1 WHERE redaction_reason IS NOT NULL"
            ))
            .bind(reason)
            .execute(&rig.pool)
            .await
            .expect("relabels")
            .rows_affected();
            assert!(relabelled >= 1, "{table} has a tombstone");
        }
        let post = rig.gql(None, READ_POST, json!({ "id": node })).await["post"].clone();
        assert_eq!(post["removal"]["by"], by, "{reason}: {post}");
        let comment = rig
            .gql(None, READ_COMMENT, json!({ "id": own_comment }))
            .await["comment"]
            .clone();
        assert_eq!(comment["removal"]["by"], by, "{reason}: {comment}");
        let read = read_account(&rig, sol.id).await;
        assert_eq!(read["removal"]["by"], account, "{reason}: {read}");
    }
}

async fn freeze_with(rig: &WireRig, user: Uuid, act: freeze::Act) {
    let outcome = freeze::apply(&rig.pool, user, act).await.expect("applies");
    assert!(
        matches!(outcome, freeze::Outcome::Changed { .. }),
        "{outcome:?}"
    );
}

/// CoGra's own deletion of an account that may be deleted: its claim.
async fn claimed_by_cogra(rig: &WireRig, user: Uuid, cause: PlatformCause) -> store::Execution {
    freeze_with(rig, user, freeze::Act::Freeze).await;
    store::claim_for_platform(&rig.pool, user, cause)
        .await
        .expect("asks")
        .unwrap_or_else(|refusal| panic!("refused: {refusal:?}"))
}

/// Everything about the account a refused deletion must leave as it was.
async fn standing_state(rig: &WireRig, user: Uuid) -> Value {
    sqlx::query_scalar(
        "SELECT jsonb_build_object(
            'handle', (SELECT handle FROM actors WHERE id = $1),
            'credentials', (SELECT to_jsonb(c) FROM user_credentials c WHERE actor_id = $1),
            'deletions', (SELECT jsonb_agg(to_jsonb(d) ORDER BY requested_at)
                          FROM auth_account_deletions d WHERE user_id = $1),
            'freezes', (SELECT jsonb_agg(to_jsonb(f) ORDER BY began_at)
                        FROM auth_account_freezes f WHERE user_id = $1),
            'sessions', (SELECT COUNT(*) FROM auth_refresh_tokens
                         WHERE user_id = $1 AND revoked_at IS NULL))",
    )
    .bind(user)
    .fetch_one(&rig.pool)
    .await
    .expect("state")
}

/// The reasons an account's deletion wrote, on every row that keeps one:
/// its profile, its posts and comments, and its archive units.
async fn reasons_of(rig: &WireRig, user: Uuid) -> Vec<String> {
    sqlx::query_scalar(
        "SELECT DISTINCT reason FROM (
            SELECT redaction_reason AS reason FROM actor_profile_versions WHERE actor_id = $1
            UNION ALL
            SELECT v.redaction_reason FROM post_versions v
              JOIN posts p ON p.id = v.post_id WHERE p.author_id = $1
            UNION ALL
            SELECT v.redaction_reason FROM comment_versions v
              JOIN comments c ON c.id = v.comment_id WHERE c.author_id = $1
            UNION ALL
            SELECT r.redaction_reason FROM retention_archive r WHERE r.original_id IN (
              SELECT m.record_id FROM mirror_records m
              JOIN actors a ON a.realization_address = m.author WHERE a.id = $1)
         ) rows ORDER BY reason",
    )
    .bind(user)
    .fetch_all(&rig.pool)
    .await
    .expect("reasons")
}

/// The whole of a deleted account as any reader gets it, with the values
/// that are the account's own (its ids and its instants) taken out: what
/// is left can only differ by what the deletion was.
async fn public_answers(rig: &WireRig, m: &Member, node: &str, own_comment: &str) -> String {
    const EVERYTHING: &str = "query($user: UUID!, $post: UUID!, $comment: UUID!) {
        user(id: $user) { handle createdAt updatedAt removal { at by }
            displayName { value status } }
        post(id: $post) { createdAt updatedAt title { value status } content { value status }
            removal { at by } author { removal { at by } } }
        comment(id: $comment) { createdAt updatedAt content { value status } removal { at by } }
    }";
    let read = rig
        .gql(
            None,
            EVERYTHING,
            json!({ "user": m.id, "post": node, "comment": own_comment }),
        )
        .await;
    for removal in [
        &read["user"]["removal"],
        &read["post"]["removal"],
        &read["comment"]["removal"],
    ] {
        assert_eq!(removal["by"], "PLATFORM", "{read}");
    }
    assert_eq!(
        instant(&read["user"]["removal"]["at"]),
        tombstone_instant(rig, m.id).await
    );
    for edited in ["user", "post", "comment"] {
        assert!(
            instant(&read[edited]["updatedAt"]) < instant(&read[edited]["removal"]["at"]),
            "{read}"
        );
    }
    let mut read = read;
    without_instants(&mut read);
    read.to_string().replace(&m.id.to_string(), "<account>")
}

fn without_instants(value: &mut Value) {
    match value {
        Value::Object(fields) => {
            for (name, field) in fields {
                if name == "at" || name.ends_with("At") {
                    *field = json!("<instant>");
                } else {
                    without_instants(field);
                }
            }
        }
        Value::Array(items) => items.iter_mut().for_each(without_instants),
        _ => {}
    }
}

/// A deletion by CoGra takes the name, the words, the posts and the
/// comments, whichever cause it had. The store keeps the cause on every
/// row and names CoGra as the one who removed; a reader is told CoGra did
/// it, and gets the same answer for both causes, field for field.
///
/// The cause of a deletion by CoGra is kept in the store and told by no answer of the API.
/// ´claim:deletion:the-platforms-cause-is-recorded-and-never-served´
#[sqlx::test(migrations = "../../migrations")]
async fn the_platforms_cause_is_recorded_and_never_served(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let mut answers = Vec::new();
    for (handle, cause) in [("sol", PlatformCause::Rules), ("kel", PlatformCause::Legal)] {
        let m = member(&rig, handle).await;
        let node = post(&rig, &m, "The tide came in.").await;
        let own_comment = comment(&rig, &m, &node, "And went out.").await;
        let records = mirrored_by(&rig, &m.key.address()).await;
        let claim = claimed_by_cogra(&rig, m.id, cause).await;
        assert_eq!((claim.cause, claim.include_content), (Some(cause), true));
        let me = rig.gql_raw(Some(&m.token), ME, json!({})).await;
        assert!(me["data"]["me"].is_null(), "no way back in: {me}");

        assert_eq!(tick(&rig).await.resumed, vec![m.id]);

        assert_eq!(mirrored_by(&rig, &m.key.address()).await, records);
        assert_eq!(reasons_of(&rig, m.id).await, [cause.removal_reason()]);
        let by_whom: Vec<String> = sqlx::query_scalar(
            "SELECT DISTINCT redacted_by FROM retention_archive WHERE redaction_reason = $1",
        )
        .bind(cause.removal_reason())
        .fetch_all(&rig.pool)
        .await
        .expect("archive");
        assert_eq!(by_whom, ["cogra"]);
        let kept = store::executed(&rig.pool, m.id)
            .await
            .expect("reads")
            .expect("executed");
        assert_eq!((kept.cause, kept.finished), (Some(cause), true));
        answers.push(public_answers(&rig, &m, &node, &own_comment).await);
    }
    assert_eq!(answers[0], answers[1], "rules and legal read alike");
}

/// The guard beside the answers: the two marks carry an instant and an
/// agent and nothing else, and no type of the schema speaks of a cause of
/// removal, so that serving one is a decision and never a slip.
///
/// No field of a removal mark carries the cause.
/// ´claim:deletion:no-removal-field-carries-the-cause´
#[sqlx::test(migrations = "../../migrations")]
async fn no_removal_field_carries_the_cause(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let schema = rig
        .gql(
            None,
            "query { removal: __type(name: \"Removal\") { fields { name } }
                     account: __type(name: \"AccountRemoval\") { fields { name } }
                     agent: __type(name: \"RemovalAgent\") { enumValues { name } }
                     holder: __type(name: \"AccountRemovalAgent\") { enumValues { name } } }",
            json!({}),
        )
        .await;
    let names = |list: &Value| -> Vec<String> {
        list.as_array()
            .expect("a list")
            .iter()
            .map(|v| v["name"].as_str().expect("a name").to_string())
            .collect()
    };
    assert_eq!(names(&schema["removal"]["fields"]), ["at", "by"]);
    assert_eq!(names(&schema["account"]["fields"]), ["at", "by"]);
    assert_eq!(
        names(&schema["agent"]["enumValues"]),
        ["AUTHOR", "ACCOUNT", "PLATFORM", "MODERATION"]
    );
    assert_eq!(
        names(&schema["holder"]["enumValues"]),
        ["HOLDER", "PLATFORM"]
    );
}

/// A post its author removed before the deletion keeps the mark it had:
/// CoGra did not remove it, and its instant is not the deletion's.
///
/// A piece its author removed earlier keeps the author's mark through a deletion by CoGra.
/// ´claim:deletion:an-earlier-removal-keeps-its-own-mark´
#[sqlx::test(migrations = "../../migrations")]
async fn an_earlier_removal_keeps_its_own_mark(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    let record: String = sqlx::query_scalar(
        "SELECT record_id FROM mirror_records WHERE author = $1 AND family = 'publish'",
    )
    .bind(sol.key.address())
    .fetch_one(&rig.pool)
    .await
    .expect("record");
    api::removal::remove_content(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
        sol.id,
        &record,
        true,
    )
    .await
    .expect("removes");
    let before = rig.gql(None, READ_POST, json!({ "id": node })).await["post"].clone();
    assert_eq!(before["removal"]["by"], "AUTHOR", "{before}");

    claimed_by_cogra(&rig, sol.id, PlatformCause::Rules).await;
    assert_eq!(tick(&rig).await.resumed, vec![sol.id]);

    let after = rig.gql(None, READ_POST, json!({ "id": node })).await["post"].clone();
    assert_eq!(after, before);
    let account = read_account(&rig, sol.id).await;
    assert_eq!(account["removal"]["by"], "PLATFORM", "{account}");
}

/// The claim commits before anything is redacted, so the run that finishes
/// it is always another one, and it may be the second to try: it reads the
/// cause off the row and writes it on everything that was left.
///
/// A deletion by CoGra interrupted part-way is finished under the cause it was claimed with.
/// ´claim:deletion:an-interrupted-platform-deletion-keeps-its-cause´
#[sqlx::test(migrations = "../../migrations")]
async fn an_interrupted_platform_deletion_keeps_its_cause(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    post(&rig, &sol, "The tide came in.").await;
    let claim = claimed_by_cogra(&rig, sol.id, PlatformCause::Legal).await;
    assert_eq!(
        store::incomplete(&rig.pool).await.expect("reads"),
        vec![claim.clone()]
    );
    let acts = store::registration_acts(&rig.pool, sol.id, &sol.key.address())
        .await
        .expect("acts");
    api::redaction::redact_act(
        &rig.pool,
        &api::redaction::Redaction {
            actor_id: sol.id,
            act_id: &acts[0].act_id,
            reason: claim.reason(),
            redacted_by: &claim.redacted_by(),
        },
    )
    .await
    .expect("one act redacted, then the executor stops");
    assert_eq!(read_account(&rig, sol.id).await["removal"], Value::Null);

    assert_eq!(tick(&rig).await.resumed, vec![sol.id]);
    assert_eq!(reasons_of(&rig, sol.id).await, ["platform-legal"]);
    assert_eq!(tick(&rig).await, Tick::default());
}

/// A held key, as the bootstrap stores the Genesis Moderator's.
async fn hold_key(rig: &WireRig, user: Uuid) {
    sqlx::query("INSERT INTO system_actor_keys (actor_id, signing_seed) VALUES ($1, $2)")
        .bind(user)
        .bind(vec![7u8; 32])
        .execute(&rig.pool)
        .await
        .expect("key");
}

/// An applicant whose approval is staged; `sent` marks it as the relay
/// does before the call to Layer 1.
async fn approved_applicant(rig: &WireRig, inviter: &Member, handle: &str, sent: bool) -> Uuid {
    let id = invited_applicant(rig, inviter, handle).await.id;
    if sent {
        let key = ActorKey::generate();
        onboarding::attach_actor_key(&rig.pool, id, key.public_key_bytes(), key.address())
            .await
            .expect("attaches");
        onboarding::approve_applicants(
            &rig.pool,
            &StandInBoundary(rig.standin.clone()),
            &OnboardingConfig::default(),
            &SigningRateLimit::UNLIMITED,
            inviter.id,
            &[Approval {
                application: application_of(rig, id).await,
                p_d: 0.4,
                p_i: 0.2,
            }],
        )
        .await
        .unwrap_or_else(|e| panic!("approves: {e:?}"));
        let marked =
            sqlx::query("UPDATE staged_writes SET approval_sends_open = 1 WHERE actor_id = $1")
                .bind(id)
                .execute(&rig.pool)
                .await
                .expect("marks")
                .rows_affected();
        assert!(marked >= 1, "the Registration is staged");
    }
    id
}

/// Every account CoGra may not delete, each in the state that forbids it.
/// The refusal names that state, both when the operator asks first and at
/// the claim itself, and the account is left as it was.
///
/// A deletion by CoGra is refused, with nothing written, on every account that is not a frozen member's free to be deleted.
/// ´claim:deletion:a-platform-deletion-refuses-and-writes-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_platform_deletion_refuses_and_writes_nothing(pool: PgPool) {
    use store::PlatformRefusal as Refusal;
    let rig = WireRig::unlimited(pool);
    type Expected = fn(&Refusal) -> bool;
    let mut cases: Vec<(&str, Uuid, Expected)> = Vec::new();

    cases.push(("unknown", Uuid::new_v4(), |r| *r == Refusal::NoAccount));

    let system = Uuid::new_v4();
    let mut conn = rig.pool.acquire().await.expect("conn");
    postgres_store::genesis::insert_actor(
        &mut conn,
        system,
        "system",
        "caretaker",
        &[9u8; 32],
        "address-caretaker",
    )
    .await
    .expect("actor");
    drop(conn);
    cases.push(("a system actor", system, |r| *r == Refusal::NotAMember));

    let (genesis, _) = rig.seed_member("first", "first@example.com").await;
    hold_key(&rig, genesis).await;
    freeze_with(&rig, genesis, freeze::Act::Freeze).await;
    cases.push(("the genesis moderator", genesis, |r| {
        *r == Refusal::NotAMember
    }));

    let sol = member(&rig, "sol").await;
    cases.push(("not frozen", sol.id, |r| *r == Refusal::NotFrozen));

    let held = member(&rig, "held").await;
    freeze_with(&rig, held.id, freeze::Act::Hold).await;
    cases.push((
        "a legal hold",
        held.id,
        |r| matches!(r, Refusal::Held(f) if f.kind == freeze::FreezeKind::Hold),
    ));

    let leaving = member(&rig, "leaving").await;
    confirmed(&rig, &leaving.token, &leaving.email, false).await;
    freeze_with(&rig, leaving.id, freeze::Act::Freeze).await;
    cases.push((
        "the holder's own in grace",
        leaving.id,
        |r| matches!(r, Refusal::HolderConfirmed { due } if *due > Utc::now()),
    ));

    let gone = executed_member(&rig, "gone", false).await;
    tick(&rig).await;
    cases.push((
        "deleted by its holder",
        gone.id,
        |r| matches!(r, Refusal::Executed(e) if e.cause.is_none() && e.finished),
    ));

    let applicant = approved_applicant(&rig, &sol, "fresh", false).await;
    freeze_with(&rig, applicant, freeze::Act::Freeze).await;
    cases.push(("an applicant with nothing sent", applicant, |r| {
        *r == Refusal::NothingPublic
    }));

    let sent = approved_applicant(&rig, &sol, "sent", true).await;
    freeze_with(&rig, sent, freeze::Act::Freeze).await;
    cases.push(("an applicant on the way", sent, |r| *r == Refusal::InFlight));

    let running = member(&rig, "running").await;
    claimed_by_cogra(&rig, running.id, PlatformCause::Rules).await;
    cases.push(("CoGra's own, running", running.id, |r| {
        matches!(r, Refusal::Executed(e)
            if e.cause == Some(PlatformCause::Rules) && !e.finished)
    }));

    for (state, user, expected) in cases {
        let before = standing_state(&rig, user).await;
        let asked = store::platform_refusal(&rig.pool, user)
            .await
            .expect("asks");
        assert!(asked.as_ref().is_some_and(expected), "{state}: {asked:?}");
        let refused = store::claim_for_platform(&rig.pool, user, PlatformCause::Legal)
            .await
            .expect("asks");
        assert_eq!(refused, Err(asked.expect("a refusal")), "{state}");
        assert_eq!(standing_state(&rig, user).await, before, "{state}");
    }
}

/// A hold and a deletion take the same lock. A hold being written while
/// the operator's deletion arrives makes the deletion wait, and the
/// deletion then finds the hold.
///
/// A deletion by CoGra that waits behind a legal hold is refused by it.
/// ´claim:deletion:a-hold-first-refuses-the-platforms-claim´
#[sqlx::test(migrations = "../../migrations")]
async fn a_hold_first_refuses_the_platforms_claim(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    freeze_with(&rig, sol.id, freeze::Act::Freeze).await;

    let mut holding = rig.pool.begin().await.expect("begin");
    assert!(
        auth_store::lock_account(&mut holding, sol.id)
            .await
            .expect("locks")
    );
    let pool = rig.pool.clone();
    let user = sol.id;
    let claim =
        tokio::spawn(
            async move { store::claim_for_platform(&pool, user, PlatformCause::Rules).await },
        );
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    assert!(!claim.is_finished(), "the claim waits for the account lock");
    sqlx::query("UPDATE auth_account_freezes SET kind = 'hold' WHERE user_id = $1")
        .bind(sol.id)
        .execute(&mut *holding)
        .await
        .expect("holds");
    holding.commit().await.expect("commits");

    let refused = claim.await.expect("joins").expect("asks");
    assert!(
        matches!(refused, Err(store::PlatformRefusal::Held(_))),
        "{refused:?}"
    );
    assert_eq!(handle_of(&rig, sol.id).await, "sol");
}

/// A request the holder made and never confirmed stands in nobody's way:
/// it ends with the claim, and its mailed link is dead like any other.
///
/// A deletion by CoGra ends the holder's unconfirmed request and its link.
/// ´claim:deletion:a-platform-deletion-ends-an-unconfirmed-request´
#[sqlx::test(migrations = "../../migrations")]
async fn a_platform_deletion_ends_an_unconfirmed_request(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let requested = rig
        .gql(
            Some(&sol.token),
            REQUEST,
            json!({ "input": { "includeContent": false } }),
        )
        .await;
    no_errors(&requested["requestAccountDeletion"]);
    let link = rig.mailer.latest_token_for(&sol.email);

    claimed_by_cogra(&rig, sol.id, PlatformCause::Rules).await;
    let ended = "SELECT COUNT(*) FROM auth_account_deletions
                 WHERE user_id = $1 AND superseded_at IS NOT NULL AND executed_at IS NULL";
    assert_eq!(count(&rig, ended, sol.id).await, 1);
    for _ in 0..2 {
        let dead = confirm(&rig, &link).await;
        assert_eq!(
            dead["confirmAccountDeletion"]["userErrors"][0]["code"], "DELETION_TOKEN_INVALID",
            "{dead}"
        );
        tick(&rig).await;
    }
    assert_eq!(
        read_account(&rig, sol.id).await["removal"]["by"],
        "PLATFORM"
    );
}

/// Runs the operator's command on the pool's database with `typed` on its
/// standard input: whether it succeeded, and everything it printed. A
/// command that refuses exits without reading, so a failed write is none.
async fn operate(pool: &PgPool, args: &[&str], typed: &str) -> (bool, String) {
    use sqlx::ConnectOptions;
    use std::process::Stdio;
    use tokio::io::AsyncWriteExt;
    let mut child = tokio::process::Command::new(env!("CARGO_BIN_EXE_account"))
        .args(args)
        .env(
            "DATABASE_URL",
            pool.connect_options().to_url_lossy().as_str(),
        )
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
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
    (ran.status.success(), said)
}

/// The deletion as the operator runs it. Before it asks, it says what will
/// happen, that it cannot be undone, and that the address is lost with it.
/// The question names the account. Only the account's own handle, typed in
/// full, goes on: an empty line, a part of it or another's leaves every row
/// as it was, and so does an input that ends before any answer, which is
/// not called a wrong handle. Asked again it changes nothing, and `show`
/// tells the cause and the moment; once it is finished only the id still
/// finds the account.
///
/// The deletion command deletes only once the full handle is typed, repeats harmlessly, and prints no address.
/// ´claim:deletion:the-command-asks-for-the-full-handle´
#[sqlx::test(migrations = "../../migrations")]
async fn the_deletion_command_asks_for_the_full_handle(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol_brine").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    comment(&rig, &sol, &node, "And went out.").await;
    freeze_with(&rig, sol.id, freeze::Act::Freeze).await;
    let id = sol.id.to_string();
    let delete = ["delete", "sol_brine", "--cause", "legal"];
    let before = standing_state(&rig, sol.id).await;
    let question =
        format!("Type the account's full handle to delete sol_brine ({id}), within 5 minutes:\n");
    let wrong = "nothing changed: that is not the account's handle";
    let unread =
        "nothing changed: no answer could be read. The command's input may not be attached";

    for (typed, answer, other) in [
        ("", unread, wrong),
        ("\n", wrong, unread),
        ("sol\n", wrong, unread),
        ("yes\n", wrong, unread),
        ("sol_brin\n", wrong, unread),
        ("kel\n", wrong, unread),
        (id.as_str(), wrong, unread),
    ] {
        let (succeeded, said) = operate(&rig.pool, &delete, typed).await;
        assert!(!succeeded, "{typed:?}: {said}");
        for says in [
            "now: ordinary freeze since ",
            "posts: 1, comments: 1",
            "cause: legal",
            "cannot be undone",
            "loses the holder's mail address",
            &question,
            answer,
        ] {
            assert!(said.contains(says), "{typed:?}: {says:?} in {said}");
        }
        assert!(!said.contains(other), "{typed:?}: {said}");
        assert!(!said.contains("example.com"), "{said}");
        assert_eq!(standing_state(&rig, sol.id).await, before, "{typed:?}");
    }

    for (args, typed, says) in [
        (
            &delete[..],
            "@Sol_Brine\n",
            "deleted: the account is closed",
        ),
        (&["show", &id], "", "by CoGra, cause legal at "),
        (&delete[..], "", "still running"),
    ] {
        let (succeeded, said) = operate(&rig.pool, args, typed).await;
        assert!(succeeded, "{args:?}: {said}");
        assert!(said.contains(says), "{args:?}: {said}");
        assert!(!said.contains("example.com"), "{args:?}: {said}");
    }
    assert_eq!(tick(&rig).await.resumed, vec![sol.id]);
    for args in [&["show", &id][..], &["delete", &id, "--cause", "rules"]] {
        let (succeeded, said) = operate(&rig.pool, args, "").await;
        assert!(succeeded, "{args:?}: {said}");
        assert!(
            said.contains("by CoGra, cause legal at ") && said.contains(", finished"),
            "{args:?}: {said}"
        );
    }
    let (succeeded, said) = operate(&rig.pool, &delete, "sol_brine\n").await;
    assert!(!succeeded, "{said}");
    assert!(said.contains("no such account"), "{said}");
    assert_eq!(reasons_of(&rig, sol.id).await, ["platform-legal"]);
}

/// Each refusal as the operator reads it: an error, before anything is
/// asked, that says what stands in the way.
///
/// The deletion command exits with an error that names what forbids the deletion.
/// ´claim:deletion:the-command-says-why-it-refuses´
#[sqlx::test(migrations = "../../migrations")]
async fn the_deletion_command_says_why_it_refuses(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let held = member(&rig, "held").await;
    freeze_with(&rig, held.id, freeze::Act::Hold).await;
    let leaving = member(&rig, "leaving").await;
    confirmed(&rig, &leaving.token, &leaving.email, false).await;
    freeze_with(&rig, leaving.id, freeze::Act::Freeze).await;
    let due: DateTime<Utc> =
        sqlx::query_scalar("SELECT scheduled_for FROM auth_account_deletions WHERE user_id = $1")
            .bind(leaving.id)
            .fetch_one(&rig.pool)
            .await
            .expect("due");
    let gone = executed_member(&rig, "gone", false).await;
    tick(&rig).await;
    let gone = gone.id.to_string();
    let applicant = approved_applicant(&rig, &sol, "fresh", false).await;
    freeze_with(&rig, applicant, freeze::Act::Freeze).await;
    let sent = approved_applicant(&rig, &sol, "sent", true).await;
    freeze_with(&rig, sent, freeze::Act::Freeze).await;
    let (first, _) = rig.seed_member("first", "first@example.com").await;
    hold_key(&rig, first).await;

    for (account, says) in [
        ("nobody", "no such account".to_string()),
        ("sol", "`freeze` it first".to_string()),
        ("held", "`release-hold`".to_string()),
        ("leaving", format!("carries it out {}", due.to_rfc3339())),
        (&gone, "already deleted by its holder at ".to_string()),
        ("fresh", "an applicant with nothing on Layer 1".to_string()),
        ("sent", "has not landed. Try again".to_string()),
        ("first", "whose key CoGra holds".to_string()),
    ] {
        let args = ["delete", account, "--cause", "rules"];
        let (succeeded, said) = operate(&rig.pool, &args, &format!("{account}\n")).await;
        assert!(!succeeded, "{account}: {said}");
        assert!(said.contains(&says), "{account}: {said}");
        assert!(!said.contains("Type the account's"), "{account}: {said}");
        assert!(!said.contains("example.com"), "{account}: {said}");
    }
}

/// The cancel as the operator runs it, for an account a restore brought
/// back with its deletion pending. It ends a confirmed deletion and one
/// only requested, on the row the holder's own cancel ends; the mailed link
/// is dead and nothing is carried out at the deadline. It says what it ends
/// and ends it only once the account's full handle is typed. A second time
/// there is nothing left to end, which is no error and no question. It
/// takes the id alone, and a refused handle is not printed back.
///
/// The operator's cancel ends a pending deletion once the full handle is typed, and repeats harmlessly.
/// ´claim:deletion:the-command-cancels-a-pending-deletion´
#[sqlx::test(migrations = "../../migrations")]
async fn the_cancel_command_ends_a_pending_deletion(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol_brine").await;
    let link = confirmed(&rig, &sol.token, &sol.email, true).await;
    let due: DateTime<Utc> =
        sqlx::query_scalar("SELECT scheduled_for FROM auth_account_deletions WHERE user_id = $1")
            .bind(sol.id)
            .fetch_one(&rig.pool)
            .await
            .expect("due");
    let kel = member(&rig, "kel").await;
    let requested = rig
        .gql(
            Some(&kel.token),
            REQUEST,
            json!({ "input": { "includeContent": false } }),
        )
        .await;
    no_errors(&requested["requestAccountDeletion"]);
    let id = sol.id.to_string();

    let before = standing_state(&rig, sol.id).await;
    let (succeeded, said) = operate(&rig.pool, &["cancel-deletion", "sol_brine"], "").await;
    assert!(!succeeded, "{said}");
    assert!(said.contains("takes the account's id"), "{said}");
    assert!(!said.contains("sol_brine"), "{said}");
    assert_eq!(standing_state(&rig, sol.id).await, before);

    let its = format!(
        "the deletion its holder confirmed, due {}",
        due.to_rfc3339()
    );
    let asks = format!(
        "Type the account's full handle to cancel the deletion of sol_brine ({id}), within 5 \
         minutes:"
    );
    for (typed, says) in [
        ("", "nothing changed: no answer could be read"),
        ("\n", "nothing changed: that is not the account's handle"),
        ("sol\n", "nothing changed: that is not the account's handle"),
        ("kel\n", "nothing changed: that is not the account's handle"),
    ] {
        let (succeeded, said) = operate(&rig.pool, &["cancel-deletion", &id], typed).await;
        assert!(!succeeded, "{typed:?}: {said}");
        for line in [&format!("pending: {its}"), &asks] {
            assert!(said.lines().any(|l| l == line), "{line:?}: {said}");
        }
        assert!(said.contains(says), "{typed:?}: {said}");
        assert!(!said.contains("example.com"), "{said}");
        assert_eq!(
            standing_state(&rig, sol.id).await,
            before,
            "{typed:?}: {said}"
        );
    }

    for (account, typed, says) in [
        (id.clone(), "@Sol_Brine\n", format!("cancelled: {its}")),
        (
            kel.id.to_string(),
            "kel\n",
            "cancelled: the deletion its holder requested and had not confirmed".to_string(),
        ),
        (id, "", "unchanged: no deletion is pending".to_string()),
    ] {
        let (succeeded, said) = operate(&rig.pool, &["cancel-deletion", &account], typed).await;
        assert!(succeeded, "{says:?}: {said}");
        assert!(said.contains(&says), "{says:?}: {said}");
        assert_eq!(said.contains("Type the"), !typed.is_empty(), "{said}");
        assert!(!said.contains("example.com"), "{said}");
        assert!(!said.contains("note: the holder confirmed"), "{said}");
    }

    let dead = confirm(&rig, &link).await;
    assert_eq!(
        dead["confirmAccountDeletion"]["userErrors"][0]["code"], "DELETION_TOKEN_INVALID",
        "{dead}"
    );
    pass_deadline(&rig, sol.id).await;
    assert_eq!(tick(&rig).await, Tick::default());
    for (user, handle) in [(sol.id, "sol_brine"), (kel.id, "kel")] {
        assert_eq!(handle_of(&rig, user).await, handle);
        let ended = "SELECT COUNT(*) FROM auth_account_deletions
                     WHERE user_id = $1 AND cancelled_at IS NOT NULL AND superseded_at IS NULL
                       AND executed_at IS NULL";
        assert_eq!(count(&rig, ended, user).await, 1, "{handle}");
    }
}

/// Under either freeze the holder's own cancel is refused, and so is the
/// operator's, with every row left as it was. After the freeze it works. A
/// deletion that was carried out is past cancelling, and an unknown id
/// names nobody.
///
/// The operator's cancel is refused wherever the holder's own is, and says why.
/// ´claim:deletion:the-cancel-command-refuses-as-the-holders-does´
#[sqlx::test(migrations = "../../migrations")]
async fn the_cancel_command_refuses_as_the_holders_does(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    confirmed(&rig, &sol.token, &sol.email, false).await;
    let id = sol.id.to_string();
    for (act, says) in [
        (
            freeze::Act::Freeze,
            "nothing changed: ordinary freeze since ",
        ),
        (freeze::Act::Hold, "nothing changed: legal hold since "),
    ] {
        freeze_with(&rig, sol.id, act).await;
        let before = standing_state(&rig, sol.id).await;
        let holders = rig.gql_raw(Some(&sol.token), CANCEL, json!({})).await;
        assert_eq!(transport_code(&holders), Some("ACCOUNT_FROZEN"), "{says}");
        let (succeeded, said) = operate(&rig.pool, &["cancel-deletion", &id], "").await;
        assert!(!succeeded, "{says}: {said}");
        assert!(said.contains(says), "{says}: {said}");
        assert_eq!(standing_state(&rig, sol.id).await, before, "{says}");
    }
    freeze_with(&rig, sol.id, freeze::Act::Unfreeze).await;
    let (succeeded, said) = operate(&rig.pool, &["cancel-deletion", &id], "sol\n").await;
    assert!(succeeded, "{said}");

    let gone = executed_member(&rig, "gone", false).await;
    tick(&rig).await;
    let running = member(&rig, "running").await;
    claimed_by_cogra(&rig, running.id, PlatformCause::Rules).await;
    for (user, says) in [
        (
            gone.id,
            "nothing changed: already deleted by its holder at ",
        ),
        (
            running.id,
            "nothing changed: already deleted by CoGra, cause rules at ",
        ),
        (Uuid::new_v4(), "no such account"),
    ] {
        let account = user.to_string();
        let before = standing_state(&rig, user).await;
        let (succeeded, said) = operate(&rig.pool, &["cancel-deletion", &account], "").await;
        assert!(!succeeded, "{says}: {said}");
        assert!(said.contains(says), "{says}: {said}");
        assert_eq!(standing_state(&rig, user).await, before, "{says}");
    }
}

/// A request can end up beside an execution: one that read the account as
/// standing and was written behind the claim. Nothing carries that row out
/// a second time, and ending it would bring nobody back.
///
/// Of a deleted account the operator's cancel says that it is deleted, whatever row stands beside the deletion.
/// ´claim:deletion:the-cancel-command-never-cancels-an-executed-deletion´
#[sqlx::test(migrations = "../../migrations")]
async fn the_cancel_command_never_cancels_an_executed_deletion(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = executed_member(&rig, "sol", false).await;
    tick(&rig).await;
    sqlx::query(
        "INSERT INTO auth_account_deletions
             (id, user_id, deletion_token_hash, include_content, token_expires_at)
         VALUES ($1, $2, $3, FALSE, NOW() + INTERVAL '1 hour')",
    )
    .bind(Uuid::new_v4())
    .bind(sol.id)
    .bind(sol.id.as_bytes().to_vec())
    .execute(&rig.pool)
    .await
    .expect("the stray request");
    let before = standing_state(&rig, sol.id).await;
    let id = sol.id.to_string();
    let (succeeded, said) = operate(&rig.pool, &["cancel-deletion", &id], "").await;
    assert!(!said.contains("cancelled"), "{said}");
    assert!(!succeeded, "{said}");
    assert!(
        said.contains("nothing changed: already deleted by its holder at "),
        "{said}"
    );
    assert_eq!(standing_state(&rig, sol.id).await, before);
}

/// Runs the cancel until it asks, lets `meanwhile` happen, and types the
/// handle: whether it succeeded, and what it printed after its question.
async fn cancel_after<F: Future<Output = ()>>(
    rig: &WireRig,
    m: &Member,
    handle: &str,
    meanwhile: F,
) -> (bool, String) {
    use sqlx::ConnectOptions;
    use std::process::Stdio;
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
    let mut child = tokio::process::Command::new(env!("CARGO_BIN_EXE_account"))
        .args(["cancel-deletion", &m.id.to_string()])
        .env(
            "DATABASE_URL",
            rig.pool.connect_options().to_url_lossy().as_str(),
        )
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("runs");
    let mut stdin = child.stdin.take().expect("stdin");
    let mut out = BufReader::new(child.stdout.take().expect("stdout"));
    let mut line = String::new();
    while !line.starts_with("Type the account's full handle") {
        line.clear();
        assert!(
            out.read_line(&mut line).await.expect("reads") > 0,
            "the command never asked"
        );
    }
    meanwhile.await;
    stdin
        .write_all(format!("{handle}\n").as_bytes())
        .await
        .expect("types");
    let mut said = String::new();
    out.read_to_string(&mut said).await.expect("reads");
    let ran = child.wait_with_output().await.expect("ends");
    said.push_str(&String::from_utf8_lossy(&ran.stderr));
    (ran.status.success(), said)
}

/// What stands is asked again once the handle is typed. A hold or the
/// server's claim that came while the operator read is found, and nothing
/// is written. A request that was confirmed meanwhile is still a pending
/// deletion: it ends, and the answer says that it was confirmed.
///
/// The operator's cancel decides on what stands after the answer, not on what it printed before.
/// ´claim:deletion:the-cancel-command-asks-again-after-the-answer´
#[sqlx::test(migrations = "../../migrations")]
async fn the_cancel_command_asks_again_after_the_answer(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let held = member(&rig, "held").await;
    confirmed(&rig, &held.token, &held.email, false).await;
    let hold = freeze_with(&rig, held.id, freeze::Act::Hold);
    let (succeeded, said) = cancel_after(&rig, &held, "held", hold).await;
    assert!(!succeeded, "{said}");
    assert!(
        said.contains("nothing changed: legal hold since "),
        "{said}"
    );

    let due = member(&rig, "due").await;
    confirmed(&rig, &due.token, &due.email, false).await;
    let claimed = async {
        pass_deadline(&rig, due.id).await;
        store::claim(&rig.pool, due.id)
            .await
            .expect("asks")
            .expect("claims");
    };
    let (succeeded, said) = cancel_after(&rig, &due, "due", claimed).await;
    assert!(!succeeded, "{said}");
    assert!(
        said.contains("nothing changed: already deleted by its holder at "),
        "{said}"
    );
    let ended = "SELECT COUNT(*) FROM auth_account_deletions
                 WHERE user_id = $1 AND cancelled_at IS NOT NULL";
    for user in [held.id, due.id] {
        assert_eq!(count(&rig, ended, user).await, 0);
    }

    let late = member(&rig, "late").await;
    let requested = rig
        .gql(
            Some(&late.token),
            REQUEST,
            json!({ "input": { "includeContent": false } }),
        )
        .await;
    no_errors(&requested["requestAccountDeletion"]);
    let link = rig.mailer.latest_token_for(&late.email);
    let confirms = async {
        no_errors(&confirm(&rig, &link).await["confirmAccountDeletion"]);
    };
    let (succeeded, said) = cancel_after(&rig, &late, "late", confirms).await;
    assert!(succeeded, "{said}");
    assert!(
        said.contains("cancelled: the deletion its holder confirmed, due "),
        "{said}"
    );
    assert_eq!(count(&rig, ended, late.id).await, 1);
}

/// A hold being written holds the account's lock. The cancel waits for it
/// and then finds the hold.
///
/// The operator's cancel that waits behind a legal hold is refused by it.
/// ´claim:deletion:a-hold-first-refuses-the-operators-cancel´
#[sqlx::test(migrations = "../../migrations")]
async fn a_hold_first_refuses_the_operators_cancel(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    confirmed(&rig, &sol.token, &sol.email, false).await;
    let user = sol.id;
    let mut writer = None;
    let holds = async {
        let mut holding = rig.pool.begin().await.expect("begin");
        assert!(
            auth_store::lock_account(&mut holding, user)
                .await
                .expect("locks")
        );
        writer = Some(tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
            sqlx::query(
                "INSERT INTO auth_account_freezes (id, user_id, kind, began_at)
                 VALUES ($1, $2, 'hold', NOW())",
            )
            .bind(Uuid::new_v4())
            .bind(user)
            .execute(&mut *holding)
            .await
            .expect("holds");
            holding.commit().await.expect("commits");
        }));
    };
    let (succeeded, said) = cancel_after(&rig, &sol, "sol", holds).await;
    writer.expect("started").await.expect("joins");
    assert!(!succeeded, "{said}");
    assert!(
        said.contains("nothing changed: legal hold since "),
        "{said}"
    );
    let pending = "SELECT COUNT(*) FROM auth_account_deletions
                   WHERE user_id = $1 AND cancelled_at IS NULL";
    assert_eq!(count(&rig, pending, sol.id).await, 1);
}

const PREPARE_POST_EDIT: &str = r#"mutation($input: PreparePostEditInput!) {
    preparePostEdit(input: $input) {
        node writes { id canonicalProposal } userErrors { code message }
    }
}"#;

/// An act its author signed, on screen, whose seal never reached the
/// store: where a server that stops between the two leaves it.
struct Unsealed {
    staged_id: Uuid,
    act_id: String,
    pre: PreSigned,
}

/// Runs the relay's first leg on the one prepared write as far as the
/// display rows, and stops before the host is asked to seal it. `sign`
/// may change the signature leg the device sends.
async fn left_unsealed_as(
    rig: &WireRig,
    m: &Member,
    writes: &Value,
    sign: impl FnOnce(&mut PreSigned),
) -> Unsealed {
    let staged_id: Uuid = writes[0]["id"].as_str().expect("id").parse().expect("uuid");
    let write = staged::load(&rig.pool, staged_id).await.expect("loads");
    let mut pre = PreSigned::sign(&m.key, write.proposal.clone());
    sign(&mut pre);
    let at = staged::record_pre_signed(&rig.pool, staged_id, &PreSignedParts::from(&pre))
        .await
        .expect("the leg is recorded");
    api::content::stage_pending(&rig.pool, &write, at)
        .await
        .expect("the words are on screen");
    Unsealed {
        staged_id,
        act_id: write.proposal.body.act_id().to_string(),
        pre,
    }
}

async fn left_unsealed(rig: &WireRig, m: &Member, writes: &Value) -> Unsealed {
    left_unsealed_as(rig, m, writes, |_| ()).await
}

/// An edit of `node` prepared and not signed: its writes.
async fn drafted_edit(rig: &WireRig, m: &Member, node: &str, body: &str) -> Value {
    let prepared = rig
        .gql(
            Some(&m.token),
            PREPARE_POST_EDIT,
            json!({ "input": { "id": node, "title": "A title", "content": body } }),
        )
        .await;
    no_errors(&prepared["preparePostEdit"]);
    prepared["preparePostEdit"]["writes"].clone()
}

/// An edit of `node` left unsealed.
async fn unsealed_edit(rig: &WireRig, m: &Member, node: &str, body: &str) -> Unsealed {
    let writes = drafted_edit(rig, m, node, body).await;
    left_unsealed(rig, m, &writes).await
}

/// One archive unit: its kind, the reason, the remover and the data.
type ArchiveUnit = (String, String, String, Value);

async fn units_of(rig: &WireRig, act_id: &str) -> Vec<ArchiveUnit> {
    sqlx::query_as(
        "SELECT original_type, redaction_reason, redacted_by, original_data
         FROM retention_archive WHERE original_id = $1",
    )
    .bind(act_id)
    .fetch_all(&rig.pool)
    .await
    .expect("units")
}

/// The one unit of an act CoGra removed before its seal: of the kind for
/// unsealed acts, under CoGra's name, holding the act exactly as its
/// author signed it. Its data.
async fn unsealed_unit(rig: &WireRig, act: &Unsealed, reason: &str) -> Value {
    let units = units_of(rig, &act.act_id).await;
    assert_eq!(units.len(), 1, "one unit: {units:?}");
    let (kind, why, by, data) = units.into_iter().next().expect("one");
    assert_eq!(
        (kind.as_str(), why.as_str(), by.as_str()),
        ("unsealed_act_payload", reason, "cogra")
    );
    let bytes = |field: &str| hex::decode(data[field].as_str().expect(field)).expect("hex");
    let kept = PreSigned {
        proposal: decode_proposal(&bytes("proposal")).expect("a proposal"),
        author_pubkey: bytes("author_pubkey"),
        content_nonce: bytes("content_nonce"),
        dependency_nonce: bytes("dependency_nonce"),
        pre_signature: bytes("pre_signature"),
    };
    assert!(kept == act.pre, "the unit gives back what was signed");
    assert_eq!(bytes("envelope"), act.pre.proposal.payload);
    data
}

async fn staged_bytes(rig: &WireRig, staged_id: Uuid) -> bool {
    sqlx::query_scalar("SELECT payload IS NOT NULL FROM staged_writes WHERE id = $1")
        .bind(staged_id)
        .fetch_one(&rig.pool)
        .await
        .expect("staged row")
}

async fn keeps_its_bytes(rig: &WireRig, act: &Unsealed) -> bool {
    staged_bytes(rig, act.staged_id).await
}

/// How many versions of one post still show their words.
async fn readable_versions(rig: &WireRig, node: &str) -> i64 {
    count(
        rig,
        "SELECT COUNT(*) FROM post_versions WHERE post_id = $1 AND redaction_reason IS NULL",
        node.parse().expect("uuid"),
    )
    .await
}

/// What a stranger reads of a post CoGra took down.
async fn reads_removed_by_cogra(rig: &WireRig, node: &str) {
    assert_eq!(readable_versions(rig, node).await, 0);
    let read = rig.gql(None, READ_POST, json!({ "id": node })).await["post"].clone();
    assert_eq!(read["content"]["status"], "REDACTED", "{read}");
    assert_eq!(read["content"]["value"], Value::Null, "{read}");
    assert_eq!(read["removal"]["by"], "PLATFORM", "{read}");
}

/// Readers see an edit from its author's signature on, before the host
/// seals it. CoGra's deletion takes it with the rest at the first tick.
/// The unit holds the act as it was signed, so the signature can be checked
/// again from the unit alone, and says that it held. Running the same
/// deletion again archives nothing twice.
///
/// A deletion by CoGra archives an unsealed act as its author signed it and removes it at once.
/// ´claim:deletion:cogras-deletion-archives-an-unsealed-act´
#[sqlx::test(migrations = "../../migrations")]
async fn a_deletion_by_cogra_archives_an_unsealed_act_at_once(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    let edit = unsealed_edit(&rig, &sol, &node, "Words before the seal.").await;
    let claim = claimed_by_cogra(&rig, sol.id, PlatformCause::Legal).await;

    assert_eq!(tick(&rig).await.resumed, vec![sol.id]);
    let data = unsealed_unit(&rig, &edit, "platform-legal").await;
    assert_eq!(data["unit"], 1);
    assert_eq!(data["act_id"], edit.act_id.as_str());
    assert_eq!(data["found_in"], "sealing");
    assert_eq!(data["signature_check"], "valid");
    assert_eq!(data["media"], json!([]));
    let signed_at: DateTime<Utc> =
        sqlx::query_scalar("SELECT pre_signed_at FROM staged_writes WHERE id = $1")
            .bind(edit.staged_id)
            .fetch_one(&rig.pool)
            .await
            .expect("staged row");
    assert_eq!(instant(&data["pre_signed_at"]), signed_at);
    assert!(!keeps_its_bytes(&rig, &edit).await);
    reads_removed_by_cogra(&rig, &node).await;

    deletion::finish(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
        &claim,
    )
    .await
    .expect("runs again");
    assert_eq!(units_of(&rig, &edit.act_id).await.len(), 1);
}

/// An act the host refused goes back to its author's device with the
/// signature still on it, and one that expired keeps it too. Neither reads
/// any more, but both were on screen, so both are archived and say in what
/// state they were found.
///
/// An unsealed act that was handed back or expired is archived with its first signature.
/// ´claim:deletion:a-signed-act-that-never-sealed-is-archived´
#[sqlx::test(migrations = "../../migrations")]
async fn a_signed_act_that_never_sealed_is_archived(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    for (handle, found_in) in [("sol", "expired"), ("kel", "awaiting_pre_sign")] {
        let m = member(&rig, handle).await;
        let node = post(&rig, &m, "The tide came in.").await;
        let edit = unsealed_edit(&rig, &m, &node, "Words that never seal.").await;
        if found_in == "expired" {
            staged::expire_one(&rig.pool, edit.staged_id, 0)
                .await
                .expect("expires");
        } else {
            staged::revert_to_pre_sign(&rig.pool, edit.staged_id)
                .await
                .expect("reverts");
        }
        claimed_by_cogra(&rig, m.id, PlatformCause::Rules).await;
        assert_eq!(tick(&rig).await.resumed, vec![m.id], "{handle}");

        let data = unsealed_unit(&rig, &edit, "platform-rules").await;
        assert_eq!(data["found_in"], found_in);
        assert_eq!(data["signature_check"], "valid", "{handle}");
        assert!(!keeps_its_bytes(&rig, &edit).await, "{handle}");
        reads_removed_by_cogra(&rig, &node).await;
    }
}

/// Two signed acts expired long ago. CoGra claimed the deletion of the
/// first one's account and has not finished it; the second one's account
/// stands. The cleanup takes the second. The first reaches the archive, and
/// goes at the first cleanup after the deletion.
///
/// The cleanup leaves the staged writes of an account alone while its deletion by CoGra is unfinished.
/// ´claim:deletion:the-cleanup-waits-for-a-deletion-by-cogra´
#[sqlx::test(migrations = "../../migrations")]
async fn the_cleanup_waits_for_an_unfinished_deletion_by_cogra(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let kel = member(&rig, "kel").await;
    let mut edits = Vec::new();
    for m in [&sol, &kel] {
        let node = post(&rig, m, "The tide came in.").await;
        let edit = unsealed_edit(&rig, m, &node, "Words that never seal.").await;
        staged::expire_one(&rig.pool, edit.staged_id, 0)
            .await
            .expect("expires");
        edits.push(edit);
    }
    claimed_by_cogra(&rig, sol.id, PlatformCause::Legal).await;

    staged::reap_expired(&rig.pool, 1_000, 8)
        .await
        .expect("cleans up");
    assert!(keeps_its_bytes(&rig, &edits[0]).await);
    let left = "SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1 AND state = 'expired'";
    assert_eq!(count(&rig, left, sol.id).await, 1);
    assert_eq!(count(&rig, left, kel.id).await, 0);

    assert_eq!(tick(&rig).await.resumed, vec![sol.id]);
    let data = unsealed_unit(&rig, &edits[0], "platform-legal").await;
    assert_eq!(data["found_in"], "expired");
    staged::reap_expired(&rig.pool, 1_000, 8)
        .await
        .expect("cleans up");
    assert_eq!(count(&rig, left, sol.id).await, 0);
}

/// The holder's own deletion archives no act that was never sealed, so
/// there is nothing the cleanup should wait for.
///
/// An unfinished deletion the holder asked for does not hold the cleanup back.
/// ´claim:deletion:the-cleanup-waits-for-no-holders-deletion´
#[sqlx::test(migrations = "../../migrations")]
async fn the_cleanup_waits_for_no_holders_deletion(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    let edit = unsealed_edit(&rig, &sol, &node, "Words that never seal.").await;
    staged::expire_one(&rig.pool, edit.staged_id, 0)
        .await
        .expect("expires");
    let token = sol.id.as_bytes().to_vec();
    auth_store::open_account_deletion(
        &rig.pool,
        Uuid::new_v4(),
        sol.id,
        &token,
        true,
        Utc::now() + chrono::Duration::hours(1),
    )
    .await
    .expect("opens");
    auth_store::confirm_account_deletion(&rig.pool, &token, true, 0.0)
        .await
        .expect("confirms")
        .expect("the link confirms");
    let claimed = store::claim(&rig.pool, sol.id)
        .await
        .expect("claims")
        .expect("is due");
    assert_eq!(claimed.cause, None);
    let unfinished = store::incomplete(&rig.pool).await.expect("reads");
    assert_eq!(unfinished.len(), 1);

    staged::reap_expired(&rig.pool, 1_000, 8)
        .await
        .expect("cleans up");
    let left = "SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1 AND state = 'expired'";
    assert_eq!(count(&rig, left, sol.id).await, 0);
}

/// The words are on screen before the host checks the signature, so the
/// one on the row can be wrong. The unit says so: `invalid` for one that
/// does not verify, `uncheckable` for one under a key that is not the
/// author's. The bytes are archived either way.
///
/// An unsealed unit says whether its signature is valid, invalid or uncheckable.
/// ´claim:deletion:an-unsealed-unit-says-what-its-signature-is´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unsealed_unit_says_what_its_signature_is(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let other = member(&rig, "mia").await;
    for (handle, check) in [("sol", "invalid"), ("kel", "uncheckable")] {
        let m = member(&rig, handle).await;
        let node = post(&rig, &m, "The tide came in.").await;
        let writes = drafted_edit(&rig, &m, &node, "Words nobody proved.").await;
        let edit = left_unsealed_as(&rig, &m, &writes, |pre| {
            if check == "invalid" {
                pre.pre_signature[0] ^= 1;
            } else {
                pre.author_pubkey = PreSigned::sign(&other.key, pre.proposal.clone()).author_pubkey;
            }
        })
        .await;
        claimed_by_cogra(&rig, m.id, PlatformCause::Rules).await;
        assert_eq!(tick(&rig).await.resumed, vec![m.id], "{handle}");
        let data = unsealed_unit(&rig, &edit, "platform-rules").await;
        assert_eq!(data["signature_check"], check);
        assert!(!keeps_its_bytes(&rig, &edit).await, "{handle}");
    }
}

/// A draft its author never signed was never on screen: CoGra's deletion
/// takes it without a copy, whether it still waits or has expired.
///
/// A draft nobody signed is deleted without a copy.
/// ´claim:deletion:an-unsigned-draft-is-deleted-without-a-copy´
#[sqlx::test(migrations = "../../migrations")]
async fn a_draft_nobody_signed_is_deleted_without_a_copy(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    for (handle, expires) in [("sol", false), ("kel", true)] {
        let m = member(&rig, handle).await;
        let node = post(&rig, &m, "The tide came in.").await;
        let writes = drafted_edit(&rig, &m, &node, "Words nobody saw.").await;
        let staged_id: Uuid = writes[0]["id"].as_str().expect("id").parse().expect("uuid");
        if expires {
            staged::expire_one(&rig.pool, staged_id, 0)
                .await
                .expect("expires");
        }
        claimed_by_cogra(&rig, m.id, PlatformCause::Rules).await;
        assert_eq!(tick(&rig).await.resumed, vec![m.id], "{handle}");
        assert!(!staged_bytes(&rig, staged_id).await, "{handle}");
        let units: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM retention_archive r JOIN staged_writes s ON s.act_id = r.original_id
             WHERE s.id = $1",
        )
        .bind(staged_id)
        .fetch_one(&rig.pool)
        .await
        .expect("counts");
        assert_eq!(units, 0, "{handle}");
        reads_removed_by_cogra(&rig, &node).await;
    }
}

/// The reap fails after the unit was written: neither stands, and the
/// words are still where they were. The next tick writes both.
///
/// An unsealed act's unit and its reap are one transaction.
/// ´claim:deletion:an-unsealed-unit-and-its-reap-are-one´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unsealed_unit_and_its_reap_are_one(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    let edit = unsealed_edit(&rig, &sol, &node, "Words before the seal.").await;
    sqlx::raw_sql(
        "CREATE FUNCTION no_reap() RETURNS trigger LANGUAGE plpgsql AS
             $$ BEGIN RAISE EXCEPTION 'no reap'; END $$;
         CREATE TRIGGER no_reap BEFORE UPDATE ON staged_writes FOR EACH ROW
             WHEN (OLD.state = 'sealing' AND NEW.payload IS NULL)
             EXECUTE FUNCTION no_reap();",
    )
    .execute(&rig.pool)
    .await
    .expect("the trigger");
    claimed_by_cogra(&rig, sol.id, PlatformCause::Rules).await;

    assert_eq!(tick(&rig).await.failed, vec![sol.id]);
    assert!(units_of(&rig, &edit.act_id).await.is_empty());
    assert!(keeps_its_bytes(&rig, &edit).await);

    sqlx::raw_sql("DROP TRIGGER no_reap ON staged_writes")
        .execute(&rig.pool)
        .await
        .expect("drops");
    assert_eq!(tick(&rig).await.resumed, vec![sol.id]);
    unsealed_unit(&rig, &edit, "platform-rules").await;
    assert!(!keeps_its_bytes(&rig, &edit).await);
}

/// A row no path writes: on its way to the host with no signature on it,
/// so neither kind of unit fits. The deletion fails and keeps the bytes
/// rather than destroying them without a copy, and the next account's
/// deletion runs.
///
/// Bytes that fit no archive unit fail CoGra's deletion and are kept.
/// ´claim:deletion:bytes-that-fit-no-unit-are-kept´
#[sqlx::test(migrations = "../../migrations")]
async fn bytes_that_fit_no_unit_are_kept(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    let edit = unsealed_edit(&rig, &sol, &node, "Words before the seal.").await;
    sqlx::query(
        "UPDATE staged_writes SET author_pubkey = NULL, content_nonce = NULL,
             dependency_nonce = NULL, pre_signature = NULL
         WHERE id = $1",
    )
    .bind(edit.staged_id)
    .execute(&rig.pool)
    .await
    .expect("takes the signature off");
    let kel = member(&rig, "kel").await;
    claimed_by_cogra(&rig, sol.id, PlatformCause::Rules).await;
    claimed_by_cogra(&rig, kel.id, PlatformCause::Rules).await;

    let run = tick(&rig).await;
    assert_eq!(run.failed, vec![sol.id]);
    assert_eq!(run.resumed, vec![kel.id]);
    assert!(keeps_its_bytes(&rig, &edit).await);
    assert!(units_of(&rig, &edit.act_id).await.is_empty());
}

/// A post with a picture, taken down before its first seal: the unit names
/// the picture and holds it, so it leaves the live store and no sweep
/// takes it.
///
/// An unsealed post's pictures are referenced by its unit and held.
/// ´claim:deletion:an-unsealed-posts-pictures-are-held´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unsealed_posts_pictures_are_held(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let picture = asset(&rig.pool, sol.id, 0x41, "4:5").await;
    let prepared = rig
        .gql(
            Some(&sol.token),
            PREPARE_POST,
            json!({ "input": {
                "title": "A title",
                "description": "Words before the seal.",
                "license": { "attribution": 1.0, "provenance": 0.0 },
                "pDirected": 0.1,
                "attachments": [
                    { "mediaId": picture.to_string(), "displayOrder": 0, "isCover": true }
                ],
            } }),
        )
        .await["preparePost"]
        .clone();
    no_errors(&prepared);
    let act = left_unsealed(&rig, &sol, &prepared["writes"]).await;
    let node = prepared["node"].as_str().expect("node");
    claimed_by_cogra(&rig, sol.id, PlatformCause::Legal).await;

    assert_eq!(tick(&rig).await.resumed, vec![sol.id]);
    let data = unsealed_unit(&rig, &act, "platform-legal").await;
    assert_eq!(data["media"][0]["media_id"], picture.to_string());
    let held: bool = sqlx::query_scalar(
        "SELECT m.held_at IS NOT NULL
         FROM media_attachments m JOIN retention_archive_media r ON r.media_id = m.id
         WHERE m.id = $1",
    )
    .bind(picture)
    .fetch_one(&rig.pool)
    .await
    .expect("the unit names the picture");
    assert!(held);
    assert_eq!(readable_versions(&rig, node).await, 0);
}

/// The profile update is the other kind of act a deletion takes. Its name
/// leaves the screen and the account closes at the same tick.
///
/// An unsealed profile update is archived and the deletion closes at once.
/// ´claim:deletion:an-unsealed-profile-update-is-archived´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unsealed_profile_update_is_archived(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let prepared = rig
        .gql(
            Some(&sol.token),
            PREPARE_PROFILE,
            json!({ "input": { "displayName": "Name before the seal" } }),
        )
        .await;
    no_errors(&prepared["prepareProfileUpdate"]);
    let update = left_unsealed(&rig, &sol, &prepared["prepareProfileUpdate"]["writes"]).await;
    claimed_by_cogra(&rig, sol.id, PlatformCause::Rules).await;

    assert_eq!(tick(&rig).await.resumed, vec![sol.id]);
    unsealed_unit(&rig, &update, "platform-rules").await;
    assert!(!keeps_its_bytes(&rig, &update).await);
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM actor_profile_versions
             WHERE actor_id = $1 AND (display_name <> '' OR redaction_reason IS NULL)",
            sol.id
        )
        .await,
        0
    );
}

/// The host was asked for the seal, and the removal ran before the answer
/// came back. The answer finds the row reaped and is refused, the device's
/// retry reads the write as removed, and since nobody can approve the act
/// it never lands. Nothing is archived a second time or served again.
///
/// A seal that comes back after the removal is refused, and the act never lands.
/// ´claim:deletion:a-late-seal-changes-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_late_seal_changes_nothing(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    let edit = unsealed_edit(&rig, &sol, &node, "Words before the seal.").await;
    claimed_by_cogra(&rig, sol.id, PlatformCause::Rules).await;
    assert_eq!(tick(&rig).await.resumed, vec![sol.id]);

    let boundary = StandInBoundary(rig.standin.clone());
    let sealed = boundary
        .seal(edit.pre.submission())
        .await
        .expect("the host knows nothing of the removal");
    staged::record_sealed(&rig.pool, edit.staged_id, &sealed)
        .await
        .expect_err("the row holds nothing to seal");
    let retried = api::relay::submit_pre_signed(
        &boundary,
        &rig.pool,
        edit.staged_id,
        PreSignedParts::from(&edit.pre),
    )
    .await;
    assert!(
        matches!(
            retried,
            Err(api::relay::RelayError::Staged(staged::StagedError::Reaped(
                _
            )))
        ),
        "{retried:?}"
    );

    rig.close_and_ingest().await;
    let landed: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM mirror_records WHERE record_id = $1")
            .bind(&edit.act_id)
            .fetch_one(&rig.pool)
            .await
            .expect("counts");
    assert_eq!(landed, 0);
    unsealed_unit(&rig, &edit, "platform-rules").await;
    assert!(!keeps_its_bytes(&rig, &edit).await);
    reads_removed_by_cogra(&rig, &node).await;
}

/// The holder's own deletion takes an unsealed act at once, as an author's
/// own removal does: nothing of it is archived, since it never reached
/// Layer 1.
///
/// A holder's own deletion waits for no seal.
/// ´claim:deletion:the-holders-deletion-waits-for-no-seal´
#[sqlx::test(migrations = "../../migrations")]
async fn a_holders_deletion_waits_for_no_seal(pool: PgPool) {
    let words = "Words before the seal.";
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let node = post(&rig, &sol, "The tide came in.").await;
    let edit = unsealed_edit(&rig, &sol, &node, words).await;
    confirmed(&rig, &sol.token, &sol.email, true).await;
    pass_deadline(&rig, sol.id).await;

    assert_eq!(tick(&rig).await.executed, vec![sol.id]);
    assert!(!keeps_its_bytes(&rig, &edit).await);
    assert!(units_of(&rig, &edit.act_id).await.is_empty());
    assert_eq!(readable_versions(&rig, &node).await, 0);
}
