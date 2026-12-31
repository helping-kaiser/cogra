//! ´mod:module:write-gate´
//!
//! What an account may not write while something stands against it (auth.md
//! "A frozen account"): the one place that refuses a mutation for a reason
//! that is about the account and not about the gesture. The account state
//! is a neighbour, not part of it: whether a gesture needs a member is
//! that gesture's own rule, read at the action site.
//!
//! **Refusing is the default.** The gate is a schema extension in front of
//! every mutation, not a check each resolver has to remember: a mutation
//! is refused unless [`GATES`] exempts it, and one missing from the table
//! is refused too. The table names every mutation, and
//! `every_mutation_has_exactly_one_gate` compares it with the exported
//! schema both ways.
//!
//! The two upload doors, which answer before any resolver runs, ask
//! [`standing_refusal`] themselves. Reads never come here: a frozen holder
//! signs in, refreshes and reads.

use std::sync::Arc;

use async_graphql::extensions::{
    Extension, ExtensionContext, ExtensionFactory, NextResolve, ResolveInfo,
};
use async_graphql::{ErrorExtensionValues, PathSegment, ServerError, ServerResult, Value};
use postgres_store::PgPool;
use postgres_store::freeze::{self, FreezeKind};
use uuid::Uuid;

use crate::auth::Viewer;

/// Why the gate refuses an account's writes. One value per reason, each
/// with its own code; the reasons are asked for in [`standing_refusal`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// CoGra froze the account.
    Frozen(FreezeKind),
}

impl Refusal {
    /// The declared error code (`ErrorCode`).
    pub fn code(self) -> &'static str {
        match self {
            Self::Frozen(_) => "ACCOUNT_FROZEN",
        }
    }

    pub fn message(self) -> &'static str {
        match self {
            Self::Frozen(_) => "the account is frozen",
        }
    }

    /// What the refusal carries beside its code: the extension's name and
    /// value. The kind of a freeze rides along, so the device that learns
    /// of it here needs no second answer to show the right screen.
    pub fn detail(self) -> (&'static str, &'static str) {
        match self {
            Self::Frozen(FreezeKind::Ordinary) => ("accountFreeze", "ORDINARY"),
            Self::Frozen(FreezeKind::Hold) => ("accountFreeze", "HOLD"),
        }
    }

    fn extend(self, extensions: &mut ErrorExtensionValues) {
        let (name, value) = self.detail();
        extensions.set("code", self.code());
        extensions.set(name, value);
    }

    /// The refusal as a resolver's own transport-tier error.
    pub fn into_error(self) -> async_graphql::Error {
        use async_graphql::ErrorExtensions;
        async_graphql::Error::new(self.message()).extend_with(|_, e| self.extend(e))
    }

    /// The refusal as a response's error, for an answer given outside a
    /// resolver.
    pub fn into_server_error(self) -> ServerError {
        let mut error = ServerError::new(self.message(), None);
        self.extend(error.extensions.get_or_insert_default());
        error
    }
}

/// What stands against the account's writes, if anything.
pub async fn standing_refusal(
    pool: &PgPool,
    user_id: Uuid,
) -> Result<Option<Refusal>, sqlx::Error> {
    Ok(freeze::standing(pool, user_id)
        .await?
        .map(|f| Refusal::Frozen(f.kind)))
}

/// How the gate treats a mutation while a freeze stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Gate {
    /// Refused for the session's account before the mutation runs.
    Refused,
    /// Open to a frozen account.
    Exempt,
    /// The mutation decides itself, because the answer hangs on more than
    /// the session: the account is named by a mailed link or an address,
    /// or the refusal by which device lock is meant.
    Asks,
}

/// Every mutation of the api schema and its gate.
///
/// Exempt is what a frozen holder needs to reach the one screen a frozen
/// account has and to leave it: signing in (with the password reset, the
/// way in for someone who forgot the password), refreshing, a fresh device
/// lock, and ending a session. `register` makes another account.
pub const GATES: &[(&str, Gate)] = {
    use Gate::{Asks, Exempt, Refused};
    &[
        ("abortMediaUpload", Refused),
        ("acceptTerms", Refused),
        ("approveActs", Refused),
        ("approveApplicants", Refused),
        ("attachActorKey", Refused),
        ("beginMediaUpload", Refused),
        ("cancelAccountDeletion", Refused),
        ("cancelEmailChange", Refused),
        ("changeHandle", Refused),
        ("changePassword", Refused),
        ("completeMediaUpload", Refused),
        ("confirmAccountDeletion", Asks),
        ("confirmEmailChange", Refused),
        ("confirmPasswordReset", Exempt),
        ("createInviteLink", Refused),
        ("createKeyBackupChallenge", Refused),
        ("deleteApplicantAccount", Refused),
        ("discardDeviceLock", Asks),
        ("dismissVouchBack", Refused),
        ("hideActor", Refused),
        ("issueDeviceLock", Exempt),
        ("logIn", Exempt),
        ("markNotificationRead", Refused),
        ("markNotificationsSeen", Refused),
        ("markSeen", Refused),
        ("prepareComment", Refused),
        ("prepareCommentEdit", Refused),
        ("preparePost", Refused),
        ("preparePostEdit", Refused),
        ("prepareProfileUpdate", Refused),
        ("prepareReference", Refused),
        ("prepareReferenceWithdrawal", Refused),
        ("prepareSeverance", Refused),
        ("prepareStance", Refused),
        ("prepareTag", Refused),
        ("refreshSession", Exempt),
        ("register", Exempt),
        ("rejectApplication", Refused),
        ("rejectLinkApplications", Refused),
        ("releaseDeviceLock", Asks),
        ("removeBookmark", Refused),
        ("removeContent", Refused),
        ("requestAccountDeletion", Refused),
        ("requestEmailChange", Refused),
        ("requestPasswordReset", Exempt),
        ("resendEmailChange", Refused),
        ("resendVerificationEmail", Asks),
        ("revokeInviteLink", Refused),
        ("revokeOtherSessions", Refused),
        ("revokeSession", Exempt),
        ("sendReport", Refused),
        ("setBookmark", Refused),
        ("setPreferences", Refused),
        ("stageApplicant", Refused),
        ("submitProposals", Refused),
        ("unhideActor", Refused),
        ("uploadKeyBackup", Refused),
        ("uploadMedia", Refused),
        ("verifyEmail", Asks),
        ("withdrawActs", Refused),
    ]
};

/// The mutation's gate; one the table does not name is refused.
fn gate_of(mutation: &str) -> Gate {
    GATES
        .iter()
        .find(|(name, _)| *name == mutation)
        .map_or(Gate::Refused, |(_, gate)| *gate)
}

/// The schema extension in front of every mutation. It sits behind the
/// attempt rate limit, so a refused write costs the caller an attempt. A
/// request without a session passes: refusing it is the mutation's own. A
/// freeze that cannot be read refuses like any store fault, so nothing is
/// written on the guess that none stands.
pub struct WriteGate;

impl ExtensionFactory for WriteGate {
    fn create(&self) -> Arc<dyn Extension> {
        Arc::new(WriteGate)
    }
}

#[async_graphql::async_trait::async_trait]
impl Extension for WriteGate {
    async fn resolve(
        &self,
        ctx: &ExtensionContext<'_>,
        info: ResolveInfo<'_>,
        next: NextResolve<'_>,
    ) -> ServerResult<Option<Value>> {
        let gated = info.path_node.parent.is_none()
            && info.parent_type == "Mutation"
            && gate_of(info.name) == Gate::Refused;
        let viewer = ctx.data_opt::<Option<Viewer>>().and_then(Option::as_ref);
        if let (true, Some(viewer)) = (gated, viewer) {
            let standing = async {
                let pool = ctx.data::<PgPool>()?;
                Ok::<_, async_graphql::Error>(standing_refusal(pool, viewer.user_id).await?)
            };
            let refused = match standing.await {
                Ok(None) => None,
                Ok(Some(refusal)) => Some(refusal.into_server_error()),
                Err(fault) => Some(fault.into_server_error(Default::default())),
            };
            if let Some(mut error) = refused {
                let key = info.alias.unwrap_or(info.name);
                error.path = vec![PathSegment::Field(key.to_owned())];
                return Err(error);
            }
        }
        next.run(ctx, info).await
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::attempts::{CLASSES, Root};

    /// The gate table and the schema name the same mutations, each once.
    /// The attempt classes stand for the schema here: their own test holds
    /// them to the exported SDL.
    ///
    /// Every mutation of the api schema has exactly one gate, in one table that names no other.
    /// ´claim:freeze:every-mutation-has-one-gate´
    #[test]
    fn every_mutation_has_exactly_one_gate() {
        let schema: BTreeSet<_> = CLASSES
            .iter()
            .filter(|(root, _, _)| *root == Root::Mutation)
            .map(|(_, name, _)| *name)
            .collect();
        let table: BTreeSet<_> = GATES.iter().map(|(name, _)| *name).collect();
        assert_eq!(table.len(), GATES.len(), "a mutation is gated twice");
        assert_eq!(table, schema);
    }

    /// A mutation the table does not name is refused.
    /// ´claim:freeze:an-unlisted-mutation-is-refused´
    #[test]
    fn an_unlisted_mutation_is_refused() {
        assert_eq!(gate_of("aMutationOfTomorrow"), Gate::Refused);
    }
}
