//! Display-content store tests: the pending/landed boundary the listing
//! walks and the expiry path that clears it (data-model.md "Content
//! nodes"). These exercise the store functions directly, because a node
//! can carry the rows of more than one staged write and the API's own
//! serialization rules make that state hard to reach end to end — the
//! store's contract has to hold on its own.

use postgres_store::content::{
    self, Comment, ContentCursor, LandingOrder, Listed, Listing, Post, Thread, ThreadOrder,
};
use postgres_store::genesis;
use sqlx::PgPool;
use uuid::Uuid;

type Timestamp = chrono::DateTime<chrono::Utc>;

fn at(secs: i64) -> Timestamp {
    chrono::DateTime::from_timestamp(1_800_000_000 + secs, 0).expect("in range")
}

/// A landing at the key of record `(epoch, position)` (layer1-interface.md
/// §8.3).
fn order(epoch: i64, position: i64) -> LandingOrder {
    LandingOrder {
        landed_epoch: epoch,
        position,
    }
}

async fn actor(pool: &PgPool, handle: &str) -> Uuid {
    let id = Uuid::new_v4();
    let mut conn = pool.acquire().await.expect("conn");
    genesis::insert_actor(
        &mut conn,
        id,
        "user",
        handle,
        format!("pk-{handle}").as_bytes(),
        &format!("addr-{handle}"),
    )
    .await
    .expect("actor row");
    id
}

/// A stand-in mint identifier. Only its uniqueness matters here, and
/// the row's own id supplies that.
fn node_of(id: Uuid, family: &str) -> String {
    format!("mint:act:{id}:0:{family}")
}

/// A post entity row plus its first version, pending unless `order` is
/// given.
async fn post(
    pool: &PgPool,
    author: Uuid,
    order: Option<LandingOrder>,
    created_at: Timestamp,
    body: &str,
) -> Uuid {
    let id = Uuid::new_v4();
    let mut tx = pool.begin().await.expect("tx");
    content::insert_post(
        &mut tx,
        id,
        author,
        &node_of(id, "publish"),
        "a=0;o=0",
        order,
        created_at,
        Some("title"),
        None,
        body,
        None,
    )
    .await
    .expect("post");
    tx.commit().await.expect("commit");
    id
}

/// A comment entity row plus its first version, pending unless `order`
/// is given. The parent's kind is read from the store rather than
/// passed, so a test names only what it is arranging.
async fn comment(
    pool: &PgPool,
    author: Uuid,
    target: Uuid,
    order: Option<LandingOrder>,
    created_at: Timestamp,
    body: &str,
) -> Uuid {
    let target_type = content::content_kind(pool, target)
        .await
        .expect("kind")
        .expect("the parent is content");
    let id = Uuid::new_v4();
    let mut tx = pool.begin().await.expect("tx");
    content::insert_comment(
        &mut tx,
        id,
        target,
        target_type,
        author,
        &node_of(id, "review"),
        "a=0;o=0",
        order,
        created_at,
        body,
        None,
    )
    .await
    .expect("comment");
    tx.commit().await.expect("commit");
    id
}

/// The thread under `target` as a reader without a session asks for it.
fn guest(target: Uuid, include_pending: bool) -> Thread {
    Thread {
        target,
        reader: None,
        include_pending,
    }
}

/// Every version row of a post, oldest first, with its pending mark.
/// The runtime query API, not the checked macro: integration tests are
/// not covered by the committed offline metadata.
async fn pending_versions(pool: &PgPool, post_id: Uuid) -> Vec<(Timestamp, bool)> {
    sqlx::query_as::<_, (Timestamp, bool)>(
        "SELECT created_at, pending FROM post_versions
         WHERE post_id = $1 ORDER BY created_at",
    )
    .bind(post_id)
    .fetch_all(pool)
    .await
    .expect("versions")
}

/// The cursor a resolver would hand back for entry `i` of a page: its
/// place in the walk, its own id, and the walk's horizon.
fn cursor_at<T: Listed>(page: &Listing<T>, i: usize) -> ContentCursor {
    ContentCursor::of(&page.items[i], page.horizon)
}

async fn page(pool: &PgPool, cursor: Option<ContentCursor>, limit: i64) -> Listing<Post> {
    content::list_posts(pool, cursor, false, limit, true)
        .await
        .expect("lists")
}

/// Two pre-commitment signatures can fall in the same microsecond —
/// nothing serializes two authors' signing apart — so the authoring instant
/// alone cannot key the walk. Walking one entry at a time must visit both
/// without the exclusive cursor swallowing the sibling that shares its
/// instant, and must then end rather than loop on the tie.
///
/// Two pending entries sharing one authoring instant both survive a one-at-a-time walk, which then ends rather than looping.
/// ´claim:content:a-shared-instant-loses-no-pending-entry´
#[sqlx::test(migrations = "../../migrations")]
async fn same_instant_pending_entries_paginate_without_loss(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let one = post(&pool, author, None, at(0), "one").await;
    let two = post(&pool, author, None, at(0), "two").await;

    let all = page(&pool, None, 10).await;
    assert_eq!(all.items.len(), 2, "both pending entries are listed");

    let first = page(&pool, None, 1).await;
    assert_eq!(first.items.len(), 1);
    let second = page(&pool, Some(cursor_at(&first, 0)), 1).await;
    assert_eq!(
        second.items.len(),
        1,
        "the same-instant sibling must survive the page boundary"
    );

    let mut walked = vec![first.items[0].id, second.items[0].id];
    walked.sort();
    let mut expected = vec![one, two];
    expected.sort();
    assert_eq!(walked, expected);

    assert!(
        page(&pool, Some(cursor_at(&second, 0)), 1)
            .await
            .items
            .is_empty()
    );
}

/// A page boundary can fall inside the pending set and then have its own
/// entry land underneath it: the key moves out of the pending namespace
/// into the landed one, under the cursor the client is still holding. Page
/// two must resume where that entry actually sits now, serving the rest and
/// nothing twice.
///
/// A page resumes where its cursor entry actually sits when that entry lands between the two reads.
/// ´claim:content:a-page-boundary-survives-its-entry-landing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_page_boundary_survives_the_entry_landing_under_it(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let old = post(&pool, author, Some(order(1, 1)), at(0), "landed-old").await;
    let new = post(&pool, author, Some(order(1, 2)), at(10), "landed-new").await;
    let pending_first = post(&pool, author, None, at(20), "p1").await;
    let pending_second = post(&pool, author, None, at(30), "p2").await;

    let page1 = page(&pool, None, 2).await;
    assert_eq!(
        page1.items.iter().map(|p| p.id).collect::<Vec<_>>(),
        vec![pending_second, pending_first]
    );
    let boundary = cursor_at(&page1, 1);

    let mut tx = pool.begin().await.expect("tx");
    content::land_post(&mut tx, pending_first, order(2, 1))
        .await
        .expect("lands");
    content::land_post(&mut tx, pending_second, order(2, 2))
        .await
        .expect("lands");
    tx.commit().await.expect("commit");

    let page2 = page(&pool, Some(boundary), 10).await;
    assert_eq!(
        page2.items.iter().map(|p| p.id).collect::<Vec<_>>(),
        vec![new, old],
        "an entry that landed between pages must not be served again"
    );
}

/// A node can carry two unlanded edits, each staged by its own write and
/// dated from its own pre-commitment. Landing the earlier one drops its
/// pending mark and only its own.
///
/// Resolving one staged write drops its own pending mark and leaves another write's pending version standing.
/// ´claim:content:resolving-one-write-spares-anothers-pending-version´
#[sqlx::test(migrations = "../../migrations")]
async fn landing_one_write_leaves_another_writes_pending_version(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let id = post(&pool, author, Some(order(1, 1)), at(0), "genesis").await;

    let mut tx = pool.begin().await.expect("tx");
    content::insert_post_version(
        &mut tx,
        id,
        Some("title"),
        None,
        "first edit",
        None,
        None,
        at(10),
    )
    .await
    .expect("first");
    content::insert_post_version(
        &mut tx,
        id,
        Some("title"),
        None,
        "second edit",
        None,
        None,
        at(20),
    )
    .await
    .expect("second");
    tx.commit().await.expect("commit");

    let mut tx = pool.begin().await.expect("tx");
    assert!(
        content::land_post_version(&mut tx, id, at(10), order(2, 1))
            .await
            .expect("lands")
    );
    tx.commit().await.expect("commit");

    assert_eq!(
        pending_versions(&pool, id).await,
        vec![(at(0), false), (at(10), false), (at(20), true)],
        "landing one write must not land another's pending text"
    );
}

/// The same at the discard, which reaches the resolution the other way.
///
/// (´claim:content:resolving-one-write-spares-anothers-pending-version´)
#[sqlx::test(migrations = "../../migrations")]
async fn discarding_one_write_leaves_another_writes_pending_version(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let id = post(&pool, author, Some(order(1, 1)), at(0), "genesis").await;
    let mut tx = pool.begin().await.expect("tx");
    content::insert_post_version(
        &mut tx,
        id,
        Some("title"),
        None,
        "doomed",
        None,
        None,
        at(10),
    )
    .await
    .expect("first");
    content::insert_post_version(
        &mut tx,
        id,
        Some("title"),
        None,
        "survivor",
        None,
        None,
        at(20),
    )
    .await
    .expect("second");
    tx.commit().await.expect("commit");

    let mut tx = pool.begin().await.expect("tx");
    content::discard_pending(&mut tx, id, at(10))
        .await
        .expect("discards");
    tx.commit().await.expect("commit");

    assert_eq!(
        pending_versions(&pool, id).await,
        vec![(at(0), false), (at(20), true)],
        "expiring one write must not take another's pending text"
    );
}

/// Discarding a pending post takes the pending thread beneath it — the
/// pending comment on it, and the pending reply under that comment. A
/// comment that already landed is ordered fact and not expiry's to remove:
/// it stays, and reads as an orphan whose `target` resolves to null
/// (data-model.md "Content nodes").
///
/// Discarding a pending post takes the pending thread beneath it and leaves the landed replies standing as orphans.
/// ´claim:content:discarding-a-pending-post-takes-only-what-is-pending´
#[sqlx::test(migrations = "../../migrations")]
async fn discarding_a_pending_post_takes_the_pending_thread_under_it(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let commenter = actor(&pool, "commenter").await;

    let host = post(&pool, author, None, at(0), "host").await;
    let reply = comment(&pool, commenter, host, None, at(10), "on a pending post").await;
    let nested = comment(
        &pool,
        commenter,
        reply,
        None,
        at(20),
        "on a pending comment",
    )
    .await;

    let landed = comment(
        &pool,
        commenter,
        host,
        Some(order(2, 1)),
        at(30),
        "already ordered",
    )
    .await;

    let mut tx = pool.begin().await.expect("tx");
    content::discard_pending(&mut tx, host, at(0))
        .await
        .expect("discards");
    tx.commit().await.expect("commit");

    assert!(content::post(&pool, host).await.expect("read").is_none());
    assert!(
        content::comment(&pool, reply)
            .await
            .expect("read")
            .is_none(),
        "a pending comment on a discarded pending post goes with it"
    );
    assert!(
        content::comment(&pool, nested)
            .await
            .expect("read")
            .is_none(),
        "and so does the pending reply under that comment"
    );

    let orphan = content::comment(&pool, landed)
        .await
        .expect("read")
        .expect("the landed comment survives");
    assert_eq!(orphan.target_id, host);
    assert!(
        content::post(&pool, orphan.target_id)
            .await
            .expect("read")
            .is_none()
    );
}

/// Two landed edits whose authoring instants run the opposite way from
/// their records: the edit written second was ordered first by L1, which is
/// what a promotion pass replaying two epochs out of order produces. The
/// records decide which one renders, and the listing read resolves the same
/// version as the single read.
///
/// The version whose record landed last renders the node, whatever order the edits were authored in.
/// ´claim:content:the-record-that-landed-last-renders-the-node´
#[sqlx::test(migrations = "../../migrations")]
async fn the_edit_whose_record_landed_last_renders_the_post(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let id = post(&pool, author, Some(order(1, 1)), at(0), "genesis").await;

    let mut tx = pool.begin().await.expect("tx");
    content::insert_post_version(
        &mut tx,
        id,
        Some("title"),
        None,
        "landed later",
        None,
        Some(order(9, 1)),
        at(100),
    )
    .await
    .expect("later record");
    content::insert_post_version(
        &mut tx,
        id,
        Some("title"),
        None,
        "landed earlier",
        None,
        Some(order(2, 1)),
        at(200),
    )
    .await
    .expect("earlier record");
    tx.commit().await.expect("commit");

    let rendered = content::post(&pool, id)
        .await
        .expect("read")
        .expect("the post is there");
    assert_eq!(
        rendered.content, "landed later",
        "the records order the versions; the clock only proxied them"
    );
    assert_eq!(
        rendered.version_created_at,
        at(100),
        "updatedAt follows the winning version, not the newest instant"
    );

    let listed = page(&pool, None, 10).await;
    assert_eq!(listed.items.len(), 1);
    assert_eq!(listed.items[0].content, "landed later");
}

/// The same for a comment, whose edits take their own read path.
///
/// (´claim:content:the-record-that-landed-last-renders-the-node´)
#[sqlx::test(migrations = "../../migrations")]
async fn the_comment_edit_whose_record_landed_last_renders_the_comment(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let commenter = actor(&pool, "commenter").await;
    let host = post(&pool, author, Some(order(1, 1)), at(0), "host").await;
    let id = comment(&pool, commenter, host, Some(order(1, 2)), at(10), "genesis").await;

    let mut tx = pool.begin().await.expect("tx");
    content::insert_comment_version(
        &mut tx,
        id,
        "landed later",
        None,
        Some(order(9, 1)),
        at(100),
    )
    .await
    .expect("later record");
    content::insert_comment_version(
        &mut tx,
        id,
        "landed earlier",
        None,
        Some(order(2, 1)),
        at(200),
    )
    .await
    .expect("earlier record");
    tx.commit().await.expect("commit");

    let rendered = content::comment(&pool, id)
        .await
        .expect("read")
        .expect("the comment is there");
    assert_eq!(rendered.content, "landed later");

    let thread = content::comments_for_target(
        &pool,
        guest(host, true),
        None,
        false,
        10,
        content::ThreadOrder::NewestFirst,
    )
    .await
    .expect("thread");
    assert_eq!(thread.items.len(), 1);
    assert_eq!(
        thread.items[0].content, "landed later",
        "the thread read resolves the same version as the single read"
    );
}

/// An unlanded edit has no place in the order yet, so it renders above
/// every landed version regardless of what the coordinates say — the
/// author's own text, from the moment they signed it (substrate.md §6). A
/// reader who asked for only what the graph has settled skips it and gets
/// the newest landed version instead.
///
/// An unlanded edit renders above every landed version for its own author, and a settled read skips it.
/// ´claim:content:a-pending-edit-outranks-every-landed-version´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pending_edit_outranks_a_version_that_landed_after_it_was_signed(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let id = post(&pool, author, Some(order(1, 1)), at(0), "genesis").await;

    let mut tx = pool.begin().await.expect("tx");
    content::insert_post_version(
        &mut tx,
        id,
        Some("title"),
        None,
        "pending",
        None,
        None,
        at(10),
    )
    .await
    .expect("pending edit");
    content::insert_post_version(
        &mut tx,
        id,
        Some("title"),
        None,
        "landed",
        None,
        Some(order(9, 1)),
        at(20),
    )
    .await
    .expect("landed edit");
    tx.commit().await.expect("commit");

    let rendered = content::post(&pool, id)
        .await
        .expect("read")
        .expect("the post is there");
    assert_eq!(rendered.content, "pending");
    assert!(rendered.version_pending);

    let landed_only = content::list_posts(&pool, None, false, 10, false)
        .await
        .expect("lists");
    assert_eq!(landed_only.items.len(), 1);
    assert_eq!(landed_only.items[0].content, "landed");
    assert!(!landed_only.items[0].version_pending);
}

/// A version row written before the coordinates existed carries none, and
/// falls back to its instant — but never above a version the graph
/// ordered. Written through raw SQL because no store function can
/// produce a landed row without coordinates any more, which is the
/// point: only the migration's own legacy rows look like this.
///
/// A content version carrying no landing coordinates falls below every version the graph ordered.
/// ´claim:content:a-version-without-coordinates-ranks-last´
#[sqlx::test(migrations = "../../migrations")]
async fn a_landed_version_without_coordinates_falls_below_one_with_them(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let id = post(&pool, author, Some(order(1, 1)), at(0), "genesis").await;

    let mut tx = pool.begin().await.expect("tx");
    content::insert_post_version(
        &mut tx,
        id,
        Some("title"),
        None,
        "ordered by the graph",
        None,
        Some(order(2, 1)),
        at(10),
    )
    .await
    .expect("landed edit");
    tx.commit().await.expect("commit");

    sqlx::query(
        "INSERT INTO post_versions (post_id, title, content, pending, created_at)
         VALUES ($1, 'title', 'legacy', FALSE, $2)",
    )
    .bind(id)
    .bind(at(20))
    .execute(&pool)
    .await
    .expect("legacy row");

    let rendered = content::post(&pool, id)
        .await
        .expect("read")
        .expect("the post is there");
    assert_eq!(
        rendered.content, "ordered by the graph",
        "a timestamp cannot outrank a landing position"
    );
}

/// The count beside a thread page has to answer for exactly the entries
/// that page would serve, or a "view n replies" affordance promises
/// replies the reader cannot reach. Both filters are pinned against the
/// read itself rather than against a literal, so the two cannot drift
/// apart silently.
///
/// A thread's count answers for exactly the entries its page would serve, under either pending filter.
/// ´claim:content:a-thread-count-answers-for-its-page´
#[sqlx::test(migrations = "../../migrations")]
async fn the_thread_count_admits_what_the_thread_read_serves(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let commenter = actor(&pool, "commenter").await;
    let host = post(&pool, author, Some(order(1, 1)), at(0), "host").await;
    comment(&pool, commenter, host, Some(order(1, 2)), at(10), "landed").await;
    comment(
        &pool,
        commenter,
        host,
        Some(order(2, 1)),
        at(20),
        "landed too",
    )
    .await;
    comment(&pool, commenter, host, None, at(30), "still in flight").await;

    let served = content::comments_for_target(
        &pool,
        guest(host, true),
        None,
        false,
        50,
        content::ThreadOrder::NewestFirst,
    )
    .await
    .expect("thread");
    let total = content::count_comments_for_target(&pool, guest(host, true))
        .await
        .expect("count");
    assert_eq!(total, 3);
    assert_eq!(
        total,
        served.items.len() as i64,
        "the count answers for the page"
    );

    let landed = content::comments_for_target(
        &pool,
        guest(host, false),
        None,
        false,
        50,
        content::ThreadOrder::NewestFirst,
    )
    .await
    .expect("landed thread");
    let landed_total = content::count_comments_for_target(&pool, guest(host, false))
        .await
        .expect("landed count");
    assert_eq!(
        landed_total, 2,
        "the unlanded entry is out of the landed-only count"
    );
    assert_eq!(landed_total, landed.items.len() as i64);
}

/// A target nobody has answered counts zero under either filter — the
/// aggregate has no row to fall back on, so the read supplies the zero.
///
/// (´claim:content:a-thread-count-answers-for-its-page´)
#[sqlx::test(migrations = "../../migrations")]
async fn an_unanswered_target_counts_zero(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let host = post(&pool, author, Some(order(1, 1)), at(0), "nobody replied").await;

    assert_eq!(
        content::count_comments_for_target(&pool, guest(host, true))
            .await
            .expect("count"),
        0
    );
    assert_eq!(
        content::count_comments_for_target(&pool, guest(host, false))
            .await
            .expect("landed count"),
        0
    );
}

/// A branch of three landed replies and two pending ones, the pending
/// ones authored last — the shape every thread-order test reads.
struct Branch {
    host: Uuid,
    landed: [Uuid; 3],
    pending: [Uuid; 2],
}

async fn branch(pool: &PgPool) -> Branch {
    let author = actor(pool, "author").await;
    let replier = actor(pool, "replier").await;
    let host = post(pool, author, Some(order(1, 1)), at(0), "host").await;
    let mut landed = [Uuid::nil(); 3];
    for (i, slot) in landed.iter_mut().enumerate() {
        let i = i as i64;
        *slot = comment(
            pool,
            replier,
            host,
            Some(order(2 + i, 1)),
            at(10 + i),
            "landed",
        )
        .await;
    }
    let mut pending = [Uuid::nil(); 2];
    for (i, slot) in pending.iter_mut().enumerate() {
        *slot = comment(pool, replier, host, None, at(50 + i as i64), "pending").await;
    }
    Branch {
        host,
        landed,
        pending,
    }
}

async fn thread(
    pool: &PgPool,
    host: Uuid,
    cursor: Option<ContentCursor>,
    backward: bool,
    limit: i64,
    order: ThreadOrder,
) -> Listing<Comment> {
    content::comments_for_target(pool, guest(host, true), cursor, backward, limit, order)
        .await
        .expect("thread")
}

fn ids(page: &Listing<Comment>) -> Vec<Uuid> {
    page.items.iter().map(|c| c.id).collect()
}

/// Oldest-first is the newest-first sequence read the other way: the
/// landed replies in landing order, then the pending ones — the newest —
/// closing the branch rather than leading it.
///
/// Oldest-first reads the newest-first thread sequence reversed, so the pending entries close the branch.
/// ´claim:content:oldest-first-is-the-thread-reversed´
#[sqlx::test(migrations = "../../migrations")]
async fn a_branch_reads_oldest_first_with_its_pending_replies_last(pool: PgPool) {
    let b = branch(&pool).await;
    let [l1, l2, l3] = b.landed;
    let [p1, p2] = b.pending;

    let oldest = thread(&pool, b.host, None, false, 10, ThreadOrder::OldestFirst).await;
    assert_eq!(ids(&oldest), vec![l1, l2, l3, p1, p2]);

    let newest = thread(&pool, b.host, None, false, 10, ThreadOrder::NewestFirst).await;
    assert_eq!(
        ids(&newest),
        vec![p2, p1, l3, l2, l1],
        "the default thread order stays newest-first, pending leading"
    );
}

/// Paging forward and back under oldest-first crosses the namespace
/// boundary the same way the newest-first walk does, with the same
/// cursors: nothing skipped, nothing served twice.
///
/// (´claim:content:oldest-first-is-the-thread-reversed´)
#[sqlx::test(migrations = "../../migrations")]
async fn an_oldest_first_walk_pages_across_both_namespaces(pool: PgPool) {
    let b = branch(&pool).await;
    let [l1, l2, l3] = b.landed;
    let [p1, p2] = b.pending;
    let oldest = ThreadOrder::OldestFirst;

    let page1 = thread(&pool, b.host, None, false, 2, oldest).await;
    assert_eq!(ids(&page1), vec![l1, l2]);
    let page2 = thread(&pool, b.host, Some(cursor_at(&page1, 1)), false, 2, oldest).await;
    assert_eq!(ids(&page2), vec![l3, p1], "the walk continues into pending");
    let page3 = thread(&pool, b.host, Some(cursor_at(&page2, 1)), false, 2, oldest).await;
    assert_eq!(ids(&page3), vec![p2]);

    let tail = thread(&pool, b.host, None, true, 2, oldest).await;
    assert_eq!(ids(&tail), vec![p1, p2], "`last` reads the newest end");
    let before = thread(&pool, b.host, Some(cursor_at(&tail, 0)), true, 2, oldest).await;
    assert_eq!(ids(&before), vec![l2, l3], "and back across the boundary");
}

/// Two landed posts and three settling ones, the settling ones authored
/// last — newest-first the listing reads `P3 P2 P1 L2 L1`. The landing
/// tests below all land into epoch 2, above everything landed here.
struct Settling {
    landed: [Uuid; 2],
    pending: [Uuid; 3],
}

async fn settling(pool: &PgPool) -> Settling {
    let author = actor(pool, "author").await;
    let l1 = post(pool, author, Some(order(1, 1)), at(0), "l1").await;
    let l2 = post(pool, author, Some(order(1, 2)), at(10), "l2").await;
    let p1 = post(pool, author, None, at(20), "p1").await;
    let p2 = post(pool, author, None, at(30), "p2").await;
    let p3 = post(pool, author, None, at(40), "p3").await;
    Settling {
        landed: [l1, l2],
        pending: [p1, p2, p3],
    }
}

/// Lands each post at its key, in the order given, one transaction each —
/// the landing pass's own shape.
async fn land_posts(pool: &PgPool, landings: &[(Uuid, LandingOrder)]) {
    for (id, landing) in landings {
        let mut tx = pool.begin().await.expect("tx");
        assert!(
            content::land_post(&mut tx, *id, *landing)
                .await
                .expect("lands")
        );
        tx.commit().await.expect("commit");
    }
}

async fn land_one_comment(pool: &PgPool, id: Uuid, landing: LandingOrder) {
    let mut tx = pool.begin().await.expect("tx");
    assert!(
        content::land_comment(&mut tx, id, landing)
            .await
            .expect("lands")
    );
    tx.commit().await.expect("commit");
}

async fn walk(
    pool: &PgPool,
    cursor: Option<ContentCursor>,
    backward: bool,
    limit: i64,
) -> Listing<Post> {
    content::list_posts(pool, cursor, backward, limit, true)
        .await
        .expect("lists")
}

fn post_ids(page: &Listing<Post>) -> Vec<Uuid> {
    page.items.iter().map(|p| p.id).collect()
}

/// Page one ends on a settling post that then lands, while the older
/// settling posts below it still pend. They were below the boundary when
/// page one was read, so page two owes them, ahead of the landed posts.
///
/// The boundary entry landing between two pages leaves the settling entries below it due on the next page.
/// ´claim:content:the-boundary-landing-keeps-the-settling-entries-below-it´
#[sqlx::test(migrations = "../../migrations")]
async fn the_boundary_landing_keeps_the_settling_entries_below_it(pool: PgPool) {
    let s = settling(&pool).await;
    let [l1, l2] = s.landed;
    let [p1, p2, p3] = s.pending;

    let page1 = page(&pool, None, 2).await;
    assert_eq!(post_ids(&page1), vec![p3, p2]);
    let boundary = cursor_at(&page1, 1);

    land_posts(&pool, &[(p2, order(2, 1))]).await;

    assert_eq!(
        post_ids(&page(&pool, Some(boundary), 10).await),
        vec![p1, l2, l1],
        "the settling post below the boundary must not be dropped"
    );
}

/// Page one serves a settling post above its boundary; that post lands
/// while the boundary entry still pends. It was served once already, so
/// it must not come back out of the landed namespace on page two.
///
/// An entry above the page boundary landing between two pages is not served again.
/// ´claim:content:an-entry-above-the-boundary-landing-is-not-served-again´
#[sqlx::test(migrations = "../../migrations")]
async fn an_entry_above_the_boundary_landing_is_not_served_again(pool: PgPool) {
    let s = settling(&pool).await;
    let [l1, l2] = s.landed;
    let [p1, p2, p3] = s.pending;

    let page1 = page(&pool, None, 2).await;
    assert_eq!(post_ids(&page1), vec![p3, p2]);
    let boundary = cursor_at(&page1, 1);

    land_posts(&pool, &[(p3, order(2, 1))]).await;

    assert_eq!(
        post_ids(&page(&pool, Some(boundary), 10).await),
        vec![p1, l2, l1],
        "the post served on page one must not be served again"
    );
}

/// The entry above the boundary lands first and the boundary entry after
/// it, so the boundary's new key sits above the other's: neither ordering
/// of two landings may serve the page-one post again or drop the one below.
///
/// (´claim:content:an-entry-above-the-boundary-landing-is-not-served-again´)
#[sqlx::test(migrations = "../../migrations")]
async fn landings_around_the_boundary_in_either_order_serve_each_entry_once(pool: PgPool) {
    let s = settling(&pool).await;
    let [l1, l2] = s.landed;
    let [p1, p2, p3] = s.pending;

    let page1 = page(&pool, None, 2).await;
    assert_eq!(post_ids(&page1), vec![p3, p2]);
    let boundary = cursor_at(&page1, 1);

    land_posts(&pool, &[(p3, order(2, 1)), (p2, order(2, 2))]).await;

    assert_eq!(
        post_ids(&page(&pool, Some(boundary), 10).await),
        vec![p1, l2, l1]
    );
}

/// The settling post below the boundary lands while the boundary still
/// pends: it is still owed, and served exactly once.
///
/// (´claim:content:the-boundary-landing-keeps-the-settling-entries-below-it´)
#[sqlx::test(migrations = "../../migrations")]
async fn an_entry_below_the_boundary_landing_is_served_once(pool: PgPool) {
    let s = settling(&pool).await;
    let [l1, l2] = s.landed;
    let [p1, p2, p3] = s.pending;

    let page1 = page(&pool, None, 2).await;
    assert_eq!(post_ids(&page1), vec![p3, p2]);
    let boundary = cursor_at(&page1, 1);

    land_posts(&pool, &[(p1, order(2, 1))]).await;

    assert_eq!(
        post_ids(&page(&pool, Some(boundary), 10).await),
        vec![p1, l2, l1]
    );
}

/// Every settling post lands between the pages, in an order that matches
/// neither their authoring nor the page: page two still serves exactly
/// what page one left owed.
///
/// (´claim:content:the-boundary-landing-keeps-the-settling-entries-below-it´)
#[sqlx::test(migrations = "../../migrations")]
async fn every_settling_entry_landing_between_pages_is_served_once(pool: PgPool) {
    let s = settling(&pool).await;
    let [l1, l2] = s.landed;
    let [p1, p2, p3] = s.pending;

    let page1 = page(&pool, None, 2).await;
    assert_eq!(post_ids(&page1), vec![p3, p2]);
    let boundary = cursor_at(&page1, 1);

    land_posts(
        &pool,
        &[(p1, order(2, 1)), (p3, order(2, 2)), (p2, order(2, 3))],
    )
    .await;

    assert_eq!(
        post_ids(&page(&pool, Some(boundary), 10).await),
        vec![p1, l2, l1]
    );
}

/// One entry a page, with a settling post landing after every page and
/// out of authoring order: the walk serves page one's listing, each entry
/// once, and ends.
///
/// A one-entry-a-page walk with an entry landing after every page serves each entry of the first page's listing exactly once.
/// ´claim:content:a-walk-with-landings-between-every-page-serves-each-entry-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_walk_with_landings_between_every_page_serves_each_entry_once(pool: PgPool) {
    let s = settling(&pool).await;
    let [l1, l2] = s.landed;
    let [p1, p2, p3] = s.pending;
    let mut schedule = [(p2, order(2, 1)), (p3, order(2, 2)), (p1, order(2, 3))].into_iter();

    let mut walked = Vec::new();
    let mut cursor = None;
    loop {
        let one = page(&pool, cursor, 1).await;
        let Some(entry) = one.items.first() else {
            break;
        };
        walked.push(entry.id);
        cursor = Some(cursor_at(&one, 0));
        if let Some(landing) = schedule.next() {
            land_posts(&pool, &[landing]).await;
        }
        assert!(walked.len() <= 10, "the walk must end: {walked:?}");
    }
    assert_eq!(walked, vec![p3, p2, p1, l2, l1]);
}

/// Walking back from the oldest end: page two of the backward walk ends
/// on `P2`, and `P3` — the one entry still owed — lands before page three.
/// It must be served, not lost with the pending namespace it left.
///
/// A backward walk serves an entry that landed above its page boundary, and never again one it served below it.
/// ´claim:content:a-backward-walk-serves-each-entry-once-across-landings´
#[sqlx::test(migrations = "../../migrations")]
async fn a_backward_walk_serves_an_entry_landing_above_its_boundary(pool: PgPool) {
    let s = settling(&pool).await;
    let [l1, l2] = s.landed;
    let [p1, p2, p3] = s.pending;

    let back1 = walk(&pool, None, true, 2).await;
    assert_eq!(post_ids(&back1), vec![l2, l1]);
    let back2 = walk(&pool, Some(cursor_at(&back1, 0)), true, 2).await;
    assert_eq!(post_ids(&back2), vec![p2, p1]);
    let boundary = cursor_at(&back2, 0);

    land_posts(&pool, &[(p3, order(2, 1))]).await;

    assert_eq!(
        post_ids(&walk(&pool, Some(boundary), true, 2).await),
        vec![p3],
        "the entry still owed must not be dropped"
    );
}

/// The backward walk's boundary entry lands before page three, while the
/// entry below it, served on page two, still pends: page three serves
/// only what is left above.
///
/// (´claim:content:a-backward-walk-serves-each-entry-once-across-landings´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_backward_walk_survives_its_boundary_landing(pool: PgPool) {
    let s = settling(&pool).await;
    let [l1, l2] = s.landed;
    let [p1, p2, p3] = s.pending;

    let back1 = walk(&pool, None, true, 2).await;
    assert_eq!(post_ids(&back1), vec![l2, l1]);
    let back2 = walk(&pool, Some(cursor_at(&back1, 0)), true, 2).await;
    assert_eq!(post_ids(&back2), vec![p2, p1]);
    let boundary = cursor_at(&back2, 0);

    land_posts(&pool, &[(p2, order(2, 1))]).await;

    assert_eq!(
        post_ids(&walk(&pool, Some(boundary), true, 2).await),
        vec![p3],
        "the settling entry served on page two must not be served again"
    );
}

/// A person's comments page on the same two-namespace walk: page one ends
/// on a settling comment that lands, and the older settling comment below
/// it is still owed on page two.
///
/// (´claim:content:the-boundary-landing-keeps-the-settling-entries-below-it´)
#[sqlx::test(migrations = "../../migrations")]
async fn a_persons_comments_keep_the_settling_entry_below_a_landed_boundary(pool: PgPool) {
    let author = actor(&pool, "author").await;
    let host = post(&pool, author, Some(order(1, 1)), at(0), "host").await;
    let landed = comment(&pool, author, host, Some(order(1, 2)), at(10), "landed").await;
    let older = comment(&pool, author, host, None, at(20), "older").await;
    let boundary_entry = comment(&pool, author, host, None, at(30), "boundary").await;
    let newest = comment(&pool, author, host, None, at(40), "newest").await;

    let page1 = content::comments_by_author(&pool, author, None, false, 2, true)
        .await
        .expect("comments");
    assert_eq!(ids(&page1), vec![newest, boundary_entry]);
    let boundary = cursor_at(&page1, 1);

    land_one_comment(&pool, boundary_entry, order(2, 1)).await;

    let page2 = content::comments_by_author(&pool, author, Some(boundary), false, 10, true)
        .await
        .expect("comments");
    assert_eq!(ids(&page2), vec![older, landed]);
}

/// An oldest-first branch is where landings meet the walk head-on: the
/// pending replies close it, and the next one lands while the reader
/// holds the cursor of the one before. It must still be served.
///
/// (´claim:content:a-backward-walk-serves-each-entry-once-across-landings´)
#[sqlx::test(migrations = "../../migrations")]
async fn an_oldest_first_branch_serves_a_reply_landing_past_its_boundary(pool: PgPool) {
    let b = branch(&pool).await;
    let [_, _, l3] = b.landed;
    let [p1, p2] = b.pending;
    let oldest = ThreadOrder::OldestFirst;

    let page1 = thread(&pool, b.host, None, false, 2, oldest).await;
    let page2 = thread(&pool, b.host, Some(cursor_at(&page1, 1)), false, 2, oldest).await;
    assert_eq!(ids(&page2), vec![l3, p1]);

    land_one_comment(&pool, p2, order(9, 1)).await;

    let page3 = thread(&pool, b.host, Some(cursor_at(&page2, 1)), false, 2, oldest).await;
    assert_eq!(
        ids(&page3),
        vec![p2],
        "the reply that landed past the boundary must not be dropped"
    );
}

/// A thread where a hidden person's comments stand among the reader's
/// other rows in both namespaces — landed `a h b h`, then settling
/// `c h d` in the order they were written.
struct Mixed {
    host: Uuid,
    reader: Uuid,
    hidden: Uuid,
    others: [Uuid; 4],
    every: [Uuid; 7],
}

async fn mixed(pool: &PgPool) -> Mixed {
    let author = actor(pool, "author").await;
    let reader = actor(pool, "reader").await;
    let hidden = actor(pool, "hidden").await;
    let host = post(pool, author, Some(order(1, 1)), at(0), "host").await;
    let mut every = [Uuid::nil(); 7];
    for (i, slot) in every.iter_mut().enumerate() {
        let by = if matches!(i, 1 | 3 | 5) {
            hidden
        } else {
            author
        };
        let i = i as i64;
        let landing = (i < 4).then(|| order(2 + i, 1));
        *slot = comment(pool, by, host, landing, at(10 + i), "said").await;
    }
    let [a, _, b, _, c, _, d] = every;
    Mixed {
        host,
        reader,
        hidden,
        others: [a, b, c, d],
        every,
    }
}

async fn hide(pool: &PgPool, reader: Uuid, actor: Uuid) {
    postgres_store::hidden::hide(pool, reader, actor, None)
        .await
        .expect("hides")
        .expect("the actor exists");
}

/// The thread as `reader` reads it, oldest first, after checking that the
/// count beside it answers for exactly those rows.
async fn counted(pool: &PgPool, thread: Thread) -> Vec<Uuid> {
    let page = content::comments_for_target(
        pool,
        thread,
        None,
        false,
        50,
        ThreadOrder::OldestFirst,
    )
    .await
    .expect("thread");
    let total = content::count_comments_for_target(pool, thread)
        .await
        .expect("count");
    assert_eq!(
        total,
        page.items.len() as i64,
        "the count answers for the page"
    );
    ids(&page)
}

/// The rows and the count are asserted against each other and against the
/// rows that must stand, under either pending filter: a filter on one of
/// the two alone would pass neither.
///
/// The comments of a person the reader hides leave the thread and its count together, and an unhide returns them to their places.
/// ´claim:content:a-hidden-persons-comments-leave-the-thread-and-its-count´
#[sqlx::test(migrations = "../../migrations")]
async fn a_hidden_persons_comments_leave_the_thread_and_its_count(pool: PgPool) {
    let m = mixed(&pool).await;
    let [a, b, c, d] = m.others;
    let all = Thread {
        target: m.host,
        reader: Some(m.reader),
        include_pending: true,
    };
    let settled = Thread {
        include_pending: false,
        ..all
    };
    assert_eq!(counted(&pool, all).await, m.every);

    hide(&pool, m.reader, m.hidden).await;
    assert_eq!(counted(&pool, all).await, vec![a, b, c, d]);
    assert_eq!(counted(&pool, settled).await, vec![a, b]);

    postgres_store::hidden::unhide(&pool, m.reader, m.hidden)
        .await
        .expect("unhides");
    assert_eq!(counted(&pool, all).await, m.every);
    assert_eq!(counted(&pool, settled).await, m.every[..4]);
}

/// A page is filled past the rows left out, never served short: a page
/// shorter than its limit reads as the thread's end. One entry at a time,
/// so every hidden row stands on a page boundary, in both orders and both
/// directions — each of the walk's four statements in turn.
///
/// A walk over a thread with hidden rows in it fills every page past them, in either order and direction.
/// ´claim:content:a-thread-walk-fills-its-pages-past-hidden-rows´
#[sqlx::test(migrations = "../../migrations")]
async fn a_thread_walk_fills_its_pages_past_hidden_rows(pool: PgPool) {
    let m = mixed(&pool).await;
    hide(&pool, m.reader, m.hidden).await;
    let thread = Thread {
        target: m.host,
        reader: Some(m.reader),
        include_pending: true,
    };
    let oldest = m.others.to_vec();
    let newest: Vec<Uuid> = m.others.iter().rev().copied().collect();
    for (order, backward, expected) in [
        (ThreadOrder::OldestFirst, false, &oldest),
        (ThreadOrder::OldestFirst, true, &newest),
        (ThreadOrder::NewestFirst, false, &newest),
        (ThreadOrder::NewestFirst, true, &oldest),
    ] {
        let mut seen = Vec::new();
        let mut cursor = None;
        while seen.len() <= expected.len() {
            let page =
                content::comments_for_target(&pool, thread, cursor, backward, 1, order)
                    .await
                    .expect("thread");
            if page.items.is_empty() {
                break;
            }
            cursor = Some(cursor_at(&page, 0));
            seen.extend(ids(&page));
        }
        assert_eq!(&seen, expected, "{order:?}, backward {backward}");
    }
}

/// A hide is one reader's choice. The person hidden, another reader and a
/// guest are asked for beside the reader who hid, so a filter keyed on
/// anything but the reader's own list fails here.
///
/// A hide changes the thread and the count of the reader who made it, and of nobody else.
/// ´claim:content:a-hide-changes-only-its-readers-thread´
#[sqlx::test(migrations = "../../migrations")]
async fn a_hide_changes_only_its_readers_thread(pool: PgPool) {
    let m = mixed(&pool).await;
    let other = actor(&pool, "other").await;
    hide(&pool, m.reader, m.hidden).await;
    let as_reader = |reader| Thread {
        target: m.host,
        reader,
        include_pending: true,
    };
    assert_eq!(counted(&pool, as_reader(Some(m.reader))).await, m.others);
    for reader in [None, Some(other), Some(m.hidden)] {
        assert_eq!(counted(&pool, as_reader(reader)).await, m.every);
    }
}
