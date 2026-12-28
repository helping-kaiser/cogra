//! The two counts of an author's staged picks, side by side. What is
//! SHOWN, their standing, counts the approved ones and the ones carried
//! with an application: the single read, the batched read, the held-topics
//! list with its count, the end of the borrowed view and the vouch-back's
//! answer. What DECIDES an act counts them from the first signature: the
//! read a walk-back nets and is refused by.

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

/// The author's shown standing toward `person`, as the single read and the
/// batched read each answer it. The two must agree, and the batch's other
/// count must be the walk-back's own read.
async fn standing(pool: &PgPool, person: &str) -> Standing {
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
    assert_eq!(
        batched[&key].shown, single,
        "{person}: the batched read differs"
    );
    assert_eq!(
        batched[&key].netted,
        deciding(pool, person).await.0,
        "{person}: the batch's count for a walk-back differs"
    );
    single
}

/// What a walk-back toward `person` would net: the standing it is sized and
/// refused by, and the act ids of the pending records in it.
async fn deciding(pool: &PgPool, person: &str) -> (Standing, Vec<String>) {
    let target = format!("prof:{person}");
    let netted = stance::netted_standing(pool, AUTHOR, Family::Opinion, &target)
        .await
        .expect("walk-back read");
    (netted.standing, netted.in_flight)
}

fn sums_of(standing: Standing) -> (f64, f64, u32) {
    let sum = standing.sum;
    (sum.p_d, sum.p_i, sum.records)
}

/// `(p_d, p_i, records)` of [`standing`].
async fn sums(pool: &PgPool, person: &str) -> (f64, f64, u32) {
    sums_of(standing(pool, person).await)
}

/// Each way a staged pick can stand, toward a person of its own: a pick
/// counts from its approval, and one carried with an application from its
/// staging. A pre-commitment alone counts nothing, whether its seal
/// failed, is on its way or came back. An approval sent and not answered
/// counts. What a walk-back nets counts every one of them from the first
/// signature. Each case: the person, how far their pick has come, what is
/// shown, what decides.
///
/// A pending pick counts in its author's standing once it is approved, or from staging when carried, and never on its pre-commitment alone.
/// ´claim:stance:a-pending-pick-counts-once-approved´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pending_pick_counts_once_it_is_approved(pool: PgPool) {
    let counted = (0.4, 0.2, 1);
    let nothing = (0.0, 0.0, 0);
    let cases = [
        ("prepared", PREPARED, nothing, nothing),
        ("sealfailed", SEAL_FAILED, nothing, counted),
        ("sealing", SEALING, nothing, counted),
        ("sealed", SEALED, nothing, counted),
        ("unconfirmed", UNCONFIRMED, counted, counted),
        ("approved", APPROVED, counted, counted),
        ("expired", EXPIRED, nothing, nothing),
        ("approvedexpired", APPROVED_THEN_EXPIRED, nothing, nothing),
        ("carried", CARRIED, counted, counted),
        ("carriedreleased", CARRIED_RELEASED, counted, counted),
        ("carriedsealed", CARRIED_SEALED, counted, counted),
    ];
    let mut read = Vec::new();
    let mut wanted = Vec::new();
    for (seq, (person, progress, shown, decides)) in (1..).zip(cases) {
        let target = format!("prof:{person}");
        stage(&pool, seq, (Family::Opinion, &target), (0.4, 0.2), progress).await;
        let netted = sums_of(deciding(&pool, person).await.0);
        read.push((person, sums(&pool, person).await, netted));
        wanted.push((person, shown, decides));
    }
    assert_eq!(read, wanted);
}

/// One pick through its whole signing, by the server's own transitions:
/// sealed, sent, refused, sent again, accepted, landed. A refused approval
/// leaves the staged row alive and the standing without the pick, though a
/// walk-back still nets it, since its approval can still be taken; the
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
    assert_eq!(
        sums_of(deciding(&pool, "bob").await.0),
        (0.4, 0.2, 1),
        "refused, and still one to take back"
    );

    staged::mark_approval_sent(&pool, id, b"witness", 2)
        .await
        .expect("sends again");
    staged::record_relaying(&pool, id).await.expect("accepted");
    assert_eq!(sums(&pool, "bob").await, (0.4, 0.2, 1), "approved");

    land(&pool, 1, 1, "bob", (0.4, 0.2)).await;
    assert_eq!(sums(&pool, "bob").await, (0.4, 0.2, 1), "landed, once");
    let (netted, in_flight) = deciding(&pool, "bob").await;
    assert_eq!(sums_of(netted), (0.4, 0.2, 1), "landed, once");
    assert!(in_flight.is_empty(), "nothing pending");
}

/// Two pending picks toward one person, the older approved and the newer
/// only pre-committed: the standing is the approved one's alone and its
/// newest record is that one. A walk-back nets both and waits on both.
///
/// Of two pending picks on one target only the approved one is in the standing and its newest-record reading, while a walk-back nets both.
/// ´claim:stance:only-the-approved-of-two-pending-picks-counts´
#[sqlx::test(migrations = "../../migrations")]
async fn only_the_approved_of_two_pending_picks_counts(pool: PgPool) {
    let bob = (Family::Opinion, "prof:bob");
    stage(&pool, 1, bob, (0.4, 0.2), APPROVED).await;
    stage(&pool, 2, bob, (0.0, 0.0), SEALED).await;
    let read = standing(&pool, "bob").await;
    assert_eq!(sums_of(read), (0.4, 0.2, 1));
    assert!(
        read.newest_says_something,
        "the approved pick is the newest"
    );
    let (netted, in_flight) = deciding(&pool, "bob").await;
    assert_eq!(sums_of(netted), (0.4, 0.2, 2));
    assert!(
        !netted.newest_says_something,
        "the empty sign is the newest"
    );
    assert_eq!(
        in_flight,
        [1, 2].map(|seq| act_id(seq, Family::Opinion).to_string())
    );
}

/// A walk-back's own counter-record follows the rule of any pick: the
/// opinion stands until the walk-back is approved, and reads severed from
/// then on. A second walk-back has nothing left to net from the first
/// one's first signature.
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

    let cy = standing(&pool, "cy").await;
    assert!(cy.is_severed(), "approved");
    let bob = standing(&pool, "bob").await;
    assert_eq!(sums_of(bob), (0.5, 0.5, 1));
    assert!(!bob.is_severed(), "not approved");
    let (netted, in_flight) = deciding(&pool, "bob").await;
    assert!(netted.is_severed(), "already taken back");
    assert_eq!(netted.severance_cost(), 0);
    assert_eq!(in_flight, [act_id(3, Family::Opinion).to_string()]);
}

/// The borrowed view ends, and the vouch-back answers its card, by the
/// shown standing's rule: from the approval, or from staging when carried.
///
/// A first opinion ends the borrowed view and answers the vouch-back from its approval, never on its pre-commitment alone.
/// ´claim:stance:a-first-opinion-is-live-from-its-approval´
#[sqlx::test(migrations = "../../migrations")]
async fn a_first_opinion_is_live_from_its_approval(pool: PgPool) {
    let cases = [
        ("prepared", PREPARED, false),
        ("sealfailed", SEAL_FAILED, false),
        ("sealing", SEALING, false),
        ("sealed", SEALED, false),
        ("unconfirmed", UNCONFIRMED, true),
        ("approved", APPROVED, true),
        ("expired", EXPIRED, false),
        ("approvedexpired", APPROVED_THEN_EXPIRED, false),
        ("carried", CARRIED, true),
        ("carriedreleased", CARRIED_RELEASED, true),
        ("carriedsealed", CARRIED_SEALED, true),
    ];
    let mut read = Vec::new();
    let mut wanted = Vec::new();
    for (seq, (person, progress, live)) in (1..).zip(cases) {
        let target = format!("prof:{person}");
        let id = stage(&pool, seq, (Family::Opinion, &target), (0.4, 0.2), progress).await;
        let actor: Uuid = sqlx::query_scalar("SELECT actor_id FROM staged_writes WHERE id = $1")
            .bind(id)
            .fetch_one(&pool)
            .await
            .expect("the author's row");
        let answered = staged::has_signed_targeting(&pool, actor, Family::Opinion, &target)
            .await
            .expect("vouch-back read");
        let own_view = stance::has_live_opinion_from(&pool, AUTHOR, BundleView::IncludingPending)
            .await
            .expect("borrowed-view read");
        read.push((person, own_view, answered));
        wanted.push((person, live, live));
        sqlx::query("DELETE FROM staged_writes WHERE id = $1")
            .bind(id)
            .execute(&pool)
            .await
            .expect("one case at a time");
    }
    assert_eq!(read, wanted);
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
