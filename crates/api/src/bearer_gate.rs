//! ´mod:module:bearer-gate´
//!
//! What a request answers whose access token does not hold (auth.md
//! "Access token"): the one place that refuses an operation because the
//! caller presented a token that speaks for nobody. RFC 6750 §3.1 answers
//! such a request 401 rather than as one without credentials; here it is
//! the `UNAUTHENTICATED` both clients refresh their session on. Served as
//! a visitor's instead, a read that also serves visitors would answer a
//! signed-in reader with the wrong person's view, and nothing would tell
//! the client to refresh.
//!
//! **Refusing is the default.** The gate is a schema extension in front of
//! every root field: one is refused unless [`OPEN`] names it, judged field
//! by field, so an open operation opens nothing beside it. The upload
//! doors, which answer before any resolver runs, refuse a request with no
//! viewer themselves.

use std::sync::Arc;

use async_graphql::extensions::{
    Extension, ExtensionContext, ExtensionFactory, NextResolve, ResolveInfo,
};
use async_graphql::{PathSegment, ServerResult, Value};

use crate::attempts::Root;
use crate::schema::refusal;

/// Request data: the caller presented an access token that does not hold.
/// It carries no reason, so no answer can tell one from another.
pub struct DeadBearer;

/// The operations a dead token does not close: the way back in, the steps
/// a mailed or shared link opens, and the documents anybody reads. Both
/// clients call these outside their refresh, with whatever token they
/// hold. None of their root resolvers reads the viewer; a field nested
/// under one answers as for a visitor.
pub const OPEN: &[(Root, &str)] = {
    use Root::{Mutation, Query};
    &[
        (Query, "appVersions"),
        (Query, "emailChangeLinkCheck"),
        (Query, "hostPublicKey"),
        (Query, "inviteLinkCheck"),
        (Query, "legalDocument"),
        (Query, "passwordResetLink"),
        (Query, "passwordResetLinkCheck"),
        (Mutation, "confirmAccountDeletion"),
        (Mutation, "confirmPasswordReset"),
        (Mutation, "logIn"),
        (Mutation, "refreshSession"),
        (Mutation, "register"),
        (Mutation, "requestPasswordReset"),
        (Mutation, "resendVerificationEmail"),
        (Mutation, "verifyEmail"),
    ]
};

fn is_open(parent_type: &str, name: &str) -> bool {
    OPEN.iter().any(|(root, open)| {
        let root = match root {
            Root::Query => "Query",
            Root::Mutation => "Mutation",
        };
        root == parent_type && *open == name
    })
}

/// The schema extension in front of every root field. It sits behind the
/// attempt rate limit, so a refused operation costs the caller an attempt.
/// The refusal is placed at its field, as one a resolver raises itself is.
pub struct BearerGate;

impl ExtensionFactory for BearerGate {
    fn create(&self) -> Arc<dyn Extension> {
        Arc::new(BearerGate)
    }
}

#[async_graphql::async_trait::async_trait]
impl Extension for BearerGate {
    async fn resolve(
        &self,
        ctx: &ExtensionContext<'_>,
        info: ResolveInfo<'_>,
        next: NextResolve<'_>,
    ) -> ServerResult<Option<Value>> {
        if info.path_node.parent.is_none()
            && ctx.data_opt::<DeadBearer>().is_some()
            && !is_open(info.parent_type, info.name)
        {
            let field = info.field;
            let at = field.alias.as_ref().unwrap_or(&field.name).pos;
            let mut error = refusal::unauthenticated().into_server_error(at);
            let key = info.alias.unwrap_or(info.name);
            error.path = vec![PathSegment::Field(key.to_owned())];
            return Err(error);
        }
        next.run(ctx, info).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::attempts::CLASSES;

    /// A renamed operation would fall out of the table unseen, and with it
    /// the way back in. The attempt classes stand for the schema here:
    /// their own test holds them to the exported SDL.
    ///
    /// Every operation open to a dead token is one operation of the api schema, named once.
    /// ´claim:auth:every-open-operation-is-one-of-the-schemas´
    #[test]
    fn every_open_operation_is_one_of_the_schemas() {
        for (i, (root, name)) in OPEN.iter().enumerate() {
            assert!(
                CLASSES.iter().any(|(r, n, _)| r == root && n == name),
                "{name} is no operation of the schema"
            );
            assert!(
                !OPEN[..i].contains(&(*root, *name)),
                "{name} is named twice"
            );
        }
    }

    /// An operation the table does not name is refused to a dead token.
    /// ´claim:auth:an-unlisted-operation-is-closed-to-a-dead-token´
    #[test]
    fn an_unlisted_operation_is_closed_to_a_dead_token() {
        assert!(!is_open("Query", "aReadOfTomorrow"));
        assert!(!is_open("Mutation", "legalDocument"));
        assert!(is_open("Query", "legalDocument"));
    }
}
