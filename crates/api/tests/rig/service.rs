//! ´mod:module:service´
//!
//! The service-level rig: the stand-in behind its L1 boundary over a
//! throwaway database, with no router in front. The path suites call the
//! api's own functions on it, where `WireRig` goes through HTTP.

use api::l1::{L1Boundary, StandInBoundary};
use api::media::MediaAreas;
use common::l1::client::ActorKey;
use common::l1::proposal::PreSigned;
use l1_standin::{StandIn, StandInConfig};
use postgres_store::staged::{self, PreSignedParts};
use postgres_store::{PgPool, genesis, mirror};
use uuid::Uuid;

/// The staged-write GC bound the service-level suites stage and ingest
/// under.
pub const GC: i64 = 8;

/// The staging terms of those suites: that GC bound, no rate limit.
pub const STAGING: api::prepare::Staging = api::prepare::Staging::unlimited(GC);

/// A device's and an operator's hands on the write path, without the
/// transport: fund an actor, sign a staged write, close an epoch.
pub struct ServiceRig {
    pub pool: PgPool,
    pub standin: StandIn,
    pub boundary: StandInBoundary,
    /// The media stores, in process and empty.
    pub areas: MediaAreas,
}

impl ServiceRig {
    pub fn new(pool: PgPool) -> Self {
        let standin = StandIn::new(pool.clone(), StandInConfig::default());
        Self::over(pool, standin)
    }

    /// A rig on a stand-in that already serves something else, such as
    /// the router of a suite that also reads over HTTP.
    pub fn over(pool: PgPool, standin: StandIn) -> Self {
        let boundary = StandInBoundary(standin.clone());
        Self {
            pool,
            standin,
            boundary,
            areas: MediaAreas::in_memory(),
        }
    }

    /// A funded user with an actors row and nothing else: no login, no
    /// profile version.
    pub async fn funded_actor(&self, handle: &str) -> (Uuid, ActorKey) {
        let key = ActorKey::generate();
        let id = Uuid::new_v4();
        let mut conn = self.pool.acquire().await.expect("conn");
        genesis::insert_actor(
            &mut conn,
            id,
            "user",
            handle,
            &key.public_key_bytes(),
            &key.address(),
        )
        .await
        .expect("actor row");
        self.standin
            .credit_burn(&key.address(), 10_000_000)
            .await
            .expect("burn");
        (id, key)
    }

    /// Runs the device's two signing steps against a prepared staged
    /// write, leaving it relaying.
    pub async fn sign_and_relay(&self, id: Uuid, key: &ActorKey) {
        let write = staged::load(&self.pool, id).await.expect("loads");
        let pre = PreSigned::sign(key, write.proposal);
        let parts = PreSignedParts::from(&pre);
        let sealed = api::relay::submit_pre_signed(&self.boundary, &self.pool, id, parts)
            .await
            .expect("seals");
        let host_key = self.boundary.host_public_key().await.expect("host key");
        let witness = pre.approve(key, &sealed, &host_key).expect("approves");
        api::relay::submit_approval(&self.boundary, &self.pool, id, witness.approval_signature)
            .await
            .expect("relays");
    }

    /// Closes the epoch and runs the ingestion pass, which must promote
    /// everything it lands.
    pub async fn close_and_ingest(&self) -> api::ingest::IngestOutcome {
        let outcome = self.close_and_ingest_raw().await;
        assert!(
            outcome.promotion_failures.is_empty(),
            "confirm-side promotion failed: {:?}",
            outcome.promotion_failures
        );
        outcome
    }

    /// `close_and_ingest` for a pass whose promotions may fail: the
    /// caller reads the outcome.
    pub async fn close_and_ingest_raw(&self) -> api::ingest::IngestOutcome {
        self.standin.close_epoch().await.expect("closes");
        api::ingest::ingest_pending(&self.boundary, &self.pool, GC)
            .await
            .expect("ingests")
    }

    /// Leaves the closed epoch's staged writes stranded: their records are
    /// mirrored and the cursor stands past them, while the rows still read
    /// `relaying` and their display rows are pending. The mark is taken
    /// back by hand, so the state is the same whether or not mirroring an
    /// epoch marks its writes. Returns the stranded writes' ids.
    pub async fn close_and_strand(&self) -> Vec<Uuid> {
        self.standin.close_epoch().await.expect("closes");
        let cursor = mirror::last_ingested_epoch(&self.pool)
            .await
            .expect("reads cursor");
        for package in &self
            .boundary
            .epochs_since(cursor)
            .await
            .expect("reads epochs")
        {
            mirror::ingest_epoch(&self.pool, package)
                .await
                .expect("mirrors");
        }
        sqlx::query_scalar(
            "UPDATE staged_writes SET state = 'relaying'
             WHERE state IN ('relaying', 'landed')
               AND act_id IN (SELECT record_id FROM mirror_records WHERE epoch > $1)
             RETURNING id",
        )
        .bind(cursor)
        .fetch_all(&self.pool)
        .await
        .expect("strands")
    }

    /// The first half of an ingestion pass alone (`ingest::ingest_pending`
    /// up to its promotions): every epoch since the cursor mirrored and its
    /// staged writes marked landed, and then the pass stops — as one does
    /// when a later epoch's step fails, or the process ends, before the
    /// confirm-side promotions run. A request served between the two halves
    /// finds the record in the mirror and its write landed, while its
    /// display row is still pending. Returns the promoted writes, for a
    /// late promotion.
    pub async fn close_and_mirror_unpromoted(&self) -> Vec<staged::PromotedWrite> {
        self.standin.close_epoch().await.expect("closes");
        let cursor = mirror::last_ingested_epoch(&self.pool)
            .await
            .expect("reads cursor");
        let packages = self
            .boundary
            .epochs_since(cursor)
            .await
            .expect("reads epochs");
        let mut promoted = Vec::new();
        for package in &packages {
            mirror::ingest_epoch(&self.pool, package)
                .await
                .expect("mirrors");
            promoted.extend(
                staged::promote_landed(&self.pool, package.epoch)
                    .await
                    .expect("promotes"),
            );
        }
        promoted
    }
}
