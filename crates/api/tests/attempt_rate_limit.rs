//! The attempt rate limit (auth.md "Rate limiting"; api-spec.md "Every
//! operation is charged an attempt first"), end to end through the real
//! HTTP surface: each class refuses past its own limit with the in-band
//! `RATE_LIMITED`, every alias is its own attempt, a per-entry operation
//! spends one unit per entry, the charge comes before the operation's own
//! work, a refused attempt spends no unit of the per-act rate limit, the
//! upload part route is charged as a write, and the heaviest honest flows
//! counted from the clients pass the shipped figures with the factor to
//! spare. Requires a live Postgres (`make up`).

use std::num::NonZeroU32;
use std::sync::Arc;

use api::attempts::{AnonymousKey, AttemptLimiter, AttemptLimits, ClassLimit};
use api::ratelimit::RateLimitConfig;
use axum_client_ip::ClientIpSource;
use postgres_store::PgPool;
use serde_json::{Value, json};
use tower::ServiceExt;

mod rig;
use rig::WireRig;

fn class(per_minute: u32) -> ClassLimit {
    ClassLimit {
        per_minute: NonZeroU32::new(per_minute).expect("positive"),
        per_hour: NonZeroU32::new(100_000).expect("positive"),
    }
}

/// Generous figures, with `set` lowering what a test exercises.
fn attempts(set: impl FnOnce(&mut AttemptLimits)) -> AttemptLimits {
    let mut limits = AttemptLimits::GENEROUS;
    set(&mut limits);
    limits
}

/// A wire rig whose attempt rate limit has the given figures.
fn rig_with(pool: PgPool, rate_limits: RateLimitConfig, limits: AttemptLimits) -> WireRig {
    let mailer = Arc::new(rig::TestMailer::default());
    let (mut ctx, auth) = rig::api_context(pool.clone(), mailer.clone(), rate_limits);
    ctx.attempts = AttemptLimiter::new(limits);
    let standin = ctx.boundary.0.clone();
    let slice_reads = ctx.slice_reads.clone();
    let uploads = rig::upload_routing(&ctx);
    let app = api::app(
        api::schema::build(ctx),
        auth,
        ClientIpSource::ConnectInfo,
        uploads,
    )
    .layer(axum::Extension(axum::extract::ConnectInfo(
        std::net::SocketAddr::from(([127, 0, 0, 1], 9999)),
    )));
    WireRig {
        app,
        pool,
        standin,
        mailer,
        slice_reads,
    }
}

async fn signed_in(rig: &WireRig, handle: &str) -> String {
    let email = format!("{handle}@example.com");
    rig.seed_member(handle, &email).await;
    rig.log_in(&email).await
}

const READ: &str = "{ me { id } }";
const CHECK: &str =
    r#"{ inviteLinkCheck(id: "00000000-0000-4000-8000-000000000000") { __typename } }"#;
const WRITE: &str = r#"mutation {
  markNotificationsSeen(input: { through: "2026-01-01T00:00:00Z" }) { userErrors { code } }
}"#;

/// The codes of a response's transport errors.
fn codes(response: &Value) -> Vec<String> {
    response["errors"]
        .as_array()
        .map(|errors| {
            errors
                .iter()
                .map(|e| e["extensions"]["code"].as_str().unwrap_or("").to_owned())
                .collect()
        })
        .unwrap_or_default()
}

fn is_rate_limited(response: &Value) -> bool {
    codes(response).iter().any(|code| code == "RATE_LIMITED")
}

/// Each class refuses past its own minute limit with the in-band
/// `RATE_LIMITED`, and a class's refusal leaves the other two open.
///
/// A signed-in caller past a class's attempt limit is refused with the in-band RATE_LIMITED, and the other classes stay open.
/// ´claim:attempts:each-class-refuses-in-band´
#[sqlx::test(migrations = "../../migrations")]
async fn an_operation_of_each_class_is_refused_past_its_limit(pool: PgPool) {
    let rig = rig_with(
        pool,
        RateLimitConfig::unlimited(),
        attempts(|a| {
            a.read = class(2);
            a.check = class(2);
            a.write = class(2);
        }),
    );
    let token = signed_in(&rig, "steady").await;
    for (name, document) in [("read", READ), ("check", CHECK), ("write", WRITE)] {
        for _ in 0..2 {
            let response = rig.gql_raw(Some(&token), document, json!({})).await;
            assert!(
                !is_rate_limited(&response),
                "{name} within its limit: {response}"
            );
        }
        let refused = rig.gql_raw(Some(&token), document, json!({})).await;
        assert_eq!(codes(&refused), ["RATE_LIMITED"], "{name}: {refused}");
        assert_eq!(refused["errors"][0]["message"], "rate limited; retry later");
    }
}

/// Accepting the Terms spends a write attempt: past the limit it answers
/// the in-band `RATE_LIMITED` the Terms page has a line for, and records
/// nothing.
///
/// An acceptance past the write limit is refused in band and records nothing.
/// ´claim:attempts:a-refused-terms-acceptance-records-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_terms_acceptance_records_nothing(pool: PgPool) {
    let rig = rig_with(
        pool,
        RateLimitConfig::unlimited(),
        attempts(|a| a.write = class(1)),
    );
    let token = signed_in(&rig, "pressing").await;
    rig.gql(Some(&token), WRITE, json!({})).await;

    let refused = rig
        .gql_raw(
            Some(&token),
            "mutation { acceptTerms(input: { version: 1 }) { userErrors { code } } }",
            json!({}),
        )
        .await;
    assert_eq!(codes(&refused), ["RATE_LIMITED"], "{refused}");
    let recorded: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM auth_terms_acceptances")
        .fetch_one(&rig.pool)
        .await
        .expect("count");
    assert_eq!(recorded, 0);
}

/// Every alias of a root field is its own attempt: four aliases against
/// a limit of three are three answers and one refusal.
///
/// Every alias of a root field is charged as its own attempt.
/// ´claim:attempts:aliases-each-count´
#[sqlx::test(migrations = "../../migrations")]
async fn aliases_each_count(pool: PgPool) {
    let rig = rig_with(
        pool,
        RateLimitConfig::unlimited(),
        attempts(|a| a.read = class(3)),
    );
    let token = signed_in(&rig, "aliased").await;
    let response = rig
        .gql_raw(
            Some(&token),
            "{ a: me { id } b: me { id } c: me { id } d: me { id } }",
            json!({}),
        )
        .await;
    assert_eq!(codes(&response), ["RATE_LIMITED"], "{response}");
    let answered = ["a", "b", "c", "d"]
        .iter()
        .filter(|alias| response["data"][**alias].is_object())
        .count();
    assert_eq!(answered, 3, "{response}");
    let next = rig.gql_raw(Some(&token), READ, json!({})).await;
    assert!(is_rate_limited(&next), "the window is spent: {next}");
}

/// A per-entry operation spends one unit per entry: with three of five
/// spent, a relay of three entries is refused and one of two passes the
/// charge — its entries then refused by the operation itself.
///
/// The handshake legs and the approval batch spend one attempt per entry, not one per call.
/// ´claim:attempts:per-entry-operations-spend-per-entry´
#[sqlx::test(migrations = "../../migrations")]
async fn a_relay_spends_one_unit_per_entry(pool: PgPool) {
    let rig = rig_with(
        pool,
        RateLimitConfig::unlimited(),
        attempts(|a| a.write = class(5)),
    );
    let token = signed_in(&rig, "relayer").await;
    let relay = r#"mutation($input: SubmitProposalsInput!) {
      submitProposals(input: $input) { userErrors { code } }
    }"#;
    let entries = |n: usize| {
        let proposals: Vec<Value> = (0..n)
            .map(|_| json!({ "stagedWriteId": uuid::Uuid::new_v4(), "signature": "AAAA" }))
            .collect();
        json!({ "input": { "proposals": proposals } })
    };
    let first = rig.gql_raw(Some(&token), relay, entries(3)).await;
    assert!(!is_rate_limited(&first), "{first}");
    let refused = rig.gql_raw(Some(&token), relay, entries(3)).await;
    assert!(
        is_rate_limited(&refused),
        "three entries, two units left: {refused}"
    );
    let passes = rig.gql_raw(Some(&token), relay, entries(2)).await;
    assert!(!is_rate_limited(&passes), "two entries fit: {passes}");
    let spent = rig.gql_raw(Some(&token), WRITE, json!({})).await;
    assert!(is_rate_limited(&spent), "{spent}");
}

/// The charge comes before the operation's own work: past the write
/// limit, a profile update naming a reserved display name is answered
/// `RATE_LIMITED`, not by the display-name check it would otherwise reach.
///
/// The attempt is charged before the operation's own validation, so a gesture refused by the attempt limit never reaches its checks.
/// ´claim:attempts:charged-before-the-operations-work´
#[sqlx::test(migrations = "../../migrations")]
async fn the_charge_comes_before_the_display_name_check(pool: PgPool) {
    let rig = rig_with(
        pool,
        RateLimitConfig::unlimited(),
        attempts(|a| a.write = class(1)),
    );
    let token = signed_in(&rig, "namer").await;
    let update = r#"mutation($input: PrepareProfileUpdateInput!) {
      prepareProfileUpdate(input: $input) { userErrors { code } }
    }"#;
    let reserved = json!({ "input": { "displayName": "The Treasury" }});
    let checked = rig.gql_raw(Some(&token), update, reserved.clone()).await;
    assert!(!is_rate_limited(&checked), "{checked}");
    assert_eq!(
        checked["data"]["prepareProfileUpdate"]["userErrors"][0]["code"], "DISPLAY_NAME_RESERVED",
        "the first attempt reaches the check: {checked}"
    );
    let refused = rig.gql_raw(Some(&token), update, reserved).await;
    assert_eq!(codes(&refused), ["RATE_LIMITED"], "{refused}");
    assert!(refused["data"].is_null(), "{refused}");
}

/// A gesture refused by the attempt limit spends no unit of the per-act
/// rate limit: two posts against a write limit of one leave one unit
/// spent in the `post` window, not two.
///
/// A gesture refused by the attempt limit spends no unit of the per-act signing rate limit.
/// ´claim:attempts:a-refused-attempt-spends-no-act-unit´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_attempt_spends_no_per_act_unit(pool: PgPool) {
    let rig = rig_with(
        pool.clone(),
        RateLimitConfig::unlimited(),
        attempts(|a| a.write = class(1)),
    );
    let token = signed_in(&rig, "poster").await;
    let prepare = r#"mutation($input: PreparePostInput!) {
      preparePost(input: $input) { userErrors { code } writes { id } }
    }"#;
    let post = json!({ "input": {
        "content": "a post",
        "license": { "attribution": 0.0, "provenance": 0.0 },
        "pDirected": 0.1,
    }});
    let staged = rig.gql_raw(Some(&token), prepare, post.clone()).await;
    assert_eq!(
        staged["data"]["preparePost"]["userErrors"],
        json!([]),
        "{staged}"
    );
    let refused = rig.gql_raw(Some(&token), prepare, post).await;
    assert!(is_rate_limited(&refused), "{refused}");
    let spent: i32 =
        sqlx::query_scalar("SELECT count FROM auth_rate_limits WHERE scope = 'sign_post'")
            .fetch_one(&pool)
            .await
            .expect("the edit window");
    assert_eq!(spent, 1);
}

/// An anonymous caller is not charged under the shipped default; under
/// the address key it is, by the address `CLIENT_IP_SOURCE` derives.
///
/// Under the shipped default an anonymous caller spends no attempt; keyed by address, it does.
/// ´claim:attempts:anonymous-off-by-default´
#[sqlx::test(migrations = "../../migrations")]
async fn an_anonymous_caller_is_charged_only_under_the_address_key(pool: PgPool) {
    let off = rig_with(
        pool.clone(),
        RateLimitConfig::unlimited(),
        attempts(|a| a.read = class(1)),
    );
    for _ in 0..3 {
        let response = off
            .gql_raw(None, "{ health { __typename } }", json!({}))
            .await;
        assert!(!is_rate_limited(&response), "{response}");
    }
    let on = rig_with(
        pool,
        RateLimitConfig::unlimited(),
        attempts(|a| {
            a.read = class(1);
            a.anonymous = AnonymousKey::Address;
        }),
    );
    let first = on
        .gql_raw(None, "{ health { __typename } }", json!({}))
        .await;
    assert!(!is_rate_limited(&first), "{first}");
    let second = on
        .gql_raw(None, "{ health { __typename } }", json!({}))
        .await;
    assert!(is_rate_limited(&second), "{second}");
}

/// A whole upload is one write attempt, charged at the `/graphql` door
/// before its body is read and not again by `uploadMedia`: with room for
/// two writes, two uploads land and the third is refused at the door.
///
/// A multipart upload spends one write attempt, at the door, and its uploadMedia field spends no second one.
/// ´claim:attempts:an-upload-is-one-attempt-charged-at-the-door´
#[sqlx::test(migrations = "../../migrations")]
async fn an_upload_spends_one_attempt_at_the_door(pool: PgPool) {
    let rig = rig_with(
        pool,
        RateLimitConfig::unlimited(),
        attempts(|a| a.write = class(2)),
    );
    let token = signed_in(&rig, "uploader").await;
    for n in 0..2 {
        let answer = rig
            .upload_media_raw(&token, &rig::photo_with_location())
            .await;
        assert!(answer.get("errors").is_none(), "upload {n}: {answer}");
    }
    let third = rig
        .upload_media_raw(&token, &rig::photo_with_location())
        .await;
    assert_eq!(codes(&third), ["RATE_LIMITED"], "{third}");
}

/// The upload rate limit is counted once per upload, at the door: with
/// room for two uploads, two land and the third is refused before its
/// body is read.
///
/// The upload rate limit is counted at the /graphql door before the body is read, once per upload.
/// ´claim:attempts:an-upload-counts-its-rate-limit-once-at-the-door´
#[sqlx::test(migrations = "../../migrations")]
async fn an_upload_counts_its_rate_limit_once_at_the_door(pool: PgPool) {
    let mut limits = RateLimitConfig::unlimited();
    limits.upload_account = api::ratelimit::Window {
        limit: 2,
        window_secs: 3600.0,
    };
    let rig = rig_with(pool, limits, AttemptLimits::GENEROUS);
    let token = signed_in(&rig, "counted").await;
    for n in 0..2 {
        let answer = rig
            .upload_media_raw(&token, &rig::photo_with_location())
            .await;
        assert!(answer.get("errors").is_none(), "upload {n}: {answer}");
    }
    let third = rig
        .upload_media_raw(&token, &rig::photo_with_location())
        .await;
    assert_eq!(codes(&third), ["RATE_LIMITED"], "{third}");
}

/// A part of a resumable upload is one write: past the limit the part
/// route answers `429` with `RATE_LIMITED` before it reads the upload
/// session, which here does not even exist.
///
/// The upload part route charges each part as a write before it reads the account or the upload session.
/// ´claim:attempts:a-part-is-a-write´
#[sqlx::test(migrations = "../../migrations")]
async fn an_upload_part_is_charged_as_a_write(pool: PgPool) {
    let rig = rig_with(
        pool,
        RateLimitConfig::unlimited(),
        attempts(|a| a.write = class(1)),
    );
    let token = signed_in(&rig, "uploader").await;
    let part = || {
        axum::http::Request::put(format!("/media/uploads/{}/parts/1", uuid::Uuid::new_v4()))
            .header("authorization", format!("Bearer {token}"))
            .body(axum::body::Body::from(vec![0u8; 16]))
            .expect("request")
    };
    let first = rig.app.clone().oneshot(part()).await.expect("response");
    assert_eq!(first.status(), axum::http::StatusCode::NOT_FOUND);
    let second = rig.app.clone().oneshot(part()).await.expect("response");
    assert_eq!(second.status(), axum::http::StatusCode::TOO_MANY_REQUESTS);
    let body = rig::body_json(second).await;
    assert_eq!(body["code"], "RATE_LIMITED");
}

/// The heaviest honest flow per minute of each class, counted from the
/// clients (auth.md "Rate limiting" names the flow and its source).
const HONEST_READS_PER_MINUTE: u32 = 240;
const HONEST_CHECKS_PER_MINUTE: u32 = 6;
const HONEST_WRITES_PER_MINUTE: u32 = 100;
/// The heaviest honest hour of each class.
const HONEST_READS_PER_HOUR: u32 = 3_000;
const HONEST_CHECKS_PER_HOUR: u32 = 20;
const HONEST_WRITES_PER_HOUR: u32 = 1_500;

/// The shipped figures sit above the counted honest peaks by their
/// class's factor: ten times for reads and checks, three times for
/// writes.
///
/// Every shipped attempt figure sits above the heaviest honest use counted from the clients: ten times for reads and checks, three times for writes.
/// ´claim:attempts:figures-sit-above-honest-use´
#[test]
fn the_shipped_figures_sit_above_honest_use_by_their_factor() {
    let shipped = AttemptLimits::default();
    for (name, limit, minute, hour, factor) in [
        (
            "read",
            shipped.read,
            HONEST_READS_PER_MINUTE,
            HONEST_READS_PER_HOUR,
            10,
        ),
        (
            "check",
            shipped.check,
            HONEST_CHECKS_PER_MINUTE,
            HONEST_CHECKS_PER_HOUR,
            10,
        ),
        (
            "write",
            shipped.write,
            HONEST_WRITES_PER_MINUTE,
            HONEST_WRITES_PER_HOUR,
            3,
        ),
    ] {
        assert!(
            limit.per_minute.get() >= factor * minute,
            "{name} per minute"
        );
        assert!(limit.per_hour.get() >= factor * hour, "{name} per hour");
    }
    assert_eq!(shipped.anonymous, AnonymousKey::Off);
}

/// The heaviest honest minute, replayed under the shipped figures:
/// Explore typing at its debounce (a search every 250 ms for a minute),
/// a feed opened, and a run of stance gestures with their relay legs —
/// none of it meets the limit.
///
/// The heaviest honest minute of reads and writes, replayed at its counted rate, never meets the shipped attempt limit.
/// ´claim:attempts:honest-use-never-meets-the-limit´
#[sqlx::test(migrations = "../../migrations")]
async fn the_heaviest_honest_minute_passes_the_shipped_figures(pool: PgPool) {
    let rig = rig_with(pool, RateLimitConfig::unlimited(), AttemptLimits::default());
    let token = signed_in(&rig, "honest").await;
    let search = r#"{ search(query: "graph") { edges { cursor } } }"#;
    for _ in 0..HONEST_READS_PER_MINUTE {
        let response = rig.gql_raw(Some(&token), search, json!({})).await;
        assert!(!is_rate_limited(&response), "{response}");
    }
    for _ in 0..HONEST_WRITES_PER_MINUTE {
        let response = rig.gql_raw(Some(&token), WRITE, json!({})).await;
        assert!(!is_rate_limited(&response), "{response}");
    }
    for _ in 0..HONEST_CHECKS_PER_MINUTE {
        let response = rig.gql_raw(Some(&token), CHECK, json!({})).await;
        assert!(!is_rate_limited(&response), "{response}");
    }
}

/// The adversarial measurement: a loop of the cheapest refused write — a
/// profile update naming a reserved display name — before and after the
/// limit, with the database work each call costs read from Postgres's own
/// statistics. Run by hand with `--ignored --nocapture`; it waits for the
/// statistics to flush.
///
/// A refused attempt reaches no resolver, so a loop past the limit costs the database only the request door's session read.
/// ´claim:attempts:a-refused-attempt-costs-only-the-door´
#[sqlx::test(migrations = "../../migrations")]
#[ignore = "a measurement, run by hand; it waits on Postgres statistics"]
async fn measure_the_refused_display_name_loop(pool: PgPool) {
    const CALLS: u32 = 2_000;
    let update = r#"mutation($input: PrepareProfileUpdateInput!) {
      prepareProfileUpdate(input: $input) { userErrors { code } }
    }"#;
    let reserved = json!({ "input": { "displayName": "The Treasury" }});
    for (label, limits) in [
        ("before (no attempt limit)", AttemptLimits::GENEROUS),
        ("after (shipped figures)", AttemptLimits::default()),
    ] {
        let rig = rig_with(pool.clone(), RateLimitConfig::unlimited(), limits);
        let token = signed_in(&rig, &format!("loop{}", label.len())).await;
        tokio::time::sleep(std::time::Duration::from_secs(12)).await;
        let before = stats(&pool).await;
        let started = std::time::Instant::now();
        let mut refused = 0u32;
        for _ in 0..CALLS {
            let response = rig.gql_raw(Some(&token), update, reserved.clone()).await;
            if is_rate_limited(&response) {
                refused += 1;
            }
        }
        let elapsed = started.elapsed();
        tokio::time::sleep(std::time::Duration::from_secs(12)).await;
        let after = stats(&pool).await;
        let reached = CALLS - refused;
        eprintln!(
            "{label}: {CALLS} calls in {:.1} s ({:.0}/min); reached the resolver {reached}, refused {refused}; \
             database: {} transactions, {} rows read, {} rows written",
            elapsed.as_secs_f64(),
            f64::from(CALLS) / elapsed.as_secs_f64() * 60.0,
            after.0 - before.0,
            after.1 - before.1,
            after.2 - before.2,
        );
    }
}

/// Committed transactions, rows fetched and rows written in this database.
async fn stats(pool: &PgPool) -> (i64, i64, i64) {
    sqlx::query_as(
        "SELECT xact_commit, tup_fetched, tup_inserted + tup_updated + tup_deleted \
         FROM pg_stat_database WHERE datname = current_database()",
    )
    .fetch_one(pool)
    .await
    .expect("statistics")
}
