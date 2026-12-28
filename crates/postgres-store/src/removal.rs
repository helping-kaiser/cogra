//! ´mod:module:removal´
//!
//! The display half of per-content removal (erasure.md §1; data-model.md
//! "Display-content versioning"): the tombstones a removed post or
//! comment leaves on its version rows, and the mark a reader reads off
//! them. A deleted account's mark is read here too, off the tombstone its
//! deletion wrote ([`account_removals`]).
//!
//! A removal tombstones in two motions, both inside the transaction that
//! reduces the act they belong to:
//!
//! - **Every version row of a removed act is blanked in place** — its
//!   words, its title and description, the description of each of its
//!   pictures and its sensitive mark go, and its `redaction_reason` says
//!   why. The row itself stays: it keeps its place in the node's order,
//!   its landing coordinates and, for an edit still in flight, its
//!   pending mark, so the record landing over it later finds it and
//!   stamps its order onto a row that shows nothing.
//! - **The head act also appends one tombstone row**, whose `created_at`
//!   is the removal's own instant — the mark's moment, which no blanked
//!   row can carry, since each keeps the instant it was authored at. It
//!   copies the head version's landing coordinates, so over a landed head
//!   it is the current version and its empty gallery the gallery a reader
//!   gets; over a pending head it sorts below the pending row, which is
//!   blanked and still the current version until its record lands.
//!
//! Nothing is deleted. The junction rows of a blanked version stay,
//! emptied of their descriptions, the asset rows stay, and an asset
//! leaves the live store only once `media_live_placed` sees no unredacted
//! placement left.
//!
//! The post and comment halves are written twice for the reason
//! `content`'s are: sqlx's macros take a string literal and nothing that
//! expands to one.

use std::collections::HashMap;

use sqlx::PgConnection;
use uuid::Uuid;

use crate::PgPool;
use crate::content::LandingOrder;

type Timestamp = chrono::DateTime<chrono::Utc>;

/// The archive and tombstone reason of a removal the author asked for
/// (retention-archive.md §1).
pub const AUTHOR_REMOVAL: &str = "user-content-removal";

/// The reason of a removal the author's account deletion swept in.
pub const ACCOUNT_REMOVAL: &str = "user-account-deletion";

/// Who the archive names as the one who removed, for everything CoGra
/// removes itself. It never says who ran the command.
pub const PLATFORM_REMOVER: &str = "cogra";

/// Why CoGra deleted an account (auth.md "Deletion by CoGra") or removed a
/// single post or comment (erasure.md §5): the cause the operator names,
/// recorded with the act and in the reason of everything it removed.
/// Recorded, never served.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlatformCause {
    /// The account or the piece broke CoGra's rules.
    Rules,
    /// A legal reason.
    Legal,
}

impl PlatformCause {
    const ALL: [Self; 2] = [Self::Rules, Self::Legal];

    /// The cause as the rows and the operator spell it.
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Rules => "rules",
            Self::Legal => "legal",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|c| c.as_str() == s)
    }

    /// The archive and tombstone reason of everything removed for it.
    pub const fn removal_reason(self) -> &'static str {
        match self {
            Self::Rules => "platform-rules",
            Self::Legal => "platform-legal",
        }
    }

    /// The cause a reason names; None for every reason that is not
    /// CoGra's own.
    pub fn of_removal_reason(reason: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|c| c.removal_reason() == reason)
    }
}

/// The reasons that say an account was deleted, as against one display
/// value of its profile being removed: a tombstone carrying any other
/// reason is not the account's removal mark ([`account_removals`]).
const ACCOUNT_DELETION_REASONS: [&str; 3] = [
    ACCOUNT_REMOVAL,
    PlatformCause::Rules.removal_reason(),
    PlatformCause::Legal.removal_reason(),
];

/// The version rows one act owns: found by the landing coordinates of its
/// record once it landed, or by the authoring instant its rows carry
/// while it is pending. Either names the act's rows alone —
/// `(node, created_at)` is unique, and landing coordinates are a
/// record's own.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ActRows {
    pub order: Option<LandingOrder>,
    pub instant: Option<Timestamp>,
}

impl ActRows {
    /// Whether the act owns no display row at all — a write never signed,
    /// whose payload never reached a screen.
    pub fn is_empty(&self) -> bool {
        self.order.is_none() && self.instant.is_none()
    }

    fn owns(&self, version: &CurrentVersion) -> bool {
        let by_order = self.order.is_some() && self.order == version.order;
        let by_instant = self.instant.is_some() && self.instant == Some(version.created_at);
        by_order || by_instant
    }
}

/// A node's current version row, as a removal reads it under the node's
/// lock.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CurrentVersion {
    pub version_id: i64,
    pub created_at: Timestamp,
    pub order: Option<LandingOrder>,
    pub redacted: bool,
}

/// Which table a content node's rows live in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContentNode {
    Post(Uuid),
    Comment(Uuid),
}

impl ContentNode {
    pub fn id(self) -> Uuid {
        match self {
            ContentNode::Post(id) | ContentNode::Comment(id) => id,
        }
    }
}

/// What one act's display tombstoning did.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Tombstoned {
    /// Version rows this call blanked.
    pub blanked: u64,
    /// This call appended the node's head tombstone: the act's row was
    /// the current version and the node was not removed before.
    pub appended: bool,
}

/// Locks a content node's entity row for the length of the caller's
/// transaction and reads its current version — None when the node has no
/// row. `FOR UPDATE` serializes removals of one node, and an edit's
/// pending row ([`lock_unremoved`] takes the same row `FOR SHARE`), so no
/// version can appear on a node between a removal's last look at it and
/// its tombstone.
pub async fn lock_node(
    conn: &mut PgConnection,
    node: ContentNode,
) -> Result<Option<CurrentVersion>, sqlx::Error> {
    let locked = match node {
        ContentNode::Post(id) => {
            sqlx::query_scalar!("SELECT id FROM posts WHERE id = $1 FOR UPDATE", id)
                .fetch_optional(&mut *conn)
                .await?
        }
        ContentNode::Comment(id) => {
            sqlx::query_scalar!("SELECT id FROM comments WHERE id = $1 FOR UPDATE", id)
                .fetch_optional(&mut *conn)
                .await?
        }
    };
    if locked.is_none() {
        return Ok(None);
    }
    current_version(conn, node).await
}

/// Locks a content node's entity row `FOR SHARE` and answers whether it
/// is removed — its current version tombstoned. An edit's pending row is
/// written under this lock, so it either lands before a removal locks
/// the node (and the removal sweeps it) or reads the removal and is
/// refused. True for a node with no row: nothing removed it, and the
/// caller's own read of the node answers for its absence.
pub async fn lock_unremoved(
    conn: &mut PgConnection,
    node: ContentNode,
) -> Result<bool, sqlx::Error> {
    let locked = match node {
        ContentNode::Post(id) => {
            sqlx::query_scalar!("SELECT id FROM posts WHERE id = $1 FOR SHARE", id)
                .fetch_optional(&mut *conn)
                .await?
        }
        ContentNode::Comment(id) => {
            sqlx::query_scalar!("SELECT id FROM comments WHERE id = $1 FOR SHARE", id)
                .fetch_optional(&mut *conn)
                .await?
        }
    };
    if locked.is_none() {
        return Ok(true);
    }
    Ok(!current_version(conn, node)
        .await?
        .is_some_and(|v| v.redacted))
}

pub(crate) async fn current_version(
    conn: &mut PgConnection,
    node: ContentNode,
) -> Result<Option<CurrentVersion>, sqlx::Error> {
    let row = match node {
        ContentNode::Post(id) => {
            sqlx::query_as!(
                VersionRow,
                r#"SELECT version_id, created_at, landed_epoch, position,
                          redaction_reason IS NOT NULL AS "redacted!"
                   FROM post_versions WHERE post_id = $1
                   ORDER BY pending DESC,
                            landed_epoch DESC NULLS LAST,
                            position DESC NULLS LAST,
                            created_at DESC, version_id DESC
                   LIMIT 1"#,
                id,
            )
            .fetch_optional(&mut *conn)
            .await?
        }
        ContentNode::Comment(id) => {
            sqlx::query_as!(
                VersionRow,
                r#"SELECT version_id, created_at, landed_epoch, position,
                          redaction_reason IS NOT NULL AS "redacted!"
                   FROM comment_versions WHERE comment_id = $1
                   ORDER BY pending DESC,
                            landed_epoch DESC NULLS LAST,
                            position DESC NULLS LAST,
                            created_at DESC, version_id DESC
                   LIMIT 1"#,
                id,
            )
            .fetch_optional(&mut *conn)
            .await?
        }
    };
    Ok(row.map(VersionRow::into_current))
}

struct VersionRow {
    version_id: i64,
    created_at: Timestamp,
    landed_epoch: Option<i64>,
    position: Option<i64>,
    redacted: bool,
}

impl VersionRow {
    fn into_current(self) -> CurrentVersion {
        let order = match (self.landed_epoch, self.position) {
            (Some(landed_epoch), Some(position)) => Some(LandingOrder {
                landed_epoch,
                position,
            }),
            _ => None,
        };
        CurrentVersion {
            version_id: self.version_id,
            created_at: self.created_at,
            order,
            redacted: self.redacted,
        }
    }
}

/// Tombstones one act's display rows, on the caller's transaction, under
/// the node lock [`lock_node`] took and with `head` the current version it
/// read: every row the act owns is blanked in place, and when the act's
/// row was the unremoved current version, the head tombstone is appended.
///
/// Idempotent: a blanked row is not touched again, and a node whose
/// current version is already a tombstone gets no second one — so a
/// retried removal neither moves the mark's moment nor stacks marks.
pub async fn tombstone_act(
    conn: &mut PgConnection,
    node: ContentNode,
    head: &CurrentVersion,
    act: &ActRows,
    reason: &str,
) -> Result<Tombstoned, sqlx::Error> {
    if act.is_empty() {
        return Ok(Tombstoned::default());
    }
    let (epoch, position) = coordinates(act.order);
    let blanked = match node {
        ContentNode::Post(id) => sqlx::query!(
            "UPDATE post_versions
             SET title = NULL, description = NULL, content = '',
                 sensitive = FALSE, sensitive_reason = NULL,
                 redaction_reason = $2
             WHERE post_id = $1 AND redaction_reason IS NULL
               AND ((landed_epoch = $3 AND position = $4)
                    OR created_at = $5)",
            id,
            reason,
            epoch,
            position,
            act.instant,
        )
        .execute(&mut *conn)
        .await?
        .rows_affected(),
        ContentNode::Comment(id) => sqlx::query!(
            "UPDATE comment_versions
             SET content = '', sensitive = FALSE, sensitive_reason = NULL,
                 redaction_reason = $2
             WHERE comment_id = $1 AND redaction_reason IS NULL
               AND ((landed_epoch = $3 AND position = $4)
                    OR created_at = $5)",
            id,
            reason,
            epoch,
            position,
            act.instant,
        )
        .execute(&mut *conn)
        .await?
        .rows_affected(),
    };
    clear_descriptions(conn, node).await?;
    let appended = !head.redacted && act.owns(head);
    if appended {
        append_tombstone(conn, node, head, reason).await?;
    }
    Ok(Tombstoned { blanked, appended })
}

/// Empties the picture descriptions on the node's tombstoned versions:
/// they are the author's own text, held on the placement rather than on
/// the version row. The placements stay.
///
/// Keyed on the tombstone rather than on the act, so it holds for every
/// removed version of the node whichever call blanked it.
async fn clear_descriptions(conn: &mut PgConnection, node: ContentNode) -> Result<(), sqlx::Error> {
    match node {
        ContentNode::Post(id) => {
            sqlx::query!(
                "UPDATE post_attachments a
                 SET alt_text = NULL
                 FROM post_versions v
                 WHERE v.version_id = a.post_version_id
                   AND v.post_id = $1
                   AND v.redaction_reason IS NOT NULL
                   AND a.alt_text IS NOT NULL",
                id,
            )
            .execute(conn)
            .await?;
        }
        ContentNode::Comment(id) => {
            sqlx::query!(
                "UPDATE comment_attachments a
                 SET alt_text = NULL
                 FROM comment_versions v
                 WHERE v.version_id = a.comment_version_id
                   AND v.comment_id = $1
                   AND v.redaction_reason IS NOT NULL
                   AND a.alt_text IS NOT NULL",
                id,
            )
            .execute(conn)
            .await?;
        }
    }
    Ok(())
}

fn coordinates(order: Option<LandingOrder>) -> (Option<i64>, Option<i64>) {
    match order {
        Some(o) => (Some(o.landed_epoch), Some(o.position)),
        None => (None, None),
    }
}

/// The head tombstone: content emptied, never pending, the head's landing
/// coordinates copied off the head row, and `NOW()`, the removing
/// transaction's own instant, the same one its carriage reduction stamps.
pub(crate) async fn append_tombstone(
    conn: &mut PgConnection,
    node: ContentNode,
    head: &CurrentVersion,
    reason: &str,
) -> Result<(), sqlx::Error> {
    match node {
        ContentNode::Post(id) => {
            sqlx::query!(
                "INSERT INTO post_versions
                     (post_id, title, description, content, redaction_reason,
                      pending, landed_epoch, position,
                      sensitive, sensitive_reason, created_at)
                 SELECT $1, NULL, NULL, '', $2, FALSE,
                        landed_epoch, position, FALSE, NULL, NOW()
                 FROM post_versions WHERE version_id = $3",
                id,
                reason,
                head.version_id,
            )
            .execute(&mut *conn)
            .await?;
        }
        ContentNode::Comment(id) => {
            sqlx::query!(
                "INSERT INTO comment_versions
                     (comment_id, content, redaction_reason,
                      pending, landed_epoch, position,
                      sensitive, sensitive_reason, created_at)
                 SELECT $1, '', $2, FALSE,
                        landed_epoch, position, FALSE, NULL, NOW()
                 FROM comment_versions WHERE version_id = $3",
                id,
                reason,
                head.version_id,
            )
            .execute(&mut *conn)
            .await?;
        }
    }
    Ok(())
}

/// A removed node's mark as stored: why, and when — the head tombstone's
/// instant — plus the moment its content last changed before it, which is
/// what `updatedAt` keeps reading (a removal is no edit).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Removal {
    pub reason: String,
    pub at: Timestamp,
    pub updated_at: Option<Timestamp>,
}

/// The removal marks of the given posts, keyed by post id. A post with no
/// tombstone is absent. The caller reads a mark only off a node whose
/// current version is tombstoned; a node with only an earlier revision
/// removed carries a blanked row and no head tombstone, and is not
/// removed.
///
/// The head tombstone is the newest-instant tombstoned row: it is written
/// at the removal, after every version the node had, and no version is
/// written on a removed node after it.
pub async fn post_removals(
    db: impl sqlx::PgExecutor<'_>,
    ids: &[Uuid],
) -> Result<HashMap<Uuid, Removal>, sqlx::Error> {
    let rows = sqlx::query!(
        r#"SELECT t.post_id AS "post_id!", t.redaction_reason AS "reason!",
                  t.created_at AS "at!",
                  (SELECT created_at FROM post_versions
                   WHERE post_id = t.post_id AND version_id <> t.version_id
                   ORDER BY pending DESC,
                            landed_epoch DESC NULLS LAST,
                            position DESC NULLS LAST,
                            created_at DESC, version_id DESC
                   LIMIT 1) AS updated_at
           FROM (SELECT DISTINCT ON (post_id) post_id, version_id, created_at,
                        redaction_reason
                 FROM post_versions
                 WHERE post_id = ANY($1) AND redaction_reason IS NOT NULL
                 ORDER BY post_id, created_at DESC, version_id DESC) t"#,
        ids,
    )
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| {
            (
                r.post_id,
                Removal {
                    reason: r.reason,
                    at: r.at,
                    updated_at: r.updated_at,
                },
            )
        })
        .collect())
}

/// The comment side of [`post_removals`].
pub async fn comment_removals(
    db: impl sqlx::PgExecutor<'_>,
    ids: &[Uuid],
) -> Result<HashMap<Uuid, Removal>, sqlx::Error> {
    let rows = sqlx::query!(
        r#"SELECT t.comment_id AS "comment_id!", t.redaction_reason AS "reason!",
                  t.created_at AS "at!",
                  (SELECT created_at FROM comment_versions
                   WHERE comment_id = t.comment_id AND version_id <> t.version_id
                   ORDER BY pending DESC,
                            landed_epoch DESC NULLS LAST,
                            position DESC NULLS LAST,
                            created_at DESC, version_id DESC
                   LIMIT 1) AS updated_at
           FROM (SELECT DISTINCT ON (comment_id) comment_id, version_id, created_at,
                        redaction_reason
                 FROM comment_versions
                 WHERE comment_id = ANY($1) AND redaction_reason IS NOT NULL
                 ORDER BY comment_id, created_at DESC, version_id DESC) t"#,
        ids,
    )
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| {
            (
                r.comment_id,
                Removal {
                    reason: r.reason,
                    at: r.at,
                    updated_at: r.updated_at,
                },
            )
        })
        .collect())
}

/// The removal marks of the given accounts, keyed by actor id: who deleted
/// the account, as the reason its profile tombstone carries, and when. An
/// account that stands is absent, and so is one whose tombstone is missing
/// or names no account deletion: nothing is guessed.
///
/// The tombstone is the newest row carrying the deletion's reason and an
/// instant at or after the execution's claim. No other row can be it: a
/// blanked row carries the same reason but keeps the instant it was
/// authored at. It need not be the current version: the blanked row of an
/// update in flight at the claim sorts above it until its record lands.
///
/// The redacted handle is the execution's completion mark
/// (`deletion::close` writes it in the tombstone's own transaction), so an
/// account whose execution is still running is absent too.
pub async fn account_removals(
    pool: &PgPool,
    ids: &[Uuid],
) -> Result<HashMap<Uuid, Removal>, sqlx::Error> {
    let reasons = ACCOUNT_DELETION_REASONS.map(str::to_string);
    let rows = sqlx::query!(
        r#"SELECT t.actor_id AS "actor_id!", t.redaction_reason AS "reason!",
                  t.created_at AS "at!",
                  (SELECT created_at FROM actor_profile_versions
                   WHERE actor_id = t.actor_id AND version_id <> t.version_id
                   ORDER BY pending DESC,
                            landed_epoch DESC NULLS LAST,
                            position DESC NULLS LAST,
                            created_at DESC, version_id DESC
                   LIMIT 1) AS updated_at
           FROM (SELECT DISTINCT ON (v.actor_id) v.actor_id, v.version_id,
                        v.created_at, v.redaction_reason
                 FROM actor_profile_versions v
                 JOIN actors a ON a.id = v.actor_id
                 JOIN auth_account_deletions d ON d.user_id = v.actor_id
                 WHERE v.actor_id = ANY($1)
                   AND a.handle = 'redacted-user-' || a.id::text
                   AND d.executed_at IS NOT NULL
                   AND v.created_at >= d.executed_at
                   AND NOT v.pending
                   AND v.redaction_reason = ANY($2)
                 ORDER BY v.actor_id, v.created_at DESC, v.version_id DESC) t"#,
        ids,
        &reasons[..],
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| {
            (
                r.actor_id,
                Removal {
                    reason: r.reason,
                    at: r.at,
                    updated_at: r.updated_at,
                },
            )
        })
        .collect())
}
