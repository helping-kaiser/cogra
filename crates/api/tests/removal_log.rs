//! What the log says when a removal by CoGra, an account's deletion or the
//! hold of a picture fails: a fixed class and a count, and nothing that
//! leads to a person or a piece. The one test here is alone in its binary
//! on purpose: its subscriber is the process's, since tracing caches
//! whether a log site is heard for the whole process. Requires a live
//! Postgres (`make up`).

mod rig;

use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use api::l1::StandInBoundary;
use api::media::{BlobError, BlobStore, MediaAreas, areas, blob};
use postgres_store::removal::PlatformCause;
use postgres_store::{PgPool, auth as auth_store, deletion, freeze, media as media_store};
use rig::WireRig;
use rig::rows::asset;
use sha2::{Digest, Sha256};
use uuid::Uuid;

/// Stands in every injected error for the free text an error can carry.
const PRIVATE: &str = "quincewort";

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

type Fut<'a, T> = Pin<Box<dyn Future<Output = Result<T, BlobError>> + Send + 'a>>;

/// The key and the private word, as a store's refusal can carry them.
fn refusal(key: &str) -> BlobError {
    BlobError::Config(format!("{PRIVATE}: no access to {key}"))
}

/// An operator store that keeps other bytes than it was handed and then
/// refuses to delete them, or that refuses every write.
struct Broken {
    keeps: bool,
    inner: Arc<dyn BlobStore>,
}

impl BlobStore for Broken {
    fn put<'a>(&'a self, key: &'a str, _: Vec<u8>, mime: &'a str) -> Fut<'a, ()> {
        if self.keeps {
            self.inner.put(key, vec![0], mime)
        } else {
            Box::pin(async move { Err(refusal(key)) })
        }
    }
    fn get<'a>(&'a self, key: &'a str) -> Fut<'a, Vec<u8>> {
        self.inner.get(key)
    }
    fn exists<'a>(&'a self, key: &'a str) -> Fut<'a, bool> {
        self.inner.exists(key)
    }
    fn delete<'a>(&'a self, key: &'a str) -> Fut<'a, ()> {
        Box::pin(async move { Err(refusal(key)) })
    }
    fn create_multipart<'a>(&'a self, key: &'a str) -> Fut<'a, String> {
        Box::pin(async move { Err(refusal(key)) })
    }
    fn put_part<'a>(&'a self, key: &'a str, _: &'a str, _: usize, _: Vec<u8>) -> Fut<'a, String> {
        Box::pin(async move { Err(refusal(key)) })
    }
    fn complete_multipart<'a>(&'a self, key: &'a str, _: &'a str, _: Vec<String>) -> Fut<'a, ()> {
        Box::pin(async move { Err(refusal(key)) })
    }
    fn abort_multipart<'a>(&'a self, key: &'a str, _: &'a str) -> Fut<'a, ()> {
        Box::pin(async move { Err(refusal(key)) })
    }
}

fn with_held(live: &MediaAreas, keeps: bool) -> MediaAreas {
    MediaAreas {
        held: Arc::new(Broken {
            keeps,
            inner: Arc::new(blob::in_memory()),
        }),
        ..live.clone()
    }
}

/// A picture whose bytes sit in the live store.
async fn stored(pool: &PgPool, areas: &MediaAreas, author: Uuid, fill: u8) -> Uuid {
    let id = Uuid::new_v4();
    let key = format!("{id}.webp");
    let bytes = vec![fill; 64];
    let digest: [u8; 32] = Sha256::digest(&bytes).into();
    media_store::insert(
        pool,
        id,
        author,
        &digest,
        "sha256",
        &key,
        "image/webp",
        64,
        &serde_json::json!({ "v": 1, "aspect_ratio": "4:5" }),
        media_store::MediaScale::Post,
    )
    .await
    .expect("asset row");
    areas
        .live
        .put(&key, bytes, "image/webp")
        .await
        .expect("stores");
    id
}

async fn sql(pool: &PgPool, statement: &str) {
    sqlx::raw_sql(statement)
        .execute(pool)
        .await
        .expect(statement);
}

/// The holder confirmed the deletion of the account and its grace is over.
async fn due(pool: &PgPool, user: Uuid) {
    let token = user.as_bytes().to_vec();
    auth_store::open_account_deletion(
        pool,
        Uuid::new_v4(),
        user,
        &token,
        true,
        chrono::Utc::now() + chrono::Duration::hours(1),
    )
    .await
    .expect("opens");
    auth_store::confirm_account_deletion(pool, &token, true, 0.0)
        .await
        .expect("confirms")
        .expect("the link confirms");
}

/// Every way a removal can fail that reaches the log, each with an error
/// that names the account, its handle, its address, the row or the object's
/// key: an order's run, a deletion by the holder and one by CoGra, a move
/// that finds no bytes, one the store refuses, one whose copy is wrong and
/// cannot be taken back, the scan for unmoved pictures, and the two loops.
///
/// A failing removal, deletion or hold logs its class and a count, and names no account, piece, key or error text.
/// ´claim:removal:the-log-of-a-failure-names-nobody´
#[sqlx::test(migrations = "../../migrations")]
async fn the_log_of_a_failing_removal_names_nobody(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let (sol, sol_key) = rig.seed_member("sol_brine", "sol@example.com").await;
    let (kel, kel_key) = rig.seed_member("kel_brine", "kel@example.com").await;
    let boundary = StandInBoundary(rig.standin.clone());
    let live = MediaAreas::in_memory();
    let mut names = vec![
        PRIVATE.to_string(),
        "_brine".to_string(),
        "example.com".to_string(),
        ".webp".to_string(),
    ];
    names.extend([sol, kel].map(|id| id.to_string()));
    names.extend([sol_key.address(), kel_key.address()]);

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
    let newly_logged = || {
        let taken = std::mem::take(&mut *buffer.lock().expect("log buffer"));
        String::from_utf8(taken).expect("utf-8 log")
    };
    let mut all = String::new();

    let piece = Uuid::new_v4();
    names.push(piece.to_string());
    sqlx::query(
        "INSERT INTO content_removals
             (id, kind, content_id, node_id, author_id, cause, case_number, operator,
              mark_from)
         VALUES ($1, 'post', $1, 'node', $2, 'legal', 'C-2026-1', 'op1', 1)",
    )
    .bind(piece)
    .bind(sol)
    .execute(&rig.pool)
    .await
    .expect("orders");
    freeze::apply(&rig.pool, kel, freeze::Act::Freeze)
        .await
        .expect("freezes");
    deletion::claim_for_platform(&rig.pool, kel, PlatformCause::Rules)
        .await
        .expect("asks")
        .expect("claims");
    due(&rig.pool, sol).await;
    sql(
        &rig.pool,
        &format!(
            "CREATE FUNCTION break_it() RETURNS trigger LANGUAGE plpgsql AS
                 $$ BEGIN RAISE EXCEPTION '{PRIVATE} % ', to_jsonb(OLD); END $$;
             CREATE TRIGGER break_it BEFORE UPDATE ON actors FOR EACH ROW
                 WHEN (NEW.handle LIKE 'redacted-user-%') EXECUTE FUNCTION break_it();
             CREATE TRIGGER break_it BEFORE UPDATE ON content_removals FOR EACH ROW
                 EXECUTE FUNCTION break_it();"
        ),
    )
    .await;

    let run = api::operator_removal::tick(&boundary, &rig.pool, &live, Duration::from_secs(300))
        .await
        .expect("ticks");
    assert_eq!(run.failed, [piece]);
    let log = newly_logged();
    let stopped = "a removal by CoGra stopped part-way; the next tick runs it again \
                   class=\"storage\"";
    assert_eq!(log.matches(stopped).count(), 1, "{log}");
    all.push_str(&log);

    let run = api::deletion::tick(&boundary, &rig.pool, &live)
        .await
        .expect("ticks");
    assert_eq!(run.failed, [kel, sol], "the claimed one, then the due one");
    let log = newly_logged();
    for line in [
        "resuming an account deletion failed class=\"storage\"",
        "an account deletion stopped part-way; the next tick resumes it class=\"storage\"",
    ] {
        assert_eq!(log.matches(line).count(), 1, "{line}: {log}");
    }
    all.push_str(&log);

    let missing = [
        asset(&rig.pool, sol, 0x91, "4:5").await,
        asset(&rig.pool, sol, 0x92, "4:5").await,
    ];
    let whole = stored(&rig.pool, &live, sol, 0x93).await;
    names.extend([missing[0], missing[1], whole].map(|id| id.to_string()));
    sql(&rig.pool, "UPDATE media_attachments SET held_at = NOW()").await;
    let ids = [missing[0], whole, missing[1]];
    let unmoved = "held assets' bytes did not move; the reconciler retries";
    let refusing = with_held(&live, false);
    assert_eq!(
        areas::hold_all(&rig.pool, &refusing, &ids).await,
        [] as [Uuid; 0]
    );
    let log = newly_logged();
    for line in [
        format!("{unmoved} class=\"the bytes are in neither store\" assets=2"),
        format!("{unmoved} class=\"the media store failed\" assets=1"),
    ] {
        assert_eq!(log.matches(&line).count(), 1, "{line}: {log}");
    }
    all.push_str(&log);

    let corrupting = with_held(&live, true);
    assert_eq!(
        areas::hold_all(&rig.pool, &corrupting, &[whole]).await,
        [] as [Uuid; 0]
    );
    let log = newly_logged();
    for line in [
        "an unverified copy was not removed class=\"the media store failed\"".to_string(),
        format!("{unmoved} class=\"the copy did not read back\" assets=1"),
    ] {
        assert_eq!(log.matches(&line).count(), 1, "{line}: {log}");
    }
    all.push_str(&log);

    sql(
        &rig.pool,
        "ALTER TABLE media_attachments RENAME TO media_attachments_away;
         ALTER TABLE auth_account_deletions RENAME TO auth_account_deletions_away;
         ALTER TABLE content_removals RENAME TO content_removals_away;",
    )
    .await;
    areas::settle_held(&rig.pool, &live).await;
    let deletions = tokio::spawn(api::deletion::executor_loop(
        StandInBoundary(rig.standin.clone()),
        rig.pool.clone(),
        live.clone(),
        3600,
    ));
    let removals = tokio::spawn(api::operator_removal::executor_loop(
        StandInBoundary(rig.standin.clone()),
        rig.pool.clone(),
        live.clone(),
        3600,
    ));
    let last = [
        "the held-media scan failed; the next pass retries it class=\"storage\"",
        "the account-deletion executor tick failed",
        "the executor tick of CoGra's removals failed class=\"storage\"",
    ];
    let mut log = String::new();
    for _ in 0..500 {
        log.push_str(&newly_logged());
        if last[1..].iter().all(|line| log.contains(line)) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    deletions.abort();
    removals.abort();
    assert_eq!(
        log.matches("executor of CoGra's removals active interval_secs=3600")
            .count(),
        1,
        "{log}"
    );
    for line in last {
        assert_eq!(log.matches(line).count(), 1, "{line}: {log}");
    }
    assert!(
        log.contains("the account-deletion executor tick failed class=\"storage\""),
        "{log}"
    );
    all.push_str(&log);

    println!("{all}");
    for name in &names {
        assert!(!all.contains(name), "{name} is in the log:\n{all}");
    }
}
