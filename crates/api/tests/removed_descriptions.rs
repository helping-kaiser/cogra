//! A picture's description is the author's own text (erasure.md §1,
//! data-model.md "Display-content versioning"): when a post, a comment or
//! one revision is removed, and when a deletion takes the account's
//! content with it, the descriptions go with the words, while the
//! placements stay. Every request goes through the real router; a
//! deletion runs by the executor's own tick. Requires a live Postgres
//! (`make up`).

use api::l1::StandInBoundary;
use api::media::MediaAreas;
use api::ratelimit::RateLimitConfig;
use common::l1::client::ActorKey;
use postgres_store::PgPool;
use serde_json::{Value, json};
use uuid::Uuid;

mod rig;
use rig::WireRig;

const PREPARE_POST: &str = "mutation($input: PreparePostInput!) {
    preparePost(input: $input) {
        node writes { id canonicalProposal } userErrors { code message field }
    }
}";
const PREPARE_POST_EDIT: &str = "mutation($input: PreparePostEditInput!) {
    preparePostEdit(input: $input) {
        node writes { id canonicalProposal } userErrors { code message field }
    }
}";
const PREPARE_COMMENT: &str = "mutation($input: PrepareCommentInput!) {
    prepareComment(input: $input) {
        node writes { id canonicalProposal } userErrors { code message field }
    }
}";
const PREPARE_COMMENT_EDIT: &str = "mutation($input: PrepareCommentEditInput!) {
    prepareCommentEdit(input: $input) {
        node writes { id canonicalProposal } userErrors { code message field }
    }
}";
const REMOVE: &str = "mutation($input: RemoveContentInput!) {
    removeContent(input: $input) {
        records { id } userErrors { code message field }
    }
}";
const REQUEST_DELETION: &str = "mutation($input: RequestAccountDeletionInput!) {
    requestAccountDeletion(input: $input) { userErrors { code } }
}";
const CONFIRM_DELETION: &str = "mutation($input: ConfirmAccountDeletionInput!) {
    confirmAccountDeletion(input: $input) { userErrors { code } }
}";
const READ_POST: &str = "query($id: UUID!) { post(id: $id) {
    genesisRecordId attachments { altText } removal { by }
} }";
const READ_COMMENT: &str = "query($id: UUID!) { comment(id: $id) {
    genesisRecordId attachments { altText } removal { by }
} }";

/// A seeded member, signed in.
struct Member {
    id: Uuid,
    key: ActorKey,
    email: String,
    token: String,
}

fn rig(pool: PgPool) -> WireRig {
    WireRig::new(pool, RateLimitConfig::unlimited())
}

async fn member(rig: &WireRig, handle: &str) -> Member {
    let email = format!("{handle}@example.com");
    let (id, key) = rig.seed_member(handle, &email).await;
    let token = rig.log_in(&email).await;
    Member {
        id,
        key,
        email,
        token,
    }
}

fn no_errors(payload: &Value) {
    assert_eq!(payload["userErrors"], json!([]), "refused: {payload}");
}

/// An image asset row of this author's, without the byte pipeline: what
/// binds it to a manifest is its digest.
async fn asset(rig: &WireRig, author: Uuid, fill: u8) -> Uuid {
    let id = Uuid::new_v4();
    postgres_store::media::insert(
        &rig.pool,
        id,
        author,
        &[fill; 32],
        "sha256",
        &format!("{id}.webp"),
        "image/webp",
        1024,
        &json!({ "v": 1, "aspect_ratio": "4:5" }),
        postgres_store::media::MediaScale::Post,
    )
    .await
    .expect("asset row");
    id
}

/// One described picture, as a gallery of its own.
fn described(picture: Uuid, description: &str) -> Value {
    json!([{ "mediaId": picture.to_string(), "displayOrder": 0, "altText": description }])
}

/// Prepares the input under `verb` and signs what it staged; the node id.
/// Nothing lands before the next epoch is ingested.
async fn signed(rig: &WireRig, m: &Member, query: &str, verb: &str, input: Value) -> String {
    let prepared = rig
        .gql(Some(&m.token), query, json!({ "input": input }))
        .await;
    let payload = &prepared[verb];
    no_errors(payload);
    rig.sign_prepared(&m.token, &m.key, &payload["writes"])
        .await;
    payload["node"].as_str().expect("node").to_string()
}

/// A landed post showing one described picture.
async fn post(rig: &WireRig, m: &Member, picture: Uuid, description: &str) -> String {
    let input = json!({
        "title": "Harbour",
        "description": "Three pictures.",
        "license": { "attribution": 1.0, "provenance": 0.0 },
        "pDirected": 0.1,
        "attachments": described(picture, description),
    });
    let id = signed(rig, m, PREPARE_POST, "preparePost", input).await;
    rig.close_and_ingest().await;
    id
}

/// An edit of the post, signed and in flight.
async fn edit_post(rig: &WireRig, m: &Member, id: &str, picture: Uuid, description: &str) {
    let input = json!({
        "id": id,
        "title": "Harbour",
        "description": "Edited.",
        "attachments": described(picture, description),
    });
    signed(rig, m, PREPARE_POST_EDIT, "preparePostEdit", input).await;
}

/// A landed comment showing one described picture.
async fn comment(
    rig: &WireRig,
    m: &Member,
    target: &str,
    picture: Uuid,
    description: &str,
) -> String {
    let input = json!({
        "target": target,
        "content": "Mine too.",
        "license": { "attribution": 0.0, "provenance": 0.0 },
        "pDirected": 0.1,
        "pInterest": 0.5,
        "attachments": described(picture, description),
    });
    let id = signed(rig, m, PREPARE_COMMENT, "prepareComment", input).await;
    rig.close_and_ingest().await;
    id
}

/// An edit of the comment, signed and in flight.
async fn edit_comment(rig: &WireRig, m: &Member, id: &str, picture: Uuid, description: &str) {
    let input = json!({
        "id": id,
        "content": "Mine too, edited.",
        "attachments": described(picture, description),
    });
    signed(rig, m, PREPARE_COMMENT_EDIT, "prepareCommentEdit", input).await;
}

async fn read_post(rig: &WireRig, id: &str) -> Value {
    rig.gql(None, READ_POST, json!({ "id": id })).await["post"].clone()
}

async fn read_comment(rig: &WireRig, id: &str) -> Value {
    rig.gql(None, READ_COMMENT, json!({ "id": id })).await["comment"].clone()
}

/// Removes by a node's genesis record, as the read serves it.
async fn remove(rig: &WireRig, m: &Member, read: &Value, include_revisions: bool) {
    let record = read["genesisRecordId"].as_str().expect("genesis record");
    let removed = rig
        .gql(
            Some(&m.token),
            REMOVE,
            json!({ "input": { "record": record, "includeRevisions": include_revisions }}),
        )
        .await;
    no_errors(&removed["removeContent"]);
}

/// The stored description of every placement a post's versions carry,
/// oldest version first. A placement whose text is gone answers `None`.
async fn post_descriptions(rig: &WireRig, id: &str) -> Vec<Option<String>> {
    sqlx::query_scalar(
        "SELECT a.alt_text FROM post_attachments a
         JOIN post_versions v ON v.version_id = a.post_version_id
         WHERE v.post_id = $1 ORDER BY v.version_id, a.display_order",
    )
    .bind(id.parse::<Uuid>().expect("uuid"))
    .fetch_all(&rig.pool)
    .await
    .expect("placements")
}

/// The comment side of [`post_descriptions`].
async fn comment_descriptions(rig: &WireRig, id: &str) -> Vec<Option<String>> {
    sqlx::query_scalar(
        "SELECT a.alt_text FROM comment_attachments a
         JOIN comment_versions v ON v.version_id = a.comment_version_id
         WHERE v.comment_id = $1 ORDER BY v.version_id, a.display_order",
    )
    .bind(id.parse::<Uuid>().expect("uuid"))
    .fetch_all(&rig.pool)
    .await
    .expect("placements")
}

fn said(words: &[&str]) -> Vec<Option<String>> {
    words.iter().map(|w| Some((*w).to_string())).collect()
}

/// Every table of CoGra's own with a row that holds `marker`, as text or
/// as the bytes of a payload. The Layer 1 stand-in's tables are not
/// CoGra's and are left out.
async fn tables_holding(rig: &WireRig, marker: &str) -> Vec<String> {
    let tables: Vec<String> = sqlx::query_scalar(
        "SELECT table_name::TEXT FROM information_schema.tables
         WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'
           AND table_name NOT LIKE 'l1\\_%'
         ORDER BY table_name",
    )
    .fetch_all(&rig.pool)
    .await
    .expect("catalog");
    let bytes: String = marker.bytes().map(|b| format!("{b:02x}")).collect();
    let mut holding = Vec::new();
    for table in tables {
        let rows: i64 = sqlx::query_scalar(&format!(
            "SELECT COUNT(*) FROM \"{table}\" t
             WHERE t::TEXT ILIKE '%' || $1 || '%' OR t::TEXT LIKE '%' || $2 || '%'"
        ))
        .bind(marker)
        .bind(&bytes)
        .fetch_one(&rig.pool)
        .await
        .unwrap_or_else(|e| panic!("{table}: {e}"));
        if rows > 0 {
            holding.push(table);
        }
    }
    holding
}

/// Requests, confirms and executes a deletion that takes the account's
/// content with it.
async fn delete_with_content(rig: &WireRig, m: &Member) {
    let requested = rig
        .gql(
            Some(&m.token),
            REQUEST_DELETION,
            json!({ "input": { "includeContent": true } }),
        )
        .await;
    no_errors(&requested["requestAccountDeletion"]);
    let link = rig.mailer.latest_token_for(&m.email);
    let confirmed = rig
        .gql(
            None,
            CONFIRM_DELETION,
            json!({ "input": { "deletionToken": link } }),
        )
        .await;
    no_errors(&confirmed["confirmAccountDeletion"]);
    sqlx::query(
        "UPDATE auth_account_deletions SET scheduled_for = NOW() - INTERVAL '1 second'
         WHERE user_id = $1 AND scheduled_for IS NOT NULL",
    )
    .bind(m.id)
    .execute(&rig.pool)
    .await
    .expect("backdates");
    let tick = api::deletion::tick(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
    )
    .await
    .expect("ticks");
    assert_eq!(tick.executed, vec![m.id], "the executor ran: {tick:?}");
}

/// A post with a landed version, a landed edit and an edit still in
/// flight is removed: no version keeps a description, every placement is
/// still there, and the edit that lands afterwards brings no text back.
///
/// A removed post keeps its pictures' placements and none of their descriptions.
/// ´claim:removal:a-removed-posts-descriptions-go´
#[sqlx::test(migrations = "../../migrations")]
async fn a_removed_posts_picture_descriptions_go_with_its_words(pool: PgPool) {
    let rig = rig(pool);
    let ada = member(&rig, "ada").await;
    let picture = asset(&rig, ada.id, 1).await;
    let id = post(&rig, &ada, picture, "Ada at the pier").await;
    edit_post(&rig, &ada, &id, picture, "Ada on the pier").await;
    rig.close_and_ingest().await;
    edit_post(&rig, &ada, &id, picture, "Ada by the boats").await;
    assert_eq!(
        post_descriptions(&rig, &id).await,
        said(&["Ada at the pier", "Ada on the pier", "Ada by the boats"])
    );

    let before = read_post(&rig, &id).await;
    remove(&rig, &ada, &before, true).await;

    assert_eq!(
        post_descriptions(&rig, &id).await,
        vec![None, None, None],
        "each version keeps its placement, without the text"
    );
    rig.close_and_ingest().await;
    assert_eq!(
        post_descriptions(&rig, &id).await,
        vec![None, None, None],
        "the edit that landed after the removal brought nothing back"
    );
    let read = read_post(&rig, &id).await;
    assert_eq!(read["removal"]["by"], "AUTHOR", "{read}");
    assert_eq!(read["attachments"], json!([]), "{read}");
}

/// The same for a comment. The post it stands under is someone else's
/// and keeps its own description.
///
/// A removed comment keeps its pictures' placements and none of their descriptions.
/// ´claim:removal:a-removed-comments-descriptions-go´
#[sqlx::test(migrations = "../../migrations")]
async fn a_removed_comments_picture_descriptions_go_with_its_words(pool: PgPool) {
    let rig = rig(pool);
    let ada = member(&rig, "ada").await;
    let bo = member(&rig, "bo").await;
    let bos_picture = asset(&rig, bo.id, 1).await;
    let parent = post(&rig, &bo, bos_picture, "The old crane").await;
    let picture = asset(&rig, ada.id, 2).await;
    let id = comment(&rig, &ada, &parent, picture, "Ada at the pier").await;
    edit_comment(&rig, &ada, &id, picture, "Ada on the pier").await;
    rig.close_and_ingest().await;
    edit_comment(&rig, &ada, &id, picture, "Ada by the boats").await;
    assert_eq!(
        comment_descriptions(&rig, &id).await,
        said(&["Ada at the pier", "Ada on the pier", "Ada by the boats"])
    );

    let before = read_comment(&rig, &id).await;
    remove(&rig, &ada, &before, true).await;

    assert_eq!(
        comment_descriptions(&rig, &id).await,
        vec![None, None, None]
    );
    rig.close_and_ingest().await;
    assert_eq!(
        comment_descriptions(&rig, &id).await,
        vec![None, None, None],
        "the edit that landed after the removal brought nothing back"
    );
    assert_eq!(
        read_post(&rig, &parent).await["attachments"],
        json!([{ "altText": "The old crane" }]),
        "the post above it is untouched"
    );
}

/// The first version is removed without its revisions: its description
/// goes, and the edit that stands keeps its own, stored and served.
///
/// Removing one revision clears that revision's descriptions alone.
/// ´claim:removal:one-revisions-descriptions-go-alone´
#[sqlx::test(migrations = "../../migrations")]
async fn removing_one_revision_clears_that_revisions_descriptions_alone(pool: PgPool) {
    let rig = rig(pool);
    let ada = member(&rig, "ada").await;
    let picture = asset(&rig, ada.id, 1).await;
    let id = post(&rig, &ada, picture, "Ada at the pier").await;
    edit_post(&rig, &ada, &id, picture, "The pier").await;
    rig.close_and_ingest().await;

    let before = read_post(&rig, &id).await;
    remove(&rig, &ada, &before, false).await;

    assert_eq!(
        post_descriptions(&rig, &id).await,
        vec![None, Some("The pier".to_string())]
    );
    let read = read_post(&rig, &id).await;
    assert!(read["removal"].is_null(), "the post stands: {read}");
    assert_eq!(read["attachments"], json!([{ "altText": "The pier" }]));
}

/// One word stands only in a post's and a comment's picture
/// descriptions. After both are removed, every table of CoGra's is
/// searched for it, as text and as payload bytes: the retention archive
/// alone still holds it.
///
/// After a removal only the retention archive holds a picture's description.
/// ´claim:removal:no-copy-of-a-description-remains´
#[sqlx::test(migrations = "../../migrations")]
async fn after_removal_only_the_archive_holds_a_description(pool: PgPool) {
    let rig = rig(pool);
    let ada = member(&rig, "ada").await;
    let picture = asset(&rig, ada.id, 1).await;
    let id = post(&rig, &ada, picture, "A quincewort in bloom").await;
    let under = comment(&rig, &ada, &id, picture, "The same quincewort").await;
    let held = tables_holding(&rig, "quincewort").await;
    for table in ["act_payloads", "comment_attachments", "post_attachments"] {
        assert!(
            held.iter().any(|t| t == table),
            "the sweep sees the text where it stood, in {table}: {held:?}"
        );
    }

    let read = read_comment(&rig, &under).await;
    remove(&rig, &ada, &read, true).await;
    let read = read_post(&rig, &id).await;
    remove(&rig, &ada, &read, true).await;

    assert_eq!(
        tables_holding(&rig, "quincewort").await,
        vec!["retention_archive".to_string()]
    );
}

/// A deletion that takes the content with it clears the descriptions of
/// the account's posts and comments, and nobody else's.
///
/// A content-level deletion leaves no description on the account's pictures.
/// ´claim:deletion:content-level-clears-the-descriptions´
#[sqlx::test(migrations = "../../migrations")]
async fn content_level_clears_every_picture_description(pool: PgPool) {
    let rig = rig(pool);
    let ada = member(&rig, "ada").await;
    let bo = member(&rig, "bo").await;
    let bos_picture = asset(&rig, bo.id, 1).await;
    let bos_post = post(&rig, &bo, bos_picture, "The old crane").await;
    let picture = asset(&rig, ada.id, 2).await;
    let own = post(&rig, &ada, picture, "Ada at the pier").await;
    let under = comment(&rig, &ada, &bos_post, picture, "Ada again").await;

    delete_with_content(&rig, &ada).await;

    assert_eq!(read_post(&rig, &own).await["removal"]["by"], "ACCOUNT");
    assert_eq!(post_descriptions(&rig, &own).await, vec![None]);
    assert_eq!(comment_descriptions(&rig, &under).await, vec![None]);
    assert_eq!(
        read_post(&rig, &bos_post).await["attachments"],
        json!([{ "altText": "The old crane" }])
    );
}

/// The identity-only default keeps the account's content, and a
/// description is content: it stays stored and served.
///
/// An identity-only deletion keeps the descriptions of the account's pictures.
/// ´claim:deletion:identity-only-keeps-the-descriptions´
#[sqlx::test(migrations = "../../migrations")]
async fn identity_only_keeps_the_picture_descriptions(pool: PgPool) {
    let rig = rig(pool);
    let ada = member(&rig, "ada").await;
    let picture = asset(&rig, ada.id, 1).await;
    let id = post(&rig, &ada, picture, "Ada at the pier").await;

    rig.execute_deletion(ada.id).await;

    assert_eq!(
        post_descriptions(&rig, &id).await,
        said(&["Ada at the pier"])
    );
    assert_eq!(
        read_post(&rig, &id).await["attachments"],
        json!([{ "altText": "Ada at the pier" }])
    );
}
