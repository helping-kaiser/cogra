//! The entry ceremony's landing (auth.md "Approval and landing"; EC-R1 to
//! EC-R3): an account lands when its own admission Registration and the
//! first vouch-Opinion on any of its paths have both confirmed in the
//! mirror; a vouch that never lands lapses and its path waits again; any
//! member may vouch anew; the landing closes the other paths; and the two
//! provenance reads split — the link issuer lends the borrowed view, the
//! admitting voucher is `invitedBy`.
//!
//! Paths beyond the registration path are staged the way they come to
//! exist: another member takes the account up from its ask link
//! (`stageApplicant`), so each is a real queue entry in that member's
//! queue, approvable and rejectable through the real verbs.

use std::sync::{Arc, Mutex};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use chrono::{Duration, Utc};
use common::l1::census::Family;
use common::l1::client::ActorKey;
use common::l1::encoding::Encoder;
use common::l1::handshake::{Proposal, StructuralBody, canonical_dep_list};
use common::l1::identifier::{ActId, NodeId};
use common::l1::proposal::PreSigned;
use l1_standin::{StandIn, StandInConfig};
use postgres_store::staged::{self, PreSignedParts, StagedState};
use postgres_store::{PgPool, auth as store, mirror};
use serde_json::Value;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use uuid::Uuid;

use api::auth::{AuthConfig, Viewer};
use api::l1::StandInBoundary;
use api::onboarding::{self, Approval, OnboardingConfig, OnboardingError, RegistrationInput};
use api::prepare::Prepared;
use api::ratelimit::SigningRateLimit;
use api::schema::{ApiSchema, QueryBudgets, build_with};

mod rig;

#[derive(Default)]
struct SilentMailer(Mutex<Vec<api::mailer::Mail>>);

impl api::mailer::Mailer for SilentMailer {
    fn send(
        &self,
        mail: api::mailer::Mail,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + '_>> {
        Box::pin(async move {
            self.0.lock().expect("mailbox").push(mail);
        })
    }
}

struct Member {
    id: Uuid,
    key: ActorKey,
}

struct Applicant {
    account: Uuid,
    key: ActorKey,
}

struct Rig {
    pool: PgPool,
    standin: StandIn,
    boundary: StandInBoundary,
    mailer: SilentMailer,
    cfg: OnboardingConfig,
    auth_cfg: AuthConfig,
    schema: ApiSchema,
}

impl Rig {
    async fn settling_after(pool: PgPool, delay: i64) -> Self {
        let standin = StandIn::new(
            pool.clone(),
            StandInConfig::default()
                .settling_after(delay)
                .expect("config"),
        );
        let (ctx, _) = rig::api_context(
            pool.clone(),
            Arc::new(api::mailer::DevMailer::new(None)),
            api::ratelimit::RateLimitConfig::unlimited(),
        );
        Self {
            boundary: StandInBoundary(standin.clone()),
            standin,
            pool,
            mailer: SilentMailer::default(),
            cfg: OnboardingConfig::default(),
            auth_cfg: AuthConfig::ephemeral().expect("cfg"),
            schema: build_with(ctx, QueryBudgets::release()),
        }
    }

    async fn new(pool: PgPool) -> Self {
        Self::settling_after(pool, 0).await
    }

    async fn member(&self, handle: &str) -> Member {
        let key = ActorKey::generate();
        let id = Uuid::new_v4();
        let mut conn = self.pool.acquire().await.expect("conn");
        postgres_store::genesis::insert_actor(
            &mut conn,
            id,
            "user",
            handle,
            &key.public_key_bytes(),
            &key.address(),
        )
        .await
        .expect("actor");
        drop(conn);
        postgres_store::genesis::insert_credentials(
            &self.pool,
            id,
            &format!("{handle}@example.com"),
            "$argon2id$fake",
        )
        .await
        .expect("credentials");
        self.standin
            .credit_burn(&key.address(), 10_000_000)
            .await
            .expect("burn");
        Member { id, key }
    }

    async fn link(&self, issuer: Uuid) -> Uuid {
        store::create_invite_link(
            &self.pool,
            Uuid::new_v4(),
            issuer,
            false,
            Utc::now() + Duration::days(1),
        )
        .await
        .expect("link")
        .id
    }

    /// Registers through `issuer`'s link, verifies, attaches a key.
    async fn applicant(&self, issuer: Uuid, handle: &str) -> Applicant {
        let link = self.link(issuer).await;
        let key = ActorKey::generate();
        let account = onboarding::register(
            &self.pool,
            &self.auth_cfg,
            &self.mailer,
            &api::breach::DisabledCorpus,
            "http://localhost:3000",
            RegistrationInput {
                invite_link: link,
                handle: handle.into(),
                email: format!("{handle}@example.com"),
                password: "a strong password".into(),
                device_label: None,
                date_of_birth: Some(rig::ADULT_BIRTH.to_string().into()),
            },
        )
        .await
        .expect("registers")
        .session
        .user_id;
        sqlx::query("UPDATE user_credentials SET email_verified_at = NOW() WHERE actor_id = $1")
            .bind(account)
            .execute(&self.pool)
            .await
            .expect("verify");
        onboarding::attach_actor_key(&self.pool, account, key.public_key_bytes(), key.address())
            .await
            .expect("attaches");
        Applicant { account, key }
    }

    /// Another path of `account`, in `owner`'s queue: `owner` takes the
    /// account up from its ask link (module docs).
    async fn path(&self, account: Uuid, owner: Uuid) -> Uuid {
        let ask_link = store::ask_link_of(&self.pool, account)
            .await
            .expect("ask link read")
            .expect("an applicant has an ask link");
        onboarding::stage_applicant(&self.pool, owner, ask_link)
            .await
            .expect("stages")
            .id
    }

    async fn registration_path(&self, account: Uuid) -> Uuid {
        sqlx::query_scalar(
            "SELECT id FROM auth_applications WHERE account_id = $1 ORDER BY created_at LIMIT 1",
        )
        .bind(account)
        .fetch_one(&self.pool)
        .await
        .expect("path")
    }

    async fn try_vouch(
        &self,
        voucher: &Member,
        path: Uuid,
    ) -> Result<Prepared, Vec<onboarding::ApprovalFault>> {
        onboarding::approve_applicants(
            &self.pool,
            &self.boundary,
            &self.cfg,
            &SigningRateLimit::UNLIMITED,
            voucher.id,
            &[Approval {
                application: path,
                p_d: 0.4,
                p_i: 0.2,
            }],
        )
        .await
        .map(|mut prepared| prepared.remove(0))
    }

    async fn vouch(&self, voucher: &Member, path: Uuid) -> Prepared {
        self.try_vouch(voucher, path).await.expect("vouches")
    }

    /// The device's two signing legs over one staged write.
    async fn sign(&self, key: &ActorKey, staged_id: Uuid) {
        let write = staged::load(&self.pool, staged_id).await.expect("loads");
        let pre = PreSigned::sign(key, write.proposal.clone());
        let sealed = api::relay::submit_pre_signed(
            &self.boundary,
            &self.pool,
            staged_id,
            PreSignedParts::from(&pre),
        )
        .await
        .expect("seals");
        let host_key = self.standin.host_public_key().await.expect("host key");
        let witness = pre.approve(key, &sealed, &host_key).expect("approves");
        api::relay::submit_approval(
            &self.boundary,
            &self.pool,
            staged_id,
            witness.approval_signature,
        )
        .await
        .expect("relays");
    }

    /// The applicant's live admission Registration.
    async fn registration(&self, account: Uuid) -> staged::StagedWrite {
        staged::list_for_actor(&self.pool, account)
            .await
            .expect("lists")
            .into_iter()
            .find(|w| {
                w.proposal.body.family == Family::Registration
                    && w.proposal.body.asserted_parents.is_empty()
                    && w.state != StagedState::Expired
            })
            .expect("a live admission Registration")
    }

    async fn sign_registration(&self, applicant: &Applicant) -> staged::StagedWrite {
        let registration = self.registration(applicant.account).await;
        self.sign(&applicant.key, registration.id).await;
        registration
    }

    async fn ingest_under(&self, gc_after_epochs: i64) -> api::ingest::IngestOutcome {
        let outcome = api::ingest::ingest_pending(&self.boundary, &self.pool, gc_after_epochs)
            .await
            .expect("ingests");
        assert!(
            outcome.promotion_failures.is_empty(),
            "promotion failed: {:?}",
            outcome.promotion_failures
        );
        outcome
    }

    async fn ingest(&self) -> api::ingest::IngestOutcome {
        self.ingest_under(self.cfg.gc_after_epochs).await
    }

    /// Closes an epoch, empty or not, and ingests it.
    async fn close(&self) -> api::ingest::IngestOutcome {
        self.standin.close_epoch().await.expect("closes");
        self.ingest().await
    }

    /// One published epoch carried by a throwaway funded actor — the
    /// substrate's clock — ingested under `gc_after_epochs`.
    async fn tick_under(&self, gc_after_epochs: i64) -> api::ingest::IngestOutcome {
        let ticker = ActorKey::generate();
        self.standin
            .credit_burn(&ticker.address(), 10_000_000)
            .await
            .expect("burn");
        let mut payload = Encoder::new();
        payload.array(2);
        payload.uint(1);
        payload.text("ticker");
        let pre = PreSigned::sign(
            &ticker,
            Proposal {
                body: StructuralBody {
                    author: ticker.address(),
                    seq: 0,
                    family: Family::Registration,
                    middle: None,
                    target: NodeId::Prof(ticker.address()),
                    p_d: 1.0,
                    p_i: 1.0,
                    settlement_ref: None,
                    license: None,
                    asserted_parents: vec![],
                },
                payload: payload.finish(),
                deps: vec![],
            },
        );
        let sealed = self.standin.seal(pre.submission()).await.expect("seals");
        let host_key = self.standin.host_public_key().await.expect("host key");
        let witness = pre.approve(&ticker, &sealed, &host_key).expect("approves");
        self.standin.approve(witness).await.expect("approval");
        self.standin.close_epoch().await.expect("closes");
        self.ingest_under(gc_after_epochs).await
    }

    async fn state(&self, account: Uuid) -> String {
        sqlx::query_scalar("SELECT account_state FROM user_credentials WHERE actor_id = $1")
            .bind(account)
            .fetch_one(&self.pool)
            .await
            .expect("state")
    }

    async fn application(&self, path: Uuid) -> store::Application {
        store::application(&self.pool, path)
            .await
            .expect("query")
            .expect("path")
    }

    async fn landed_paths(&self, account: Uuid) -> Vec<Uuid> {
        sqlx::query_scalar(
            "SELECT id FROM auth_applications WHERE account_id = $1 AND landed_at IS NOT NULL",
        )
        .bind(account)
        .fetch_all(&self.pool)
        .await
        .expect("query")
    }

    async fn vouch_row(
        &self,
        act_id: &str,
    ) -> (Option<chrono::DateTime<Utc>>, Option<chrono::DateTime<Utc>>) {
        sqlx::query_as(
            "SELECT lapsed_at, landed_at FROM auth_application_vouches WHERE act_id = $1",
        )
        .bind(act_id)
        .fetch_one(&self.pool)
        .await
        .expect("vouch row")
    }

    async fn count(&self, sql: &str, account: Uuid) -> i64 {
        sqlx::query_scalar(sql)
            .bind(account)
            .fetch_one(&self.pool)
            .await
            .expect("count")
    }

    /// One GraphQL read as the account itself.
    async fn me(&self, account: Uuid, selection: &str) -> Value {
        let viewer = Some(Viewer {
            user_id: account,
            session_id: Uuid::new_v4(),
        });
        let response = self
            .schema
            .execute(async_graphql::Request::new(format!("{{ {selection} }}")).data(viewer))
            .await;
        assert!(response.errors.is_empty(), "{:?}", response.errors);
        response.data.into_json().expect("json")
    }

    /// One GraphQL request as `account` (None: anonymous), returned whole.
    async fn exec(&self, account: Option<Uuid>, query: &str, variables: Value) -> Value {
        let viewer = account.map(|user_id| Viewer {
            user_id,
            session_id: Uuid::new_v4(),
        });
        let response = self
            .schema
            .execute(
                async_graphql::Request::new(query)
                    .variables(async_graphql::Variables::from_json(variables))
                    .data(viewer),
            )
            .await;
        serde_json::to_value(&response).expect("json")
    }

    /// Whether the path stands in its member's view of the queue: a link
    /// path in its link's share (every status), an ask-link path in the
    /// approver's waiting queue.
    async fn queue_holds(&self, path: Uuid) -> bool {
        let row = store::application(&self.pool, path)
            .await
            .expect("read")
            .expect("path");
        let rows = match row.invite_link_id {
            Some(link) => store::applications_for_link(&self.pool, link).await,
            None => store::approval_queue(&self.pool, row.approver_id).await,
        };
        rows.expect("queue").iter().any(|a| a.id == path)
    }
}

async fn read(rig: &Rig, account: Uuid) -> (String, String) {
    let me = rig
        .me(
            account,
            "me { application { id approver { ... on User { handle } } } }",
        )
        .await;
    (
        me["me"]["application"]["id"]
            .as_str()
            .expect("id")
            .to_string(),
        me["me"]["application"]["approver"]["handle"]
            .as_str()
            .expect("handle")
            .to_string(),
    )
}

async fn provenance(rig: &Rig, account: Uuid) -> (Option<String>, Option<String>, bool) {
    let me = rig
        .me(
            account,
            "me { invitedBy { handle } hasReciprocated } borrowedView { ... on User { handle } }",
        )
        .await;
    (
        me["borrowedView"]["handle"].as_str().map(str::to_owned),
        me["me"]["invitedBy"]["handle"].as_str().map(str::to_owned),
        me["me"]["hasReciprocated"].as_bool().expect("bool"),
    )
}

fn act(prepared: &Prepared) -> String {
    prepared.proposal.body.act_id().to_string()
}

/// The voucher decides and the applicant signs, but the voucher never
/// signs their edge: the Registration lands — the node exists (EC-R1) —
/// and the account does not, because no vouch-Opinion confirmed (EC-R2).
/// The C8 hole: landing on the Registration alone made a member no
/// member's edge reaches.
///
/// A Registration without a landed vouch does not land the account.
/// ´claim:onboarding:a-registration-alone-does-not-land-the-account´
#[sqlx::test(migrations = "../../migrations")]
async fn a_registration_without_a_landed_vouch_does_not_land_the_account(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let vouch = rig
        .vouch(&mira, rig.registration_path(noa.account).await)
        .await;
    let registration = rig.sign_registration(&noa).await;
    rig.close().await;

    assert_eq!(
        staged::load(&rig.pool, registration.id)
            .await
            .expect("loads")
            .state,
        StagedState::Landed
    );
    assert_eq!(rig.state(noa.account).await, "applicant");
    assert_eq!(rig.vouch_row(&act(&vouch)).await, (None, None));
    assert!(rig.landed_paths(noa.account).await.is_empty());
}

/// Both facts, in either order of epochs: the Registration in one epoch
/// and the vouch in the next, or both in one close. The account lands
/// on the second fact, through the vouch's path.
///
/// The account lands when its Registration and a vouch have both confirmed, across epochs or within one.
/// ´claim:onboarding:the-account-lands-on-both-facts´
#[sqlx::test(migrations = "../../migrations")]
async fn the_account_lands_when_the_registration_and_a_vouch_both_confirm(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;

    let apart = rig.applicant(mira.id, "apart").await;
    let apart_path = rig.registration_path(apart.account).await;
    let vouch = rig.vouch(&mira, apart_path).await;
    rig.sign_registration(&apart).await;
    rig.close().await;
    assert_eq!(rig.state(apart.account).await, "applicant");
    rig.sign(&mira.key, vouch.id).await;
    rig.close().await;
    assert_eq!(rig.state(apart.account).await, "member");
    assert_eq!(rig.landed_paths(apart.account).await, vec![apart_path]);

    let together = rig.applicant(mira.id, "together").await;
    let together_path = rig.registration_path(together.account).await;
    let vouch = rig.vouch(&mira, together_path).await;
    rig.sign(&mira.key, vouch.id).await;
    rig.sign_registration(&together).await;
    rig.close().await;
    assert_eq!(rig.state(together.account).await, "member");
    assert_eq!(
        rig.landed_paths(together.account).await,
        vec![together_path]
    );
}

/// The applicant's own Registration is what creates the node: the record
/// is authored by their address, and nothing of the Profile existed
/// before it landed (EC-R1).
///
/// The applicant's own signed Registration creates their node.
/// ´claim:onboarding:the-applicants-own-registration-creates-the-node´
#[sqlx::test(migrations = "../../migrations")]
async fn the_applicants_own_registration_creates_the_node(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    rig.vouch(&mira, rig.registration_path(noa.account).await)
        .await;
    let prof = NodeId::Prof(noa.key.address()).to_string();
    let before: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM mirror_record_legs WHERE target = $1")
            .bind(&prof)
            .fetch_one(&rig.pool)
            .await
            .expect("count");
    assert_eq!(before, 0);

    let registration = rig.sign_registration(&noa).await;
    rig.close().await;
    let author: String =
        sqlx::query_scalar("SELECT author FROM mirror_records WHERE record_id = $1")
            .bind(registration.proposal.body.act_id().to_string())
            .fetch_one(&rig.pool)
            .await
            .expect("the Registration is in the mirror");
    assert_eq!(author, noa.key.address());
}

/// A vouch whose Opinion is collected unlanded lapses: the path reads
/// waiting again (`approvedAt` null), while the node — the landed
/// Registration — and the funding stay.
///
/// A lapsed vouch returns its path to waiting, keeping the node and the funding.
/// ´claim:onboarding:a-lapsed-vouch-returns-the-path-to-waiting´
#[sqlx::test(migrations = "../../migrations")]
async fn a_lapsed_vouch_returns_the_path_to_waiting(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let path = rig.registration_path(noa.account).await;
    let vouch = rig.vouch(&mira, path).await;
    rig.sign_registration(&noa).await;
    rig.close().await;
    assert!(rig.application(path).await.approved_at.is_some());

    let mut lapsed = 0;
    for _ in 0..3 {
        lapsed += rig.tick_under(1).await.lapsed;
    }
    assert_eq!(lapsed, 1);
    assert!(rig.vouch_row(&act(&vouch)).await.0.is_some());
    assert!(rig.application(path).await.approved_at.is_none());
    assert_eq!(rig.state(noa.account).await, "applicant");
    assert!(
        store::admission_funding(&rig.pool, &noa.key.address())
            .await
            .expect("query")
            .is_some()
    );
    let me = rig
        .me(noa.account, "me { application { approvedAt } }")
        .await;
    assert!(me["me"]["application"]["approvedAt"].is_null());
}

const WITHDRAW: &str = "mutation($ids: [UUID!]!) {
    withdrawActs(input: { stagedWriteIds: $ids }) {
        stagedWrites { state withdrawnAt } userErrors { code field }
    }
}";

/// The vouch's withdrawal leaves what its expiry leaves, at once: the
/// vouch lapsed, the path waiting, the funding and the one Registration in
/// place. So the same member vouches again, unsigned or sealed the time
/// before, and the last vouch completes the ceremony with no second claim.
///
/// A withdrawn vouch returns its path to waiting at once, and a fresh one lands with one funding and one Registration.
/// ´claim:onboarding:a-withdrawn-vouch-can-be-given-again´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawn_vouch_can_be_given_again(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let path = rig.registration_path(noa.account).await;
    let fundings = "SELECT COUNT(*) FROM auth_admission_fundings WHERE account_id = $1";
    let registrations = "SELECT COUNT(*) FROM staged_writes
         WHERE actor_id = $1 AND family = 'registration' AND cardinality(asserted_parents) = 0";

    for signed in [false, true] {
        let vouch = rig.vouch(&mira, path).await;
        if signed {
            let pre = PreSigned::sign(&mira.key, vouch.proposal.clone());
            api::relay::submit_pre_signed(
                &rig.boundary,
                &rig.pool,
                vouch.id,
                PreSignedParts::from(&pre),
            )
            .await
            .expect("seals");
        }
        assert!(rig.application(path).await.approved_at.is_some());

        let answer = rig
            .exec(
                Some(mira.id),
                WITHDRAW,
                serde_json::json!({ "ids": [vouch.id] }),
            )
            .await;
        let payload = &answer["data"]["withdrawActs"];
        rig::no_errors(payload);
        assert_eq!(payload["stagedWrites"][0]["state"], "EXPIRED", "{answer}");

        assert!(rig.vouch_row(&act(&vouch)).await.0.is_some(), "lapsed");
        assert!(rig.application(path).await.approved_at.is_none(), "waiting");
        assert!(rig.queue_holds(path).await);
        assert_eq!(rig.state(noa.account).await, "applicant");
        assert_eq!(rig.count(fundings, noa.account).await, 1);
        assert_eq!(rig.count(registrations, noa.account).await, 1);
    }

    let vouch = rig.vouch(&mira, path).await;
    let registration = rig.sign_registration(&noa).await;
    assert_eq!(
        vouch.proposal.deps,
        vec![registration.proposal.body.act_id()],
        "the first Registration is reused"
    );
    rig.sign(&mira.key, vouch.id).await;
    rig.close().await;
    assert_eq!(rig.state(noa.account).await, "member");
    assert_eq!(rig.count(fundings, noa.account).await, 1);
    assert_eq!(rig.count(registrations, noa.account).await, 1);
}

/// The applicant's admission Registration is not theirs to withdraw, and
/// the vouch behind it stays live.
///
/// An admission Registration cannot be withdrawn.
/// ´claim:onboarding:an-admission-registration-cannot-be-withdrawn´
#[sqlx::test(migrations = "../../migrations")]
async fn an_admission_registration_cannot_be_withdrawn(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let vouch = rig
        .vouch(&mira, rig.registration_path(noa.account).await)
        .await;
    let registration = rig.registration(noa.account).await;

    let answer = rig
        .exec(
            Some(noa.account),
            WITHDRAW,
            serde_json::json!({ "ids": [registration.id] }),
        )
        .await;
    let payload = &answer["data"]["withdrawActs"];
    assert!(payload["stagedWrites"].is_null(), "{answer}");
    assert_eq!(rig::payload_codes(payload), ["BAD_INPUT"], "{answer}");
    assert_eq!(
        rig.registration(noa.account).await.state,
        StagedState::AwaitingPreSign
    );
    assert!(rig.vouch_row(&act(&vouch)).await.0.is_none(), "live");
}

/// After a fall-through any member may vouch again, through any path,
/// and the ceremony completes with no second burn and no second
/// Registration: the landed one is reused and the new edge depends on it.
///
/// A fallen ritual is completed by another member's vouch, with one funding and one Registration.
/// ´claim:onboarding:a-fallen-ritual-is-revouched-by-another-member´
#[sqlx::test(migrations = "../../migrations")]
async fn a_fallen_ritual_is_revouched_by_another_member(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let noa = rig.applicant(mira.id, "noa").await;
    rig.vouch(&mira, rig.registration_path(noa.account).await)
        .await;
    let registration = rig.sign_registration(&noa).await;
    rig.close().await;
    for _ in 0..3 {
        rig.tick_under(1).await;
    }

    let kel_path = rig.path(noa.account, kel.id).await;
    let vouch = rig.vouch(&kel, kel_path).await;
    assert_eq!(
        vouch.proposal.deps,
        vec![registration.proposal.body.act_id()],
        "the landed Registration is reused"
    );
    rig.sign(&kel.key, vouch.id).await;
    rig.close().await;
    assert_eq!(rig.state(noa.account).await, "member");
    assert_eq!(rig.landed_paths(noa.account).await, vec![kel_path]);
    assert_eq!(
        rig.count(
            "SELECT COUNT(*) FROM auth_admission_fundings WHERE account_id = $1",
            noa.account
        )
        .await,
        1
    );
    assert_eq!(
        rig.count(
            "SELECT COUNT(*) FROM staged_writes
             WHERE actor_id = $1 AND family = 'registration' AND cardinality(asserted_parents) = 0",
            noa.account
        )
        .await,
        1
    );
    let me = rig.me(noa.account, "me { invitedBy { handle } }").await;
    assert_eq!(me["me"]["invitedBy"]["handle"], "kel");
}

/// The poll's repair re-stages the Registration alone when its row was
/// collected unlanded while a vouch is live — under a new act id — and
/// prepares nobody's Opinion: the old vouch, bound to the old id, can
/// never land and lapses at its own GC (EC-R2 "never conjures a voucher
/// signature").
///
/// The repair re-stages only the Registration, never an Opinion.
/// ´claim:onboarding:the-repair-restages-only-the-registration´
#[sqlx::test(migrations = "../../migrations")]
async fn the_repair_restages_only_the_registration(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    rig.vouch(&mira, rig.registration_path(noa.account).await)
        .await;
    let stale = rig.registration(noa.account).await;
    staged::expire_one(&rig.pool, stale.id, 0)
        .await
        .expect("expires");
    let opinions = "SELECT COUNT(*) FROM staged_writes
         WHERE family = 'opinion'
           AND target = 'prof:' || (SELECT realization_address FROM actors WHERE id = $1)";
    let before = rig.count(opinions, noa.account).await;

    rig.me(noa.account, "me { application { id } }").await;
    let fresh = rig.registration(noa.account).await;
    assert_ne!(fresh.proposal.body.act_id(), stale.proposal.body.act_id());
    assert_eq!(
        rig.count(opinions, noa.account).await,
        before,
        "no Opinion was prepared for anyone"
    );
}

/// The newest path is open and waiting, an older one holds the live
/// vouch: the repair keys on the account, not on the row the read shows,
/// and the live vouch's path is also the one the read shows (ruling 66).
///
/// The repair runs when an older path holds the live vouch and a newer one is open.
/// ´claim:onboarding:the-repair-runs-for-any-live-path´
#[sqlx::test(migrations = "../../migrations")]
async fn the_repair_runs_when_an_older_path_holds_the_live_vouch(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let older = rig.registration_path(noa.account).await;
    rig.vouch(&mira, older).await;
    rig.path(noa.account, kel.id).await;
    let stale = rig.registration(noa.account).await;
    staged::expire_one(&rig.pool, stale.id, 0)
        .await
        .expect("expires");

    let me = rig
        .me(
            noa.account,
            "me { application { id approver { ... on User { handle } } } }",
        )
        .await;
    assert_eq!(me["me"]["application"]["id"], older.to_string());
    assert_eq!(me["me"]["application"]["approver"]["handle"], "mira");
    assert_ne!(rig.registration(noa.account).await.id, stale.id);
}

/// The GC is not final: a vouch whose staged row was collected — lapsed,
/// its path waiting — still completes the ceremony if its Opinion lands
/// after all. The landing books the path it was decided on.
///
/// The staged rows here are collected by hand, Opinion first: the case is
/// "collected, then lands anyway", which the stand-in's own clock would
/// reach only through a burn slower than the GC bound.
///
/// A lapsed vouch that lands late still completes the ceremony.
/// ´claim:onboarding:a-lapsed-vouch-that-lands-late-still-counts´
#[sqlx::test(migrations = "../../migrations")]
async fn a_lapsed_vouch_that_lands_late_still_completes_the_ceremony(pool: PgPool) {
    let rig = Rig::settling_after(pool, 2).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let path = rig.registration_path(noa.account).await;
    let vouch = rig.vouch(&mira, path).await;
    rig.sign(&mira.key, vouch.id).await;
    rig.sign_registration(&noa).await;
    staged::expire_one(&rig.pool, vouch.id, 0)
        .await
        .expect("expires");
    assert_eq!(rig.ingest().await.lapsed, 1);
    assert!(rig.application(path).await.approved_at.is_none());

    rig.tick_under(rig.cfg.gc_after_epochs).await;
    rig.tick_under(rig.cfg.gc_after_epochs).await;
    rig.close().await;
    assert_eq!(rig.state(noa.account).await, "member");
    assert_eq!(rig.landed_paths(noa.account).await, vec![path]);
    let (lapsed_at, landed_at) = rig.vouch_row(&act(&vouch)).await;
    assert!(lapsed_at.is_some() && landed_at.is_some());
    assert!(rig.application(path).await.approved_at.is_some());
}

/// Only an Opinion a vouch decision prepared counts — by its recorded act
/// id (seam 099 ruling 71; EC-G2). A member's ordinary stance toward a
/// registered applicant is an Opinion like any other and lands nobody.
///
/// An ordinary Opinion toward a registered applicant does not land them.
/// ´claim:onboarding:an-ordinary-opinion-lands-nobody´
#[sqlx::test(migrations = "../../migrations")]
async fn an_ordinary_opinion_on_a_registered_applicant_does_not_land_them(pool: PgPool) {
    use api::prepare::{Gesture, Target};
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let sol = rig.member("sol").await;
    let noa = rig.applicant(mira.id, "noa").await;
    rig.vouch(&mira, rig.registration_path(noa.account).await)
        .await;
    rig.sign_registration(&noa).await;
    rig.close().await;

    let stance = api::prepare::prepare(
        &rig.boundary,
        &rig.pool,
        rig.cfg.gc_after_epochs,
        sol.id,
        Gesture {
            author: sol.key.address(),
            family: Family::Opinion,
            middle: None,
            target: Target::Node(NodeId::Prof(noa.key.address())),
            p_d: 0.5,
            p_i: 0.5,
            settlement_ref: None,
            license: None,
            asserted_parents: vec![],
            deps: vec![],
            payload: vec![],
            node: None,
        },
    )
    .await
    .expect("prepares");
    rig.sign(&sol.key, stance.id).await;
    rig.close().await;
    assert!(
        rig.count(
            "SELECT COUNT(*) FROM mirror_records WHERE author = (SELECT realization_address FROM actors WHERE id = $1) AND family = 'opinion'",
            sol.id
        )
        .await
            == 1
    );
    assert_eq!(rig.state(noa.account).await, "applicant");
}

/// Several paths may be open at once (EC-R3), each a queue entry of its
/// own member, each approvable — and two decisions on them share one
/// funding and one Registration, each recording its own vouch.
///
/// Several paths of one account may be open and vouched at once.
/// ´claim:onboarding:several-paths-may-be-open-at-once´
#[sqlx::test(migrations = "../../migrations")]
async fn several_paths_may_be_open_at_once(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let first = rig.registration_path(noa.account).await;
    let second = rig.path(noa.account, kel.id).await;
    assert!(rig.queue_holds(first).await && rig.queue_holds(second).await);

    let a = rig.vouch(&mira, first).await;
    let b = rig.vouch(&kel, second).await;
    assert_eq!(a.proposal.deps, b.proposal.deps);
    assert_eq!(
        rig.count(
            "SELECT COUNT(*) FROM auth_application_vouches v JOIN auth_applications ap ON ap.id = v.application_id WHERE ap.account_id = $1 AND v.lapsed_at IS NULL",
            noa.account
        )
        .await,
        2
    );
}

/// Two vouches on two paths, the one on the second-created path landing
/// first: the landing books that path, `invitedBy` names its voucher, and
/// the other path leaves its member's queue. Before the multi-path
/// landing, two approved rows never landed at all (L1).
///
/// The first vouch to land completes the ceremony, whichever path it was decided on.
/// ´claim:onboarding:the-first-vouch-to-land-wins´
#[sqlx::test(migrations = "../../migrations")]
async fn the_first_vouch_to_land_completes_the_ceremony(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let first = rig.registration_path(noa.account).await;
    let second = rig.path(noa.account, kel.id).await;
    rig.vouch(&mira, first).await;
    let kel_vouch = rig.vouch(&kel, second).await;
    rig.sign_registration(&noa).await;
    rig.close().await;

    rig.sign(&kel.key, kel_vouch.id).await;
    rig.close().await;
    assert_eq!(rig.state(noa.account).await, "member");
    assert_eq!(rig.landed_paths(noa.account).await, vec![second]);
    assert!(!rig.queue_holds(first).await);
    let me = rig
        .me(
            noa.account,
            "me { invitedBy { handle } application { id } }",
        )
        .await;
    assert_eq!(me["me"]["invitedBy"]["handle"], "kel");
    assert_eq!(me["me"]["application"]["id"], second.to_string());
}

/// Two vouches confirming in one epoch: the key of record decides, and
/// the earlier position wins — and goes on winning in the provenance reads
/// when the later position carries the lower act time, as it may on the
/// real Layer 1 (layer1-interface.md §8.3).
///
/// Two vouches landing in one epoch pick the earlier position.
/// ´claim:onboarding:one-epoch-picks-the-earlier-position´
#[sqlx::test(migrations = "../../migrations")]
async fn two_vouches_landing_in_one_epoch_pick_the_earlier_position(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let first = rig.registration_path(noa.account).await;
    let second = rig.path(noa.account, kel.id).await;
    let a = rig.vouch(&mira, first).await;
    let b = rig.vouch(&kel, second).await;
    rig.sign_registration(&noa).await;
    rig.close().await;
    rig.sign(&kel.key, b.id).await;
    rig.sign(&mira.key, a.id).await;
    rig.close().await;

    let keys: Vec<(String, i64, i64)> = sqlx::query_as(
        "SELECT record_id, epoch, position FROM mirror_records WHERE record_id = ANY($1)",
    )
    .bind(vec![act(&a), act(&b)])
    .fetch_all(&rig.pool)
    .await
    .expect("keys");
    assert_eq!(keys.len(), 2, "both vouches landed");
    assert_eq!(keys[0].1, keys[1].1, "both vouches landed in one epoch");
    let earliest = keys
        .iter()
        .min_by_key(|(_, epoch, position)| (*epoch, *position))
        .expect("one")
        .0
        .clone();
    let (winner, winning_voucher) = if earliest == act(&a) {
        (first, mira.id)
    } else {
        (second, kel.id)
    };
    assert_eq!(rig.landed_paths(noa.account).await, vec![winner]);

    sqlx::query(
        "UPDATE mirror_records SET act_time = CASE WHEN record_id = $1 THEN 900 ELSE 100 END
         WHERE record_id = ANY($2)",
    )
    .bind(&earliest)
    .bind(vec![act(&a), act(&b)])
    .execute(&rig.pool)
    .await
    .expect("act times");
    let voucher = store::admitting_voucher_of(&rig.pool, noa.account)
        .await
        .expect("query")
        .expect("an admitting voucher");
    assert_eq!(voucher.id, winning_voucher);
    let vouch = store::admitting_vouch_records(&rig.pool, &[act(&a), act(&b)])
        .await
        .expect("query");
    assert_eq!(vouch, std::collections::HashSet::from([earliest]));
}

/// After the landing, a later vouch-Opinion lands as an ordinary Opinion
/// (EC-R3): the mirror holds both, nothing lands twice, the account is
/// unchanged, and the vouch is only booked as landed.
///
/// A vouch landing after the account landed is an ordinary Opinion.
/// ´claim:onboarding:a-later-vouch-is-an-ordinary-opinion´
#[sqlx::test(migrations = "../../migrations")]
async fn a_later_vouch_lands_as_an_ordinary_opinion(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let first = rig.registration_path(noa.account).await;
    let second = rig.path(noa.account, kel.id).await;
    let mira_vouch = rig.vouch(&mira, first).await;
    let kel_vouch = rig.vouch(&kel, second).await;
    rig.sign(&kel.key, kel_vouch.id).await;
    rig.sign_registration(&noa).await;
    rig.close().await;
    assert_eq!(rig.landed_paths(noa.account).await, vec![second]);

    rig.sign(&mira.key, mira_vouch.id).await;
    rig.close().await;
    assert_eq!(rig.landed_paths(noa.account).await, vec![second]);
    assert_eq!(rig.state(noa.account).await, "member");
    assert!(rig.vouch_row(&act(&mira_vouch)).await.1.is_some());
    let me = rig.me(noa.account, "me { invitedBy { handle } }").await;
    assert_eq!(me["me"]["invitedBy"]["handle"], "kel");
}

/// The landing closes every other path (seam 099 ruling 67): a waiting
/// path and one holding a live vouch both leave their members' queues by
/// the read-side filter, and approving or rejecting either refuses — the
/// applicant has landed. Nothing is written on them.
///
/// Landing closes the other paths: they leave the queue and refuse decisions.
/// ´claim:onboarding:landing-closes-the-other-paths´
#[sqlx::test(migrations = "../../migrations")]
async fn landing_closes_the_other_open_paths(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let sol = rig.member("sol").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let vouched = rig.registration_path(noa.account).await;
    let landing = rig.path(noa.account, kel.id).await;
    let waiting = rig.path(noa.account, sol.id).await;
    rig.vouch(&mira, vouched).await;
    let kel_vouch = rig.vouch(&kel, landing).await;
    rig.sign(&kel.key, kel_vouch.id).await;
    rig.sign_registration(&noa).await;
    rig.close().await;

    assert_eq!(
        rig.landed_paths(noa.account).await,
        vec![landing],
        "the landed path stays as the record"
    );
    assert!(!rig.queue_holds(vouched).await);
    assert!(!rig.queue_holds(waiting).await);
    let refused = rig.try_vouch(&sol, waiting).await.expect_err("refused");
    assert!(matches!(
        &refused[0].1,
        OnboardingError::BadInput { message, .. } if message == "the applicant has already landed"
    ));
    assert!(
        onboarding::reject_application(&rig.pool, sol.id, waiting)
            .await
            .is_err()
    );
    let waiting_row = rig.application(waiting).await;
    assert!(waiting_row.approved_at.is_none() && waiting_row.rejected_at.is_none());
}

/// Concurrent landing evaluations over the same mirror facts book one
/// landing: the account lock serializes them, the second finds the member,
/// and the one-landed-path index is the backstop.
///
/// The landing evaluation is idempotent under concurrent ingestion.
/// ´claim:onboarding:the-evaluation-is-idempotent-under-concurrency´
#[sqlx::test(migrations = "../../migrations")]
async fn the_landing_evaluation_is_idempotent_under_concurrent_ingest(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let first = rig.registration_path(noa.account).await;
    let second = rig.path(noa.account, kel.id).await;
    let a = rig.vouch(&mira, first).await;
    let b = rig.vouch(&kel, second).await;
    rig.sign(&mira.key, a.id).await;
    rig.sign(&kel.key, b.id).await;
    rig.sign_registration(&noa).await;
    rig.standin.close_epoch().await.expect("closes");

    let (x, y) = tokio::join!(
        api::ingest::ingest_pending(&rig.boundary, &rig.pool, rig.cfg.gc_after_epochs),
        onboarding::land_ready_accounts(&rig.pool),
    );
    x.expect("ingests");
    assert!(y.is_empty(), "{y:?}");
    let (p, q) = tokio::join!(
        onboarding::land_ready_accounts(&rig.pool),
        onboarding::land_ready_accounts(&rig.pool),
    );
    assert!(p.is_empty() && q.is_empty());
    assert_eq!(rig.landed_paths(noa.account).await.len(), 1);
    assert_eq!(rig.state(noa.account).await, "member");
}

/// The predicate reads only mirror facts and recorded act ids, so a
/// rebuild — the mirror reset and re-ingested, the L2 landing state
/// cleared — reproduces the same winning path and the same `invitedBy`.
///
/// The landing rebuilds from the mirror to the same winner.
/// ´claim:onboarding:the-landing-rebuilds-from-the-mirror´
#[sqlx::test(migrations = "../../migrations")]
async fn the_landing_rebuilds_from_the_mirror(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let first = rig.registration_path(noa.account).await;
    let second = rig.path(noa.account, kel.id).await;
    let a = rig.vouch(&mira, first).await;
    let b = rig.vouch(&kel, second).await;
    rig.sign_registration(&noa).await;
    rig.sign(&kel.key, b.id).await;
    rig.close().await;
    rig.sign(&mira.key, a.id).await;
    rig.close().await;
    let winner = rig.landed_paths(noa.account).await;
    assert_eq!(winner, vec![second]);

    mirror::reset(&rig.pool).await.expect("reset");
    sqlx::query("UPDATE auth_applications SET landed_at = NULL WHERE account_id = $1")
        .bind(noa.account)
        .execute(&rig.pool)
        .await
        .expect("clear paths");
    sqlx::query(
        "UPDATE auth_application_vouches SET landed_at = NULL
         WHERE application_id IN (SELECT id FROM auth_applications WHERE account_id = $1)",
    )
    .bind(noa.account)
    .execute(&rig.pool)
    .await
    .expect("clear vouches");
    sqlx::query("UPDATE user_credentials SET account_state = 'applicant' WHERE actor_id = $1")
        .bind(noa.account)
        .execute(&rig.pool)
        .await
        .expect("clear state");
    rig.ingest().await;
    assert_eq!(rig.landed_paths(noa.account).await, winner);
    let me = rig.me(noa.account, "me { invitedBy { handle } }").await;
    assert_eq!(me["me"]["invitedBy"]["handle"], "kel");
}

/// `approved_at` is "this path has a live vouch since": null while
/// waiting, set with the vouch, cleared when it lapses, set again with a
/// new vouch — and a mark left with no vouch behind it (an approval that
/// died between the two) is cleared by the next holder of the account
/// lock, here the poll.
///
/// A path's approval mark mirrors its live vouch through decision, lapse, re-vouch and a dead approval.
/// ´claim:onboarding:approved-at-mirrors-the-live-vouch´
#[sqlx::test(migrations = "../../migrations")]
async fn approved_at_mirrors_the_live_vouch(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let path = rig.registration_path(noa.account).await;
    let live = || store::live_vouch(&rig.pool, path);
    assert!(rig.application(path).await.approved_at.is_none());
    assert!(live().await.expect("query").is_none());

    rig.vouch(&mira, path).await;
    assert!(rig.application(path).await.approved_at.is_some());
    assert!(live().await.expect("query").is_some());

    for _ in 0..3 {
        rig.tick_under(1).await;
    }
    assert!(rig.application(path).await.approved_at.is_none());
    assert!(live().await.expect("query").is_none());

    rig.vouch(&mira, path).await;
    assert!(rig.application(path).await.approved_at.is_some());
    assert!(live().await.expect("query").is_some());

    let dead = rig.applicant(mira.id, "dead").await;
    let dead_path = rig.registration_path(dead.account).await;
    store::approve_application(&rig.pool, dead_path)
        .await
        .expect("query")
        .expect("marks");
    rig.me(dead.account, "me { application { id } }").await;
    assert!(rig.application(dead_path).await.approved_at.is_none());
}

/// The account's application read (seam 099 ruling 66): the landed path;
/// else the approved-not-landed path with the earliest vouch; else the
/// newest waiting path; else the newest closed one — and the read names
/// that row's approver.
///
/// The application read prefers landed, then the earliest live vouch, then the newest open, then the newest closed.
/// ´claim:onboarding:the-application-read-precedence´
#[sqlx::test(migrations = "../../migrations")]
async fn the_application_read_prefers_landed_then_live_vouch_then_open(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let sol = rig.member("sol").await;
    let noa = rig.applicant(mira.id, "noa").await;

    let registration = rig.registration_path(noa.account).await;
    onboarding::reject_application(&rig.pool, mira.id, registration)
        .await
        .expect("closes");
    assert_eq!(
        read(&rig, noa.account).await,
        (registration.to_string(), "mira".into()),
        "only a closed path"
    );

    let older = rig.path(noa.account, kel.id).await;
    let newer = rig.path(noa.account, sol.id).await;
    assert_eq!(
        read(&rig, noa.account).await,
        (newer.to_string(), "sol".into()),
        "the newest waiting path"
    );

    rig.vouch(&kel, older).await;
    let sol_vouch = rig.vouch(&sol, newer).await;
    assert_eq!(
        read(&rig, noa.account).await,
        (older.to_string(), "kel".into()),
        "the earliest live vouch"
    );

    rig.sign(&sol.key, sol_vouch.id).await;
    rig.sign_registration(&noa).await;
    rig.close().await;
    assert_eq!(
        read(&rig, noa.account).await,
        (newer.to_string(), "sol".into()),
        "the landed path"
    );
}

/// The two provenance reads split (G2, R11). The applicant registered
/// through mira's link and is vouched in by kel on another path: the
/// borrowed view is mira's from the account's first moment through
/// landing until a first Opinion, while `invitedBy` is null before the
/// landing and kel after — and the reciprocation question asks about kel.
///
/// An applicant borrows their link issuer's view, while invitedBy names the voucher who landed them, and only from landing on.
/// ´claim:onboarding:the-issuer-lends-the-voucher-admits´
#[sqlx::test(migrations = "../../migrations")]
async fn an_applicant_borrows_the_issuer_not_the_voucher(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let noa = rig.applicant(mira.id, "noa").await;
    assert_eq!(
        provenance(&rig, noa.account).await,
        (Some("mira".into()), None, true)
    );

    let kel_path = rig.path(noa.account, kel.id).await;
    let vouch = rig.vouch(&kel, kel_path).await;
    assert_eq!(
        provenance(&rig, noa.account).await,
        (Some("mira".into()), None, true),
        "null before landing"
    );
    rig.sign(&kel.key, vouch.id).await;
    rig.sign_registration(&noa).await;
    rig.close().await;
    assert_eq!(rig.state(noa.account).await, "member");
    assert_eq!(
        provenance(&rig, noa.account).await,
        (Some("mira".into()), Some("kel".into()), false)
    );
}

/// invitedBy is the admitting voucher, so before any landing — whatever
/// was decided and signed — there is none to name.
///
/// invitedBy is null before landing.
/// ´claim:onboarding:invited-by-is-null-before-landing´
#[sqlx::test(migrations = "../../migrations")]
async fn invited_by_is_null_before_landing(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let vouch = rig
        .vouch(&mira, rig.registration_path(noa.account).await)
        .await;
    rig.sign(&mira.key, vouch.id).await;
    let me = rig.me(noa.account, "me { invitedBy { handle } }").await;
    assert!(me["me"]["invitedBy"].is_null());
    rig.sign_registration(&noa).await;
    rig.close().await;
    let me = rig.me(noa.account, "me { invitedBy { handle } }").await;
    assert_eq!(me["me"]["invitedBy"]["handle"], "mira");
}

const PREPARE_STANCE: &str = r#"mutation($input: PrepareStanceInput!) {
  prepareStance(input: $input) {
    writes { id family carried } userErrors { code message }
  }
}"#;

const PREPARE_POST: &str = r#"mutation($input: PreparePostInput!) {
  preparePost(input: $input) {
    node writes { id family carried } userErrors { code message }
  }
}"#;

/// The applicant carries an act through the ordinary mutation; returns
/// the staged ids, every one of them carried.
async fn carry(rig: &Rig, account: Uuid, mutation: &str, input: Value) -> Vec<Uuid> {
    let answer = rig
        .exec(
            Some(account),
            mutation,
            serde_json::json!({ "input": input }),
        )
        .await;
    assert!(
        answer["errors"].as_array().is_none_or(|e| e.is_empty()),
        "{answer}"
    );
    let payload = answer["data"]
        .as_object()
        .and_then(|data| data.values().next())
        .expect("payload");
    assert_eq!(payload["userErrors"], serde_json::json!([]), "{payload}");
    payload["writes"]
        .as_array()
        .expect("writes")
        .iter()
        .map(|w| {
            assert_eq!(w["carried"], true, "{w}");
            w["id"].as_str().expect("id").parse().expect("uuid")
        })
        .collect()
}

fn post_input(text: &str) -> Value {
    serde_json::json!({
        "content": text,
        "license": { "attribution": 0.0, "provenance": 0.0 },
        "pDirected": 0.1,
        "tags": [{ "name": "gardening", "pDirected": 0.1, "pInterest": 1.0 }],
    })
}

async fn deps_of(rig: &Rig, id: Uuid) -> Vec<String> {
    staged::load(&rig.pool, id)
        .await
        .expect("loads")
        .proposal
        .deps
        .iter()
        .map(ToString::to_string)
        .collect()
}

/// `ids` as the canonical dependency list, in text form.
fn canonical<'a>(ids: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    canonical_dep_list(ids.into_iter().map(|d| ActId::parse(d).expect("act id")))
        .iter()
        .map(ToString::to_string)
        .collect()
}

/// Lands `noa` through mira's vouch: the vouch decided, both signed, one
/// close. Returns the Registration's and the vouch's act ids.
async fn land_through_mira(rig: &Rig, mira: &Member, noa: &Applicant) -> (String, String) {
    let vouch = rig
        .vouch(mira, rig.registration_path(noa.account).await)
        .await;
    rig.sign(&mira.key, vouch.id).await;
    let registration = rig.sign_registration(noa).await;
    rig.close().await;
    assert_eq!(rig.state(noa.account).await, "member");
    (registration.proposal.body.act_id().to_string(), act(&vouch))
}

/// An applicant carries one act of each kind — a post with the topics it
/// declares, an Opinion, an Affinity — through the ordinary mutations:
/// each comes back carried, held as CARRIED, and a second of a kind is
/// refused. The device cannot sign a carried write before the landing.
///
/// An applicant carries one post, one Opinion and one Affinity, each held and unsignable before the landing.
/// ´claim:onboarding:an-applicant-carries-each-kind-once´
#[sqlx::test(migrations = "../../migrations")]
async fn an_applicant_carries_each_kind_once(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;

    let opinion = carry(
        &rig,
        noa.account,
        PREPARE_STANCE,
        serde_json::json!({
            "target": mira.id, "pDirected": 0.3, "pInterest": 0.2,
        }),
    )
    .await;
    let affinity = carry(
        &rig,
        noa.account,
        PREPARE_STANCE,
        serde_json::json!({
            "topicName": "gardening", "pDirected": 0.5, "pInterest": 0.5,
        }),
    )
    .await;
    let post = carry(&rig, noa.account, PREPARE_POST, post_input("a first word")).await;
    assert_eq!(post.len(), 2, "the Publish and the Tag it declares");
    for id in opinion.iter().chain(&affinity).chain(&post) {
        assert_eq!(
            staged::load(&rig.pool, *id).await.expect("loads").state,
            StagedState::Carried
        );
    }

    for (mutation, input) in [
        (
            PREPARE_STANCE,
            serde_json::json!({ "target": mira.id, "pDirected": 0.1, "pInterest": 0.1 }),
        ),
        (PREPARE_POST, post_input("a second word")),
    ] {
        let answer = rig
            .exec(
                Some(noa.account),
                mutation,
                serde_json::json!({ "input": input }),
            )
            .await;
        let payload = answer["data"]
            .as_object()
            .and_then(|data| data.values().next())
            .expect("payload");
        assert_eq!(payload["userErrors"][0]["code"], "BAD_INPUT", "{payload}");
    }

    let write = staged::load(&rig.pool, opinion[0]).await.expect("loads");
    let pre = PreSigned::sign(&noa.key, write.proposal.clone());
    assert!(
        api::relay::submit_pre_signed(
            &rig.boundary,
            &rig.pool,
            opinion[0],
            PreSignedParts::from(&pre),
        )
        .await
        .is_err(),
        "a carried write is not the device's to sign before the landing"
    );
}

/// A carried act is its author's alone until the landing (seam 099 ruling
/// 70): the carried post is no content anyone — the author included — can
/// read as a node, it is listed only in its author's own staged writes,
/// and the carried Opinion counts only in its author's own pending stance.
///
/// A carried act is seen by its author alone until the landing.
/// ´claim:onboarding:a-carried-act-is-author-only´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carried_act_is_seen_by_its_author_alone(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    carry(
        &rig,
        noa.account,
        PREPARE_STANCE,
        serde_json::json!({
            "target": mira.id, "pDirected": 0.3, "pInterest": 0.2,
        }),
    )
    .await;
    let answer = rig
        .exec(
            Some(noa.account),
            PREPARE_POST,
            serde_json::json!({ "input": post_input("for my eyes") }),
        )
        .await;
    let node = answer["data"]["preparePost"]["node"]
        .as_str()
        .expect("node")
        .to_string();

    for viewer in [Some(mira.id), Some(noa.account), None] {
        let read = rig
            .exec(
                viewer,
                "query($id: UUID!) { post(id: $id) { id } }",
                serde_json::json!({ "id": node }),
            )
            .await;
        assert!(read["data"]["post"].is_null(), "{viewer:?}: {read}");
    }
    let own = rig
        .me(
            noa.account,
            "me { stagedWrites(first: 10) { edges { node { state carried } } } }",
        )
        .await;
    assert_eq!(
        own["me"]["stagedWrites"]["edges"]
            .as_array()
            .expect("edges")
            .len(),
        3
    );
    let theirs = rig
        .exec(
            Some(mira.id),
            "query($id: UUID!) { user(id: $id) { stagedWrites(first: 10) { edges { node { id } } } } }",
            serde_json::json!({ "id": noa.account }),
        )
        .await;
    assert!(theirs["data"]["user"]["stagedWrites"].is_null(), "{theirs}");

    let mine = api::stance::bundle(&rig.pool, noa.account, mira.id, true)
        .await
        .expect("bundle")
        .standing
        .sum;
    assert!(
        (mine.p_d - 0.3).abs() < 1e-9,
        "the face wears the carried pick"
    );
}

/// At the landing the carried acts become one batch (seam 099 ruling 73):
/// every write gains the dependencies `[admission Registration, winning
/// vouch]`, moves to AWAITING_PRE_SIGN still marked carried, and — signed
/// by the device without a prompt — lands at the first close after the
/// landing. Nothing of it reached the graph before.
///
/// The carried acts sign at the landing as one batch depending on the Registration and the winning vouch.
/// ´claim:onboarding:the-carried-batch-signs-at-the-landing´
#[sqlx::test(migrations = "../../migrations")]
async fn the_carried_batch_signs_at_the_landing(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let mut batch = carry(
        &rig,
        noa.account,
        PREPARE_STANCE,
        serde_json::json!({
            "target": mira.id, "pDirected": 0.3, "pInterest": 0.2,
        }),
    )
    .await;
    batch.extend(
        carry(
            &rig,
            noa.account,
            PREPARE_STANCE,
            serde_json::json!({
                "topicName": "gardening", "pDirected": 0.5, "pInterest": 0.5,
            }),
        )
        .await,
    );
    batch.extend(carry(&rig, noa.account, PREPARE_POST, post_input("hello")).await);
    let before: Vec<Vec<String>> = {
        let mut all = Vec::new();
        for id in &batch {
            all.push(deps_of(&rig, *id).await);
        }
        all
    };

    let (registration, vouch) = land_through_mira(&rig, &mira, &noa).await;
    for (id, old) in batch.iter().zip(before) {
        let write = staged::load(&rig.pool, *id).await.expect("loads");
        assert_eq!(write.state, StagedState::AwaitingPreSign);
        assert!(write.carried);
        let expected = canonical(
            old.iter()
                .chain([&registration, &vouch])
                .map(String::as_str),
        );
        let deps = deps_of(&rig, *id).await;
        assert_eq!(deps, expected, "the canonical list");
    }
    let on_graph: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM mirror_records WHERE author = $1")
        .bind(noa.key.address())
        .fetch_one(&rig.pool)
        .await
        .expect("count");
    assert_eq!(on_graph, 1, "only the Registration so far");

    for id in &batch {
        rig.sign(&noa.key, *id).await;
    }
    rig.close().await;
    for id in &batch {
        assert_eq!(
            staged::load(&rig.pool, *id).await.expect("loads").state,
            StagedState::Landed,
            "the batch lands at the first close after the landing"
        );
    }
}

/// The release orders and de-duplicates whatever list the carried row
/// holds, whatever the random addresses are. The row's list is set by
/// hand, because prepare would already canonicalize it: one author that
/// sorts after every hex address, its sequence 10 named twice and before
/// its sequence 9 — the order the identifiers' text would keep.
///
/// The landing releases a carried list in the componentwise order and without duplicates, whatever order the row held.
/// ´claim:onboarding:the-landing-release-orders-and-dedups-the-carried-list´
#[sqlx::test(migrations = "../../migrations")]
async fn the_landing_release_orders_and_dedups_the_carried_list(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let carried = carry(&rig, noa.account, PREPARE_POST, post_input("hello")).await;
    let (nine, ten) = ("act:zz:9:opinion", "act:zz:10:opinion");
    let set = sqlx::query("UPDATE staged_writes SET deps = $2 WHERE id = $1 AND state = 'carried'")
        .bind(carried[0])
        .bind(vec![ten, nine, ten])
        .execute(&rig.pool)
        .await
        .expect("plant the list");
    assert_eq!(set.rows_affected(), 1);

    let (registration, vouch) = land_through_mira(&rig, &mira, &noa).await;
    let mut expected = canonical([registration.as_str(), vouch.as_str()]);
    expected.extend([nine.to_string(), ten.to_string()]);
    assert_eq!(deps_of(&rig, carried[0]).await, expected);
}

/// A carried list holding an identifier that does not parse has no
/// componentwise order. Its row is still released, its list in byte order
/// with duplicates collapsed, so its own handshake refuses it later; the
/// landing completes and the rest of the batch is released in the
/// canonical order. The list is set by hand: prepare writes only
/// canonical identifiers.
///
/// One unparseable carried dependency fails only its own row, never the landing or the rest of the batch.
/// ´claim:onboarding:an-unparseable-carried-dependency-fails-only-its-row´
#[sqlx::test(migrations = "../../migrations")]
async fn an_unparseable_carried_dependency_fails_only_its_row(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let bad = carry(&rig, noa.account, PREPARE_POST, post_input("hello")).await;
    let good = carry(
        &rig,
        noa.account,
        PREPARE_STANCE,
        serde_json::json!({
            "target": mira.id, "pDirected": 0.3, "pInterest": 0.2,
        }),
    )
    .await;
    let good_before = deps_of(&rig, good[0]).await;
    let decided = rig
        .vouch(&mira, rig.registration_path(noa.account).await)
        .await;
    rig.sign(&mira.key, decided.id).await;
    let registration = rig
        .sign_registration(&noa)
        .await
        .proposal
        .body
        .act_id()
        .to_string();
    let vouch = act(&decided);
    let set = sqlx::query("UPDATE staged_writes SET deps = $2 WHERE id = $1 AND state = 'carried'")
        .bind(bad[0])
        .bind(vec!["not-an-act", "not-an-act"])
        .execute(&rig.pool)
        .await
        .expect("plant the list");
    assert_eq!(set.rows_affected(), 1);
    rig.close().await;
    assert_eq!(rig.state(noa.account).await, "member", "the landing stands");

    let expected = canonical(
        good_before
            .iter()
            .chain([&registration, &vouch])
            .map(String::as_str),
    );
    assert_eq!(deps_of(&rig, good[0]).await, expected, "the canonical list");
    let (state, deps): (String, Vec<String>) =
        sqlx::query_as("SELECT state, deps FROM staged_writes WHERE id = $1")
            .bind(bad[0])
            .fetch_one(&rig.pool)
            .await
            .expect("the row");
    assert_eq!(state, "awaiting_pre_sign");
    let mut byte_order = vec!["not-an-act".to_string(), registration, vouch];
    byte_order.sort();
    assert_eq!(deps, byte_order);
}

/// The carry and the landing serialize on the account lock. A landing
/// holds the lock — played here by a transaction that takes it and makes
/// the account a member, as the landing does — while a prepared write is
/// carried: the carry waits for the landing to commit, then finds a
/// member and carries nothing, so no row is left carried with nothing
/// left to release it. The write is put back to `awaiting_pre_sign` by
/// hand, the state the prepare leaves it in before its carry.
///
/// A carry waits on the landing's lock and, after the landing, carries nothing.
/// ´claim:onboarding:a-carry-after-the-landing-carries-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carry_after_the_landing_carries_nothing(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let ids = carry(&rig, noa.account, PREPARE_POST, post_input("hello")).await;
    sqlx::query(
        "UPDATE staged_writes SET state = 'awaiting_pre_sign', carried = FALSE WHERE id = ANY($1)",
    )
    .bind(&ids)
    .execute(&rig.pool)
    .await
    .expect("back to prepared");

    let mut landing = rig.pool.begin().await.expect("begins");
    assert!(
        store::lock_account(&mut landing, noa.account)
            .await
            .expect("locks")
    );
    let carrier = {
        let (pool, account, ids) = (rig.pool.clone(), noa.account, ids.clone());
        tokio::spawn(async move {
            let mut tx = pool.begin().await.expect("begins");
            let carried = staged::carry(&mut tx, account, &ids)
                .await
                .expect("carries");
            tx.commit().await.expect("commits");
            carried
        })
    };
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    assert!(
        !carrier.is_finished(),
        "the carry waits on the landing's lock"
    );
    sqlx::query("UPDATE user_credentials SET account_state = 'member' WHERE actor_id = $1")
        .bind(noa.account)
        .execute(&mut *landing)
        .await
        .expect("lands");
    landing.commit().await.expect("commits");

    assert_eq!(carrier.await.expect("joins"), 0, "nothing is carried");
    let state: String = sqlx::query_scalar("SELECT state FROM staged_writes WHERE id = $1")
        .bind(ids[0])
        .fetch_one(&rig.pool)
        .await
        .expect("the row");
    assert_eq!(state, "awaiting_pre_sign", "no row is stranded carried");
}

/// Custody is the server's (seam 099 ruling 68): carried acts wait out any
/// number of epochs uncollected, and the device that staged them is not
/// needed — the author, on a new device with their key restored from its
/// backup and no handshake material at all, signs the batch at the landing.
///
/// A carried act survives the GC and the loss of the device that staged it.
/// ´claim:onboarding:a-carried-act-survives-the-loss-of-its-device´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carried_act_survives_the_loss_of_its_device(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let carried = carry(
        &rig,
        noa.account,
        PREPARE_STANCE,
        serde_json::json!({
            "target": mira.id, "pDirected": 0.3, "pInterest": 0.2,
        }),
    )
    .await;
    for _ in 0..4 {
        rig.tick_under(1).await;
    }
    assert_eq!(
        staged::load(&rig.pool, carried[0])
            .await
            .expect("loads")
            .state,
        StagedState::Carried,
        "never collected while it waits"
    );

    let restored = Applicant {
        account: noa.account,
        key: ActorKey::from_seed(noa.key.seed()),
    };
    drop(noa);
    land_through_mira(&rig, &mira, &restored).await;
    rig.sign(&restored.key, carried[0]).await;
    rig.close().await;
    assert_eq!(
        staged::load(&rig.pool, carried[0])
            .await
            .expect("loads")
            .state,
        StagedState::Landed
    );
}

/// A carried Opinion toward content that is itself still in flight
/// declares that content's minting act as a dependency, like any stance
/// on pending content; released at the landing with its two landing
/// dependencies added, it signs and then waits on L1 for a target that
/// never lands — the deps machinery defers it, nothing is forced.
///
/// A carried act toward a target that never lands defers on L1.
/// ´claim:onboarding:a-carried-act-toward-an-unlanded-target-defers´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carried_act_toward_a_target_that_never_lands_defers(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let sol = rig.member("sol").await;
    let noa = rig.applicant(mira.id, "noa").await;

    let pending = crate_post(&rig, &sol).await;
    let carried = carry(
        &rig,
        noa.account,
        PREPARE_STANCE,
        serde_json::json!({
            "target": pending.node, "pDirected": 0.4, "pInterest": 0.4,
        }),
    )
    .await;
    let publish = pending.writes[0].proposal.body.act_id().to_string();
    assert!(deps_of(&rig, carried[0]).await.contains(&publish));

    land_through_mira(&rig, &mira, &noa).await;
    rig.sign(&noa.key, carried[0]).await;
    rig.tick_under(rig.cfg.gc_after_epochs).await;
    let act_id = staged::load(&rig.pool, carried[0])
        .await
        .expect("loads")
        .proposal
        .body
        .act_id()
        .to_string();
    let status: String = sqlx::query_scalar("SELECT status FROM l1_acts WHERE act_id = $1")
        .bind(&act_id)
        .fetch_one(&rig.pool)
        .await
        .expect("status");
    assert_eq!(
        status, "approved",
        "signed, and deferred on its unlanded target"
    );
}

/// A post by `author`, pre-committed and sealed but never approved: its
/// content is pending on screen and its record will never land.
async fn crate_post(rig: &Rig, author: &Member) -> api::content::PreparedContent {
    let prepared = api::content::prepare_post(
        &rig.pool,
        &rig.boundary,
        api::prepare::Staging::unlimited(rig.cfg.gc_after_epochs),
        author.id,
        api::content::PostDraft {
            title: None,
            description: None,
            content: Some("a draft that never lands".into()),
            license: api::content::License::PUBLIC_DOMAIN,
            p_directed: 0.1,
            tags: vec![],
            references: vec![],
            attachments: vec![],
            sensitive: api::content::SelfMarkDraft::default(),
        },
    )
    .await
    .expect("prepares");
    let write = staged::load(&rig.pool, prepared.writes[0].id)
        .await
        .expect("loads");
    let pre = PreSigned::sign(&author.key, write.proposal.clone());
    api::relay::submit_pre_signed(
        &rig.boundary,
        &rig.pool,
        write.id,
        PreSignedParts::from(&pre),
    )
    .await
    .expect("seals");
    prepared
}

/// The batch is released by the landing that completes the ceremony and
/// by nothing else: evaluations racing over the same mirror facts, and
/// evaluations after it, add the landing dependencies exactly once.
///
/// The carried batch is released once however often the landing is evaluated.
/// ´claim:onboarding:the-carried-batch-is-released-once´
#[sqlx::test(migrations = "../../migrations")]
async fn the_carried_batch_is_released_once(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let carried = carry(
        &rig,
        noa.account,
        PREPARE_STANCE,
        serde_json::json!({
            "topicName": "gardening", "pDirected": 0.5, "pInterest": 0.5,
        }),
    )
    .await;
    let before = deps_of(&rig, carried[0]).await.len();
    let vouch = rig
        .vouch(&mira, rig.registration_path(noa.account).await)
        .await;
    rig.sign(&mira.key, vouch.id).await;
    rig.sign_registration(&noa).await;
    rig.standin.close_epoch().await.expect("closes");

    let (ingested, raced) = tokio::join!(
        api::ingest::ingest_pending(&rig.boundary, &rig.pool, rig.cfg.gc_after_epochs),
        onboarding::land_ready_accounts(&rig.pool),
    );
    ingested.expect("ingests");
    assert!(raced.is_empty(), "{raced:?}");
    let (a, b) = tokio::join!(
        onboarding::land_ready_accounts(&rig.pool),
        onboarding::land_ready_accounts(&rig.pool),
    );
    assert!(a.is_empty() && b.is_empty());
    rig.ingest().await;
    assert_eq!(rig.state(noa.account).await, "member");
    assert_eq!(deps_of(&rig, carried[0]).await.len(), before + 2);
}

/// An applicant who carried nothing lands as before: an empty batch,
/// nothing released, no failure.
///
/// An applicant who staged nothing lands with an empty batch.
/// ´claim:onboarding:an-empty-batch-lands-cleanly´
#[sqlx::test(migrations = "../../migrations")]
async fn an_applicant_who_staged_nothing_lands_with_an_empty_batch(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    land_through_mira(&rig, &mira, &noa).await;
    let carried: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1 AND carried")
            .bind(noa.account)
            .fetch_one(&rig.pool)
            .await
            .expect("count");
    assert_eq!(carried, 0);
}

/// The chronicle tells the vouch that vouched an account in from any
/// other, and the account's joining from its profile updates. Of noa's
/// two vouches, kel's lands first and landed the account: its record
/// reads VOUCH, the record `invitedBy` names. Mira's lands after it as an
/// ordinary Opinion (EC-R3) and reads ORDINARY. Noa's own admission
/// Registration — the first they signed — reads GENESIS, the clients'
/// "Joined"; the parallel Registration a profile update signs reads
/// ORDINARY, and the genesis filter counts the same split.
///
/// The landing vouch and the account's anchoring Registration read as such on the record; a later vouch and a profile update read ordinary.
/// ´claim:onboarding:the-record-names-the-landing-vouch-and-the-join´
#[sqlx::test(migrations = "../../migrations")]
async fn the_record_names_the_landing_vouch_and_the_join(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let kel = rig.member("kel").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let first = rig.registration_path(noa.account).await;
    let second = rig.path(noa.account, kel.id).await;
    let mira_vouch = rig.vouch(&mira, first).await;
    let kel_vouch = rig.vouch(&kel, second).await;
    rig.sign(&kel.key, kel_vouch.id).await;
    let registration = rig.sign_registration(&noa).await;
    rig.close().await;
    assert_eq!(rig.landed_paths(noa.account).await, vec![second]);
    rig.sign(&mira.key, mira_vouch.id).await;
    rig.close().await;

    let update = api::profile::prepare_profile_update(
        &rig.pool,
        &rig.boundary,
        api::prepare::Staging::unlimited(rig.cfg.gc_after_epochs),
        noa.account,
        api::profile::ProfileUpdateDraft {
            display_name: Some("Noa".into()),
            bio: None,
            website_url: None,
            avatar_media_id: None,
        },
    )
    .await
    .expect("prepares the profile update");
    rig.sign(&noa.key, update.id).await;
    rig.close().await;

    let act_of = |id: String| {
        let rig = &rig;
        async move {
            let read = rig
                .exec(
                    None,
                    "query($id: RecordId!) { record(id: $id) { act } }",
                    serde_json::json!({ "id": id }),
                )
                .await;
            read["data"]["record"]["act"]
                .as_str()
                .unwrap_or_else(|| panic!("a landed record: {read}"))
                .to_string()
        }
    };
    assert_eq!(act_of(act(&kel_vouch)).await, "VOUCH", "the landing vouch");
    assert_eq!(
        act_of(act(&mira_vouch)).await,
        "ORDINARY",
        "a vouch landing after the account did is an opinion given"
    );
    assert_eq!(
        act_of(registration.proposal.body.act_id().to_string()).await,
        "GENESIS",
        "the account's own first Registration is its joining"
    );
    assert_eq!(
        act_of(act(&update)).await,
        "ORDINARY",
        "a later, parallel Registration updates the profile"
    );

    let counts = rig
        .exec(
            None,
            "query($a: UUID!) {
               joined: records(author: $a, family: REGISTRATION, genesis: true) { totalCount }
               updated: records(author: $a, family: REGISTRATION, genesis: false) { totalCount }
               every: records(author: $a, family: REGISTRATION) { totalCount }
             }",
            serde_json::json!({ "a": noa.account }),
        )
        .await;
    assert_eq!(counts["data"]["joined"]["totalCount"], 1, "{counts}");
    assert_eq!(counts["data"]["updated"]["totalCount"], 1, "{counts}");
    assert_eq!(counts["data"]["every"]["totalCount"], 2, "{counts}");
}

/// The advisory lock [`CarryGate`] stops a carry on.
const CARRY_GATE: i64 = 1_667_330_674;

/// Stops a carried prepare at its carry, so a rival call can be placed
/// between the staging and the carry. A trigger only the test's own
/// database holds makes the carry's statement wait on an advisory lock
/// before it takes any row; the gate holds that lock until it is opened.
struct CarryGate(sqlx::Transaction<'static, sqlx::Postgres>);

impl CarryGate {
    async fn shut(pool: &PgPool) -> Self {
        sqlx::raw_sql(
            "CREATE FUNCTION carry_gate() RETURNS trigger LANGUAGE plpgsql AS $$
             BEGIN
                 PERFORM pg_advisory_xact_lock(1667330674);
                 RETURN NULL;
             END $$;
             CREATE TRIGGER carry_gate BEFORE UPDATE OF carried ON staged_writes
                 FOR EACH STATEMENT EXECUTE FUNCTION carry_gate();",
        )
        .execute(pool)
        .await
        .expect("the gate's trigger");
        let mut hold = pool.begin().await.expect("begins");
        sqlx::query("SELECT pg_advisory_xact_lock($1)")
            .bind(CARRY_GATE)
            .execute(&mut *hold)
            .await
            .expect("shuts");
        Self(hold)
    }

    /// Returns once a carry waits at the gate.
    async fn reached(&self, pool: &PgPool) {
        wait_for_waiter(pool, "advisory").await;
    }

    async fn open(self) {
        self.0.commit().await.expect("opens");
    }
}

/// Returns once some backend of this database waits on a lock of `kind`.
/// It reads through the pool, never in an open transaction: there Postgres
/// keeps the first reading of `pg_stat_activity` to the transaction's end,
/// and a backend connected since would never show.
async fn wait_for_waiter(pool: &PgPool, kind: &str) {
    for _ in 0..400 {
        let waiting: bool = sqlx::query_scalar(
            "SELECT EXISTS (
                 SELECT 1 FROM pg_locks l
                 JOIN pg_stat_activity a ON a.pid = l.pid
                 WHERE a.datname = current_database()
                   AND l.locktype = $1 AND NOT l.granted)",
        )
        .bind(kind)
        .fetch_one(pool)
        .await
        .expect("reads the locks");
        if waiting {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    panic!("nothing came to wait on a lock of kind {kind}");
}

/// The call that races a carried prepare from the same account.
enum Rival<'a> {
    /// `withdrawActs` of every write it can see.
    Withdraw,
    /// `submitProposals` of the first write it can see.
    Sign(&'a ActorKey),
}

impl Rival<'_> {
    /// Acts on the account's staged writes as another connection sees
    /// them. The act must take when there is a write to act on: a rival
    /// that was refused would prove nothing.
    async fn act(&self, rig: &Rig, account: Uuid) {
        let seen = staged_ids(rig, account).await;
        let Some(first) = seen.first().copied() else {
            return;
        };
        let answer = match self {
            Rival::Withdraw => rig
                .exec(
                    Some(account),
                    "mutation($input: WithdrawActsInput!) {
                       withdrawActs(input: $input) { userErrors { code message } }
                     }",
                    serde_json::json!({ "input": { "stagedWriteIds": seen } }),
                )
                .await["data"]["withdrawActs"]
                .clone(),
            Rival::Sign(key) => {
                let write = staged::load(&rig.pool, first).await.expect("loads");
                let pre = PreSigned::sign(key, write.proposal);
                rig.exec(
                    Some(account),
                    "mutation($input: SubmitProposalsInput!) {
                       submitProposals(input: $input) { userErrors { code message } }
                     }",
                    serde_json::json!({ "input": { "proposals": [{
                        "stagedWriteId": first,
                        "signature": B64.encode(pre.pre_commitment_blob().encode()),
                    }] } }),
                )
                .await["data"]["submitProposals"]
                    .clone()
            }
        };
        assert_eq!(
            answer["userErrors"],
            serde_json::json!([]),
            "the rival acts: {answer}"
        );
    }
}

/// The account's staged writes as any other connection sees them, in the
/// order they were staged.
async fn staged_ids(rig: &Rig, account: Uuid) -> Vec<Uuid> {
    sqlx::query_scalar("SELECT id FROM staged_writes WHERE actor_id = $1 ORDER BY seq")
        .bind(account)
        .fetch_all(&rig.pool)
        .await
        .expect("the account's writes")
}

/// One prepare by `account`, its payload whole.
async fn prepare_payload(rig: &Rig, account: Uuid, mutation: &str, input: &Value) -> Value {
    let answer = rig
        .exec(
            Some(account),
            mutation,
            serde_json::json!({ "input": input }),
        )
        .await;
    answer["data"]
        .as_object()
        .and_then(|data| data.values().next())
        .unwrap_or_else(|| panic!("no payload: {answer}"))
        .clone()
}

/// A carried prepare with `rival` placed between its staging and its
/// carry. Whatever the rival met, the prepare must have carried every
/// write it answers, left no live write uncarried, and used up the
/// account's one act of the family.
async fn carry_against(rig: &Rig, account: Uuid, mutation: &str, input: Value, rival: Rival<'_>) {
    let gate = CarryGate::shut(&rig.pool).await;
    let (payload, ()) = tokio::join!(prepare_payload(rig, account, mutation, &input), async {
        gate.reached(&rig.pool).await;
        rival.act(rig, account).await;
        gate.open().await;
    });

    assert_eq!(payload["userErrors"], serde_json::json!([]), "{payload}");
    let writes = payload["writes"].as_array().expect("writes");
    assert!(!writes.is_empty(), "{payload}");
    for write in writes {
        assert_eq!(write["carried"], true, "{write}");
        let id: Uuid = write["id"].as_str().expect("id").parse().expect("uuid");
        let stored: (String, bool) =
            sqlx::query_as("SELECT state, carried FROM staged_writes WHERE id = $1")
                .bind(id)
                .fetch_one(&rig.pool)
                .await
                .expect("the row");
        assert_eq!(
            stored,
            ("carried".to_string(), true),
            "answered as carried: {write}"
        );
    }
    let stray: Vec<(String, String)> = sqlx::query_as(
        "SELECT family, state FROM staged_writes
         WHERE actor_id = $1 AND NOT carried AND state NOT IN ('landed', 'expired')",
    )
    .bind(account)
    .fetch_all(&rig.pool)
    .await
    .expect("the live uncarried writes");
    assert_eq!(stray, vec![], "no live write of an applicant is uncarried");
    let second = prepare_payload(rig, account, mutation, &input).await;
    assert_eq!(
        second["userErrors"][0]["code"], "BAD_INPUT",
        "a second act of the family: {second}"
    );
}

/// An applicant whose writes the substrate would seal: verified, keyed,
/// and with a balance.
async fn funded_applicant(rig: &Rig, issuer: Uuid, handle: &str) -> Applicant {
    let applicant = rig.applicant(issuer, handle).await;
    rig.standin
        .credit_burn(&applicant.key.address(), 10_000_000)
        .await
        .expect("burn");
    applicant
}

/// A post declaring one topic and citing `cited`: three writes.
fn citing_post_input(cited: Uuid) -> Value {
    let mut input = post_input("a word with company");
    input["references"] =
        serde_json::json!([{ "target": cited, "relevance": 0.2, "support": 0.2 }]);
    input
}

/// The account's own withdrawal cannot reach a stance between its staging
/// and its carry: what the prepare answers as carried is carried.
///
/// A withdrawal racing a carried stance never leaves an expired write answered as carried.
/// ´claim:onboarding:a-withdrawal-cannot-precede-the-carry´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawal_cannot_precede_the_carry_of_a_stance(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = funded_applicant(&rig, mira.id, "noa").await;
    let input = serde_json::json!({ "target": mira.id, "pDirected": 0.3, "pInterest": 0.2 });
    carry_against(&rig, noa.account, PREPARE_STANCE, input, Rival::Withdraw).await;
}

/// The account's own first signature cannot reach a stance between its
/// staging and its carry: nothing of an applicant's goes live uncarried.
///
/// A first signature racing a carried stance never leaves a live write answered as carried.
/// ´claim:onboarding:a-signature-cannot-precede-the-carry-of-a-stance´
#[sqlx::test(migrations = "../../migrations")]
async fn a_signature_cannot_precede_the_carry_of_a_stance(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = funded_applicant(&rig, mira.id, "noa").await;
    let input = serde_json::json!({
        "topicName": "gardening", "pDirected": 0.5, "pInterest": 0.5,
    });
    let rival = Rival::Sign(&noa.key);
    carry_against(&rig, noa.account, PREPARE_STANCE, input, rival).await;
}

/// A post with a topic and a citation is carried whole or not at all: a
/// first signature of the Publish between the staging and the carry would
/// leave the batch half carried.
///
/// A first signature racing a carried post batch never leaves it partly carried.
/// ´claim:onboarding:a-signature-cannot-split-a-carried-post´
#[sqlx::test(migrations = "../../migrations")]
async fn a_signature_cannot_split_a_carried_post_batch(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = funded_applicant(&rig, mira.id, "noa").await;
    let rival = Rival::Sign(&noa.key);
    let input = citing_post_input(mira.id);
    carry_against(&rig, noa.account, PREPARE_POST, input, rival).await;
    assert_eq!(staged_ids(&rig, noa.account).await.len(), 3);
}

/// A carried prepare that fails on its last write leaves none of the
/// earlier ones, and uses up nothing: the same post carries once the
/// fault is gone. The fault is a trigger only the test's database holds.
///
/// A carried batch that fails midway leaves no write behind.
/// ´claim:onboarding:a-failed-carried-batch-leaves-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carried_batch_that_fails_midway_leaves_nothing(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    sqlx::raw_sql(
        "CREATE FUNCTION refuse_write() RETURNS trigger LANGUAGE plpgsql AS $$
         BEGIN
             RAISE EXCEPTION 'refused by the test';
         END $$;
         CREATE TRIGGER refuse_write BEFORE INSERT ON staged_writes
             FOR EACH ROW WHEN (NEW.family = 'reference')
             EXECUTE FUNCTION refuse_write();",
    )
    .execute(&rig.pool)
    .await
    .expect("the fault");
    let input = citing_post_input(mira.id);
    let payload = prepare_payload(&rig, noa.account, PREPARE_POST, &input).await;
    assert_eq!(payload["userErrors"][0]["code"], "INTERNAL", "{payload}");
    assert!(payload["writes"].is_null(), "{payload}");
    assert_eq!(staged_ids(&rig, noa.account).await, Vec::<Uuid>::new());

    sqlx::raw_sql("DROP TRIGGER refuse_write ON staged_writes")
        .execute(&rig.pool)
        .await
        .expect("the fault is gone");
    let carried = carry(&rig, noa.account, PREPARE_POST, input).await;
    assert_eq!(carried.len(), 3);
}

/// The carry counts what it carried. A trigger only the test's database
/// holds makes it pass over the Tag, as a state no reachable race leaves
/// would: the prepare fails as a server fault and commits nothing.
///
/// A carry that takes fewer writes than were staged fails the prepare and commits nothing.
/// ´claim:onboarding:a-short-carry-fails-the-prepare´
#[sqlx::test(migrations = "../../migrations")]
async fn a_short_carry_fails_the_prepare(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    sqlx::raw_sql(
        "CREATE FUNCTION pass_over() RETURNS trigger LANGUAGE plpgsql AS $$
         BEGIN
             RETURN NULL;
         END $$;
         CREATE TRIGGER pass_over BEFORE UPDATE ON staged_writes
             FOR EACH ROW WHEN (NEW.state = 'carried' AND NEW.family = 'tag')
             EXECUTE FUNCTION pass_over();",
    )
    .execute(&rig.pool)
    .await
    .expect("the short carry");
    let input = post_input("half a word");
    let payload = prepare_payload(&rig, noa.account, PREPARE_POST, &input).await;
    assert_eq!(payload["userErrors"][0]["code"], "INTERNAL", "{payload}");
    assert!(payload["writes"].is_null(), "{payload}");
    assert_eq!(staged_ids(&rig, noa.account).await, Vec::<Uuid>::new());

    sqlx::raw_sql("DROP TRIGGER pass_over ON staged_writes")
        .execute(&rig.pool)
        .await
        .expect("the carry is whole again");
    let carried = carry(&rig, noa.account, PREPARE_POST, input).await;
    assert_eq!(carried.len(), 2);
}

/// Two applicants may declare the same new topics in opposite orders at
/// once. A carried batch keeps its names until it commits, so it takes
/// them in name order: here another transaction, playing the other
/// applicant, holds the first name and then takes the second, which the
/// waiting batch must not hold yet, though it declares that one first.
///
/// Carried batches declaring the same new topics in different orders never wait on each other in a cycle.
/// ´claim:onboarding:carried-topics-are-named-in-one-order´
#[sqlx::test(migrations = "../../migrations")]
async fn carried_topics_are_named_in_one_order(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let mut input = post_input("two topics");
    input["tags"] = serde_json::json!([
        { "name": "walks", "pDirected": 0.1, "pInterest": 1.0 },
        { "name": "apples", "pDirected": 0.1, "pInterest": 1.0 },
    ]);

    let mut other = rig.pool.begin().await.expect("begins");
    postgres_store::hashtag::upsert(&mut other, "apples")
        .await
        .expect("the first name");
    let (carried, ()) = tokio::join!(carry(&rig, noa.account, PREPARE_POST, input), async {
        wait_for_waiter(&rig.pool, "transactionid").await;
        postgres_store::hashtag::upsert(&mut other, "walks")
            .await
            .expect("the second name is free");
        other.commit().await.expect("commits");
    });
    assert_eq!(carried.len(), 3);
}

/// The writes of a carried batch are staged in one transaction and share
/// its instant; their author still reads them newest first.
///
/// A carried batch is listed to its author newest first, the post after the topic and the citation it declares.
/// ´claim:onboarding:a-carried-batch-is-listed-newest-first´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carried_batch_is_listed_newest_first(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let mut staged = carry(&rig, noa.account, PREPARE_POST, citing_post_input(mira.id)).await;
    let me = rig
        .me(
            noa.account,
            "me { stagedWrites(first: 10) { edges { node { id } } } }",
        )
        .await;
    let listed: Vec<Uuid> = me["me"]["stagedWrites"]["edges"]
        .as_array()
        .expect("edges")
        .iter()
        .map(|e| e["node"]["id"].as_str().expect("id").parse().expect("uuid"))
        .collect();
    staged.reverse();
    assert_eq!(listed, staged);
}

/// A second rig over the test's database whose server and stand-in share
/// a pool of `connections`, as the deployed server's do. A path that holds
/// a transaction and asks this pool for another connection waits for
/// itself, and the pool's own patience turns that into a failed call.
async fn narrow(connect: PgConnectOptions, connections: u32) -> Rig {
    let pool = PgPoolOptions::new()
        .max_connections(connections)
        .acquire_timeout(std::time::Duration::from_secs(5))
        .connect_with(connect)
        .await
        .expect("a narrow pool");
    Rig::new(pool).await
}

/// `rig` with the signing rate limit `set` lowers.
async fn limited(pool: PgPool, set: impl FnOnce(&mut SigningRateLimit)) -> Rig {
    let mut limits = api::ratelimit::RateLimitConfig::unlimited();
    set(&mut limits.signing);
    let (ctx, _) = rig::api_context(
        pool.clone(),
        Arc::new(api::mailer::DevMailer::new(None)),
        limits,
    );
    let mut limited = Rig::new(pool).await;
    limited.schema = build_with(ctx, QueryBudgets::release());
    limited
}

/// At most `limit` acts of a class an hour.
fn hourly(limit: i32) -> api::ratelimit::Window {
    api::ratelimit::Window {
        limit,
        window_secs: 3600.0,
    }
}

/// The one user error of a refused prepare: its code and its message.
fn refusal(payload: &Value) -> (String, String) {
    let errors = payload["userErrors"].as_array().expect("userErrors");
    assert_eq!(errors.len(), 1, "{payload}");
    assert!(payload["writes"].is_null(), "{payload}");
    let text = |field: &str| errors[0][field].as_str().expect("text").to_string();
    (text("code"), text("message"))
}

/// The device's first signing leg over one staged write, relayed by
/// `rig`'s server.
async fn pre_sign(rig: &Rig, key: &ActorKey, id: Uuid) {
    let write = staged::load(&rig.pool, id).await.expect("loads");
    let pre = PreSigned::sign(key, write.proposal.clone());
    api::relay::submit_pre_signed(&rig.boundary, &rig.pool, id, PreSignedParts::from(&pre))
        .await
        .expect("seals");
}

/// A member's prepare through the ordinary mutation: the node it writes
/// and the staged ids.
async fn write_as(rig: &Rig, member: &Member, mutation: &str, input: Value) -> (Uuid, Vec<Uuid>) {
    let payload = prepare_payload(rig, member.id, mutation, &input).await;
    assert_eq!(payload["userErrors"], serde_json::json!([]), "{payload}");
    let id = |v: &Value| -> Uuid { v.as_str().expect("id").parse().expect("uuid") };
    let writes = payload["writes"].as_array().expect("writes");
    (
        id(&payload["node"]),
        writes.iter().map(|w| id(&w["id"])).collect(),
    )
}

const PREPARE_COMMENT: &str = r#"mutation($input: PrepareCommentInput!) {
  prepareComment(input: $input) {
    node writes { id } userErrors { code message }
  }
}"#;

const PREPARE_POST_EDIT: &str = r#"mutation($input: PreparePostEditInput!) {
  preparePostEdit(input: $input) {
    node writes { id } userErrors { code message }
  }
}"#;

fn comment_input(target: Uuid) -> Value {
    serde_json::json!({
        "target": target,
        "content": "an answer",
        "license": { "attribution": 0.0, "provenance": 0.0 },
        "pDirected": 0.1,
        "pInterest": 0.1,
    })
}

/// The account lock's connection is the only one a carried stance holds.
///
/// A carried stance is prepared on one pooled connection.
/// ´claim:onboarding:a-carried-stance-holds-one-connection´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carried_stance_holds_one_connection(options: PgPoolOptions, connect: PgConnectOptions) {
    let pool = options.connect_with(connect.clone()).await.expect("pool");
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;

    let one = narrow(connect, 1).await;
    let input = serde_json::json!({ "target": mira.id, "pDirected": 0.3, "pInterest": 0.2 });
    let carried = carry(&one, noa.account, PREPARE_STANCE, input).await;
    assert_eq!(carried.len(), 1);
}

/// A post batch takes the topic's registry row before its last acts are
/// staged, and resolves a citation: neither needs a second connection.
///
/// A carried post with a new topic and a citation is prepared on one pooled connection.
/// ´claim:onboarding:a-carried-post-holds-one-connection´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carried_post_holds_one_connection(options: PgPoolOptions, connect: PgConnectOptions) {
    let pool = options.connect_with(connect.clone()).await.expect("pool");
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;

    let one = narrow(connect, 1).await;
    let carried = carry(&one, noa.account, PREPARE_POST, citing_post_input(mira.id)).await;
    assert_eq!(carried.len(), 3, "the Publish, its Tag and its Reference");
}

/// The first signature of a comment writes its display row, which names
/// the parent: the parent is read before the row's transaction opens.
///
/// A new comment is signed on one pooled connection.
/// ´claim:content:a-signed-comment-holds-one-connection´
#[sqlx::test(migrations = "../../migrations")]
async fn a_signed_comment_holds_one_connection(options: PgPoolOptions, connect: PgConnectOptions) {
    let pool = options.connect_with(connect.clone()).await.expect("pool");
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let (post, writes) = write_as(&rig, &mira, PREPARE_POST, post_input("a post")).await;
    pre_sign(&rig, &mira.key, writes[0]).await;
    let (comment, writes) = write_as(&rig, &mira, PREPARE_COMMENT, comment_input(post)).await;

    let one = narrow(connect, 1).await;
    pre_sign(&one, &mira.key, writes[0]).await;
    let parent: Uuid = sqlx::query_scalar("SELECT target_id FROM comments WHERE id = $1")
        .bind(comment)
        .fetch_one(&rig.pool)
        .await
        .expect("the comment's row");
    assert_eq!(parent, post);
}

/// The ingest pass promotes an edit onto the post it names, and builds the
/// display row of a comment whose pending one is gone: both read another
/// row first, and neither holds a transaction while it does.
///
/// A landed edit and a rebuilt comment are promoted on one pooled connection.
/// ´claim:content:a-promotion-holds-one-connection´
#[sqlx::test(migrations = "../../migrations")]
async fn a_promotion_holds_one_connection(options: PgPoolOptions, connect: PgConnectOptions) {
    let pool = options.connect_with(connect.clone()).await.expect("pool");
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let (post, writes) = write_as(&rig, &mira, PREPARE_POST, post_input("a post")).await;
    for id in writes {
        rig.sign(&mira.key, id).await;
    }
    rig.close().await;
    let (_, edit) = write_as(
        &rig,
        &mira,
        PREPARE_POST_EDIT,
        serde_json::json!({ "id": post, "content": "a better post" }),
    )
    .await;
    let (comment, answer) = write_as(&rig, &mira, PREPARE_COMMENT, comment_input(post)).await;
    rig.sign(&mira.key, edit[0]).await;
    rig.sign(&mira.key, answer[0]).await;
    for sql in [
        "DELETE FROM comment_versions WHERE comment_id = $1",
        "DELETE FROM comments WHERE id = $1",
    ] {
        sqlx::query(sql)
            .bind(comment)
            .execute(&rig.pool)
            .await
            .expect("the pending row is gone");
    }
    rig.standin.close_epoch().await.expect("closes");

    let one = narrow(connect, 1).await;
    one.ingest().await;
    let landed: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM comments WHERE id = $1 AND target_id = $2)",
    )
    .bind(comment)
    .bind(post)
    .fetch_one(&rig.pool)
    .await
    .expect("reads");
    assert!(landed, "the comment's row was rebuilt under its parent");
}

/// One account's prepares arriving together on a small pool: the ones that
/// wait for the account lock hold the other connections, and the one that
/// holds the lock finishes without them.
///
/// Parallel carried prepares of one account on a small pool carry one act and refuse the rest.
/// ´claim:onboarding:parallel-carried-prepares-share-a-small-pool´
#[sqlx::test(migrations = "../../migrations")]
async fn parallel_carried_prepares_share_a_small_pool(
    options: PgPoolOptions,
    connect: PgConnectOptions,
) {
    let pool = options.connect_with(connect.clone()).await.expect("pool");
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;

    let small = narrow(connect, 3).await;
    let input = serde_json::json!({ "target": mira.id, "pDirected": 0.3, "pInterest": 0.2 });
    let call = || prepare_payload(&small, noa.account, PREPARE_STANCE, &input);
    let (a, b, c, d, e, f) = tokio::join!(call(), call(), call(), call(), call(), call());
    let (carried, refused): (Vec<Value>, Vec<Value>) = [a, b, c, d, e, f]
        .into_iter()
        .partition(|payload| payload["userErrors"] == serde_json::json!([]));
    assert_eq!(carried.len(), 1, "carried {carried:?}, refused {refused:?}");
    for payload in &refused {
        let (code, message) = refusal(payload);
        assert_eq!(code, "BAD_INPUT", "{payload}");
        assert!(message.contains("already waits"), "{payload}");
    }
    assert_eq!(staged_ids(&rig, noa.account).await.len(), 1);
}

/// The charge is part of the staging's transaction: a staging the server
/// fails after it charged takes the charge back with it.
///
/// A carried staging that fails gives its signing rate limit charge back.
/// ´claim:onboarding:a-failed-carried-staging-is-not-charged´
#[sqlx::test(migrations = "../../migrations")]
async fn a_failed_carried_staging_is_not_charged(pool: PgPool) {
    let rig = limited(pool, |signing| signing.stance = hourly(1)).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    sqlx::raw_sql(
        "CREATE FUNCTION refuse_write() RETURNS trigger LANGUAGE plpgsql AS $$
         BEGIN
             RAISE EXCEPTION 'refused by the test';
         END $$;
         CREATE TRIGGER refuse_write BEFORE INSERT ON staged_writes
             FOR EACH ROW EXECUTE FUNCTION refuse_write();",
    )
    .execute(&rig.pool)
    .await
    .expect("the fault");
    let input = serde_json::json!({ "target": mira.id, "pDirected": 0.3, "pInterest": 0.2 });
    let payload = prepare_payload(&rig, noa.account, PREPARE_STANCE, &input).await;
    assert_eq!(refusal(&payload).0, "INTERNAL");

    sqlx::raw_sql("DROP TRIGGER refuse_write ON staged_writes")
        .execute(&rig.pool)
        .await
        .expect("the fault is gone");
    let carried = carry(&rig, noa.account, PREPARE_STANCE, input).await;
    assert_eq!(carried.len(), 1);
}

/// The order a carried prepare answers in. What the account may not do
/// comes before what is wrong with the input, although the input is read
/// first; only a stance's target is answered earlier, since it decides
/// which of the account's acts is asked for.
///
/// An account that may not carry is told so before any fault of its input.
/// ´claim:onboarding:a-carry-refusal-precedes-an-input-error´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carry_refusal_precedes_an_input_error(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    let stance = |target: Uuid| {
        serde_json::json!({
            "target": target, "pDirected": 0.3, "pInterest": 0.2,
        })
    };
    let nowhere = citing_post_input(Uuid::new_v4());

    let keyless = rig.applicant(mira.id, "kim").await;
    sqlx::query("UPDATE actors SET actor_pubkey = NULL, realization_address = NULL WHERE id = $1")
        .bind(keyless.account)
        .execute(&rig.pool)
        .await
        .expect("no key");
    let payload = prepare_payload(&rig, keyless.account, PREPARE_POST, &nowhere).await;
    let (code, message) = refusal(&payload);
    assert_eq!(code, "BAD_INPUT");
    assert!(message.contains("attach a key"), "{message}");

    let payload = prepare_payload(&rig, noa.account, PREPARE_POST, &nowhere).await;
    assert_eq!(
        refusal(&payload),
        ("BAD_INPUT".into(), "no such reference target".into())
    );

    carry(&rig, noa.account, PREPARE_POST, post_input("a word")).await;
    carry(&rig, noa.account, PREPARE_STANCE, stance(mira.id)).await;
    let payload = prepare_payload(&rig, noa.account, PREPARE_STANCE, &stance(Uuid::new_v4())).await;
    assert_eq!(
        refusal(&payload),
        ("BAD_INPUT".into(), "no such stance target".into())
    );
    sqlx::query("DELETE FROM mirror_epoch_cursor")
        .execute(&rig.pool)
        .await
        .expect("the epoch read fails from here on");
    for (mutation, input) in [(PREPARE_POST, nowhere), (PREPARE_STANCE, stance(mira.id))] {
        let payload = prepare_payload(&rig, noa.account, mutation, &input).await;
        let (code, message) = refusal(&payload);
        assert_eq!(code, "BAD_INPUT", "{payload}");
        assert!(message.contains("already waits"), "{payload}");
    }
}

/// The last epoch is read before the account lock, and a fault of that
/// read is still answered after the rate limit's refusal.
///
/// A carried prepare the rate limit refuses is refused before a fault of the epoch read, and one it admits fails whole.
/// ´claim:onboarding:a-rate-refusal-precedes-an-epoch-fault´
#[sqlx::test(migrations = "../../migrations")]
async fn a_rate_refusal_precedes_an_epoch_fault(pool: PgPool) {
    let rig = Rig::new(pool.clone()).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;
    sqlx::query("DELETE FROM mirror_epoch_cursor")
        .execute(&rig.pool)
        .await
        .expect("the epoch read fails from here on");
    let input = serde_json::json!({ "target": mira.id, "pDirected": 0.3, "pInterest": 0.2 });

    let spent = limited(pool, |signing| signing.stance = hourly(0)).await;
    let payload = prepare_payload(&spent, noa.account, PREPARE_STANCE, &input).await;
    assert_eq!(refusal(&payload).0, "WRITE_RULE_FAILED");
    let payload = prepare_payload(&rig, noa.account, PREPARE_STANCE, &input).await;
    assert_eq!(refusal(&payload).0, "INTERNAL");
    assert_eq!(staged_ids(&rig, noa.account).await, Vec::<Uuid>::new());
}

/// `call` by an account whose key is attached while it waits. The test
/// holds the account lock; the attach queues behind it, then the call, so
/// the call has read all it reads before the lock and finds the new key
/// under it. Returns the new address and the call's answer.
async fn across_an_attach<T>(
    rig: &Rig,
    account: Uuid,
    call: impl std::future::Future<Output = T>,
) -> (String, T) {
    let mut hold = rig.pool.begin().await.expect("begins");
    assert!(
        store::lock_account(&mut hold, account)
            .await
            .expect("locks")
    );
    let key = ActorKey::generate();
    let (attached, answer, ()) = tokio::join!(
        onboarding::attach_actor_key(&rig.pool, account, key.public_key_bytes(), key.address()),
        async {
            wait_for_waiter(&rig.pool, "transactionid").await;
            call.await
        },
        async {
            wait_for_waiter(&rig.pool, "tuple").await;
            hold.commit().await.expect("releases");
        }
    );
    attached.expect("attaches");
    (key.address(), answer)
}

/// The staged write's author and target, as their text forms.
async fn ends_of(rig: &Rig, id: Uuid) -> (String, String) {
    let body = staged::load(&rig.pool, id)
        .await
        .expect("loads")
        .proposal
        .body;
    (body.author, body.target.to_string())
}

/// The applicant replaces the key while the stance waits for the account
/// lock: the stance is theirs under the new address, and so is the profile
/// it points at.
///
/// A carried stance on the applicant's own profile names the address read under the account lock.
/// ´claim:onboarding:a-carried-stance-on-oneself-names-the-address-under-the-lock´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carried_stance_on_oneself_names_the_address_under_the_lock(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let noa = rig.applicant(mira.id, "noa").await;

    let input = serde_json::json!({ "target": noa.account, "pDirected": 0.3, "pInterest": 0.2 });
    let (address, carried) = across_an_attach(
        &rig,
        noa.account,
        carry(&rig, noa.account, PREPARE_STANCE, input),
    )
    .await;
    assert_ne!(address, noa.key.address());
    let profile = NodeId::Prof(address.clone()).to_string();
    assert_eq!(ends_of(&rig, carried[0]).await, (address, profile));
}

/// The same for a post that cites its author, whether the key is replaced
/// or attached for the first time while the post waits.
///
/// A carried post citing its own author names the address read under the account lock.
/// ´claim:onboarding:a-carried-post-citing-its-author-names-the-address-under-the-lock´
#[sqlx::test(migrations = "../../migrations")]
async fn a_carried_post_citing_its_author_names_the_address_under_the_lock(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let keyed = rig.applicant(mira.id, "noa").await;
    let keyless = rig.applicant(mira.id, "kim").await;
    sqlx::query("UPDATE actors SET actor_pubkey = NULL, realization_address = NULL WHERE id = $1")
        .bind(keyless.account)
        .execute(&rig.pool)
        .await
        .expect("no key");

    for account in [keyed.account, keyless.account] {
        let input = citing_post_input(account);
        let (address, carried) =
            across_an_attach(&rig, account, carry(&rig, account, PREPARE_POST, input)).await;
        assert_eq!(carried.len(), 3, "the Publish, its Tag and its Reference");
        let profile = NodeId::Prof(address.clone()).to_string();
        assert_eq!(ends_of(&rig, carried[2]).await, (address, profile));
    }
}

/// The clean-up expires a pending post and the comment waiting on it while
/// the comment's first signature is being staged. The test holds the
/// comment's staged row; the clean-up queues behind it, then the staging,
/// so the parent is still on screen when the staging starts and gone when
/// it holds the row. Nothing would remove a comment row written then.
///
/// A comment whose pending parent is discarded while it is staged writes no display row.
/// ´claim:content:a-comment-under-a-discarded-parent-writes-no-row´
#[sqlx::test(migrations = "../../migrations")]
async fn a_comment_under_a_discarded_parent_writes_no_row(pool: PgPool) {
    let rig = Rig::new(pool).await;
    let mira = rig.member("mira").await;
    let (post, writes) = write_as(&rig, &mira, PREPARE_POST, post_input("a post")).await;
    pre_sign(&rig, &mira.key, writes[0]).await;
    let (comment, writes) = write_as(&rig, &mira, PREPARE_COMMENT, comment_input(post)).await;
    let write = staged::load(&rig.pool, writes[0]).await.expect("loads");
    let pre = PreSigned::sign(&mira.key, write.proposal.clone());
    let at = staged::record_pre_signed(&rig.pool, write.id, &PreSignedParts::from(&pre))
        .await
        .expect("records the leg");
    let epoch = mirror::last_ingested_epoch(&rig.pool).await.expect("epoch");

    let mut hold = rig.pool.begin().await.expect("begins");
    sqlx::query("SELECT id FROM staged_writes WHERE id = $1 FOR UPDATE")
        .bind(write.id)
        .execute(&mut *hold)
        .await
        .expect("holds the comment's staged row");
    let (expired, staged, ()) = tokio::join!(
        staged::expire_due(&rig.pool, epoch + 100, 1),
        async {
            wait_for_waiter(&rig.pool, "transactionid").await;
            api::content::stage_pending(&rig.pool, &write, at).await
        },
        async {
            wait_for_waiter(&rig.pool, "tuple").await;
            hold.commit().await.expect("releases");
        }
    );
    assert!(expired.expect("expires") >= 2, "the post and the comment");
    let rows: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM posts UNION SELECT id FROM comments")
        .fetch_all(&rig.pool)
        .await
        .expect("reads");
    assert!(!rows.contains(&post), "the post was discarded");
    assert!(!rows.contains(&comment), "a comment row nothing removes");
    assert!(staged.is_err(), "the staging is refused");
}
