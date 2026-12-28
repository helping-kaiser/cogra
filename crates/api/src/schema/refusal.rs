//! ´mod:module:refusal´
//!
//! The transport-tier refusals a resolver answers by hand (api-spec.md
//! "Errors are tiered"): an entry of the `errors` array with its code in
//! `extensions.code`, never a payload's userError. One constructor per
//! code. A server fault that carries its cause needs none of them:
//! [`super::faults`] collapses it.

use async_graphql::{Error, ErrorExtensions};

fn coded(code: &'static str, message: impl Into<String>) -> Error {
    Error::new(message).extend_with(|_, e| e.set("code", code))
}

/// The refusal for a request that needed a session.
pub(super) fn unauthenticated() -> Error {
    coded("UNAUTHENTICATED", "authentication required")
}

/// The refusal of a request the account's state does not take, a client
/// bug rather than a state to render (api-spec "Authentication").
pub(super) fn forbidden(message: impl Into<String>) -> Error {
    coded("FORBIDDEN", message)
}

/// The refusal for an id that names nothing the viewer holds — unknown
/// and foreign alike.
pub(super) fn not_found(message: impl Into<String>) -> Error {
    coded("NOT_FOUND", message)
}

/// The refusal for a throttled auth attempt (auth.md "Rate limiting").
/// RATE_LIMITED rides the `errors` array, never the payload — which also
/// keeps the silent verbs' payloads shapeless.
pub(super) fn rate_limited() -> Error {
    coded("RATE_LIMITED", "rate limited; retry later")
}

/// The refusal for an acting request whose account has not proven its
/// email yet — the one non-member reason a client can render, because the
/// account is a person waiting on a link rather than a build asking for
/// something it knows it may not have (api-spec "Authentication").
pub(super) fn email_not_verified() -> Error {
    coded(
        "EMAIL_NOT_VERIFIED",
        "email verification required before acting",
    )
}

/// The refusal for a malformed read argument.
pub(super) fn bad_input(message: impl Into<String>) -> Error {
    coded("BAD_INPUT", message)
}

/// The fault for a server-side failure the caller cannot correct, where
/// the answer names it in its own words.
pub(super) fn internal(message: impl Into<String>) -> Error {
    coded("INTERNAL", message)
}
