//! That no log line and no answer carries a date of birth sent to
//! `register` (auth.md "The age check"). The one test here is alone in its
//! binary on purpose: its subscriber is the process's, since tracing
//! caches whether a log site is heard for the whole process, and a test
//! beside it without a subscriber could switch a site off. Requires a live
//! Postgres (`make up`).

mod rig;

use std::sync::{Arc, Mutex};

use api::ratelimit::RateLimitConfig;
use chrono::{Months, Utc};
use postgres_store::PgPool;
use rig::{ADULT_BIRTH, MEMBER_PASSWORD, WireRig};
use serde_json::{Value, json};
use uuid::Uuid;

const REGISTER: &str = "mutation($input: RegisterInput!) {
    register(input: $input) { auth { accessToken } userErrors { code message field } }
}";

/// The registration form carrying `born` as the date of birth.
fn form(link: Uuid, born: Value) -> Value {
    json!({ "input": {
        "inviteLink": link,
        "handle": "noa",
        "email": "noa@example.com",
        "password": MEMBER_PASSWORD,
        "dateOfBirth": born,
    }})
}

struct CaptureWriter(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for CaptureWriter {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().expect("log buffer").extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Every way a date of birth can arrive, sent with every log level on: as
/// the variable, passed or refused, as a value of the wrong type, and
/// written into the document. No log line carries it and no answer
/// repeats it. That the statements of the passed registration are in the
/// log shows that the capture hears the request.
///
/// No log line and no answer carries a date of birth, whatever the outcome.
/// ´claim:auth:no-log-line-or-answer-carries-a-date-of-birth´
#[sqlx::test(migrations = "../../migrations")]
async fn no_log_line_or_answer_carries_a_date_of_birth(pool: PgPool) {
    let rig = WireRig::new(pool, RateLimitConfig::default());
    let (host, _) = rig.seed_member("host", "host@example.com").await;
    let link = postgres_store::auth::create_invite_link(
        &rig.pool,
        Uuid::new_v4(),
        host,
        true,
        Utc::now() + chrono::Duration::days(1),
    )
    .await
    .expect("link")
    .id;
    let buffer = Arc::new(Mutex::new(Vec::new()));
    let writer = Arc::clone(&buffer);
    tracing::subscriber::set_global_default(
        tracing_subscriber::fmt()
            .with_max_level(tracing::Level::TRACE)
            .with_ansi(false)
            .with_writer(move || CaptureWriter(Arc::clone(&writer)))
            .finish(),
    )
    .expect("the only subscriber of this process");

    let young = (Utc::now().date_naive() - Months::new(17 * 12)).to_string();
    let inline = format!(
        "mutation {{ register(input: {{ inviteLink: \"{link}\", handle: \"noa\",
             email: \"noa@example.com\", password: \"{MEMBER_PASSWORD}\",
             dateOfBirth: \"{young}\" }}) {{ userErrors {{ code message }} }} }}"
    );
    let mut said = String::new();
    for (document, variables) in [
        (REGISTER, form(link, json!(young))),
        (REGISTER, form(link, json!("1991-07-32"))),
        (REGISTER, form(link, json!(19910723))),
        (REGISTER, form(link, json!({ "date": ADULT_BIRTH }))),
        (inline.as_str(), json!({})),
        (REGISTER, form(link, json!(ADULT_BIRTH))),
    ] {
        said += &rig.gql_raw(None, document, variables).await.to_string();
    }

    let log = String::from_utf8(buffer.lock().expect("log buffer").clone()).expect("utf-8 log");
    assert!(log.contains("auth_age_checks"), "the capture hears nothing");
    for born in [&young, ADULT_BIRTH, "1991-07-32", "19910723"] {
        assert!(!log.contains(born), "a log line carries a date of birth");
        assert!(!said.contains(born), "an answer repeats a date of birth");
    }
}
