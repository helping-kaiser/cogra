//! ´mod:module:cursor´
//!
//! The text of the keyset cursors that name an instant (api-spec.md
//! "Pagination"): a list's own prefix, the instant in microseconds, and
//! what tells two rows of one instant apart, base64-encoded because a
//! cursor is opaque per the Relay spec. The prefix keeps one list's
//! cursor from passing for another's.

use std::fmt::Display;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use chrono::{DateTime, Utc};
use uuid::Uuid;

/// A cursor naming an instant and the row at it. `rest` is an id, or for
/// a list keyed by something else, that key.
pub(crate) fn encode_instant(prefix: &str, at: DateTime<Utc>, rest: impl Display) -> String {
    B64.encode(format!("{prefix}:{}:{rest}", at.timestamp_micros()))
}

/// The instant and the id of a cursor under `prefix`; None for anything
/// that list did not issue.
pub(crate) fn decode_instant(prefix: &str, cursor: &str) -> Option<(DateTime<Utc>, Uuid)> {
    instant_and_id(&payload(prefix, cursor)?)
}

/// The instant of a cursor under `prefix`, and the text after it as it
/// stands, colons included.
pub(crate) fn decode_instant_text(prefix: &str, cursor: &str) -> Option<(DateTime<Utc>, String)> {
    let payload = payload(prefix, cursor)?;
    let (at, rest) = instant(&payload)?;
    Some((at, rest.to_string()))
}

/// [`encode_instant`] for a list ordered by a section, or a tier, before
/// the instant.
pub(crate) fn encode_sectioned(prefix: &str, section: i32, at: DateTime<Utc>, id: Uuid) -> String {
    B64.encode(format!("{prefix}:{section}:{}:{id}", at.timestamp_micros()))
}

/// The section, the instant and the id of a cursor under `prefix`; None
/// for anything not of that form. Whether the section is one the list
/// serves is the caller's check.
pub(crate) fn decode_sectioned(prefix: &str, cursor: &str) -> Option<(i32, DateTime<Utc>, Uuid)> {
    let payload = payload(prefix, cursor)?;
    let (section, rest) = payload.split_once(':')?;
    let (at, id) = instant_and_id(rest)?;
    Some((section.parse().ok()?, at, id))
}

/// What a cursor carries behind its prefix.
fn payload(prefix: &str, cursor: &str) -> Option<String> {
    let text = String::from_utf8(B64.decode(cursor).ok()?).ok()?;
    let payload = text.strip_prefix(prefix)?.strip_prefix(':')?;
    Some(payload.to_string())
}

fn instant(text: &str) -> Option<(DateTime<Utc>, &str)> {
    let (micros, rest) = text.split_once(':')?;
    let at = DateTime::from_timestamp_micros(micros.parse().ok()?)?;
    Some((at, rest))
}

/// An instant and an id, with nothing after them: an id holds no colon,
/// though the parser would take the `urn:uuid:` form.
fn instant_and_id(text: &str) -> Option<(DateTime<Utc>, Uuid)> {
    let (at, id) = instant(text)?;
    if id.contains(':') {
        return None;
    }
    Some((at, Uuid::parse_str(id).ok()?))
}
