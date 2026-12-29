//! ´mod:module:fault-class´
//!
//! The class a mutation's server fault is logged under. An error's own
//! text can carry a row or an act by its id, a name somebody typed, or
//! what the database quotes of a refused row, and none of that belongs in
//! a log line. So the line takes a fixed class of the error, and the type
//! system keeps it so: a class is a `&'static str`, and no `String` has
//! one.

use postgres_store::staged::StagedError;

use crate::auth::{AuthError, RefreshError};
use crate::content::ContentError;
use crate::l1::BoundaryError;
use crate::media::resumable::SessionError;
use crate::onboarding::CarryOpenError;
use crate::operator_removal::{STORAGE, removal_class};
use crate::profile::ProfileError;
use crate::references::ReferencesError;
use crate::relay::RelayError;
use crate::removal::RemovalError;
use crate::stance::StanceError;
use crate::topics::TopicsError;

/// The class of an error that keeps its cause as text alone.
const INTERNAL: &str = "internal";
/// The class of a refusal, which the resolvers answer. It is named here so
/// that every match stays exhaustive.
const REFUSED: &str = "refused";
const REAPED: &str = "the staged write was reaped";

pub(super) trait FaultClass {
    /// The kind of failure, for the log.
    fn class(&self) -> &'static str;
}

/// A fault the resolver names itself.
impl FaultClass for &'static str {
    fn class(&self) -> &'static str {
        self
    }
}

impl FaultClass for BoundaryError {
    fn class(&self) -> &'static str {
        match self {
            Self::Formation(_) => "substrate: formation",
            Self::Authentication(_) => "substrate: authentication",
            Self::Conflict(_) => "substrate: conflict",
            Self::UnknownAct(_) => "substrate: unknown act",
            Self::Substrate(_) => "substrate",
        }
    }
}

impl FaultClass for StagedError {
    fn class(&self) -> &'static str {
        match self {
            Self::NotFound(_) => "no such staged write",
            Self::WrongState { .. } => "the staged write is in another state",
            Self::Corrupt(..) => "the staged write is corrupt",
            Self::Reaped(_) => REAPED,
            Self::ContentNonceReused(_) => "the content nonce was used before",
            Self::PreSignMismatch(_) => "the pre-commitment differs",
            Self::Storage(_) => STORAGE,
        }
    }
}

impl FaultClass for ContentError {
    fn class(&self) -> &'static str {
        match self {
            Self::Reaped => REAPED,
            Self::Storage(_) => STORAGE,
            Self::Internal(_) => INTERNAL,
            Self::BadInput { .. }
            | Self::NotFound
            | Self::NotCreator
            | Self::Tags(_)
            | Self::References(_)
            | Self::Gallery(_)
            | Self::Prepare(_) => REFUSED,
        }
    }
}

impl FaultClass for ProfileError {
    fn class(&self) -> &'static str {
        match self {
            Self::Reaped => REAPED,
            Self::Storage(_) => STORAGE,
            Self::Internal(_) => INTERNAL,
            Self::BadInput { .. }
            | Self::DisplayNameReserved
            | Self::Media(_)
            | Self::Prepare(_) => REFUSED,
        }
    }
}

impl FaultClass for StanceError {
    fn class(&self) -> &'static str {
        match self {
            Self::Storage(_) => STORAGE,
            Self::Internal(_) => INTERNAL,
            Self::BadInput { .. } | Self::Prepare(_) => REFUSED,
        }
    }
}

impl FaultClass for ReferencesError {
    fn class(&self) -> &'static str {
        match self {
            Self::Storage(_) => STORAGE,
            Self::Internal(_) => INTERNAL,
            Self::BadInput(_) | Self::Prepare(_) => REFUSED,
        }
    }
}

impl FaultClass for TopicsError {
    fn class(&self) -> &'static str {
        match self {
            Self::Internal(_) => INTERNAL,
            Self::BadInput(_) | Self::Prepare(_) => REFUSED,
        }
    }
}

impl FaultClass for RelayError {
    fn class(&self) -> &'static str {
        match self {
            Self::Staging(e) => e.class(),
            Self::Staged(e) => e.class(),
            Self::Boundary(e) => e.class(),
            Self::Funding(_) => "the admission funding was not read",
            Self::CarriedMedia(_) => "the carried media was not read",
            Self::SignatureInvalid(_)
            | Self::Carriage(_)
            | Self::Wedged(_)
            | Self::ReplayMismatch(_)
            | Self::CarriedMediaUnpublished { .. }
            | Self::OutcomeUnknown { .. } => REFUSED,
        }
    }
}

impl FaultClass for CarryOpenError {
    fn class(&self) -> &'static str {
        match self {
            Self::Storage(_) => STORAGE,
            Self::Internal(_) => INTERNAL,
            Self::Refused(_) => REFUSED,
        }
    }
}

impl FaultClass for SessionError {
    fn class(&self) -> &'static str {
        match self {
            Self::Internal(_) => INTERNAL,
            Self::NotFound | Self::BadInput(_) | Self::Refused(_) => REFUSED,
        }
    }
}

impl FaultClass for RemovalError {
    fn class(&self) -> &'static str {
        removal_class(self)
    }
}

impl FaultClass for RefreshError {
    fn class(&self) -> &'static str {
        match self {
            Self::Auth(AuthError::Key(_)) => "the session-signing key",
            Self::Auth(AuthError::Seal(_)) => "the successor's seal",
            Self::Auth(AuthError::Storage(_)) | Self::Storage(_) => STORAGE,
            Self::Invalid | Self::Reuse => REFUSED,
        }
    }
}
