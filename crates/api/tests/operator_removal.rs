//! CoGra's own removal of one post or comment, from the operator's order
//! to the finished run (erasure.md §5; data-model.md `content_removals`):
//! what readers see, what the archive keeps, what holds a run open, and
//! what stands around the piece. Requires a live Postgres (`make up`).
//!
//! An order is written here by the call the command makes, and the
//! executor runs by calling its tick, the call its supervised loop makes.

use std::time::Duration;

use api::l1::StandInBoundary;
use api::media::MediaAreas;
use api::operator_removal::{self, Tick};
use chrono::{DateTime, Utc};
use common::l1::client::ActorKey;
use common::l1::proposal::PreSigned;
use postgres_store::content_removal::{self, CaseNumber, ContentKind, Operator, Run};
use postgres_store::removal::PlatformCause;
use postgres_store::staged::{self, PreSignedParts};
use postgres_store::{PgPool, deletion, freeze};
use serde_json::{Value, json};
use uuid::Uuid;

mod rig;
use rig::rows::asset;
use rig::{WireRig, no_errors};

const PREPARE_POST: &str = r#"mutation($input: PreparePostInput!) {
    payload: preparePost(input: $input) {
        node writes { id canonicalProposal } userErrors { code message field }
    }
}"#;
const PREPARE_COMMENT: &str = r#"mutation($input: PrepareCommentInput!) {
    payload: prepareComment(input: $input) {
        node writes { id canonicalProposal } userErrors { code message field }
    }
}"#;
const PREPARE_POST_EDIT: &str = r#"mutation($input: PreparePostEditInput!) {
    payload: preparePostEdit(input: $input) {
        node writes { id canonicalProposal } userErrors { code message field }
    }
}"#;
const PREPARE_COMMENT_EDIT: &str = r#"mutation($input: PrepareCommentEditInput!) {
    payload: prepareCommentEdit(input: $input) {
        node writes { id canonicalProposal } userErrors { code message field }
    }
}"#;
const REMOVE: &str = r#"mutation($input: RemoveContentInput!) {
    payload: removeContent(input: $input) { records { id } userErrors { code message } }
}"#;
const READ_POST: &str = r#"query($id: UUID!) { node: post(id: $id) {
    id genesisRecordId createdAt updatedAt landing { state }
    title { value status } description { value status } content { value status }
    sensitiveReason attachments { id } attachmentsStatus
    removal { at by } author { handle }
} }"#;
const READ_COMMENT: &str = r#"query($id: UUID!) { node: comment(id: $id) {
    id genesisRecordId updatedAt landing { state }
    content { value status } attachments { id }
    removal { at by } author { handle }
    replies(first: 10) { edges { node { id content { value status } removal { by } } } }
} }"#;

struct Member {
    id: Uuid,
    key: ActorKey,
    token: String,
}

async fn member(rig: &WireRig, handle: &str) -> Member {
    let email = format!("{handle}@example.com");
    let (id, key) = rig.seed_member(handle, &email).await;
    let token = rig.log_in(&email).await;
    Member { id, key, token }
}

async fn prepared(rig: &WireRig, m: &Member, mutation: &str, input: Value) -> Value {
    rig.gql(Some(&m.token), mutation, json!({ "input": input }))
        .await["payload"]
        .clone()
}

/// Prepares and signs one write; its node id. Not landed yet.
async fn signed(rig: &WireRig, m: &Member, mutation: &str, input: Value) -> String {
    let payload = prepared(rig, m, mutation, input).await;
    no_errors(&payload);
    rig.sign_prepared(&m.token, &m.key, &payload["writes"])
        .await;
    payload["node"].as_str().expect("node").to_string()
}

/// A post landed end to end. Beside pictures its words are the description.
async fn post(rig: &WireRig, m: &Member, words: &str, pictures: &[Uuid]) -> String {
    let attachments: Vec<Value> = pictures
        .iter()
        .enumerate()
        .map(|(i, id)| {
            json!({ "mediaId": id.to_string(), "displayOrder": i, "isCover": i == 0,
                    "altText": "a picture" })
        })
        .collect();
    let field = if pictures.is_empty() {
        "content"
    } else {
        "description"
    };
    let input = json!({
        "title": "A title",
        field: words,
        "license": { "attribution": 1.0, "provenance": 0.0 },
        "pDirected": 0.1,
        "attachments": attachments,
    });
    let id = signed(rig, m, PREPARE_POST, input).await;
    rig.close_and_ingest().await;
    id
}

async fn comment(rig: &WireRig, m: &Member, target: &str, words: &str) -> String {
    let input = json!({
        "target": target,
        "content": words,
        "license": { "attribution": 0.0, "provenance": 0.0 },
        "pDirected": 0.1,
        "pInterest": 0.5,
    });
    let id = signed(rig, m, PREPARE_COMMENT, input).await;
    rig.close_and_ingest().await;
    id
}

/// An edit of a post landed end to end.
async fn edited(rig: &WireRig, m: &Member, id: &str, words: &str) {
    let input = json!({ "id": id, "title": "A title", "content": words });
    signed(rig, m, PREPARE_POST_EDIT, input).await;
    rig.close_and_ingest().await;
}

async fn read(rig: &WireRig, query: &str, id: &str) -> Value {
    rig.gql(None, query, json!({ "id": id })).await["node"].clone()
}

/// The operator's order for one piece, as the command gives it.
async fn ordered(rig: &WireRig, kind: &str, id: &str, cause: &str) -> Uuid {
    let id: Uuid = id.parse().expect("uuid");
    let kind = ContentKind::parse(kind).expect("a kind");
    let mut conn = rig.pool.acquire().await.expect("a connection");
    let seen = content_removal::removable(&mut conn, kind, id)
        .await
        .expect("reads")
        .expect("an order can take it");
    drop(conn);
    content_removal::order(
        &rig.pool,
        &seen,
        PlatformCause::parse(cause).expect("a cause"),
        &CaseNumber::parse("C-2026-1").expect("a case"),
        &Operator::parse("op1").expect("an operator"),
    )
    .await
    .expect("writes")
    .expect("orders");
    id
}

/// When the order for a piece was written, and when its run finished.
async fn run_of(rig: &WireRig, id: Uuid) -> (DateTime<Utc>, Option<DateTime<Utc>>) {
    sqlx::query_as("SELECT ordered_at, finished_at FROM content_removals WHERE content_id = $1")
        .bind(id)
        .fetch_one(&rig.pool)
        .await
        .expect("the order stands")
}

async fn tick(rig: &WireRig) -> Tick {
    operator_removal::tick(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
        OVERDUE,
    )
    .await
    .expect("ticks")
}

/// How old an order is before a tick counts it as overdue.
const OVERDUE: Duration = Duration::from_secs(300);

fn finished(ids: &[Uuid]) -> Tick {
    Tick {
        finished: ids.to_vec(),
        ..Tick::default()
    }
}

/// Every archive unit of the author's posts and comments, in the order the
/// acts were written: the act's place, the reason and the remover.
async fn units_of(rig: &WireRig, author: Uuid) -> Vec<(String, String)> {
    sqlx::query_as(
        "SELECT r.redaction_reason, r.redacted_by
         FROM staged_writes s JOIN retention_archive r ON r.original_id = s.act_id
         WHERE s.actor_id = $1 AND s.family IN ('publish', 'review')
         ORDER BY s.seq",
    )
    .bind(author)
    .fetch_all(&rig.pool)
    .await
    .expect("units")
}

fn unit(reason: &str, by: &str) -> (String, String) {
    (reason.to_string(), by.to_string())
}

/// The versions of a post that still show their words.
async fn readable_versions(rig: &WireRig, id: Uuid) -> i64 {
    sqlx::query_scalar(
        "SELECT COUNT(*) FROM post_versions WHERE post_id = $1 AND redaction_reason IS NULL",
    )
    .bind(id)
    .fetch_one(&rig.pool)
    .await
    .expect("versions")
}

/// The author's own removal of a record.
async fn removed_by_author(rig: &WireRig, m: &Member, record: &Value, whole: bool) {
    let input = json!({ "record": record, "includeRevisions": whole });
    no_errors(&prepared(rig, m, REMOVE, input).await);
}

async fn sql(rig: &WireRig, statement: &str) {
    sqlx::raw_sql(statement)
        .execute(&rig.pool)
        .await
        .expect(statement);
}

fn instant(value: &Value) -> DateTime<Utc> {
    value
        .as_str()
        .unwrap_or_else(|| panic!("no instant: {value}"))
        .parse()
        .expect("an instant")
}

/// The two causes over the same words, read by a stranger and by the
/// author: the mark names CoGra and its moment, and with each piece's own
/// ids and instants taken out the whole answers are one.
///
/// A piece CoGra removed names CoGra and the moment, and reads alike whatever the cause.
/// ´claim:removal:by-cogra-both-causes-read-alike´
#[sqlx::test(migrations = "../../migrations")]
async fn both_causes_read_alike_to_everyone(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let thread = post(&rig, &sol, "A thread.", &[]).await;
    let mut answers = Vec::new();
    for cause in ["rules", "legal"] {
        let p = post(&rig, &sol, "Tides and salt.", &[]).await;
        let c = comment(&rig, &sol, &thread, "Salt again.").await;
        let post_id = ordered(&rig, "post", &p, cause).await;
        let comment_id = ordered(&rig, "comment", &c, cause).await;
        assert_eq!(tick(&rig).await, finished(&[post_id, comment_id]));

        let mut read_by = Vec::new();
        for viewer in [None, Some(sol.token.as_str())] {
            for (query, id, row) in [(READ_POST, &p, post_id), (READ_COMMENT, &c, comment_id)] {
                let mut node = rig.gql(viewer, query, json!({ "id": id })).await["node"].clone();
                assert_eq!(node["removal"]["by"], "PLATFORM", "{node}");
                assert_eq!(node["content"]["status"], "REDACTED", "{node}");
                assert_eq!(node["content"]["value"], Value::Null, "{node}");
                let (at, end) = run_of(&rig, row).await;
                let marked = instant(&node["removal"]["at"]);
                assert!(at <= marked && Some(marked) <= end, "{node}");
                for own in ["id", "genesisRecordId", "createdAt", "updatedAt"] {
                    node[own] = Value::Null;
                }
                node["removal"]["at"] = Value::Null;
                read_by.push(node);
            }
        }
        answers.push(read_by);
    }
    assert_eq!(answers[0], answers[1], "rules and legal read alike");
}

/// A post with two edits: the genesis act and both edits get a unit each,
/// under CoGra's name and the cause's reason, and no version keeps a word.
///
/// Everything CoGra removes of a piece is archived act by act, as removed by CoGra.
/// ´claim:removal:by-cogra-every-act-is-archived´
#[sqlx::test(migrations = "../../migrations")]
async fn every_act_is_archived_as_removed_by_cogra(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    edited(&rig, &sol, &p, "Two.").await;
    edited(&rig, &sol, &p, "Three.").await;
    let id = ordered(&rig, "post", &p, "legal").await;

    assert_eq!(tick(&rig).await, finished(&[id]));
    let kept = unit("platform-legal", "cogra");
    assert_eq!(
        units_of(&rig, sol.id).await,
        [kept.clone(), kept.clone(), kept]
    );
    assert_eq!(readable_versions(&rig, id).await, 0);
    assert_eq!(
        tick(&rig).await,
        Tick::default(),
        "a finished run is not run again"
    );
}

/// Readers see an edit from its author's signature on, before the host
/// seals it. It goes with the rest at the first tick, and the archive
/// keeps it as the other kind of unit.
///
/// An unsealed edit is archived as one and goes with its piece at once.
/// ´claim:removal:by-cogra-an-unsealed-edit-goes-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unsealed_edit_goes_with_its_piece_at_once(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    let input = json!({ "id": p, "title": "A title", "content": "Before the seal." });
    let edit = prepared(&rig, &sol, PREPARE_POST_EDIT, input).await;
    no_errors(&edit);
    let staged_id: Uuid = edit["writes"][0]["id"]
        .as_str()
        .expect("id")
        .parse()
        .expect("uuid");
    let write = staged::load(&rig.pool, staged_id).await.expect("loads");
    let pre = PreSignedParts::from(&PreSigned::sign(&sol.key, write.proposal.clone()));
    let at = staged::record_pre_signed(&rig.pool, staged_id, &pre)
        .await
        .expect("the leg is recorded");
    api::content::stage_pending(&rig.pool, &write, at)
        .await
        .expect("the words are on screen");
    let id = ordered(&rig, "post", &p, "legal").await;

    assert_eq!(tick(&rig).await, finished(&[id]));
    let kept = unit("platform-legal", "cogra");
    assert_eq!(units_of(&rig, sol.id).await, [kept.clone(), kept]);
    let kinds: Vec<String> =
        sqlx::query_scalar("SELECT original_type FROM retention_archive ORDER BY original_type")
            .fetch_all(&rig.pool)
            .await
            .expect("kinds");
    assert_eq!(kinds, ["act_payload", "unsealed_act_payload"]);
    assert_eq!(readable_versions(&rig, id).await, 0);
    let marks: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM post_versions
         WHERE post_id = $1 AND redaction_reason IS NOT NULL AND NOT pending
           AND created_at >= (SELECT ordered_at FROM content_removals WHERE content_id = $1)",
    )
    .bind(id)
    .fetch_one(&rig.pool)
    .await
    .expect("marks");
    assert_eq!(marks, 1, "the mark over an edit that never landed counts");
}

/// The trigger lets one version slip past the engine without an error, as
/// an edit staged at the wrong moment does (open-questions.md Q65). The
/// run sees the version that still reads and stays open.
///
/// A run is not finished while one version of the piece still reads.
/// ´claim:removal:by-cogra-no-run-ends-while-a-version-reads´
#[sqlx::test(migrations = "../../migrations")]
async fn no_run_ends_while_a_version_reads(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    edited(&rig, &sol, &p, "Two.").await;
    let id = ordered(&rig, "post", &p, "rules").await;
    let_one_slip(&rig).await;

    let first = tick(&rig).await;
    assert_eq!(first.still_read, [id], "{first:?}");
    assert_eq!(run_of(&rig, id).await.1, None);
    assert_eq!(readable_versions(&rig, id).await, 1);

    sql(&rig, "DROP TRIGGER slip ON post_versions").await;
    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(readable_versions(&rig, id).await, 0);
    assert!(run_of(&rig, id).await.1.is_some());
}

/// Lets the version with the words "One." slip past every removal.
async fn let_one_slip(rig: &WireRig) {
    sql(
        rig,
        "CREATE FUNCTION slip() RETURNS trigger LANGUAGE plpgsql AS
             $$ BEGIN RETURN NULL; END $$;
         CREATE TRIGGER slip BEFORE UPDATE ON post_versions FOR EACH ROW
             WHEN (OLD.content = 'One.' AND NEW.redaction_reason IS NOT NULL)
             EXECUTE FUNCTION slip();",
    )
    .await;
}

/// No run fails, and still the piece is not gone: a version slips past
/// each of them. Past the bound such an order is counted too, under a
/// class of its own.
///
/// An order whose runs do not fail but leave a part standing is counted past the bound.
/// ´claim:removal:by-cogra-a-standing-part-is-counted´
#[sqlx::test(migrations = "../../migrations")]
async fn a_part_that_still_stands_past_the_bound_is_counted(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    let id = ordered(&rig, "post", &p, "rules").await;
    let_one_slip(&rig).await;
    assert_eq!(tick(&rig).await.overdue, Default::default());

    sqlx::query("UPDATE content_removals SET ordered_at = NOW() - INTERVAL '6 minutes'")
        .execute(&rig.pool)
        .await
        .expect("ages");
    let late = tick(&rig).await;
    assert_eq!(late.still_read, [id]);
    assert_eq!(
        late.overdue,
        [("a part still stands", 1)].into_iter().collect()
    );
}

/// A run that fails after its first act leaves that act removed and the
/// order open. The next tick finishes it under the cause on the order.
///
/// An interrupted run is finished by the next tick under the same cause.
/// ´claim:removal:by-cogra-an-interrupted-run-is-resumed´
#[sqlx::test(migrations = "../../migrations")]
async fn an_interrupted_run_is_finished_by_the_next_tick(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    edited(&rig, &sol, &p, "Two.").await;
    let id = ordered(&rig, "post", &p, "rules").await;
    fail_on(&rig, "post", "Two.").await;

    let first = tick(&rig).await;
    assert_eq!(first.failed, [id], "{first:?}");
    let kept = unit("platform-rules", "cogra");
    assert_eq!(units_of(&rig, sol.id).await, std::slice::from_ref(&kept));
    assert_eq!(run_of(&rig, id).await.1, None);

    sql(&rig, "DROP TRIGGER fails ON post_versions").await;
    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(units_of(&rig, sol.id).await, [kept.clone(), kept]);
    assert_eq!(read(&rig, READ_POST, &p).await["removal"]["by"], "PLATFORM");
}

/// Makes the tombstone of the version with these words fail.
async fn fail_on(rig: &WireRig, kind: &str, words: &str) {
    sql(
        rig,
        &format!(
            "CREATE FUNCTION fails() RETURNS trigger LANGUAGE plpgsql AS
                 $$ BEGIN RAISE EXCEPTION 'injected'; END $$;
             CREATE TRIGGER fails BEFORE UPDATE ON {kind}_versions FOR EACH ROW
                 WHEN (OLD.content = '{words}' AND NEW.redaction_reason IS NOT NULL)
                 EXECUTE FUNCTION fails();"
        ),
    )
    .await;
}

/// The older order fails and the newer one is carried out all the same.
///
/// One failing run blocks no other.
/// ´claim:removal:by-cogra-one-failing-run-blocks-no-other´
#[sqlx::test(migrations = "../../migrations")]
async fn one_failing_run_blocks_no_other(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let bad = post(&rig, &sol, "Fails.", &[]).await;
    let good = post(&rig, &sol, "Goes.", &[]).await;
    let bad_id = ordered(&rig, "post", &bad, "legal").await;
    let good_id = ordered(&rig, "post", &good, "legal").await;
    fail_on(&rig, "post", "Fails.").await;

    assert_eq!(
        tick(&rig).await,
        Tick {
            finished: vec![good_id],
            failed: vec![bad_id],
            ..Tick::default()
        }
    );
    assert_eq!(
        read(&rig, READ_POST, &good).await["removal"]["by"],
        "PLATFORM"
    );
    assert_eq!(read(&rig, READ_POST, &bad).await["removal"], Value::Null);
}

/// One comment of a person's goes. The person keeps the account, the name
/// and everything else they wrote, writes on, and the answer below the
/// removed comment is still there to read.
///
/// Removing one piece leaves its author's account, other pieces and the answers to it as they were.
/// ´claim:removal:by-cogra-the-author-and-the-rest-stand´
#[sqlx::test(migrations = "../../migrations")]
async fn the_author_and_the_rest_stand(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let kel = member(&rig, "kel").await;
    let other = post(&rig, &sol, "Stays.", &[]).await;
    let gone = comment(&rig, &sol, &other, "Goes.").await;
    let answer = comment(&rig, &kel, &gone, "Kel answers.").await;
    let id = ordered(&rig, "comment", &gone, "rules").await;

    assert_eq!(tick(&rig).await, finished(&[id]));
    let marked = read(&rig, READ_COMMENT, &gone).await;
    assert_eq!(marked["removal"]["by"], "PLATFORM", "{marked}");
    assert_eq!(marked["author"]["handle"], "sol", "{marked}");
    let below = &marked["replies"]["edges"][0]["node"];
    assert_eq!(below["id"], answer.as_str(), "{marked}");
    assert_eq!(below["content"]["value"], "Kel answers.", "{marked}");
    assert_eq!(below["removal"], Value::Null, "{marked}");
    let stands = read(&rig, READ_POST, &other).await;
    assert_eq!(stands["content"]["value"], "Stays.", "{stands}");
    assert_eq!(stands["removal"], Value::Null, "{stands}");
    let account = rig
        .gql(
            Some(&sol.token),
            "query($id: UUID!) { user(id: $id) { handle removal { by } } me { id } }",
            json!({ "id": sol.id }),
        )
        .await;
    assert_eq!(account["user"]["handle"], "sol", "{account}");
    assert_eq!(account["user"]["removal"], Value::Null, "{account}");
    assert_eq!(account["me"]["id"], sol.id.to_string(), "{account}");
    post(&rig, &sol, "Writes on.", &[]).await;
}

/// A legal hold forbids deleting the account and losing what it wrote. The
/// removal loses nothing: the original is in the archive, and the hold
/// stands as it did.
///
/// A piece of an account under a legal hold can be removed, and its original is archived.
/// ´claim:removal:by-cogra-a-legal-hold-does-not-stop-it´
#[sqlx::test(migrations = "../../migrations")]
async fn a_legal_hold_does_not_stop_a_removal(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "Held.", &[]).await;
    freeze::apply(&rig.pool, sol.id, freeze::Act::Hold)
        .await
        .expect("holds");
    let before = freeze::standing(&rig.pool, sol.id).await.expect("reads");
    let id = ordered(&rig, "post", &p, "legal").await;

    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(
        units_of(&rig, sol.id).await,
        [unit("platform-legal", "cogra")]
    );
    assert!(before.is_some());
    assert_eq!(
        freeze::standing(&rig.pool, sol.id).await.expect("reads"),
        before
    );
}

/// The author presses Remove after CoGra removed the post. The call is no
/// error, and neither the mark nor the archive changes.
///
/// An author's removal after CoGra's changes nothing.
/// ´claim:removal:by-cogra-the-mark-stands-against-the-author´
#[sqlx::test(migrations = "../../migrations")]
async fn cogras_mark_stands_against_the_authors_removal(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "Goes.", &[]).await;
    let id = ordered(&rig, "post", &p, "rules").await;
    assert_eq!(tick(&rig).await, finished(&[id]));
    let mark = read(&rig, READ_POST, &p).await;
    assert_eq!(mark["removal"]["by"], "PLATFORM", "{mark}");

    removed_by_author(&rig, &sol, &mark["genesisRecordId"], true).await;
    assert_eq!(read(&rig, READ_POST, &p).await, mark);
    assert_eq!(
        units_of(&rig, sol.id).await,
        [unit("platform-rules", "cogra")]
    );
}

/// The author removes the post between the order and the run. The post was
/// theirs to remove and they did it first: their mark stands, the run ends
/// and archives nothing a second time.
///
/// An author's removal before the run keeps the author's mark, and the run finishes.
/// ´claim:removal:by-cogra-the-authors-earlier-mark-stands´
#[sqlx::test(migrations = "../../migrations")]
async fn an_authors_removal_before_the_run_keeps_its_mark(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "Goes.", &[]).await;
    let id = ordered(&rig, "post", &p, "rules").await;
    let record = read(&rig, READ_POST, &p).await["genesisRecordId"].clone();
    removed_by_author(&rig, &sol, &record, true).await;
    let mark = read(&rig, READ_POST, &p).await;
    assert_eq!(mark["removal"]["by"], "AUTHOR", "{mark}");

    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(read(&rig, READ_POST, &p).await, mark);
    assert_eq!(
        units_of(&rig, sol.id).await,
        [unit("user-content-removal", &sol.id.to_string())]
    );
}

/// The author removed the first version of a post that stands. Its unit
/// stays under the author's name, and the rest is archived under CoGra's.
///
/// A piece with an older version its author removed is removed, and each unit keeps who removed it.
/// ´claim:removal:by-cogra-an-older-version-removed-earlier´
#[sqlx::test(migrations = "../../migrations")]
async fn an_older_version_removed_earlier_keeps_its_remover(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    edited(&rig, &sol, &p, "Two.").await;
    let record = read(&rig, READ_POST, &p).await["genesisRecordId"].clone();
    removed_by_author(&rig, &sol, &record, false).await;
    assert_eq!(read(&rig, READ_POST, &p).await["removal"], Value::Null);
    let id = ordered(&rig, "post", &p, "legal").await;

    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(read(&rig, READ_POST, &p).await["removal"]["by"], "PLATFORM");
    assert_eq!(
        units_of(&rig, sol.id).await,
        [
            unit("user-content-removal", &sol.id.to_string()),
            unit("platform-legal", "cogra"),
        ]
    );
}

/// The account goes after the removal: once by its holder, once by CoGra
/// for the other cause. The mark keeps its moment and its remover, the
/// unit its reason, and the order its row.
///
/// A piece CoGra removed keeps its mark and its record when the account is deleted later.
/// ´claim:removal:by-cogra-a-later-account-deletion-changes-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_later_account_deletion_changes_nothing(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    for (handle, by_cogra) in [("sol", false), ("kel", true)] {
        let m = member(&rig, handle).await;
        let p = post(&rig, &m, "Goes.", &[]).await;
        let id = ordered(&rig, "post", &p, "legal").await;
        assert_eq!(tick(&rig).await, finished(&[id]), "{handle}");
        let mark = read(&rig, READ_POST, &p).await["removal"].clone();
        let run = run_of(&rig, id).await;

        if by_cogra {
            freeze::apply(&rig.pool, m.id, freeze::Act::Freeze)
                .await
                .expect("freezes");
            deletion::claim_for_platform(&rig.pool, m.id, PlatformCause::Rules)
                .await
                .expect("asks")
                .expect("claims");
            let ran = api::deletion::tick(
                &StandInBoundary(rig.standin.clone()),
                &rig.pool,
                &MediaAreas::in_memory(),
            )
            .await
            .expect("ticks");
            assert_eq!(ran.resumed, [m.id]);
        } else {
            rig.execute_deletion(m.id).await;
        }
        assert_eq!(mark["by"], "PLATFORM", "{handle}");
        assert_eq!(read(&rig, READ_POST, &p).await["removal"], mark, "{handle}");
        assert_eq!(run_of(&rig, id).await, run, "{handle}");
        assert_eq!(
            units_of(&rig, m.id).await,
            [unit("platform-legal", "cogra")],
            "{handle}"
        );
    }
}

/// The account is gone and its holder left the posts standing. Such a post
/// is removed like any other.
///
/// A piece left standing by a deleted account can still be removed.
/// ´claim:removal:by-cogra-a-deleted-authors-piece-goes´
#[sqlx::test(migrations = "../../migrations")]
async fn a_piece_of_a_deleted_account_can_be_removed(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "Left standing.", &[]).await;
    rig.execute_deletion(sol.id).await;
    let id = ordered(&rig, "post", &p, "legal").await;

    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(read(&rig, READ_POST, &p).await["removal"]["by"], "PLATFORM");
    assert_eq!(
        units_of(&rig, sol.id).await,
        [unit("platform-legal", "cogra")]
    );
}

/// The author's edit would put words back over CoGra's mark.
///
/// An edit of a piece CoGra removed is refused at the id.
/// ´claim:removal:by-cogra-no-edit-after-cogra-removed-it´
#[sqlx::test(migrations = "../../migrations")]
async fn a_removed_piece_takes_no_edit(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "Goes.", &[]).await;
    let c = comment(&rig, &sol, &p, "Goes too.").await;
    let ids = [
        ordered(&rig, "post", &p, "rules").await,
        ordered(&rig, "comment", &c, "rules").await,
    ];
    assert_eq!(tick(&rig).await, finished(&ids));

    for (mutation, input) in [
        (
            PREPARE_POST_EDIT,
            json!({ "id": p, "title": "Back", "content": "Back again?" }),
        ),
        (
            PREPARE_COMMENT_EDIT,
            json!({ "id": c, "content": "Back again?" }),
        ),
    ] {
        let refused = prepared(&rig, &sol, mutation, input).await;
        assert_eq!(refused["userErrors"][0]["code"], "BAD_INPUT", "{refused}");
        assert_eq!(refused["userErrors"][0]["field"], json!(["id"]));
        assert_eq!(refused["writes"], Value::Null, "{refused}");
    }
}

/// Two pictures, one of them in a second post as well: the first is held
/// with the archive, the second still serves the other post.
///
/// A removed piece's pictures are held unless another piece still shows them.
/// ´claim:removal:by-cogra-pictures-held-unless-shown-elsewhere´
#[sqlx::test(migrations = "../../migrations")]
async fn pictures_are_held_unless_another_piece_shows_them(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let only_here = asset(&rig.pool, sol.id, 0x31, "4:5").await;
    let shared = asset(&rig.pool, sol.id, 0x32, "4:5").await;
    let p = post(&rig, &sol, "Two pictures.", &[only_here, shared]).await;
    let other = post(&rig, &sol, "One again.", &[shared]).await;
    let id = ordered(&rig, "post", &p, "legal").await;

    assert_eq!(tick(&rig).await, finished(&[id]));
    let held: Vec<bool> = sqlx::query_scalar(
        "SELECT held_at IS NOT NULL FROM media_attachments
         WHERE id = ANY($1) ORDER BY id = $2",
    )
    .bind(&[only_here, shared][..])
    .bind(shared)
    .fetch_all(&rig.pool)
    .await
    .expect("assets");
    assert_eq!(held, [true, false]);
    assert_eq!(read(&rig, READ_POST, &p).await["attachments"], json!([]));
    assert_eq!(
        read(&rig, READ_POST, &other).await["attachments"][0]["id"],
        shared.to_string()
    );
}

/// The gallery of an edit or a post, as its input takes it.
fn gallery(pictures: &[Uuid]) -> Vec<Value> {
    pictures
        .iter()
        .enumerate()
        .map(|(i, id)| json!({ "mediaId": id.to_string(), "displayOrder": i, "isCover": i == 0 }))
        .collect()
}

/// Prepares an edit and leaves it unsigned; its staged row.
async fn drafted(rig: &WireRig, m: &Member, input: Value) -> Uuid {
    let edit = prepared(rig, m, PREPARE_POST_EDIT, input).await;
    no_errors(&edit);
    edit["writes"][0]["id"]
        .as_str()
        .expect("id")
        .parse()
        .expect("uuid")
}

/// The author's signature on a draft, as the relay records it before it
/// asks the host for the seal: from here on readers see the words. The
/// instant its row carries.
async fn on_screen(rig: &WireRig, m: &Member, staged_id: Uuid) -> DateTime<Utc> {
    let write = staged::load(&rig.pool, staged_id).await.expect("loads");
    let pre = PreSignedParts::from(&PreSigned::sign(&m.key, write.proposal.clone()));
    let at = staged::record_pre_signed(&rig.pool, staged_id, &pre)
        .await
        .expect("the leg is recorded");
    api::content::stage_pending(&rig.pool, &write, at)
        .await
        .expect("the words are on screen");
    at
}

/// Holds a staged row, as anything that works on the write does.
async fn holding(rig: &WireRig, staged_id: Uuid) -> sqlx::Transaction<'static, sqlx::Postgres> {
    let mut gate = rig.pool.begin().await.expect("begin");
    sqlx::query("SELECT 1 FROM staged_writes WHERE id = $1 FOR UPDATE")
        .bind(staged_id)
        .execute(&mut *gate)
        .await
        .expect("holds the row");
    gate
}

/// Returns once `n` statements wait on a lock, read from PostgreSQL's own
/// view, so a race that never happened fails instead of passing.
async fn until_waiting(rig: &WireRig, n: i64) {
    for _ in 0..1500 {
        let waiting: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'",
        )
        .fetch_one(&rig.pool)
        .await
        .expect("reads pg_stat_activity");
        if waiting >= n {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("never {n} waiting at the gate");
}

/// Which of the assets left the public store for the archive.
async fn held(rig: &WireRig, assets: &[Uuid]) -> Vec<bool> {
    let mut all = Vec::new();
    for id in assets {
        all.push(
            sqlx::query_scalar("SELECT held_at IS NOT NULL FROM media_attachments WHERE id = $1")
                .bind(id)
                .fetch_one(&rig.pool)
                .await
                .expect("the asset"),
        );
    }
    all
}

/// Runs the order while the author signs an edit it knows as a draft: the
/// run waits at `first`, another draft of the piece, and `edit` comes on
/// screen in that moment. The run reaps the edit's bytes, does not know its
/// row and leaves it reading.
async fn signed_during_the_run(rig: &WireRig, m: &Member, id: Uuid, first: Uuid, edit: Uuid) {
    let gate = holding(rig, first).await;
    let (ran, ()) = tokio::join!(tick(rig), async {
        until_waiting(rig, 1).await;
        on_screen(rig, m, edit).await;
        gate.rollback().await.expect("opens the gate");
    });
    assert_eq!(ran.still_read, [id], "{ran:?}");
    assert_eq!(readable_versions(rig, id).await, 1);
}

/// The run reads the piece's acts and waits at the first of them, a draft
/// held by the gate. In that moment the author signs an edit the run knows
/// as a draft too: it reaps the edit's bytes and does not know its row, so
/// the edit reads on and shows its pictures. The first tick sees that and
/// stays open. The second finds no bytes left that would name a picture.
/// In the second round the edit expires between the ticks and takes its
/// row with it.
///
/// The picture only the edit shows and the one it shares with the post are
/// held all the same, and the one another post shows is not.
///
/// The pictures of an edit signed while the run works are held before the order ends.
/// ´claim:removal:by-cogra-pictures-of-a-late-edit-are-held´
#[sqlx::test(migrations = "../../migrations")]
async fn the_pictures_of_an_edit_signed_during_the_run_are_held(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    for (round, expires) in [(0x40, false), (0x50, true)] {
        let in_both = asset(&rig.pool, sol.id, round, "4:5").await;
        let elsewhere = asset(&rig.pool, sol.id, round + 1, "4:5").await;
        let in_edit = asset(&rig.pool, sol.id, round + 2, "4:5").await;
        let pictures = [in_both, elsewhere, in_edit];
        let p = post(&rig, &sol, "One.", &pictures[..2]).await;
        let other = post(&rig, &sol, "Another.", &[elsewhere]).await;
        let first = drafted(
            &rig,
            &sol,
            json!({ "id": p, "title": "T", "content": "Two." }),
        )
        .await;
        let edit = drafted(
            &rig,
            &sol,
            json!({ "id": p, "title": "T", "description": "Three.",
                    "attachments": gallery(&pictures) }),
        )
        .await;
        let id = ordered(&rig, "post", &p, "legal").await;

        signed_during_the_run(&rig, &sol, id, first, edit).await;
        if expires {
            staged::expire_one(&rig.pool, edit, 0)
                .await
                .expect("the row goes");
            sqlx::query("DELETE FROM staged_writes WHERE id = $1")
                .bind(edit)
                .execute(&rig.pool)
                .await
                .expect("the write goes");
        }

        assert_eq!(tick(&rig).await, finished(&[id]), "expires {expires}");
        assert_eq!(readable_versions(&rig, id).await, 0, "expires {expires}");
        assert_eq!(
            held(&rig, &pictures).await,
            [true, false, true],
            "expires {expires}"
        );
        assert_eq!(
            read(&rig, READ_POST, &other).await["attachments"][0]["id"],
            elsewhere.to_string(),
            "expires {expires}"
        );
    }
}

/// A post and two edits of it: one stays a draft, the other is signed as
/// the run works. In the second round that edit expires between the ticks,
/// and then nothing the run finds is the current version any more.
///
/// The mark carries the moment CoGra removed the piece, never the moment a version was written.
/// ´claim:removal:by-cogra-the-mark-carries-the-removals-moment´
#[sqlx::test(migrations = "../../migrations")]
async fn the_mark_carries_the_moment_of_the_removal(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    for expires in [false, true] {
        let p = post(&rig, &sol, "One.", &[]).await;
        let first = drafted(&rig, &sol, edit_input(&p, &[])).await;
        let edit = drafted(&rig, &sol, edit_input(&p, &[])).await;
        let id = ordered(&rig, "post", &p, "legal").await;
        signed_during_the_run(&rig, &sol, id, first, edit).await;
        if expires {
            staged::expire_one(&rig.pool, edit, 0)
                .await
                .expect("expires");
        }
        assert_eq!(tick(&rig).await, finished(&[id]), "expires {expires}");

        let mark = read(&rig, READ_POST, &p).await["removal"].clone();
        assert_eq!(mark["by"], "PLATFORM", "expires {expires}");
        let (from, until) = run_of(&rig, id).await;
        let at = instant(&mark["at"]);
        assert!(
            from <= at && Some(at) <= until,
            "expires {expires}: ordered {from}, marked {at}, finished {until:?}"
        );
    }
}

/// The author removed an edit before it landed, and their mark stands over
/// the first version. The run takes that version and stops before its end;
/// the edit expires; the next run ends. The piece had the author's mark all
/// along and keeps it.
///
/// A mark the author's removal left is never covered by CoGra's, also when the edit under it expires during the run.
/// ´claim:removal:by-cogra-an-expiry-during-the-run-keeps-the-mark´
#[sqlx::test(migrations = "../../migrations")]
async fn an_expiry_during_the_run_keeps_the_authors_mark(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    let edit = drafted(&rig, &sol, edit_input(&p, &[])).await;
    on_screen(&rig, &sol, edit).await;
    let write = staged::load(&rig.pool, edit).await.expect("loads");
    let act = json!(write.proposal.body.act_id().to_string());
    removed_by_author(&rig, &sol, &act, false).await;
    let mark = read(&rig, READ_POST, &p).await["removal"].clone();
    assert_eq!(mark["by"], "AUTHOR", "{mark}");

    let id = ordered(&rig, "post", &p, "legal").await;
    sql(
        &rig,
        "CREATE FUNCTION fails() RETURNS trigger LANGUAGE plpgsql AS
             $$ BEGIN RAISE EXCEPTION 'injected'; END $$;
         CREATE TRIGGER fails BEFORE UPDATE ON content_removals FOR EACH ROW
             EXECUTE FUNCTION fails();",
    )
    .await;
    assert_eq!(tick(&rig).await.failed, [id]);
    assert_eq!(readable_versions(&rig, id).await, 0);
    staged::expire_one(&rig.pool, edit, 0)
        .await
        .expect("expires");
    sql(&rig, "DROP TRIGGER fails ON content_removals").await;

    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(read(&rig, READ_POST, &p).await["removal"], mark);
}

/// An edit its author signed, on screen and not landed; its staged row.
async fn edit_on_screen(rig: &WireRig, m: &Member, kind: &str, id: &str, words: &str) -> Uuid {
    let (mutation, input) = match kind {
        "post" => (
            PREPARE_POST_EDIT,
            json!({ "id": id, "title": "T", "content": words }),
        ),
        _ => (PREPARE_COMMENT_EDIT, json!({ "id": id, "content": words })),
    };
    let edit = prepared(rig, m, mutation, input).await;
    no_errors(&edit);
    let staged_id = edit["writes"][0]["id"]
        .as_str()
        .expect("id")
        .parse()
        .expect("uuid");
    on_screen(rig, m, staged_id).await;
    staged_id
}

/// The author removes this one edit and no other version.
async fn edit_removed(rig: &WireRig, m: &Member, edit: Uuid) {
    let write = staged::load(&rig.pool, edit).await.expect("loads");
    let act = json!(write.proposal.body.act_id().to_string());
    removed_by_author(rig, m, &act, false).await;
}

async fn expired(rig: &WireRig, edit: Uuid) {
    staged::expire_one(&rig.pool, edit, 0)
        .await
        .expect("expires");
}

/// Runs the order up to the version with these words and no further.
async fn stopped_at(rig: &WireRig, kind: &str, id: Uuid, words: &str) {
    fail_on(rig, kind, words).await;
    assert_eq!(tick(rig).await.failed, [id]);
    sql(
        rig,
        &format!("DROP TRIGGER fails ON {kind}_versions; DROP FUNCTION fails"),
    )
    .await;
}

/// Runs the order over every version and stops before its end.
async fn stopped_before_the_end(rig: &WireRig, id: Uuid) {
    sql(
        rig,
        "CREATE FUNCTION fails() RETURNS trigger LANGUAGE plpgsql AS
             $$ BEGIN RAISE EXCEPTION 'injected'; END $$;
         CREATE TRIGGER fails BEFORE UPDATE ON content_removals FOR EACH ROW
             EXECUTE FUNCTION fails();",
    )
    .await;
    assert_eq!(tick(rig).await.failed, [id]);
    assert_eq!(readable_versions(rig, id).await, 0);
    sql(
        rig,
        "DROP TRIGGER fails ON content_removals; DROP FUNCTION fails",
    )
    .await;
}

/// The author's mark went out of sight with the edit it stood over, before
/// the order. The run takes the first version behind a newer edit, and that
/// edit expires before the run takes it: for a moment the old mark shows
/// again. The end gives the piece CoGra's.
///
/// A mark the piece no longer wore at the order does not stand in for CoGra's.
/// ´claim:removal:by-cogra-a-mark-not-worn-at-the-order-does-not-count´
#[sqlx::test(migrations = "../../migrations")]
async fn a_mark_not_worn_at_the_order_does_not_count(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let thread = post(&rig, &sol, "A thread.", &[]).await;
    for (kind, query) in [("post", READ_POST), ("comment", READ_COMMENT)] {
        let p = match kind {
            "post" => post(&rig, &sol, "One.", &[]).await,
            _ => comment(&rig, &sol, &thread, "One.").await,
        };
        let removed = edit_on_screen(&rig, &sol, kind, &p, "Two.").await;
        edit_removed(&rig, &sol, removed).await;
        let old = read(&rig, query, &p).await["removal"].clone();
        assert_eq!(old["by"], "AUTHOR", "{kind}: {old}");
        expired(&rig, removed).await;
        assert_eq!(read(&rig, query, &p).await["removal"], Value::Null);

        let late = edit_on_screen(&rig, &sol, kind, &p, "Three.").await;
        let id = ordered(&rig, kind, &p, "legal").await;
        stopped_at(&rig, kind, id, "Three.").await;
        expired(&rig, late).await;
        assert_eq!(read(&rig, query, &p).await["removal"], old, "{kind}");

        assert_eq!(tick(&rig).await, finished(&[id]), "{kind}");
        let mark = read(&rig, query, &p).await["removal"].clone();
        assert_eq!(mark["by"], "PLATFORM", "{kind}: {mark}");
        let (from, until) = run_of(&rig, id).await;
        let at = instant(&mark["at"]);
        assert!(from <= at && Some(at) <= until, "{kind}: {mark}");
    }
}

/// The run has taken the first version when the author removes the edit
/// after it, and then the edit expires.
///
/// A mark the author writes while the run works stands.
/// ´claim:removal:by-cogra-a-mark-written-during-the-run-stands´
#[sqlx::test(migrations = "../../migrations")]
async fn a_mark_the_author_writes_during_the_run_stands(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    let edit = edit_on_screen(&rig, &sol, "post", &p, "Two.").await;
    let id = ordered(&rig, "post", &p, "legal").await;
    stopped_at(&rig, "post", id, "Two.").await;
    edit_removed(&rig, &sol, edit).await;
    let mark = read(&rig, READ_POST, &p).await["removal"].clone();
    assert_eq!(mark["by"], "AUTHOR", "{mark}");
    expired(&rig, edit).await;

    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(read(&rig, READ_POST, &p).await["removal"], mark);
}

/// The author's removal begins first and waits while the order is written.
/// Its mark carries the moment it began, before the order, and is written
/// after it.
///
/// A removal that was under way as the order was written leaves a mark that stands.
/// ´claim:removal:by-cogra-a-removal-under-way-at-the-order´
#[sqlx::test(migrations = "../../migrations")]
async fn a_removal_under_way_at_the_order_keeps_its_mark(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    let edit = edit_on_screen(&rig, &sol, "post", &p, "Two.").await;
    let gate = holding(&rig, edit).await;
    let ((), id) = tokio::join!(edit_removed(&rig, &sol, edit), async {
        until_waiting(&rig, 1).await;
        let id = ordered(&rig, "post", &p, "legal").await;
        gate.rollback().await.expect("opens the gate");
        id
    });
    let mark = read(&rig, READ_POST, &p).await["removal"].clone();
    assert_eq!(mark["by"], "AUTHOR", "{mark}");
    assert!(instant(&mark["at"]) < run_of(&rig, id).await.0, "{mark}");
    stopped_before_the_end(&rig, id).await;
    expired(&rig, edit).await;

    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(read(&rig, READ_POST, &p).await["removal"], mark);
}

/// Two versions landed, and the author's mark stands over an edit that did
/// not. The run takes the first version, the edit expires, and the second
/// version reads again until the run takes it.
///
/// A version that reads again after the author's mark expired is taken under CoGra's mark.
/// ´claim:removal:by-cogra-a-version-that-reads-again´
#[sqlx::test(migrations = "../../migrations")]
async fn a_version_that_reads_again_during_the_run_wears_cogras_mark(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    edited(&rig, &sol, &p, "Two.").await;
    let edit = edit_on_screen(&rig, &sol, "post", &p, "Three.").await;
    edit_removed(&rig, &sol, edit).await;
    assert_eq!(read(&rig, READ_POST, &p).await["removal"]["by"], "AUTHOR");
    let id = ordered(&rig, "post", &p, "legal").await;
    stopped_at(&rig, "post", id, "Two.").await;
    expired(&rig, edit).await;
    assert_eq!(read(&rig, READ_POST, &p).await["removal"], Value::Null);

    assert_eq!(tick(&rig).await, finished(&[id]));
    let mark = read(&rig, READ_POST, &p).await["removal"].clone();
    assert_eq!(mark["by"], "PLATFORM", "{mark}");
    let (from, until) = run_of(&rig, id).await;
    let at = instant(&mark["at"]);
    assert!(from <= at && Some(at) <= until, "{mark}");
}

/// Two edits signed after the order. The run takes the first behind the
/// second, and the second expires: the current version is one CoGra
/// blanked, newer than any mark, and it carries the moment it was written.
/// In the second round the piece wore the author's mark at the order, and
/// the edit under that mark expired before the run.
///
/// An edit CoGra blanked is no mark, and a mark behind it does not count as worn.
/// ´claim:removal:by-cogra-a-blanked-edit-is-no-mark´
#[sqlx::test(migrations = "../../migrations")]
async fn a_blanked_edit_is_no_mark(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    for marked in [false, true] {
        let p = post(&rig, &sol, "One.", &[]).await;
        let mut worn = None;
        if marked {
            let edit = edit_on_screen(&rig, &sol, "post", &p, "Two.").await;
            edit_removed(&rig, &sol, edit).await;
            worn = Some(edit);
        }
        let id = ordered(&rig, "post", &p, "legal").await;
        if let Some(edit) = worn {
            expired(&rig, edit).await;
        }
        let words = |words: &str| json!({ "id": p, "title": "T", "content": words });
        let first = drafted(&rig, &sol, words("Three.")).await;
        let last = drafted(&rig, &sol, words("Four.")).await;
        on_screen(&rig, &sol, first).await;
        on_screen(&rig, &sol, last).await;
        stopped_at(&rig, "post", id, "Four.").await;
        expired(&rig, last).await;
        let taken: DateTime<Utc> = sqlx::query_scalar("SELECT NOW()")
            .fetch_one(&rig.pool)
            .await
            .expect("the database's clock");

        assert_eq!(tick(&rig).await, finished(&[id]), "marked {marked}");
        let mark = read(&rig, READ_POST, &p).await["removal"].clone();
        assert_eq!(mark["by"], "PLATFORM", "marked {marked}: {mark}");
        assert!(taken <= instant(&mark["at"]), "marked {marked}: {mark}");
    }
}

/// An edit's input, with pictures or without.
fn edit_input(post: &str, pictures: &[Uuid]) -> Value {
    let field = if pictures.is_empty() {
        "content"
    } else {
        "description"
    };
    json!({ "id": post, "title": "T", field: "Late words.", "attachments": gallery(pictures) })
}

/// A post with one picture that its author signed and no epoch took yet;
/// its staged row.
async fn pending_post(rig: &WireRig, m: &Member, picture: Uuid) -> Uuid {
    let input = json!({
        "title": "A title",
        "description": "Pending.",
        "license": { "attribution": 1.0, "provenance": 0.0 },
        "pDirected": 0.1,
        "attachments": gallery(&[picture]),
    });
    let prepared = prepared(rig, m, PREPARE_POST, input).await;
    no_errors(&prepared);
    let staged_id = prepared["writes"][0]["id"]
        .as_str()
        .expect("id")
        .parse()
        .expect("uuid");
    on_screen(rig, m, staged_id).await;
    staged_id
}

/// Ends the order's run, and lets `expiring` expire inside it: the end
/// waits as it holds `gate`, a picture of the piece that is not held yet,
/// and goes on once the expiry is committed.
async fn ended_while_expiring(rig: &WireRig, id: Uuid, gate: Uuid, expiring: Uuid) -> Run {
    sqlx::query("UPDATE media_attachments SET held_at = NULL WHERE id = $1")
        .bind(gate)
        .execute(&rig.pool)
        .await
        .expect("a picture still to hold");
    sql(
        rig,
        &format!(
            "CREATE FUNCTION gate() RETURNS trigger LANGUAGE plpgsql AS
                 $$ BEGIN PERFORM pg_advisory_xact_lock(4711); RETURN NEW; END $$;
             CREATE TRIGGER gate BEFORE UPDATE ON media_attachments FOR EACH ROW
                 WHEN (OLD.id = '{gate}' AND NEW.held_at IS NOT NULL)
                 EXECUTE FUNCTION gate();"
        ),
    )
    .await;
    let order = content_removal::by_content(&rig.pool, id)
        .await
        .expect("reads")
        .expect("the order");
    let mut closed = rig.pool.begin().await.expect("begin");
    sqlx::query("SELECT pg_advisory_xact_lock(4711)")
        .execute(&mut *closed)
        .await
        .expect("closes the gate");
    let (run, ()) = tokio::join!(content_removal::finish(&rig.pool, &order), async {
        until_waiting(rig, 1).await;
        staged::expire_one(&rig.pool, expiring, 0)
            .await
            .expect("expires");
        closed.rollback().await.expect("opens the gate");
    });
    sql(
        rig,
        "DROP TRIGGER gate ON media_attachments; DROP FUNCTION gate",
    )
    .await;
    run.expect("ends")
}

/// The late edit still shows its picture as the end holds what nothing
/// shows, and has expired when the end looks for versions that read. The
/// order stays open, and the next tick holds the picture.
///
/// An edit that expires as the run ends keeps the order open until its picture is held.
/// ´claim:removal:by-cogra-an-edit-expiring-inside-the-end´
#[sqlx::test(migrations = "../../migrations")]
async fn an_edit_that_expires_inside_the_end_keeps_the_order_open(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let written = asset(&rig.pool, sol.id, 0x81, "4:5").await;
    let late = asset(&rig.pool, sol.id, 0x82, "4:5").await;
    let p = post(&rig, &sol, "One.", &[written]).await;
    let first = drafted(&rig, &sol, edit_input(&p, &[])).await;
    let edit = drafted(&rig, &sol, edit_input(&p, &[late])).await;
    let id = ordered(&rig, "post", &p, "legal").await;
    signed_during_the_run(&rig, &sol, id, first, edit).await;

    let run = ended_while_expiring(&rig, id, written, edit).await;
    assert_eq!(
        (run.ended, held(&rig, &[written, late]).await),
        (false, vec![true, false]),
        "no order ends over a public picture nothing shows"
    );
    assert_eq!(run_of(&rig, id).await.1, None);
    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(held(&rig, &[written, late]).await, [true, true]);
}

/// The piece's picture stands in a second post as the end holds what
/// nothing shows, and that post has expired before the end is over.
///
/// A picture whose last other place goes as the run ends keeps the order open until it is held.
/// ´claim:removal:by-cogra-a-shared-picture-freed-inside-the-end´
#[sqlx::test(migrations = "../../migrations")]
async fn a_shared_picture_freed_inside_the_end_keeps_the_order_open(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let only_here = asset(&rig.pool, sol.id, 0x83, "4:5").await;
    let shared = asset(&rig.pool, sol.id, 0x84, "4:5").await;
    let p = post(&rig, &sol, "One.", &[only_here, shared]).await;
    let other = pending_post(&rig, &sol, shared).await;
    let id = ordered(&rig, "post", &p, "legal").await;
    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(held(&rig, &[only_here, shared]).await, [true, false]);
    sql(&rig, "UPDATE content_removals SET finished_at = NULL").await;

    let run = ended_while_expiring(&rig, id, only_here, other).await;
    assert_eq!(
        (run.ended, held(&rig, &[only_here, shared]).await),
        (false, vec![true, false]),
        "no order ends over a public picture nothing shows"
    );
    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(held(&rig, &[only_here, shared]).await, [true, true]);
}

/// CoGra removed a first post while a pending one still showed its picture,
/// and the pending one expired since. The picture is the first post's, and
/// the order for another post of the same author leaves it alone.
///
/// The run of one piece holds no picture of another piece of the same author.
/// ´claim:removal:by-cogra-only-the-pieces-own-pictures´
#[sqlx::test(migrations = "../../migrations")]
async fn a_run_holds_no_picture_of_another_piece(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let picture = asset(&rig.pool, sol.id, 0x85, "4:5").await;
    let removed = post(&rig, &sol, "One.", &[picture]).await;
    let pending = pending_post(&rig, &sol, picture).await;
    let first = ordered(&rig, "post", &removed, "legal").await;
    assert_eq!(tick(&rig).await, finished(&[first]));
    staged::expire_one(&rig.pool, pending, 0)
        .await
        .expect("expires");

    let own = asset(&rig.pool, sol.id, 0x86, "4:5").await;
    let p = post(&rig, &sol, "Another.", &[own]).await;
    let id = ordered(&rig, "post", &p, "legal").await;
    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(held(&rig, &[own, picture]).await, [true, false]);
}

/// The other post's picture has the first post's id inside its digest, so
/// the other post's archive unit holds that id without naming the post. The
/// picture is public and shown by nothing, and is still not the first
/// post's.
///
/// An archive unit counts for the piece its envelope names, not for one whose id it merely holds.
/// ´claim:removal:by-cogra-a-unit-counts-for-the-piece-it-names´
#[sqlx::test(migrations = "../../migrations")]
async fn a_unit_that_only_holds_the_id_is_not_the_pieces(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    let id: Uuid = p.parse().expect("uuid");
    let picture = Uuid::new_v4();
    postgres_store::media::insert(
        &rig.pool,
        picture,
        sol.id,
        &[*id.as_bytes(), *id.as_bytes()].concat(),
        "sha256",
        &format!("{picture}.webp"),
        "image/webp",
        1024,
        &json!({ "v": 1, "aspect_ratio": "4:5" }),
        postgres_store::media::MediaScale::Post,
    )
    .await
    .expect("asset row");
    let other = post(&rig, &sol, "Two.", &[picture]).await;
    let pending = pending_post(&rig, &sol, picture).await;
    let first = ordered(&rig, "post", &other, "legal").await;
    assert_eq!(tick(&rig).await, finished(&[first]));
    staged::expire_one(&rig.pool, pending, 0)
        .await
        .expect("expires");
    let holds_the_id: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM retention_archive u
                        JOIN retention_archive_media m ON m.archive_id = u.id
                        WHERE m.media_id = $1
                          AND position(replace($2::text, '-', '')
                                       IN u.original_data->>'envelope') > 0)",
    )
    .bind(picture)
    .bind(id)
    .fetch_one(&rig.pool)
    .await
    .expect("reads");
    assert!(holds_the_id, "the fixture's unit holds the first post's id");

    ordered(&rig, "post", &p, "legal").await;
    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(held(&rig, &[picture]).await, [false]);
}

/// Two servers reach the end of one order at the same moment, for a post
/// and for a comment. The piece is removed and lacks its mark and the hold
/// on its picture, so there is something for each of them to do twice.
///
/// Two runs that end at once hold, mark and finish a piece once.
/// ´claim:removal:by-cogra-two-ends-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn two_ends_at_once_end_an_order_once(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let thread = post(&rig, &sol, "A thread.", &[]).await;
    let picture = asset(&rig.pool, sol.id, 0x87, "4:5").await;
    let p = post(&rig, &sol, "One.", &[picture]).await;
    let c = comment(&rig, &sol, &thread, "Two.").await;
    for (kind, id, pictures) in [("post", &p, vec![picture]), ("comment", &c, vec![])] {
        let id = ordered(&rig, kind, id, "rules").await;
        assert_eq!(tick(&rig).await, finished(&[id]), "{kind}");
        sql(
            &rig,
            &format!(
                "DELETE FROM {kind}_versions v USING content_removals r
                 WHERE v.{kind}_id = r.content_id AND r.content_id = '{id}'
                   AND v.created_at >= r.ordered_at;
                 UPDATE content_removals SET finished_at = NULL WHERE content_id = '{id}';
                 UPDATE media_attachments SET held_at = NULL WHERE id = '{picture}';"
            ),
        )
        .await;
        let order = content_removal::by_content(&rig.pool, id)
            .await
            .expect("reads")
            .expect("the order");

        let mut gate = rig.pool.begin().await.expect("begin");
        sqlx::query(&format!("SELECT 1 FROM {kind}s WHERE id = $1 FOR UPDATE"))
            .bind(id)
            .execute(&mut *gate)
            .await
            .expect("holds the piece");
        let (one, two, ()) = tokio::join!(
            content_removal::finish(&rig.pool, &order),
            content_removal::finish(&rig.pool, &order),
            async {
                until_waiting(&rig, 2).await;
                gate.rollback().await.expect("opens the gate");
            }
        );
        let (one, two) = (one.expect("ends"), two.expect("ends"));
        assert!(one.ended && two.ended, "{kind}");
        assert_eq!([one.held, two.held].concat(), pictures, "{kind}");
        let marks: i64 = sqlx::query_scalar(&format!(
            "SELECT COUNT(*) FROM {kind}_versions v
             JOIN content_removals r ON r.content_id = v.{kind}_id
             WHERE r.content_id = $1 AND v.created_at >= r.ordered_at"
        ))
        .bind(id)
        .fetch_one(&rig.pool)
        .await
        .expect("versions");
        assert_eq!(marks, 1, "{kind}: one mark");
        assert!(run_of(&rig, id).await.1.is_some(), "{kind}");
    }
}

/// Edits that were signed, on screen, never sealed and expired long ago:
/// one of a post and one of a comment that wait for CoGra's run, and one of
/// a post nobody ordered. The cleanup takes the last. The first two reach
/// the archive, and go at the first cleanup after the run.
///
/// The cleanup leaves the staged writes of a piece alone until its order has ended.
/// ´claim:removal:by-cogra-the-cleanup-waits-for-the-run´
#[sqlx::test(migrations = "../../migrations")]
async fn the_cleanup_waits_for_an_open_order(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let p = post(&rig, &sol, "One.", &[]).await;
    let c = comment(&rig, &sol, &p, "Two.").await;
    let other = post(&rig, &sol, "Three.", &[]).await;
    let mut writes = Vec::new();
    for (mutation, input) in [
        (PREPARE_POST_EDIT, edit_input(&p, &[])),
        (
            PREPARE_COMMENT_EDIT,
            json!({ "id": c, "content": "Late words." }),
        ),
        (PREPARE_POST_EDIT, edit_input(&other, &[])),
    ] {
        let edit = prepared(&rig, &sol, mutation, input).await;
        no_errors(&edit);
        let staged_id: Uuid = edit["writes"][0]["id"]
            .as_str()
            .expect("id")
            .parse()
            .expect("uuid");
        on_screen(&rig, &sol, staged_id).await;
        staged::expire_one(&rig.pool, staged_id, 0)
            .await
            .expect("expires");
        writes.push(staged_id);
    }
    let ids = [
        ordered(&rig, "post", &p, "legal").await,
        ordered(&rig, "comment", &c, "legal").await,
    ];

    let left = async || -> Vec<bool> {
        let mut all = Vec::new();
        for id in &writes {
            all.push(
                sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM staged_writes WHERE id = $1)")
                    .bind(id)
                    .fetch_one(&rig.pool)
                    .await
                    .expect("reads"),
            );
        }
        all
    };
    staged::reap_expired(&rig.pool, 1_000, 8)
        .await
        .expect("cleans up");
    assert_eq!(left().await, [true, true, false]);
    assert_eq!(tick(&rig).await, finished(&ids));
    let kept = unit("platform-legal", "cogra");
    assert_eq!(units_of(&rig, sol.id).await, vec![kept; 4]);
    staged::reap_expired(&rig.pool, 1_000, 8)
        .await
        .expect("cleans up");
    assert_eq!(left().await, [false, false, false]);
}

/// The author edited a picture away and then removed only the newest
/// version. Readers see the author's mark, and the first version still has
/// its words, its bytes and its public picture. The run takes them under
/// CoGra's name; what the author removed keeps the author's.
///
/// What an author's removal of the newest version left standing goes, and the author's mark stays.
/// ´claim:removal:by-cogra-the-rest-goes-under-the-authors-mark´
#[sqlx::test(migrations = "../../migrations")]
async fn the_rest_of_a_partly_removed_piece_goes(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let picture = asset(&rig.pool, sol.id, 0x61, "4:5").await;
    let p = post(&rig, &sol, "One.", &[picture]).await;
    edited(&rig, &sol, &p, "Two.").await;
    let newest: String = sqlx::query_scalar(
        "SELECT act_id FROM staged_writes WHERE actor_id = $1 AND family = 'publish'
         ORDER BY seq DESC LIMIT 1",
    )
    .bind(sol.id)
    .fetch_one(&rig.pool)
    .await
    .expect("the edit's act");
    removed_by_author(&rig, &sol, &json!(newest), false).await;
    let mark = read(&rig, READ_POST, &p).await["removal"].clone();
    assert_eq!(mark["by"], "AUTHOR", "{mark}");
    let id: Uuid = p.parse().expect("uuid");
    assert_eq!(readable_versions(&rig, id).await, 1);
    assert_eq!(held(&rig, &[picture]).await, [false]);

    ordered(&rig, "post", &p, "legal").await;
    assert_eq!(tick(&rig).await, finished(&[id]));
    assert_eq!(readable_versions(&rig, id).await, 0);
    assert_eq!(held(&rig, &[picture]).await, [true]);
    assert_eq!(read(&rig, READ_POST, &p).await["removal"], mark);
    assert_eq!(
        units_of(&rig, sol.id).await,
        [
            unit("platform-legal", "cogra"),
            unit("user-content-removal", &sol.id.to_string()),
        ]
    );
}

/// Two servers' executors take the same order at once: both have read the
/// post and wait at its first act when the gate opens.
///
/// Two executors on one order archive and mark the piece once.
/// ´claim:removal:by-cogra-two-executors-do-it-once´
#[sqlx::test(migrations = "../../migrations")]
async fn two_executors_at_once_remove_a_piece_once(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let picture = asset(&rig.pool, sol.id, 0x71, "4:5").await;
    let p = post(&rig, &sol, "One.", &[picture]).await;
    let draft = drafted(
        &rig,
        &sol,
        json!({ "id": p, "title": "T", "content": "Two." }),
    )
    .await;
    let id = ordered(&rig, "post", &p, "rules").await;

    let gate = holding(&rig, draft).await;
    let (one, two, ()) = tokio::join!(tick(&rig), tick(&rig), async {
        until_waiting(&rig, 2).await;
        gate.rollback().await.expect("opens the gate");
    });
    assert_eq!((one, two), (finished(&[id]), finished(&[id])));
    assert_eq!(
        units_of(&rig, sol.id).await,
        [unit("platform-rules", "cogra")]
    );
    let marks: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM post_versions
         WHERE post_id = $1 AND redaction_reason = 'platform-rules'",
    )
    .bind(id)
    .fetch_one(&rig.pool)
    .await
    .expect("versions");
    assert_eq!(marks, 2, "the blanked version and one mark");
    assert_eq!(held(&rig, &[picture]).await, [true]);
    assert_eq!(tick(&rig).await, Tick::default());
}

/// Two orders fail at every try. The tick counts the one that is older
/// than the bound, by its class, and says nothing yet about the new one.
///
/// An order still open past the bound is counted by its class at every tick.
/// ´claim:removal:by-cogra-an-overdue-order-is-counted´
#[sqlx::test(migrations = "../../migrations")]
async fn an_order_that_does_not_finish_is_counted(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let sol = member(&rig, "sol").await;
    let old = post(&rig, &sol, "Fails.", &[]).await;
    let new = post(&rig, &sol, "Fails.", &[]).await;
    let old_id = ordered(&rig, "post", &old, "legal").await;
    let new_id = ordered(&rig, "post", &new, "legal").await;
    fail_on(&rig, "post", "Fails.").await;
    sqlx::query(
        "UPDATE content_removals SET ordered_at = NOW() - INTERVAL '6 minutes'
         WHERE content_id = $1",
    )
    .bind(old_id)
    .execute(&rig.pool)
    .await
    .expect("ages");

    let ran = tick(&rig).await;
    assert_eq!(ran.failed, [old_id, new_id]);
    assert_eq!(ran.overdue, [("storage", 1)].into_iter().collect());

    sql(&rig, "DROP TRIGGER fails ON post_versions").await;
    assert_eq!(tick(&rig).await, finished(&[old_id, new_id]));
}
