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
//! **A run ends when nothing of the piece reads any more**, not when the
//! engine reports success: [`finish`] counts the versions that still show
//! their words under the same lock. An edit whose display row was staged
//! as the removal ran keeps the run open (open-questions.md Q65).

use common::l1::census::Family;
use sqlx::PgConnection;
use uuid::Uuid;

use crate::PgPool;
use crate::freeze::{self, FreezeKind};
use crate::removal::{self, ContentNode, PlatformCause, Removal};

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

/// One piece as it stands. Its row can be gone while its order stands: the
/// cleanup of a write that never landed deletes the piece.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Standing {
    pub piece: Option<Piece>,
    pub order: Option<Order>,
    /// Whose mark it wears; None while readers see it.
    pub removal: Option<Removal>,
}

/// Why a piece is not ordered away. In every case nothing was written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refusal {
    NotFound(NotFound),
    /// CoGra ordered it before. Asking again is no error.
    Ordered(Order),
    /// It was removed by its author, or with its author's account.
    Removed(Removal),
}

/// What an operator is told before they confirm.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Extent {
    /// Versions that still show their words.
    pub versions: i64,
    /// The pictures and videos on those versions.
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
    let removal = match (removed, kind) {
        (false, _) => None,
        (true, ContentKind::Post) => removal::post_removals(&mut *conn, &[id]).await?.remove(&id),
        (true, ContentKind::Comment) => removal::comment_removals(&mut *conn, &[id])
            .await?
            .remove(&id),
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
        removal,
    }))
}

/// The piece an order would remove, or what refuses it.
pub async fn removable(
    conn: &mut PgConnection,
    kind: ContentKind,
    id: Uuid,
) -> Result<Result<Piece, Refusal>, sqlx::Error> {
    let standing = match standing(conn, kind, id).await? {
        Ok(standing) => standing,
        Err(not_found) => return Ok(Err(Refusal::NotFound(not_found))),
    };
    Ok(match standing {
        Standing {
            order: Some(order), ..
        } => Err(Refusal::Ordered(order)),
        Standing {
            removal: Some(removal),
            ..
        } => Err(Refusal::Removed(removal)),
        Standing {
            piece: Some(piece), ..
        } => Ok(piece),
        Standing { piece: None, .. } => Err(Refusal::NotFound(NotFound::Unknown)),
    })
}

/// Writes the order for one piece, or refuses it. The refusals are read
/// under the piece's lock, which a removal and an edit take too.
pub async fn order(
    pool: &PgPool,
    kind: ContentKind,
    id: Uuid,
    cause: PlatformCause,
    case_number: &CaseNumber,
    operator: &Operator,
) -> Result<Result<Order, Refusal>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    removal::lock_node(&mut tx, kind.node(id)).await?;
    let piece = match removable(&mut tx, kind, id).await? {
        Ok(piece) => piece,
        Err(refusal) => return Ok(Err(refusal)),
    };
    let row = sqlx::query!(
        "INSERT INTO content_removals
             (id, kind, content_id, node_id, author_id, cause, case_number, operator)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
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

/// Ends an order's run if no version of its piece still shows its words,
/// read under the piece's lock. False while one does. A piece whose row is
/// gone shows nothing.
pub async fn finish(pool: &PgPool, order: &Order) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    removal::lock_node(&mut tx, order.kind.node(order.content_id)).await?;
    let still_reads = sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM post_versions
                          WHERE post_id = $1 AND redaction_reason IS NULL)
               OR EXISTS (SELECT 1 FROM comment_versions
                          WHERE comment_id = $1 AND redaction_reason IS NULL) AS "reads!""#,
        order.content_id,
    )
    .fetch_one(&mut *tx)
    .await?;
    if still_reads {
        return Ok(false);
    }
    sqlx::query!(
        "UPDATE content_removals SET finished_at = NOW() WHERE id = $1 AND finished_at IS NULL",
        order.id,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(true)
}

/// What removing a piece takes, and what of it stays: a picture another
/// post, comment or profile shows keeps its place there
/// (`media_live_placed`).
pub async fn extent(pool: &PgPool, piece: &Piece) -> Result<Extent, sqlx::Error> {
    let counts = sqlx::query!(
        r#"WITH own AS (
               SELECT DISTINCT a.attachment_id AS media_id
               FROM post_attachments a
               JOIN post_versions v ON v.version_id = a.post_version_id
               WHERE v.post_id = $1 AND v.redaction_reason IS NULL
               UNION
               SELECT DISTINCT a.attachment_id
               FROM comment_attachments a
               JOIN comment_versions v ON v.version_id = a.comment_version_id
               WHERE v.comment_id = $1 AND v.redaction_reason IS NULL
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
    )
    .fetch_one(pool)
    .await?;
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
