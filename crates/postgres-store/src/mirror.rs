//! ´mod:module:mirror´
//!
//! The record mirror: appends published epoch packages and advances the
//! epoch cursor in one transaction (data-model.md "The record mirror";
//! architecture.md "Record ingestion").
//!
//! The mirror may lag L1, must never diverge, and is fully rebuildable
//! from the published ordered sequence — nothing here is authoritative and
//! no row is ever precious.

use common::l1::census::Family;
use common::l1::handshake::{
    ApprovalForm, EMPTY_BOUNDARY, EpochPackage, MalformedOrder, PublishedRecord,
};

use sqlx::PgPool;

#[derive(Debug, thiserror::Error)]
pub enum MirrorError {
    /// Ingestion is strictly sequential: the next epoch is cursor + 1.
    #[error("epoch {got} does not follow the cursor ({cursor})")]
    OutOfOrder { got: i64, cursor: i64 },
    /// The package has no order of record — an epoch 0, a position outside
    /// 1..=|𝒬_k|, a repeat or a gap (layer1-interface.md §7.2) — and is
    /// refused before anything is written. Ingestion stops there, loudly,
    /// rather than mirror a malformed certificate.
    #[error("epoch package refused: {0}")]
    Unordered(#[from] MalformedOrder),
    /// A record names a formation edition or frame version the mirror's integer column
    /// cannot hold; refused before anything is written rather than stored
    /// as another number.
    #[error(
        "record {record} names formation edition or frame version {edition}, beyond the stored range"
    )]
    EditionOutOfRange { record: String, edition: u64 },
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
}

impl From<crate::content::ContentError> for MirrorError {
    fn from(e: crate::content::ContentError) -> Self {
        match e {
            crate::content::ContentError::Storage(e) => Self::Storage(e),
        }
    }
}

/// The last fully-ingested epoch; 0, the empty boundary, when nothing has
/// been ingested — epochs number from 1.
pub async fn last_ingested_epoch(pool: &PgPool) -> Result<i64, MirrorError> {
    Ok(
        sqlx::query_scalar!("SELECT last_epoch FROM mirror_epoch_cursor WHERE singleton")
            .fetch_one(pool)
            .await?,
    )
}

/// Appends one published epoch and advances the cursor, atomically. The
/// cursor is re-read under the transaction so concurrent ingestors cannot
/// double-append. The notification rows the epoch's records address are
/// written in the same transaction (`notifications::write_for_epoch`), so
/// they commit with the epoch: a crash between epochs skips none, and a
/// replay writes none twice.
///
/// A leg's domain, mask, and tier are family-fixed and come from the
/// census, never from the package (`common::l1::census`). A leg the census
/// does not describe cannot occur in a census-valid package; one that
/// appears is ingested with minimal fallback metadata and logged loudly,
/// because a published record is never dropped.
///
/// It is also *marked*. Fallback metadata is invented, and the mirror is
/// the store that must never diverge, so the invention has to be a fact a
/// reader can see rather than a value indistinguishable from census
/// truth: parameter folds skip a marked leg and the record read carries
/// the mark. Ingestion still never stalls on one.
/// One package flattened into the parallel arrays `unnest` zips back into
/// rows — two statements for a whole epoch instead of one per record and
/// one per leg.
///
/// The shape is chosen for the rebuild rather than for a live tick: the
/// mirror is replayed from the whole published sequence, so this loop's
/// per-row round trip would be paid again for every record ever landed,
/// every time the mirror is rebuilt.
#[derive(Default)]
struct PackageRows {
    record_id: Vec<String>,
    family: Vec<String>,
    author: Vec<String>,
    epoch: Vec<i64>,
    act_time: Vec<i64>,
    position: Vec<i64>,
    payload_witness: Vec<Vec<u8>>,
    floor: FloorRows,
    leg_record_id: Vec<String>,
    leg_role: Vec<String>,
    leg_source: Vec<String>,
    leg_target: Vec<String>,
    leg_p_d: Vec<f64>,
    leg_p_i: Vec<f64>,
    leg_domain: Vec<String>,
    leg_mask_a00: Vec<bool>,
    leg_mask_a01: Vec<bool>,
    leg_mask_a10: Vec<bool>,
    leg_mask_a11: Vec<bool>,
    leg_tier: Vec<String>,
    leg_tau: Vec<f64>,
    leg_family: Vec<String>,
    leg_epoch: Vec<i64>,
    leg_act_time: Vec<i64>,
    leg_position: Vec<i64>,
    leg_census_unknown: Vec<bool>,
}

/// The replay-floor columns of a set of records (data-model.md "The record
/// mirror"), as parallel arrays: both members of each published record —
/// the act's approval and the seal attestation beside it — everything it
/// holds so that its signatures and its formation verify, beside the
/// content commitment.
#[derive(Default)]
struct FloorRows {
    record_id: Vec<String>,
    body: Vec<Vec<u8>>,
    author_pubkey: Vec<Vec<u8>>,
    pre_commitment: Vec<Vec<u8>>,
    pre_signature: Vec<Vec<u8>>,
    dependency_commitment: Vec<Vec<u8>>,
    content_edition: Vec<i64>,
    dependency_edition: Vec<i64>,
    seal_version: Vec<i64>,
    host_seal: Vec<Vec<u8>>,
    approval_signature: Vec<Vec<u8>>,
}

impl FloorRows {
    fn push(&mut self, record: &PublishedRecord) -> Result<(), MirrorError> {
        let approval = &record.approval;
        let attestation = &record.attestation;
        let edition = |edition: u64| {
            i64::try_from(edition).map_err(|_| MirrorError::EditionOutOfRange {
                record: record.act_id.to_string(),
                edition,
            })
        };
        let content_edition = edition(attestation.content_edition)?;
        let dependency_edition = edition(attestation.dependency_edition)?;
        let seal_version = edition(attestation.seal_version)?;
        self.record_id.push(record.act_id.to_string());
        self.body.push(approval.body.canonical_bytes());
        self.author_pubkey.push(approval.author_pubkey.clone());
        self.pre_commitment.push(attestation.pre_commitment.clone());
        self.pre_signature.push(attestation.pre_signature.clone());
        self.dependency_commitment
            .push(approval.dependency_commitment.clone());
        self.content_edition.push(content_edition);
        self.dependency_edition.push(dependency_edition);
        self.seal_version.push(seal_version);
        self.host_seal.push(attestation.host_seal.clone());
        self.approval_signature
            .push(approval.approval_signature.clone());
        Ok(())
    }
}

impl PackageRows {
    fn build(package: &EpochPackage) -> Result<Self, MirrorError> {
        let mut rows = Self::default();
        for record in &package.records {
            let act_id = record.act_id.to_string();
            rows.record_id.push(act_id.clone());
            rows.family.push(record.family.as_str().to_string());
            rows.author.push(record.author.clone());
            rows.epoch.push(record.epoch);
            rows.act_time.push(record.act_time);
            rows.position.push(record.position);
            rows.payload_witness.push(record.payload_witness.clone());
            rows.floor.push(record)?;
            for leg in &record.legs {
                let spec = record
                    .family
                    .legs()
                    .iter()
                    .find(|s| s.role == leg.role)
                    .copied();
                let (domain, mask, tier, census_unknown) = match spec {
                    Some(s) => (s.domain.as_str(), s.mask, s.tier.as_str(), false),
                    None => {
                        tracing::error!(
                            record = %record.act_id,
                            family = record.family.as_str(),
                            role = leg.role.as_str(),
                            "no census leg spec; ingesting with minimal fallback metadata"
                        );
                        ("minimal", [false, false, false, true], "marginal", true)
                    }
                };
                rows.leg_record_id.push(act_id.clone());
                rows.leg_role.push(leg.role.as_str().to_string());
                rows.leg_source.push(leg.source.to_string());
                rows.leg_target.push(leg.target.to_string());
                rows.leg_p_d.push(leg.p_d);
                rows.leg_p_i.push(leg.p_i);
                rows.leg_domain.push(domain.to_string());
                rows.leg_mask_a00.push(mask[0]);
                rows.leg_mask_a01.push(mask[1]);
                rows.leg_mask_a10.push(mask[2]);
                rows.leg_mask_a11.push(mask[3]);
                rows.leg_tier.push(tier.to_string());
                rows.leg_tau.push(leg.tau);
                rows.leg_family.push(record.family.as_str().to_string());
                rows.leg_epoch.push(record.epoch);
                rows.leg_act_time.push(record.act_time);
                rows.leg_position.push(record.position);
                rows.leg_census_unknown.push(census_unknown);
            }
        }
        Ok(rows)
    }
}

/// Appends one epoch to the mirror and moves the cursor to it, marking the
/// staged writes whose records it holds `landed` in the same transaction
/// (`staged::promote_landed`) and returning them for the flows that run on
/// landing.
///
/// The payload mark is CoGra's, read off its own carriage: the published
/// record carries none, and a host that never holds the content pair
/// cannot tell an empty payload from a full one (layer1-interface.md §8.2,
/// "Verified act"; §8.4, "Payload state"). A record is marked exactly when
/// its act has a carriage row, full or reduced — a full-empty payload has
/// none. The staged carriage of the epoch's acts is promoted ahead of the
/// records, on this transaction, so the mark every fold and notification
/// reads is set before the record is visible; on a rebuild the carriage already stands
/// and the same marks come back (`content::promote_staged_carriage`).
pub async fn ingest_epoch(
    pool: &PgPool,
    package: &EpochPackage,
) -> Result<Vec<crate::staged::PromotedWrite>, MirrorError> {
    package.check_order_of_record()?;
    let mut tx = pool.begin().await?;
    let cursor = sqlx::query_scalar!(
        "SELECT last_epoch FROM mirror_epoch_cursor WHERE singleton FOR UPDATE"
    )
    .fetch_one(&mut *tx)
    .await?;
    if package.epoch != cursor + 1 {
        return Err(MirrorError::OutOfOrder {
            got: package.epoch,
            cursor,
        });
    }
    let rows = PackageRows::build(package)?;
    let landed = crate::staged::promote_landed(&mut tx, &rows.record_id).await?;
    crate::content::promote_staged_carriage(&mut tx, &rows.record_id).await?;
    let floor = &rows.floor;
    sqlx::query!(
        "INSERT INTO mirror_records
             (record_id, family, author, epoch, act_time, position,
              payload_marked, payload_witness,
              body, author_pubkey, pre_commitment, pre_signature, dependency_commitment,
              content_edition, dependency_edition, seal_version, host_seal,
              approval_signature)
         SELECT r.record_id, r.family, r.author, r.epoch, r.act_time, r.position,
                EXISTS (SELECT 1 FROM act_payloads c WHERE c.act_id = r.record_id),
                r.payload_witness,
                r.body, r.author_pubkey, r.pre_commitment, r.pre_signature,
                r.dependency_commitment, r.content_edition, r.dependency_edition,
                r.seal_version, r.host_seal, r.approval_signature
         FROM unnest($1::text[], $2::text[], $3::text[], $4::bigint[],
                     $5::bigint[], $6::bigint[], $7::bytea[],
                     $8::bytea[], $9::bytea[], $10::bytea[], $11::bytea[], $12::bytea[],
                     $13::bigint[], $14::bigint[], $15::bigint[], $16::bytea[], $17::bytea[])
              AS r(record_id, family, author, epoch, act_time, position, payload_witness,
                   body, author_pubkey, pre_commitment, pre_signature, dependency_commitment,
                   content_edition, dependency_edition, seal_version, host_seal,
                   approval_signature)",
        &rows.record_id,
        &rows.family,
        &rows.author,
        &rows.epoch,
        &rows.act_time,
        &rows.position,
        &rows.payload_witness,
        &floor.body,
        &floor.author_pubkey,
        &floor.pre_commitment,
        &floor.pre_signature,
        &floor.dependency_commitment,
        &floor.content_edition,
        &floor.dependency_edition,
        &floor.seal_version,
        &floor.host_seal,
        &floor.approval_signature,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "INSERT INTO mirror_record_legs
             (record_id, leg, source, target, p_d, p_i,
              domain, mask_a00, mask_a01, mask_a10, mask_a11, tier,
              tau, family, epoch, act_time, position, census_unknown)
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[],
                              $5::float8[], $6::float8[], $7::text[],
                              $8::boolean[], $9::boolean[], $10::boolean[],
                              $11::boolean[], $12::text[], $13::float8[],
                              $14::text[], $15::bigint[], $16::bigint[],
                              $17::bigint[], $18::boolean[])",
        &rows.leg_record_id,
        &rows.leg_role,
        &rows.leg_source,
        &rows.leg_target,
        &rows.leg_p_d,
        &rows.leg_p_i,
        &rows.leg_domain,
        &rows.leg_mask_a00,
        &rows.leg_mask_a01,
        &rows.leg_mask_a10,
        &rows.leg_mask_a11,
        &rows.leg_tier,
        &rows.leg_tau,
        &rows.leg_family,
        &rows.leg_epoch,
        &rows.leg_act_time,
        &rows.leg_position,
        &rows.leg_census_unknown,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "INSERT INTO mirror_epochs (epoch, asserted_at, approval_form) VALUES ($1, $2, $3)",
        package.epoch,
        package.asserted_at,
        package.closure.approval_form.number(),
    )
    .execute(&mut *tx)
    .await?;
    crate::notifications::write_for_epoch(&mut tx, package.epoch).await?;
    sqlx::query!(
        "UPDATE mirror_epoch_cursor SET last_epoch = $1 WHERE singleton",
        package.epoch,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(landed)
}

/// Whether any accepted record of the family by the author is in the
/// mirror (the genesis gate reads this — architecture.md
/// "Genesis bootstrap").
pub async fn has_record_by(
    pool: &PgPool,
    author: &str,
    family: Family,
) -> Result<bool, MirrorError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM mirror_records WHERE author = $1 AND family = $2
           ) AS "exists!""#,
        author,
        family.as_str(),
    )
    .fetch_one(pool)
    .await?)
}

/// Record identifiers in one epoch, in authoritative order (tests and the
/// dev CLI read this).
pub async fn record_ids_in_epoch(pool: &PgPool, epoch: i64) -> Result<Vec<String>, MirrorError> {
    Ok(sqlx::query_scalar!(
        "SELECT record_id FROM mirror_records WHERE epoch = $1 ORDER BY position",
        epoch,
    )
    .fetch_all(pool)
    .await?)
}

/// One mirror record's identity and key of record (the slice-1 read
/// surface; the full record read arrives with the content slice).
#[derive(Debug, Clone)]
pub struct RecordMeta {
    pub record_id: String,
    pub family: String,
    pub epoch: i64,
    pub position: i64,
}

impl RecordMeta {
    /// The key of record a display row promoted from this record stamps.
    pub fn landing(&self) -> crate::content::LandingOrder {
        crate::content::LandingOrder {
            landed_epoch: self.epoch,
            position: self.position,
        }
    }
}

pub async fn record_meta(
    pool: &PgPool,
    record_id: &str,
) -> Result<Option<RecordMeta>, MirrorError> {
    Ok(sqlx::query!(
        "SELECT record_id, family, epoch, position
         FROM mirror_records WHERE record_id = $1",
        record_id,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| RecordMeta {
        record_id: r.record_id,
        family: r.family,
        epoch: r.epoch,
        position: r.position,
    }))
}

/// One accepted record as the public chronicle serves it (api-spec "The
/// record"): the mirror row plus its legs.
#[derive(Debug, Clone)]
pub struct RecordFull {
    pub record_id: String,
    pub family: String,
    pub author: String,
    pub epoch: i64,
    pub act_time: i64,
    pub position: i64,
    pub payload_marked: bool,
    pub payload_witness: Vec<u8>,
    pub legs: Vec<RecordLeg>,
}

#[derive(Debug, Clone)]
pub struct RecordLeg {
    pub leg: String,
    pub source: String,
    pub target: String,
    pub p_d: f64,
    pub p_i: f64,
    /// τ_e, the host-cached edge-projection maturity, frozen at landing.
    pub tau: f64,
    /// True when ingestion had no census spec for this leg's role and
    /// wrote fallback domain, mask and tier. The parameters are the
    /// record's own; the family-fixed metadata beside them is invented.
    pub census_unknown: bool,
}

impl RecordFull {
    /// The far end of a binary act, or the middle node the A leg enters
    /// on a hyper act (api-spec `Record.target`).
    pub fn target(&self) -> Option<&RecordLeg> {
        self.legs.iter().find(|l| l.leg == "binary" || l.leg == "a")
    }

    /// The terminal leg's node — hyper acts only.
    pub fn terminal(&self) -> Option<&RecordLeg> {
        self.legs.iter().find(|l| l.leg == "t")
    }
}

/// Filters for the `records` chronicle query — each is conjunctive;
/// None means unfiltered. `target` matches the binary/A leg (the
/// record's target in the api-spec sense); `terminal` matches the T leg.
#[derive(Debug, Clone, Default)]
pub struct RecordFilter {
    pub author: Option<String>,
    pub target: Option<String>,
    pub terminal: Option<String>,
    pub family: Option<String>,
    pub payload_marked: Option<bool>,
    pub since_epoch: Option<i64>,
    pub until_epoch: Option<i64>,
    /// Node-anchored traversal (api-spec `Node.outgoingRecords` /
    /// `incomingRecords`): the record has a leg incident on the anchor,
    /// on the end the direction names.
    pub anchor: Option<NodeAnchor>,
    /// Sign of the record's authored `p_d`, read off the leg the API
    /// exposes as `Record.pDirected` — the binary/A leg.
    pub p_directed_sign: Option<Sign>,
    /// Sign of the record's authored `p_i`, read off the same leg.
    pub p_interest_sign: Option<Sign>,
    /// Whether the record is a genesis — see [`genesis_records`] for the
    /// reading, which this filter shares clause for clause: `Some(true)`
    /// keeps only genesis records (a post's Publish, never its edits),
    /// `Some(false)` only the rest.
    pub genesis: Option<bool>,
}

/// One end of a leg, as a traversal anchors on it: `Outgoing` walks the
/// legs the node is the source of, `Incoming` the legs it is the target
/// of. The legs of an act run author → target on a binary act and
/// author → middle → terminal on a hyper one (layer1-interface.md §9.6),
/// so this is the edge direction a graph walk sees.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Direction {
    Outgoing,
    Incoming,
}

/// A node-anchored traversal: the identifiers the anchor node answers to,
/// which end of the leg it sits on, and an optional kind for the node at
/// the leg's far end.
///
/// `ids` is a set because an actor is one anchoring under two identifiers
/// — `addr:a` and `prof:a` are the Actor and the Profile of one atom
/// (layer1-interface.md §8.1) — so a walk rooted at a person must follow
/// both.
#[derive(Debug, Clone)]
pub struct NodeAnchor {
    pub ids: Vec<String>,
    pub direction: Direction,
    pub far_kind: Option<NodeKind>,
}

/// The sign of an authored parameter (api-spec `Sign`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sign {
    Positive,
    Negative,
    Zero,
}

impl Sign {
    pub fn as_str(self) -> &'static str {
        match self {
            Sign::Positive => "positive",
            Sign::Negative => "negative",
            Sign::Zero => "zero",
        }
    }
}

/// The kind of a node at a leg's far end (api-spec `NodeKind`).
///
/// A node's kind is what CoGra types the identifier as, which is the same
/// question `nodes::resolve_id` answers on the read path: the identifier
/// grammar decides the classes L1 itself separates (a Type is any `name:`
/// node), and the L2 rows decide the ones it does not — `mint:` says
/// "minted", never whether the minted Content node is a Post. A kind
/// whose slice carries no rows yet therefore matches nothing, the same
/// empty answer an unresolvable id gets.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NodeKind {
    User,
    Collective,
    Post,
    Comment,
    Chat,
    ChatMessage,
    Item,
    Hashtag,
    Proposal,
    Campaign,
    Offer,
}

impl NodeKind {
    pub fn as_str(self) -> &'static str {
        match self {
            NodeKind::User => "user",
            NodeKind::Collective => "collective",
            NodeKind::Post => "post",
            NodeKind::Comment => "comment",
            NodeKind::Chat => "chat",
            NodeKind::ChatMessage => "chat_message",
            NodeKind::Item => "item",
            NodeKind::Hashtag => "hashtag",
            NodeKind::Proposal => "proposal",
            NodeKind::Campaign => "campaign",
            NodeKind::Offer => "offer",
        }
    }
}

/// One record by its identifier, with legs; None when the mirror does
/// not hold it.
pub async fn record_full(
    pool: &PgPool,
    record_id: &str,
) -> Result<Option<RecordFull>, MirrorError> {
    let Some(row) = sqlx::query!(
        "SELECT record_id, family, author, epoch, act_time, position,
                payload_marked, payload_witness
         FROM mirror_records WHERE record_id = $1",
        record_id,
    )
    .fetch_optional(pool)
    .await?
    else {
        return Ok(None);
    };
    let legs = legs_for(pool, std::slice::from_ref(&row.record_id))
        .await?
        .into_iter()
        .map(|l| l.leg)
        .collect();
    Ok(Some(RecordFull {
        record_id: row.record_id,
        family: row.family,
        author: row.author,
        epoch: row.epoch,
        act_time: row.act_time,
        position: row.position,
        payload_marked: row.payload_marked,
        payload_witness: row.payload_witness,
        legs,
    }))
}

/// The published witness of one record, read on the caller's connection;
/// None when the mirror does not hold it. A redaction reads it inside its
/// own transaction, so it never holds a second pooled connection while
/// its first one waits.
pub async fn payload_witness(
    conn: &mut sqlx::PgConnection,
    record_id: &str,
) -> Result<Option<Vec<u8>>, MirrorError> {
    Ok(sqlx::query_scalar!(
        "SELECT payload_witness FROM mirror_records WHERE record_id = $1",
        record_id,
    )
    .fetch_optional(conn)
    .await?)
}

/// One accepted act of a revision chain, with the landing coordinates
/// its version row carries.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChainRecord {
    pub record_id: String,
    pub epoch: i64,
    pub position: i64,
}

/// Every accepted act of one author's revision chain on one node, oldest
/// first: the genesis act that minted it and each edit after it.
///
/// A chain act is an act of the node's own family whose own leg targets
/// the node — the genesis act's target *is* the node's identifier, and an
/// edit names it (post.md §4) — the same selection [`chain_head`] takes
/// the newest of. A reply is not part of its parent's chain: its own leg
/// targets the reply's mint, and the parent is its middle.
pub async fn chain_records(
    conn: &mut sqlx::PgConnection,
    author: &str,
    family: Family,
    node: &str,
) -> Result<Vec<ChainRecord>, MirrorError> {
    Ok(sqlx::query_as!(
        ChainRecord,
        "SELECT r.record_id, r.epoch, r.position
         FROM mirror_records r
         JOIN mirror_record_legs l ON l.record_id = r.record_id
         WHERE r.author = $1 AND r.family = $2
           AND l.leg IN ('binary', 't') AND l.target = $3
         ORDER BY r.epoch, r.position",
        author,
        family.as_str(),
        node,
    )
    .fetch_all(conn)
    .await?)
}

/// The records with the given identifiers, with legs, keyed by
/// identifier. An identifier the mirror does not hold is absent.
pub async fn records_by_ids(
    pool: &PgPool,
    record_ids: &[String],
) -> Result<std::collections::HashMap<String, RecordFull>, MirrorError> {
    let rows = sqlx::query_as!(
        RecordRow,
        "SELECT record_id, family, author, epoch, act_time, position,
                payload_marked, payload_witness
         FROM mirror_records WHERE record_id = ANY($1)",
        record_ids,
    )
    .fetch_all(pool)
    .await?;
    let ids: Vec<String> = rows.iter().map(|r| r.record_id.clone()).collect();
    let mut legs: std::collections::HashMap<String, Vec<RecordLeg>> =
        std::collections::HashMap::new();
    for row in legs_for(pool, &ids).await? {
        legs.entry(row.record_id).or_default().push(row.leg);
    }
    Ok(rows
        .into_iter()
        .map(|r| {
            let record = RecordFull {
                legs: legs.remove(&r.record_id).unwrap_or_default(),
                record_id: r.record_id.clone(),
                family: r.family,
                author: r.author,
                epoch: r.epoch,
                act_time: r.act_time,
                position: r.position,
                payload_marked: r.payload_marked,
                payload_witness: r.payload_witness,
            };
            (r.record_id, record)
        })
        .collect())
}

/// The asserted boundary timestamps of the given epochs, keyed by epoch:
/// when each epoch's records landed. An epoch the mirror has not ingested
/// is absent.
pub async fn epoch_instants(
    pool: &PgPool,
    epochs: &[i64],
) -> Result<std::collections::HashMap<i64, chrono::DateTime<chrono::Utc>>, MirrorError> {
    Ok(sqlx::query!(
        "SELECT epoch, asserted_at FROM mirror_epochs WHERE epoch = ANY($1)",
        epochs,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|row| (row.epoch, row.asserted_at))
    .collect())
}

/// The oldest ingested epoch the mirror holds no asserted instant for, if
/// any. Ingested epochs are contiguous from 1 to the cursor, so a full
/// set is a count check; only an incomplete one is searched.
pub async fn first_epoch_without_instant(pool: &PgPool) -> Result<Option<i64>, MirrorError> {
    Ok(sqlx::query_scalar!(
        r#"WITH c AS (SELECT last_epoch FROM mirror_epoch_cursor WHERE singleton)
           SELECT CASE
               WHEN (SELECT COUNT(*) FROM mirror_epochs, c
                     WHERE epoch <= c.last_epoch) = (SELECT last_epoch FROM c)
               THEN NULL
               ELSE (SELECT MIN(s) FROM c, generate_series(1, c.last_epoch) s
                     WHERE NOT EXISTS (SELECT 1 FROM mirror_epochs e WHERE e.epoch = s))
           END AS "epoch""#,
    )
    .fetch_one(pool)
    .await?)
}

/// Records the asserted instants of already-ingested epochs, with the
/// approval form each states, read back from their published packages. An
/// epoch that already has one keeps it.
pub async fn record_instants(
    pool: &PgPool,
    instants: &[(i64, chrono::DateTime<chrono::Utc>, ApprovalForm)],
) -> Result<u64, MirrorError> {
    let epochs: Vec<i64> = instants.iter().map(|(epoch, _, _)| *epoch).collect();
    let at: Vec<chrono::DateTime<chrono::Utc>> = instants.iter().map(|(_, at, _)| *at).collect();
    let forms: Vec<i16> = instants.iter().map(|(_, _, form)| form.number()).collect();
    Ok(sqlx::query!(
        "INSERT INTO mirror_epochs (epoch, asserted_at, approval_form)
         SELECT * FROM unnest($1::bigint[], $2::timestamptz[], $3::smallint[])
         ON CONFLICT (epoch) DO NOTHING",
        &epochs,
        &at,
        &forms,
    )
    .execute(pool)
    .await?
    .rows_affected())
}

/// The oldest epoch holding a mirrored record without its replay-floor
/// columns, if any — a record mirrored before the package carried them.
/// A complete mirror answers from the partial index without a scan.
pub async fn first_epoch_without_floor(pool: &PgPool) -> Result<Option<i64>, MirrorError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT MIN(epoch) AS "epoch" FROM mirror_records WHERE body IS NULL"#
    )
    .fetch_one(pool)
    .await?)
}

/// Fills the replay-floor columns of already-mirrored records from their
/// published records, read back through the seam. A record already
/// holding them keeps them, and a published record the mirror does not
/// hold writes nothing. Returns how many records it filled.
pub async fn record_floor(pool: &PgPool, records: &[PublishedRecord]) -> Result<u64, MirrorError> {
    let mut floor = FloorRows::default();
    for record in records {
        floor.push(record)?;
    }
    Ok(sqlx::query!(
        "UPDATE mirror_records m
            SET body = r.body, author_pubkey = r.author_pubkey,
                pre_commitment = r.pre_commitment, pre_signature = r.pre_signature,
                dependency_commitment = r.dependency_commitment,
                content_edition = r.content_edition, dependency_edition = r.dependency_edition,
                seal_version = r.seal_version,
                host_seal = r.host_seal, approval_signature = r.approval_signature
           FROM unnest($1::text[], $2::bytea[], $3::bytea[], $4::bytea[], $5::bytea[],
                       $6::bytea[], $7::bigint[], $8::bigint[], $9::bigint[], $10::bytea[],
                       $11::bytea[])
                AS r(record_id, body, author_pubkey, pre_commitment, pre_signature,
                     dependency_commitment, content_edition, dependency_edition,
                     seal_version, host_seal, approval_signature)
          WHERE m.record_id = r.record_id AND m.body IS NULL",
        &floor.record_id,
        &floor.body,
        &floor.author_pubkey,
        &floor.pre_commitment,
        &floor.pre_signature,
        &floor.dependency_commitment,
        &floor.content_edition,
        &floor.dependency_edition,
        &floor.seal_version,
        &floor.host_seal,
        &floor.approval_signature,
    )
    .execute(pool)
    .await?
    .rows_affected())
}

/// One mirror row as the chronicle read selects it, before its legs are
/// attached. Named rather than anonymous because the two direction
/// branches must agree on one row type.
pub(crate) struct RecordRow {
    pub(crate) record_id: String,
    pub(crate) family: String,
    pub(crate) author: String,
    pub(crate) epoch: i64,
    pub(crate) act_time: i64,
    pub(crate) position: i64,
    pub(crate) payload_marked: bool,
    pub(crate) payload_witness: Vec<u8>,
}

/// The chronicle read (api-spec `records`): filterable along the
/// mirror's own indexes, newest-first in landing order — keyset cursor
/// on the key of record `(epoch, position)`.
/// `backward` serves `last`/`before`; results always come back
/// newest-first.
///
/// It also serves the node-anchored reads (`Node.outgoingRecords` /
/// `incomingRecords`) through `RecordFilter::anchor`, so the two surfaces
/// cannot drift in what a filter means. Every anchored predicate is
/// `EXISTS` over the legs rather than a join, which both keeps the page a
/// page of *records* — an act incident on the anchor twice is one row, not
/// two — and leaves the unanchored read's plan untouched.
pub async fn records(
    pool: &PgPool,
    filter: &RecordFilter,
    cursor: Option<(i64, i64)>,
    backward: bool,
    limit: i64,
) -> Result<Vec<RecordFull>, MirrorError> {
    let (ce, cp) = match cursor {
        Some((e, p)) => (Some(e), Some(p)),
        None => (None, None),
    };
    let (anchor_source, anchor_target) = match &filter.anchor {
        Some(anchor) => match anchor.direction {
            Direction::Outgoing => (Some(anchor.ids.as_slice()), None),
            Direction::Incoming => (None, Some(anchor.ids.as_slice())),
        },
        None => (None, None),
    };
    let far_kind = filter
        .anchor
        .as_ref()
        .and_then(|anchor| anchor.far_kind)
        .map(NodeKind::as_str);
    let p_directed_sign = filter.p_directed_sign.map(Sign::as_str);
    let p_interest_sign = filter.p_interest_sign.map(Sign::as_str);
    let rows = if backward {
        sqlx::query_as!(
            RecordRow,
            r#"SELECT * FROM (
                   SELECT r.record_id, r.family, r.author, r.epoch, r.act_time,
                          r.position, r.payload_marked, r.payload_witness
                   FROM mirror_records r
                   WHERE ($1::text IS NULL OR r.author = $1)
                     AND ($2::text IS NULL OR r.family = $2)
                     AND ($3::boolean IS NULL OR r.payload_marked = $3)
                     AND ($4::bigint IS NULL OR r.epoch >= $4)
                     AND ($5::bigint IS NULL OR r.epoch <= $5)
                     AND ($6::text IS NULL OR EXISTS (
                             SELECT 1 FROM mirror_record_legs l
                             WHERE l.record_id = r.record_id
                               AND l.leg IN ('binary', 'a') AND l.target = $6))
                     AND ($7::text IS NULL OR EXISTS (
                             SELECT 1 FROM mirror_record_legs l
                             WHERE l.record_id = r.record_id
                               AND l.leg = 't' AND l.target = $7))
                     AND ($11::text[] IS NULL OR EXISTS (
                             SELECT 1 FROM mirror_record_legs l
                             WHERE l.record_id = r.record_id
                               AND l.source = ANY($11)
                               AND ($13::text IS NULL OR CASE
                                     WHEN $13 = 'post' THEN EXISTS (
                                          SELECT 1 FROM posts p
                                          WHERE p.l1_node_id = l.target)
                                     WHEN $13 = 'comment' THEN EXISTS (
                                          SELECT 1 FROM comments c
                                          WHERE c.l1_node_id = l.target)
                                     WHEN $13 = 'hashtag' THEN l.target LIKE 'name:%'
                                     WHEN $13 IN ('user', 'collective') THEN EXISTS (
                                          SELECT 1 FROM actors a
                                          WHERE a.kind = $13
                                            AND (l.target LIKE 'prof:%'
                                                 OR l.target LIKE 'addr:%')
                                            AND a.realization_address = split_part(l.target, ':', 2))
                                     ELSE FALSE END)))
                     AND ($12::text[] IS NULL OR EXISTS (
                             SELECT 1 FROM mirror_record_legs l
                             WHERE l.record_id = r.record_id
                               AND l.target = ANY($12)
                               AND ($13::text IS NULL OR CASE
                                     WHEN $13 = 'post' THEN EXISTS (
                                          SELECT 1 FROM posts p
                                          WHERE p.l1_node_id = l.source)
                                     WHEN $13 = 'comment' THEN EXISTS (
                                          SELECT 1 FROM comments c
                                          WHERE c.l1_node_id = l.source)
                                     WHEN $13 = 'hashtag' THEN l.source LIKE 'name:%'
                                     WHEN $13 IN ('user', 'collective') THEN EXISTS (
                                          SELECT 1 FROM actors a
                                          WHERE a.kind = $13
                                            AND (l.source LIKE 'prof:%'
                                                 OR l.source LIKE 'addr:%')
                                            AND a.realization_address = split_part(l.source, ':', 2))
                                     ELSE FALSE END)))
                     AND (($14::text IS NULL AND $15::text IS NULL) OR EXISTS (
                             SELECT 1 FROM mirror_record_legs s
                             WHERE s.record_id = r.record_id
                               AND s.leg IN ('binary', 'a')
                               AND ($14::text IS NULL OR CASE
                                     WHEN $14 = 'positive' THEN s.p_d > 0
                                     WHEN $14 = 'negative' THEN s.p_d < 0
                                     WHEN $14 = 'zero' THEN s.p_d = 0
                                     ELSE FALSE END)
                               AND ($15::text IS NULL OR CASE
                                     WHEN $15 = 'positive' THEN s.p_i > 0
                                     WHEN $15 = 'negative' THEN s.p_i < 0
                                     WHEN $15 = 'zero' THEN s.p_i = 0
                                     ELSE FALSE END)))
                     AND ($16::boolean IS NULL OR $16 = (
                             EXISTS (SELECT 1 FROM mirror_record_legs g
                                     WHERE g.record_id = r.record_id
                                       AND g.leg IN ('binary', 't')
                                       AND g.target = 'mint:' || r.record_id)
                             OR (r.family = 'registration' AND NOT EXISTS (
                                     SELECT 1 FROM mirror_records e
                                     WHERE e.family = 'registration' AND e.author = r.author
                                       AND (e.epoch, e.position)
                                           < (r.epoch, r.position)))))
                     AND ($8::bigint IS NULL
                          OR (r.epoch, r.position) > ($8, $9))
                   ORDER BY r.epoch ASC, r.position ASC
                   LIMIT $10
               ) page
               ORDER BY epoch DESC, position DESC"#,
            filter.author.as_deref(),
            filter.family.as_deref(),
            filter.payload_marked,
            filter.since_epoch,
            filter.until_epoch,
            filter.target.as_deref(),
            filter.terminal.as_deref(),
            ce,
            cp,
            limit,
            anchor_source,
            anchor_target,
            far_kind,
            p_directed_sign,
            p_interest_sign,
            filter.genesis,
        )
        .fetch_all(pool)
        .await?
    } else {
        sqlx::query_as!(
            RecordRow,
            r#"SELECT r.record_id, r.family, r.author, r.epoch, r.act_time,
                      r.position, r.payload_marked, r.payload_witness
               FROM mirror_records r
               WHERE ($1::text IS NULL OR r.author = $1)
                 AND ($2::text IS NULL OR r.family = $2)
                 AND ($3::boolean IS NULL OR r.payload_marked = $3)
                 AND ($4::bigint IS NULL OR r.epoch >= $4)
                 AND ($5::bigint IS NULL OR r.epoch <= $5)
                 AND ($6::text IS NULL OR EXISTS (
                         SELECT 1 FROM mirror_record_legs l
                         WHERE l.record_id = r.record_id
                           AND l.leg IN ('binary', 'a') AND l.target = $6))
                 AND ($7::text IS NULL OR EXISTS (
                         SELECT 1 FROM mirror_record_legs l
                         WHERE l.record_id = r.record_id
                           AND l.leg = 't' AND l.target = $7))
                 AND ($11::text[] IS NULL OR EXISTS (
                         SELECT 1 FROM mirror_record_legs l
                         WHERE l.record_id = r.record_id
                           AND l.source = ANY($11)
                           AND ($13::text IS NULL OR CASE
                                 WHEN $13 = 'post' THEN EXISTS (
                                      SELECT 1 FROM posts p
                                      WHERE p.l1_node_id = l.target)
                                 WHEN $13 = 'comment' THEN EXISTS (
                                      SELECT 1 FROM comments c
                                      WHERE c.l1_node_id = l.target)
                                 WHEN $13 = 'hashtag' THEN l.target LIKE 'name:%'
                                 WHEN $13 IN ('user', 'collective') THEN EXISTS (
                                      SELECT 1 FROM actors a
                                      WHERE a.kind = $13
                                        AND (l.target LIKE 'prof:%'
                                             OR l.target LIKE 'addr:%')
                                        AND a.realization_address = split_part(l.target, ':', 2))
                                 ELSE FALSE END)))
                 AND ($12::text[] IS NULL OR EXISTS (
                         SELECT 1 FROM mirror_record_legs l
                         WHERE l.record_id = r.record_id
                           AND l.target = ANY($12)
                           AND ($13::text IS NULL OR CASE
                                 WHEN $13 = 'post' THEN EXISTS (
                                      SELECT 1 FROM posts p
                                      WHERE p.l1_node_id = l.source)
                                 WHEN $13 = 'comment' THEN EXISTS (
                                      SELECT 1 FROM comments c
                                      WHERE c.l1_node_id = l.source)
                                 WHEN $13 = 'hashtag' THEN l.source LIKE 'name:%'
                                 WHEN $13 IN ('user', 'collective') THEN EXISTS (
                                      SELECT 1 FROM actors a
                                      WHERE a.kind = $13
                                        AND (l.source LIKE 'prof:%'
                                             OR l.source LIKE 'addr:%')
                                        AND a.realization_address = split_part(l.source, ':', 2))
                                 ELSE FALSE END)))
                 AND (($14::text IS NULL AND $15::text IS NULL) OR EXISTS (
                         SELECT 1 FROM mirror_record_legs s
                         WHERE s.record_id = r.record_id
                           AND s.leg IN ('binary', 'a')
                           AND ($14::text IS NULL OR CASE
                                 WHEN $14 = 'positive' THEN s.p_d > 0
                                 WHEN $14 = 'negative' THEN s.p_d < 0
                                 WHEN $14 = 'zero' THEN s.p_d = 0
                                 ELSE FALSE END)
                           AND ($15::text IS NULL OR CASE
                                 WHEN $15 = 'positive' THEN s.p_i > 0
                                 WHEN $15 = 'negative' THEN s.p_i < 0
                                 WHEN $15 = 'zero' THEN s.p_i = 0
                                 ELSE FALSE END)))
                 AND ($16::boolean IS NULL OR $16 = (
                         EXISTS (SELECT 1 FROM mirror_record_legs g
                                 WHERE g.record_id = r.record_id
                                   AND g.leg IN ('binary', 't')
                                   AND g.target = 'mint:' || r.record_id)
                         OR (r.family = 'registration' AND NOT EXISTS (
                                 SELECT 1 FROM mirror_records e
                                 WHERE e.family = 'registration' AND e.author = r.author
                                   AND (e.epoch, e.position)
                                       < (r.epoch, r.position)))))
                 AND ($8::bigint IS NULL
                      OR (r.epoch, r.position) < ($8, $9))
               ORDER BY r.epoch DESC, r.position DESC
               LIMIT $10"#,
            filter.author.as_deref(),
            filter.family.as_deref(),
            filter.payload_marked,
            filter.since_epoch,
            filter.until_epoch,
            filter.target.as_deref(),
            filter.terminal.as_deref(),
            ce,
            cp,
            limit,
            anchor_source,
            anchor_target,
            far_kind,
            p_directed_sign,
            p_interest_sign,
            filter.genesis,
        )
        .fetch_all(pool)
        .await?
    };
    with_legs(pool, rows).await
}

/// Attaches every page row's legs in one round trip, keeping the page's
/// order.
pub(crate) async fn with_legs(
    pool: &PgPool,
    rows: Vec<RecordRow>,
) -> Result<Vec<RecordFull>, MirrorError> {
    let ids: Vec<String> = rows.iter().map(|r| r.record_id.clone()).collect();
    let mut legs = legs_for(pool, &ids).await?;
    Ok(rows
        .into_iter()
        .map(|r| RecordFull {
            legs: {
                let mut own: Vec<RecordLeg> = Vec::new();
                legs.retain(|l| {
                    if l.record_id == r.record_id {
                        own.push(l.leg.clone());
                        false
                    } else {
                        true
                    }
                });
                own
            },
            record_id: r.record_id,
            family: r.family,
            author: r.author,
            epoch: r.epoch,
            act_time: r.act_time,
            position: r.position,
            payload_marked: r.payload_marked,
            payload_witness: r.payload_witness,
        })
        .collect())
}

/// How many records the same filter matches, across every page.
///
/// The predicate is [`records`]' own, minus the cursor and the limit —
/// the two things that make a page a page. Keeping it a separate
/// statement rather than a window function over the page keeps the
/// paged read's plan untouched: a caller that never asks for the count
/// pays nothing for it, which is the pricing the count is declared under
/// (api-spec.md "Pagination").
pub async fn count_records(pool: &PgPool, filter: &RecordFilter) -> Result<i64, MirrorError> {
    let (anchor_source, anchor_target) = match &filter.anchor {
        Some(anchor) => match anchor.direction {
            Direction::Outgoing => (Some(anchor.ids.as_slice()), None),
            Direction::Incoming => (None, Some(anchor.ids.as_slice())),
        },
        None => (None, None),
    };
    let far_kind = filter
        .anchor
        .as_ref()
        .and_then(|anchor| anchor.far_kind)
        .map(NodeKind::as_str);
    let total = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "count!"
           FROM mirror_records r
           WHERE ($1::text IS NULL OR r.author = $1)
             AND ($2::text IS NULL OR r.family = $2)
             AND ($3::boolean IS NULL OR r.payload_marked = $3)
             AND ($4::bigint IS NULL OR r.epoch >= $4)
             AND ($5::bigint IS NULL OR r.epoch <= $5)
             AND ($6::text IS NULL OR EXISTS (
                     SELECT 1 FROM mirror_record_legs l
                     WHERE l.record_id = r.record_id
                       AND l.leg IN ('binary', 'a') AND l.target = $6))
             AND ($7::text IS NULL OR EXISTS (
                     SELECT 1 FROM mirror_record_legs l
                     WHERE l.record_id = r.record_id
                       AND l.leg = 't' AND l.target = $7))
             AND ($8::text[] IS NULL OR EXISTS (
                     SELECT 1 FROM mirror_record_legs l
                     WHERE l.record_id = r.record_id
                       AND l.source = ANY($8)
                       AND ($10::text IS NULL OR CASE
                             WHEN $10 = 'post' THEN EXISTS (
                                  SELECT 1 FROM posts p
                                  WHERE p.l1_node_id = l.target)
                             WHEN $10 = 'comment' THEN EXISTS (
                                  SELECT 1 FROM comments c
                                  WHERE c.l1_node_id = l.target)
                             WHEN $10 = 'hashtag' THEN l.target LIKE 'name:%'
                             WHEN $10 IN ('user', 'collective') THEN EXISTS (
                                  SELECT 1 FROM actors a
                                  WHERE a.kind = $10
                                    AND (l.target LIKE 'prof:%'
                                         OR l.target LIKE 'addr:%')
                                    AND a.realization_address = split_part(l.target, ':', 2))
                             ELSE FALSE END)))
             AND ($9::text[] IS NULL OR EXISTS (
                     SELECT 1 FROM mirror_record_legs l
                     WHERE l.record_id = r.record_id
                       AND l.target = ANY($9)
                       AND ($10::text IS NULL OR CASE
                             WHEN $10 = 'post' THEN EXISTS (
                                  SELECT 1 FROM posts p
                                  WHERE p.l1_node_id = l.source)
                             WHEN $10 = 'comment' THEN EXISTS (
                                  SELECT 1 FROM comments c
                                  WHERE c.l1_node_id = l.source)
                             WHEN $10 = 'hashtag' THEN l.source LIKE 'name:%'
                             WHEN $10 IN ('user', 'collective') THEN EXISTS (
                                  SELECT 1 FROM actors a
                                  WHERE a.kind = $10
                                    AND (l.source LIKE 'prof:%'
                                         OR l.source LIKE 'addr:%')
                                    AND a.realization_address = split_part(l.source, ':', 2))
                             ELSE FALSE END)))
             AND (($11::text IS NULL AND $12::text IS NULL) OR EXISTS (
                     SELECT 1 FROM mirror_record_legs s
                     WHERE s.record_id = r.record_id
                       AND s.leg IN ('binary', 'a')
                       AND ($11::text IS NULL OR CASE
                             WHEN $11 = 'positive' THEN s.p_d > 0
                             WHEN $11 = 'negative' THEN s.p_d < 0
                             WHEN $11 = 'zero' THEN s.p_d = 0
                             ELSE FALSE END)
                       AND ($12::text IS NULL OR CASE
                             WHEN $12 = 'positive' THEN s.p_i > 0
                             WHEN $12 = 'negative' THEN s.p_i < 0
                             WHEN $12 = 'zero' THEN s.p_i = 0
                             ELSE FALSE END)))
             AND ($13::boolean IS NULL OR $13 = (
                     EXISTS (SELECT 1 FROM mirror_record_legs g
                             WHERE g.record_id = r.record_id
                               AND g.leg IN ('binary', 't')
                               AND g.target = 'mint:' || r.record_id)
                     OR (r.family = 'registration' AND NOT EXISTS (
                             SELECT 1 FROM mirror_records e
                             WHERE e.family = 'registration' AND e.author = r.author
                               AND (e.epoch, e.position)
                                   < (r.epoch, r.position)))))"#,
        filter.author.as_deref(),
        filter.family.as_deref(),
        filter.payload_marked,
        filter.since_epoch,
        filter.until_epoch,
        filter.target.as_deref(),
        filter.terminal.as_deref(),
        anchor_source,
        anchor_target,
        far_kind,
        filter.p_directed_sign.map(Sign::as_str),
        filter.p_interest_sign.map(Sign::as_str),
        filter.genesis,
    )
    .fetch_one(pool)
    .await?;
    Ok(total)
}

/// How many bundles the records [`count_records`] counts fold into: the
/// records one author wrote in one family toward one target — and, on a
/// hyper-edge, one terminal — are one bundle, however often it was revised
/// (api-spec.md `RecordConnection.bundleCount`). A payload-marked record
/// folds through no bundle and is read individually (`Record.
/// payloadMarked`), so each counts as one of its own.
///
/// The predicate is [`count_records`]' own, clause for clause — only the
/// SELECT differs — so a count and the records it folds never disagree on
/// which records are meant.
pub async fn count_bundles(pool: &PgPool, filter: &RecordFilter) -> Result<i64, MirrorError> {
    let (anchor_source, anchor_target) = match &filter.anchor {
        Some(anchor) => match anchor.direction {
            Direction::Outgoing => (Some(anchor.ids.as_slice()), None),
            Direction::Incoming => (None, Some(anchor.ids.as_slice())),
        },
        None => (None, None),
    };
    let far_kind = filter
        .anchor
        .as_ref()
        .and_then(|anchor| anchor.far_kind)
        .map(NodeKind::as_str);
    let total = sqlx::query_scalar!(
        r#"SELECT COUNT(DISTINCT CASE
                      WHEN r.payload_marked THEN ARRAY['record', r.record_id]
                      ELSE ARRAY['bundle', r.author, r.family,
                                 COALESCE((SELECT k.target FROM mirror_record_legs k
                                           WHERE k.record_id = r.record_id
                                             AND k.leg IN ('binary', 'a')
                                           LIMIT 1), ''),
                                 COALESCE((SELECT k.target FROM mirror_record_legs k
                                           WHERE k.record_id = r.record_id
                                             AND k.leg = 't'
                                           LIMIT 1), '')]
                  END) AS "count!"
           FROM mirror_records r
           WHERE ($1::text IS NULL OR r.author = $1)
             AND ($2::text IS NULL OR r.family = $2)
             AND ($3::boolean IS NULL OR r.payload_marked = $3)
             AND ($4::bigint IS NULL OR r.epoch >= $4)
             AND ($5::bigint IS NULL OR r.epoch <= $5)
             AND ($6::text IS NULL OR EXISTS (
                     SELECT 1 FROM mirror_record_legs l
                     WHERE l.record_id = r.record_id
                       AND l.leg IN ('binary', 'a') AND l.target = $6))
             AND ($7::text IS NULL OR EXISTS (
                     SELECT 1 FROM mirror_record_legs l
                     WHERE l.record_id = r.record_id
                       AND l.leg = 't' AND l.target = $7))
             AND ($8::text[] IS NULL OR EXISTS (
                     SELECT 1 FROM mirror_record_legs l
                     WHERE l.record_id = r.record_id
                       AND l.source = ANY($8)
                       AND ($10::text IS NULL OR CASE
                             WHEN $10 = 'post' THEN EXISTS (
                                  SELECT 1 FROM posts p
                                  WHERE p.l1_node_id = l.target)
                             WHEN $10 = 'comment' THEN EXISTS (
                                  SELECT 1 FROM comments c
                                  WHERE c.l1_node_id = l.target)
                             WHEN $10 = 'hashtag' THEN l.target LIKE 'name:%'
                             WHEN $10 IN ('user', 'collective') THEN EXISTS (
                                  SELECT 1 FROM actors a
                                  WHERE a.kind = $10
                                    AND (l.target LIKE 'prof:%'
                                         OR l.target LIKE 'addr:%')
                                    AND a.realization_address = split_part(l.target, ':', 2))
                             ELSE FALSE END)))
             AND ($9::text[] IS NULL OR EXISTS (
                     SELECT 1 FROM mirror_record_legs l
                     WHERE l.record_id = r.record_id
                       AND l.target = ANY($9)
                       AND ($10::text IS NULL OR CASE
                             WHEN $10 = 'post' THEN EXISTS (
                                  SELECT 1 FROM posts p
                                  WHERE p.l1_node_id = l.source)
                             WHEN $10 = 'comment' THEN EXISTS (
                                  SELECT 1 FROM comments c
                                  WHERE c.l1_node_id = l.source)
                             WHEN $10 = 'hashtag' THEN l.source LIKE 'name:%'
                             WHEN $10 IN ('user', 'collective') THEN EXISTS (
                                  SELECT 1 FROM actors a
                                  WHERE a.kind = $10
                                    AND (l.source LIKE 'prof:%'
                                         OR l.source LIKE 'addr:%')
                                    AND a.realization_address = split_part(l.source, ':', 2))
                             ELSE FALSE END)))
             AND (($11::text IS NULL AND $12::text IS NULL) OR EXISTS (
                     SELECT 1 FROM mirror_record_legs s
                     WHERE s.record_id = r.record_id
                       AND s.leg IN ('binary', 'a')
                       AND ($11::text IS NULL OR CASE
                             WHEN $11 = 'positive' THEN s.p_d > 0
                             WHEN $11 = 'negative' THEN s.p_d < 0
                             WHEN $11 = 'zero' THEN s.p_d = 0
                             ELSE FALSE END)
                       AND ($12::text IS NULL OR CASE
                             WHEN $12 = 'positive' THEN s.p_i > 0
                             WHEN $12 = 'negative' THEN s.p_i < 0
                             WHEN $12 = 'zero' THEN s.p_i = 0
                             ELSE FALSE END)))
             AND ($13::boolean IS NULL OR $13 = (
                     EXISTS (SELECT 1 FROM mirror_record_legs g
                             WHERE g.record_id = r.record_id
                               AND g.leg IN ('binary', 't')
                               AND g.target = 'mint:' || r.record_id)
                     OR (r.family = 'registration' AND NOT EXISTS (
                             SELECT 1 FROM mirror_records e
                             WHERE e.family = 'registration' AND e.author = r.author
                               AND (e.epoch, e.position)
                                   < (r.epoch, r.position)))))"#,
        filter.author.as_deref(),
        filter.family.as_deref(),
        filter.payload_marked,
        filter.since_epoch,
        filter.until_epoch,
        filter.target.as_deref(),
        filter.terminal.as_deref(),
        anchor_source,
        anchor_target,
        far_kind,
        filter.p_directed_sign.map(Sign::as_str),
        filter.p_interest_sign.map(Sign::as_str),
        filter.genesis,
    )
    .fetch_one(pool)
    .await?;
    Ok(total)
}

/// The given records that are a genesis: the record that anchors its
/// node (api-spec.md `RecordAct.GENESIS`).
///
/// Two shapes, both decidable from the published records alone. A
/// minting act — genesis is per record, not per family (nodes.md §1):
/// an act whose terminal target, the binary leg's or the T leg's, is the
/// mint of its own identifier minted that node, where an act of the same
/// family toward an existing node is an update. And a person's anchoring
/// Registration — the first Registration its author signed, in the
/// published order; every later one is a parallel Registration updating
/// the profile (substrate.md §9). Those are the two genesis authorship
/// records the ranking slice already keys recency on
/// (`slice::genesis_keys`).
///
/// The predicate is the `genesis` filter's of [`records`] and
/// [`count_records`], clause for clause, so a row's mark and the count a
/// figure reads cannot disagree.
pub async fn genesis_records(
    pool: &PgPool,
    record_ids: &[String],
) -> Result<std::collections::HashSet<String>, MirrorError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT r.record_id AS "record_id!"
           FROM mirror_records r
           WHERE r.record_id = ANY($1)
             AND (EXISTS (SELECT 1 FROM mirror_record_legs g
                          WHERE g.record_id = r.record_id
                            AND g.leg IN ('binary', 't')
                            AND g.target = 'mint:' || r.record_id)
                  OR (r.family = 'registration' AND NOT EXISTS (
                          SELECT 1 FROM mirror_records e
                          WHERE e.family = 'registration' AND e.author = r.author
                            AND (e.epoch, e.position)
                                < (r.epoch, r.position))))"#,
        record_ids,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .collect())
}

/// The key of record `(epoch, position)` of every given record the mirror
/// holds; a record not mirrored is simply absent.
pub async fn record_keys(
    pool: &PgPool,
    record_ids: &[String],
) -> Result<std::collections::HashMap<String, (i64, i64)>, MirrorError> {
    if record_ids.is_empty() {
        return Ok(std::collections::HashMap::new());
    }
    Ok(sqlx::query!(
        "SELECT record_id, epoch, position FROM mirror_records WHERE record_id = ANY($1)",
        record_ids,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|r| (r.record_id, (r.epoch, r.position)))
    .collect())
}

pub(crate) struct LegOwned {
    pub(crate) record_id: String,
    pub(crate) leg: RecordLeg,
}

/// Every leg of the given records, in a stable order per record: the
/// role names sort the A leg before the T leg, and a binary act has one.
pub(crate) async fn legs_for(
    pool: &PgPool,
    record_ids: &[String],
) -> Result<Vec<LegOwned>, MirrorError> {
    if record_ids.is_empty() {
        return Ok(vec![]);
    }
    Ok(sqlx::query!(
        "SELECT record_id, leg, source, target, p_d, p_i, tau, census_unknown
         FROM mirror_record_legs WHERE record_id = ANY($1)
         ORDER BY record_id, leg",
        record_ids,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|l| LegOwned {
        record_id: l.record_id,
        leg: RecordLeg {
            leg: l.leg,
            source: l.source,
            target: l.target,
            p_d: l.p_d,
            p_i: l.p_i,
            tau: l.tau,
            census_unknown: l.census_unknown,
        },
    })
    .collect())
}

/// The newest accepted record of one family by one author toward one
/// node, by causal order — the edit-chain head (post.md §4). CoGra's
/// API is the only author path and serializes edits per (node, author)
/// while always asserting the previous head, so no branch can be
/// authored through it and newest-by-causal-key IS the chain head; a
/// chain walk over asserted parents adds nothing until foreign authors
/// exist (the client-direct transport workstream).
pub async fn chain_head(
    pool: &PgPool,
    author: &str,
    family: Family,
    node: &str,
) -> Result<Option<String>, MirrorError> {
    Ok(sqlx::query_scalar!(
        "SELECT r.record_id
         FROM mirror_records r
         JOIN mirror_record_legs l ON l.record_id = r.record_id
         WHERE r.author = $1 AND r.family = $2
           AND l.leg IN ('binary', 't') AND l.target = $3
         ORDER BY r.epoch DESC, r.position DESC
         LIMIT 1",
        author,
        family.as_str(),
        node,
    )
    .fetch_optional(pool)
    .await?)
}

/// The epoch in which the record that minted this node landed, or None
/// while it has not landed.
///
/// The minting record is the earliest one whose own leg *targets* the
/// node — a genesis act's target is the node's identifier. Ordering by
/// the causal key and taking the first is what makes "earliest" the
/// substrate's answer rather than an insertion-order accident.
///
/// This is the landing fact for nodes CoGra does not carry a
/// landing-order column for. Content nodes do carry one, promoted onto
/// their display rows, and read it from there instead of paying for this.
pub async fn minting_epoch(
    pool: &PgPool,
    family: Family,
    node: &str,
) -> Result<Option<i64>, MirrorError> {
    Ok(sqlx::query_scalar!(
        "SELECT r.epoch
         FROM mirror_records r
         JOIN mirror_record_legs l ON l.record_id = r.record_id
         WHERE r.family = $1 AND l.leg IN ('binary', 't') AND l.target = $2
         ORDER BY r.epoch ASC, r.position ASC
         LIMIT 1",
        family.as_str(),
        node,
    )
    .fetch_optional(pool)
    .await?)
}

/// Whether any accepted Opinion by the author toward the node is in the
/// mirror — existence, not net: a bundle netting to zero still holds the
/// gesture (auth.md "Reciprocation is the joiner's own act").
pub async fn has_opinion_toward(
    pool: &PgPool,
    author_source: &str,
    target: &str,
) -> Result<bool, MirrorError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM mirror_record_legs
               WHERE family = 'opinion' AND leg = 'binary'
                 AND source = $1 AND target = $2
           ) AS "exists!""#,
        author_source,
        target,
    )
    .fetch_one(pool)
    .await?)
}

/// Wipes the mirror and resets the cursor; used by the dev CLI's rebuild
/// command and tests (re-ingest from the published sequence).
pub async fn reset(pool: &PgPool) -> Result<(), MirrorError> {
    let mut tx = pool.begin().await?;
    sqlx::query!("DELETE FROM mirror_record_legs")
        .execute(&mut *tx)
        .await?;
    sqlx::query!("DELETE FROM mirror_records")
        .execute(&mut *tx)
        .await?;
    sqlx::query!("DELETE FROM mirror_epochs")
        .execute(&mut *tx)
        .await?;
    sqlx::query!(
        "UPDATE mirror_epoch_cursor SET last_epoch = $1 WHERE singleton",
        EMPTY_BOUNDARY,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}
