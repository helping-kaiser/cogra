//! ´mod:module:operator-removal´
//!
//! The executor of CoGra's own removal of one post or comment
//! (erasure.md §5; data-model.md `content_removals`).

use postgres_store::PgPool;
use uuid::Uuid;

use crate::l1::L1Boundary;
use crate::media::MediaAreas;

/// What one tick did, each piece by its id.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Tick {
    pub finished: Vec<Uuid>,
    pub still_read: Vec<Uuid>,
    pub failed: Vec<Uuid>,
}

/// One executor tick.
pub async fn tick<B: L1Boundary>(
    _boundary: &B,
    _pool: &PgPool,
    _areas: &MediaAreas,
) -> Result<Tick, sqlx::Error> {
    Ok(Tick::default())
}
