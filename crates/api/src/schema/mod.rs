//! ´mod:module:schema´
//!
//! The GraphQL schema — the exported `schema.graphql` is generated from
//! here and is the frontend contract (checked in, CI-diffed; Apollo
//! Kotlin and GraphQL Code Generator both generate from it).
//!
//! Slice 1's surface: onboarding and the applicant flow, sessions and
//! credentials, invite links, and the client-signed write path's relay
//! legs (api-spec.md).

pub mod app_versions;
pub mod faults;
pub mod feed;
pub mod legal;
mod mutation;
pub mod notifications;
mod query;
pub mod ranked_search;
mod refusal;
pub mod trace;
pub mod types;

use std::sync::Arc;

use async_graphql::{EmptySubscription, Schema};
use postgres_store::PgPool;

pub use mutation::Mutation;
/// Every transactional mail the resolvers compose, for the mailer's
/// per-kind tests.
#[cfg(test)]
pub(crate) use mutation::{
    code_mail, deletion_mail, link_mail, recovery_code_replaced_mail, reset_mail,
};
pub use query::Query;

use crate::attempts::{AttemptLimiter, AttemptRateLimit};
use crate::auth::AuthConfig;
use crate::breach::BreachCorpus;
use crate::l1::StandInBoundary;
use crate::mailer::{Mailer, WebOrigin};
use crate::media::{BlobStore, MediaAreas, MediaConfig};
use crate::onboarding::OnboardingConfig;
use crate::ranker_pod::RankerClient;
use crate::ratelimit::RateLimitConfig;
use crate::write_gate::WriteGate;
use feed::SliceReadLog;

pub type ApiSchema = Schema<Query, Mutation, EmptySubscription>;

/// Everything the resolvers reach through the schema context.
pub struct ApiContext {
    pub pool: PgPool,
    pub boundary: StandInBoundary,
    pub auth: AuthConfig,
    pub mailer: Arc<dyn Mailer>,
    pub web_origin: WebOrigin,
    pub onboarding: OnboardingConfig,
    pub rate_limits: RateLimitConfig,
    pub breach: Arc<dyn BreachCorpus>,
    pub media: MediaConfig,
    /// The media service's three areas, as clients. Bytes never live in
    /// this process — the store is its own container with its own
    /// lifecycle. The live store is also in the context on its own, as
    /// the `Arc<dyn BlobStore>` the upload legs write to; it is this
    /// value's `live`, so the two can never name different stores.
    pub areas: MediaAreas,
    /// The server ranker pod, as a client. Ranking never runs in this
    /// process; `feedRanking` relays to it.
    pub ranker: RankerClient,
    /// The slice supply's per-(viewer, epoch) read log (perf watch P-7).
    pub slice_reads: SliceReadLog,
    /// The attempt rate limit's state, charged before every root field
    /// ([`crate::attempts`]); the upload part route shares it.
    pub attempts: AttemptLimiter,
}

/// The total complexity one request may carry, under both postures
/// ([`QueryBudgets`]).
pub const COMPLEXITY_CEILING: usize = 70_000;

/// How many reach reads one request may carry — one per root field or
/// alias of `feedSlice`, `feedRanking`, `feedTrace` and
/// `search(order: RANKED)`.
///
/// No client operation carries more than one; two leave room for a
/// miner pairing reads, and nothing more is ever needed in one request.
pub const REACH_READS_PER_REQUEST: usize = 2;

/// The complexity a reach read charges on top of its selection
/// ([`reach_read_cost`]).
///
/// Complexity otherwise counts rows and fields, and a reach read's work
/// is neither: it walks the viewer's whole reach — every leg the walk
/// can follow at the pinned epoch, before any page is cut — or relays
/// to the ranker container, which reads that reach back through the
/// slice. Its cost grows with the network, not with the selection, so
/// no row count prices it. It is priced instead as a share of the
/// ceiling: just over a third, so [`REACH_READS_PER_REQUEST`] fit in
/// one request and one more is refused as too complex, whatever the
/// aliases.
pub const REACH_READ_COST: usize = COMPLEXITY_CEILING / (REACH_READS_PER_REQUEST + 1) + 1;

/// What a reach read charges: [`REACH_READ_COST`] plus its selection.
pub fn reach_read_cost(child_complexity: usize) -> usize {
    REACH_READ_COST + child_complexity
}

/// The per-query demand budgets (roadmap.md slice 1.1; api-spec.md
/// "Query budgets"), enforced in validation before any resolver runs:
/// depth caps nesting, complexity caps total field count with
/// connection fields priced at page size × item cost
/// (`types::connection_cost`) and author-owned fold lists at their
/// stated bound (`types::fold_cost`). A tripped budget is a
/// message-only validation error.
///
/// Both numbers are measured, not chosen: the ceilings below come from
/// replaying every committed client document against this schema.
/// `tests/client_operations.rs` fails by operation name if either
/// posture stops admitting one, and re-measures the corpus by bisection
/// so a document growing into the headroom fails before it grows past
/// the ceiling. The heaviest operation either client sends is the
/// Android history page at **29 603** complexity and **9** levels,
/// under the guard's 1.4×-headroom limit of 50 000; the standard
/// introspection query is cheap (181) but deep (13).
#[derive(Debug, Clone, Copy)]
pub struct QueryBudgets {
    pub depth: usize,
    pub complexity: usize,
    pub introspection_enabled: bool,
}

impl QueryBudgets {
    /// The production posture: introspection off — the schema is
    /// already public as the checked-in `schema.graphql`.
    ///
    /// 70 000 clears the heaviest client operation (29 603) above the
    /// required 1.4× (41 445), and its third is the price of a reach read
    /// ([`REACH_READ_COST`]) — and 15 levels clear the deepest content read (9)
    /// with six to spare.
    pub fn release() -> Self {
        Self {
            depth: 15,
            complexity: COMPLEXITY_CEILING,
            introspection_enabled: false,
        }
    }

    /// The dev posture: the same ceilings, introspection on for the
    /// playground.
    ///
    /// The ceilings are deliberately identical. A dev posture looser
    /// than release stops being a preview of it — a client document
    /// can then sail through every dev build and be refused only in
    /// production, which is exactly how the release ceiling went a
    /// whole slice without admitting the clients' own reads. Depth 15
    /// is held above what the content corpus alone would need, because
    /// introspection needs 13 `ofType` levels; its complexity is
    /// smaller than any content read's.
    pub fn dev() -> Self {
        Self {
            depth: 15,
            complexity: COMPLEXITY_CEILING,
            introspection_enabled: true,
        }
    }
}

/// Builds the executable schema with the live handles attached: dev
/// budgets in debug builds (the playground needs introspection),
/// release budgets otherwise.
pub fn build(ctx: ApiContext) -> ApiSchema {
    let budgets = if cfg!(debug_assertions) {
        QueryBudgets::dev()
    } else {
        QueryBudgets::release()
    };
    build_with(ctx, budgets)
}

/// Builds the schema under explicit budgets — the seam the budget tests
/// drive both postures through. Every posture collapses server faults to
/// `INTERNAL` ([`faults`]).
pub fn build_with(ctx: ApiContext, budgets: QueryBudgets) -> ApiSchema {
    let loaders = crate::loaders::NodeLoaders::new(ctx.pool.clone());
    let mut builder = Schema::build(Query, Mutation, EmptySubscription)
        .data(loaders.posts)
        .data(loaders.comments)
        .data(loaders.actors)
        .data(loaders.actors_by_id)
        .data(loaders.post_galleries)
        .data(loaders.comment_galleries)
        .data(loaders.media)
        .data(loaders.payload_states)
        .data(loaders.post_removals)
        .data(loaders.comment_removals)
        .data(loaders.account_removals)
        .data(loaders.severing_records)
        .data(loaders.record_acts)
        .data(loaders.epoch_instants)
        .data(loaders.bookmarks)
        .data(loaders.thread_posts)
        .data(loaders.reference_counts)
        .data(loaders.guest_stances)
        .data(loaders.viewer_stances)
        .data(ctx.pool)
        .data(ctx.boundary)
        .data(ctx.auth)
        .data(ctx.mailer)
        .data(ctx.web_origin)
        .data(ctx.onboarding)
        .data(ctx.rate_limits)
        .data(ctx.breach)
        .data(ctx.media)
        .data::<Arc<dyn BlobStore>>(ctx.areas.live.clone())
        .data(ctx.areas)
        .data(ctx.ranker)
        .data(ctx.slice_reads)
        .limit_depth(budgets.depth)
        .limit_complexity(budgets.complexity)
        .extension(AttemptRateLimit(ctx.attempts))
        .extension(WriteGate)
        .extension(faults::InternalFaults);
    if !budgets.introspection_enabled {
        builder = builder.disable_introspection();
    }
    builder.finish()
}

/// The schema's SDL — what `schema.graphql` must contain.
pub fn sdl() -> String {
    Schema::build(Query, Mutation, EmptySubscription)
        .finish()
        .sdl()
}
