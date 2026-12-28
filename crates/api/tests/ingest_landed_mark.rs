//! An ingested epoch and the landed mark of its staged writes
//! (data-model.md "Staged writes"): wherever a pass stops, no act counts
//! through its staged row and through the mirror at once, and a write the
//! mark missed is landed by the next pass.

use std::time::{Duration, Instant};

use api::content::{self, License, PostDraft, PostEditDraft};
use api::ingest::{self, FloorRepair, StrandedChecks};
use api::stance::{self, TargetRef};
use common::l1::Family;
use common::l1::client::ActorKey;
use postgres_store::stance::{BundleView, standing};
use postgres_store::{PgPool, content as content_store, mirror};
use uuid::Uuid;

mod rig;
use rig::service::{GC, STAGING, ServiceRig};

/// The pair the suite's one opinion picks.
const PICK: (f64, f64) = (0.5, 0.5);

fn post_draft(title: &str) -> PostDraft {
    PostDraft {
        title: Some(title.into()),
        description: None,
        content: Some("Body".into()),
        license: License {
            attribution: 1.0,
            provenance: 0.0,
        },
        p_directed: 0.1,
        tags: vec![],
        references: vec![],
        attachments: vec![],
        sensitive: Default::default(),
    }
}

fn edit_draft(id: Uuid, title: &str) -> PostEditDraft {
    PostEditDraft {
        id,
        title: Some(title.into()),
        description: None,
        content: Some("Body".into()),
        attachments: vec![],
        sensitive: Default::default(),
        p_directed: 0.0,
    }
}

/// One actor's opinion of Alice.
struct Opinion {
    alice: Uuid,
    author: Uuid,
    author_key: ActorKey,
    staged: Uuid,
}

impl Opinion {
    /// The opinion of `alice` by a new actor `handle`, staged, signed and
    /// relayed, not landed.
    async fn relayed(rig: &ServiceRig, handle: &str, alice: Uuid) -> Self {
        let (author, author_key) = rig.funded_actor(handle).await;
        let prepared = stance::prepare_stance(
            &rig.pool,
            &rig.boundary,
            STAGING,
            author,
            &TargetRef::Node(alice),
            PICK.0,
            PICK.1,
        )
        .await
        .expect("prepares the opinion");
        rig.sign_and_relay(prepared.id, &author_key).await;
        Self {
            alice,
            author,
            author_key,
            staged: prepared.id,
        }
    }

    /// The author's standing toward Alice with their acts in flight
    /// counted: the sums and the record count.
    async fn standing(&self, pool: &PgPool) -> (f64, f64, u32) {
        let target = stance::resolve_target(pool, &TargetRef::Node(self.alice))
            .await
            .expect("resolves alice");
        let read = standing(
            pool,
            &self.author_key.address(),
            Family::Opinion,
            &target.node.to_string(),
            BundleView::IncludingPending,
        )
        .await
        .expect("reads the standing");
        (read.sum.p_d, read.sum.p_i, read.sum.records)
    }

    /// The pairs of the walk-back the author would sign now.
    async fn walk_back(&self, rig: &ServiceRig) -> Vec<(f64, f64)> {
        stance::prepare_severance(
            &rig.pool,
            &rig.boundary,
            STAGING,
            self.author,
            &TargetRef::Node(self.alice),
        )
        .await
        .expect("prepares the walk-back")
        .iter()
        .map(|p| (p.proposal.body.p_d, p.proposal.body.p_i))
        .collect()
    }
}

async fn state_of(pool: &PgPool, id: Uuid) -> String {
    sqlx::query_scalar("SELECT state FROM staged_writes WHERE id = $1")
        .bind(id)
        .fetch_one(pool)
        .await
        .expect("reads the state")
}

/// What a reader and an author find of one epoch's acts.
#[derive(Debug, PartialEq)]
struct Seen {
    /// The staged states of the opinion, the new post and the edit.
    states: [String; 3],
    /// The opinion's standing, its acts in flight counted.
    standing: (f64, f64, u32),
    /// The pairs a walk-back of the opinion stages.
    walk_back: Vec<(f64, f64)>,
    /// Whether the edited post takes a further edit.
    next_edit_accepted: bool,
    /// Whether the new post's display row carries its landing order.
    new_post_landed: bool,
    /// The edited post's title, and whether its version is still pending.
    edited: (Option<String>, bool),
}

/// An epoch holding an opinion, a new post and an edit is in the mirror
/// while its staged writes still read `relaying`: what a pass stopped
/// between the two leaves behind. The next pass finds no new epoch and
/// runs no stranded check, and still lands all three.
///
/// A write whose act the mirror holds is marked landed and promoted by the next pass, even one that ingests no epoch.
/// ´claim:ingest:a-pass-lands-the-writes-an-earlier-one-stranded´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pass_lands_the_writes_an_earlier_pass_stranded(pool: PgPool) {
    let rig = ServiceRig::new(pool);
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let old = content::prepare_post(&rig.pool, &rig.boundary, STAGING, alice, post_draft("Old"))
        .await
        .expect("prepares the first post");
    rig.sign_and_relay(old.writes[0].id, &alice_key).await;
    rig.close_and_ingest().await;

    let opinion = Opinion::relayed(&rig, "bob", alice).await;
    let new = content::prepare_post(&rig.pool, &rig.boundary, STAGING, alice, post_draft("New"))
        .await
        .expect("prepares the new post");
    rig.sign_and_relay(new.writes[0].id, &alice_key).await;
    let edit = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        edit_draft(old.node, "Edited"),
    )
    .await
    .expect("prepares the edit");
    rig.sign_and_relay(edit.writes[0].id, &alice_key).await;
    assert_eq!(rig.close_and_strand().await.len(), 3);

    let outcome = ingest::ingest_pass(
        &rig.boundary,
        &rig.pool,
        GC,
        StrandedChecks::WithEpochs,
        &mut FloorRepair::default(),
    )
    .await
    .expect("the next pass runs");
    assert_eq!(outcome.epochs, 0, "nothing new was published");
    assert!(!outcome.stranded_checked);

    let new_post = content_store::post(&rig.pool, new.node)
        .await
        .expect("reads")
        .expect("the new post");
    let edited = content_store::post(&rig.pool, old.node)
        .await
        .expect("reads")
        .expect("the edited post");
    let seen = Seen {
        states: [
            state_of(&rig.pool, opinion.staged).await,
            state_of(&rig.pool, new.writes[0].id).await,
            state_of(&rig.pool, edit.writes[0].id).await,
        ],
        standing: opinion.standing(&rig.pool).await,
        walk_back: opinion.walk_back(&rig).await,
        next_edit_accepted: content::prepare_post_edit(
            &rig.pool,
            &rig.boundary,
            STAGING,
            alice,
            edit_draft(old.node, "Edited again"),
        )
        .await
        .is_ok(),
        new_post_landed: new_post.order.is_some() && !new_post.version_pending,
        edited: (edited.title, edited.version_pending),
    };
    assert_eq!(
        seen,
        Seen {
            states: ["landed", "landed", "landed"].map(String::from),
            standing: (PICK.0, PICK.1, 1),
            walk_back: vec![(-PICK.0, -PICK.1)],
            next_edit_accepted: true,
            new_post_landed: true,
            edited: (Some("Edited".into()), false),
        }
    );
}

/// The mirror governs a stranded write the GC has expired as it governs
/// one still in flight.
///
/// An expired write whose act the mirror holds is marked landed by the next pass.
/// ´claim:ingest:a-pass-lands-a-stranded-write-already-expired´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pass_lands_a_stranded_write_already_expired(pool: PgPool) {
    let rig = ServiceRig::new(pool);
    let (alice, _) = rig.funded_actor("alice").await;
    let opinion = Opinion::relayed(&rig, "bob", alice).await;
    assert_eq!(rig.close_and_strand().await, vec![opinion.staged]);
    postgres_store::staged::expire_one(&rig.pool, opinion.staged, 1)
        .await
        .expect("expires");

    let outcome = ingest::ingest_pending(&rig.boundary, &rig.pool, GC)
        .await
        .expect("the next pass runs");
    assert_eq!(state_of(&rig.pool, opinion.staged).await, "landed");
    assert_eq!(
        outcome.promoted.iter().map(|w| w.id).collect::<Vec<_>>(),
        vec![opinion.staged],
        "the pass hands the write to its promotions"
    );
}

/// How far the mirror got, and what a reader finds of the opinion.
#[derive(Debug, PartialEq)]
struct Progress {
    cursor: i64,
    records: i64,
    state: String,
    standing: (f64, f64, u32),
}

impl Progress {
    async fn read(pool: &PgPool, opinion: &Opinion) -> Self {
        Self {
            cursor: mirror::last_ingested_epoch(pool).await.expect("cursor"),
            records: sqlx::query_scalar("SELECT COUNT(*) FROM mirror_records")
                .fetch_one(pool)
                .await
                .expect("counts"),
            state: state_of(pool, opinion.staged).await,
            standing: opinion.standing(pool).await,
        }
    }
}

/// The landed mark is refused by the database once. The epoch it belongs
/// to is then not in the mirror either, so no reader counts the act twice
/// and the next pass ingests the epoch whole.
///
/// A landed mark that fails takes its epoch's mirror write and cursor move back with it.
/// ´claim:ingest:the-mirror-and-the-landed-mark-commit-together´
#[sqlx::test(migrations = "../../migrations")]
async fn a_landed_mark_that_fails_leaves_its_epoch_unmirrored(pool: PgPool) {
    let rig = ServiceRig::new(pool);
    let (alice, _) = rig.funded_actor("alice").await;
    let opinion = Opinion::relayed(&rig, "bob", alice).await;
    let before = Progress::read(&rig.pool, &opinion).await;
    assert_eq!(before.standing, (PICK.0, PICK.1, 1));
    sqlx::query(
        "CREATE FUNCTION refuse_landed() RETURNS trigger LANGUAGE plpgsql AS
         $$ BEGIN RAISE EXCEPTION 'the landed mark is refused'; END $$",
    )
    .execute(&rig.pool)
    .await
    .expect("creates the function");
    sqlx::query(
        "CREATE TRIGGER refuse_landed BEFORE UPDATE ON staged_writes
         FOR EACH ROW WHEN (NEW.state = 'landed') EXECUTE FUNCTION refuse_landed()",
    )
    .execute(&rig.pool)
    .await
    .expect("creates the trigger");

    rig.standin.close_epoch().await.expect("closes");
    ingest::ingest_pending(&rig.boundary, &rig.pool, GC)
        .await
        .expect_err("the pass fails on the refused mark");
    assert_eq!(Progress::read(&rig.pool, &opinion).await, before);

    sqlx::query("DROP TRIGGER refuse_landed ON staged_writes")
        .execute(&rig.pool)
        .await
        .expect("drops the trigger");
    let outcome = ingest::ingest_pending(&rig.boundary, &rig.pool, GC)
        .await
        .expect("the next pass runs");
    assert_eq!(outcome.epochs, 1, "the epoch is ingested whole");
    assert_eq!(
        Progress::read(&rig.pool, &opinion).await,
        Progress {
            cursor: before.cursor + 1,
            records: before.records + 1,
            state: "landed".into(),
            standing: (PICK.0, PICK.1, 1),
        }
    );
}

/// Each write the ingestion makes after the landed mark is refused by the
/// database in turn: a record, a leg, the epoch and, last of all, the
/// cursor. The mark goes back with every one of them, so no write reads
/// landed while its record is missing.
///
/// A write of the epoch that fails after the landed mark takes the mark back with it.
/// ´claim:ingest:a-failed-mirror-write-takes-the-landed-mark-back´
#[sqlx::test(migrations = "../../migrations")]
async fn a_mirror_write_that_fails_leaves_its_writes_unmarked(pool: PgPool) {
    let rig = ServiceRig::new(pool);
    let (alice, _) = rig.funded_actor("alice").await;
    let opinion = Opinion::relayed(&rig, "bob", alice).await;
    let before = Progress::read(&rig.pool, &opinion).await;
    sqlx::query(
        "CREATE FUNCTION refuse_write() RETURNS trigger LANGUAGE plpgsql AS
         $$ BEGIN RAISE EXCEPTION 'the write is refused'; END $$",
    )
    .execute(&rig.pool)
    .await
    .expect("creates the function");
    rig.standin.close_epoch().await.expect("closes");

    for (write, table) in [
        ("INSERT", "mirror_records"),
        ("INSERT", "mirror_record_legs"),
        ("INSERT", "mirror_epochs"),
        ("UPDATE", "mirror_epoch_cursor"),
    ] {
        sqlx::query(&format!(
            "CREATE TRIGGER refuse_write BEFORE {write} ON {table}
             FOR EACH ROW EXECUTE FUNCTION refuse_write()"
        ))
        .execute(&rig.pool)
        .await
        .expect("creates the trigger");
        ingest::ingest_pending(&rig.boundary, &rig.pool, GC)
            .await
            .expect_err("the pass fails on the refused write");
        assert_eq!(
            Progress::read(&rig.pool, &opinion).await,
            before,
            "after a refused write to {table}"
        );
        sqlx::query(&format!("DROP TRIGGER refuse_write ON {table}"))
            .execute(&rig.pool)
            .await
            .expect("drops the trigger");
    }

    let outcome = ingest::ingest_pending(&rig.boundary, &rig.pool, GC)
        .await
        .expect("the next pass runs");
    assert_eq!(outcome.epochs, 1, "the epoch is ingested whole");
    assert_eq!(state_of(&rig.pool, opinion.staged).await, "landed");
    assert_eq!(opinion.standing(&rig.pool).await, (PICK.0, PICK.1, 1));
}

/// The key the test's triggers wait on.
const GATE: i64 = 12;

/// Waits until a session of this database waits for an advisory lock.
async fn until_the_pass_waits(pool: &PgPool) {
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        let waiting: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM pg_locks l
                            JOIN pg_database d ON d.oid = l.database
                            WHERE d.datname = current_database()
                              AND l.locktype = 'advisory' AND NOT l.granted)",
        )
        .fetch_one(pool)
        .await
        .expect("reads pg_locks");
        if waiting {
            return;
        }
        assert!(
            Instant::now() < deadline,
            "the pass never reached the held write"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// What a reader finds while a pass stands at one of its writes.
#[derive(Debug, PartialEq)]
struct Held {
    standing: (f64, f64, u32),
    /// Whether the pass has written mirror records it has not committed,
    /// read from the lock its insert holds on the table.
    records_written: bool,
}

/// Closes the epoch and runs a pass that stops at its update of a `table`
/// row matching `updated_row`, until the opinion was read from another
/// connection. Returns that read.
async fn read_while_held(
    rig: &ServiceRig,
    opinion: &Opinion,
    table: &str,
    updated_row: &str,
) -> Held {
    sqlx::query(&format!(
        "CREATE TRIGGER hold_write BEFORE UPDATE ON {table}
         FOR EACH ROW WHEN ({updated_row}) EXECUTE FUNCTION hold_write({GATE})"
    ))
    .execute(&rig.pool)
    .await
    .expect("creates the trigger");
    rig.standin.close_epoch().await.expect("closes");

    let mut gate = rig.pool.begin().await.expect("gate");
    sqlx::query("SELECT pg_advisory_xact_lock($1)")
        .bind(GATE)
        .execute(&mut *gate)
        .await
        .expect("holds the gate");
    let (outcome, held) = tokio::join!(
        ingest::ingest_pending(&rig.boundary, &rig.pool, GC),
        async {
            until_the_pass_waits(&rig.pool).await;
            let held = Held {
                standing: opinion.standing(&rig.pool).await,
                records_written: sqlx::query_scalar(
                    "SELECT EXISTS (SELECT 1 FROM pg_locks l
                                    JOIN pg_database d ON d.oid = l.database
                                    WHERE d.datname = current_database()
                                      AND l.relation = 'mirror_records'::regclass
                                      AND l.mode = 'RowExclusiveLock' AND l.granted)",
                )
                .fetch_one(&rig.pool)
                .await
                .expect("reads pg_locks"),
            };
            gate.rollback().await.expect("releases the gate");
            held
        }
    );
    assert_eq!(outcome.expect("the pass runs").epochs, 1);
    sqlx::query(&format!("DROP TRIGGER hold_write ON {table}"))
        .execute(&rig.pool)
        .await
        .expect("drops the trigger");
    held
}

/// Two passes are each held at one write while the standing is read from
/// another connection: at the landed mark, and at the cursor move, the
/// last write, when the mark and the epoch's records are written and not
/// committed. A mark committed ahead of the records would count the act
/// nowhere at the second; one committed behind them would count it twice
/// at the first.
///
/// A reader beside a pass standing at the landed mark or at the cursor move counts each act once.
/// ´claim:ingest:no-read-counts-an-act-twice-while-its-epoch-lands´
#[sqlx::test(migrations = "../../migrations")]
async fn a_read_while_the_epoch_lands_counts_the_act_once(pool: PgPool) {
    let rig = ServiceRig::new(pool);
    let (alice, _) = rig.funded_actor("alice").await;
    sqlx::query(
        "CREATE FUNCTION hold_write() RETURNS trigger LANGUAGE plpgsql AS
         $$ BEGIN PERFORM pg_advisory_xact_lock(TG_ARGV[0]::bigint); RETURN NEW; END $$",
    )
    .execute(&rig.pool)
    .await
    .expect("creates the function");

    let by_bob = Opinion::relayed(&rig, "bob", alice).await;
    let at_the_mark =
        read_while_held(&rig, &by_bob, "staged_writes", "NEW.state = 'landed'").await;
    assert_eq!(
        at_the_mark,
        Held {
            standing: (PICK.0, PICK.1, 1),
            records_written: false,
        }
    );
    assert_eq!(state_of(&rig.pool, by_bob.staged).await, "landed");
    assert_eq!(by_bob.standing(&rig.pool).await, (PICK.0, PICK.1, 1));

    let by_carol = Opinion::relayed(&rig, "carol", alice).await;
    let at_the_cursor = read_while_held(&rig, &by_carol, "mirror_epoch_cursor", "TRUE").await;
    assert_eq!(
        at_the_cursor,
        Held {
            standing: (PICK.0, PICK.1, 1),
            records_written: true,
        }
    );
    assert_eq!(state_of(&rig.pool, by_carol.staged).await, "landed");
    assert_eq!(by_carol.standing(&rig.pool).await, (PICK.0, PICK.1, 1));
}
