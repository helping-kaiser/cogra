//! A request that presents an access token which does not hold is refused,
//! never answered as a visitor's (auth.md "Access token"; RFC 6750 §3.1):
//! on the GraphQL route, the multipart route and the upload part route,
//! with one answer for every reason a token can fail — and the operations
//! that sign a person in, or that a visitor's link opens, stay answerable
//! while a dead token rides along. Requires a live Postgres (`make up`).

use std::collections::BTreeSet;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use postgres_store::{PgPool, genesis};
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

mod rig;
use rig::operations::every_operation;
use rig::{ADULT_BIRTH, MEMBER_PASSWORD, WireRig, no_errors, transport_code};

const EMAIL: &str = "alice@example.com";
const NEW_PASSWORD: &str = "a fresh strong password";
const ME: &str = "{ me { id } }";
const BORROWED_VIEW: &str = "{ borrowedView { ... on User { handle } } }";
const REVOKE: &str = "mutation { revokeSession(input: {}) { userErrors { code } } }";
const LOG_IN: &str = "mutation($input: LogInInput!) {
    logIn(input: $input) { auth { accessToken refreshToken session { id } } userErrors { code } }
}";

/// One answer, whole: what a caller can compare between two requests.
#[derive(Debug, PartialEq)]
struct Answer {
    status: StatusCode,
    headers: axum::http::HeaderMap,
    body: Value,
}

async fn answer(rig: &WireRig, request: Request<Body>) -> Answer {
    let response = rig.app.clone().oneshot(request).await.expect("response");
    Answer {
        status: response.status(),
        headers: response.headers().clone(),
        body: rig::body_json(response).await,
    }
}

/// One GraphQL request with the `Authorization` header as given.
async fn ask(rig: &WireRig, authorization: Option<&str>, query: &str) -> Answer {
    let mut request = Request::builder()
        .method("POST")
        .uri("/graphql")
        .header("content-type", "application/json");
    if let Some(value) = authorization {
        request = request.header("authorization", value);
    }
    let body = json!({ "query": query }).to_string();
    answer(rig, request.body(Body::from(body)).expect("request")).await
}

/// One session: its pair of tokens and its id.
struct Session {
    access: String,
    refresh: String,
    id: Uuid,
}

async fn log_in(rig: &WireRig, bearer: Option<&str>, email: &str, password: &str) -> Session {
    let data = rig
        .gql(
            bearer,
            LOG_IN,
            json!({ "input": { "email": email, "password": password } }),
        )
        .await;
    let auth = &data["logIn"]["auth"];
    Session {
        access: auth["accessToken"].as_str().expect("access").into(),
        refresh: auth["refreshToken"].as_str().expect("refresh").into(),
        id: auth["session"]["id"]
            .as_str()
            .expect("session")
            .parse()
            .expect("uuid"),
    }
}

/// Every way an access token of a real account can fail: each but the
/// malformed one is genuine in all respects except the one it names.
async fn dead_tokens(rig: &WireRig, user: Uuid, email: &str) -> Vec<(&'static str, String)> {
    let live = log_in(rig, None, email, MEMBER_PASSWORD).await.id;
    let ended = log_in(rig, None, email, MEMBER_PASSWORD).await.access;
    let out = rig.gql(Some(&ended), REVOKE, json!({})).await;
    no_errors(&out["revokeSession"]);
    vec![
        ("malformed", "not-a-token".into()),
        (
            "wrong signature",
            rig::access_token([8; 32], user, live, chrono::Duration::zero()),
        ),
        (
            "expired",
            rig::access_token(rig::SESSION_SEED, user, live, chrono::Duration::minutes(75)),
        ),
        ("ended session", ended),
    ]
}

/// A Genesis Moderator, so a visitor's `borrowedView` names somebody.
async fn seed_moderator(rig: &WireRig) {
    let (id, key) = rig.seed_member("moderator", "moderator@example.com").await;
    let mut conn = rig.pool.acquire().await.expect("conn");
    genesis::insert_system_key(&mut conn, id, &key.seed())
        .await
        .expect("system key");
}

/// The reads a visitor is served too, asked with no token, with each dead
/// one and with a live one: the visitor and the signed-in reader get their
/// answers, and a dead token gets the refusal both clients refresh on,
/// never the visitor's answer.
///
/// A read that also serves visitors refuses a presented token that does not hold as UNAUTHENTICATED, and serves a request with no token as before.
/// ´claim:auth:a-dead-token-is-refused-not-served-as-a-visitor´
#[sqlx::test(migrations = "../../migrations")]
async fn a_dead_token_is_refused_on_the_reads_that_serve_visitors(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    seed_moderator(&rig).await;
    let (alice, _) = rig.seed_member("alice", EMAIL).await;
    let live = log_in(&rig, None, EMAIL, MEMBER_PASSWORD).await;
    let dead = dead_tokens(&rig, alice, EMAIL).await;

    let visitor = ask(&rig, None, ME).await.body;
    assert_eq!(visitor, json!({ "data": { "me": null } }));
    let visitor = ask(&rig, None, BORROWED_VIEW).await.body;
    assert_eq!(
        visitor,
        json!({ "data": { "borrowedView": { "handle": "moderator" } } })
    );
    let bearer = format!("Bearer {}", live.access);
    let signed_in = ask(&rig, Some(&bearer), ME).await.body;
    assert_eq!(signed_in["data"]["me"]["id"], json!(alice), "{signed_in}");

    let public = "{ user(handle: \"alice\") { handle } }";
    for query in [ME, BORROWED_VIEW, public] {
        let mut refusals = Vec::new();
        for (case, token) in &dead {
            let refused = ask(&rig, Some(&format!("Bearer {token}")), query).await;
            assert_eq!(
                transport_code(&refused.body),
                Some("UNAUTHENTICATED"),
                "{case} on {query}: {}",
                refused.body
            );
            assert_eq!(refused.status, StatusCode::OK, "{case} on {query}");
            refusals.push(refused);
        }
        assert!(
            refusals.windows(2).all(|pair| pair[0] == pair[1]),
            "a caller can tell the reasons apart on {query}: {refusals:?}"
        );
    }
}

/// A `Bearer` header with no token in it presents a credential and is
/// refused; another scheme presents none this API reads.
///
/// An empty bearer is refused, and a scheme other than Bearer is served as no token.
/// ´claim:auth:an-empty-bearer-is-a-presented-token´
#[sqlx::test(migrations = "../../migrations")]
async fn an_empty_bearer_is_a_presented_token(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    for header in ["Bearer", "Bearer ", "bearer  "] {
        let refused = ask(&rig, Some(header), ME).await.body;
        assert_eq!(
            transport_code(&refused),
            Some("UNAUTHENTICATED"),
            "{header:?}: {refused}"
        );
    }
    let other = ask(&rig, Some("Basic YTpi"), ME).await.body;
    assert_eq!(other, json!({ "data": { "me": null } }));
}

/// An operation that needs a viewer refuses a dead token with the answer
/// it gives a caller with no token at all.
///
/// An operation that needs a viewer answers every dead token exactly as it answers no token.
/// ´claim:auth:a-dead-token-reads-like-none-where-a-viewer-is-needed´
#[sqlx::test(migrations = "../../migrations")]
async fn an_operation_that_needs_a_viewer_refuses_every_dead_token_alike(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (alice, _) = rig.seed_member("alice", EMAIL).await;
    let dead = dead_tokens(&rig, alice, EMAIL).await;
    let none = ask(&rig, None, REVOKE).await;
    assert_eq!(transport_code(&none.body), Some("UNAUTHENTICATED"));
    for (case, token) in &dead {
        let refused = ask(&rig, Some(&format!("Bearer {token}")), REVOKE).await;
        assert_eq!(refused, none, "{case}");
    }
}

/// The two upload doors, which answer from the headers: every dead token
/// gets the refusal no token gets, and a live one is admitted past it.
///
/// The multipart route and the part route answer every dead token exactly as they answer no token.
/// ´claim:auth:the-upload-doors-refuse-every-dead-token-alike´
#[sqlx::test(migrations = "../../migrations")]
async fn the_upload_doors_refuse_every_dead_token_alike(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (alice, _) = rig.seed_member("alice", EMAIL).await;
    let live = log_in(&rig, None, EMAIL, MEMBER_PASSWORD).await.access;
    let dead = dead_tokens(&rig, alice, EMAIL).await;
    let multipart = |token: Option<&str>| {
        let request = Request::builder()
            .method("POST")
            .uri("/graphql")
            .header("content-type", "multipart/form-data; boundary=x");
        with_bearer(request, token)
    };
    let part_uri = format!("/media/uploads/{}/parts/1", Uuid::new_v4());
    let part =
        |token: Option<&str>| with_bearer(Request::builder().method("PUT").uri(&part_uri), token);

    let no_upload = answer(&rig, multipart(None)).await;
    assert_eq!(no_upload.status, StatusCode::OK);
    assert_eq!(transport_code(&no_upload.body), Some("UNAUTHENTICATED"));
    let no_part = answer(&rig, part(None)).await;
    assert_eq!(no_part.status, StatusCode::UNAUTHORIZED);
    assert_eq!(no_part.body["code"], "UNAUTHENTICATED");
    for (case, token) in &dead {
        assert_eq!(
            answer(&rig, multipart(Some(token))).await,
            no_upload,
            "{case}"
        );
        assert_eq!(answer(&rig, part(Some(token))).await, no_part, "{case}");
    }
    let admitted = answer(&rig, part(Some(&live))).await;
    assert_eq!(admitted.status, StatusCode::NOT_FOUND, "{admitted:?}");
}

fn with_bearer(mut request: axum::http::request::Builder, token: Option<&str>) -> Request<Body> {
    if let Some(token) = token {
        request = request.header("authorization", format!("Bearer {token}"));
    }
    request.body(Body::from("not a body")).expect("request")
}

/// An operation open to a dead token opens nothing beside it: the root
/// fields of one document are judged one by one, whatever they are called
/// in it and however they are spread.
///
/// A read sent beside an operation open to a dead token is refused all the same.
/// ´claim:auth:an-open-operation-opens-nothing-beside-it´
#[sqlx::test(migrations = "../../migrations")]
async fn an_open_operation_opens_nothing_beside_it(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    seed_moderator(&rig).await;
    for query in [
        "{ legalDocument(kind: TERMS) { kind } me { id } }",
        "{ __typename legalDocument: borrowedView { ... on User { handle } } }",
        "query { ...Both } fragment Both on Query {
           legalDocument(kind: TERMS) { kind } borrowedView { ... on User { handle } }
         }",
    ] {
        let refused = ask(&rig, Some("Bearer not-a-token"), query).await.body;
        assert_eq!(
            rig::error_codes(&refused),
            ["UNAUTHENTICATED"],
            "{query}: {refused}"
        );
        assert!(
            !refused.to_string().contains("moderator"),
            "{query}: {refused}"
        );
    }
}

/// Every operation of the schema, asked with a dead token. What stays open
/// is named here in full, so opening one more is a change to this test. An
/// open operation has to answer, or to fail under its own name: a request
/// that does not validate fails under none and proves nothing.
///
/// Every operation of the api schema refuses a dead token, save the fifteen that sign a person in, open a link or serve a public document.
/// ´claim:auth:only-the-named-operations-are-open-to-a-dead-token´
#[sqlx::test(migrations = "../../migrations")]
async fn only_the_named_operations_are_open_to_a_dead_token(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let open = BTreeSet::from([
        "appVersions",
        "confirmAccountDeletion",
        "confirmPasswordReset",
        "emailChangeLinkCheck",
        "hostPublicKey",
        "inviteLinkCheck",
        "legalDocument",
        "logIn",
        "passwordResetLink",
        "passwordResetLinkCheck",
        "refreshSession",
        "register",
        "requestPasswordReset",
        "resendVerificationEmail",
        "verifyEmail",
    ]);
    let mut met = BTreeSet::new();
    for root in ["Query", "Mutation"] {
        for (operation, request) in every_operation(root) {
            let answer = rig.gql_raw(Some("not-a-token"), &request, json!({})).await;
            let refused = rig::error_codes(&answer) == ["UNAUTHENTICATED"];
            if open.contains(operation.as_str()) {
                assert!(!refused, "{operation}: {answer}");
                assert!(
                    answer.get("errors").is_none()
                        || answer["errors"][0]["path"] == json!([operation]),
                    "{operation} did not run: {answer}"
                );
                met.insert(operation);
            } else {
                assert!(refused, "{operation} is open to a dead token: {answer}");
                assert_eq!(answer["errors"][0]["path"], json!([operation]));
            }
        }
    }
    assert_eq!(
        met.len(),
        open.len(),
        "the schema lacks an open operation"
    );
}

/// Every operation a client calls while the token it holds may be dead,
/// driven through its real flow with each kind of dead token attached.
///
/// Refreshing, signing in, joining, every mailed link's step and the public documents answer a request whose access token is dead.
/// ´claim:auth:a-dead-token-locks-nobody-out´
#[sqlx::test(migrations = "../../migrations")]
async fn a_dead_token_locks_nobody_out(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (host, _) = rig.seed_member("host", "host@example.com").await;
    let link = postgres_store::auth::create_invite_link(
        &rig.pool,
        Uuid::new_v4(),
        host,
        false,
        chrono::Utc::now() + chrono::Duration::days(1),
    )
    .await
    .expect("link")
    .id;
    for n in 0..4 {
        let email = format!("member{n}@example.com");
        let (user, _) = rig.seed_member(&format!("member{n}"), &email).await;
        let (case, token) = dead_tokens(&rig, user, &email).await.remove(n);
        let dead = Some(token.as_str());
        let live = log_in(&rig, dead, &email, MEMBER_PASSWORD).await;

        public_reads_answer(&rig, dead, link, case).await;
        joining_answers(&rig, dead, link, &format!("joiner{n}"), case).await;

        let moved = format!("moved{n}@example.com");
        let opened = rig
            .gql(
                Some(&live.access),
                "mutation($input: RequestEmailChangeInput!) {
                   requestEmailChange(input: $input) { userErrors { code } }
                 }",
                json!({ "input": { "newEmail": moved, "currentPassword": MEMBER_PASSWORD } }),
            )
            .await;
        no_errors(&opened["requestEmailChange"]);
        let check = rig
            .gql(
                dead,
                "query($token: String!) { emailChangeLinkCheck(token: $token) { newEmail } }",
                json!({ "token": rig.mailer.latest_token_for(&moved) }),
            )
            .await;
        assert_eq!(
            check["emailChangeLinkCheck"]["newEmail"],
            json!(moved),
            "{case}"
        );

        let rotated = rig
            .gql(
                dead,
                "mutation($input: RefreshSessionInput!) {
                   refreshSession(input: $input) { auth { accessToken } userErrors { code } }
                 }",
                json!({ "input": { "refreshToken": live.refresh } }),
            )
            .await;
        assert!(
            rotated["refreshSession"]["auth"]["accessToken"].is_string(),
            "{case}: the session refreshes"
        );

        password_reset_answers(&rig, dead, &email, case).await;
        let back = log_in(&rig, dead, &email, NEW_PASSWORD).await;

        let requested = rig
            .gql(
                Some(&back.access),
                "mutation { requestAccountDeletion(input: { includeContent: false }) {
                   userErrors { code }
                 } }",
                json!({}),
            )
            .await;
        no_errors(&requested["requestAccountDeletion"]);
        let confirmed = rig
            .gql(
                dead,
                "mutation($input: ConfirmAccountDeletionInput!) {
                   confirmAccountDeletion(input: $input) { userErrors { code } }
                 }",
                json!({ "input": { "deletionToken": rig.mailer.latest_token_for(&email) } }),
            )
            .await;
        no_errors(&confirmed["confirmAccountDeletion"]);
    }
}

/// The reads whose answer is the same whoever asks.
async fn public_reads_answer(rig: &WireRig, dead: Option<&str>, link: Uuid, case: &str) {
    let read = rig
        .gql(
            dead,
            "query($link: UUID!) {
               inviteLinkCheck(id: $link) { usable }
               legalDocument(kind: TERMS) { kind }
               hostPublicKey
               appVersions(component: ANDROID) { totalCount }
             }",
            json!({ "link": link }),
        )
        .await;
    assert_eq!(read["inviteLinkCheck"]["usable"], json!(true), "{case}");
    assert_eq!(read["legalDocument"]["kind"], "TERMS", "{case}");
    assert!(read["hostPublicKey"].is_string(), "{case}");
    assert_eq!(read["appVersions"]["totalCount"], json!(0), "{case}");
}

/// An application made and its address verified.
async fn joining_answers(rig: &WireRig, dead: Option<&str>, link: Uuid, handle: &str, case: &str) {
    let email = format!("{handle}@example.com");
    let joined = rig
        .gql(
            dead,
            "mutation($input: RegisterInput!) {
               register(input: $input) { auth { accessToken } userErrors { code field } }
             }",
            json!({ "input": {
                "inviteLink": link,
                "handle": handle,
                "email": email,
                "password": MEMBER_PASSWORD,
                "dateOfBirth": ADULT_BIRTH,
            }}),
        )
        .await;
    no_errors(&joined["register"]);
    let mails = rig.mailer.tokens_for(&email).len();
    let resent = rig
        .gql(
            dead,
            "mutation($input: ResendVerificationEmailInput!) {
               resendVerificationEmail(input: $input) { ok }
             }",
            json!({ "input": { "email": email } }),
        )
        .await;
    assert_eq!(resent["resendVerificationEmail"]["ok"], json!(true));
    assert_eq!(rig.mailer.tokens_for(&email).len(), mails + 1, "{case}");
    let verified = rig
        .gql(
            dead,
            "mutation($input: VerifyEmailInput!) {
               verifyEmail(input: $input) { ok userErrors { code } }
             }",
            json!({ "input": { "verificationToken": rig.mailer.latest_token_for(&email) } }),
        )
        .await;
    assert_eq!(verified["verifyEmail"]["ok"], json!(true), "{case}");
}

/// A password reset from its request to the new password.
async fn password_reset_answers(rig: &WireRig, dead: Option<&str>, email: &str, case: &str) {
    rig.gql(
        dead,
        "mutation($input: RequestPasswordResetInput!) { requestPasswordReset(input: $input) { ok } }",
        json!({ "input": { "email": email } }),
    )
    .await;
    let token = rig.mailer.latest_token_for(email);
    let check = rig
        .gql(
            dead,
            "query($token: String!) {
               passwordResetLink(token: $token) { email }
               passwordResetLinkCheck(token: $token)
             }",
            json!({ "token": token }),
        )
        .await;
    assert_eq!(check["passwordResetLink"]["email"], json!(email), "{case}");
    assert_eq!(check["passwordResetLinkCheck"], json!(true), "{case}");
    let reset = rig
        .gql(
            dead,
            "mutation($input: ConfirmPasswordResetInput!) {
               confirmPasswordReset(input: $input) { ok userErrors { code } }
             }",
            json!({ "input": { "resetToken": token, "newPassword": NEW_PASSWORD } }),
        )
        .await;
    assert_eq!(reset["confirmPasswordReset"]["ok"], json!(true), "{case}");
}
