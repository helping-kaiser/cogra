//! ´mod:module:legal´
//!
//! The Terms, the Privacy Policy and the Imprint as versions (data-model.md
//! "Legal texts"), and which Terms version each account accepted (auth.md
//! "Accepting the Terms"). Acceptance is CoGra's own account state,
//! never a fact of the graph: private to the account, and deleted with
//! it.
//!
//! Two versions of a document matter at any moment. The one **in force**
//! is the newest whose day has come; a registration accepts it. The
//! **latest** is the newest CoGra announced, in force or not yet; it is
//! the one a signed-in reader is asked to accept. They differ only
//! between a version's announcement and the day it applies. A version
//! whose announcement lies ahead is never served.

use chrono::{DateTime, Utc};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

/// A document CoGra publishes in versions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Document {
    Terms,
    PrivacyPolicy,
    Imprint,
}

impl Document {
    /// The document as the tables spell it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Terms => "terms",
            Self::PrivacyPolicy => "privacy_policy",
            Self::Imprint => "imprint",
        }
    }
}

/// One announced version of a document, without its text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Version {
    /// The number within the document, in the order announced.
    pub version: i32,
    pub announced_at: DateTime<Utc>,
    /// The day the version applies; at or after its announcement.
    pub applies_from: DateTime<Utc>,
}

/// One text of a version, with its language.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Text {
    /// A BCP 47 tag; `mul` for one text that holds several languages.
    pub language: String,
    /// Markdown.
    pub body: String,
}

/// The version in force; None while none has come to apply.
pub async fn in_force(pool: &PgPool, document: Document) -> Result<Option<Version>, sqlx::Error> {
    sqlx::query_as!(
        Version,
        "SELECT version, announced_at, applies_from FROM legal_versions
         WHERE document = $1 AND applies_from <= NOW()
         ORDER BY version DESC
         LIMIT 1",
        document.as_str(),
    )
    .fetch_optional(pool)
    .await
}

/// The version announced last, in force or not yet; None while none was
/// announced.
pub async fn latest(pool: &PgPool, document: Document) -> Result<Option<Version>, sqlx::Error> {
    sqlx::query_as!(
        Version,
        "SELECT version, announced_at, applies_from FROM legal_versions
         WHERE document = $1 AND announced_at <= NOW()
         ORDER BY version DESC
         LIMIT 1",
        document.as_str(),
    )
    .fetch_optional(pool)
    .await
}

/// A version's text, one entry per language it is published in, by
/// language tag.
pub async fn texts(
    pool: &PgPool,
    document: Document,
    version: i32,
) -> Result<Vec<Text>, sqlx::Error> {
    sqlx::query_as!(
        Text,
        "SELECT language, body FROM legal_texts
         WHERE document = $1 AND version = $2
         ORDER BY language",
        document.as_str(),
        version,
    )
    .fetch_all(pool)
    .await
}

/// The Terms version waiting for the account's acceptance: the latest,
/// unless the account accepted it. None when nothing waits.
pub async fn terms_to_accept(pool: &PgPool, user_id: Uuid) -> Result<Option<Version>, sqlx::Error> {
    sqlx::query_as!(
        Version,
        "SELECT latest.version, latest.announced_at, latest.applies_from
         FROM (
             SELECT version, announced_at, applies_from FROM legal_versions
             WHERE document = 'terms' AND announced_at <= NOW()
             ORDER BY version DESC
             LIMIT 1
         ) latest
         WHERE NOT EXISTS (
             SELECT 1 FROM auth_terms_acceptances a
             WHERE a.user_id = $1 AND a.version = latest.version
         )",
        user_id,
    )
    .fetch_optional(pool)
    .await
}

/// Records that the account accepts the Terms version `version`, and
/// answers whether the account's acceptance of it stands.
///
/// Only the latest version can be accepted, decided inside the insert, so
/// an acceptance racing an announcement names the version that was the
/// latest or is refused. An acceptance already recorded keeps its first
/// time and answers true again, a superseded version's included, so a
/// retry after a lost answer reads as the first call did.
pub async fn accept_terms(pool: &PgPool, user_id: Uuid, version: i32) -> Result<bool, sqlx::Error> {
    sqlx::query!(
        "INSERT INTO auth_terms_acceptances (user_id, version)
         SELECT $1, latest.version
         FROM (
             SELECT version FROM legal_versions
             WHERE document = 'terms' AND announced_at <= NOW()
             ORDER BY version DESC
             LIMIT 1
         ) latest
         WHERE latest.version = $2
         ON CONFLICT (user_id, version) DO NOTHING",
        user_id,
        version,
    )
    .execute(pool)
    .await?;
    sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM auth_terms_acceptances
               WHERE user_id = $1 AND version = $2
           ) AS "accepted!""#,
        user_id,
        version,
    )
    .fetch_one(pool)
    .await
}

/// Records a new account's acceptance of the Terms version in force, on
/// the registration's own transaction. Nothing is recorded while no
/// version is in force.
pub(crate) async fn accept_at_registration(
    conn: &mut PgConnection,
    user_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "INSERT INTO auth_terms_acceptances (user_id, version)
         SELECT $1, version FROM legal_versions
         WHERE document = 'terms' AND applies_from <= NOW()
         ORDER BY version DESC
         LIMIT 1",
        user_id,
    )
    .execute(conn)
    .await?;
    Ok(())
}
