//! ´mod:module:legal´
//!
//! `legalDocument` (api-spec.md "Legal texts"): the Terms, the Privacy
//! Policy and the Imprint as CoGra publishes them, anonymous like every
//! read, because the signed-out screens open all three pages. The same version
//! type answers `User.termsToAccept`, so the text a reader is shown and
//! the version they accept come from one object.

use async_graphql::{Context, Enum, Object, SimpleObject};
use chrono::{DateTime, Utc};
use postgres_store::PgPool;
use postgres_store::legal as store;

/// A document CoGra publishes in versions.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
pub enum LegalDocumentKind {
    /// The CoGra Terms, the one document an account accepts.
    Terms,
    /// The Privacy Policy: a notice, never accepted.
    PrivacyPolicy,
    /// The Imprint, who runs CoGra: never accepted. Its one text holds the
    /// German first and the English after it.
    Imprint,
}

impl LegalDocumentKind {
    fn as_store(self) -> store::Document {
        match self {
            Self::Terms => store::Document::Terms,
            Self::PrivacyPolicy => store::Document::PrivacyPolicy,
            Self::Imprint => store::Document::Imprint,
        }
    }
}

pub struct LegalDocument {
    kind: LegalDocumentKind,
}

impl LegalDocument {
    pub fn new(kind: LegalDocumentKind) -> Self {
        Self { kind }
    }
}

/// The Terms, the Privacy Policy or the Imprint, as the versions that
/// matter now. The two versions differ only between a version's
/// announcement and the day it applies.
#[Object]
impl LegalDocument {
    async fn kind(&self) -> LegalDocumentKind {
        self.kind
    }

    /// The version that applies today — of the Terms, the one a
    /// registration accepts, so the one a signed-out reader is shown.
    /// Null while none applies.
    async fn in_force(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<LegalVersion>> {
        let document = self.kind.as_store();
        Ok(store::in_force(ctx.data::<PgPool>()?, document)
            .await?
            .map(|row| LegalVersion { document, row }))
    }

    /// The version CoGra announced last, in force or not yet — the one a
    /// signed-in reader is shown, and the only Terms version `acceptTerms`
    /// takes. Null while none was announced.
    async fn latest(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<LegalVersion>> {
        let document = self.kind.as_store();
        Ok(store::latest(ctx.data::<PgPool>()?, document)
            .await?
            .map(|row| LegalVersion { document, row }))
    }
}

pub struct LegalVersion {
    document: store::Document,
    row: store::Version,
}

impl LegalVersion {
    /// A Terms version off the store.
    pub fn terms(row: store::Version) -> Self {
        Self {
            document: store::Document::Terms,
            row,
        }
    }
}

/// One announced version of a legal document.
#[Object]
impl LegalVersion {
    /// The version's number within its document, counting up from 1 —
    /// what `acceptTerms` names.
    async fn version(&self) -> i32 {
        self.row.version
    }

    /// When CoGra announced the version.
    async fn announced_at(&self) -> DateTime<Utc> {
        self.row.announced_at
    }

    /// When the version comes into force; at or after its announcement.
    async fn applies_from(&self) -> DateTime<Utc> {
        self.row.applies_from
    }

    /// The version's text, one entry per language it is published in, by
    /// language tag.
    async fn texts(&self, ctx: &Context<'_>) -> async_graphql::Result<Vec<LegalText>> {
        Ok(
            store::texts(ctx.data::<PgPool>()?, self.document, self.row.version)
                .await?
                .into_iter()
                .map(|text| LegalText {
                    language: text.language,
                    body: text.body,
                })
                .collect(),
        )
    }
}

/// One text of a legal version, with its language.
#[derive(SimpleObject, Debug, Clone)]
pub struct LegalText {
    /// The text's language, a BCP 47 tag such as `en`; `mul` for one text
    /// that holds several languages.
    pub language: String,
    /// The text as Markdown, its sections from the second heading level
    /// down; the page supplies the document's title.
    pub body: String,
}
