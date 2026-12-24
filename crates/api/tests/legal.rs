//! The Terms, the Privacy Policy and the Imprint over the wire (api-spec.md
//! "Legal texts"; auth.md "Accepting the Terms"): the anonymous read of a
//! document's versions and text, the acceptance a registration records,
//! and the accept step for a version announced later. Versions are
//! announced here by writing their rows, as the migration seeds the
//! first. Requires a live Postgres (`make up`).

mod rig;

use chrono::{DateTime, Utc};
use postgres_store::PgPool;
use rig::{MEMBER_PASSWORD, WireRig};
use serde_json::{Value, json};
use uuid::Uuid;

const DOCUMENT: &str = "query($kind: LegalDocumentKind!) {
    legalDocument(kind: $kind) {
        kind
        inForce { version announcedAt appliesFrom texts { language body } }
        latest { version announcedAt appliesFrom texts { language body } }
    }
}";
const OWED: &str = "{ me { termsToAccept { version appliesFrom texts { language body } } } }";
const ACCEPT: &str = "mutation($input: AcceptTermsInput!) {
    acceptTerms(input: $input) {
        user { termsToAccept { version } }
        userErrors { code field }
    }
}";

/// Announces `version` of `document`, both moments given as days from
/// now, with one English text that names it.
async fn announce(rig: &WireRig, document: &str, version: i32, announced: i32, applies: i32) {
    sqlx::query(
        "INSERT INTO legal_versions (document, version, announced_at, applies_from)
         VALUES ($1, $2, NOW() + make_interval(days => $3), NOW() + make_interval(days => $4))",
    )
    .bind(document)
    .bind(version)
    .bind(announced)
    .bind(applies)
    .execute(&rig.pool)
    .await
    .expect("announces");
    sqlx::query(
        "INSERT INTO legal_texts (document, version, language, body) VALUES ($1, $2, 'en', $3)",
    )
    .bind(document)
    .bind(version)
    .bind(format!("{document} {version}"))
    .execute(&rig.pool)
    .await
    .expect("text");
}

/// Moves the day a Terms version applies to yesterday.
async fn come_into_force(rig: &WireRig, version: i32) {
    sqlx::query(
        "UPDATE legal_versions
         SET announced_at = NOW() - INTERVAL '15 days', applies_from = NOW() - INTERVAL '1 day'
         WHERE document = 'terms' AND version = $1",
    )
    .bind(version)
    .execute(&rig.pool)
    .await
    .expect("applies");
}

async fn document(rig: &WireRig, kind: &str) -> Value {
    rig.gql(None, DOCUMENT, json!({ "kind": kind })).await["legalDocument"].clone()
}

/// The Terms version waiting for the token's account, null when none is.
async fn owed(rig: &WireRig, token: &str) -> Value {
    rig.gql(Some(token), OWED, json!({})).await["me"]["termsToAccept"]["version"].clone()
}

async fn accept(rig: &WireRig, token: &str, version: i32) -> Value {
    rig.gql(
        Some(token),
        ACCEPT,
        json!({ "input": { "version": version } }),
    )
    .await["acceptTerms"]
        .clone()
}

/// The versions an account accepted, oldest version first, each with its
/// time.
async fn accepted(rig: &WireRig, account: Uuid) -> Vec<(i32, DateTime<Utc>)> {
    sqlx::query_as(
        "SELECT version, accepted_at FROM auth_terms_acceptances
         WHERE user_id = $1 ORDER BY version",
    )
    .bind(account)
    .fetch_all(&rig.pool)
    .await
    .expect("acceptances")
}

async fn member(rig: &WireRig, handle: &str) -> (Uuid, String) {
    let email = format!("{handle}@example.com");
    let (id, _) = rig.seed_member(handle, &email).await;
    (id, rig.log_in(&email).await)
}

/// An applicant registered over the wire through a member's invite link.
async fn applicant(rig: &WireRig, handle: &str) -> (Uuid, String) {
    let (_, inviter) = member(rig, &format!("{handle}_host")).await;
    let link = rig
        .gql(
            Some(&inviter),
            "mutation($input: CreateInviteLinkInput!) {
               createInviteLink(input: $input) { inviteLink { id } userErrors { code } }
             }",
            json!({ "input": { "expiresAt": "2099-01-01T00:00:00Z" }}),
        )
        .await;
    let registered = rig
        .gql(
            None,
            "mutation($input: RegisterInput!) {
               register(input: $input) { auth { accessToken } userErrors { code field } }
             }",
            json!({ "input": {
                "inviteLink": link["createInviteLink"]["inviteLink"]["id"],
                "handle": handle,
                "email": format!("{handle}@example.com"),
                "password": MEMBER_PASSWORD,
                "dateOfBirth": rig::ADULT_BIRTH,
            }}),
        )
        .await;
    let token = registered["register"]["auth"]["accessToken"]
        .as_str()
        .unwrap_or_else(|| panic!("registers: {registered}"))
        .to_string();
    let id = sqlx::query_scalar("SELECT id FROM actors WHERE handle = $1")
        .bind(handle)
        .fetch_one(&rig.pool)
        .await
        .expect("account");
    (id, token)
}

/// A reader with no account reads both documents, as the Join form opens
/// them: the first version, in force and latest alike, with its text.
///
/// The Terms and the Privacy Policy read without a session.
/// ´claim:legal:both-documents-read-without-a-session´
#[sqlx::test(migrations = "../../migrations")]
async fn both_documents_read_without_a_session(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    for (kind, name) in [
        ("TERMS", "CoGra Terms"),
        ("PRIVACY_POLICY", "CoGra Privacy Policy"),
    ] {
        let read = document(&rig, kind).await;
        assert_eq!(read["kind"], kind);
        assert_eq!(read["inForce"]["version"], 1, "{read}");
        assert_eq!(read["latest"], read["inForce"]);
        let texts = read["inForce"]["texts"].as_array().expect("texts");
        assert_eq!(texts.len(), 1);
        assert_eq!(texts[0]["language"], "en");
        let body = texts[0]["body"].as_str().expect("body");
        assert!(body.starts_with("## Placeholder\n"), "{body}");
        assert!(body.contains(name), "{body}");
    }
}

/// A reader with no account reads the Imprint: its first version, in force
/// and latest alike, with a German text and an English one, each a
/// placeholder in its own language alone.
///
/// The Imprint reads without a session, in German and in English.
/// ´claim:legal:the-imprint-reads-in-german-and-english´
#[sqlx::test(migrations = "../../migrations")]
async fn the_imprint_reads_in_german_and_english(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let read = document(&rig, "IMPRINT").await;
    assert_eq!(read["kind"], "IMPRINT");
    assert_eq!(read["inForce"]["version"], 1, "{read}");
    assert_eq!(read["latest"], read["inForce"]);
    let texts = read["inForce"]["texts"].as_array().expect("texts");
    let languages: Vec<&Value> = texts.iter().map(|text| &text["language"]).collect();
    assert_eq!(languages, ["de", "en"], "{read}");
    let german = texts[0]["body"].as_str().expect("body");
    let english = texts[1]["body"].as_str().expect("body");
    assert!(german.starts_with("## Platzhalter\n"), "{german}");
    assert!(german.contains("Platzhaltertext."), "{german}");
    assert!(!german.contains("Placeholder"), "{german}");
    assert!(english.starts_with("## Placeholder\n"), "{english}");
    assert!(english.contains("Placeholder text."), "{english}");
    assert!(!english.contains("Platzhalter"), "{english}");
}

/// The Imprint is accepted by nobody: a new account's acceptances and what
/// waits for it are the Terms' alone, and a newer Imprint changes neither.
///
/// An Imprint version waits for no account.
/// ´claim:legal:an-imprint-version-waits-for-nobody´
#[sqlx::test(migrations = "../../migrations")]
async fn an_imprint_version_waits_for_nobody(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (id, token) = applicant(&rig, "reader").await;
    let before = accepted(&rig, id).await;
    announce(&rig, "imprint", 2, 0, 0).await;

    assert_eq!(document(&rig, "IMPRINT").await["inForce"]["version"], 2);
    assert_eq!(document(&rig, "TERMS").await["latest"]["version"], 1);
    assert!(owed(&rig, &token).await.is_null());
    assert_eq!(
        accept(&rig, &token, 2).await["userErrors"],
        json!([{ "code": "BAD_INPUT", "field": ["version"] }])
    );
    assert_eq!(accepted(&rig, id).await, before);
}

/// Between its announcement and its day a version is the latest and not
/// yet in force; from its day on it is both. A version whose announcement
/// lies ahead is served as neither, and one document's versions never
/// reach the other.
///
/// An announced version is the latest at once and in force from its day.
/// ´claim:legal:a-version-is-latest-at-once-and-in-force-from-its-day´
#[sqlx::test(migrations = "../../migrations")]
async fn a_version_is_latest_at_once_and_in_force_from_its_day(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    announce(&rig, "terms", 2, 0, 14).await;
    announce(&rig, "terms", 3, 5, 19).await;

    let read = document(&rig, "TERMS").await;
    assert_eq!(read["inForce"]["version"], 1);
    assert_eq!(read["latest"]["version"], 2);
    assert_eq!(read["latest"]["texts"][0]["body"], "terms 2");
    let moment = |field: &str| {
        DateTime::parse_from_rfc3339(read["latest"][field].as_str().expect("time")).expect("rfc")
    };
    assert_eq!(
        (moment("appliesFrom") - moment("announcedAt")).num_days(),
        14
    );
    assert_eq!(
        document(&rig, "PRIVACY_POLICY").await["latest"]["version"],
        1
    );

    come_into_force(&rig, 2).await;
    let read = document(&rig, "TERMS").await;
    assert_eq!(read["inForce"]["version"], 2);
    assert_eq!(read["latest"]["version"], 2);
}

/// A version published in two languages serves both texts.
///
/// A version serves its text in every language it is published in.
/// ´claim:legal:a-version-serves-every-language´
#[sqlx::test(migrations = "../../migrations")]
async fn a_version_serves_every_language(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    announce(&rig, "terms", 2, 0, 0).await;
    sqlx::query(
        "INSERT INTO legal_texts (document, version, language, body)
         VALUES ('terms', 2, 'de', 'Bedingungen 2')",
    )
    .execute(&rig.pool)
    .await
    .expect("text");

    let read = document(&rig, "TERMS").await;
    assert_eq!(
        read["latest"]["texts"],
        json!([
            { "language": "de", "body": "Bedingungen 2" },
            { "language": "en", "body": "terms 2" },
        ])
    );
}

/// With no version announced both reads are null, nothing waits, a
/// registration still succeeds and records nothing, and there is nothing
/// to accept.
///
/// While no version is announced nothing waits, and registration still works.
/// ´claim:legal:no-announced-version-leaves-nothing-waiting´
#[sqlx::test(migrations = "../../migrations")]
async fn no_announced_version_leaves_nothing_waiting(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    for table in ["legal_texts", "legal_versions"] {
        sqlx::query(&format!("DELETE FROM {table}"))
            .execute(&rig.pool)
            .await
            .expect("empties");
    }

    for kind in ["TERMS", "PRIVACY_POLICY", "IMPRINT"] {
        let read = document(&rig, kind).await;
        assert!(read["inForce"].is_null(), "{read}");
        assert!(read["latest"].is_null(), "{read}");
    }
    let (id, token) = applicant(&rig, "early").await;
    assert!(accepted(&rig, id).await.is_empty());
    assert!(owed(&rig, &token).await.is_null());
    assert_eq!(
        accept(&rig, &token, 1).await["userErrors"][0]["code"],
        "BAD_INPUT"
    );
}

/// Creating the account accepts the Terms in force, at the account's own
/// moment, so nothing waits for a new account.
///
/// Registration records the Terms version in force, at the account's own time.
/// ´claim:legal:registration-accepts-the-version-in-force´
#[sqlx::test(migrations = "../../migrations")]
async fn registration_accepts_the_version_in_force(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (id, token) = applicant(&rig, "newcomer").await;

    let created: DateTime<Utc> =
        sqlx::query_scalar("SELECT created_at FROM user_credentials WHERE actor_id = $1")
            .bind(id)
            .fetch_one(&rig.pool)
            .await
            .expect("created_at");
    assert_eq!(accepted(&rig, id).await, vec![(1, created)]);
    assert!(owed(&rig, &token).await.is_null());
}

/// A registration in the days before an announced version applies accepts
/// the version in force, and the announced one waits.
///
/// A registration before an announced version applies leaves that version waiting.
/// ´claim:legal:a-registration-before-the-day-leaves-the-new-version-waiting´
#[sqlx::test(migrations = "../../migrations")]
async fn a_registration_before_the_day_leaves_the_new_version_waiting(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    announce(&rig, "terms", 2, 0, 14).await;
    let (id, token) = applicant(&rig, "between").await;

    let versions: Vec<i32> = accepted(&rig, id).await.iter().map(|(v, _)| *v).collect();
    assert_eq!(versions, [1]);
    assert_eq!(owed(&rig, &token).await, 2);
}

/// A member and an applicant alike accept a new version before its day,
/// and it does not wait again once the day has come.
///
/// An early acceptance counts, for a member and an applicant alike.
/// ´claim:legal:an-early-acceptance-counts-for-member-and-applicant´
#[sqlx::test(migrations = "../../migrations")]
async fn an_early_acceptance_counts_for_member_and_applicant(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (_, joined) = member(&rig, "joined").await;
    let (_, waiting) = applicant(&rig, "waiting").await;
    announce(&rig, "terms", 2, 0, 14).await;
    for token in [&joined, &waiting] {
        let me = rig.gql(Some(token), OWED, json!({})).await;
        let owed = &me["me"]["termsToAccept"];
        assert_eq!(owed["version"], 2, "{me}");
        assert_eq!(owed["texts"][0]["body"], "terms 2", "{me}");
        let answer = accept(&rig, token, 2).await;
        assert_eq!(answer["userErrors"], json!([]), "{answer}");
        assert!(answer["user"]["termsToAccept"].is_null(), "{answer}");
    }

    come_into_force(&rig, 2).await;
    for token in [&joined, &waiting] {
        assert!(owed(&rig, token).await.is_null());
    }
}

/// A version not accepted before its day still waits after it, and is
/// accepted then.
///
/// A version left unaccepted waits past its day until it is accepted.
/// ´claim:legal:an-unaccepted-version-waits-past-its-day´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unaccepted_version_waits_past_its_day(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (_, token) = applicant(&rig, "slow").await;
    announce(&rig, "terms", 2, -15, -1).await;

    assert_eq!(owed(&rig, &token).await, 2);
    assert_eq!(accept(&rig, &token, 2).await["userErrors"], json!([]));
    assert!(owed(&rig, &token).await.is_null());
}

/// Accepting twice is one acceptance with its first time. A retry of an
/// acceptance that landed answers as it did even once a newer version is
/// announced, and never accepts the newer one.
///
/// Accepting again answers the same and keeps the first time.
/// ´claim:legal:accepting-again-keeps-the-first-time´
#[sqlx::test(migrations = "../../migrations")]
async fn accepting_again_keeps_the_first_time(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (id, token) = member(&rig, "twice").await;
    assert_eq!(accept(&rig, &token, 1).await["userErrors"], json!([]));
    let first = accepted(&rig, id).await;
    assert_eq!(first.len(), 1);

    assert_eq!(accept(&rig, &token, 1).await["userErrors"], json!([]));
    assert_eq!(accepted(&rig, id).await, first);

    announce(&rig, "terms", 2, 0, 14).await;
    let answer = accept(&rig, &token, 1).await;
    assert_eq!(answer["userErrors"], json!([]), "{answer}");
    assert_eq!(answer["user"]["termsToAccept"]["version"], 2, "{answer}");
    assert_eq!(accepted(&rig, id).await, first);
}

/// Only the latest announced Terms version is accepted: a superseded one,
/// one announced later, one of the Privacy Policy's numbers and numbers
/// that name nothing are refused at the field, and nothing is recorded.
///
/// Any version but the one announced last is refused and records nothing.
/// ´claim:legal:only-the-latest-terms-version-is-accepted´
#[sqlx::test(migrations = "../../migrations")]
async fn only_the_latest_terms_version_is_accepted(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (id, token) = member(&rig, "stale").await;
    announce(&rig, "terms", 2, 0, 14).await;
    announce(&rig, "terms", 3, 1, 15).await;
    announce(&rig, "privacy_policy", 4, 0, 0).await;

    for version in [1, 3, 4, 0, -1, i32::MAX] {
        let answer = accept(&rig, &token, version).await;
        assert!(answer["user"].is_null(), "{version}: {answer}");
        assert_eq!(
            answer["userErrors"],
            json!([{ "code": "BAD_INPUT", "field": ["version"] }]),
            "{version}"
        );
    }
    assert!(accepted(&rig, id).await.is_empty());
    assert_eq!(owed(&rig, &token).await, 2);
}

/// Accepting needs a session, and reaches the caller's own account only.
///
/// Only a signed-in account accepts, and only for itself.
/// ´claim:legal:only-the-account-itself-accepts´
#[sqlx::test(migrations = "../../migrations")]
async fn only_the_account_itself_accepts(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (alice, _) = member(&rig, "alice").await;
    let (_, bob) = member(&rig, "bob").await;

    let anonymous = rig
        .gql_raw(None, ACCEPT, json!({ "input": { "version": 1 } }))
        .await;
    assert_eq!(
        anonymous["errors"][0]["extensions"]["code"], "UNAUTHENTICATED",
        "{anonymous}"
    );
    assert_eq!(accept(&rig, &bob, 1).await["userErrors"], json!([]));
    assert!(accepted(&rig, alice).await.is_empty());
}

/// What waits for an account is its own business: another signed-in
/// reader and an anonymous one read null while the version waits.
///
/// The waiting Terms version resolves only for the account's own viewer.
/// ´claim:legal:the-waiting-version-is-viewer-only´
#[sqlx::test(migrations = "../../migrations")]
async fn the_waiting_version_is_viewer_only(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (_, alice) = member(&rig, "alice").await;
    let (_, bob) = member(&rig, "bob").await;
    assert_eq!(owed(&rig, &alice).await, 1);

    for token in [Some(bob.as_str()), None] {
        let read = rig
            .gql(
                token,
                "{ user(handle: \"alice\") { handle termsToAccept { version } } }",
                json!({}),
            )
            .await;
        assert_eq!(read["user"]["handle"], "alice");
        assert!(read["user"]["termsToAccept"].is_null(), "{read}");
    }
}

/// A store fault answers the collapsed INTERNAL, the answer the page has
/// a line for.
///
/// A store fault while accepting answers INTERNAL.
/// ´claim:legal:a-store-fault-while-accepting-is-internal´
#[sqlx::test(migrations = "../../migrations")]
async fn a_store_fault_while_accepting_is_internal(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (_, token) = member(&rig, "unlucky").await;
    sqlx::query("ALTER TABLE auth_terms_acceptances RENAME TO out_of_reach")
        .execute(&rig.pool)
        .await
        .expect("renames");

    let answer = rig
        .gql_raw(Some(&token), ACCEPT, json!({ "input": { "version": 1 } }))
        .await;
    assert_eq!(
        answer["errors"][0]["extensions"]["code"], "INTERNAL",
        "{answer}"
    );
}
