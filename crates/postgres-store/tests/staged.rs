//! Staged-write integration tests: sequence allocation under the mirror
//! catch-up, the prepare-until-confirm row lifecycle, promotion, and the
//! two-phase GC (data-model.md "Staged writes").

use common::l1::Family;
use common::l1::census::LegRole;
use common::l1::handshake::{
    ActApproval, EpochPackage, Proposal, PublishedLeg, PublishedRecord, SealAttestation,
    StructuralBody,
};
use common::l1::identifier::{ActId, NodeId};
use common::l1::proposal::{CONTENT_EDITION, DEPENDENCY_EDITION, SealedAct, VerifiedAct};
use postgres_store::mirror;
use postgres_store::staged::{
    self, PreSignedParts, StagedError, StagedState, WithdrawRefusal, Withdrawal,
};
use sqlx::PgPool;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use uuid::Uuid;

mod support;
use support::{actor_at, apply_migrations};

fn proposal(author: &str, seq: u64) -> Proposal {
    Proposal {
        body: StructuralBody {
            author: author.into(),
            seq,
            family: Family::Opinion,
            middle: None,
            target: NodeId::parse("prof:bob").expect("ok"),
            p_d: 0.5,
            p_i: 0.1,
            settlement_ref: None,
            license: None,
            asserted_parents: vec![ActId::parse("act:bob:0:registration").expect("ok")],
        },
        payload: b"staged payload".to_vec(),
        deps: vec![ActId::parse("act:bob:0:registration").expect("ok")],
    }
}

fn pre_parts() -> PreSignedParts {
    pre_parts_with(vec![2; 32])
}

fn pre_parts_with(content_nonce: Vec<u8>) -> PreSignedParts {
    PreSignedParts {
        author_pubkey: vec![1; 32],
        content_nonce,
        dependency_nonce: vec![9; 32],
        pre_signature: vec![3; 64],
    }
}

/// The sealed act the store rebuilds for `p` under [`pre_parts`]: P is
/// formed from the proposal and both nonces, the editions are the
/// handshake's.
fn sealed_act(p: &Proposal) -> SealedAct {
    SealedAct {
        act: VerifiedAct {
            body: p.body.clone(),
            pre_commitment: pre_parts().pre_signed(p).pre_commitment().to_vec(),
            pre_signature: vec![3; 64],
            content_commitment: vec![6; 32],
            dependency_commitment: vec![7; 32],
            content_edition: CONTENT_EDITION,
            dependency_edition: DEPENDENCY_EDITION,
        },
        content_salt: vec![4; 32],
        dependency_salt: vec![5; 32],
        host_seal: vec![8; 64],
    }
}

/// A published record for `author` with the given seq, for mirror-driven
/// branches (catch-up, promotion).
fn published(author: &str, seq: u64, family: Family, epoch: i64, position: i64) -> PublishedRecord {
    PublishedRecord {
        act_id: ActId::new(author, seq, family).expect("ok"),
        attestation: SealAttestation::default(),
        approval: ActApproval::unverified(&ActId::new(author, seq, family).expect("ok")),
        author: author.to_string(),
        family,
        epoch,
        act_time: position + 1,
        position,
        payload_witness: vec![0xAB; 32],
        legs: vec![PublishedLeg {
            role: LegRole::Binary,
            source: NodeId::Addr(author.to_string()),
            target: NodeId::Prof(author.to_string()),
            p_d: 1.0,
            p_i: 1.0,
            tau: 0.0,
        }],
    }
}

async fn stage(pool: &PgPool, actor_id: Uuid, p: &Proposal, prepared_epoch: i64) -> Uuid {
    let id = Uuid::new_v4();
    let mut tx = pool.begin().await.expect("tx");
    staged::insert(&mut tx, id, actor_id, p, prepared_epoch, None)
        .await
        .expect("insert");
    tx.commit().await.expect("commit");
    id
}

/// Sequence values are monotone and per-author, and an act landed outside
/// the prepare path — bootstrap repair, the dev CLI — pushes the counter
/// past its sequence value rather than letting an identifier be reused.
///
/// Sequence allocation is monotone per author and steps past an act that landed outside the prepare path, so no identifier is reissued.
/// ´claim:staged:sequence-allocation-never-reissues-an-identifier´
#[sqlx::test(migrations = "../../migrations")]
async fn seq_allocation_is_monotone_and_catches_up_with_the_mirror(pool: PgPool) {
    let mut conn = pool.acquire().await.expect("conn");
    assert_eq!(
        staged::allocate_seq(&mut conn, "alice").await.expect("s"),
        0
    );
    assert_eq!(
        staged::allocate_seq(&mut conn, "alice").await.expect("s"),
        1
    );
    assert_eq!(staged::allocate_seq(&mut conn, "bob").await.expect("s"), 0);

    mirror::ingest_epoch(
        &pool,
        &EpochPackage {
            epoch: 1,
            asserted_at: chrono::Utc::now(),
            records: vec![published("alice", 7, Family::Registration, 1, 1)],
            closure: Default::default(),
        },
    )
    .await
    .expect("ingest");
    assert_eq!(
        staged::allocate_seq(&mut conn, "alice").await.expect("s"),
        8
    );
    assert_eq!(
        staged::allocate_seq(&mut conn, "alice").await.expect("s"),
        9
    );
}

/// The catch-up reads the sequence out of the record identifier with
/// `split_part`, which is the same decomposition
/// `common::l1::identifier::ActId::parse` performs in Rust. Two things
/// have to hold: the two agree on a real identifier, and a row that is
/// not one is skipped rather than raising — an unguarded `::BIGINT`
/// would fail the allocation, and with it every prepare that author
/// attempts for as long as the row sits in the mirror.
///
/// SQL and Rust read the same sequence out of a record identifier, and a row that is not one is skipped.
/// ´claim:staged:the-sql-and-rust-identifier-decompositions-agree´
#[sqlx::test(migrations = "../../migrations")]
async fn seq_catch_up_agrees_with_the_rust_parser_and_survives_a_stray_row(pool: PgPool) {
    for id in [
        "act:alice:0:registration",
        "act:alice:12:opinion",
        "act:alice:9007199254740993:publish",
    ] {
        let sql: i64 = sqlx::query_scalar("SELECT split_part($1, ':', 3)::BIGINT")
            .bind(id)
            .fetch_one(&pool)
            .await
            .expect("split_part");
        let parsed = ActId::parse(id).expect("parses");
        assert_eq!(sql as u64, parsed.seq, "{id}");
    }

    mirror::ingest_epoch(
        &pool,
        &EpochPackage {
            epoch: 1,
            asserted_at: chrono::Utc::now(),
            records: vec![published("alice", 4, Family::Registration, 1, 1)],
            closure: Default::default(),
        },
    )
    .await
    .expect("ingest");
    sqlx::query(
        "INSERT INTO mirror_records
             (record_id, family, author, epoch, act_time, position,
              payload_marked, payload_witness)
         VALUES ('addr:alice', 'registration', 'alice', 1, 1, 2, FALSE, '\\x00')",
    )
    .execute(&pool)
    .await
    .expect("stray row");

    let mut conn = pool.acquire().await.expect("conn");
    assert_eq!(
        staged::allocate_seq(&mut conn, "alice")
            .await
            .expect("allocates past the stray row"),
        5
    );
}

/// A staged write loads back as what was written, down to the handshake parts nothing has filled yet.
/// ´claim:staged:a-staged-write-round-trips´
#[sqlx::test(migrations = "../../migrations")]
async fn insert_and_load_round_trip_the_proposal(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 3);
    let id = stage(&pool, actor_id, &p, 4).await;

    let w = staged::load(&pool, id).await.expect("loads");
    assert_eq!(w.id, id);
    assert_eq!(w.actor_id, actor_id);
    assert_eq!(w.state, StagedState::AwaitingPreSign);
    assert_eq!(w.proposal, p);
    assert_eq!(w.prepared_epoch, 4);
    assert!(w.pre_signed.is_none());
    assert!(w.sealed.is_none());
    assert!(w.submission().is_none());
    assert!(w.sealed_act().is_none());
}

/// Loading an id the store never staged is not found, and the diagnostic names the id asked for.
/// ´claim:staged:an-unknown-id-loads-as-not-found´
#[sqlx::test(migrations = "../../migrations")]
async fn load_of_unknown_id_is_not_found(pool: PgPool) {
    let missing = Uuid::new_v4();
    assert!(matches!(
        staged::load(&pool, missing).await,
        Err(StagedError::NotFound(id)) if id == missing
    ));
}

/// A staged row changed behind the store's back is refused at load rather than trusted.
/// ´claim:staged:a-row-changed-behind-the-store-is-refused-at-load´
#[sqlx::test(migrations = "../../migrations")]
async fn a_row_edited_out_of_band_loads_as_corrupt(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let id = stage(&pool, actor_id, &proposal("alice", 0), 0).await;
    sqlx::query("UPDATE staged_writes SET family = 'bogus' WHERE id = $1")
        .bind(id)
        .execute(&pool)
        .await
        .expect("corrupt");
    assert!(matches!(
        staged::load(&pool, id).await,
        Err(StagedError::Corrupt(_, _))
    ));
}

/// The handshake walks pre-sign, seal, then approve, storing each leg's
/// parts as it goes and rebuilding the verified act from them. Pre-sign and
/// approve each accept an idempotent retry from the state they lead to.
///
/// The staged handshake walks pre-sign, seal, and approve, and a retry from the state a step leads to is idempotent.
/// ´claim:staged:the-handshake-walks-its-states-and-retries-idempotently´
#[sqlx::test(migrations = "../../migrations")]
async fn the_handshake_lifecycle_advances_through_its_states(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;

    staged::record_pre_signed(&pool, id, &pre_parts())
        .await
        .expect("pre-sign");
    assert_eq!(
        staged::load(&pool, id).await.expect("loads").state,
        StagedState::Sealing
    );
    staged::record_pre_signed(&pool, id, &pre_parts())
        .await
        .expect("pre-sign retry from sealing");
    let w = staged::load(&pool, id).await.expect("loads");
    assert_eq!(w.pre_signed, Some(pre_parts()));
    let submission = w.submission().expect("pre-signed");
    assert_eq!(submission.body, p.body);
    assert_eq!(submission.dependency_nonce, vec![9; 32]);
    assert_eq!(
        submission.content_pre_digest,
        common::l1::proposal::content_pre_digest(&p.body.act_id(), &[2; 32], &p.payload),
        "the content pre-digest is formed from the staged payload and the content nonce"
    );

    let act = sealed_act(&p);
    staged::record_sealed(&pool, id, &act).await.expect("seal");
    let w = staged::load(&pool, id).await.expect("loads");
    assert_eq!(w.state, StagedState::AwaitingApproval);
    assert_eq!(w.sealed_act().expect("act"), act);

    staged::record_relaying(&pool, id).await.expect("relaying");
    staged::record_relaying(&pool, id)
        .await
        .expect("relaying retry");
    assert_eq!(
        staged::load(&pool, id).await.expect("loads").state,
        StagedState::Relaying
    );
}

/// Every transition taken out of turn is refused with the state the row is
/// actually in; an unknown id surfaces NotFound instead. A failed seal is
/// the one way back — it returns the write to awaiting_pre_sign for the
/// device's retry.
///
/// A transition taken out of turn is refused with the state the row is actually in, and a failed seal is the one way back.
/// ´claim:staged:an-out-of-turn-transition-is-refused-with-the-actual-state´
#[sqlx::test(migrations = "../../migrations")]
async fn out_of_order_transitions_are_refused_with_the_actual_state(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;

    assert!(matches!(
        staged::record_sealed(&pool, id, &sealed_act(&p)).await,
        Err(StagedError::WrongState { actual, .. }) if actual == "awaiting_pre_sign"
    ));
    assert!(matches!(
        staged::record_relaying(&pool, id).await,
        Err(StagedError::WrongState { actual, .. }) if actual == "awaiting_pre_sign"
    ));
    assert!(matches!(
        staged::revert_to_pre_sign(&pool, id).await,
        Err(StagedError::WrongState { .. })
    ));
    assert!(matches!(
        staged::record_relaying(&pool, Uuid::new_v4()).await,
        Err(StagedError::NotFound(_))
    ));

    staged::record_pre_signed(&pool, id, &pre_parts())
        .await
        .expect("pre-sign");
    staged::revert_to_pre_sign(&pool, id).await.expect("revert");
    assert_eq!(
        staged::load(&pool, id).await.expect("loads").state,
        StagedState::AwaitingPreSign
    );
}

/// Promotion lands exactly the staged writes whose records arrived in the
/// epoch and leaves the rest where they were. A second pass over the same
/// epoch, as a mirror rebuild runs it, and the repair of missed marks both
/// find nothing left to promote.
///
/// Promotion lands exactly the writes whose records arrived, and a second pass over one epoch promotes nothing further.
/// ´claim:staged:promotion-lands-what-arrived-and-nothing-twice´
#[sqlx::test(migrations = "../../migrations")]
async fn promotion_lands_exactly_the_staged_writes_whose_records_arrive(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let landed = stage(&pool, actor_id, &proposal("alice", 0), 0).await;
    let waiting = stage(&pool, actor_id, &proposal("alice", 1), 0).await;

    let package = EpochPackage {
        epoch: 1,
        asserted_at: chrono::Utc::now(),
        records: vec![published("alice", 0, Family::Opinion, 1, 1)],
        closure: Default::default(),
    };
    let promoted = mirror::ingest_epoch(&pool, &package).await.expect("ingest");

    assert_eq!(promoted.len(), 1);
    assert_eq!(promoted[0].id, landed);
    assert_eq!(promoted[0].actor_id, actor_id);
    assert_eq!(promoted[0].act_id, "act:alice:0:opinion");
    assert_eq!(promoted[0].family, "opinion");
    assert_eq!(
        staged::load(&pool, landed).await.expect("loads").state,
        StagedState::Landed
    );
    assert_eq!(
        staged::load(&pool, waiting).await.expect("loads").state,
        StagedState::AwaitingPreSign
    );

    assert!(staged::promote_mirrored(&pool).await.expect("p").is_empty());
    mirror::reset(&pool).await.expect("reset");
    let again = mirror::ingest_epoch(&pool, &package)
        .await
        .expect("ingests the epoch again");
    assert!(again.is_empty(), "a second pass promotes nothing further");
}

/// The two-phase GC: a write past its bound expires while a fresher one
/// and a landed one are spared, and the expired row stays observable for
/// one more window before it reaps. The payload rides the row until that
/// reap, so a record landing in the window can still be promoted
/// (data-model.md "Staged writes").
///
/// Expiry and the reap are two phases, and the payload rides the row until the reap.
/// ´claim:staged:expiry-and-the-reap-are-two-phases´
#[sqlx::test(migrations = "../../migrations")]
async fn gc_expires_then_reaps_and_spares_landed_writes(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let stale = stage(&pool, actor_id, &proposal("alice", 0), 0).await;
    let fresh = stage(&pool, actor_id, &proposal("alice", 1), 5).await;
    let done = stage(&pool, actor_id, &proposal("alice", 2), 0).await;
    sqlx::query("UPDATE staged_writes SET state = 'landed' WHERE id = $1")
        .bind(done)
        .execute(&pool)
        .await
        .expect("mark landed");

    assert_eq!(staged::expire_due(&pool, 7, 8).await.expect("gc"), 0);
    assert_eq!(staged::expire_due(&pool, 8, 8).await.expect("gc"), 1);
    let w = staged::load(&pool, stale).await.expect("loads");
    assert_eq!(w.state, StagedState::Expired);
    assert!(!w.proposal.payload.is_empty());
    assert_eq!(
        staged::load(&pool, fresh).await.expect("loads").state,
        StagedState::AwaitingPreSign
    );
    assert_eq!(
        staged::load(&pool, done).await.expect("loads").state,
        StagedState::Landed
    );

    assert_eq!(staged::reap_expired(&pool, 8, 8).await.expect("gc"), 0);
    assert_eq!(staged::reap_expired(&pool, 16, 8).await.expect("gc"), 1);
    assert!(matches!(
        staged::load(&pool, stale).await,
        Err(StagedError::NotFound(_))
    ));
}

/// A proposal by `author` at `seq` that declares `dependency` alone.
fn depending_on(author: &str, seq: u64, dependency: ActId) -> Proposal {
    let mut p = proposal(author, seq);
    p.deps = vec![dependency];
    p
}

async fn state_of(pool: &PgPool, id: Uuid) -> StagedState {
    staged::load(pool, id).await.expect("loads").state
}

/// A write declaring a dependency that expired before any approval of it
/// was sent expires in the same pass, whatever its own horizon — the
/// relay never approves an expired write, so neither act can be ordered —
/// and a chain of dependents goes with it, an approved one included.
///
/// A write whose dependency expired unsent expires with it, a chain of dependents together.
/// ´claim:staged:a-write-behind-a-dead-dependency-expires-with-it´
#[sqlx::test(migrations = "../../migrations")]
async fn a_write_whose_dependency_died_unsent_expires_with_it(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let dead = proposal("alice", 0);
    let dead_id = stage(&pool, actor_id, &dead, 0).await;
    let behind = depending_on("alice", 1, dead.body.act_id());
    let behind_id = stage(&pool, actor_id, &behind, 5).await;
    seal(&pool, behind_id, &behind, 31, true).await;
    let chained = depending_on("alice", 2, behind.body.act_id());
    let chained_id = stage(&pool, actor_id, &chained, 5).await;

    assert_eq!(staged::expire_due(&pool, 8, 8).await.expect("gc"), 3);
    assert_eq!(state_of(&pool, dead_id).await, StagedState::Expired);
    assert_eq!(state_of(&pool, behind_id).await, StagedState::Expired);
    assert_eq!(state_of(&pool, chained_id).await, StagedState::Expired);
}

/// A dependency whose approval left may still be ordered, so its expiry
/// takes nothing with it: the dependent keeps its own horizon. The
/// collection never expires such a dependency itself, so the test expires
/// it directly, as an earlier collection would have left it.
///
/// A dependency whose approval was sent cascades nothing when it expires.
/// ´claim:staged:a-dependency-whose-approval-left-cascades-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_dependency_whose_approval_left_cascades_nothing(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let sent = proposal("alice", 0);
    let sent_id = stage(&pool, actor_id, &sent, 0).await;
    seal(&pool, sent_id, &sent, 32, false).await;
    staged::mark_approval_sent(&pool, sent_id, &[0x5A; 64], 2)
        .await
        .expect("marks");
    let behind_id = stage(
        &pool,
        actor_id,
        &depending_on("alice", 1, sent.body.act_id()),
        5,
    )
    .await;

    expire_regardless_of_sends(&pool, sent_id, 8).await;
    staged::expire_due(&pool, 8, 8).await.expect("gc");
    assert_eq!(state_of(&pool, sent_id).await, StagedState::Expired);
    assert_eq!(
        state_of(&pool, behind_id).await,
        StagedState::AwaitingPreSign
    );
}

/// A landed dependency is no dead one: its dependent keeps its horizon.
///
/// A landed dependency cascades nothing.
/// ´claim:staged:a-landed-dependency-cascades-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_landed_dependency_cascades_nothing(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let landed = proposal("alice", 0);
    let landed_id = stage(&pool, actor_id, &landed, 0).await;
    sqlx::query("UPDATE staged_writes SET state = 'landed' WHERE id = $1")
        .bind(landed_id)
        .execute(&pool)
        .await
        .expect("mark landed");
    let behind_id = stage(
        &pool,
        actor_id,
        &depending_on("alice", 1, landed.body.act_id()),
        5,
    )
    .await;

    assert_eq!(staged::expire_due(&pool, 8, 8).await.expect("gc"), 0);
    assert_eq!(
        state_of(&pool, behind_id).await,
        StagedState::AwaitingPreSign
    );
}

/// Drives a staged write through the pre-commitment leg and the seal,
/// and relays its approval when `approved`.
async fn seal(pool: &PgPool, id: Uuid, p: &Proposal, nonce: u8, approved: bool) {
    staged::record_pre_signed(pool, id, &pre_parts_with(vec![nonce; 32]))
        .await
        .expect("pre-signs");
    let mut act = sealed_act(p);
    act.act.pre_commitment = pre_parts_with(vec![nonce; 32])
        .pre_signed(p)
        .pre_commitment()
        .to_vec();
    staged::record_sealed(pool, id, &act).await.expect("seals");
    if approved {
        staged::record_relaying(pool, id).await.expect("relays");
    }
}

/// Expires one write at `epoch` whatever its approval's sends say — the
/// row a collection that ignored them would have left. [`staged::expire_due`]
/// never leaves one; the reap's keeps still serve any such row, so their
/// tests build it here.
async fn expire_regardless_of_sends(pool: &PgPool, id: Uuid, epoch: i64) {
    sqlx::query(
        "UPDATE staged_writes SET state = 'expired', expired_epoch = $2, updated_at = NOW()
         WHERE id = $1 AND state NOT IN ('landed', 'expired', 'carried')",
    )
    .bind(id)
    .bind(epoch)
    .execute(pool)
    .await
    .expect("expires");
}

/// The reap keeps custody of exactly the writes the host may still order:
/// sealed, approved, with bytes. Their content pair moves into carriage and
/// the row stays as the act's structure, out of every handshake reader's
/// reach. A sealed write never approved, and an approved one with an
/// empty payload, are deleted as before, with no carriage row.
///
/// The reap moves a sealed, approved write's content pair into carriage and deletes every other expired write.
/// ´claim:staged:the-reap-keeps-custody-of-an-approved-act´
#[sqlx::test(migrations = "../../migrations")]
async fn the_reap_keeps_custody_of_an_approved_write_and_deletes_the_rest(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let kept_p = proposal("alice", 0);
    let kept = stage(&pool, actor_id, &kept_p, 0).await;
    seal(&pool, kept, &kept_p, 21, true).await;
    let unapproved_p = proposal("alice", 1);
    let unapproved = stage(&pool, actor_id, &unapproved_p, 0).await;
    seal(&pool, unapproved, &unapproved_p, 22, false).await;
    let mut empty_p = proposal("alice", 2);
    empty_p.payload = Vec::new();
    let empty = stage(&pool, actor_id, &empty_p, 0).await;
    seal(&pool, empty, &empty_p, 23, true).await;

    for id in [kept, unapproved, empty] {
        expire_regardless_of_sends(&pool, id, 8).await;
    }
    assert_eq!(staged::reap_expired(&pool, 16, 8).await.expect("gc"), 3);

    let carriage = postgres_store::content::act_payload(&pool, "act:alice:0:opinion")
        .await
        .expect("reads")
        .expect("the approved write's pair is in carriage");
    assert_eq!(carriage.payload.as_deref(), Some(&b"staged payload"[..]));
    assert_eq!(carriage.content_nonce, Some(vec![21; 32]));
    assert_eq!(carriage.content_salt, Some(vec![4; 32]));
    assert!(!carriage.reduced);
    for act in ["act:alice:1:opinion", "act:alice:2:opinion"] {
        assert!(
            postgres_store::content::act_payload(&pool, act)
                .await
                .expect("reads")
                .is_none(),
            "{act} keeps no carriage"
        );
    }

    let rows: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM staged_writes")
        .fetch_one(&pool)
        .await
        .expect("counts");
    assert_eq!(rows, 1, "only the custodied row stays");
    type Bytes = Option<Vec<u8>>;
    let (host_seal, commitment): (Bytes, Bytes) =
        sqlx::query_as("SELECT host_seal, content_commitment FROM staged_writes WHERE id = $1")
            .bind(kept)
            .fetch_one(&pool)
            .await
            .expect("reads");
    assert_eq!(host_seal, None);
    assert_eq!(commitment, Some(vec![6; 32]), "the witness stays");
    assert!(matches!(
        staged::load(&pool, kept).await,
        Err(StagedError::NotFound(_))
    ));
    assert!(
        staged::list_for_actor(&pool, actor_id)
            .await
            .expect("lists")
            .is_empty()
    );
    assert_eq!(
        staged::reap_expired(&pool, 32, 8).await.expect("gc"),
        0,
        "a custodied row is reaped once"
    );
}

/// A record that lands after the reap reads marked, its staged row
/// promotes, and its landing loads the structure and the pair it needs.
///
/// A record landing after the reap of its approved write reads marked and loads its pair from carriage.
/// ´claim:staged:a-landing-past-the-reap-reads-marked-and-whole´
#[sqlx::test(migrations = "../../migrations")]
async fn a_record_landing_after_the_reap_promotes_from_custody(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, true).await;
    expire_regardless_of_sends(&pool, id, 8).await;
    staged::reap_expired(&pool, 16, 8).await.expect("gc");

    let promoted = mirror::ingest_epoch(
        &pool,
        &EpochPackage {
            epoch: 1,
            asserted_at: chrono::Utc::now(),
            records: vec![published("alice", 0, Family::Opinion, 1, 1)],
            closure: Default::default(),
        },
    )
    .await
    .expect("ingest");
    let marked: bool = sqlx::query_scalar(
        "SELECT payload_marked FROM mirror_records WHERE record_id = 'act:alice:0:opinion'",
    )
    .fetch_one(&pool)
    .await
    .expect("reads");
    assert!(marked, "the record reads marked from its first read");

    assert_eq!(promoted.len(), 1);
    assert_eq!(promoted[0].id, id);
    match staged::load_promotable(&pool, id).await.expect("loads") {
        staged::Promotable::Custodied(write) => {
            assert_eq!(write.payload, b"staged payload");
            assert_eq!(write.content_nonce, vec![21; 32]);
            assert_eq!(write.content_salt, vec![4; 32]);
            assert_eq!(write.body.act_id(), p.body.act_id());
            assert_eq!(write.actor_id, actor_id);
            assert!(write.pre_signed_at.is_some(), "the authoring instant stays");
        }
        other => panic!("expected the custodied write, got {other:?}"),
    }
}

/// What a kept row holds of its handshake, read straight off the table:
/// the dependency opening (dependency nonce, dependency salt, dependency
/// commitment), the rest of the pre-commitment leg (author key,
/// pre-signature), the host seal, and whether the GC kept it.
type KeptParts = (
    Option<Vec<u8>>,
    Option<Vec<u8>>,
    Option<Vec<u8>>,
    Option<Vec<u8>>,
    Option<Vec<u8>>,
    Option<Vec<u8>>,
    bool,
);

async fn kept_parts(pool: &PgPool, id: Uuid) -> KeptParts {
    sqlx::query_as(
        "SELECT dependency_nonce, deps_salt, deps_commitment, author_pubkey, pre_signature,
                host_seal, kept_at IS NOT NULL
         FROM staged_writes WHERE id = $1",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .expect("the row stays")
}

/// The opening the [`seal`] helper stores: dependency nonce, dependency
/// salt, dependency commitment, author key and pre-signature, as kept.
fn kept_opening() -> KeptParts {
    (
        Some(vec![9; 32]),
        Some(vec![5; 32]),
        Some(vec![7; 32]),
        Some(vec![1; 32]),
        Some(vec![3; 64]),
        None,
        true,
    )
}

/// The ingested epoch-1 record of `act:alice:<seq>:opinion`, promoted.
async fn land_late(pool: &PgPool, seq: u64) -> Vec<staged::PromotedWrite> {
    mirror::ingest_epoch(
        pool,
        &EpochPackage {
            epoch: 1,
            asserted_at: chrono::Utc::now(),
            records: vec![published("alice", seq, Family::Opinion, 1, 1)],
            closure: Default::default(),
        },
    )
    .await
    .expect("ingest")
}

/// A custodied row keeps the dependency opening an ordering fraud proof
/// reads — the dependency nonce with the dependency salt and commitment —
/// and the pre-commitment leg it belongs to, as a landed row and a
/// redaction-reaped row keep them. Only the host seal leaves with the
/// content pair.
///
/// The row the GC keeps holds the act's dependency opening whole.
/// ´claim:staged:a-kept-row-keeps-the-dependency-opening´
#[sqlx::test(migrations = "../../migrations")]
async fn a_custodied_row_keeps_the_dependency_opening(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, true).await;
    expire_regardless_of_sends(&pool, id, 8).await;
    staged::reap_expired(&pool, 16, 8).await.expect("gc");

    assert_eq!(kept_parts(&pool, id).await, kept_opening());
    let deps: Vec<String> = sqlx::query_scalar("SELECT deps FROM staged_writes WHERE id = $1")
        .bind(id)
        .fetch_one(&pool)
        .await
        .expect("reads");
    assert_eq!(deps, vec!["act:bob:0:registration".to_string()]);
    assert!(
        sqlx::query("UPDATE staged_writes SET deps_salt = NULL WHERE id = $1")
            .bind(id)
            .execute(&pool)
            .await
            .is_err(),
        "a kept row holds its dependency opening whole"
    );
}

/// The crash window of the approval relay: the send was recorded, and no
/// answer was — no `approved_at`, the write still awaiting approval. The
/// reap keeps custody as for an accepted approval, and a record landing
/// afterwards promotes whole.
///
/// An approval sent with no answer recorded keeps custody at the reap, and its late landing promotes whole.
/// ´claim:staged:a-sent-approval-keeps-custody´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approval_sent_with_no_answer_keeps_custody(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, false).await;
    staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2)
        .await
        .expect("marks");
    let (state, approved): (String, bool) =
        sqlx::query_as("SELECT state, approved_at IS NOT NULL FROM staged_writes WHERE id = $1")
            .bind(id)
            .fetch_one(&pool)
            .await
            .expect("reads");
    assert_eq!((state.as_str(), approved), ("awaiting_approval", false));

    expire_regardless_of_sends(&pool, id, 8).await;
    assert_eq!(staged::reap_expired(&pool, 16, 8).await.expect("gc"), 1);
    assert_eq!(kept_parts(&pool, id).await, kept_opening());
    let carriage = postgres_store::content::act_payload(&pool, "act:alice:0:opinion")
        .await
        .expect("reads")
        .expect("the pair is in carriage");
    assert_eq!(carriage.payload.as_deref(), Some(&b"staged payload"[..]));

    let promoted = land_late(&pool, 0).await;
    assert_eq!(promoted.len(), 1);
    assert!(matches!(
        staged::load_promotable(&pool, id).await.expect("loads"),
        staged::Promotable::Custodied(_)
    ));
}

/// A definite refusal takes the send's mark back: nothing is left the
/// host could order, so the reap deletes the write. A second send still
/// open keeps its own mark through the first one's refusal.
///
/// A refused approval send leaves no mark, and the reap deletes the write.
/// ´claim:staged:a-refused-approval-is-deleted-at-the-reap´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_approval_send_is_deleted_at_the_reap(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let refused_p = proposal("alice", 0);
    let refused = stage(&pool, actor_id, &refused_p, 0).await;
    seal(&pool, refused, &refused_p, 21, false).await;
    staged::mark_approval_sent(&pool, refused, &[0x5A; 64], 2)
        .await
        .expect("marks");
    staged::approval_refused(&pool, refused)
        .await
        .expect("settles");
    let twice_p = proposal("alice", 1);
    let twice = stage(&pool, actor_id, &twice_p, 0).await;
    seal(&pool, twice, &twice_p, 22, false).await;
    staged::mark_approval_sent(&pool, twice, &[0x5A; 64], 2)
        .await
        .expect("marks");
    staged::mark_approval_sent(&pool, twice, &[0x5A; 64], 2)
        .await
        .expect("marks");
    staged::approval_refused(&pool, twice)
        .await
        .expect("settles");

    for id in [refused, twice] {
        expire_regardless_of_sends(&pool, id, 8).await;
    }
    assert_eq!(staged::reap_expired(&pool, 16, 8).await.expect("gc"), 2);
    let left: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM staged_writes")
        .fetch_all(&pool)
        .await
        .expect("reads");
    assert_eq!(left, vec![twice], "only the send still open is kept");
    assert!(
        postgres_store::content::act_payload(&pool, "act:alice:0:opinion")
            .await
            .expect("reads")
            .is_none()
    );
}

/// Whether an approval has left for the host is read from the send marks,
/// not from the state column: a write in `awaiting_approval` with a send
/// open has left, one whose only send the host refused has not, and one
/// whose acceptance is recorded has. A write that does not exist has sent
/// nothing.
///
/// A write whose approval was sent reads as left until a definite refusal takes the send back.
/// ´claim:staged:an-open-send-reads-as-an-approval-that-left´
#[sqlx::test(migrations = "../../migrations")]
async fn an_open_send_reads_as_an_approval_that_left(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, false).await;
    assert!(!staged::approval_left(&pool, id).await.expect("reads"));

    staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2)
        .await
        .expect("marks");
    assert_eq!(
        staged::load(&pool, id).await.expect("loads").state,
        StagedState::AwaitingApproval,
        "the column alone still reads awaiting_approval"
    );
    assert!(staged::approval_left(&pool, id).await.expect("reads"));

    staged::approval_refused(&pool, id).await.expect("settles");
    assert!(!staged::approval_left(&pool, id).await.expect("reads"));

    staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2)
        .await
        .expect("marks");
    staged::record_relaying(&pool, id).await.expect("relays");
    assert!(staged::approval_left(&pool, id).await.expect("reads"));
    assert!(
        !staged::approval_left(&pool, Uuid::new_v4())
            .await
            .expect("reads")
    );
}

/// The host's acceptance and the `relaying` state are one transaction: a
/// transition that fails takes the acceptance with it, so the write keeps
/// its open send and still reads as an approval that left — never as an
/// accepted approval with no send open on a write awaiting approval. A
/// transition that misses because the GC expired the write still records
/// the acceptance, which is the host's fact.
///
/// An accepted approval is recorded together with the relaying state, or not at all, unless the write has expired.
/// ´claim:staged:an-accepted-approval-commits-with-its-state´
#[sqlx::test(migrations = "../../migrations")]
async fn an_accepted_approval_commits_with_its_relaying_state(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, false).await;
    staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2)
        .await
        .expect("marks");
    sqlx::raw_sql(
        "CREATE FUNCTION refuse_relaying() RETURNS trigger LANGUAGE plpgsql AS $$
         BEGIN RAISE EXCEPTION 'injected: the transition fails'; END $$;
         CREATE TRIGGER refuse_relaying BEFORE UPDATE ON staged_writes
             FOR EACH ROW WHEN (NEW.state = 'relaying' AND OLD.state = 'awaiting_approval')
             EXECUTE FUNCTION refuse_relaying();",
    )
    .execute(&pool)
    .await
    .expect("injects");

    assert!(matches!(
        staged::record_relaying(&pool, id).await,
        Err(StagedError::Storage(_))
    ));
    assert_eq!(
        approval_marks(&pool, id).await,
        ("awaiting_approval".to_string(), false, 1),
        "the acceptance rolled back with the transition"
    );
    assert!(staged::approval_left(&pool, id).await.expect("reads"));

    sqlx::raw_sql("DROP TRIGGER refuse_relaying ON staged_writes")
        .execute(&pool)
        .await
        .expect("lifts");
    staged::record_relaying(&pool, id).await.expect("relays");
    assert_eq!(
        approval_marks(&pool, id).await,
        ("relaying".to_string(), true, 0)
    );

    let late_p = proposal("alice", 1);
    let late = stage(&pool, actor_id, &late_p, 0).await;
    seal(&pool, late, &late_p, 22, false).await;
    staged::mark_approval_sent(&pool, late, &[0x5A; 64], 2)
        .await
        .expect("marks");
    expire_regardless_of_sends(&pool, late, 8).await;
    assert!(matches!(
        staged::record_relaying(&pool, late).await,
        Err(StagedError::WrongState { actual, .. }) if actual == "expired"
    ));
    assert_eq!(
        approval_marks(&pool, late).await,
        ("expired".to_string(), true, 0),
        "the acceptance stands on the expired write"
    );
}

/// The state, whether the acceptance is recorded, and the open sends.
async fn approval_marks(pool: &PgPool, id: Uuid) -> (String, bool, i32) {
    sqlx::query_as(
        "SELECT state, approved_at IS NOT NULL, approval_sends_open
         FROM staged_writes WHERE id = $1",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .expect("reads")
}

/// The collection never settles a write whose approval may have reached
/// the host: one with a send open and one whose acceptance is recorded
/// keep their state and their payload far past the horizon, while a sealed
/// write whose approval never left expires as before. An approved act has
/// no expiry at the host, so only its landing or the host's answer to the
/// same approval sent again settles it.
///
/// A write whose approval left is never expired by the collection.
/// ´claim:staged:an-approval-that-left-is-never-expired´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approval_that_left_is_never_expired(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let open_p = proposal("alice", 0);
    let open = stage(&pool, actor_id, &open_p, 0).await;
    seal(&pool, open, &open_p, 21, false).await;
    staged::mark_approval_sent(&pool, open, &[0x5A; 64], 2)
        .await
        .expect("marks");
    let accepted_p = proposal("alice", 1);
    let accepted = stage(&pool, actor_id, &accepted_p, 0).await;
    seal(&pool, accepted, &accepted_p, 22, true).await;
    let unsent_p = proposal("alice", 2);
    let unsent = stage(&pool, actor_id, &unsent_p, 0).await;
    seal(&pool, unsent, &unsent_p, 23, false).await;

    assert_eq!(staged::expire_due(&pool, 1_000, 8).await.expect("gc"), 1);
    assert_eq!(staged::reap_expired(&pool, 2_000, 8).await.expect("gc"), 1);

    let open_w = staged::load(&pool, open).await.expect("loads");
    assert_eq!(open_w.state, StagedState::AwaitingApproval);
    assert!(!open_w.proposal.payload.is_empty(), "the payload stays");
    assert!(open_w.sealed_act().is_some(), "the act stays re-signable");
    assert!(staged::approval_left(&pool, open).await.expect("reads"));
    assert_eq!(
        staged::load(&pool, accepted).await.expect("loads").state,
        StagedState::Relaying
    );
    assert!(matches!(
        staged::load(&pool, unsent).await,
        Err(StagedError::NotFound(_))
    ));
}

/// A definite refusal takes the only send back, and the write is then
/// collected as one whose approval never left.
///
/// A write whose only send the host refused is expired by the collection.
/// ´claim:staged:a-refused-send-lets-the-collection-expire-the-write´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_send_lets_the_collection_expire_the_write(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, false).await;
    staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2)
        .await
        .expect("marks");
    staged::approval_refused(&pool, id).await.expect("settles");

    assert_eq!(staged::expire_due(&pool, 8, 8).await.expect("gc"), 1);
    assert_eq!(
        staged::load(&pool, id).await.expect("loads").state,
        StagedState::Expired
    );
}

/// An expired write is never marked sent: the mark guards on the state, so
/// a device that loaded the write before its expiry sends nothing and is
/// told the state, and no expired write ever holds an approval the host
/// took. The mark and the expiry are two updates of one row, so whichever
/// commits first decides.
///
/// An expired write is refused at the send mark, and nothing is marked.
/// ´claim:staged:an-expired-write-is-never-marked-sent´
#[sqlx::test(migrations = "../../migrations")]
async fn an_expired_write_is_never_marked_sent(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, false).await;
    assert_eq!(staged::expire_due(&pool, 8, 8).await.expect("gc"), 1);

    assert!(matches!(
        staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2).await,
        Err(StagedError::WrongState { actual, .. }) if actual == "expired"
    ));
    assert_eq!(
        approval_marks(&pool, id).await,
        ("expired".to_string(), false, 0)
    );
}

/// No write before the seal is marked sent: one awaiting its pre-commitment
/// and one in `sealing` are refused with their state, and no send opens.
/// So the seal leg's immediate expiry (`expire_one`) can never meet an
/// approval that left — the server sends approvals only through the mark.
///
/// A write before its seal is refused at the send mark, and nothing is marked.
/// ´claim:staged:a-write-before-its-seal-is-never-marked-sent´
#[sqlx::test(migrations = "../../migrations")]
async fn a_write_before_its_seal_is_never_marked_sent(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let unsigned = stage(&pool, actor_id, &proposal("alice", 0), 0).await;
    let sealing = stage(&pool, actor_id, &proposal("alice", 1), 0).await;
    staged::record_pre_signed(&pool, sealing, &pre_parts_with(vec![24; 32]))
        .await
        .expect("pre-signs");

    for (id, state) in [(unsigned, "awaiting_pre_sign"), (sealing, "sealing")] {
        assert!(matches!(
            staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2).await,
            Err(StagedError::WrongState { actual, .. }) if actual == state
        ));
        assert_eq!(
            approval_marks(&pool, id).await,
            (state.to_string(), false, 0)
        );
    }
}

/// A hold the host refused is cleared for the refused witness only: a hold
/// a retry replaced in the meantime keeps its own witness. The write keeps
/// its state, and with nothing sent the collection expires it.
///
/// A refused hold is cleared for its own witness only.
/// ´claim:staged:a-refused-hold-is-released-for-its-signature-only´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_hold_is_released_for_its_signature_only(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, false).await;
    staged::hold_approval(&pool, id, &[0x5A; 64])
        .await
        .expect("holds");
    let held = || async {
        sqlx::query_scalar::<_, Option<Vec<u8>>>(
            "SELECT held_approval_signature FROM staged_writes WHERE id = $1",
        )
        .bind(id)
        .fetch_one(&pool)
        .await
        .expect("reads")
    };

    staged::refuse_held_approval(&pool, id, &[0x11; 64])
        .await
        .expect("settles");
    assert_eq!(held().await, Some(vec![0x5A; 64]), "another witness stays");
    staged::refuse_held_approval(&pool, id, &[0x5A; 64])
        .await
        .expect("settles");
    assert_eq!(held().await, None);
    assert_eq!(
        staged::load(&pool, id).await.expect("loads").state,
        StagedState::Relaying
    );
    assert_eq!(staged::expire_due(&pool, 8, 8).await.expect("gc"), 1);
}

/// No approval was sent for a write sealed but never approved, nor for an
/// admission approval held and never relayed: the host cannot order
/// either, so the reap deletes both with no carriage row. The hold alone
/// marks nothing.
///
/// A write whose approval was never sent is deleted at the reap.
/// ´claim:staged:a-write-never-sent-is-deleted-at-the-reap´
#[sqlx::test(migrations = "../../migrations")]
async fn a_write_whose_approval_was_never_sent_is_deleted_at_the_reap(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let sealed_p = proposal("alice", 0);
    let sealed = stage(&pool, actor_id, &sealed_p, 0).await;
    seal(&pool, sealed, &sealed_p, 21, false).await;
    let held_p = proposal("alice", 1);
    let held = stage(&pool, actor_id, &held_p, 0).await;
    seal(&pool, held, &held_p, 22, false).await;
    staged::hold_approval(&pool, held, &[0x5A; 64])
        .await
        .expect("holds");
    let sends: Vec<i32> = sqlx::query_scalar("SELECT approval_sends_open FROM staged_writes")
        .fetch_all(&pool)
        .await
        .expect("reads");
    assert_eq!(sends, vec![0, 0], "a hold sends nothing");

    staged::expire_due(&pool, 8, 8).await.expect("gc");
    assert_eq!(staged::reap_expired(&pool, 16, 8).await.expect("gc"), 2);
    let rows: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM staged_writes")
        .fetch_one(&pool)
        .await
        .expect("counts");
    assert_eq!(rows, 0);
    for act in ["act:alice:0:opinion", "act:alice:1:opinion"] {
        assert!(
            postgres_store::content::act_payload(&pool, act)
                .await
                .expect("reads")
                .is_none(),
            "{act} keeps no carriage"
        );
    }
}

/// An approved write a redaction reaped before the GC keeps its row at the
/// reap, as a custodied one does: the act's structure with the dependency
/// opening, no host seal, out of every handshake reader's reach. A record
/// landing later promotes it reduced. An unapproved redacted write is
/// deleted.
///
/// An approved write a redaction reaped keeps its row at the GC, and its late landing promotes reduced.
/// ´claim:staged:an-approved-redacted-write-keeps-its-row´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approved_write_a_redaction_reaped_keeps_its_row_at_the_reap(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let approved_p = proposal("alice", 0);
    let approved = stage(&pool, actor_id, &approved_p, 0).await;
    seal(&pool, approved, &approved_p, 21, true).await;
    let unapproved_p = proposal("alice", 1);
    let unapproved = stage(&pool, actor_id, &unapproved_p, 0).await;
    seal(&pool, unapproved, &unapproved_p, 22, false).await;
    let mut conn = pool.acquire().await.expect("conn");
    for act in ["act:alice:0:opinion", "act:alice:1:opinion"] {
        staged::reap_payload(&mut conn, act).await.expect("reaps");
    }
    drop(conn);

    for id in [approved, unapproved] {
        expire_regardless_of_sends(&pool, id, 8).await;
    }
    assert_eq!(staged::reap_expired(&pool, 16, 8).await.expect("gc"), 2);
    let left: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM staged_writes")
        .fetch_all(&pool)
        .await
        .expect("reads");
    assert_eq!(left, vec![approved], "the unapproved write is deleted");
    assert_eq!(kept_parts(&pool, approved).await, kept_opening());
    assert!(matches!(
        staged::load(&pool, approved).await,
        Err(StagedError::NotFound(_))
    ));
    assert_eq!(
        staged::reap_expired(&pool, 32, 8).await.expect("gc"),
        0,
        "a kept row is reaped once"
    );

    let promoted = land_late(&pool, 0).await;
    assert_eq!(promoted.len(), 1);
    assert_eq!(promoted[0].id, approved);
    assert!(matches!(
        staged::load_promotable(&pool, approved)
            .await
            .expect("loads"),
        staged::Promotable::Reaped(_)
    ));
}

/// Expiring one write reaches only that write, and expiring an
/// already-terminal one is refused.
///
/// Expiring one write reaches only that write, and an already-terminal one is refused.
/// ´claim:staged:expiring-one-write-reaches-only-that-write´
#[sqlx::test(migrations = "../../migrations")]
async fn expire_one_is_targeted_and_terminal(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let doomed = stage(&pool, actor_id, &proposal("alice", 0), 0).await;
    let spared = stage(&pool, actor_id, &proposal("alice", 1), 0).await;

    staged::expire_one(&pool, doomed, 0).await.expect("expires");
    assert_eq!(
        staged::load(&pool, doomed).await.expect("loads").state,
        StagedState::Expired
    );
    assert_eq!(
        staged::load(&pool, spared).await.expect("loads").state,
        StagedState::AwaitingPreSign
    );
    assert!(matches!(
        staged::expire_one(&pool, doomed, 0).await,
        Err(StagedError::WrongState { actual, .. }) if actual == "expired"
    ));
}

/// The mirror governs: a late landing wins over expiry, and the payload the
/// promotion needs is still on the expired row — expiry stops serving the
/// content, the reap is what destroys it (data-model.md "Staged writes").
///
/// The mirror governs expiry: a late landing still promotes, because the payload survives until the reap.
/// ´claim:staged:a-late-landing-outranks-expiry´
#[sqlx::test(migrations = "../../migrations")]
async fn a_record_landing_after_expiry_still_promotes(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let id = stage(&pool, actor_id, &proposal("alice", 0), 0).await;
    staged::expire_one(&pool, id, 0).await.expect("expires");
    assert!(
        !staged::load(&pool, id)
            .await
            .expect("loads")
            .proposal
            .payload
            .is_empty(),
        "the payload outlives expiry, so a late landing has something to promote"
    );

    let promoted = mirror::ingest_epoch(
        &pool,
        &EpochPackage {
            epoch: 1,
            asserted_at: chrono::Utc::now(),
            records: vec![published("alice", 0, Family::Opinion, 1, 1)],
            closure: Default::default(),
        },
    )
    .await
    .expect("ingest");
    assert_eq!(promoted.len(), 1);
    assert_eq!(
        staged::load(&pool, id).await.expect("loads").state,
        StagedState::Landed
    );
}

/// A staged write answers only once its author approved it, or while it is
/// carried to sign with the vouch-in batch, for its own actor at its own
/// target; a prepare nobody signed and one only pre-signed are no signed
/// act, and once expired an approved one is a tombstone and answers no
/// longer.
///
/// A staged write answers only once approved or carried, only for its own actor at its own target, and never once expired.
/// ´claim:staged:a-signed-write-answers-only-for-its-author-at-its-target´
#[sqlx::test(migrations = "../../migrations")]
async fn has_signed_targeting_sees_only_signed_writes_at_the_target(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let other_id = actor_at(&pool, "carol", "carol").await;
    let signed = |who: Uuid, target: &'static str| {
        let pool = pool.clone();
        async move {
            staged::has_signed_targeting(&pool, who, Family::Opinion, target)
                .await
                .expect("query")
        }
    };
    let id = stage(&pool, actor_id, &proposal("alice", 0), 0).await;
    assert!(
        !signed(actor_id, "prof:bob").await,
        "a prepare nobody signed is not in flight"
    );

    staged::record_pre_signed(&pool, id, &pre_parts())
        .await
        .expect("pre-sign");
    assert!(
        !signed(actor_id, "prof:bob").await,
        "one of the two signatures is no approval"
    );
    staged::record_sealed(&pool, id, &sealed_act(&proposal("alice", 0)))
        .await
        .expect("seals");
    staged::record_relaying(&pool, id).await.expect("relays");
    assert!(signed(actor_id, "prof:bob").await);
    assert!(!signed(actor_id, "prof:carol").await);
    assert!(!signed(other_id, "prof:bob").await);

    staged::expire_one(&pool, id, 0).await.expect("expires");
    assert!(!signed(actor_id, "prof:bob").await);

    let carried = stage(&pool, actor_id, &proposal("alice", 1), 0).await;
    sqlx::query("UPDATE staged_writes SET carried = true WHERE id = $1")
        .bind(carried)
        .execute(&pool)
        .await
        .expect("carry");
    assert!(
        signed(actor_id, "prof:bob").await,
        "a carried act signs with the vouch-in batch, so it is in flight"
    );
}

/// A staging nobody signed is superseded rather than left to hold the next
/// edit until GC, and once superseded it can never be signed. A signed one
/// still holds the guard, as does a carried act or an unchained write, and
/// another target or actor is left alone.
///
/// Superseding expires exactly the actor's unsigned chained writes toward the target, and a superseded write can no longer be pre-signed.
/// ´claim:staged:superseding-expires-only-unsigned-chained-writes´
#[sqlx::test(migrations = "../../migrations")]
async fn superseding_expires_only_unsigned_chained_writes(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let other_id = actor_at(&pool, "carol", "carol").await;
    let pending = |pool: PgPool, who: Uuid| async move {
        staged::has_pending_targeting(&pool, who, Family::Opinion, "prof:bob")
            .await
            .expect("query")
    };

    let abandoned = stage(&pool, actor_id, &proposal("alice", 0), 0).await;
    let elsewhere = {
        let mut p = proposal("alice", 1);
        p.body.target = NodeId::parse("prof:dave").expect("ok");
        stage(&pool, actor_id, &p, 0).await
    };
    let unchained = {
        let mut p = proposal("alice", 2);
        p.body.asserted_parents.clear();
        stage(&pool, actor_id, &p, 0).await
    };
    let carried = stage(&pool, actor_id, &proposal("alice", 3), 0).await;
    sqlx::query("UPDATE staged_writes SET carried = true WHERE id = $1")
        .bind(carried)
        .execute(&pool)
        .await
        .expect("carry");
    let theirs = stage(&pool, other_id, &proposal("carol", 0), 0).await;
    assert!(pending(pool.clone(), actor_id).await);

    let superseded =
        staged::supersede_unsigned_targeting(&pool, actor_id, Family::Opinion, "prof:bob", 7)
            .await
            .expect("supersede");
    assert_eq!(superseded, 1, "only the abandoned staging goes");
    let state = |id| {
        let pool = pool.clone();
        async move { staged::load(&pool, id).await.expect("loads").state }
    };
    assert_eq!(state(abandoned).await, StagedState::Expired);
    assert_eq!(state(elsewhere).await, StagedState::AwaitingPreSign);
    assert_eq!(state(unchained).await, StagedState::AwaitingPreSign);
    assert_eq!(state(carried).await, StagedState::AwaitingPreSign);
    assert_eq!(state(theirs).await, StagedState::AwaitingPreSign);
    assert!(
        matches!(
            staged::record_pre_signed(&pool, abandoned, &pre_parts()).await,
            Err(StagedError::WrongState { actual, .. }) if actual == "expired"
        ),
        "a superseded staging can no longer be signed"
    );

    for id in [carried, unchained] {
        staged::expire_one(&pool, id, 0).await.expect("expires");
    }
    assert!(!pending(pool.clone(), actor_id).await);
    let signed = stage(&pool, actor_id, &proposal("alice", 4), 0).await;
    staged::record_pre_signed(&pool, signed, &pre_parts())
        .await
        .expect("pre-sign");
    assert_eq!(
        staged::supersede_unsigned_targeting(&pool, actor_id, Family::Opinion, "prof:bob", 7)
            .await
            .expect("supersede"),
        0
    );
    assert_eq!(state(signed).await, StagedState::Sealing);
    assert!(pending(pool.clone(), actor_id).await);
}

/// Waits until `n` backends of this test's database wait on a lock, read
/// from PostgreSQL's own view, and fails when they never do.
async fn wait_for_lock_waiters(pool: &PgPool, n: i64) {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
    loop {
        let waiting: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'",
        )
        .fetch_one(pool)
        .await
        .expect("reads pg_stat_activity");
        if waiting >= n {
            return;
        }
        assert!(
            std::time::Instant::now() < deadline,
            "no backend ever waited; the race ran serially"
        );
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
}

/// The guard on the staging transaction answers as the two pool-side
/// steps do in sequence: an unsigned predecessor is superseded and the
/// way is free, a signed one is in flight.
///
/// The staging-transaction guard supersedes an unsigned predecessor and reports a signed one in flight, exactly as the pool-side steps answer in sequence.
/// ´claim:staged:the-staging-guard-answers-as-the-pool-steps´
#[sqlx::test(migrations = "../../migrations")]
async fn the_staging_guard_answers_as_the_pool_steps_do(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let guard = |pool: PgPool| async move {
        let mut tx = pool.begin().await.expect("tx");
        staged::allocate_seq(&mut tx, "alice").await.expect("seq");
        let in_flight =
            staged::chained_edit_in_flight(&mut tx, actor_id, Family::Opinion, "prof:bob", 7)
                .await
                .expect("guard");
        tx.commit().await.expect("commit");
        in_flight
    };

    let abandoned = stage(&pool, actor_id, &proposal("alice", 0), 0).await;
    assert!(
        !guard(pool.clone()).await,
        "an unsigned staging holds nothing"
    );
    assert_eq!(
        staged::load(&pool, abandoned).await.expect("loads").state,
        StagedState::Expired
    );

    let signed = stage(&pool, actor_id, &proposal("alice", 1), 0).await;
    staged::record_pre_signed(&pool, signed, &pre_parts())
        .await
        .expect("pre-sign");
    assert!(guard(pool.clone()).await, "a signed staging is in flight");
    assert_eq!(
        staged::load(&pool, signed).await.expect("loads").state,
        StagedState::Sealing
    );
}

/// Two staging transactions of one author run their guards one after the
/// other: the second waits at the counter row until the first commits its
/// staged write, then sees it and supersedes it. Without that wait both
/// guards pass before either write lands and two writes stand on one
/// chain head.
///
/// A second staging transaction's guard waits for the first to commit and then sees its write, so two writes never both stand on one chain head.
/// ´claim:staged:concurrent-staging-guards-serialize´
#[sqlx::test(migrations = "../../migrations")]
async fn a_second_staging_guard_waits_for_the_first_write(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let mut first = pool.begin().await.expect("tx");
    let seq = staged::allocate_seq(&mut first, "alice")
        .await
        .expect("seq");
    assert!(
        !staged::chained_edit_in_flight(&mut first, actor_id, Family::Opinion, "prof:bob", 7)
            .await
            .expect("guard")
    );
    let first_id = Uuid::new_v4();
    staged::insert(
        &mut first,
        first_id,
        actor_id,
        &proposal("alice", seq as u64),
        0,
        None,
    )
    .await
    .expect("insert");

    let second = async {
        let mut tx = pool.begin().await.expect("tx");
        staged::allocate_seq(&mut tx, "alice").await.expect("seq");
        let in_flight =
            staged::chained_edit_in_flight(&mut tx, actor_id, Family::Opinion, "prof:bob", 7)
                .await
                .expect("guard");
        tx.commit().await.expect("commit");
        in_flight
    };
    let commit_first = async {
        wait_for_lock_waiters(&pool, 1).await;
        first.commit().await.expect("commit");
    };
    let (in_flight, ()) = tokio::join!(second, commit_first);
    assert!(!in_flight, "the unsigned first write is superseded");
    assert_eq!(
        staged::load(&pool, first_id).await.expect("loads").state,
        StagedState::Expired,
        "the second guard saw the first write once it committed"
    );
}

/// A content nonce is its author's once (layer1-interface.md §8.2,
/// "Entropy custody"): a second act by the same author under the same
/// content nonce is refused at the pre-signature with nothing recorded —
/// the write stays unsigned — while a retry of the first act's own leg,
/// and another author's act under the same bytes, are not reuses. The
/// reservation is a digest beside the act, not the nonce, so it outlives
/// the reap that takes the nonce itself: after the first act's payload is
/// reaped, the nonce is still refused.
///
/// A content nonce is refused for a second act by its author, before anything is recorded and after the first act's payload is reaped.
/// ´claim:staged:a-content-nonce-is-its-authors-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_content_nonce_is_refused_for_a_second_act_by_its_author(pool: PgPool) {
    let alice = actor_at(&pool, "alice", "alice").await;
    let carol = actor_at(&pool, "carol", "carol").await;
    let first = stage(&pool, alice, &proposal("alice", 0), 0).await;
    let second = stage(&pool, alice, &proposal("alice", 1), 0).await;
    let theirs = stage(&pool, carol, &proposal("carol", 0), 0).await;

    staged::record_pre_signed(&pool, first, &pre_parts())
        .await
        .expect("first use");
    staged::record_pre_signed(&pool, first, &pre_parts())
        .await
        .expect("a retry of the same act's leg is no reuse");
    assert!(matches!(
        staged::record_pre_signed(&pool, second, &pre_parts()).await,
        Err(StagedError::ContentNonceReused(id)) if id == second
    ));
    let w = staged::load(&pool, second).await.expect("loads");
    assert_eq!(
        w.state,
        StagedState::AwaitingPreSign,
        "nothing was recorded"
    );
    assert!(w.pre_signed.is_none());
    staged::record_pre_signed(&pool, theirs, &pre_parts())
        .await
        .expect("another author's act under the same bytes");

    let mut conn = pool.acquire().await.expect("conn");
    assert_eq!(
        staged::reap_payload(&mut conn, "act:alice:0:opinion")
            .await
            .expect("reaps"),
        1
    );
    let held: Option<Vec<u8>> =
        sqlx::query_scalar("SELECT content_nonce FROM staged_writes WHERE id = $1")
            .bind(first)
            .fetch_one(&pool)
            .await
            .expect("reads");
    assert_eq!(held, None, "the reap took the nonce itself");
    let third = stage(&pool, alice, &proposal("alice", 2), 0).await;
    assert!(
        matches!(
            staged::record_pre_signed(&pool, third, &pre_parts()).await,
            Err(StagedError::ContentNonceReused(_))
        ),
        "the reservation outlives the reap"
    );
    staged::record_pre_signed(&pool, second, &pre_parts_with(vec![7; 32]))
        .await
        .expect("a fresh content nonce signs");
}

/// A write in `sealing` takes only the leg it already recorded, byte for
/// byte. A second leg with other nonces and another signature (a
/// concurrent submit of a different blob) is refused, and the row still
/// holds the first leg. The second leg's content nonce is not reserved,
/// so it stays free for another act.
///
/// A write being sealed takes only a byte-identical retry of its recorded pre-commitment leg.
/// ´claim:staged:a-sealing-write-takes-only-its-recorded-leg´
#[sqlx::test(migrations = "../../migrations")]
async fn a_sealing_write_refuses_a_different_pre_commitment_leg(pool: PgPool) {
    let alice = actor_at(&pool, "alice", "alice").await;
    let id = stage(&pool, alice, &proposal("alice", 0), 0).await;
    let first = pre_parts();
    let other = PreSignedParts {
        content_nonce: vec![21; 32],
        dependency_nonce: vec![22; 32],
        pre_signature: vec![23; 64],
        ..pre_parts()
    };
    staged::record_pre_signed(&pool, id, &first)
        .await
        .expect("the first leg");
    assert!(
        matches!(
            staged::record_pre_signed(&pool, id, &other).await,
            Err(StagedError::PreSignMismatch(refused)) if refused == id
        ),
        "a different leg is refused while sealing"
    );
    let w = staged::load(&pool, id).await.expect("loads");
    assert_eq!(w.state, StagedState::Sealing);
    assert_eq!(w.pre_signed, Some(first.clone()), "the first leg stands");
    staged::record_pre_signed(&pool, id, &first)
        .await
        .expect("a byte-identical retry still runs");
    let later = stage(&pool, alice, &proposal("alice", 1), 0).await;
    staged::record_pre_signed(&pool, later, &other)
        .await
        .expect("the refused leg's content nonce was never reserved");
}

/// A write a redaction reaped between the relay's load and the recording
/// of its leg is refused as reaped, and nothing is recorded. Without the
/// check, the leg would put a content nonce beside a reaped payload, a
/// row the schema refuses, and the caller would see a storage fault.
///
/// A write reaped after it was loaded is refused as reaped when its leg is recorded.
/// ´claim:staged:a-reaped-write-takes-no-leg´
#[sqlx::test(migrations = "../../migrations")]
async fn a_write_reaped_after_its_load_takes_no_pre_commitment_leg(pool: PgPool) {
    let alice = actor_at(&pool, "alice", "alice").await;
    let id = stage(&pool, alice, &proposal("alice", 0), 0).await;
    let loaded = staged::load(&pool, id).await.expect("the relay loads it");
    assert_eq!(loaded.state, StagedState::AwaitingPreSign);
    let mut conn = pool.acquire().await.expect("conn");
    assert_eq!(
        staged::reap_payload(&mut conn, "act:alice:0:opinion")
            .await
            .expect("a redaction reaps it"),
        1
    );
    let got = staged::record_pre_signed(&pool, id, &pre_parts()).await;
    assert!(
        matches!(got, Err(StagedError::Reaped(refused)) if refused == id),
        "refused as reaped, got {got:?}"
    );
    let state: String = sqlx::query_scalar("SELECT state FROM staged_writes WHERE id = $1")
        .bind(id)
        .fetch_one(&pool)
        .await
        .expect("reads");
    assert_eq!(state, "awaiting_pre_sign", "nothing was recorded");
}

/// The payload mark is read off CoGra's carriage when the record arrives
/// (data-model.md "Act payload carriage"): a record is marked exactly when
/// its act has a carriage row, full or reduced. A sealed staged write's
/// non-empty pair is promoted into carriage by the ingestion itself, so
/// its record is marked from its first read; an empty payload promotes
/// nothing and reads unmarked, as does a record CoGra carries nothing for.
/// A rebuild from the published sequence over the carriage that stands
/// reads every mark back the same, and a carriage row written after the
/// record arrived marks it then.
///
/// A record is payload-marked exactly when its act has a carriage row, from its first read and across a rebuild.
/// ´claim:staged:the-payload-mark-follows-carriage´
#[sqlx::test(migrations = "../../migrations")]
async fn the_payload_mark_follows_carriage(pool: PgPool) {
    let alice = actor_at(&pool, "alice", "alice").await;
    let full = proposal("alice", 0);
    let empty = Proposal {
        payload: vec![],
        ..proposal("alice", 1)
    };
    for (p, nonce) in [(&full, vec![2; 32]), (&empty, vec![12; 32])] {
        let id = stage(&pool, alice, p, 0).await;
        let pre = pre_parts_with(nonce);
        staged::record_pre_signed(&pool, id, &pre)
            .await
            .expect("pre-sign");
        let mut sealed = sealed_act(p);
        sealed.act.pre_commitment = pre.pre_signed(p).pre_commitment().to_vec();
        staged::record_sealed(&pool, id, &sealed)
            .await
            .expect("seal");
    }
    sqlx::query(
        "INSERT INTO act_payloads (act_id, payload_state, reduced_at)
         VALUES ('act:alice:2:opinion', 'reduced', NOW())",
    )
    .execute(&pool)
    .await
    .expect("a reduced row");
    let records = (0..4)
        .map(|seq| published("alice", seq, Family::Opinion, 1, seq as i64 + 1))
        .collect::<Vec<_>>();
    let package = EpochPackage {
        epoch: 1,
        asserted_at: chrono::Utc::now(),
        records,
        closure: Default::default(),
    };
    mirror::ingest_epoch(&pool, &package)
        .await
        .expect("ingests");
    let marks = || async {
        sqlx::query_as::<_, (String, bool)>(
            "SELECT record_id, payload_marked FROM mirror_records ORDER BY position",
        )
        .fetch_all(&pool)
        .await
        .expect("marks")
    };
    let expected = vec![
        ("act:alice:0:opinion".to_string(), true),
        ("act:alice:1:opinion".to_string(), false),
        ("act:alice:2:opinion".to_string(), true),
        ("act:alice:3:opinion".to_string(), false),
    ];
    assert_eq!(marks().await, expected);
    let promoted: (Vec<u8>, Vec<u8>, Vec<u8>) = sqlx::query_as(
        "SELECT payload, content_nonce, content_salt FROM act_payloads
         WHERE act_id = 'act:alice:0:opinion'",
    )
    .fetch_one(&pool)
    .await
    .expect("promoted at ingestion");
    assert_eq!(promoted, (full.payload.clone(), vec![2; 32], vec![4; 32]));

    mirror::reset(&pool).await.expect("reset");
    mirror::ingest_epoch(&pool, &package)
        .await
        .expect("re-ingests");
    assert_eq!(marks().await, expected, "a rebuild reads the same marks");

    let mut tx = pool.begin().await.expect("tx");
    postgres_store::content::insert_reduced_act_payload(&mut tx, "act:alice:3:opinion", None)
        .await
        .expect("late carriage");
    tx.commit().await.expect("commit");
    assert!(
        marks().await[3].1,
        "a carriage row written after the record arrived marks it"
    );
}

/// The reap takes the payload, its content salt and its content nonce, and
/// leaves the dependency nonce with the rest of the pre-commitment leg:
/// the host holds it beside the dependency list, and it opens no content
/// (data-model.md "Staged writes"). The table refuses a reaped row that
/// still holds the content nonce.
///
/// The redaction reap takes the content nonce with the payload and leaves the dependency nonce.
/// ´claim:staged:the-reap-takes-the-content-nonce-and-leaves-the-dependency-nonce´
#[sqlx::test(migrations = "../../migrations")]
async fn the_reap_takes_the_content_nonce_and_leaves_the_dependency_nonce(pool: PgPool) {
    let alice = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, alice, &p, 0).await;
    staged::record_pre_signed(&pool, id, &pre_parts())
        .await
        .expect("pre-sign");
    staged::record_sealed(&pool, id, &sealed_act(&p))
        .await
        .expect("seal");
    let mut conn = pool.acquire().await.expect("conn");
    staged::reap_payload(&mut conn, "act:alice:0:opinion")
        .await
        .expect("reaps");
    type Bytes = Option<Vec<u8>>;
    let (payload, salt, content_nonce, dependency_nonce): (Bytes, Bytes, Bytes, Bytes) =
        sqlx::query_as(
            "SELECT payload, content_salt, content_nonce, dependency_nonce
         FROM staged_writes WHERE id = $1",
        )
        .bind(id)
        .fetch_one(&pool)
        .await
        .expect("reads");
    assert_eq!((payload, salt, content_nonce), (None, None, None));
    assert_eq!(dependency_nonce, Some(vec![9; 32]));
    assert!(
        sqlx::query("UPDATE staged_writes SET content_nonce = '\\x02' WHERE id = $1")
            .bind(id)
            .execute(&pool)
            .await
            .is_err(),
        "a reaped row cannot hold the content nonce"
    );
}

const SWITCH: &str = "20261127120002_staged_sealed_before_switch.sql";

/// The switch migration marks a staged write sealed before the switch
/// exactly when its seal is recorded: a write awaiting its pre-signature,
/// one sealing, and one that expired before its seal stay unmarked; one
/// awaiting approval, one relaying, and one that expired after its seal
/// are marked.
///
/// The switch migration marks exactly the staged writes whose seal is recorded.
/// ´claim:staged:the-switch-migration-marks-the-writes-whose-seal-is-recorded´
#[sqlx::test(migrations = false)]
async fn the_switch_migration_marks_the_writes_whose_seal_is_recorded(pool: PgPool) {
    apply_migrations(&pool, |name| name < SWITCH).await;
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let mut marked = Vec::new();
    for (seq, prepared_epoch, sealed, relaying) in [
        (0, 100, None, false),
        (1, 100, Some(false), false),
        (2, 100, Some(true), false),
        (3, 100, Some(true), true),
        (4, 0, Some(false), false),
        (5, 0, Some(true), false),
    ] {
        let p = proposal("alice", seq);
        let id = stage(&pool, actor_id, &p, prepared_epoch).await;
        if let Some(seal) = sealed {
            let parts = pre_parts_with(vec![10 + seq as u8; 32]);
            staged::record_pre_signed(&pool, id, &parts)
                .await
                .expect("pre-sign");
            if seal {
                let mut act = sealed_act(&p);
                act.act.pre_commitment = parts.pre_signed(&p).pre_commitment().to_vec();
                staged::record_sealed(&pool, id, &act).await.expect("seal");
            }
        }
        if relaying {
            staged::record_relaying(&pool, id).await.expect("relaying");
        }
        marked.push((id, sealed == Some(true)));
    }
    assert_eq!(staged::expire_due(&pool, 10, 10).await.expect("expires"), 2);
    let states: Vec<String> = sqlx::query_scalar("SELECT state FROM staged_writes ORDER BY seq")
        .fetch_all(&pool)
        .await
        .expect("states");
    assert_eq!(
        states,
        [
            "awaiting_pre_sign",
            "sealing",
            "awaiting_approval",
            "relaying",
            "expired",
            "expired",
        ]
    );

    apply_migrations(&pool, |name| name >= SWITCH).await;

    for (id, expected) in marked {
        let mark: bool =
            sqlx::query_scalar("SELECT sealed_before_switch FROM staged_writes WHERE id = $1")
                .bind(id)
                .fetch_one(&pool)
                .await
                .expect("mark");
        assert_eq!(mark, expected, "{id}");
    }
}

/// The re-send columns of one write: the stored bytes, the delay and the
/// open sends.
async fn resend_parts(pool: &PgPool, id: Uuid) -> (Option<Vec<u8>>, Option<i32>, i32) {
    sqlx::query_as(
        "SELECT sent_approval_signature, approval_resend_delay_secs, approval_sends_open
         FROM staged_writes WHERE id = $1",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .expect("reads")
}

/// The bytes ride the send's mark: a mark that commits holds both, and a
/// mark the state guard refuses stores neither, so no mark is ever without
/// the bytes the server re-sends. A later send keeps the schedule running.
///
/// A send's bytes are stored in the statement that marks it, or not at all.
/// ´claim:staged:a-send-s-bytes-ride-its-mark´
#[sqlx::test(migrations = "../../migrations")]
async fn a_sends_bytes_ride_its_mark(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, false).await;
    staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2)
        .await
        .expect("marks");
    assert_eq!(
        resend_parts(&pool, id).await,
        (Some(vec![0x5A; 64]), Some(2), 1)
    );
    sqlx::query("UPDATE staged_writes SET approval_resend_delay_secs = 16 WHERE id = $1")
        .bind(id)
        .execute(&pool)
        .await
        .expect("backs off");
    staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2)
        .await
        .expect("marks");
    assert_eq!(
        resend_parts(&pool, id).await,
        (Some(vec![0x5A; 64]), Some(16), 2),
        "the schedule belongs to the write"
    );

    let late_p = proposal("alice", 1);
    let late = stage(&pool, actor_id, &late_p, 0).await;
    seal(&pool, late, &late_p, 22, false).await;
    assert_eq!(staged::expire_due(&pool, 8, 8).await.expect("gc"), 1);
    assert!(
        staged::mark_approval_sent(&pool, late, &[0x5A; 64], 2)
            .await
            .is_err()
    );
    assert_eq!(resend_parts(&pool, late).await, (None, None, 0));
}

/// A held approval leaves its hold at its send and becomes a sent
/// approval's bytes, so the settlement pass never sends it again; a hold
/// of other bytes stays where it is.
///
/// A held approval leaves its hold at its send.
/// ´claim:staged:a-held-approval-leaves-its-hold-at-its-send´
#[sqlx::test(migrations = "../../migrations")]
async fn a_held_approval_leaves_its_hold_at_its_send(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, false).await;
    let held = || async {
        sqlx::query_scalar::<_, Option<Vec<u8>>>(
            "SELECT held_approval_signature FROM staged_writes WHERE id = $1",
        )
        .bind(id)
        .fetch_one(&pool)
        .await
        .expect("reads")
    };
    staged::hold_approval(&pool, id, &[0x5A; 64])
        .await
        .expect("holds");
    staged::mark_approval_sent(&pool, id, &[0x11; 64], 2)
        .await
        .expect("marks");
    assert_eq!(held().await, Some(vec![0x5A; 64]), "other bytes stay held");
    staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2)
        .await
        .expect("marks");
    assert_eq!(held().await, None);
    assert_eq!(resend_parts(&pool, id).await.0, Some(vec![0x5A; 64]));
}

/// A claim holds only for the row version the step read: of two claims on
/// one version the first doubles the delay — up to the cap — and the
/// second finds nothing; a stop on a stale version deletes nothing, and
/// one on the current version deletes the bytes and the schedule whole.
///
/// A re-send is claimed once per row version, and a stop deletes only what the step read.
/// ´claim:staged:a-re-send-is-claimed-once-per-row-version´
#[sqlx::test(migrations = "../../migrations")]
async fn a_resend_is_claimed_once_per_row_version(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let p = proposal("alice", 0);
    let id = stage(&pool, actor_id, &p, 0).await;
    seal(&pool, id, &p, 21, false).await;
    staged::mark_approval_sent(&pool, id, &[0x5A; 64], 200)
        .await
        .expect("marks");
    let read = |pool: PgPool| async move {
        let all = staged::resend_candidates(&pool).await.expect("reads");
        assert_eq!(all.len(), 1);
        all.into_iter().next().expect("one")
    };
    let first = read(pool.clone()).await;
    assert!(!first.due);
    assert!(
        !staged::claim_resend(&pool, id, &first.version, 300)
            .await
            .expect("claims")
    );
    sqlx::query("UPDATE staged_writes SET approval_resend_at = NOW() WHERE id = $1")
        .bind(id)
        .execute(&pool)
        .await
        .expect("runs out");
    let due = read(pool.clone()).await;
    assert!(due.due);
    assert!(
        staged::claim_resend(&pool, id, &due.version, 300)
            .await
            .expect("claims")
    );
    assert!(
        !staged::claim_resend(&pool, id, &due.version, 300)
            .await
            .expect("claims")
    );
    assert_eq!(resend_parts(&pool, id).await.1, Some(300), "capped");

    assert!(
        !staged::stop_resending(&pool, id, Some(&due.version))
            .await
            .expect("stops")
    );
    let now = read(pool.clone()).await;
    assert!(
        staged::stop_resending(&pool, id, Some(&now.version))
            .await
            .expect("stops")
    );
    assert_eq!(resend_parts(&pool, id).await, (None, None, 1));
    assert!(
        staged::resend_candidates(&pool)
            .await
            .expect("reads")
            .is_empty()
    );
}

/// A plain stance record: [`proposal`]'s opinion carrying no payload.
fn stance(author: &str, seq: u64) -> Proposal {
    let mut p = proposal(author, seq);
    p.payload.clear();
    p
}

/// The state and whether the author's withdrawal is marked.
async fn ended(pool: &PgPool, id: Uuid) -> (String, bool) {
    sqlx::query_as("SELECT state, withdrawn_at IS NOT NULL FROM staged_writes WHERE id = $1")
        .bind(id)
        .fetch_one(pool)
        .await
        .expect("reads")
}

/// The ids a withdrawal took, in its order; it must not have refused.
async fn withdrawn(pool: &PgPool, actor: Uuid, ids: &[Uuid]) -> Vec<Uuid> {
    match staged::withdraw(pool, actor, ids).await.expect("withdraws") {
        Withdrawal::Withdrawn(writes) => {
            for write in &writes {
                assert_eq!(write.state, StagedState::Expired);
                assert!(write.withdrawn_at.is_some(), "the answer carries the mark");
            }
            writes.into_iter().map(|w| w.id).collect()
        }
        Withdrawal::Refused(refusals) => panic!("refused: {refusals:?}"),
    }
}

/// The refusals of a withdrawal that must take nothing.
async fn refused(pool: &PgPool, actor: Uuid, ids: &[Uuid]) -> Vec<(Uuid, WithdrawRefusal)> {
    match staged::withdraw(pool, actor, ids).await.expect("answers") {
        Withdrawal::Refused(refusals) => refusals,
        Withdrawal::Withdrawn(writes) => panic!("withdrew {} writes", writes.len()),
    }
}

/// An unsigned, a pre-signed and a sealed stance are withdrawn together:
/// each is expired and marked, and no later leg of its handshake is taken
/// (the pre-commitment, the seal, the send mark). It is collected like any
/// expired write that was never sent.
///
/// A withdrawn write is expired and marked, and every later leg of its handshake is refused.
/// ´claim:staged:a-withdrawn-write-takes-no-later-leg´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawn_write_takes_no_later_leg(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let unsigned = stage(&pool, actor_id, &stance("alice", 0), 0).await;
    let sealing_p = stance("alice", 1);
    let sealing = stage(&pool, actor_id, &sealing_p, 0).await;
    staged::record_pre_signed(&pool, sealing, &pre_parts_with(vec![41; 32]))
        .await
        .expect("pre-signs");
    let sealed_p = stance("alice", 2);
    let sealed = stage(&pool, actor_id, &sealed_p, 0).await;
    seal(&pool, sealed, &sealed_p, 42, false).await;

    let ids = [sealed, unsigned, sealing];
    assert_eq!(withdrawn(&pool, actor_id, &ids).await, ids, "as named");
    for id in ids {
        assert_eq!(ended(&pool, id).await, ("expired".to_string(), true));
    }

    assert!(matches!(
        staged::record_pre_signed(&pool, unsigned, &pre_parts_with(vec![43; 32])).await,
        Err(StagedError::WrongState { actual, .. }) if actual == "expired"
    ));
    assert!(matches!(
        staged::record_sealed(&pool, sealing, &sealed_act(&sealing_p)).await,
        Err(StagedError::WrongState { actual, .. }) if actual == "expired"
    ));
    assert!(matches!(
        staged::mark_approval_sent(&pool, sealed, &[0x5A; 64], 2).await,
        Err(StagedError::WrongState { actual, .. }) if actual == "expired"
    ));
    assert_eq!(
        approval_marks(&pool, sealed).await,
        ("expired".to_string(), false, 0),
        "nothing was marked sent"
    );
    assert_eq!(staged::reap_expired(&pool, 1_000, 8).await.expect("gc"), 3);
}

/// Both ends read `expired`, and the refusal of a later leg says which one
/// it met: the author's withdrawal, or an expiry nobody ordered.
///
/// A refused leg of an expired write says whether its author withdrew it.
/// ´claim:staged:a-refused-leg-says-whether-the-author-withdrew´
#[sqlx::test(migrations = "../../migrations")]
async fn a_refused_leg_says_whether_the_author_withdrew(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let taken_back = stage(&pool, actor_id, &stance("alice", 0), 0).await;
    let collected = stage(&pool, actor_id, &stance("alice", 1), 0).await;
    withdrawn(&pool, actor_id, &[taken_back]).await;
    staged::expire_one(&pool, collected, 1)
        .await
        .expect("expires");

    for (id, by_author) in [(taken_back, true), (collected, false)] {
        let late = staged::record_pre_signed(&pool, id, &pre_parts_with(vec![44; 32])).await;
        let Err(StagedError::WrongState {
            actual, withdrawn, ..
        }) = late
        else {
            panic!("an expired write took a leg");
        };
        assert_eq!((actual.as_str(), withdrawn), ("expired", by_author));
    }
}

/// A write whose approval left stops the whole withdrawal, whatever became
/// of the approval: sent and unanswered, refused with its bytes still
/// kept, held for its funding, accepted, landed. The answer names that
/// write alone, and the free one beside it keeps its state.
///
/// One write whose approval was sent stops the whole withdrawal, and nothing changes.
/// ´claim:staged:a-sent-approval-stops-the-whole-withdrawal´
#[sqlx::test(migrations = "../../migrations")]
async fn a_sent_approval_stops_the_whole_withdrawal(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let free_p = stance("alice", 0);
    let free = stage(&pool, actor_id, &free_p, 0).await;
    seal(&pool, free, &free_p, 50, false).await;
    let mut gone = Vec::new();
    for seq in 1..=5u8 {
        let p = stance("alice", u64::from(seq));
        let id = stage(&pool, actor_id, &p, 0).await;
        seal(&pool, id, &p, 50 + seq, seq == 4).await;
        gone.push(id);
    }
    let [open, answered, held, accepted, landed] = gone[..] else {
        panic!("five writes")
    };
    for id in [open, answered] {
        staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2)
            .await
            .expect("marks");
    }
    staged::approval_refused(&pool, answered)
        .await
        .expect("settles");
    staged::hold_approval(&pool, held, &[0x5B; 64])
        .await
        .expect("holds");
    sqlx::query("UPDATE staged_writes SET state = 'landed' WHERE id = $1")
        .bind(landed)
        .execute(&pool)
        .await
        .expect("mark landed");

    for (id, why) in [
        (open, WithdrawRefusal::ApprovalLeft),
        (answered, WithdrawRefusal::ApprovalLeft),
        (held, WithdrawRefusal::ApprovalLeft),
        (accepted, WithdrawRefusal::ApprovalLeft),
        (landed, WithdrawRefusal::Ended(StagedState::Landed)),
    ] {
        let before = ended(&pool, id).await;
        assert_eq!(
            refused(&pool, actor_id, &[free, id]).await,
            vec![(id, why)],
            "only the write that stands in the way is named"
        );
        assert_eq!(ended(&pool, id).await, before);
        assert_eq!(
            ended(&pool, free).await,
            ("awaiting_approval".to_string(), false),
            "the free write is untouched"
        );
    }
}

/// Someone else's write and one that does not exist are one answer, and
/// neither moves anything: not the foreign write, not the author's own
/// named beside it.
///
/// A foreign write and an unknown one are refused alike, and nothing changes.
/// ´claim:staged:a-foreign-write-is-withdrawn-by-nobody-else´
#[sqlx::test(migrations = "../../migrations")]
async fn a_foreign_write_is_withdrawn_by_nobody_else(pool: PgPool) {
    let alice = actor_at(&pool, "alice", "alice").await;
    let carol = actor_at(&pool, "carol", "carol").await;
    let own = stage(&pool, alice, &stance("alice", 0), 0).await;
    let foreign = stage(&pool, carol, &stance("carol", 0), 0).await;
    let unknown = Uuid::new_v4();

    assert_eq!(
        refused(&pool, alice, &[own, foreign, unknown]).await,
        vec![
            (foreign, WithdrawRefusal::Unknown),
            (unknown, WithdrawRefusal::Unknown),
        ]
    );
    for id in [own, foreign] {
        assert_eq!(
            ended(&pool, id).await,
            ("awaiting_pre_sign".to_string(), false)
        );
    }
}

/// Only a plain stance record is withdrawn: an opinion or an affinity with
/// no payload. An opinion that carries bytes, an authored node, a
/// Registration and every write carried with an application, released or
/// not, stay as they are.
///
/// Only a plain opinion or affinity is withdrawn; every other staged write stays.
/// ´claim:staged:only-a-plain-stance-is-withdrawn´
#[sqlx::test(migrations = "../../migrations")]
async fn only_a_plain_stance_is_withdrawn(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let with_bytes = stage(&pool, actor_id, &proposal("alice", 0), 0).await;
    let mut publish = stance("alice", 1);
    publish.body.family = Family::Publish;
    let publish = stage(&pool, actor_id, &publish, 0).await;
    let mut registration = stance("alice", 2);
    registration.body.family = Family::Registration;
    let registration = stage(&pool, actor_id, &registration, 0).await;
    let carried = stage(&pool, actor_id, &stance("alice", 3), 0).await;
    let released = stage(&pool, actor_id, &stance("alice", 4), 0).await;
    for (id, state) in [(carried, "carried"), (released, "awaiting_pre_sign")] {
        sqlx::query("UPDATE staged_writes SET carried = TRUE, state = $2 WHERE id = $1")
            .bind(id)
            .bind(state)
            .execute(&pool)
            .await
            .expect("carries");
    }

    for (id, why) in [
        (with_bytes, WithdrawRefusal::NotAStance),
        (publish, WithdrawRefusal::NotAStance),
        (registration, WithdrawRefusal::NotAStance),
        (carried, WithdrawRefusal::Carried),
        (released, WithdrawRefusal::Carried),
    ] {
        let before = ended(&pool, id).await;
        assert_eq!(refused(&pool, actor_id, &[id]).await, vec![(id, why)]);
        assert_eq!(ended(&pool, id).await, before);
    }

    let mut affinity = stance("alice", 5);
    affinity.body.family = Family::Affinity;
    let affinity = stage(&pool, actor_id, &affinity, 0).await;
    assert_eq!(
        withdrawn(&pool, actor_id, &[affinity]).await,
        vec![affinity]
    );
}

/// What declares a withdrawn write dies in the same step, an approved
/// dependent and a chain included, as behind any expired dependency. Those
/// ended by a dead dependency, not by their author, so they carry no
/// mark. A write behind another dead act waits for the collection.
///
/// A withdrawal expires what depends on it in the same step, unmarked, and nothing else.
/// ´claim:staged:a-withdrawal-takes-its-dependents-along´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawal_takes_its_dependents_along(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let dead = stance("alice", 0);
    let dead_id = stage(&pool, actor_id, &dead, 0).await;
    expire_regardless_of_sends(&pool, dead_id, 0).await;
    let elsewhere = stage(
        &pool,
        actor_id,
        &depending_on("alice", 1, dead.body.act_id()),
        0,
    )
    .await;

    let netted = stance("alice", 2);
    let netted_id = stage(&pool, actor_id, &netted, 0).await;
    let behind = depending_on("alice", 3, netted.body.act_id());
    let behind_id = stage(&pool, actor_id, &behind, 0).await;
    seal(&pool, behind_id, &behind, 61, true).await;
    let chained = stage(
        &pool,
        actor_id,
        &depending_on("alice", 4, behind.body.act_id()),
        0,
    )
    .await;

    assert_eq!(
        withdrawn(&pool, actor_id, &[netted_id]).await,
        vec![netted_id]
    );
    assert_eq!(ended(&pool, netted_id).await, ("expired".to_string(), true));
    for id in [behind_id, chained] {
        assert_eq!(ended(&pool, id).await, ("expired".to_string(), false));
    }
    assert_eq!(
        ended(&pool, elsewhere).await,
        ("awaiting_pre_sign".to_string(), false)
    );
}

/// A second withdrawal of one write is refused as expired and keeps the
/// first moment; a write named twice in one call is one write; naming none
/// is nothing to do.
///
/// A withdrawal happens once: a repeat is refused as expired, and a repeated id is one write.
/// ´claim:staged:a-withdrawal-happens-once´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawal_happens_once(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    let id = stage(&pool, actor_id, &stance("alice", 0), 0).await;
    assert_eq!(withdrawn(&pool, actor_id, &[]).await, Vec::<Uuid>::new());
    assert_eq!(withdrawn(&pool, actor_id, &[id, id]).await, vec![id]);
    let first = staged::load(&pool, id).await.expect("loads").withdrawn_at;

    assert_eq!(
        refused(&pool, actor_id, &[id]).await,
        vec![(id, WithdrawRefusal::Ended(StagedState::Expired))]
    );
    assert_eq!(
        staged::load(&pool, id).await.expect("loads").withdrawn_at,
        first
    );
}

/// The withdrawal and the send mark change one row, so whichever is first
/// decides, and the second sees it: a withdrawn write is never marked
/// sent, and a marked one is never withdrawn. Both orders are queued on
/// the held row, so neither reads before the other committed.
///
/// A withdrawal and an approval's send never both succeed, in either order.
/// ´claim:staged:a-withdrawal-and-a-send-never-both-succeed´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawal_and_a_send_never_both_succeed(pool: PgPool) {
    let actor_id = actor_at(&pool, "alice", "alice").await;
    for (seq, withdrawal_first) in [(0u8, true), (1, false)] {
        let p = stance("alice", u64::from(seq));
        let id = stage(&pool, actor_id, &p, 0).await;
        seal(&pool, id, &p, 70 + seq, false).await;
        let mut hold = pool.begin().await.expect("tx");
        sqlx::query("SELECT 1 FROM staged_writes WHERE id = $1 FOR UPDATE")
            .bind(id)
            .execute(&mut *hold)
            .await
            .expect("holds");

        let withdrawal = async {
            wait_for_lock_waiters(&pool, i64::from(!withdrawal_first)).await;
            staged::withdraw(&pool, actor_id, &[id]).await
        };
        let send = async {
            wait_for_lock_waiters(&pool, i64::from(withdrawal_first)).await;
            staged::mark_approval_sent(&pool, id, &[0x5A; 64], 2).await
        };
        let release = async {
            wait_for_lock_waiters(&pool, 2).await;
            hold.commit().await.expect("releases");
        };
        let (withdrawal, send, ()) = tokio::join!(withdrawal, send, release);
        let withdrawal = withdrawal.expect("answers");
        if withdrawal_first {
            assert!(matches!(withdrawal, Withdrawal::Withdrawn(_)));
            assert!(matches!(
                send,
                Err(StagedError::WrongState { actual, .. }) if actual == "expired"
            ));
            assert_eq!(ended(&pool, id).await, ("expired".to_string(), true));
        } else {
            send.expect("marks");
            assert!(matches!(
                withdrawal,
                Withdrawal::Refused(refusals)
                    if refusals == vec![(id, WithdrawRefusal::ApprovalLeft)]
            ));
            assert_eq!(
                approval_marks(&pool, id).await,
                ("awaiting_approval".to_string(), false, 1)
            );
        }
    }
}

/// A guarded write that finds its row elsewhere reads the row's state to
/// say so, while its own transaction is still open: on that transaction,
/// not on a second connection of the pool.
///
/// A missed transition is answered with the actual state on one pooled connection.
/// ´claim:staged:a-missed-transition-holds-one-connection´
#[sqlx::test(migrations = "../../migrations")]
async fn a_missed_transition_holds_one_connection(
    options: PgPoolOptions,
    connect: PgConnectOptions,
) {
    let pool = options.connect_with(connect.clone()).await.expect("pool");
    let actor = actor_at(&pool, "alice", "alice").await;
    let id = stage(&pool, actor, &proposal("alice", 0), 0).await;
    let expired = stage(&pool, actor, &proposal("alice", 1), 0).await;
    staged::expire_one(&pool, expired, 0)
        .await
        .expect("expires");

    let one = PgPoolOptions::new()
        .max_connections(1)
        .acquire_timeout(std::time::Duration::from_secs(5))
        .connect_with(connect)
        .await
        .expect("a pool of one");
    let missed = |result: Result<(), StagedError>, state: StagedState| match result {
        Err(StagedError::WrongState { actual, .. }) => assert_eq!(actual, state.as_str()),
        other => panic!("expected the actual state, got {other:?}"),
    };
    missed(
        staged::revert_to_pre_sign(&one, id).await,
        StagedState::AwaitingPreSign,
    );
    missed(
        staged::record_relaying(&one, id).await,
        StagedState::AwaitingPreSign,
    );
    missed(
        staged::expire_one(&one, expired, 0).await,
        StagedState::Expired,
    );
    assert!(matches!(
        staged::expire_one(&one, Uuid::new_v4(), 0).await,
        Err(StagedError::NotFound(_))
    ));
}
