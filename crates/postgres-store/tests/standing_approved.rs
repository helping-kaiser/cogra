//! Which of an author's staged picks their standing counts: the ones that
//! are approved, and the ones carried with an application.
//!
//! Every read that answers "what does this author stand at" is asked the
//! same question side by side: the single read, the batched read, the
//! walk-back's netting read and the held-topics list with its count.

use common::l1::Family;
use common::l1::census::LegRole;
use common::l1::fold::Standing;
use common::l1::handshake::{
    ActApproval, EpochPackage, PublishedLeg, PublishedRecord, SealAttestation,
};
use common::l1::identifier::{ActId, NodeId};
use postgres_store::stance::{self, BundleView, StandingKey};
use postgres_store::{mirror, staged};
use sqlx::PgPool;
use uuid::Uuid;

const AUTHOR: &str = "ada";

/// What a staged row records about how far its write has come.
#[derive(Debug, Clone, Copy)]
struct Progress {
    state: &'static str,
    pre_signed: bool,
    carried: bool,
    sends_open: i32,
    approved: bool,
}

const PREPARED: Progress = Progress {
    state: "awaiting_pre_sign",
    pre_signed: false,
    carried: false,
    sends_open: 0,
    approved: false,
};
const SEAL_FAILED: Progress = Progress {
    pre_signed: true,
    ..PREPARED
};
const SEALING: Progress = Progress {
    state: "sealing",
    ..SEAL_FAILED
};
const SEALED: Progress = Progress {
    state: "awaiting_approval",
    ..SEAL_FAILED
};
const UNCONFIRMED: Progress = Progress {
    sends_open: 1,
    ..SEALED
};
const APPROVED: Progress = Progress {
    state: "relaying",
    approved: true,
    ..SEALED
};
const EXPIRED: Progress = Progress {
    state: "expired",
    ..SEALED
};
const APPROVED_THEN_EXPIRED: Progress = Progress {
    state: "expired",
    ..APPROVED
};
const CARRIED: Progress = Progress {
    state: "carried",
    carried: true,
    ..PREPARED
};
const CARRIED_RELEASED: Progress = Progress {
    carried: true,
    ..PREPARED
};
const CARRIED_SEALED: Progress = Progress {
    carried: true,
    ..SEALED
};

fn act_id(seq: i64, family: Family) -> ActId {
    ActId::new(AUTHOR, u64::try_from(seq).expect("positive"), family).expect("valid act id")
}

/// Stages one record by ada toward `target`, as far along as `progress`
/// says.
async fn stage(
    pool: &PgPool,
    seq: i64,
    (family, target): (Family, &str),
    (p_d, p_i): (f64, f64),
    progress: Progress,
) -> Uuid {
    let actor_id: Uuid =
        sqlx::query_scalar("INSERT INTO actors (kind, handle) VALUES ('user', $1) RETURNING id")
            .bind(format!("{AUTHOR}-{seq}"))
            .fetch_one(pool)
            .await
            .expect("actor insert");
    let id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO staged_writes
             (id, actor_id, act_id, author, seq, family, middle, target,
              p_d, p_i, payload, prepared_epoch, state, content_commitment,
              pre_signed_at, carried, approval_sends_open, approved_at)
         VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9, ''::bytea, 0, $10, '\\x01',
                 CASE WHEN $11 THEN NOW() END, $12, $13, CASE WHEN $14 THEN NOW() END)",
    )
    .bind(id)
    .bind(actor_id)
    .bind(act_id(seq, family).to_string())
    .bind(AUTHOR)
    .bind(seq)
    .bind(family.as_str())
    .bind(target)
    .bind(p_d)
    .bind(p_i)
    .bind(progress.state)
    .bind(progress.pre_signed)
    .bind(progress.carried)
    .bind(progress.sends_open)
    .bind(progress.approved)
    .execute(pool)
    .await
    .expect("stages");
    id
}

/// Lands one Opinion by ada toward `person`'s Profile as its own epoch,
/// and promotes the staged row it came from, if there is one.
async fn land(pool: &PgPool, epoch: i64, seq: i64, person: &str, (p_d, p_i): (f64, f64)) {
    let act_id = act_id(seq, Family::Opinion);
    let record = PublishedRecord {
        attestation: SealAttestation::default(),
        approval: ActApproval::unverified(&act_id),
        act_id,
        author: AUTHOR.to_string(),
        family: Family::Opinion,
        epoch,
        act_time: epoch,
        position: 1,
        payload_witness: vec![0; 32],
        legs: vec![PublishedLeg {
            role: LegRole::Binary,
            source: NodeId::Addr(AUTHOR.to_string()),
            target: NodeId::Prof(person.to_string()),
            p_d,
            p_i,
            tau: 0.0,
        }],
    };
    mirror::ingest_epoch(
        pool,
        &EpochPackage {
            epoch,
            asserted_at: chrono::Utc::now(),
            records: vec![record],
            closure: Default::default(),
        },
    )
    .await
    .expect("ingests");
    staged::promote_landed(pool, epoch).await.expect("promotes");
}

/// The author's own standing toward `person`, as the single read, the
/// batched read and the walk-back's read each answer it. The three must
/// agree; the act ids are the pending records the walk-back would net.
async fn standing(pool: &PgPool, person: &str) -> (Standing, Vec<String>) {
    let target = format!("prof:{person}");
    let single = stance::standing(
        pool,
        AUTHOR,
        Family::Opinion,
        &target,
        BundleView::IncludingPending,
    )
    .await
    .expect("single read");
    let key = StandingKey {
        author_atom: AUTHOR.to_string(),
        family: Family::Opinion,
        target: target.clone(),
        view: BundleView::IncludingPending,
    };
    let batched = stance::standings(pool, std::slice::from_ref(&key))
        .await
        .expect("batched read");
    assert_eq!(batched[&key], single, "{person}: the batched read differs");
    let netted = stance::netted_standing(pool, AUTHOR, Family::Opinion, &target)
        .await
        .expect("walk-back read");
    assert_eq!(
        netted.standing, single,
        "{person}: the walk-back's read differs"
    );
    (single, netted.in_flight)
}

/// `(p_d, p_i, records)` of [`standing`].
async fn sums(pool: &PgPool, person: &str) -> (f64, f64, u32) {
    let sum = standing(pool, person).await.0.sum;
    (sum.p_d, sum.p_i, sum.records)
}

/// Each way a staged pick can stand, toward a person of its own: a pick
/// counts from its approval, and one carried with an application from its
/// staging. A pre-commitment alone counts nothing, whether its seal
/// failed, is on its way or came back.
///
/// A pending pick counts in its author's standing once it is approved, or from staging when carried, and never on its pre-commitment alone.
/// ´claim:stance:a-pending-pick-counts-once-approved´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pending_pick_counts_once_it_is_approved(pool: PgPool) {
    let counted = (0.4, 0.2, 1);
    let nothing = (0.0, 0.0, 0);
    let cases = [
        ("prepared", PREPARED, nothing),
        ("sealfailed", SEAL_FAILED, nothing),
        ("sealing", SEALING, nothing),
        ("sealed", SEALED, nothing),
        ("unconfirmed", UNCONFIRMED, counted),
        ("approved", APPROVED, counted),
        ("expired", EXPIRED, nothing),
        ("approvedexpired", APPROVED_THEN_EXPIRED, nothing),
        ("carried", CARRIED, counted),
        ("carriedreleased", CARRIED_RELEASED, counted),
        ("carriedsealed", CARRIED_SEALED, counted),
    ];
    let mut read = Vec::new();
    let mut wanted = Vec::new();
    for (seq, (person, progress, expected)) in (1..).zip(cases) {
        let target = format!("prof:{person}");
        stage(&pool, seq, (Family::Opinion, &target), (0.4, 0.2), progress).await;
        read.push((person, sums(&pool, person).await));
        wanted.push((person, expected));
    }
    assert_eq!(read, wanted);
}

/// One pick through its whole signing, by the server's own transitions:
/// sealed, sent, refused, sent again, accepted, landed. A refused approval
/// leaves the staged row alive and the standing without the pick; the
/// landed record is counted once although its staged row stays behind.
///
/// A pick whose approval was refused is not in its author's standing though its staged row lives, and a landed one counts once.
/// ´claim:stance:a-refused-approval-leaves-the-standing-without-the-pick´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pick_whose_approval_was_refused_is_not_counted(pool: PgPool) {
    let bob = (Family::Opinion, "prof:bob");
    let id = stage(&pool, 1, bob, (0.4, 0.2), SEALED).await;
    staged::mark_approval_sent(&pool, id, b"witness", 2)
        .await
        .expect("sends");
    staged::approval_refused(&pool, id).await.expect("refused");
    let state: String = sqlx::query_scalar("SELECT state FROM staged_writes WHERE id = $1")
        .bind(id)
        .fetch_one(&pool)
        .await
        .expect("the row lives");
    assert_eq!(state, "awaiting_approval");
    assert_eq!(sums(&pool, "bob").await, (0.0, 0.0, 0), "refused");

    staged::mark_approval_sent(&pool, id, b"witness", 2)
        .await
        .expect("sends again");
    staged::record_relaying(&pool, id).await.expect("accepted");
    assert_eq!(sums(&pool, "bob").await, (0.4, 0.2, 1), "approved");

    land(&pool, 1, 1, "bob", (0.4, 0.2)).await;
    assert_eq!(sums(&pool, "bob").await, (0.4, 0.2, 1), "landed, once");
    assert!(standing(&pool, "bob").await.1.is_empty(), "nothing pending");
}

/// Two pending picks toward one person, the older approved and the newer
/// only pre-committed: the standing is the approved one's alone, its
/// newest record is that one, and a walk-back nets that one alone.
///
/// Of two pending picks on one target only the approved one is in the standing, the newest-record reading and the walk-back's batch.
/// ´claim:stance:only-the-approved-of-two-pending-picks-counts´
#[sqlx::test(migrations = "../../migrations")]
async fn only_the_approved_of_two_pending_picks_counts(pool: PgPool) {
    let bob = (Family::Opinion, "prof:bob");
    stage(&pool, 1, bob, (0.4, 0.2), APPROVED).await;
    stage(&pool, 2, bob, (0.0, 0.0), SEALED).await;
    let (read, in_flight) = standing(&pool, "bob").await;
    assert_eq!(
        (read.sum.p_d, read.sum.p_i, read.sum.records),
        (0.4, 0.2, 1)
    );
    assert!(
        read.newest_says_something,
        "the approved pick is the newest"
    );
    assert_eq!(in_flight, [act_id(1, Family::Opinion).to_string()]);
}

/// A walk-back's own counter-record follows the rule of any pick: the
/// opinion stands until the walk-back is approved, and reads severed from
/// then on.
///
/// A walk-back takes the opinion out of the standing at its approval, not at its pre-commitment.
/// ´claim:stance:a-walk-back-counts-at-its-approval´
#[sqlx::test(migrations = "../../migrations")]
async fn a_walk_back_counts_at_its_approval(pool: PgPool) {
    land(&pool, 1, 1, "bob", (0.5, 0.5)).await;
    land(&pool, 2, 2, "cy", (0.5, 0.5)).await;
    let walk_back = (-0.5, -0.5);
    let bob = (Family::Opinion, "prof:bob");
    let cy = (Family::Opinion, "prof:cy");
    stage(&pool, 3, bob, walk_back, SEALED).await;
    stage(&pool, 4, cy, walk_back, APPROVED).await;

    let (cy, _) = standing(&pool, "cy").await;
    assert!(cy.is_severed(), "approved");
    let (bob, in_flight) = standing(&pool, "bob").await;
    assert_eq!((bob.sum.p_d, bob.sum.p_i, bob.sum.records), (0.5, 0.5, 1));
    assert!(!bob.is_severed(), "not approved");
    assert_eq!(bob.severance_cost(), 1, "still there to walk back");
    assert!(in_flight.is_empty());
}

/// The held-topics list and its count are the same standing taken over
/// every Type: a follow is held from its approval, or from staging when
/// carried, and leaves at its walk-back's approval.
///
/// A follow joins the held topics, and a walked-back one leaves them, at the approval; a carried follow is held from staging.
/// ´claim:topics:a-follow-is-held-from-its-approval´
#[sqlx::test(migrations = "../../migrations")]
async fn a_follow_is_held_from_its_approval(pool: PgPool) {
    let rows = [
        ("sealed", (0.4, 0.4), SEALED),
        ("approved", (0.3, 0.3), APPROVED),
        ("carried", (0.2, 0.2), CARRIED),
        ("kept", (0.1, 0.1), APPROVED),
        ("kept", (-0.1, -0.1), SEALED),
        ("left", (0.5, 0.5), APPROVED),
        ("left", (-0.5, -0.5), APPROVED),
    ];
    for (seq, (topic, pair, progress)) in (1..).zip(rows) {
        let target = format!("name:{topic}");
        stage(&pool, seq, (Family::Affinity, &target), pair, progress).await;
    }
    let view = BundleView::IncludingPending;
    let held = stance::held_topics(&pool, AUTHOR, view, None, false, 10)
        .await
        .expect("held");
    let read: Vec<(&str, f64, u32, bool)> = held
        .iter()
        .map(|t| (t.name.as_str(), t.sum.p_d, t.sum.records, t.pending))
        .collect();
    let count = stance::count_held_topics(&pool, AUTHOR, view)
        .await
        .expect("counts");
    assert_eq!(
        (read, count),
        (
            vec![
                ("approved", 0.3, 1, true),
                ("carried", 0.2, 1, true),
                ("kept", 0.1, 1, true),
            ],
            3
        )
    );
}
