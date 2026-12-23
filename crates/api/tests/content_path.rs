//! Slice 2 — content authoring and reads, end to end against the
//! stand-in (roadmap "Slice 2"): a Post's genesis Publish and a
//! Comment's genesis Review through the five-step write path, edit
//! chains, promotion into carriage and display rows, the chronicle
//! reads, and every refusal branch the prepare surface owns —
//! eligibility, serialization, and unknown targets.

use api::content::{
    self, CommentDraft, CommentEditDraft, ContentError, License, PostDraft, PostEditDraft,
};
use api::l1::{L1Boundary, StandInBoundary};
use common::envelope::CograContent;
use common::l1::client::ActorKey;
use l1_standin::{StandIn, StandInConfig};
use postgres_store::staged::{self, PreSignedParts};
use postgres_store::{content as content_store, genesis, mirror};
use sqlx::PgPool;
use uuid::Uuid;

/// The cursor a resolver hands back for entry `i` of a page: its place in
/// the walk, its own id, and the walk's horizon.
fn cursor_at(
    page: &content_store::Listing<content_store::Post>,
    i: usize,
) -> content_store::ContentCursor {
    content_store::ContentCursor::of(&page.items[i], page.horizon)
}

const GC: i64 = 8;
const STAGING: api::prepare::Staging = api::prepare::Staging::unlimited(GC);

fn license() -> License {
    License {
        attribution: 1.0,
        provenance: 0.0,
    }
}

struct Rig {
    pool: PgPool,
    standin: StandIn,
    boundary: StandInBoundary,
}

impl Rig {
    async fn new(pool: PgPool) -> Self {
        let standin = StandIn::new(pool.clone(), StandInConfig::default());
        let boundary = StandInBoundary(standin.clone());
        Self {
            pool,
            standin,
            boundary,
        }
    }

    async fn funded_actor(&self, handle: &str) -> (Uuid, ActorKey) {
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

    async fn sign_and_relay(&self, id: Uuid, key: &ActorKey) {
        let write = staged::load(&self.pool, id).await.expect("loads");
        let pre = common::l1::proposal::PreSigned::sign(key, write.proposal);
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

    async fn close_and_ingest(&self) {
        self.standin.close_epoch().await.expect("closes");
        let outcome = api::ingest::ingest_pending(&self.boundary, &self.pool, GC)
            .await
            .expect("ingests");
        assert!(
            outcome.promotion_failures.is_empty(),
            "confirm-side promotion failed: {:?}",
            outcome.promotion_failures
        );
    }

    /// The first half of an ingestion pass alone (`ingest::ingest_pending`
    /// up to its promotions): every epoch since the cursor mirrored and its
    /// staged writes marked landed, and then the pass stops — as one does
    /// when a later epoch's step fails, or the process ends, before the
    /// confirm-side promotions run.
    async fn close_and_mirror_unpromoted(&self) -> Vec<staged::PromotedWrite> {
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

    /// Signs and relays one prepared content write, then runs a pass that
    /// marks it landed and stops before its promotion.
    async fn land_interrupted(&self, prepared: &content::PreparedContent, key: &ActorKey) {
        self.sign_and_relay(prepared.writes[0].id, key).await;
        let landed = self.close_and_mirror_unpromoted().await;
        assert!(
            landed.iter().any(|w| w.id == prepared.writes[0].id),
            "the interrupted pass marked the write landed"
        );
    }

    /// One pass of the server loop's driver at `at`: the stranded checks as
    /// `cadence` decides, the pass recorded back into it.
    async fn drive(
        &self,
        cadence: &mut api::ingest::StrandedCadence,
        at: std::time::Instant,
    ) -> api::ingest::IngestOutcome {
        let outcome = api::ingest::ingest_pass(
            &self.boundary,
            &self.pool,
            GC,
            cadence.checks_at(at),
            &mut api::ingest::FloorRepair::default(),
        )
        .await
        .expect("ingests");
        cadence.record(at, Some(&outcome));
        outcome
    }

    /// Drives one prepared content write through signatures and confirm.
    async fn land(&self, prepared: &content::PreparedContent, key: &ActorKey) {
        self.sign_and_relay(prepared.writes[0].id, key).await;
        self.close_and_ingest().await;
    }

    async fn post(&self, actor: Uuid, key: &ActorKey, title: &str, body: &str) -> Uuid {
        let prepared = content::prepare_post(
            &self.pool,
            &self.boundary,
            STAGING,
            actor,
            PostDraft {
                title: Some(title.into()),
                description: None,
                content: Some(body.into()),
                license: license(),
                p_directed: 0.1,
                tags: vec![],
                references: vec![],
                attachments: vec![],
                sensitive: Default::default(),
            },
        )
        .await
        .expect("prepares post");
        self.land(&prepared, key).await;
        prepared.node
    }
}

/// The self-mark is witnessed, not Postgres-side bookkeeping: it rides
/// the envelope the device signs, so a reader can check the veil against
/// the record and a mirror rebuild restores it with the body it belongs
/// to. The display row is the projection of that payload.
///
/// The self-mark is witnessed: it rides the envelope the device signs, and the display row is that payload's projection.
/// ´claim:content:the-self-mark-is-witnessed´
#[sqlx::test(migrations = "../../migrations")]
async fn a_self_mark_rides_the_signed_payload_into_the_display_row(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;

    let prepared = content::prepare_post(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostDraft {
            title: Some("A hard thing".into()),
            description: None,
            content: Some("The body".into()),
            license: license(),
            p_directed: 0.1,
            tags: vec![],
            references: vec![],
            attachments: vec![],
            sensitive: content::SelfMarkDraft {
                sensitive: true,
                reason: Some("  Depicts an injury  ".into()),
            },
        },
    )
    .await
    .expect("prepares");

    let decoded =
        CograContent::decode_payload(&prepared.writes[0].proposal.payload).expect("decodes");
    let mark = decoded.sensitive.as_ref().expect("the payload carries it");
    assert_eq!(mark.reason.as_deref(), Some("  Depicts an injury  "));

    rig.land(&prepared, &key).await;

    let post = content_store::post(&rig.pool, prepared.node)
        .await
        .expect("reads")
        .expect("post row");
    assert!(post.sensitive);
    assert_eq!(
        post.sensitive_reason.as_deref(),
        Some("  Depicts an injury  ")
    );

    let edit = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        content::PostEditDraft {
            id: prepared.node,
            title: Some("A hard thing".into()),
            description: None,
            content: Some("Softened".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await
    .expect("prepares edit");
    assert!(
        CograContent::decode_payload(&edit.writes[0].proposal.payload)
            .expect("decodes")
            .sensitive
            .is_none(),
        "an edit carries the complete content state, so an unmarked edit omits the keys"
    );
    rig.land(&edit, &key).await;

    let post = content_store::post(&rig.pool, prepared.node)
        .await
        .expect("reads")
        .expect("post row");
    assert!(!post.sensitive);
    assert!(post.sensitive_reason.is_none());
}

/// A blank reason is no reason, and a reason without the switch is a
/// refusal rather than a silent drop — the author would otherwise sign a
/// warning nobody is ever shown.
///
/// A blank reason is no reason and a reason without the switch is refused, so the author never signs a warning nobody is shown.
/// ´claim:content:a-reason-needs-its-switch´
#[sqlx::test(migrations = "../../migrations")]
async fn a_self_mark_reconciles_its_switch_and_its_reason(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, _key) = rig.funded_actor("alice").await;

    let draft = |sensitive: bool, reason: Option<&str>| PostDraft {
        title: None,
        description: None,
        content: Some("The body".into()),
        license: license(),
        p_directed: 0.1,
        tags: vec![],
        references: vec![],
        attachments: vec![],
        sensitive: content::SelfMarkDraft {
            sensitive,
            reason: reason.map(Into::into),
        },
    };

    let blank = content::prepare_post(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        draft(true, Some("  ")),
    )
    .await
    .expect("prepares");
    assert_eq!(
        CograContent::decode_payload(&blank.writes[0].proposal.payload)
            .expect("decodes")
            .sensitive
            .expect("marked")
            .reason,
        None,
        "a blank reason is no reason"
    );

    let refused = content::prepare_post(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        draft(false, Some("why")),
    )
    .await;
    assert!(
        matches!(
            refused,
            Err(content::ContentError::BadInput {
                field: "sensitiveReason",
                ..
            })
        ),
        "a reason without the mark is refused"
    );
}

/// The title's cap, in the unit every character cap here counts in:
/// Unicode scalar values, not bytes, so a hundred accented letters are a
/// hundred characters and not the two hundred bytes they encode to.
///
/// The edit path runs the same check, because a title an edit could land
/// but a create would refuse is a cap only the composer believes in.
///
/// A post title is capped at a hundred Unicode scalar values on a create and on an edit alike, with a blank title folding to absent.
/// ´claim:content:a-title-stops-at-a-hundred-characters´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_title_is_capped_at_a_hundred_characters(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;

    let draft = |title: &str| PostDraft {
        title: Some(title.into()),
        description: None,
        content: Some("The body".into()),
        license: license(),
        p_directed: 0.1,
        tags: vec![],
        references: vec![],
        attachments: vec![],
        sensitive: Default::default(),
    };

    let at_cap = "é".repeat(content::MAX_TITLE_CHARS);
    assert_eq!(
        at_cap.len(),
        2 * content::MAX_TITLE_CHARS,
        "the fixture is two bytes per character, so bytes and characters cannot agree by accident"
    );
    let prepared = content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft(&at_cap))
        .await
        .expect("a title at the cap prepares");
    assert_eq!(
        CograContent::decode_payload(&prepared.writes[0].proposal.payload)
            .expect("decodes")
            .title,
        Some(at_cap),
        "the title the author wrote is the title the envelope carries"
    );

    let over = "x".repeat(content::MAX_TITLE_CHARS + 1);
    let refused =
        content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft(&over)).await;
    assert!(
        matches!(refused, Err(ContentError::BadInput { field: "title", .. })),
        "one character past the cap is refused at the title"
    );

    let blank = content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft("   "))
        .await
        .expect("prepares");
    assert_eq!(
        CograContent::decode_payload(&blank.writes[0].proposal.payload)
            .expect("decodes")
            .title,
        None,
        "a blank title is no title"
    );

    let post = rig.post(actor, &key, "Parent", "Words").await;
    let edit = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post,
            title: Some(over),
            description: None,
            content: Some("Words".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await;
    assert!(
        matches!(edit, Err(ContentError::BadInput { field: "title", .. })),
        "an edit cannot land a title a create would have refused"
    );
}

/// The description's own cap, the same unit and the same blank-fold rule
/// as the title's — checked on a create and on an edit alike. The body is
/// a picture: a description stands beside media and nowhere else.
///
/// A post description is capped at five hundred Unicode scalar values on a create and on an edit alike, with a blank description folding to absent.
/// ´claim:content:a-description-stops-at-five-hundred-characters´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_description_is_capped_at_five_hundred_characters(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;
    let picture = galleries::asset(&rig.pool, actor, 7).await;

    let draft = |description: &str| PostDraft {
        title: None,
        description: Some(description.into()),
        content: None,
        license: license(),
        p_directed: 0.1,
        tags: vec![],
        references: vec![],
        attachments: galleries::placements(&[picture]),
        sensitive: Default::default(),
    };

    let at_cap = "é".repeat(content::MAX_DESCRIPTION_CHARS);
    let prepared = content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft(&at_cap))
        .await
        .expect("a description at the cap prepares");
    assert_eq!(
        CograContent::decode_payload(&prepared.writes[0].proposal.payload)
            .expect("decodes")
            .description,
        Some(at_cap)
    );

    let over = "x".repeat(content::MAX_DESCRIPTION_CHARS + 1);
    let refused =
        content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft(&over)).await;
    assert!(
        matches!(
            refused,
            Err(ContentError::BadInput {
                field: "description",
                ..
            })
        ),
        "one character past the cap is refused at the description"
    );

    let post = rig.post(actor, &key, "Parent", "Words").await;
    let edit = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post,
            title: None,
            description: Some(over),
            content: Some("Words".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await;
    assert!(
        matches!(
            edit,
            Err(ContentError::BadInput {
                field: "description",
                ..
            })
        ),
        "an edit cannot land a description a create would have refused"
    );
}

/// A words body carries no description (K8.1/D4): the pair refuses at
/// `["description"]`, while a blank description folds to absent and
/// prepares, and the same description beside a picture prepares.
///
/// A post whose body is words refuses a description beside it at the description, while a blank one folds to absent and a description beside media stands.
/// ´claim:content:a-words-post-carries-no-description´
#[sqlx::test(migrations = "../../migrations")]
async fn a_words_post_with_a_description_is_bad_input(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, _key) = rig.funded_actor("alice").await;
    let picture = galleries::asset(&rig.pool, actor, 9).await;

    let draft = |description: &str, words: bool| PostDraft {
        title: Some("Salt maps".into()),
        description: Some(description.into()),
        content: words.then(|| "Three weekends at low tide.".into()),
        license: license(),
        p_directed: 0.1,
        tags: vec![],
        references: vec![],
        attachments: if words {
            vec![]
        } else {
            galleries::placements(&[picture])
        },
        sensitive: Default::default(),
    };

    let refused = content::prepare_post(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        draft("Beside the words", true),
    )
    .await;
    assert!(
        matches!(
            refused,
            Err(ContentError::BadInput {
                field: "description",
                ..
            })
        ),
        "a description beside words is refused at the description"
    );

    let blank = content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft("   ", true))
        .await
        .expect("a blank description folds to absent and prepares");
    assert_eq!(
        CograContent::decode_payload(&blank.writes[0].proposal.payload)
            .expect("decodes")
            .description,
        None
    );

    content::prepare_post(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        draft("Beside the picture", false),
    )
    .await
    .expect("a description beside media prepares");
}

/// The edit refuses the same pair the create does: an edit cannot land a
/// description beside words that a create would have refused.
///
/// A post edit whose body is words refuses a description beside it at the description.
/// ´claim:content:a-words-edit-carries-no-description´
#[sqlx::test(migrations = "../../migrations")]
async fn a_words_edit_with_a_description_is_bad_input(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;
    let post = rig
        .post(actor, &key, "Salt maps", "Three weekends at low tide.")
        .await;

    let edit = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post,
            title: Some("Salt maps".into()),
            description: Some("Beside the words".into()),
            content: Some("Three weekends at low tide.".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await;
    assert!(
        matches!(
            edit,
            Err(ContentError::BadInput {
                field: "description",
                ..
            })
        ),
        "an edit cannot land a description beside words"
    );
}

/// An edit identical to what stands is still an act: the protocol accepts
/// a priced no-op (roadmap slice 3; the edit's guard is its acts batch,
/// never a byte comparison — design/readme.md §13). It stages one Edit
/// record, lands, and appends a version, the content unchanged.
///
/// An edit that changes nothing is accepted as one priced act, lands, and appends a version with the content as it stood.
/// ´claim:content:an-unchanged-edit-is-a-priced-act´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unchanged_post_edit_is_accepted_and_priced(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;
    let post_id = rig
        .post(actor, &key, "Salt maps", "Three weekends at low tide.")
        .await;
    let before = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");

    let unchanged = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post_id,
            title: before.title.clone(),
            description: before.description.clone(),
            content: Some(before.content.clone()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await
    .expect("an unchanged edit is accepted at prepare");
    assert_eq!(
        unchanged.writes.len(),
        1,
        "the unchanged edit is one priced act — the Edit record"
    );
    assert_eq!(
        unchanged.writes[0].proposal.body.family,
        common::l1::Family::Publish
    );
    rig.land(&unchanged, &key).await;

    let after = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");
    assert_eq!(after.title, before.title);
    assert_eq!(after.description, before.description);
    assert_eq!(after.content, before.content);
    let versions =
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM post_versions WHERE post_id = $1")
            .bind(post_id)
            .fetch_one(&rig.pool)
            .await
            .expect("counts");
    assert_eq!(versions, 2, "the no-op landed as its own version");
}

/// The landed record's binding leg — the binary leg of a Publish, the
/// A-leg of a Review — as the mirror holds it.
async fn landed_leg(pool: &PgPool, prepared: &content::PreparedContent) -> mirror::RecordLeg {
    let act = prepared.writes[0].proposal.body.act_id().to_string();
    mirror::record_full(pool, &act)
        .await
        .expect("reads record")
        .expect("record landed")
        .target()
        .expect("leg")
        .clone()
}

/// Round 13: every post edit's record carries the author's stance pick,
/// and a moved pick alone fills the batch. The content-identical edit below
/// signs, lands with the pick on its record, and is a real version — the
/// post reads as edited. `p_i` stays census-fixed at 1 on a Publish.
///
/// A post edit whose only change is the stance pick signs and lands as a new version carrying that pick, the content as it stood.
/// ´claim:content:a-pick-only-edit-is-a-version´
#[sqlx::test(migrations = "../../migrations")]
async fn a_pick_only_post_edit_lands_as_a_version_carrying_the_pick(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;
    let post_id = rig
        .post(actor, &key, "Salt maps", "Three weekends at low tide.")
        .await;
    let before = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");
    assert_eq!(
        before.version_created_at, before.created_at,
        "a fresh post reads unedited"
    );

    let picked = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post_id,
            title: before.title.clone(),
            description: before.description.clone(),
            content: Some(before.content.clone()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.4,
        },
    )
    .await
    .expect("a pick-only edit prepares");
    let body = &picked.writes[0].proposal.body;
    assert_eq!(body.family, common::l1::Family::Publish);
    assert_eq!(
        (body.p_d, body.p_i),
        (0.4, 1.0),
        "the signed body carries the pick"
    );
    rig.land(&picked, &key).await;

    let leg = landed_leg(&rig.pool, &picked).await;
    assert_eq!((leg.p_d, leg.p_i), (0.4, 1.0), "the landed record keeps it");
    let after = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");
    assert_eq!(after.title, before.title);
    assert_eq!(after.content, before.content);
    assert!(
        after.version_created_at > after.created_at,
        "the pick-only edit is a real version, so the post reads as edited"
    );
    let versions =
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM post_versions WHERE post_id = $1")
            .bind(post_id)
            .fetch_one(&rig.pool)
            .await
            .expect("counts");
    assert_eq!(versions, 2);
}

/// A post edit's pick obeys the stance range a create's attachment does.
///
/// A post edit's stance pick outside [-1, 1] is refused at pDirected.
/// ´claim:content:an-edit-pick-keeps-the-stance-range´
#[sqlx::test(migrations = "../../migrations")]
async fn an_edit_pick_out_of_range_is_bad_input(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;
    let post_id = rig.post(actor, &key, "Title", "Body").await;

    let post_edit = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post_id,
            title: Some("Title".into()),
            description: None,
            content: Some("Body".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 1.5,
        },
    )
    .await;
    assert!(
        matches!(
            post_edit,
            Err(ContentError::BadInput {
                field: "pDirected",
                ..
            })
        ),
        "a post edit's attachment stays in [-1, 1]"
    );
}

/// Round 13's "Start it unreachable?" is a client warning that never
/// stops: creating at the zero stance is legal, so the server prepares
/// and lands it — a post at attachment 0, a comment at `(0, 0)`.
///
/// Creating at the zero stance is legal: a post at attachment zero and a comment at the zero pair both prepare and land.
/// ´claim:content:a-zero-stance-creation-is-legal´
#[sqlx::test(migrations = "../../migrations")]
async fn a_creation_at_the_zero_stance_prepares_and_lands(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;

    let post = content::prepare_post(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostDraft {
            title: Some("Quiet".into()),
            description: None,
            content: Some("Unreachable on purpose.".into()),
            license: license(),
            p_directed: 0.0,
            tags: vec![],
            references: vec![],
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("a zero-attachment post prepares");
    rig.land(&post, &key).await;
    let leg = landed_leg(&rig.pool, &post).await;
    assert_eq!((leg.p_d, leg.p_i), (0.0, 1.0));
    assert!(
        content_store::post(&rig.pool, post.node)
            .await
            .expect("reads")
            .is_some(),
        "the zero-stance post landed"
    );

    let comment = content::prepare_comment(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        CommentDraft {
            target: post.node,
            content: "Also quiet.".into(),
            license: license(),
            p_directed: 0.0,
            p_interest: 0.0,
            tags: vec![],
            references: vec![],
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("a zero-pair comment prepares");
    rig.land(&comment, &key).await;
    let leg = landed_leg(&rig.pool, &comment).await;
    assert_eq!((leg.p_d, leg.p_i), (0.0, 0.0));
    assert!(
        content_store::comment(&rig.pool, comment.node)
            .await
            .expect("reads")
            .is_some(),
        "the zero-stance comment landed"
    );
}

/// The words-body's own cap: a post's body when it carries words rather
/// than media, checked wherever `post_body` is — create and edit alike.
///
/// A post's words-body is capped at five thousand Unicode scalar values on a create and on an edit alike.
/// ´claim:content:a-post-body-stops-at-five-thousand-characters´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_body_is_capped_at_five_thousand_characters(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;

    let draft = |content: &str| PostDraft {
        title: None,
        description: None,
        content: Some(content.into()),
        license: license(),
        p_directed: 0.1,
        tags: vec![],
        references: vec![],
        attachments: vec![],
        sensitive: Default::default(),
    };

    let at_cap = "é".repeat(content::MAX_POST_BODY_CHARS);
    let prepared = content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft(&at_cap))
        .await
        .expect("a body at the cap prepares");
    assert_eq!(
        CograContent::decode_payload(&prepared.writes[0].proposal.payload)
            .expect("decodes")
            .body,
        Some(at_cap)
    );

    let over = "x".repeat(content::MAX_POST_BODY_CHARS + 1);
    let refused =
        content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft(&over)).await;
    assert!(
        matches!(
            refused,
            Err(ContentError::BadInput {
                field: "content",
                ..
            })
        ),
        "one character past the cap is refused at the body"
    );

    let post = rig.post(actor, &key, "Parent", "Words").await;
    let edit = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post,
            title: None,
            description: None,
            content: Some(over),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await;
    assert!(
        matches!(
            edit,
            Err(ContentError::BadInput {
                field: "content",
                ..
            })
        ),
        "an edit cannot land a body a create would have refused"
    );
}

/// A comment's body answers to its own, tighter cap — a comment is
/// mandatory text and never XOR'd with media the way a post's body is,
/// so this only bounds length.
///
/// A comment's body is capped at two thousand Unicode scalar values on a create and on an edit alike.
/// ´claim:content:a-comment-body-stops-at-two-thousand-characters´
#[sqlx::test(migrations = "../../migrations")]
async fn a_comment_body_is_capped_at_two_thousand_characters(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;
    let post = rig.post(actor, &key, "Parent", "Words").await;

    let draft = |content: &str| CommentDraft {
        target: post,
        content: content.into(),
        license: license(),
        p_directed: 0.1,
        p_interest: 0.1,
        tags: vec![],
        references: vec![],
        attachments: vec![],
        sensitive: Default::default(),
    };

    let at_cap = "é".repeat(content::MAX_COMMENT_BODY_CHARS);
    let prepared =
        content::prepare_comment(&rig.pool, &rig.boundary, STAGING, actor, draft(&at_cap))
            .await
            .expect("a comment at the cap prepares");
    assert_eq!(
        CograContent::decode_payload(&prepared.writes[0].proposal.payload)
            .expect("decodes")
            .body,
        Some(at_cap)
    );

    let over = "x".repeat(content::MAX_COMMENT_BODY_CHARS + 1);
    let refused =
        content::prepare_comment(&rig.pool, &rig.boundary, STAGING, actor, draft(&over)).await;
    assert!(
        matches!(
            refused,
            Err(ContentError::BadInput {
                field: "content",
                ..
            })
        ),
        "one character past the cap is refused at the comment body"
    );

    let comment_id = prepared.node;
    rig.land(&prepared, &key).await;
    let edit = content::prepare_comment_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        CommentEditDraft {
            id: comment_id,
            content: over,
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await;
    assert!(
        matches!(
            edit,
            Err(ContentError::BadInput {
                field: "content",
                ..
            })
        ),
        "an edit cannot land a comment body a create would have refused"
    );
}

/// The self-mark's public reason answers to its own short cap — a
/// content warning read before the veil lifts, not a second body.
///
/// A self-mark's reason is capped at a hundred forty Unicode scalar values.
/// ´claim:content:a-sensitive-reason-stops-at-a-hundred-forty-characters´
#[sqlx::test(migrations = "../../migrations")]
async fn a_sensitive_reason_is_capped_at_a_hundred_forty_characters(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, _key) = rig.funded_actor("alice").await;

    let draft = |reason: &str| PostDraft {
        title: None,
        description: None,
        content: Some("The body".into()),
        license: license(),
        p_directed: 0.1,
        tags: vec![],
        references: vec![],
        attachments: vec![],
        sensitive: content::SelfMarkDraft {
            sensitive: true,
            reason: Some(reason.into()),
        },
    };

    let at_cap = "é".repeat(content::MAX_SENSITIVE_REASON_CHARS);
    let prepared = content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft(&at_cap))
        .await
        .expect("a reason at the cap prepares");
    assert_eq!(
        CograContent::decode_payload(&prepared.writes[0].proposal.payload)
            .expect("decodes")
            .sensitive
            .expect("marked")
            .reason,
        Some(at_cap)
    );

    let over = "x".repeat(content::MAX_SENSITIVE_REASON_CHARS + 1);
    let refused =
        content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft(&over)).await;
    assert!(
        matches!(
            refused,
            Err(ContentError::BadInput {
                field: "sensitiveReason",
                ..
            })
        ),
        "one character past the cap is refused at the reason"
    );
}

/// The gesture is a genesis Publish — target the mint of its own act,
/// `p_i` census-fixed at 1, the license structural — and its envelope
/// decodes back to the draft, node id included. Landing leaves the
/// display row visible with its node binding and landing order, carriage
/// holding the exact envelope bytes, and the chronicle serving it in both
/// the newest-first listing and the record read.
///
/// A landed post leaves all three traces at once: the display row bound to its node in landing order, the exact envelope bytes in carriage, and the record in the chronicle.
/// ´claim:content:a-landed-post-leaves-all-three-traces´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_lands_with_carriage_display_row_and_envelope_binding(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;

    let prepared = content::prepare_post(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostDraft {
            title: Some("First".into()),
            description: None,
            content: Some("The body".into()),
            license: license(),
            p_directed: 0.4,
            tags: vec![],
            references: vec![],
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("prepares");

    let body = &prepared.writes[0].proposal.body;
    assert_eq!(body.family, common::l1::Family::Publish);
    assert_eq!(body.p_i, 1.0);
    assert_eq!(body.license.as_deref(), Some("a=1;o=0"));
    let own_mint = format!("mint:{}", body.act_id());
    assert_eq!(body.target.to_string(), own_mint);

    let decoded =
        CograContent::decode_payload(&prepared.writes[0].proposal.payload).expect("decodes");
    assert_eq!(decoded.node, prepared.node);
    assert_eq!(decoded.title.as_deref(), Some("First"));
    assert_eq!(decoded.body.as_deref(), Some("The body"));

    rig.land(&prepared, &key).await;

    let post = content_store::post(&rig.pool, prepared.node)
        .await
        .expect("reads")
        .expect("post row");
    assert_eq!(post.author_id, actor);
    assert_eq!(post.l1_node_id, own_mint);
    assert_eq!(post.title.as_deref(), Some("First"));
    assert_eq!(
        post.description, None,
        "a words post carries no description"
    );
    assert_eq!(post.content, "The body");
    assert!(post.redaction_reason.is_none());

    let carried = sqlx::query_as::<_, (Vec<u8>, String)>(
        "SELECT payload, payload_state FROM act_payloads WHERE act_id = $1",
    )
    .bind(body.act_id().to_string())
    .fetch_one(&rig.pool)
    .await
    .expect("carriage row");
    assert_eq!(carried.0, prepared.writes[0].proposal.payload);
    assert_eq!(carried.1, "full");

    let listed = content_store::list_posts(&rig.pool, None, false, 10, true)
        .await
        .expect("lists");
    assert_eq!(listed.items.len(), 1);
    assert_eq!(listed.items[0].id, prepared.node);
    let record = mirror::record_full(&rig.pool, &body.act_id().to_string())
        .await
        .expect("reads record")
        .expect("record");
    assert!(record.payload_marked);
    let id = body.act_id();
    let (nonce, salt) = sqlx::query_as::<_, (Vec<u8>, Vec<u8>)>(
        "SELECT content_nonce, content_salt FROM act_payloads WHERE act_id = $1",
    )
    .bind(id.to_string())
    .fetch_one(&rig.pool)
    .await
    .expect("the carried pair");
    let stored = rig
        .standin
        .sealed_act(&id)
        .await
        .expect("reads")
        .expect("stored");
    let pre_digest = common::l1::proposal::content_pre_digest(&id, &nonce, &carried.0);
    assert_eq!(
        common::l1::proposal::content_commitment(&id, &stored.pre_commitment, &salt, &pre_digest)
            .to_vec(),
        record.payload_witness,
        "the mark alone proves only that a carriage row exists; this one opens the record's witness"
    );
    assert_eq!(record.target().expect("leg").target, own_mint);
}

/// An edit's payload is a whole snapshot, not a patch: it restates the
/// body it keeps, and an absent title stores NULL because the snapshot is
/// the whole state — a Post without that field. An explicit empty title
/// stores NULL the same way. Each edit chains behind the previous one:
/// the first behind the genesis record, the second behind the first.
///
/// An edit's payload is a whole snapshot and not a patch, an absent field storing null, and each edit chains behind the one before it.
/// ´claim:content:an-edit-is-a-whole-snapshot-chained-behind-the-last´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_edit_replaces_the_snapshot_and_appends_a_version(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;
    let post_id = rig.post(actor, &key, "Old title", "Old body").await;

    let edit = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post_id,
            title: Some("New title".into()),
            description: None,
            content: Some("Old body".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await
    .expect("prepares edit");
    let body = &edit.writes[0].proposal.body;
    assert_eq!(body.p_d, 0.0);
    assert!(body.license.is_none());
    assert_eq!(body.asserted_parents.len(), 1);
    rig.land(&edit, &key).await;

    let post = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");
    assert_eq!(post.title.as_deref(), Some("New title"));
    assert_eq!(post.content, "Old body");

    let clear = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post_id,
            title: None,
            description: None,
            content: Some("New body".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await
    .expect("prepares clear");
    assert_eq!(
        clear.writes[0].proposal.body.asserted_parents[0].to_string(),
        edit.writes[0].proposal.body.act_id().to_string(),
    );
    rig.land(&clear, &key).await;

    let post = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");
    assert_eq!(post.title, None);
    assert_eq!(post.content, "New body");

    let empty = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post_id,
            title: Some(String::new()),
            description: None,
            content: Some("Newer body".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await
    .expect("prepares empty title");
    rig.land(&empty, &key).await;

    let post = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");
    assert_eq!(post.title, None);
    assert_eq!(post.description, None);
    assert_eq!(post.content, "Newer body");

    let versions =
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM post_versions WHERE post_id = $1")
            .bind(post_id)
            .fetch_one(&rig.pool)
            .await
            .expect("counts");
    assert_eq!(versions, 4, "append-only: genesis + three edits");
}

/// Three refusals at prepare: a non-creator's edit, which the fold would
/// never read anyway (post.md §4); an unknown id, as NotFound; and a
/// second edit while one is in flight, because the backend serializes
/// edits per (node, author) (substrate.md §9). Once the first lands, the
/// next edit stages again.
///
/// Edits refuse at prepare for a non-creator, an unknown target and a second edit in flight, and the next one stages again once the first lands.
/// ´claim:content:edits-are-eligibility-checked-and-serialized´
#[sqlx::test(migrations = "../../migrations")]
async fn edit_eligibility_and_serialization_refuse(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let (bob, _bob_key) = rig.funded_actor("bob").await;
    let post_id = rig.post(alice, &alice_key, "Title", "Body").await;

    let refused = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        bob,
        PostEditDraft {
            id: post_id,
            title: Some("Hijack".into()),
            description: None,
            content: Some("Body".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await;
    assert!(matches!(refused, Err(ContentError::NotCreator)));

    let refused = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        PostEditDraft {
            id: Uuid::new_v4(),
            title: Some("x".into()),
            description: None,
            content: Some("Body".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await;
    assert!(matches!(refused, Err(ContentError::NotFound)));

    let first = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        PostEditDraft {
            id: post_id,
            title: Some("One".into()),
            description: None,
            content: Some("Body".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await
    .expect("first edit stages");
    rig.sign_and_relay(first.writes[0].id, &alice_key).await;
    let second = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        PostEditDraft {
            id: post_id,
            title: Some("Two".into()),
            description: None,
            content: Some("Body".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await;
    assert!(matches!(second, Err(ContentError::BadInput { .. })));

    rig.close_and_ingest().await;
    content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        PostEditDraft {
            id: post_id,
            title: Some("Three".into()),
            description: None,
            content: Some("Body".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await
    .expect("stages after landing");
}

/// An edit nobody signed — the device refused it, or the response never
/// arrived — does not hold the post until GC: the next edit supersedes it,
/// and it can no longer be signed, so the chain still never branches.
///
/// An unsigned edit is superseded by the next one and can no longer be signed, so the next edit lands without waiting for GC.
/// ´claim:content:an-unsigned-edit-is-superseded´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unsigned_edit_is_superseded_by_the_next(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let post_id = rig.post(alice, &alice_key, "Title", "Body").await;
    let edit = |title: &'static str| PostEditDraft {
        id: post_id,
        title: Some(title.into()),
        description: None,
        content: Some("Body".into()),
        attachments: vec![],
        sensitive: Default::default(),
        p_directed: 0.0,
    };

    let abandoned =
        content::prepare_post_edit(&rig.pool, &rig.boundary, STAGING, alice, edit("One"))
            .await
            .expect("first edit stages");
    let next = content::prepare_post_edit(&rig.pool, &rig.boundary, STAGING, alice, edit("Two"))
        .await
        .expect("an unsigned edit holds nothing");
    let abandoned_id = abandoned.writes[0].id;
    assert_eq!(
        staged::load(&rig.pool, abandoned_id)
            .await
            .expect("loads")
            .state,
        staged::StagedState::Expired
    );

    rig.land(&next, &alice_key).await;
    let post = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");
    assert_eq!(post.title.as_deref(), Some("Two"));
}

/// Holds the author's sequence-counter row in a transaction of the
/// test's own. Every prepare's transaction updates that row before it
/// stages anything, so two prepares started while it is held both stop at
/// the start of their write: after everything they check outside it,
/// before anything they check inside it. Releasing it lets them write one
/// after the other — the interleaving "A checks, B checks, A writes, B
/// writes", stepped by a lock instead of by timing.
async fn hold_author_counter(
    pool: &PgPool,
    address: &str,
) -> sqlx::Transaction<'static, sqlx::Postgres> {
    let mut gate = pool.begin().await.expect("gate");
    sqlx::query("SELECT 1 FROM author_seq_counters WHERE author = $1 FOR UPDATE")
        .bind(address)
        .fetch_one(&mut *gate)
        .await
        .expect("the author has prepared before, so the row exists");
    gate
}

/// Releases the gate once both prepares wait on a lock, read from
/// PostgreSQL's own view. A race that only slept could fall into the
/// serial order and pass whatever the code does; this fails instead when
/// the two never meet.
async fn release_when_both_wait(pool: &PgPool, gate: sqlx::Transaction<'static, sqlx::Postgres>) {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
    loop {
        let waiting: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'",
        )
        .fetch_one(pool)
        .await
        .expect("reads pg_stat_activity");
        if waiting >= 2 {
            break;
        }
        assert!(
            std::time::Instant::now() < deadline,
            "the two prepares never both waited at the gate; the race ran serially"
        );
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    gate.rollback().await.expect("releases the gate");
}

/// Of two staged writes prepared at once toward one chain head, the one
/// left live and the one superseded. Both live is two signable records
/// declaring the same parent: a branch, which neither advances the head
/// (substrate.md §9).
async fn live_and_superseded(rig: &Rig, ids: [Uuid; 2]) -> (Uuid, Uuid) {
    let first = staged::load(&rig.pool, ids[0]).await.expect("loads").state;
    let second = staged::load(&rig.pool, ids[1]).await.expect("loads").state;
    match (first, second) {
        (staged::StagedState::AwaitingPreSign, staged::StagedState::Expired) => (ids[0], ids[1]),
        (staged::StagedState::Expired, staged::StagedState::AwaitingPreSign) => (ids[1], ids[0]),
        other => panic!("one prepare live and the other superseded, got {other:?}"),
    }
}

/// The superseded staging can no longer be signed — the answer an edit
/// prepared and then overtaken by a later one meets today.
async fn assert_unsignable(rig: &Rig, id: Uuid, key: &ActorKey) {
    let write = staged::load(&rig.pool, id).await.expect("loads");
    let pre = common::l1::proposal::PreSigned::sign(key, write.proposal);
    assert!(
        matches!(
            staged::record_pre_signed(&rig.pool, id, &PreSignedParts::from(&pre)).await,
            Err(staged::StagedError::WrongState { actual, .. }) if actual == "expired"
        ),
        "a superseded staging can no longer be signed"
    );
}

/// Two edits of one post prepared at the same moment meet the
/// serialization one after the other (substrate.md §9; post.md §4): the
/// second to write supersedes the first, unsigned, exactly as an edit
/// arriving after an unsigned one does, so the two can never both be
/// signed against the same parent.
///
/// Two edits of one post prepared at once leave one live and the other superseded, as if the second arrived after the first, so the chain never branches.
/// ´claim:content:concurrent-post-edits-serialize´
#[sqlx::test(migrations = "../../migrations")]
async fn two_post_edits_prepared_at_once_leave_one_live(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let post_id = rig.post(alice, &alice_key, "Title", "Body").await;
    let edit = |title: &'static str| PostEditDraft {
        id: post_id,
        title: Some(title.into()),
        description: None,
        content: Some("Body".into()),
        attachments: vec![],
        sensitive: Default::default(),
        p_directed: 0.0,
    };

    let gate = hold_author_counter(&rig.pool, &alice_key.address()).await;
    let (one, two, ()) = tokio::join!(
        content::prepare_post_edit(&rig.pool, &rig.boundary, STAGING, alice, edit("One")),
        content::prepare_post_edit(&rig.pool, &rig.boundary, STAGING, alice, edit("Two")),
        release_when_both_wait(&rig.pool, gate),
    );
    let one = one.expect("the first edit prepares");
    let two = two.expect("the second edit prepares");
    let (live, superseded) = live_and_superseded(&rig, [one.writes[0].id, two.writes[0].id]).await;
    assert_unsignable(&rig, superseded, &alice_key).await;

    let landing = if live == one.writes[0].id { &one } else { &two };
    rig.land(landing, &alice_key).await;
    let title = if live == one.writes[0].id {
        "One"
    } else {
        "Two"
    };
    let post = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");
    assert_eq!(post.title.as_deref(), Some(title));
}

/// The same serialization holds for a comment's edit chain: two edits of
/// one comment prepared at once leave one live and the other superseded.
///
/// Two edits of one comment prepared at once leave one live and the other superseded, so the comment's chain never branches.
/// ´claim:content:concurrent-comment-edits-serialize´
#[sqlx::test(migrations = "../../migrations")]
async fn two_comment_edits_prepared_at_once_leave_one_live(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let (bob, bob_key) = rig.funded_actor("bob").await;
    let post_id = rig.post(alice, &alice_key, "Title", "Body").await;
    let comment = content::prepare_comment(
        &rig.pool,
        &rig.boundary,
        STAGING,
        bob,
        CommentDraft {
            target: post_id,
            content: "First!".into(),
            license: license(),
            p_directed: 0.3,
            tags: vec![],
            references: vec![],
            p_interest: 0.6,
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("prepares comment");
    rig.land(&comment, &bob_key).await;
    let edit = |content: &'static str| CommentEditDraft {
        id: comment.node,
        content: content.into(),
        attachments: vec![],
        sensitive: Default::default(),
    };

    let gate = hold_author_counter(&rig.pool, &bob_key.address()).await;
    let (one, two, ()) = tokio::join!(
        content::prepare_comment_edit(&rig.pool, &rig.boundary, STAGING, bob, edit("One")),
        content::prepare_comment_edit(&rig.pool, &rig.boundary, STAGING, bob, edit("Two")),
        release_when_both_wait(&rig.pool, gate),
    );
    let one = one.expect("the first edit prepares");
    let two = two.expect("the second edit prepares");
    let (live, superseded) = live_and_superseded(&rig, [one.writes[0].id, two.writes[0].id]).await;
    assert_unsignable(&rig, superseded, &bob_key).await;

    let landing = if live == one.writes[0].id { &one } else { &two };
    rig.land(landing, &bob_key).await;
    let content = if live == one.writes[0].id {
        "One"
    } else {
        "Two"
    };
    let row = content_store::comment(&rig.pool, comment.node)
        .await
        .expect("reads")
        .expect("comment");
    assert_eq!(row.content, content);
}

/// Bob comments on Alice's post — a genesis Review minting the Comment on
/// its terminal leg — and Alice replies to Bob's comment, so
/// comment-on-comment threading holds. The thread read gives the post's
/// direct children as Bob's comment alone, oldest-first, with the reply
/// living under that comment. A comment edit is an ordinary-role Review
/// at `(0, 0)` with an A leg back to the genesis parent, and commenting
/// on nothing refuses.
///
/// A comment is minted on its own terminal leg, so comments thread under comments as readily as under posts, and commenting on nothing refuses.
/// ´claim:content:comments-thread-under-comments-too´
#[sqlx::test(migrations = "../../migrations")]
async fn comments_thread_and_edit_on_posts_and_comments(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let (bob, bob_key) = rig.funded_actor("bob").await;
    let post_id = rig.post(alice, &alice_key, "Title", "Body").await;

    let comment = content::prepare_comment(
        &rig.pool,
        &rig.boundary,
        STAGING,
        bob,
        CommentDraft {
            target: post_id,
            content: "First!".into(),
            license: license(),
            p_directed: 0.3,
            tags: vec![],
            references: vec![],
            p_interest: 0.6,
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("prepares comment");
    let body = &comment.writes[0].proposal.body;
    assert_eq!(body.family, common::l1::Family::Review);
    assert_eq!(body.p_d, 0.3);
    assert_eq!(body.p_i, 0.6);
    assert!(body.middle.is_some());
    rig.land(&comment, &bob_key).await;

    let row = content_store::comment(&rig.pool, comment.node)
        .await
        .expect("reads")
        .expect("comment row");
    assert_eq!(row.target_id, post_id);
    assert_eq!(row.target_type, "post");
    assert_eq!(row.author_id, bob);
    assert_eq!(row.content, "First!");

    let reply = content::prepare_comment(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        CommentDraft {
            target: comment.node,
            content: "Thanks".into(),
            license: license(),
            p_directed: 0.1,
            tags: vec![],
            references: vec![],
            p_interest: 0.1,
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("prepares reply");
    rig.land(&reply, &alice_key).await;

    let reply_row = content_store::comment(&rig.pool, reply.node)
        .await
        .expect("reads")
        .expect("reply row");
    assert_eq!(reply_row.target_id, comment.node);
    assert_eq!(reply_row.target_type, "comment");

    let on_post = content_store::comments_for_target(
        &rig.pool,
        content_store::Thread {
            target: post_id,
            reader: None,
            include_pending: true,
        },
        None,
        false,
        10,
        content_store::ThreadOrder::NewestFirst,
    )
    .await
    .expect("thread");
    assert_eq!(on_post.items.len(), 1);
    assert_eq!(on_post.items[0].id, comment.node);
    let on_comment = content_store::comments_for_target(
        &rig.pool,
        content_store::Thread {
            target: comment.node,
            reader: None,
            include_pending: true,
        },
        None,
        false,
        10,
        content_store::ThreadOrder::NewestFirst,
    )
    .await
    .expect("replies");
    assert_eq!(on_comment.items.len(), 1);
    assert_eq!(on_comment.items[0].id, reply.node);

    let edit = content::prepare_comment_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        bob,
        CommentEditDraft {
            id: comment.node,
            content: "First! (edited)".into(),
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("prepares comment edit");
    let body = &edit.writes[0].proposal.body;
    assert_eq!((body.p_d, body.p_i), (0.0, 0.0));
    assert_eq!(
        body.middle.as_ref().expect("parent").to_string(),
        content_store::post(&rig.pool, post_id)
            .await
            .expect("reads")
            .expect("post")
            .l1_node_id,
    );
    rig.land(&edit, &bob_key).await;
    let row = content_store::comment(&rig.pool, comment.node)
        .await
        .expect("reads")
        .expect("comment");
    assert_eq!(row.content, "First! (edited)");

    let refused = content::prepare_comment(
        &rig.pool,
        &rig.boundary,
        STAGING,
        bob,
        CommentDraft {
            target: Uuid::new_v4(),
            content: "into the void".into(),
            license: license(),
            p_directed: 0.1,
            tags: vec![],
            references: vec![],
            p_interest: 0.1,
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await;
    assert!(matches!(refused, Err(ContentError::BadInput { .. })));
}

/// Newest-first, so the last post leads. The keyset cursor continues
/// exactly where the page ended, and walking backward from that same
/// cursor serves the newer neighbors instead — still newest-first. The
/// record chronicle pages the five Publishes the same way.
///
/// The listing is newest-first by landing order, and its keyset cursor continues exactly where a page ended, forward and backward alike.
/// ´claim:content:the-listing-pages-by-keyset-both-ways´
#[sqlx::test(migrations = "../../migrations")]
async fn the_listing_pages_by_keyset_in_landing_order(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;
    let mut ids = Vec::new();
    for i in 0..5 {
        ids.push(rig.post(actor, &key, &format!("t{i}"), "b").await);
    }

    let page1 = content_store::list_posts(&rig.pool, None, false, 2, true)
        .await
        .expect("page 1");
    assert_eq!(
        page1.items.iter().map(|p| p.id).collect::<Vec<_>>(),
        vec![ids[4], ids[3]]
    );

    let page2 = content_store::list_posts(&rig.pool, Some(cursor_at(&page1, 1)), false, 2, true)
        .await
        .expect("page 2");
    assert_eq!(
        page2.items.iter().map(|p| p.id).collect::<Vec<_>>(),
        vec![ids[2], ids[1]]
    );

    let back = content_store::list_posts(&rig.pool, Some(cursor_at(&page2, 1)), true, 2, true)
        .await
        .expect("backward");
    assert_eq!(
        back.items.iter().map(|p| p.id).collect::<Vec<_>>(),
        vec![ids[3], ids[2]]
    );

    let records = mirror::records(
        &rig.pool,
        &mirror::RecordFilter {
            family: Some("publish".into()),
            ..Default::default()
        },
        None,
        false,
        10,
    )
    .await
    .expect("records");
    assert_eq!(records.len(), 5);
    assert!(
        records
            .windows(2)
            .all(|w| (w[0].epoch, w[0].position) > (w[1].epoch, w[1].position))
    );
}

/// The chain head follows the newest landed edit.
/// ´claim:content:the-chain-head-follows-the-newest-edit´
#[sqlx::test(migrations = "../../migrations")]
async fn the_chain_head_tracks_the_newest_landed_edit(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (actor, key) = rig.funded_actor("alice").await;
    let post_id = rig.post(actor, &key, "T", "B").await;
    let post = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");

    let genesis_head = mirror::chain_head(
        &rig.pool,
        &key.address(),
        common::l1::Family::Publish,
        &post.l1_node_id,
    )
    .await
    .expect("head")
    .expect("genesis is the head");

    let edit = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        actor,
        PostEditDraft {
            id: post_id,
            title: Some("T2".into()),
            description: None,
            content: Some("B".into()),
            attachments: vec![],
            sensitive: Default::default(),
            p_directed: 0.0,
        },
    )
    .await
    .expect("edit");
    assert_eq!(
        edit.writes[0].proposal.body.asserted_parents[0].to_string(),
        genesis_head
    );
    rig.land(&edit, &key).await;

    let new_head = mirror::chain_head(
        &rig.pool,
        &key.address(),
        common::l1::Family::Publish,
        &post.l1_node_id,
    )
    .await
    .expect("head")
    .expect("head exists");
    assert_eq!(new_head, edit.writes[0].proposal.body.act_id().to_string());
}

/// The chronicle's filters compose: author narrows to Bob's records,
/// terminal to the review that minted a comment — its revision chain —
/// and payload-marked and epoch-window compose on top. Records page
/// backward too: from the newest record's cursor the backward walk serves
/// the older neighbor.
///
/// Carriage is idempotent under a forced double-promotion. Re-running the
/// content landing pass over already-promoted writes is a clean no-op:
/// carriage inserts ignore the conflict and version rows land by their
/// own key, so the pass reports nothing and duplicates nothing. The real
/// `promote_landed` filter never re-selects a landed row, so this
/// exercises a path production does not take.
///
/// The chronicle's filters compose and page in both directions, and re-running the landing pass over already-promoted writes duplicates nothing.
/// ´claim:content:the-chronicle-filters-compose-and-landing-is-idempotent´
#[sqlx::test(migrations = "../../migrations")]
async fn the_chronicle_filters_compose_and_carriage_is_idempotent(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let (bob, bob_key) = rig.funded_actor("bob").await;
    let post_id = rig.post(alice, &alice_key, "T", "B").await;
    let comment = content::prepare_comment(
        &rig.pool,
        &rig.boundary,
        STAGING,
        bob,
        CommentDraft {
            target: post_id,
            content: "c".into(),
            license: license(),
            p_directed: 0.1,
            tags: vec![],
            references: vec![],
            p_interest: 0.1,
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("prepares");
    rig.land(&comment, &bob_key).await;
    let comment_node = content_store::comment(&rig.pool, comment.node)
        .await
        .expect("reads")
        .expect("row")
        .l1_node_id;

    let by_bob = mirror::records(
        &rig.pool,
        &mirror::RecordFilter {
            author: Some(bob_key.address()),
            ..Default::default()
        },
        None,
        false,
        10,
    )
    .await
    .expect("records");
    assert_eq!(by_bob.len(), 1);
    assert_eq!(by_bob[0].family, "review");

    let minting = mirror::records(
        &rig.pool,
        &mirror::RecordFilter {
            terminal: Some(comment_node.clone()),
            ..Default::default()
        },
        None,
        false,
        10,
    )
    .await
    .expect("records");
    assert_eq!(minting.len(), 1);
    assert_eq!(minting[0].record_id, by_bob[0].record_id);

    let publish_epoch = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post")
        .order
        .expect("landed")
        .landed_epoch;
    let windowed = mirror::records(
        &rig.pool,
        &mirror::RecordFilter {
            family: Some("publish".into()),
            payload_marked: Some(true),
            since_epoch: Some(publish_epoch),
            until_epoch: Some(publish_epoch),
            ..Default::default()
        },
        None,
        false,
        10,
    )
    .await
    .expect("records");
    assert_eq!(windowed.len(), 1);
    let outside = mirror::records(
        &rig.pool,
        &mirror::RecordFilter {
            family: Some("publish".into()),
            since_epoch: Some(publish_epoch + 1),
            ..Default::default()
        },
        None,
        false,
        10,
    )
    .await
    .expect("records");
    assert!(outside.is_empty());

    let all = mirror::records(&rig.pool, &mirror::RecordFilter::default(), None, false, 10)
        .await
        .expect("records");
    assert!(all.len() >= 2);
    let newest = (all[0].epoch, all[0].position);
    let older = mirror::records(
        &rig.pool,
        &mirror::RecordFilter::default(),
        Some(newest),
        false,
        1,
    )
    .await
    .expect("forward from newest");
    assert_eq!(older.len(), 1);
    assert_eq!(older[0].record_id, all[1].record_id);
    let back = mirror::records(
        &rig.pool,
        &mirror::RecordFilter::default(),
        Some((older[0].epoch, older[0].position)),
        true,
        5,
    )
    .await
    .expect("backward");
    assert_eq!(back[back.len() - 1].record_id, all[0].record_id);

    let promoted = sqlx::query_as::<_, (Uuid, Uuid, String, String)>(
        "SELECT id, actor_id, act_id, family FROM staged_writes WHERE state = 'landed'",
    )
    .fetch_all(&rig.pool)
    .await
    .expect("landed rows");
    let versions_before = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM post_versions")
        .fetch_one(&rig.pool)
        .await
        .expect("counts");
    let writes: Vec<staged::PromotedWrite> = promoted
        .iter()
        .map(|r| staged::PromotedWrite {
            id: r.0,
            actor_id: r.1,
            act_id: r.2.clone(),
            family: r.3.clone(),
        })
        .collect();
    let failures = content::land_promoted(&rig.pool, &writes).await;
    assert!(
        failures.is_empty(),
        "re-promotion is a no-op, not a failure: {failures:?}"
    );
    let carriage = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM act_payloads")
        .fetch_one(&rig.pool)
        .await
        .expect("counts");
    assert_eq!(carriage, 2, "one carriage row per landed content act");
    let versions_after = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM post_versions")
        .fetch_one(&rig.pool)
        .await
        .expect("counts");
    assert_eq!(versions_after, versions_before, "nothing duplicated");
}

mod galleries {
    //! ´mod:module:galleries´
    //!
    //! The gallery half of the content path: what an attachment list does
    //! to the envelope, to the junction rows, and to a reader — including
    //! the expiry the whole re-keying exists for.

    use super::*;
    use api::media::{self, AttachmentDraft};
    use postgres_store::media as media_store;

    /// An asset row without the upload path: the byte pipeline has its own
    /// end-to-end test and nothing here is about bytes. The digest is what
    /// binds the row to the manifest, so it is the field these fixtures
    /// vary.
    pub(super) async fn asset(pool: &PgPool, author: Uuid, fill: u8) -> Uuid {
        let id = Uuid::new_v4();
        media_store::insert(
            pool,
            id,
            author,
            &[fill; 32],
            "sha256",
            &format!("{id}.webp"),
            "image/webp",
            1024,
            &serde_json::json!({ "v": 1, "aspect_ratio": "4:5" }),
            media_store::MediaScale::Post,
        )
        .await
        .expect("asset row");
        id
    }

    /// A video asset row. The bytes are irrelevant here — the byte
    /// pipeline has its own tests — and what the gallery rules read is
    /// the mime the sniff settled on.
    async fn video_asset(pool: &PgPool, author: Uuid, fill: u8) -> Uuid {
        sized_video_asset(pool, author, fill, 4096).await
    }

    /// A video asset of a stated size — what the per-parent byte cap
    /// reads, and the only thing about the bytes that matters here.
    async fn sized_video_asset(pool: &PgPool, author: Uuid, fill: u8, size: i64) -> Uuid {
        let id = Uuid::new_v4();
        media_store::insert(
            pool,
            id,
            author,
            &[fill; 32],
            "sha256",
            &format!("{id}.mp4"),
            "video/mp4",
            size,
            &serde_json::json!({ "v": 1, "aspect_ratio": "4:5", "duration_ms": 2500 }),
            media_store::MediaScale::Post,
        )
        .await
        .expect("asset row");
        id
    }

    /// The gallery as a client states it, each entry described. The
    /// description is authored here rather than on the asset, which is
    /// the whole point: the same asset can read differently in two
    /// parents.
    pub(super) fn placements(ids: &[Uuid]) -> Vec<AttachmentDraft> {
        ids.iter()
            .enumerate()
            .map(|(i, id)| AttachmentDraft {
                media_id: *id,
                display_order: i as i32,
                is_cover: Some(i == 0),
                alt_text: Some(format!("picture {}", i + 1)),
                cover_media_id: None,
                cover_taken: false,
            })
            .collect()
    }

    /// The gallery a post currently renders, in order — the junction rows
    /// of the version the read side would pick.
    async fn rendered(pool: &PgPool, post_id: Uuid) -> Vec<Uuid> {
        let post = content_store::post(pool, post_id)
            .await
            .expect("reads")
            .expect("post");
        media_store::post_galleries(pool, &[post.version_id])
            .await
            .expect("gallery")
            .into_iter()
            .map(|(_, entry)| entry.asset.id)
            .collect()
    }

    /// The descriptions the rendered gallery carries, in the same order —
    /// read off the junction rows, which is where a placement's alt text
    /// lives (data-model.md "Media attachments").
    async fn described(pool: &PgPool, post_id: Uuid) -> Vec<Option<String>> {
        let post = content_store::post(pool, post_id)
            .await
            .expect("reads")
            .expect("post");
        media_store::post_galleries(pool, &[post.version_id])
            .await
            .expect("gallery")
            .into_iter()
            .map(|(_, entry)| entry.alt_text)
            .collect()
    }

    /// The posters the rendered gallery names, in the same order — read
    /// off the junction rows, which is where a placement's cover lives.
    async fn posters(pool: &PgPool, post_id: Uuid) -> Vec<Option<Uuid>> {
        let post = content_store::post(pool, post_id)
            .await
            .expect("reads")
            .expect("post");
        media_store::post_galleries(pool, &[post.version_id])
            .await
            .expect("gallery")
            .into_iter()
            .map(|(_, entry)| entry.cover_media_id)
            .collect()
    }

    fn media_post(attachments: Vec<AttachmentDraft>) -> PostDraft {
        PostDraft {
            title: Some("Look".into()),
            description: Some("Words beside it".into()),
            content: None,
            license: license(),
            p_directed: 0.1,
            tags: vec![],
            references: vec![],
            attachments,
            sensitive: Default::default(),
        }
    }

    /// A media post lands with its gallery on the version row and its
    /// manifest on the record, the two saying the same thing in the same
    /// order — which is what makes a gallery rebuildable from the record
    /// rather than only from the request that made it.
    ///
    /// A gallery is on the version row and its manifest on the record, the two saying the same thing in the same order, so a gallery is rebuildable from the record alone.
    /// ´claim:content:a-gallery-is-rebuildable-from-its-record´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_media_post_lands_with_its_manifest_and_its_junction_rows(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, key) = rig.funded_actor("alice").await;
        let (a, b) = (
            asset(&rig.pool, actor, 1).await,
            asset(&rig.pool, actor, 2).await,
        );

        let prepared = content::prepare_post(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            media_post(placements(&[a, b])),
        )
        .await
        .expect("prepares");

        let decoded =
            CograContent::decode_payload(&prepared.writes[0].proposal.payload).expect("decodes");
        assert_eq!(decoded.media.len(), 2);
        assert_eq!(decoded.media[0].digest, [1; 32], "array position is order");
        assert_eq!(decoded.media[1].digest, [2; 32]);
        assert_eq!(decoded.media[0].mime, "image/webp");
        assert_eq!(decoded.media[0].alt_text.as_deref(), Some("picture 1"));
        assert_eq!(
            decoded.body.as_deref(),
            Some(""),
            "a media post's words are empty, not absent"
        );
        assert_eq!(
            prepared.writes.len(),
            1,
            "a gallery mints nothing: two pictures, still one act"
        );

        rig.land(&prepared, &key).await;
        assert_eq!(rendered(&rig.pool, prepared.node).await, vec![a, b]);

        assert_eq!(
            described(&rig.pool, prepared.node).await,
            vec![Some("picture 1".to_string()), Some("picture 2".to_string())],
            "each junction row caches what this version's manifest \
             witnessed, so a gallery read never decodes a payload"
        );

        let version = content_store::post(&rig.pool, prepared.node)
            .await
            .expect("reads")
            .expect("post")
            .version_id;
        let entries = media_store::post_galleries(&rig.pool, &[version])
            .await
            .expect("gallery");
        assert!(entries[0].1.is_cover, "the first picture is the cover");
        assert!(!entries[1].1.is_cover);
        assert_eq!(entries[0].1.display_order, 0);
        assert_eq!(entries[1].1.display_order, 1);
    }

    /// A still is stored as it arrived, so its rendition and upload digests
    /// are one value — and both are carried anyway: "always both" is a
    /// rule about the entry's shape, so a reader never has to know which
    /// assets were re-encoded to know which key to read.
    ///
    /// A still carries its rendition and upload digests both, equal because it was stored as it arrived.
    /// ´claim:content:a-still-carries-equal-digests´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_still_carries_equal_rendition_and_upload_digests(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, _key) = rig.funded_actor("alice").await;
        let a = asset(&rig.pool, actor, 4).await;
        let prepared = content::prepare_post(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            media_post(placements(&[a])),
        )
        .await
        .expect("prepares");
        let decoded =
            CograContent::decode_payload(&prepared.writes[0].proposal.payload).expect("decodes");
        assert_eq!(decoded.media[0].digest, [4; 32]);
        assert_eq!(decoded.media[0].upload_digest, Some([4; 32]));
    }

    /// **The D7 scenario.** A post lands with pictures A and B; an edit
    /// changes its words and its gallery to B and C; the edit never lands
    /// and expires. Both halves roll back together — before the gallery
    /// was versioned, the text returned to the landed version and the new
    /// gallery stayed, so a reader saw the old words under the new
    /// pictures and the winning record's manifest disagreed with the
    /// screen.
    ///
    /// The words here are the title and description: a media post's body
    /// *is* its gallery, and words beside media are the description, so
    /// those are the version-row text a media post edits.
    ///
    /// An expired edit rolls its words and its gallery back together, so a reader never meets the old words under the new pictures.
    /// ´claim:content:an-expired-edit-rolls-back-whole´
    #[sqlx::test(migrations = "../../migrations")]
    async fn an_expired_edit_rolls_back_the_words_and_the_gallery_together(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, key) = rig.funded_actor("alice").await;
        let (a, b, c) = (
            asset(&rig.pool, actor, 1).await,
            asset(&rig.pool, actor, 2).await,
            asset(&rig.pool, actor, 3).await,
        );

        let prepared = content::prepare_post(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            PostDraft {
                title: Some("Before".into()),
                description: Some("The landed words".into()),
                content: None,
                license: license(),
                p_directed: 0.1,
                tags: vec![],
                references: vec![],
                attachments: placements(&[a, b]),
                sensitive: Default::default(),
            },
        )
        .await
        .expect("prepares");
        rig.land(&prepared, &key).await;
        let post_id = prepared.node;
        assert_eq!(rendered(&rig.pool, post_id).await, vec![a, b]);

        let edit = content::prepare_post_edit(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            PostEditDraft {
                id: post_id,
                title: Some("After".into()),
                description: Some("The pending words".into()),
                content: None,
                attachments: placements(&[b, c]),
                sensitive: Default::default(),
                p_directed: 0.0,
            },
        )
        .await
        .expect("prepares edit");

        let write = staged::load(&rig.pool, edit.writes[0].id)
            .await
            .expect("loads");
        let pre = common::l1::proposal::PreSigned::sign(&key, write.proposal);
        api::relay::submit_pre_signed(
            &rig.boundary,
            &rig.pool,
            edit.writes[0].id,
            PreSignedParts::from(&pre),
        )
        .await
        .expect("seals");

        let pending = content_store::post(&rig.pool, post_id)
            .await
            .expect("reads")
            .expect("post");
        assert_eq!(pending.description.as_deref(), Some("The pending words"));
        assert_eq!(pending.title.as_deref(), Some("After"));
        assert_eq!(rendered(&rig.pool, post_id).await, vec![b, c]);

        staged::expire_one(&rig.pool, edit.writes[0].id, 999)
            .await
            .expect("expires");

        let after = content_store::post(&rig.pool, post_id)
            .await
            .expect("reads")
            .expect("post");
        assert_eq!(
            after.description.as_deref(),
            Some("The landed words"),
            "the words roll back"
        );
        assert_eq!(after.title.as_deref(), Some("Before"));
        assert_eq!(
            rendered(&rig.pool, post_id).await,
            vec![a, b],
            "and the gallery rolls back with them"
        );
        let remaining = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM post_attachments")
            .fetch_one(&rig.pool)
            .await
            .expect("counts");
        assert_eq!(remaining, 2, "the discarded version took its junction rows");
    }

    /// A superseded version keeps the gallery it carried, so a picture an
    /// edit dropped is still referenced and the orphan sweeper leaves it
    /// alone — right, because the old digests stay committed on the record
    /// that carried them.
    ///
    /// A superseded version keeps the gallery it carried, so a picture an edit dropped is still referenced and survives the orphan sweep.
    /// ´claim:content:a-superseded-version-keeps-its-gallery´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_superseded_version_keeps_its_own_gallery(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, key) = rig.funded_actor("alice").await;
        let (a, b) = (
            asset(&rig.pool, actor, 1).await,
            asset(&rig.pool, actor, 2).await,
        );

        let prepared = content::prepare_post(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            media_post(placements(&[a])),
        )
        .await
        .expect("prepares");
        rig.land(&prepared, &key).await;

        let edit = content::prepare_post_edit(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            PostEditDraft {
                id: prepared.node,
                title: None,
                description: None,
                content: None,
                attachments: placements(&[b]),
                sensitive: Default::default(),
                p_directed: 0.0,
            },
        )
        .await
        .expect("prepares edit");
        rig.land(&edit, &key).await;

        assert_eq!(rendered(&rig.pool, prepared.node).await, vec![b]);
        let swept = media_store::sweep_orphans(&rig.pool, -1.0, 100)
            .await
            .expect("sweeps");
        assert!(
            swept.is_empty(),
            "the dropped picture is still on the superseded version"
        );
    }

    /// A comment carries the smaller gallery and no cover: its media
    /// supports the words rather than replacing them.
    ///
    /// A comment's media supports its words rather than replacing them: the smaller gallery, and no cover.
    /// ´claim:content:a-comments-media-sits-beside-its-words´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_comment_carries_media_beside_its_words(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, key) = rig.funded_actor("alice").await;
        let post = rig.post(actor, &key, "Parent", "Words").await;
        let a = asset(&rig.pool, actor, 7).await;

        let prepared = content::prepare_comment(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            CommentDraft {
                target: post,
                content: "An answer, with a picture".into(),
                license: license(),
                p_directed: 0.1,
                p_interest: 0.1,
                tags: vec![],
                references: vec![],
                attachments: placements(&[a]),
                sensitive: Default::default(),
            },
        )
        .await
        .expect("prepares");
        rig.land(&prepared, &key).await;

        let comment = content_store::comment(&rig.pool, prepared.node)
            .await
            .expect("reads")
            .expect("comment");
        assert_eq!(comment.content, "An answer, with a picture");
        let gallery = media_store::comment_galleries(&rig.pool, &[comment.version_id])
            .await
            .expect("gallery");
        assert_eq!(gallery.len(), 1);
        assert_eq!(gallery[0].1.asset.id, a);
        assert!(!gallery[0].1.is_cover, "a comment gallery has no cover");
    }

    /// `PreparedContent` is not `Debug` — it carries signing material —
    /// so a refusal is unwrapped by matching rather than by `expect_err`.
    fn refused(r: Result<content::PreparedContent, ContentError>) -> ContentError {
        match r {
            Ok(_) => panic!("expected a refusal, got a prepared write"),
            Err(e) => e,
        }
    }

    fn gallery_refusal(e: ContentError) -> (Vec<String>, String) {
        match e {
            ContentError::Gallery(e) => (e.path, e.message),
            other => panic!("expected a gallery refusal, got {other}"),
        }
    }

    /// Every gallery refusal, each naming its offender: the count over the
    /// whole list, an order contradicting the position the envelope will
    /// witness, the same picture twice, an asset that is not there, —
    /// the anti-hijack rule — someone else's picture, and a description
    /// past the cap.
    ///
    /// The last one is why the paths carry an index at all: a description
    /// is authored per entry, so its refusal has to reach the one field
    /// the author can still fix rather than the gallery.
    ///
    /// Every gallery fault refuses the gallery whole and names the entry that caused it, someone else's picture included.
    /// ´claim:content:a-gallery-refuses-whole-and-names-its-offender´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_gallery_is_refused_whole_and_names_the_offending_entry(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, _key) = rig.funded_actor("alice").await;
        let (stranger, _stranger_key) = rig.funded_actor("mallory").await;
        let mine = asset(&rig.pool, actor, 1).await;
        let second = asset(&rig.pool, actor, 2).await;
        let theirs = asset(&rig.pool, stranger, 3).await;

        let mut eleven = Vec::new();
        for fill in 10..21u8 {
            eleven.push(asset(&rig.pool, actor, fill).await);
        }

        let cases: Vec<(Vec<AttachmentDraft>, Vec<String>)> = vec![
            (placements(&eleven), vec!["attachments".into()]),
            (
                vec![AttachmentDraft {
                    media_id: mine,
                    display_order: 3,
                    is_cover: None,
                    alt_text: None,
                    cover_media_id: None,
                    cover_taken: false,
                }],
                vec!["attachments".into(), "0".into(), "displayOrder".into()],
            ),
            (
                vec![
                    AttachmentDraft {
                        media_id: mine,
                        display_order: 0,
                        is_cover: None,
                        alt_text: None,
                        cover_media_id: None,
                        cover_taken: false,
                    },
                    AttachmentDraft {
                        media_id: mine,
                        display_order: 1,
                        is_cover: None,
                        alt_text: None,
                        cover_media_id: None,
                        cover_taken: false,
                    },
                ],
                vec!["attachments".into(), "1".into(), "mediaId".into()],
            ),
            (
                placements(&[Uuid::new_v4()]),
                vec!["attachments".into(), "0".into(), "mediaId".into()],
            ),
            (
                placements(&[theirs]),
                vec!["attachments".into(), "0".into(), "mediaId".into()],
            ),
            (
                vec![
                    AttachmentDraft {
                        media_id: mine,
                        display_order: 0,
                        is_cover: Some(true),
                        alt_text: Some("fine".into()),
                        cover_media_id: None,
                        cover_taken: false,
                    },
                    AttachmentDraft {
                        media_id: second,
                        display_order: 1,
                        is_cover: Some(false),
                        alt_text: Some("x".repeat(media::MAX_ALT_TEXT_CHARS + 1)),
                        cover_media_id: None,
                        cover_taken: false,
                    },
                ],
                vec!["attachments".into(), "1".into(), "altText".into()],
            ),
        ];

        for (attachments, expected) in cases {
            let e = refused(
                content::prepare_post(
                    &rig.pool,
                    &rig.boundary,
                    STAGING,
                    actor,
                    media_post(attachments),
                )
                .await,
            );
            assert_eq!(gallery_refusal(e).0, expected);
        }

        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM staged_writes")
                .fetch_one(&rig.pool)
                .await
                .expect("counts"),
            0,
            "a refused gallery leaves nothing in flight"
        );
    }

    /// A comment's gallery is bounded lower than a post's, checked the
    /// same way and over the whole list.
    ///
    /// A comment's gallery is bounded lower than a post's.
    /// ´claim:content:a-comments-gallery-is-bounded-lower´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_comment_gallery_stops_at_four(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, key) = rig.funded_actor("alice").await;
        let post = rig.post(actor, &key, "Parent", "Words").await;
        let mut five = Vec::new();
        for fill in 1..6u8 {
            five.push(asset(&rig.pool, actor, fill).await);
        }
        let e = refused(
            content::prepare_comment(
                &rig.pool,
                &rig.boundary,
                STAGING,
                actor,
                CommentDraft {
                    target: post,
                    content: "Too many".into(),
                    license: license(),
                    p_directed: 0.1,
                    p_interest: 0.1,
                    tags: vec![],
                    references: vec![],
                    attachments: placements(&five),
                    sensitive: Default::default(),
                },
            )
            .await,
        );
        let (path, message) = gallery_refusal(e);
        assert_eq!(path, vec!["attachments".to_string()]);
        assert!(message.contains("at most 4"), "{message}");
    }

    /// The poster's own rules, checked where the poster is now authored:
    /// on the placement. Each is refused against the `coverMediaId` of
    /// the entry that carried it, and a clip that names none is no
    /// refusal at all — a video can always go without a cover.
    ///
    /// A poster must be a still this account uploaded and still holds, only a video placement may name one, and a clip may go without.
    /// ´claim:content:a-poster-must-be-the-uploaders-own-still´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_poster_outside_the_rules_is_refused(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, key) = rig.funded_actor("alice").await;
        let stranger = rig.funded_actor("bob").await.0;

        let video = video_asset(&rig.pool, actor, 1).await;
        let still = asset(&rig.pool, actor, 2).await;
        let theirs = asset(&rig.pool, stranger, 3).await;
        let second_clip = video_asset(&rig.pool, actor, 4).await;

        let covered = |attachment: Uuid, cover: Option<Uuid>| {
            vec![AttachmentDraft {
                media_id: attachment,
                display_order: 0,
                is_cover: Some(true),
                alt_text: None,
                cover_media_id: cover,
                cover_taken: false,
            }]
        };

        for (attachments, why) in [
            (covered(still, Some(video)), "only a video takes a cover"),
            (covered(video, Some(Uuid::new_v4())), "no such asset"),
            (covered(video, Some(theirs)), "someone else's still"),
            (covered(video, Some(second_clip)), "a video is not a poster"),
        ] {
            let e = refused(
                content::prepare_post(
                    &rig.pool,
                    &rig.boundary,
                    STAGING,
                    actor,
                    media_post(attachments),
                )
                .await,
            );
            assert_eq!(
                gallery_refusal(e).0,
                vec!["attachments", "0", "coverMediaId"],
                "{why}"
            );
        }

        let uncovered = content::prepare_post(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            media_post(covered(video, None)),
        )
        .await
        .expect("a video can always go without a cover");
        rig.land(&uncovered, &key).await;
        assert_eq!(rendered(&rig.pool, uncovered.node).await, vec![video]);
    }

    /// The video composition rule: a body is ten pictures or one video,
    /// and the video brings its cover on the placement rather than as a
    /// second attachment — so a video sharing a gallery with anything is
    /// refused, and a video alone is the whole body.
    ///
    /// A body is pictures or one video: a video sharing a gallery with another asset is refused, and a video alone lands.
    /// ´claim:content:a-video-is-the-whole-body´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_video_may_not_share_a_body_with_pictures(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, key) = rig.funded_actor("alice").await;

        let video = video_asset(&rig.pool, actor, 1).await;
        let picture = asset(&rig.pool, actor, 2).await;

        let e = refused(
            content::prepare_post(
                &rig.pool,
                &rig.boundary,
                STAGING,
                actor,
                media_post(placements(&[video, picture])),
            )
            .await,
        );
        let (path, message) = gallery_refusal(e);
        assert_eq!(path, vec!["attachments", "0", "mediaId"]);
        assert!(message.contains("one video"), "{message}");

        let alone = content::prepare_post(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            media_post(placements(&[video])),
        )
        .await
        .expect("a video is a body on its own");
        rig.land(&alone, &key).await;
        assert_eq!(
            rendered(&rig.pool, alone.node).await,
            vec![video],
            "the video is the gallery; its cover rides the placement"
        );
    }

    /// The poster survives the whole round trip — authored on the
    /// placement, witnessed in the manifest, written back onto the
    /// junction row from the record — and an edit naming a different one
    /// is a new version of the post rather than a touch on the clip.
    ///
    /// A poster is authored on the placement, witnessed in the record, and swapped by an edit without the clip moving.
    /// ´claim:content:a-poster-is-a-placement-fact-an-edit-can-swap´
    #[sqlx::test(migrations = "../../migrations")]
    async fn an_edit_swaps_the_poster_without_touching_the_clip(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, key) = rig.funded_actor("alice").await;

        let video = video_asset(&rig.pool, actor, 1).await;
        let first = asset(&rig.pool, actor, 2).await;
        let second = asset(&rig.pool, actor, 3).await;

        let placement = |cover: Uuid| {
            vec![AttachmentDraft {
                media_id: video,
                display_order: 0,
                is_cover: Some(true),
                alt_text: None,
                cover_media_id: Some(cover),
                cover_taken: false,
            }]
        };

        let created = content::prepare_post(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            media_post(placement(first)),
        )
        .await
        .expect("a covered clip");
        rig.land(&created, &key).await;
        assert_eq!(posters(&rig.pool, created.node).await, vec![Some(first)]);

        let edited = content::prepare_post_edit(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            PostEditDraft {
                id: created.node,
                title: Some("Look".into()),
                description: Some("Words beside it".into()),
                content: None,
                attachments: placement(second),
                sensitive: Default::default(),
                p_directed: 0.0,
            },
        )
        .await
        .expect("a new version naming another poster");
        rig.land(&edited, &key).await;
        assert_eq!(
            posters(&rig.pool, created.node).await,
            vec![Some(second)],
            "the cover swapped without the clip's row moving"
        );
        assert_eq!(rendered(&rig.pool, created.node).await, vec![video]);
    }

    /// A comment carries a video the way a post does, at half the byte
    /// budget — and the cap is applied here rather than at the upload,
    /// which is the only moment that knows which parent the asset is
    /// headed for.
    ///
    /// A comment carries one video at half a post's byte budget, the cap being applied where the parent is finally known.
    /// ´claim:content:a-comment-carries-a-video-at-half-the-budget´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_comments_video_is_capped_at_half_a_posts(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, key) = rig.funded_actor("alice").await;
        let post = rig.post(actor, &key, "Parent", "Words").await;

        let mib = 1024 * 1024;
        let under = sized_video_asset(&rig.pool, actor, 1, 49 * mib).await;
        let over = sized_video_asset(&rig.pool, actor, 2, 51 * mib).await;

        let comment = |asset: Uuid| CommentDraft {
            target: post,
            content: "Look at this".into(),
            license: license(),
            p_directed: 0.1,
            p_interest: 0.1,
            tags: vec![],
            references: vec![],
            attachments: placements(&[asset]),
            sensitive: Default::default(),
        };

        let landed =
            content::prepare_comment(&rig.pool, &rig.boundary, STAGING, actor, comment(under))
                .await
                .expect("a comment carries a video under its cap");
        rig.land(&landed, &key).await;

        let e = refused(
            content::prepare_comment(&rig.pool, &rig.boundary, STAGING, actor, comment(over)).await,
        );
        let (path, message) = gallery_refusal(e);
        assert_eq!(path, vec!["attachments", "0", "mediaId"]);
        assert!(message.contains("larger than"), "{message}");

        let on_a_post = content::prepare_post(
            &rig.pool,
            &rig.boundary,
            STAGING,
            actor,
            media_post(placements(&[over])),
        )
        .await
        .expect("the same video is under a post's own cap");
        rig.land(&on_a_post, &key).await;
    }

    /// A video past even a post's cap is refused, so the widest limit
    /// the upload admits is still a limit at the attachment.
    ///
    /// A video larger than a post's own cap is refused at the attachment.
    /// ´claim:content:a-posts-video-cap-is-enforced-too´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_video_past_a_posts_cap_is_refused(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, _key) = rig.funded_actor("alice").await;
        let huge = sized_video_asset(&rig.pool, actor, 3, 101 * 1024 * 1024).await;

        let e = refused(
            content::prepare_post(
                &rig.pool,
                &rig.boundary,
                STAGING,
                actor,
                media_post(placements(&[huge])),
            )
            .await,
        );
        let (path, message) = gallery_refusal(e);
        assert_eq!(path, vec!["attachments", "0", "mediaId"]);
        assert!(message.contains("larger than"), "{message}");
    }

    /// The body's exclusive-or, refused from both sides — words beside a
    /// gallery, and a post with neither — on a create and on an edit.
    ///
    /// A post's body is words or media and never both or neither, refused from both sides on a create and on an edit alike.
    /// ´claim:content:a-body-is-words-or-media´
    #[sqlx::test(migrations = "../../migrations")]
    async fn a_post_body_is_words_or_media_and_never_both_or_neither(pool: PgPool) {
        let rig = Rig::new(pool).await;
        let (actor, key) = rig.funded_actor("alice").await;
        let a = asset(&rig.pool, actor, 1).await;

        let both = PostDraft {
            content: Some("Words".into()),
            ..media_post(placements(&[a]))
        };
        let neither = PostDraft {
            content: Some("   ".into()),
            ..media_post(vec![])
        };
        for draft in [both, neither] {
            match refused(
                content::prepare_post(&rig.pool, &rig.boundary, STAGING, actor, draft).await,
            ) {
                ContentError::BadInput { field, .. } => assert_eq!(field, "content"),
                other => panic!("expected a body refusal, got {other}"),
            }
        }

        let post = rig.post(actor, &key, "Parent", "Words").await;
        match refused(
            content::prepare_post_edit(
                &rig.pool,
                &rig.boundary,
                STAGING,
                actor,
                PostEditDraft {
                    id: post,
                    title: None,
                    description: None,
                    content: Some("Words".into()),
                    attachments: placements(&[a]),
                    sensitive: Default::default(),
                    p_directed: 0.0,
                },
            )
            .await,
        ) {
            ContentError::BadInput { field, .. } => assert_eq!(field, "content"),
            other => panic!("expected a body refusal, got {other}"),
        }
    }
}

/// The edit draft every stranded-landing test below prepares.
fn titled_edit(id: Uuid, title: &str) -> PostEditDraft {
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

/// A reply draft toward `target`.
fn reply(target: Uuid, content: &str) -> CommentDraft {
    CommentDraft {
        target,
        content: content.into(),
        license: license(),
        p_directed: 0.1,
        tags: vec![],
        references: vec![],
        p_interest: 0.1,
        attachments: vec![],
        sensitive: Default::default(),
    }
}

/// A new post whose write a pass marked landed and never promoted has no
/// landing order, so every listing serves it in the pending band above
/// every landed post, for ever. Confirm drops that mark (data-model.md
/// "Staged writes", "Content nodes"), so the next pass promotes it.
///
/// A new post left unpromoted by an interrupted pass is promoted by the next pass, so it leaves the pending band.
/// ´claim:content:a-stranded-post-is-promoted-by-the-next-pass´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_left_pending_by_an_interrupted_pass_lands_on_the_next(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let prepared = content::prepare_post(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        PostDraft {
            title: Some("Stranded".into()),
            description: None,
            content: Some("Body".into()),
            license: license(),
            p_directed: 0.1,
            tags: vec![],
            references: vec![],
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("prepares post");
    rig.land_interrupted(&prepared, &alice_key).await;
    rig.close_and_ingest().await;

    let post = content_store::post(&rig.pool, prepared.node)
        .await
        .expect("reads")
        .expect("post");
    assert!(post.order.is_some(), "the post is still pending: {post:?}");
    assert!(!post.version_pending);
}

/// A stranded draft for the cadence tests: a new post whose write a pass
/// marked landed and never promoted, outside the driver under test.
async fn strand_a_post(rig: &Rig, alice: Uuid, alice_key: &ActorKey) -> Uuid {
    let prepared = content::prepare_post(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        PostDraft {
            title: Some("Stranded".into()),
            description: None,
            content: Some("Body".into()),
            license: license(),
            p_directed: 0.1,
            tags: vec![],
            references: vec![],
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("prepares post");
    rig.land_interrupted(&prepared, alice_key).await;
    prepared.node
}

async fn post_is_landed(rig: &Rig, node: Uuid) -> bool {
    content_store::post(&rig.pool, node)
        .await
        .expect("reads")
        .expect("post")
        .order
        .is_some()
}

/// The server loop's driver runs the stranded checks on its first pass,
/// skips them on an idle pass inside its interval — the stranded post
/// stays pending there — and runs them again on the next pass that
/// ingests an epoch, which promotes it.
///
/// The server loop runs the stranded checks on its first pass and on a pass that ingests an epoch, and skips them on an idle pass inside its interval.
/// ´claim:content:the-loop-checks-stranded-writes-on-epoch-passes´
#[sqlx::test(migrations = "../../migrations")]
async fn the_loop_skips_stranded_checks_on_idle_passes_and_heals_on_the_next_epoch(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let start = std::time::Instant::now();
    let mut cadence = api::ingest::StrandedCadence::new(std::time::Duration::from_secs(60));

    rig.drive(&mut cadence, start).await;
    assert_eq!(cadence.checks_run(), 1, "the first pass checks");

    let node = strand_a_post(&rig, alice, &alice_key).await;
    let idle = rig
        .drive(&mut cadence, start + std::time::Duration::from_secs(2))
        .await;
    assert_eq!(idle.epochs, 0);
    assert_eq!(
        cadence.checks_run(),
        1,
        "an idle pass inside the interval does not check"
    );
    assert!(
        !post_is_landed(&rig, node).await,
        "nothing healed the post yet"
    );

    rig.standin.close_epoch().await.expect("closes");
    let epoch = rig
        .drive(&mut cadence, start + std::time::Duration::from_secs(4))
        .await;
    assert_eq!(epoch.epochs, 1);
    assert_eq!(cadence.checks_run(), 2, "an epoch pass checks");
    assert!(
        post_is_landed(&rig, node).await,
        "the epoch pass promoted the post"
    );
    assert!(
        epoch.promotion_failures.is_empty(),
        "{:?}",
        epoch.promotion_failures
    );
}

/// With no epoch at all, the stranded post waits at most the interval:
/// the first idle pass past it runs the checks and promotes the post.
///
/// An idle server loop runs the stranded checks once its interval has passed, so a stranded write waits at most that long.
/// ´claim:content:an-idle-loop-checks-stranded-writes-within-its-interval´
#[sqlx::test(migrations = "../../migrations")]
async fn an_idle_loop_heals_a_stranded_post_once_its_interval_passes(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let start = std::time::Instant::now();
    let interval = std::time::Duration::from_secs(60);
    let mut cadence = api::ingest::StrandedCadence::new(interval);

    rig.drive(&mut cadence, start).await;
    let node = strand_a_post(&rig, alice, &alice_key).await;
    let idle = rig.drive(&mut cadence, start + interval).await;
    assert_eq!(idle.epochs, 0);
    assert_eq!(
        cadence.checks_run(),
        2,
        "the idle pass past the interval checks"
    );
    assert!(post_is_landed(&rig, node).await, "and promoted the post");
}

/// A post edit whose write a pass marked landed and never promoted keeps
/// its version pending, and the post read puts a pending version first —
/// so it would outrank every later landed edit for ever. The next pass
/// promotes it, and the later edit stands.
///
/// A post edit left unpromoted by an interrupted pass is promoted by the next pass, so a later landed edit is not outranked by it.
/// ´claim:content:a-stranded-post-edit-is-promoted-by-the-next-pass´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_edit_left_pending_by_an_interrupted_pass_lands_on_the_next(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let post_id = rig.post(alice, &alice_key, "Title", "Body").await;
    let first = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        titled_edit(post_id, "Stranded"),
    )
    .await
    .expect("prepares the first edit");
    rig.land_interrupted(&first, &alice_key).await;
    let later = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        titled_edit(post_id, "Later"),
    )
    .await
    .expect("the landed edit no longer holds the chain");
    rig.land(&later, &alice_key).await;

    let post = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");
    assert!(!post.version_pending, "a version stays pending: {post:?}");
    assert_eq!(post.title.as_deref(), Some("Later"));
    let pending: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM post_versions WHERE post_id = $1 AND pending")
            .bind(post_id)
            .fetch_one(&rig.pool)
            .await
            .expect("counts");
    assert_eq!(pending, 0);
}

/// A new comment whose write a pass marked landed and never promoted has
/// no landing order, so the thread serves it among the pending replies
/// for ever. The next pass promotes it.
///
/// A new comment left unpromoted by an interrupted pass is promoted by the next pass, so it leaves the pending replies.
/// ´claim:content:a-stranded-comment-is-promoted-by-the-next-pass´
#[sqlx::test(migrations = "../../migrations")]
async fn a_comment_left_pending_by_an_interrupted_pass_lands_on_the_next(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let post_id = rig.post(alice, &alice_key, "Title", "Body").await;
    let comment = content::prepare_comment(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        reply(post_id, "Stranded"),
    )
    .await
    .expect("prepares comment");
    rig.land_interrupted(&comment, &alice_key).await;
    rig.close_and_ingest().await;

    let row = content_store::comment(&rig.pool, comment.node)
        .await
        .expect("reads")
        .expect("comment");
    assert!(row.order.is_some(), "the comment is still pending: {row:?}");
    assert!(!row.version_pending);
}

/// A comment edit whose write a pass marked landed and never promoted
/// keeps its version pending, outranking every later landed edit, until
/// the next pass promotes it.
///
/// A comment edit left unpromoted by an interrupted pass is promoted by the next pass, so a later landed edit is not outranked by it.
/// ´claim:content:a-stranded-comment-edit-is-promoted-by-the-next-pass´
#[sqlx::test(migrations = "../../migrations")]
async fn a_comment_edit_left_pending_by_an_interrupted_pass_lands_on_the_next(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let post_id = rig.post(alice, &alice_key, "Title", "Body").await;
    let comment = content::prepare_comment(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        reply(post_id, "First"),
    )
    .await
    .expect("prepares comment");
    rig.land(&comment, &alice_key).await;
    let edit = |content: &str| CommentEditDraft {
        id: comment.node,
        content: content.into(),
        attachments: vec![],
        sensitive: Default::default(),
    };
    let first =
        content::prepare_comment_edit(&rig.pool, &rig.boundary, STAGING, alice, edit("Stranded"))
            .await
            .expect("prepares the first edit");
    rig.land_interrupted(&first, &alice_key).await;
    let later =
        content::prepare_comment_edit(&rig.pool, &rig.boundary, STAGING, alice, edit("Later"))
            .await
            .expect("the landed edit no longer holds the chain");
    rig.land(&later, &alice_key).await;

    let row = content_store::comment(&rig.pool, comment.node)
        .await
        .expect("reads")
        .expect("comment");
    assert!(!row.version_pending, "a version stays pending: {row:?}");
    assert_eq!(row.content, "Later");
}

/// Expires a signed content write, taking its pending display rows with
/// it, then runs a pass that marks its late-landing record landed and
/// stops before the promotion's insert branch writes the rows again.
/// Returns that pass's landed writes, for an overlapping confirm.
async fn land_after_expiry_interrupted(
    rig: &Rig,
    prepared: &content::PreparedContent,
    key: &ActorKey,
) -> Vec<staged::PromotedWrite> {
    let id = prepared.writes[0].id;
    rig.sign_and_relay(id, key).await;
    staged::expire_one(&rig.pool, id, 0).await.expect("expires");
    let landed = rig.close_and_mirror_unpromoted().await;
    assert!(
        landed.iter().any(|w| w.id == id),
        "the interrupted pass marked the write landed"
    );
    landed
}

/// Two full passes, then a confirm of `landed` overlapping them — the
/// dev CLI's pass beside the live loop. The passes must write the node's
/// missing version, leaving it `rows` rows, and the overlap none more.
async fn heal_twice_and_overlap(
    rig: &Rig,
    landed: &[staged::PromotedWrite],
    (table, column, node): (&str, &str, Uuid),
    rows: i64,
) {
    let [write] = landed else {
        panic!("the interrupted pass landed one write: {landed:?}");
    };
    rig.close_and_ingest().await;
    rig.close_and_ingest().await;
    assert_eq!(
        version_rows(&rig.pool, table, column, node).await,
        rows,
        "the next passes leave the landed write unwritten"
    );
    let failures = content::land_promoted(&rig.pool, landed).await;
    assert!(failures.is_empty(), "the overlap failed: {failures:?}");
    assert_eq!(
        version_rows(&rig.pool, table, column, node).await,
        rows,
        "a confirm overlapping the passes appends a row"
    );
    assert!(
        staged::landed_without_content_row(&rig.pool)
            .await
            .expect("reads")
            .is_empty(),
        "a written write is chosen again"
    );
    assert_landed_as_its_record(&rig.pool, (table, column, node), write).await;
}

/// Asserts the version row `write` owns stands under its own record's
/// landing coordinates, keyed by its authoring instant, not pending —
/// the key every read orders versions by.
async fn assert_landed_as_its_record(
    pool: &PgPool,
    (table, column, node): (&str, &str, Uuid),
    write: &staged::PromotedWrite,
) {
    let authored = staged::load(pool, write.id)
        .await
        .expect("loads")
        .pre_signed_at
        .expect("signed");
    let record = mirror::record_meta(pool, &write.act_id)
        .await
        .expect("reads")
        .expect("mirrored")
        .landing();
    let row: (Option<i64>, Option<i64>, bool) = sqlx::query_as(&format!(
        "SELECT landed_epoch, position, pending FROM {table} WHERE {column} = $1 AND created_at = $2"
    ))
    .bind(node)
    .bind(authored)
    .fetch_one(pool)
    .await
    .expect("the write's own version row");
    assert_eq!(
        row,
        (Some(record.landed_epoch), Some(record.position), false),
        "the written row stands under its record's coordinates"
    );
}

/// The version rows one node holds, pending and landed alike.
async fn version_rows(pool: &PgPool, table: &str, column: &str, node: Uuid) -> i64 {
    sqlx::query_scalar(&format!("SELECT COUNT(*) FROM {table} WHERE {column} = $1"))
        .bind(node)
        .fetch_one(pool)
        .await
        .expect("counts")
}

/// A post landing after its pending rows expired is promoted by the
/// insert branch alone. A pass that marks the write landed and stops
/// before that insert leaves no display row at all — nothing pending to
/// retry, and no later pass marks the write landed again — so the record
/// stands on L1 and in the mirror while the post never shows. The next
/// pass writes the rows, once.
///
/// A post landing after its expiry whose promotion never ran is written by the next pass, once.
/// ´claim:content:an-unwritten-late-post-is-written-by-the-next-pass´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_landing_after_expiry_left_unwritten_is_written_by_the_next_pass(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let prepared = content::prepare_post(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        PostDraft {
            title: Some("Late".into()),
            description: None,
            content: Some("Body".into()),
            license: license(),
            p_directed: 0.1,
            tags: vec![],
            references: vec![],
            attachments: vec![],
            sensitive: Default::default(),
        },
    )
    .await
    .expect("prepares post");
    let landed = land_after_expiry_interrupted(&rig, &prepared, &alice_key).await;
    assert!(
        content_store::post(&rig.pool, prepared.node)
            .await
            .expect("reads")
            .is_none(),
        "expiry took the pending rows"
    );

    heal_twice_and_overlap(
        &rig,
        &landed,
        ("post_versions", "post_id", prepared.node),
        1,
    )
    .await;

    let post = content_store::post(&rig.pool, prepared.node)
        .await
        .expect("reads")
        .expect("the landed post has no display row");
    assert!(post.order.is_some());
    assert!(!post.version_pending);
    assert_eq!(post.title.as_deref(), Some("Late"));
}

/// The edit twin: an edit landing after its pending version expired,
/// whose insert never ran, leaves the post showing the text before it.
/// The next pass appends the edit's version, once.
///
/// A post edit landing after its expiry whose promotion never ran is written by the next pass, once.
/// ´claim:content:an-unwritten-late-post-edit-is-written-by-the-next-pass´
#[sqlx::test(migrations = "../../migrations")]
async fn a_post_edit_landing_after_expiry_left_unwritten_is_written_by_the_next_pass(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let post_id = rig.post(alice, &alice_key, "Title", "Body").await;
    let edit = content::prepare_post_edit(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        titled_edit(post_id, "Late"),
    )
    .await
    .expect("prepares the edit");
    let landed = land_after_expiry_interrupted(&rig, &edit, &alice_key).await;

    heal_twice_and_overlap(&rig, &landed, ("post_versions", "post_id", post_id), 2).await;

    let post = content_store::post(&rig.pool, post_id)
        .await
        .expect("reads")
        .expect("post");
    assert_eq!(post.title.as_deref(), Some("Late"), "the edit never shows");
    assert!(!post.version_pending);
}

/// The comment twin of the post case.
///
/// A comment landing after its expiry whose promotion never ran is written by the next pass, once.
/// ´claim:content:an-unwritten-late-comment-is-written-by-the-next-pass´
#[sqlx::test(migrations = "../../migrations")]
async fn a_comment_landing_after_expiry_left_unwritten_is_written_by_the_next_pass(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let (alice, alice_key) = rig.funded_actor("alice").await;
    let post_id = rig.post(alice, &alice_key, "Title", "Body").await;
    let comment = content::prepare_comment(
        &rig.pool,
        &rig.boundary,
        STAGING,
        alice,
        reply(post_id, "Late"),
    )
    .await
    .expect("prepares comment");
    let landed = land_after_expiry_interrupted(&rig, &comment, &alice_key).await;

    heal_twice_and_overlap(
        &rig,
        &landed,
        ("comment_versions", "comment_id", comment.node),
        1,
    )
    .await;

    let row = content_store::comment(&rig.pool, comment.node)
        .await
        .expect("reads")
        .expect("the landed comment has no display row");
    assert!(row.order.is_some());
    assert_eq!(row.content, "Late");
}
