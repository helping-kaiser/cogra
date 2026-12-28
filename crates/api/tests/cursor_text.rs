//! The text of every keyset cursor that names an instant, held to the
//! byte: a page a client keeps open across a release goes on from the
//! cursor it already holds.

use api::{bookmarks, hidden, history, registry, schema::notifications, search};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use chrono::{DateTime, Utc};
use postgres_store::bookmarks::{BookmarkCursor, SavedMatchCursor};
use postgres_store::hidden::HiddenCursor;
use postgres_store::history::{HistoryCursor, HistoryMatchCursor};
use postgres_store::notifications::NotificationCursor;
use postgres_store::registry::ReleaseCursor;
use postgres_store::search::SearchCursor;
use uuid::Uuid;

fn at() -> DateTime<Utc> {
    DateTime::from_timestamp_micros(1_791_354_394_123_456).expect("instant")
}

fn id() -> Uuid {
    Uuid::parse_str("1b4e28ba-2fa1-41d2-883f-0016d3cca427").expect("id")
}

/// The lists ordered by an instant alone keep their cursor's text.
/// ´claim:cursors:a-plain-lists-cursor-keeps-its-text´
#[test]
fn a_plain_lists_cursor_keeps_its_text() {
    let saved = BookmarkCursor {
        bookmarked_at: at(),
        content_id: id(),
    };
    let text = "c2F2ZWQ6MTc5MTM1NDM5NDEyMzQ1NjoxYjRlMjhiYS0yZmExLTQxZDItODgzZi0wMDE2ZDNjY2E0Mjc=";
    assert_eq!(bookmarks::encode_cursor(saved), text);
    assert_eq!(bookmarks::decode_cursor(text), Some(saved));

    let hid = HiddenCursor {
        hidden_at: at(),
        actor_id: id(),
    };
    let text = "aGlkZGVuOjE3OTEzNTQzOTQxMjM0NTY6MWI0ZTI4YmEtMmZhMS00MWQyLTg4M2YtMDAxNmQzY2NhNDI3";
    assert_eq!(hidden::encode_cursor(hid), text);
    assert_eq!(hidden::decode_cursor(text), Some(hid));

    let seen = HistoryCursor {
        first_seen_at: at(),
        content_id: id(),
    };
    let text =
        "aGlzdG9yeToxNzkxMzU0Mzk0MTIzNDU2OjFiNGUyOGJhLTJmYTEtNDFkMi04ODNmLTAwMTZkM2NjYTQyNw==";
    assert_eq!(history::encode_cursor(seen), text);
    assert_eq!(history::decode_cursor(text), Some(seen));

    let told = NotificationCursor {
        created_at: at(),
        id: id(),
    };
    let text = "bm90aWZpY2F0aW9uczoxNzkxMzU0Mzk0MTIzNDU2OjFiNGUyOGJhLTJmYTEtNDFkMi04ODNmLTAwMTZkM2NjYTQyNw==";
    assert_eq!(notifications::encode_cursor(told), text);
    assert_eq!(notifications::decode_cursor(text), Some(told));
}

/// The lists ordered by a section or tier before the instant keep their cursor's text.
/// ´claim:cursors:a-sectioned-lists-cursor-keeps-its-text´
#[test]
fn a_sectioned_lists_cursor_keeps_its_text() {
    let saved = SavedMatchCursor {
        section: 2,
        bookmarked_at: at(),
        content_id: id(),
    };
    let text =
        "c2F2ZWRxOjI6MTc5MTM1NDM5NDEyMzQ1NjoxYjRlMjhiYS0yZmExLTQxZDItODgzZi0wMDE2ZDNjY2E0Mjc=";
    assert_eq!(bookmarks::encode_match_cursor(saved), text);
    assert_eq!(bookmarks::decode_match_cursor(text), Some(saved));

    let seen = HistoryMatchCursor {
        section: 2,
        first_seen_at: at(),
        content_id: id(),
    };
    let text =
        "aGlzdG9yeXE6MjoxNzkxMzU0Mzk0MTIzNDU2OjFiNGUyOGJhLTJmYTEtNDFkMi04ODNmLTAwMTZkM2NjYTQyNw==";
    assert_eq!(history::encode_match_cursor(seen), text);
    assert_eq!(history::decode_match_cursor(text), Some(seen));

    let hit = SearchCursor {
        tier: 3,
        created_at: at(),
        node_id: id(),
    };
    let text =
        "c2VhcmNoOjM6MTc5MTM1NDM5NDEyMzQ1NjoxYjRlMjhiYS0yZmExLTQxZDItODgzZi0wMDE2ZDNjY2E0Mjc=";
    assert_eq!(search::encode_cursor(hit), text);
    assert_eq!(search::decode_cursor(text), Some(hit));
}

/// A release cursor keeps its text, a version holding a colon included.
/// ´claim:cursors:a-release-cursor-keeps-its-text´
#[test]
fn a_release_cursor_keeps_its_text() {
    let release = ReleaseCursor {
        released_at: at(),
        component: "android".into(),
        version: "0.9.0:rc1".into(),
    };
    let text = "cmVsZWFzZToxNzkxMzU0Mzk0MTIzNDU2OmFuZHJvaWQ6MC45LjA6cmMx";
    assert_eq!(registry::encode_cursor(&release), text);
    assert_eq!(registry::decode_cursor(text), Some(release));
}

/// An id written in another form that holds colons is no part of any cursor.
/// ´claim:cursors:an-id-holding-colons-is-refused´
#[test]
fn an_id_holding_colons_is_refused() {
    let urn = "urn:uuid:1b4e28ba-2fa1-41d2-883f-0016d3cca427";
    let plain = |prefix: &str| B64.encode(format!("{prefix}:0:{urn}"));
    let sectioned = |prefix: &str| B64.encode(format!("{prefix}:0:0:{urn}"));
    assert_eq!(bookmarks::decode_cursor(&plain("saved")), None);
    assert_eq!(hidden::decode_cursor(&plain("hidden")), None);
    assert_eq!(history::decode_cursor(&plain("history")), None);
    assert_eq!(notifications::decode_cursor(&plain("notifications")), None);
    assert_eq!(bookmarks::decode_match_cursor(&sectioned("savedq")), None);
    assert_eq!(history::decode_match_cursor(&sectioned("historyq")), None);
    assert_eq!(search::decode_cursor(&sectioned("search")), None);
}
