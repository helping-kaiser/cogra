//! ´mod:module:content-removal´
//!
//! CoGra's own removal of one post or comment (erasure.md §5; data-model.md
//! `content_removals`): the order an operator gives, what refuses it, and
//! when its run is finished.
//!
//! An order is one row, written by the operator's command and carried out
//! by the server's executor. What refuses it is asked twice: before the
//! operator confirms, and again in the transaction that writes the row,
//! under the piece's lock ([`crate::removal::lock_node`]), so a removal the
//! author made in between is seen.
//!
//! **One rule says when nothing of a piece is left**, for the refusal and
//! for the end of a run alike: no version shows its words, no act of its
//! chain holds bytes, and no picture of it is still public that nothing
//! else shows. Which pictures are the piece's is one rule too
//! ([`media_of`]). A piece can wear a mark and have parts standing: its author
//! can remove the newest version alone. [`removable`] lets such a piece be
//! ordered, and [`finish`] ends no run before the rule holds, whatever the
//! engine reported. An edit whose display row was staged as the removal ran
//! keeps the run open (open-questions.md Q65).
//!
//! **The end holds the pictures itself.** The engine offers the hold what
//! the bytes it archived name, so a picture a late row still showed at that
//! moment is offered once and never again. [`finish`] offers every picture
//! of the piece, and gives CoGra's mark to a piece the engine left without.

use common::envelope::CograContent;
use common::l1::census::Family;
use sqlx::PgConnection;
use uuid::Uuid;

use crate::PgPool;
use crate::freeze::{self, FreezeKind};
use crate::removal::{self, ACCOUNT_REMOVAL, AUTHOR_REMOVAL, ContentNode, PlatformCause, Removal};
use crate::retention;

type Timestamp = chrono::DateTime<chrono::Utc>;

/// What an operator can remove.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContentKind {
    Post,
    Comment,
}

impl ContentKind {
    /// The kind as the table and the operator spell it.
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Post => "post",
            Self::Comment => "comment",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        [Self::Post, Self::Comment]
            .into_iter()
            .find(|k| k.as_str() == s)
    }

    /// The family of the piece's own acts.
    pub const fn family(self) -> Family {
        match self {
            Self::Post => Family::Publish,
            Self::Comment => Family::Review,
        }
    }

    pub const fn node(self, id: Uuid) -> ContentNode {
        match self {
            Self::Post => ContentNode::Post(id),
            Self::Comment => ContentNode::Comment(id),
        }
    }
}

/// `prefix`, then between `min` and `max` ASCII digits and nothing else.
fn numbered(s: &str, prefix: &str, min: usize, max: usize) -> bool {
    s.strip_prefix(prefix).is_some_and(|digits| {
        (min..=max).contains(&digits.len()) && digits.bytes().all(|b| b.is_ascii_digit())
    })
}

/// The number of a case, `C-<year>-<number>`: it takes no text, so nothing
/// about a person fits in it. The table's check is the same rule.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CaseNumber(String);

impl CaseNumber {
    pub fn parse(s: &str) -> Option<Self> {
        let (year, number) = s.rsplit_once('-')?;
        (numbered(year, "C-", 4, 4) && numbered(number, "", 1, 5)).then(|| Self(s.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Who gives an order, `op<number>`: a number, never a name. The table's
/// check is the same rule.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Operator(String);

impl Operator {
    pub fn parse(s: &str) -> Option<Self> {
        numbered(s, "op", 1, 3).then(|| Self(s.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// One post or comment, as an order names it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Piece {
    pub kind: ContentKind,
    pub id: Uuid,
    /// The identifier the graph knows it by.
    pub node_id: String,
    pub author_id: Uuid,
    pub author_handle: String,
    pub written_at: Timestamp,
}

/// One order and how far its run is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Order {
    pub id: Uuid,
    pub kind: ContentKind,
    pub content_id: Uuid,
    pub node_id: String,
    pub author_id: Uuid,
    pub cause: PlatformCause,
    pub case_number: String,
    pub operator: String,
    pub ordered_at: Timestamp,
    /// None while the server still works on it.
    pub finished_at: Option<Timestamp>,
}

/// Maps one order row onto the struct; the decodes of the kind and the
/// cause are fallible.
macro_rules! order_from_row {
    ($r:expr) => {{
        let r = $r;
        match (ContentKind::parse(&r.kind), PlatformCause::parse(&r.cause)) {
            (Some(kind), Some(cause)) => Ok(Order {
                id: r.id,
                kind,
                content_id: r.content_id,
                node_id: r.node_id,
                author_id: r.author_id,
                cause,
                case_number: r.case_number,
                operator: r.operator,
                ordered_at: r.ordered_at,
                finished_at: r.finished_at,
            }),
            _ => Err(sqlx::Error::Decode(
                "a content removal of an unknown kind or cause".into(),
            )),
        }
    }};
}

/// Why no piece answers to an id and a kind.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotFound {
    /// No post and no comment has this id.
    Unknown,
    /// The id is one of the other kind.
    OtherKind(ContentKind),
    /// It waits with an application: it was never published, and it goes
    /// with its account.
    Carried,
}

/// Whose removal a mark is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Remover {
    Author,
    /// The holder deleted the account with everything it wrote.
    AccountByHolder,
    /// CoGra deleted the account.
    AccountByPlatform,
    /// CoGra removed the piece by itself, on an order.
    Platform,
    Moderation,
}

/// The mark a removed piece wears.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mark {
    pub by: Remover,
    pub at: Timestamp,
}

/// One piece as it stands. Its row can be gone while its order stands: the
/// cleanup of a write that never landed deletes the piece.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Standing {
    pub piece: Option<Piece>,
    pub order: Option<Order>,
    /// Whose mark it wears; None while readers see it.
    pub mark: Option<Mark>,
}

/// A piece an order can take.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Removable {
    pub piece: Piece,
    /// The mark it wears already, when parts of it stand behind one. It
    /// keeps that mark.
    pub mark: Option<Mark>,
}

/// Why a piece is not ordered away. In every case nothing was written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refusal {
    NotFound(NotFound),
    /// CoGra ordered it before. Asking again is no error.
    Ordered(Order),
    /// It was removed before, and nothing of it is left.
    Removed(Mark),
    /// Its mark is no longer the one the operator was told of: this one, or
    /// none. What they confirmed is not what an order would do now.
    MarkChanged(Option<Mark>),
}

/// What an operator is told before they confirm.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Extent {
    /// Versions that still show their words.
    pub versions: i64,
    /// The pictures, videos and video posters on those versions, and those
    /// of removed versions that are still public. A video and its poster
    /// are two.
    pub media: i64,
    /// How many of them something else still shows, so they stay live.
    pub media_elsewhere: i64,
    /// The author's account is under a legal hold.
    pub held: bool,
    /// The author's account has a mail address, and it is verified.
    pub mail_verified: bool,
}

/// Reads one piece by its id: the piece, its order and its mark.
pub async fn standing(
    conn: &mut PgConnection,
    kind: ContentKind,
    id: Uuid,
) -> Result<Result<Standing, NotFound>, sqlx::Error> {
    let order = by_content(&mut *conn, id).await?;
    let row = sqlx::query!(
        r#"SELECT p.kind AS "kind!", p.node_id AS "node_id!", p.author_id AS "author_id!",
                  p.created_at AS "written_at!", a.handle
           FROM (SELECT 'post' AS kind, l1_node_id AS node_id, author_id, created_at
                 FROM posts WHERE id = $1
                 UNION ALL
                 SELECT 'comment', l1_node_id, author_id, created_at
                 FROM comments WHERE id = $1) p
           JOIN actors a ON a.id = p.author_id"#,
        id,
    )
    .fetch_optional(&mut *conn)
    .await?;
    let found = row
        .as_ref()
        .and_then(|r| ContentKind::parse(&r.kind))
        .or(order.as_ref().map(|o| o.kind));
    let Some(found) = found else {
        let carried = is_carried(&mut *conn, id).await?;
        return Ok(Err(if carried {
            NotFound::Carried
        } else {
            NotFound::Unknown
        }));
    };
    if found != kind {
        return Ok(Err(NotFound::OtherKind(found)));
    }
    let node = kind.node(id);
    let removed = removal::current_version(&mut *conn, node)
        .await?
        .is_some_and(|v| v.redacted);
    let removal: Option<Removal> = match (removed, kind) {
        (false, _) => None,
        (true, ContentKind::Post) => removal::post_removals(&mut *conn, &[id]).await?.remove(&id),
        (true, ContentKind::Comment) => removal::comment_removals(&mut *conn, &[id])
            .await?
            .remove(&id),
    };
    let mark = match removal {
        None => None,
        Some(removal) => Some(mark_of(&mut *conn, id, order.is_some(), removal).await?),
    };
    Ok(Ok(Standing {
        piece: row.map(|r| Piece {
            kind,
            id,
            node_id: r.node_id,
            author_id: r.author_id,
            author_handle: r.handle,
            written_at: r.written_at,
        }),
        order,
        mark,
    }))
}

/// Whose removal a tombstone records. A piece CoGra took by itself has an
/// order, and one that went with an account CoGra deleted can have one too:
/// the account's deletion came first if it was claimed before the mark.
async fn mark_of(
    conn: &mut PgConnection,
    id: Uuid,
    ordered: bool,
    removal: Removal,
) -> Result<Mark, sqlx::Error> {
    let by = match removal.reason.as_str() {
        AUTHOR_REMOVAL => Remover::Author,
        ACCOUNT_REMOVAL => Remover::AccountByHolder,
        reason if PlatformCause::of_removal_reason(reason).is_none() => Remover::Moderation,
        _ => {
            if ordered && !went_with_its_account(conn, id, removal.at).await? {
                Remover::Platform
            } else {
                Remover::AccountByPlatform
            }
        }
    };
    Ok(Mark { by, at: removal.at })
}

/// Whether CoGra had claimed the deletion of the author's account by `at`.
async fn went_with_its_account(
    conn: &mut PgConnection,
    id: Uuid,
    at: Timestamp,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM auth_account_deletions d
                          JOIN content_removals r ON r.author_id = d.user_id
                          WHERE r.content_id = $1 AND d.cause IS NOT NULL
                            AND d.executed_at <= $2) AS "claimed!""#,
        id,
        at,
    )
    .fetch_one(conn)
    .await
}

/// The piece an order would remove, or what refuses it. One that was
/// removed before is refused only when nothing of it is left.
pub async fn removable(
    conn: &mut PgConnection,
    kind: ContentKind,
    id: Uuid,
) -> Result<Result<Removable, Refusal>, sqlx::Error> {
    let standing = match standing(conn, kind, id).await? {
        Ok(standing) => standing,
        Err(not_found) => return Ok(Err(Refusal::NotFound(not_found))),
    };
    if let Some(order) = standing.order {
        return Ok(Err(Refusal::Ordered(order)));
    }
    let Some(piece) = standing.piece else {
        return Ok(Err(Refusal::NotFound(NotFound::Unknown)));
    };
    if let Some(mark) = &standing.mark {
        let chain = Chain::of_piece(&piece);
        let mut left = still_reads(&mut *conn, id).await? || holds_bytes(&mut *conn, chain).await?;
        if !left {
            let media = media_of(&mut *conn, chain).await?;
            left = any_public_unshown(&mut *conn, &media).await?;
        }
        if !left {
            return Ok(Err(Refusal::Removed(mark.clone())));
        }
    }
    Ok(Ok(Removable {
        piece,
        mark: standing.mark,
    }))
}

/// What names a piece's acts: its content id, its node, its author and the
/// family of its acts.
#[derive(Debug, Clone, Copy)]
struct Chain<'a> {
    kind: ContentKind,
    id: Uuid,
    node_id: &'a str,
    author_id: Uuid,
}

impl<'a> Chain<'a> {
    fn of_piece(piece: &'a Piece) -> Self {
        Self {
            kind: piece.kind,
            id: piece.id,
            node_id: &piece.node_id,
            author_id: piece.author_id,
        }
    }

    fn of_order(order: &'a Order) -> Self {
        Self {
            kind: order.kind,
            id: order.content_id,
            node_id: &order.node_id,
            author_id: order.author_id,
        }
    }
}

/// Whether a version of the piece still shows its words.
async fn still_reads(db: impl sqlx::PgExecutor<'_>, id: Uuid) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM post_versions
                          WHERE post_id = $1 AND redaction_reason IS NULL)
               OR EXISTS (SELECT 1 FROM comment_versions
                          WHERE comment_id = $1 AND redaction_reason IS NULL) AS "reads!""#,
        id,
    )
    .fetch_one(db)
    .await
}

/// Whether an act of the chain still holds its bytes, in its carriage or in
/// its staged row: the landed acts and the ones in flight, by the rule the
/// removal finds them by.
async fn holds_bytes(db: impl sqlx::PgExecutor<'_>, chain: Chain<'_>) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS (
                      SELECT 1 FROM staged_writes s
                      LEFT JOIN act_payloads c ON c.act_id = s.act_id
                      WHERE s.actor_id = $1 AND s.family = $2 AND s.target = $3
                        AND (length(s.payload) > 0 OR length(c.payload) > 0))
               OR EXISTS (
                      SELECT 1 FROM mirror_records r
                      JOIN actors a ON a.realization_address = r.author
                      JOIN mirror_record_legs l ON l.record_id = r.record_id
                      JOIN act_payloads c ON c.act_id = r.record_id
                      WHERE a.id = $1 AND r.family = $2
                        AND l.leg IN ('binary', 't') AND l.target = $3
                        AND length(c.payload) > 0) AS "holds!""#,
        chain.author_id,
        chain.kind.family().as_str(),
        chain.node_id,
    )
    .fetch_one(db)
    .await
}

/// Every asset of the piece, posters included, and no other piece's: what
/// stands on any of its versions, removed ones too, and what its archive
/// units name, whoever archived them. An edit can be archived and then
/// expire, and then its unit alone still knows its pictures.
async fn media_of(conn: &mut PgConnection, chain: Chain<'_>) -> Result<Vec<Uuid>, sqlx::Error> {
    let mut media = sqlx::query_scalar!(
        r#"WITH placed AS (
               SELECT a.attachment_id, a.cover_media_id
               FROM post_attachments a
               JOIN post_versions v ON v.version_id = a.post_version_id
               WHERE v.post_id = $1
               UNION
               SELECT a.attachment_id, a.cover_media_id
               FROM comment_attachments a
               JOIN comment_versions v ON v.version_id = a.comment_version_id
               WHERE v.comment_id = $1
           ), acts AS (
               SELECT s.act_id FROM staged_writes s
               WHERE s.actor_id = $2 AND s.family = $3 AND s.target = $4
               UNION
               SELECT r.record_id FROM mirror_records r
               JOIN actors a ON a.realization_address = r.author
               JOIN mirror_record_legs l ON l.record_id = r.record_id
               WHERE a.id = $2 AND r.family = $3
                 AND l.leg IN ('binary', 't') AND l.target = $4
           )
           SELECT attachment_id AS "media_id!" FROM placed
           UNION
           SELECT cover_media_id FROM placed WHERE cover_media_id IS NOT NULL
           UNION
           SELECT m.media_id FROM acts
           JOIN retention_archive u ON u.original_id = acts.act_id
           JOIN retention_archive_media m ON m.archive_id = u.id"#,
        chain.id,
        chain.author_id,
        chain.kind.family().as_str(),
        chain.node_id,
    )
    .fetch_all(&mut *conn)
    .await?;
    media.extend(media_of_units(conn, chain).await?);
    Ok(media)
}

/// The assets of the author's archive units whose envelope names the piece.
/// A unit is filed under its act, so once the act's rows are gone the
/// envelope alone ties it to its piece. The query keeps the units whose
/// bytes hold the piece's id anywhere; the envelope's own field decides.
async fn media_of_units(
    conn: &mut PgConnection,
    chain: Chain<'_>,
) -> Result<Vec<Uuid>, sqlx::Error> {
    let units = sqlx::query!(
        r#"SELECT decode(u.original_data->>'envelope', 'hex') AS "envelope!",
                  ARRAY(SELECT m.media_id FROM retention_archive_media m
                        WHERE m.archive_id = u.id) AS "media!"
           FROM actors a
           JOIN retention_archive u
             ON starts_with(u.original_id, 'act:' || a.realization_address || ':')
           WHERE a.id = $1
             AND position(replace($2::uuid::text, '-', '') IN u.original_data->>'envelope') > 0
             AND EXISTS (SELECT 1 FROM retention_archive_media m WHERE m.archive_id = u.id)"#,
        chain.author_id,
        chain.id,
    )
    .fetch_all(conn)
    .await?;
    Ok(units
        .into_iter()
        .filter(|unit| {
            CograContent::read_payload(&unit.envelope).is_ok_and(|e| e.fields.node == chain.id)
        })
        .flat_map(|unit| unit.media)
        .collect())
}

/// Whether one of these assets is still public though nothing shows it.
/// One that another piece shows belongs there and is none.
async fn any_public_unshown(
    db: impl sqlx::PgExecutor<'_>,
    media: &[Uuid],
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM media_attachments
                          WHERE id = ANY($1) AND held_at IS NULL
                            AND NOT media_live_placed(id)) AS "public!""#,
        media,
    )
    .fetch_one(db)
    .await
}

/// Writes the order for one piece, or refuses it. The refusals are read
/// under the piece's lock, which a removal and an edit take too. `seen` is
/// the mark the operator was told of: another one now refuses, and so does
/// none in its place.
///
/// The row keeps which marks count at the end of the run
/// ([`mark_if_unmarked`]): `mark_from` is the version id of the mark the
/// piece wears, or the first id a later version can get. An id and not a
/// moment, because a mark carries the moment its transaction began: an
/// author's removal that waits for this lock writes its mark after the
/// order and dates it before.
pub async fn order(
    pool: &PgPool,
    seen: &Removable,
    cause: PlatformCause,
    case_number: &CaseNumber,
    operator: &Operator,
) -> Result<Result<Order, Refusal>, sqlx::Error> {
    let Piece { kind, id, .. } = seen.piece;
    let mut tx = pool.begin().await?;
    removal::lock_node(&mut tx, kind.node(id)).await?;
    let Removable { piece, mark } = match removable(&mut tx, kind, id).await? {
        Ok(removable) => removable,
        Err(refusal) => return Ok(Err(refusal)),
    };
    if mark != seen.mark {
        return Ok(Err(Refusal::MarkChanged(mark)));
    }
    let row = sqlx::query!(
        "WITH v AS (
             SELECT version_id, created_at FROM post_versions WHERE post_id = $3
             UNION ALL
             SELECT version_id, created_at FROM comment_versions WHERE comment_id = $3
         )
         INSERT INTO content_removals
             (id, kind, content_id, node_id, author_id, cause, case_number, operator, mark_from)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
                 COALESCE((SELECT version_id FROM v WHERE created_at = $9),
                          (SELECT MAX(version_id) + 1 FROM v), 1))
         RETURNING id, kind, content_id, node_id, author_id, cause, case_number, operator,
                   ordered_at, finished_at",
        Uuid::new_v4(),
        kind.as_str(),
        id,
        piece.node_id,
        piece.author_id,
        cause.as_str(),
        case_number.as_str(),
        operator.as_str(),
        mark.map(|m| m.at),
    )
    .fetch_one(&mut *tx)
    .await?;
    let order = order_from_row!(row)?;
    tx.commit().await?;
    Ok(Ok(order))
}

/// The order given for one piece, if one was.
pub async fn by_content(
    db: impl sqlx::PgExecutor<'_>,
    content_id: Uuid,
) -> Result<Option<Order>, sqlx::Error> {
    sqlx::query!(
        "SELECT id, kind, content_id, node_id, author_id, cause, case_number, operator,
                ordered_at, finished_at
         FROM content_removals WHERE content_id = $1",
        content_id,
    )
    .fetch_optional(db)
    .await?
    .map(|r| order_from_row!(r))
    .transpose()
}

/// Every order whose run is not finished, oldest first.
pub async fn open(pool: &PgPool) -> Result<Vec<Order>, sqlx::Error> {
    sqlx::query!(
        "SELECT id, kind, content_id, node_id, author_id, cause, case_number, operator,
                ordered_at, finished_at
         FROM content_removals WHERE finished_at IS NULL
         ORDER BY ordered_at, id",
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|r| order_from_row!(r))
    .collect()
}

/// How a run came out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Run {
    /// Nothing of the piece is left and its order ended.
    pub ended: bool,
    /// The assets this call moved under hold; their bytes are still to be
    /// moved.
    pub held: Vec<Uuid>,
}

/// Holds every asset of the piece that nothing live shows
/// ([`retention::hold_unplaced`]), and ends the order's run if nothing of
/// the piece is left, both under the piece's lock. A piece whose row is
/// gone shows nothing.
///
/// The lock keeps a new version out and lets one expire, here or on a piece
/// that shares a picture. So what reads is asked first and the pictures
/// last: a version that goes in between keeps the run open, and the next
/// one holds what it showed.
pub async fn finish(pool: &PgPool, order: &Order) -> Result<Run, sqlx::Error> {
    let mut tx = pool.begin().await?;
    removal::lock_node(&mut tx, order.kind.node(order.content_id)).await?;
    let chain = Chain::of_order(order);
    let left =
        still_reads(&mut *tx, order.content_id).await? || holds_bytes(&mut *tx, chain).await?;
    let media = media_of(&mut tx, chain).await?;
    let held = retention::hold_unplaced(&mut tx, &media).await?;
    let ended = !left && !any_public_unshown(&mut *tx, &media).await?;
    if ended {
        mark_if_unmarked(&mut tx, order).await?;
        sqlx::query!(
            "UPDATE content_removals SET finished_at = NOW()
             WHERE id = $1 AND finished_at IS NULL",
            order.id,
        )
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(Run { ended, held })
}

/// Gives a piece whose current version CoGra removed the mark of that
/// removal, dated now, unless it wears a mark that counts. The engine marks
/// a piece as it takes the current version; one that was an older version
/// then, behind an edit that expired since, was taken without.
///
/// A piece wears its newest removed version, the one readers are shown. That
/// is a mark if it is a version of its own: written at the removal, never
/// pending, with the landing of the version it covers or with none. It
/// counts, whoever's it is, if the piece wore it at the order or if it was
/// written since ([`order`], `mark_from`). An older one had stopped showing
/// with the edit it covered and shows again only because a newer edit
/// expired.
async fn mark_if_unmarked(conn: &mut PgConnection, order: &Order) -> Result<(), sqlx::Error> {
    let node = order.kind.node(order.content_id);
    let Some(head) = removal::current_version(&mut *conn, node).await? else {
        return Ok(());
    };
    let row = sqlx::query!(
        r#"WITH v AS (
               SELECT version_id, redaction_reason, pending, landed_epoch, position, created_at
               FROM post_versions WHERE post_id = $1
               UNION ALL
               SELECT version_id, redaction_reason, pending, landed_epoch, position, created_at
               FROM comment_versions WHERE comment_id = $1
           ), worn AS (
               SELECT version_id, pending, landed_epoch, position FROM v
               WHERE redaction_reason IS NOT NULL
               ORDER BY created_at DESC, version_id DESC
               LIMIT 1
           )
           SELECT (SELECT redaction_reason FROM v WHERE version_id = $2) AS current,
                  EXISTS (SELECT 1 FROM worn
                          JOIN content_removals r ON r.id = $3
                          WHERE worn.version_id >= r.mark_from AND NOT worn.pending
                            AND (worn.landed_epoch IS NULL
                                 OR EXISTS (SELECT 1 FROM v covered
                                            WHERE covered.landed_epoch = worn.landed_epoch
                                              AND covered.position = worn.position
                                              AND covered.version_id < worn.version_id)))
                      AS "marked!""#,
        order.content_id,
        head.version_id,
        order.id,
    )
    .fetch_one(&mut *conn)
    .await?;
    let by_cogra = row
        .current
        .is_some_and(|reason| PlatformCause::of_removal_reason(&reason).is_some());
    if by_cogra && !row.marked {
        removal::append_tombstone(conn, node, &head, order.cause.removal_reason()).await?;
    }
    Ok(())
}

/// What removing a piece takes, and what of it stays: a picture another
/// post, comment or profile shows keeps its place there
/// (`media_live_placed`).
pub async fn extent(pool: &PgPool, piece: &Piece) -> Result<Extent, sqlx::Error> {
    let mut conn = pool.acquire().await?;
    let media = media_of(&mut conn, Chain::of_piece(piece)).await?;
    let counts = sqlx::query!(
        r#"WITH own AS (
               SELECT m.id AS media_id
               FROM media_attachments m
               WHERE m.id = ANY($2)
                 AND (EXISTS (SELECT 1 FROM post_attachments a
                              JOIN post_versions v ON v.version_id = a.post_version_id
                              WHERE m.id IN (a.attachment_id, a.cover_media_id)
                                AND v.post_id = $1 AND v.redaction_reason IS NULL)
                   OR EXISTS (SELECT 1 FROM comment_attachments a
                              JOIN comment_versions v ON v.version_id = a.comment_version_id
                              WHERE m.id IN (a.attachment_id, a.cover_media_id)
                                AND v.comment_id = $1 AND v.redaction_reason IS NULL)
                   OR (m.held_at IS NULL AND NOT media_live_placed(m.id)))
           )
           SELECT (SELECT COUNT(*) FROM post_versions
                   WHERE post_id = $1 AND redaction_reason IS NULL)
                + (SELECT COUNT(*) FROM comment_versions
                   WHERE comment_id = $1 AND redaction_reason IS NULL) AS "versions!",
                  (SELECT COUNT(*) FROM own) AS "media!",
                  (SELECT COUNT(*) FROM own WHERE
                       EXISTS (SELECT 1 FROM post_attachments a
                               JOIN post_versions v ON v.version_id = a.post_version_id
                               WHERE own.media_id IN (a.attachment_id, a.cover_media_id)
                                 AND v.post_id <> $1 AND v.redaction_reason IS NULL)
                    OR EXISTS (SELECT 1 FROM comment_attachments a
                               JOIN comment_versions v ON v.version_id = a.comment_version_id
                               WHERE own.media_id IN (a.attachment_id, a.cover_media_id)
                                 AND v.comment_id <> $1 AND v.redaction_reason IS NULL)
                    OR EXISTS (SELECT 1 FROM actor_profile_versions p
                               WHERE p.avatar_id = own.media_id
                                 AND p.redaction_reason IS NULL)) AS "elsewhere!""#,
        piece.id,
        &media,
    )
    .fetch_one(&mut *conn)
    .await?;
    drop(conn);
    let mail_verified = sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM user_credentials
                          WHERE actor_id = $1 AND email IS NOT NULL
                            AND email_verified_at IS NOT NULL) AS "verified!""#,
        piece.author_id,
    )
    .fetch_one(pool)
    .await?;
    let held = freeze::standing(pool, piece.author_id)
        .await?
        .is_some_and(|f| f.kind == FreezeKind::Hold);
    Ok(Extent {
        versions: counts.versions,
        media: counts.media,
        media_elsewhere: counts.elsewhere,
        held,
        mail_verified,
    })
}

/// Whether the id names a post or comment that waits with an application.
async fn is_carried(db: impl sqlx::PgExecutor<'_>, id: Uuid) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM staged_writes
                          WHERE node_id = $1 AND state = 'carried') AS "carried!""#,
        id,
    )
    .fetch_one(db)
    .await
}
