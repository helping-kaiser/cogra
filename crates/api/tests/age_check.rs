//! The age check of a registration over the wire (auth.md "The age
//! check"): what each refusal answers and leaves behind, what a passed
//! check keeps, and that the date of birth itself stands in no table. That
//! no log line and no answer carries it is `age_check_log.rs`. Requires a
//! live Postgres (`make up`).

mod rig;

use api::ratelimit::RateLimitConfig;
use chrono::{DateTime, Months, Utc};
use postgres_store::PgPool;
use rig::{ADULT_BIRTH, MEMBER_PASSWORD, WireRig};
use serde_json::{Value, json};
use uuid::Uuid;

const REGISTER: &str = "mutation($input: RegisterInput!) {
    register(input: $input) { auth { accessToken } userErrors { code message field } }
}";

/// A rig with the rate limits a deployment runs, so their rows are among
/// what a registration writes.
fn rig(pool: PgPool) -> WireRig {
    WireRig::new(pool, RateLimitConfig::default())
}

/// A member's single-use invite link.
async fn single_use_link(rig: &WireRig) -> Uuid {
    let (host, _) = rig.seed_member("host", "host@example.com").await;
    postgres_store::auth::create_invite_link(
        &rig.pool,
        Uuid::new_v4(),
        host,
        true,
        Utc::now() + chrono::Duration::days(1),
    )
    .await
    .expect("link")
    .id
}

/// The registration form, `born` left out when it is null.
fn form(link: Uuid, born: Value) -> Value {
    let mut input = json!({
        "inviteLink": link,
        "handle": "noa",
        "email": "noa@example.com",
        "password": MEMBER_PASSWORD,
    });
    if !born.is_null() {
        input["dateOfBirth"] = born;
    }
    json!({ "input": input })
}

async fn register(rig: &WireRig, link: Uuid, born: Value) -> Value {
    rig.gql(None, REGISTER, form(link, born)).await["register"].clone()
}

/// A date the check refuses on whatever day the suite runs.
fn seventeen_years_ago() -> String {
    (Utc::now().date_naive() - Months::new(17 * 12)).to_string()
}

/// How many rows stand in each table a registration writes.
async fn written(rig: &WireRig) -> Vec<(&'static str, i64)> {
    let mut counts = Vec::new();
    for table in [
        "actors",
        "user_credentials",
        "actor_profile_versions",
        "staged_writes",
        "auth_applications",
        "auth_ask_links",
        "auth_terms_acceptances",
        "auth_age_checks",
        "auth_refresh_tokens",
    ] {
        let count = sqlx::query_scalar(&format!("SELECT COUNT(*) FROM {table}"))
            .fetch_one(&rig.pool)
            .await
            .expect("count");
        counts.push((table, count));
    }
    counts
}

/// The refusal's one error: the code, at the date's field, with no
/// session; its message names no figure, so neither an age nor a date.
fn assert_refused(answer: &Value, code: &str) {
    assert!(answer["auth"].is_null(), "{answer}");
    assert_eq!(answer["userErrors"][0]["code"], code, "{answer}");
    assert_eq!(
        answer["userErrors"][0]["field"],
        json!(["dateOfBirth"]),
        "{answer}"
    );
    let message = answer["userErrors"][0]["message"].as_str().expect("text");
    assert!(!message.contains(|c: char| c.is_ascii_digit()), "{message}");
}

/// Under age is refused with its own code, and nothing is made: no row of
/// any kind, no mail, and the single-use link is still there for the same
/// form sent again with a corrected date.
///
/// An under-age registration is refused with its own code and makes nothing.
/// ´claim:auth:an-under-age-registration-makes-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn an_under_age_registration_makes_nothing(pool: PgPool) {
    let rig = rig(pool);
    let link = single_use_link(&rig).await;
    let before = written(&rig).await;

    let refused = register(&rig, link, json!(seventeen_years_ago())).await;
    assert_refused(&refused, "UNDERAGE");
    assert_eq!(written(&rig).await, before);
    assert_eq!(rig.mailer.count(), 0);

    let corrected = register(&rig, link, json!(ADULT_BIRTH)).await;
    assert_eq!(corrected["userErrors"], json!([]), "{corrected}");
}

/// A date that does not exist, text that is no date, and no date at all
/// are bad input at the date's field, told apart from under age by the
/// code, and make nothing either.
///
/// A missing or impossible date of birth is bad input and makes nothing.
/// ´claim:auth:a-missing-or-impossible-date-of-birth-is-bad-input´
#[sqlx::test(migrations = "../../migrations")]
async fn a_missing_or_impossible_date_is_bad_input(pool: PgPool) {
    let rig = rig(pool);
    let link = single_use_link(&rig).await;
    let before = written(&rig).await;

    for born in [json!("1991-02-30"), json!("yesterday"), Value::Null] {
        assert_eq!(
            register(&rig, link, born.clone()).await["userErrors"][0]["code"],
            "BAD_INPUT",
            "{born}"
        );
    }
    let missing = register(&rig, link, Value::Null).await;
    assert_refused(&missing, "BAD_INPUT");
    assert_eq!(written(&rig).await, before);
    assert_eq!(rig.mailer.count(), 0);
}

/// A passed check leaves one thing: that the account passed, and when. An
/// account no registration made, the host's, has no record.
///
/// A registration keeps that the age check passed, and when.
/// ´claim:auth:a-registration-keeps-that-the-age-check-passed´
#[sqlx::test(migrations = "../../migrations")]
async fn a_registration_keeps_that_the_check_passed(pool: PgPool) {
    let rig = rig(pool);
    let link = single_use_link(&rig).await;
    let answer = register(&rig, link, json!(ADULT_BIRTH)).await;
    assert_eq!(answer["userErrors"], json!([]), "{answer}");

    let passed: Vec<(String, DateTime<Utc>)> = sqlx::query_as(
        "SELECT a.handle, c.passed_at FROM auth_age_checks c JOIN actors a ON a.id = c.user_id",
    )
    .fetch_all(&rig.pool)
    .await
    .expect("records");
    let created: DateTime<Utc> = sqlx::query_scalar(
        "SELECT created_at FROM user_credentials WHERE email = 'noa@example.com'",
    )
    .fetch_one(&rig.pool)
    .await
    .expect("created_at");
    assert_eq!(passed, vec![("noa".to_string(), created)]);
}

/// Every row of every table, read as text after a registration that
/// passed and one that was refused: neither date is in any of them, as
/// text, as bare digits, or as bytes.
///
/// No table holds a date of birth after a registration.
/// ´claim:auth:no-table-holds-a-date-of-birth´
#[sqlx::test(migrations = "../../migrations")]
async fn no_table_holds_a_date_of_birth(pool: PgPool) {
    let rig = rig(pool);
    let link = single_use_link(&rig).await;
    let refused = seventeen_years_ago();
    assert_refused(&register(&rig, link, json!(refused)).await, "UNDERAGE");
    let passed = register(&rig, link, json!(ADULT_BIRTH)).await;
    assert_eq!(passed["userErrors"], json!([]), "{passed}");

    let tables: Vec<String> = sqlx::query_scalar(
        "SELECT table_name::text FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
    )
    .fetch_all(&rig.pool)
    .await
    .expect("tables");
    assert!(tables.iter().any(|t| t == "auth_age_checks"), "{tables:?}");
    for born in [ADULT_BIRTH, &refused] {
        for shape in [born.to_string(), born.replace('-', ""), hex::encode(born)] {
            for table in &tables {
                let held: i64 = sqlx::query_scalar(&format!(
                    "SELECT COUNT(*) FROM \"{table}\" r WHERE r::text LIKE '%' || $1 || '%'"
                ))
                .bind(&shape)
                .fetch_one(&rig.pool)
                .await
                .expect("scan");
                assert_eq!(held, 0, "{table} holds a date of birth");
            }
        }
    }
}
