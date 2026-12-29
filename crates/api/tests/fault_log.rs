//! What the log says of a mutation's server fault: the mutation's schema
//! name, the fault's class and, for an input list, the entry's index, and
//! nothing the caller sent. The one test here is alone in its binary on
//! purpose: its subscriber is the process's, since tracing caches whether a
//! log site is heard for the whole process. Requires a live Postgres
//! (`make up`).

mod rig;

use std::sync::{Arc, Mutex};

use api::ratelimit::RateLimitConfig;
use postgres_store::PgPool;
use rig::WireRig;
use serde_json::{Value, json};
use uuid::Uuid;

const EMAIL: &str = "alice@example.com";
/// Stands for the signature an entry carries.
const SENT_SIGNATURE: &str = "c2VjcmV0LWxvb2tpbmctdmFsdWU=";
/// Stands in the injected error for the free text an error can carry.
const PRIVATE: &str = "quincewort";

const SUBMIT: &str = "mutation($input: SubmitProposalsInput!) {
    submitProposals(input: $input) { stagedWrites { id } userErrors { code message field } }
}";
const APPROVE: &str = "mutation($input: ApproveActsInput!) {
    approveActs(input: $input) { stagedWrites { id } userErrors { code message field } }
}";
const BEGIN_UPLOAD: &str = "mutation($input: BeginMediaUploadInput!) {
    beginMediaUpload(input: $input) { upload { id } userErrors { code message field } }
}";

const EDIT_COMMENT: &str = "mutation($input: PrepareCommentEditInput!) {
    prepareCommentEdit(input: $input) { node userErrors { code message } }
}";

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

/// A list of two entries, each carrying [`SENT_SIGNATURE`].
fn two_entries(list: &str) -> Value {
    let entry = || json!({ "stagedWriteId": Uuid::new_v4(), "signature": SENT_SIGNATURE });
    json!({ "input": { list: [entry(), entry()] } })
}

/// The staged writes cannot be read, so every entry of both handshake
/// legs faults. Each entry has its own log line, told apart by its index;
/// the answers stay the plain internal error. An upload whose row is
/// refused faults with that row in the error, and the log has the class. A
/// comment that cannot be read is a storage fault through the content path.
///
/// A mutation's server fault logs the mutation's name, the entry's index and the fault's class, and nothing the caller sent.
/// ´claim:server:a-mutation-fault-names-its-mutation-and-entry´
#[sqlx::test(migrations = "../../migrations")]
async fn a_mutation_fault_names_its_mutation_and_entry(pool: PgPool) {
    let rig = WireRig::new(pool, RateLimitConfig::unlimited());
    let (user, _) = rig.seed_member("alice", EMAIL).await;
    let access = rig.log_in(EMAIL).await;
    sqlx::query("ALTER TABLE staged_writes RENAME TO staged_writes_away")
        .execute(&rig.pool)
        .await
        .expect("the table moves away");
    sqlx::query("ALTER TABLE comments RENAME TO comments_away")
        .execute(&rig.pool)
        .await
        .expect("the comments move away");
    sqlx::raw_sql(&format!(
        "CREATE FUNCTION break_it() RETURNS trigger LANGUAGE plpgsql AS
             $$ BEGIN RAISE EXCEPTION '{PRIVATE} %', to_jsonb(NEW); END $$;
         CREATE TRIGGER break_it BEFORE INSERT ON media_upload_sessions FOR EACH ROW
             EXECUTE FUNCTION break_it();"
    ))
    .execute(&rig.pool)
    .await
    .expect("an upload's row is refused, with the row in the error");
    let buffer = Arc::new(Mutex::new(Vec::new()));
    let writer = Arc::clone(&buffer);
    tracing::subscriber::set_global_default(
        tracing_subscriber::fmt()
            .with_max_level(tracing::Level::INFO)
            .with_ansi(false)
            .with_writer(move || CaptureWriter(Arc::clone(&writer)))
            .finish(),
    )
    .expect("the only subscriber of this process");

    for (mutation, document, list) in [
        ("submitProposals", SUBMIT, "proposals"),
        ("approveActs", APPROVE, "approvals"),
    ] {
        let data = rig.gql(Some(&access), document, two_entries(list)).await;
        let fault = json!({ "code": "INTERNAL", "message": "internal error", "field": null });
        assert_eq!(data[mutation]["userErrors"], json!([fault, fault]));
    }

    let begun = rig
        .gql(
            Some(&access),
            BEGIN_UPLOAD,
            json!({ "input": { "declaredBytes": 4096, "kind": "STILL" } }),
        )
        .await;
    assert_eq!(
        begun["beginMediaUpload"]["userErrors"][0]["code"],
        "INTERNAL"
    );

    let edited = rig
        .gql(
            Some(&access),
            EDIT_COMMENT,
            json!({ "input": { "id": Uuid::new_v4(), "content": "words" } }),
        )
        .await;
    assert_eq!(
        edited["prepareCommentEdit"]["userErrors"][0]["code"],
        "INTERNAL"
    );

    let log = String::from_utf8(buffer.lock().expect("log buffer").clone()).expect("utf-8 log");
    for sent in [
        SENT_SIGNATURE,
        access.as_str(),
        EMAIL,
        &user.to_string(),
        PRIVATE,
    ] {
        assert!(!log.contains(sent), "a log line carries what was sent");
    }
    for mutation in ["submitProposals", "approveActs"] {
        for index in 0..2 {
            let named = format!("operation=\"{mutation}\" index={index} class=\"storage\"");
            assert_eq!(log.matches(&named).count(), 1, "no line for {named}");
        }
    }
    for named in [
        "operation=\"beginMediaUpload\" class=\"internal\"",
        "operation=\"prepareCommentEdit\" class=\"storage\"",
    ] {
        assert_eq!(log.matches(named).count(), 1, "no line for {named}");
    }
}
