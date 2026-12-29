//! What the throttle table keeps of the addresses it limits by (auth.md
//! "Per-endpoint rate limits"): a keyed hash and never the mail or network
//! address, under a key only the server holds, for one idle day. Driven
//! through the real HTTP surface, and read back as whole rows, so no column
//! can hold what another one hides. Requires a live Postgres (`make up`).

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use api::auth::AuthConfig;
use api::ratelimit::RateLimitConfig;
use axum_client_ip::ClientIpSource;
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use postgres_store::{PgPool, rate_limit};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

mod rig;
use rig::TestMailer;

/// The address as a person types it, and as the server reads it.
const TYPED_EMAIL: &str = "  Ghost@Example.COM ";
const EMAIL: &str = "ghost@example.com";
const IP: &str = "203.0.113.77";

/// Every limit counted by a mail address or a network address.
const ADDRESS_SCOPES: [&str; 7] = [
    "confirm_ip",
    "login_email",
    "login_ip",
    "register_ip",
    "resend_email",
    "reset_email",
    "reset_ip",
];

/// The server as it runs under the given session-signing seed.
fn server(pool: &PgPool, seed: [u8; 32]) -> axum::Router {
    let (mut ctx, _) = rig::api_context(
        pool.clone(),
        Arc::new(TestMailer::default()),
        RateLimitConfig::unlimited(),
    );
    let auth = AuthConfig::from_seed(seed).expect("auth config");
    ctx.auth = auth.clone();
    let uploads = rig::upload_routing(&ctx);
    api::app(
        api::schema::build(ctx),
        auth,
        ClientIpSource::XRealIp,
        uploads,
    )
}

async fn send(app: &axum::Router, query: &str, input: Value) {
    let request = axum::http::Request::post("/graphql")
        .header("content-type", "application/json")
        .header("x-real-ip", IP)
        .body(axum::body::Body::from(
            json!({ "query": query, "variables": { "input": input } }).to_string(),
        ))
        .expect("request");
    let response = app.clone().oneshot(request).await.expect("response");
    let answer = rig::body_json(response).await;
    assert_eq!(rig::transport_code(&answer), None, "{answer}");
}

/// Meets every limit of [`ADDRESS_SCOPES`] once, with `email` as typed.
async fn meet_every_limit(app: &axum::Router, email: &str) {
    send(
        app,
        "mutation($input: LogInInput!) { logIn(input: $input) { userErrors { code } } }",
        json!({ "email": email, "password": "not the password" }),
    )
    .await;
    send(
        app,
        "mutation($input: RegisterInput!) { register(input: $input) { userErrors { code } } }",
        json!({
            "inviteLink": uuid::Uuid::new_v4(),
            "handle": "ghost",
            "email": email,
            "password": "a strong password",
            "dateOfBirth": rig::ADULT_BIRTH,
        }),
    )
    .await;
    send(
        app,
        "mutation($input: RequestPasswordResetInput!) {
            requestPasswordReset(input: $input) { ok }
        }",
        json!({ "email": email }),
    )
    .await;
    send(
        app,
        "mutation($input: ResendVerificationEmailInput!) {
            resendVerificationEmail(input: $input) { ok }
        }",
        json!({ "email": email }),
    )
    .await;
    send(
        app,
        "mutation($input: VerifyEmailInput!) { verifyEmail(input: $input) { ok } }",
        json!({ "verificationToken": "guess" }),
    )
    .await;
}

/// What each address limit's one row is keyed by: the row without its scope
/// and its counters.
async fn stored_keys(pool: &PgPool) -> BTreeMap<String, String> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT scope,
                (to_jsonb(r) - 'scope' - 'window_start' - 'count'
                             - 'failures' - 'blocked_until')::text
         FROM auth_rate_limits r WHERE scope = ANY($1)",
    )
    .bind(ADDRESS_SCOPES.map(str::to_string).to_vec())
    .fetch_all(pool)
    .await
    .expect("rows");
    let keys: BTreeMap<_, _> = rows.iter().cloned().collect();
    assert_eq!(keys.len(), rows.len(), "one row per limit");
    assert_eq!(
        keys.keys().map(String::as_str).collect::<Vec<_>>(),
        ADDRESS_SCOPES,
        "every address limit was met"
    );
    keys
}

/// Neither the address nor a digest anyone can compute from it stands in
/// any column of any row.
///
/// No throttle row holds a mail address, a network address, or an unkeyed digest of one.
/// ´claim:ratelimit:no-row-holds-an-address´
#[sqlx::test(migrations = "../../migrations")]
async fn no_row_holds_an_address_or_its_plain_digest(pool: PgPool) {
    meet_every_limit(&server(&pool, [1; 32]), TYPED_EMAIL).await;
    stored_keys(&pool).await;

    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT scope, to_jsonb(r)::text FROM auth_rate_limits r")
            .fetch_all(&pool)
            .await
            .expect("rows");
    for (scope, row) in rows {
        let row = row.to_lowercase();
        for address in [EMAIL, IP] {
            assert!(!row.contains(address), "{scope} holds the plain address");
            let digest = Sha256::digest(address.as_bytes());
            for plain in [
                hex::encode(digest),
                STANDARD.encode(digest),
                URL_SAFE_NO_PAD.encode(digest),
            ] {
                assert!(
                    !row.contains(&plain.to_lowercase()),
                    "{scope} holds an unkeyed digest"
                );
            }
        }
    }
}

/// The key is what a copy of the table lacks: the same address under
/// another session secret is another stored value in every limit, and under
/// the same secret the same one, so a restart keeps the limits.
///
/// Two session secrets store two different keys for one address, and one secret always stores the same.
/// ´claim:ratelimit:the-stored-key-depends-on-the-session-secret´
#[sqlx::test(migrations = "../../migrations")]
async fn the_stored_key_depends_on_the_session_secret(pool: PgPool) {
    let mut stored = Vec::new();
    for seed in [[1; 32], [2; 32], [1; 32]] {
        sqlx::query("DELETE FROM auth_rate_limits")
            .execute(&pool)
            .await
            .expect("an empty table");
        meet_every_limit(&server(&pool, seed), EMAIL).await;
        stored.push(stored_keys(&pool).await);
    }
    for scope in ADDRESS_SCOPES {
        assert_ne!(
            stored[0][scope], stored[1][scope],
            "{scope}: two secrets, one stored value"
        );
        assert_eq!(
            stored[0][scope], stored[2][scope],
            "{scope}: one secret, two stored values"
        );
    }
}

/// The address is normalized before it is hashed, so its spellings share
/// one row and one count.
///
/// Two spellings of one mail address count in one throttle row.
/// ´claim:ratelimit:spellings-of-an-address-share-a-row´
#[sqlx::test(migrations = "../../migrations")]
async fn spellings_of_an_address_share_a_row(pool: PgPool) {
    let app = server(&pool, [1; 32]);
    meet_every_limit(&app, EMAIL).await;
    let first = stored_keys(&pool).await;
    meet_every_limit(&app, TYPED_EMAIL).await;
    assert_eq!(stored_keys(&pool).await, first);
}

/// The running sweep, over one row idle for 25 hours and one for 23.
///
/// The sweep removes a throttle row idle for more than a day and keeps a younger one.
/// ´claim:ratelimit:an-idle-row-goes-after-one-day´
#[sqlx::test(migrations = "../../migrations")]
async fn an_idle_row_goes_after_one_day(pool: PgPool) {
    let key = rate_limit::LimitKey::id(uuid::Uuid::from_u128(1));
    for (scope, hours) in [("older", 25), ("younger", 23)] {
        rate_limit::count_in_window(&pool, scope, &key, 3600.0)
            .await
            .expect("row");
        sqlx::query(
            "UPDATE auth_rate_limits SET window_start = now() - make_interval(hours => $2)
             WHERE scope = $1",
        )
        .bind(scope)
        .bind(hours)
        .execute(&pool)
        .await
        .expect("aged");
    }
    let sweep = tokio::spawn(api::ratelimit::gc_loop(pool.clone(), 3600));
    let mut left = Vec::new();
    for _ in 0..100 {
        left = sqlx::query_scalar::<_, String>("SELECT scope FROM auth_rate_limits ORDER BY scope")
            .fetch_all(&pool)
            .await
            .expect("rows");
        if left.len() < 2 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    sweep.abort();
    assert_eq!(left, ["younger"]);
}
