//! An applicant whose account deletion executed leaves every vouch
//! surface — both approval queues, the ask link — and cannot be approved:
//! the approval is refused with the existing BAD_INPUT `no longer
//! approvable` before anything is charged, funded or staged, and the
//! refusal is re-checked under the account lock the execution takes. A
//! deletion still in its grace leaves everything as it was.

use api::deletion;
use api::l1::StandInBoundary;
use api::media::MediaAreas;
use api::onboarding::{self, Approval, OnboardingConfig, OnboardingError};
use api::ratelimit::{RateLimitConfig, SigningRateLimit};
use common::l1::census::Family;
use common::l1::client::ActorKey;
use common::l1::identifier::NodeId;
use postgres_store::staged::{self, PreSignedParts, StagedState};
use postgres_store::{PgPool, auth as store};
use serde_json::{Value, json};
use uuid::Uuid;

mod rig;
use rig::{MEMBER_PASSWORD, WireRig};

const QUEUE: &str = "query { me { approvalQueue(first: 50) { edges { node { id } } } } }";

const LINK_APPLICATIONS: &str = "query { me { inviteLinks(first: 10) { edges { node {
    applications(first: 10) { edges { node { id } } }
} } } } }";

const CHECK: &str = "query($id: UUID!) {
    askLinkCheck(id: $id) { usable applicantHandle reason }
}";

const STAGE: &str = "mutation($input: StageApplicantInput!) {
    stageApplicant(input: $input) { application { id } userErrors { code field message } }
}";

const APPROVE: &str = "mutation($input: ApproveApplicantsInput!) {
    approveApplicants(input: $input) {
        writes { id }
        userErrors { code field message }
    }
}";

fn rig(pool: PgPool) -> WireRig {
    WireRig::new(pool, RateLimitConfig::unlimited())
}

fn no_errors(payload: &Value) {
    assert_eq!(payload["userErrors"], json!([]), "refused: {payload}");
}

struct Member {
    id: Uuid,
    token: String,
}

/// A member as admission leaves one: a landed admission Registration.
async fn member(rig: &WireRig, handle: &str) -> Member {
    let email = format!("{handle}@example.com");
    let (id, key) = rig.seed_member(handle, &email).await;
    let anchor = api::prepare::prepare(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        api::ingest::DEFAULT_GC_AFTER_EPOCHS,
        id,
        api::prepare::Gesture {
            author: key.address(),
            family: Family::Registration,
            middle: None,
            target: api::prepare::Target::Node(NodeId::Prof(key.address())),
            p_d: 1.0,
            p_i: 1.0,
            settlement_ref: None,
            license: None,
            asserted_parents: vec![],
            deps: vec![],
            payload: vec![],
            node: None,
        },
    )
    .await
    .expect("prepares the admission Registration");
    sign(rig, &key, anchor.id).await;
    rig.close_and_ingest().await;
    let token = rig.log_in(&email).await;
    Member { id, token }
}

/// An applicant whose admission Registration landed through `inviter`'s
/// approval (its vouch unsigned), then taken up from its ask link by
/// `asker`, so one application of it waits in `asker`'s queue.
struct Husk {
    id: Uuid,
    email: String,
    token: String,
    ask_link: Uuid,
    waiting: Uuid,
}

async fn registered_and_asked(
    rig: &WireRig,
    inviter: &Member,
    asker: &Member,
    handle: &str,
) -> Husk {
    let link: Uuid = rig
        .gql(
            Some(&inviter.token),
            "mutation($input: CreateInviteLinkInput!) {
               createInviteLink(input: $input) { inviteLink { id } userErrors { code } }
             }",
            json!({ "input": { "expiresAt": "2099-01-01T00:00:00Z", "singleUse": false }}),
        )
        .await["createInviteLink"]["inviteLink"]["id"]
        .as_str()
        .expect("link")
        .parse()
        .expect("uuid");
    let email = format!("{handle}@example.com");
    let registered = rig
        .gql(
            None,
            "mutation($input: RegisterInput!) {
               register(input: $input) { auth { accessToken } userErrors { code field } }
             }",
            json!({ "input": {
                "inviteLink": link, "handle": handle,
                "email": email, "password": MEMBER_PASSWORD,
                "dateOfBirth": rig::ADULT_BIRTH,
            }}),
        )
        .await;
    let token = registered["register"]["auth"]["accessToken"]
        .as_str()
        .unwrap_or_else(|| panic!("registers: {registered}"))
        .to_string();
    let id: Uuid = sqlx::query_scalar("SELECT actor_id FROM user_credentials WHERE email = $1")
        .bind(&email)
        .fetch_one(&rig.pool)
        .await
        .expect("account");
    sqlx::query("UPDATE user_credentials SET email_verified_at = NOW() WHERE actor_id = $1")
        .bind(id)
        .execute(&rig.pool)
        .await
        .expect("verifies");
    let key = ActorKey::generate();
    onboarding::attach_actor_key(&rig.pool, id, key.public_key_bytes(), key.address())
        .await
        .expect("attaches");
    let path: Uuid = sqlx::query_scalar(
        "SELECT id FROM auth_applications WHERE account_id = $1 ORDER BY created_at LIMIT 1",
    )
    .bind(id)
    .fetch_one(&rig.pool)
    .await
    .expect("path");
    approve(rig, inviter.id, path)
        .await
        .unwrap_or_else(|e| panic!("approves: {e:?}"));
    let registration = staged::list_for_actor(&rig.pool, id)
        .await
        .expect("lists")
        .into_iter()
        .find(|w| {
            w.proposal.body.family == Family::Registration
                && w.proposal.body.asserted_parents.is_empty()
                && w.state != StagedState::Expired
        })
        .expect("a staged admission Registration");
    sign(rig, &key, registration.id).await;
    rig.close_and_ingest().await;

    let ask_link = store::ask_link_of(&rig.pool, id)
        .await
        .expect("reads")
        .expect("an ask link");
    let staged = rig
        .gql(
            Some(&asker.token),
            STAGE,
            json!({ "input": { "askLink": ask_link } }),
        )
        .await;
    no_errors(&staged["stageApplicant"]);
    let waiting = staged["stageApplicant"]["application"]["id"]
        .as_str()
        .expect("application")
        .parse()
        .expect("uuid");
    Husk {
        id,
        email,
        token,
        ask_link,
        waiting,
    }
}

async fn approve(
    rig: &WireRig,
    voucher: Uuid,
    application: Uuid,
) -> Result<Vec<api::prepare::Prepared>, Vec<onboarding::ApprovalFault>> {
    onboarding::approve_applicants(
        &rig.pool,
        &StandInBoundary(rig.standin.clone()),
        &OnboardingConfig::default(),
        &SigningRateLimit::UNLIMITED,
        voucher,
        &[Approval {
            application,
            p_d: 0.4,
            p_i: 0.2,
        }],
    )
    .await
}

/// Requests and confirms the account's deletion through the real verbs.
async fn confirm_deletion(rig: &WireRig, husk: &Husk) {
    let requested = rig
        .gql(
            Some(&husk.token),
            "mutation($input: RequestAccountDeletionInput!) {
               requestAccountDeletion(input: $input) { userErrors { code } }
             }",
            json!({ "input": { "includeContent": false } }),
        )
        .await;
    no_errors(&requested["requestAccountDeletion"]);
    let link = rig.mailer.latest_token_for(&husk.email);
    let opened = rig
        .gql(
            None,
            "mutation($input: ConfirmAccountDeletionInput!) {
               confirmAccountDeletion(input: $input) { userErrors { code } }
             }",
            json!({ "input": { "deletionToken": link } }),
        )
        .await;
    no_errors(&opened["confirmAccountDeletion"]);
}

/// Confirms the deletion and lets the executor run it.
async fn execute_deletion(rig: &WireRig, husk: &Husk) {
    confirm_deletion(rig, husk).await;
    sqlx::query(
        "UPDATE auth_account_deletions SET scheduled_for = NOW() - INTERVAL '1 second'
         WHERE user_id = $1 AND scheduled_for IS NOT NULL",
    )
    .bind(husk.id)
    .execute(&rig.pool)
    .await
    .expect("backdates");
    let done = deletion::tick(
        &StandInBoundary(rig.standin.clone()),
        &rig.pool,
        &MediaAreas::in_memory(),
    )
    .await
    .expect("ticks");
    assert_eq!(done.executed, vec![husk.id]);
}

fn queue_ids(read: &Value) -> Vec<String> {
    read["me"]["approvalQueue"]["edges"]
        .as_array()
        .expect("edges")
        .iter()
        .map(|e| e["node"]["id"].as_str().expect("id").to_string())
        .collect()
}

fn link_application_ids(read: &Value) -> Vec<String> {
    read["me"]["inviteLinks"]["edges"]
        .as_array()
        .expect("links")
        .iter()
        .flat_map(|l| {
            l["node"]["applications"]["edges"]
                .as_array()
                .expect("applications")
                .iter()
                .map(|e| e["node"]["id"].as_str().expect("id").to_string())
                .collect::<Vec<_>>()
        })
        .collect()
}

async fn count(rig: &WireRig, sql: &str, id: Uuid) -> i64 {
    sqlx::query_scalar(sql)
        .bind(id)
        .fetch_one(&rig.pool)
        .await
        .unwrap_or_else(|e| panic!("{sql}: {e}"))
}

/// What an approval would have written for `voucher` and `account`:
/// staged writes of the voucher's, vouch rows, the voucher's signing
/// charge, and the applicant's staged rows.
async fn approval_traces(rig: &WireRig, voucher: Uuid, account: Uuid) -> [i64; 4] {
    [
        count(
            rig,
            "SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1",
            voucher,
        )
        .await,
        count(
            rig,
            "SELECT COUNT(*) FROM auth_application_vouches WHERE voucher_id = $1",
            voucher,
        )
        .await,
        count(
            rig,
            "SELECT COALESCE(SUM(count), 0)::BIGINT FROM auth_rate_limits
             WHERE scope = 'sign_approval' AND key = $1::text",
            voucher,
        )
        .await,
        count(
            rig,
            "SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1",
            account,
        )
        .await,
    ]
}

/// The deleted applicant leaves the approval queue, the inviter's link
/// listing (its unlanded rows) and its ask link: the check reads null and
/// staging is ASK_LINK_UNUSABLE.
///
/// An applicant whose account deletion executed leaves every vouch surface.
/// ´claim:onboarding:a-deleted-applicant-leaves-every-vouch-surface´
#[sqlx::test(migrations = "../../migrations")]
async fn a_deleted_applicant_leaves_every_vouch_surface(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let kel = member(&rig, "kel").await;
    let ana = member(&rig, "ana").await;
    let noa = registered_and_asked(&rig, &mira, &kel, "noa").await;
    assert_eq!(
        queue_ids(&rig.gql(Some(&kel.token), QUEUE, json!({})).await),
        vec![noa.waiting.to_string()]
    );
    assert_eq!(
        link_application_ids(
            &rig.gql(Some(&mira.token), LINK_APPLICATIONS, json!({}))
                .await
        )
        .len(),
        1,
        "the approved, unlanded path is listed before the deletion"
    );

    execute_deletion(&rig, &noa).await;

    assert!(
        queue_ids(&rig.gql(Some(&kel.token), QUEUE, json!({})).await).is_empty(),
        "the waiting application left the queue"
    );
    assert!(
        link_application_ids(
            &rig.gql(Some(&mira.token), LINK_APPLICATIONS, json!({}))
                .await
        )
        .is_empty(),
        "the unlanded path left the link's listing"
    );
    let check = rig
        .gql(Some(&ana.token), CHECK, json!({ "id": noa.ask_link }))
        .await;
    assert!(check["askLinkCheck"].is_null(), "{check}");
    let staged = rig
        .gql(
            Some(&ana.token),
            STAGE,
            json!({ "input": { "askLink": noa.ask_link } }),
        )
        .await;
    assert_eq!(
        staged["stageApplicant"]["userErrors"][0]["code"], "ASK_LINK_UNUSABLE",
        "{staged}"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM auth_applications WHERE account_id = $1",
            noa.id
        )
        .await,
        2,
        "nothing was staged beside the inviter's path and the asker's"
    );
}

/// Approving the deleted applicant's waiting application is BAD_INPUT
/// `no longer approvable`, pinned to its entry, refused before the batch
/// is priced: no signing unit is charged, nothing is funded or staged,
/// no vouch is recorded.
///
/// Approving a deleted applicant is refused before anything is charged, funded or staged.
/// ´claim:onboarding:approving-a-deleted-applicant-is-refused´
#[sqlx::test(migrations = "../../migrations")]
async fn approving_a_deleted_applicant_is_refused_before_anything_is_charged(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let kel = member(&rig, "kel").await;
    let noa = registered_and_asked(&rig, &mira, &kel, "noa").await;
    execute_deletion(&rig, &noa).await;
    let before = approval_traces(&rig, kel.id, noa.id).await;

    let refused = rig
        .gql(
            Some(&kel.token),
            APPROVE,
            json!({ "input": { "approvals": [{
                "application": noa.waiting, "pDirected": 0.4, "pInterest": 0.2,
            }] } }),
        )
        .await;
    let error = &refused["approveApplicants"]["userErrors"][0];
    assert_eq!(error["code"], "BAD_INPUT", "{refused}");
    assert_eq!(error["message"], "no longer approvable", "{refused}");
    assert_eq!(
        error["field"],
        json!(["approvals", "0", "application"]),
        "{refused}"
    );
    assert!(
        refused["approveApplicants"]["writes"].is_null(),
        "{refused}"
    );
    assert_eq!(
        approval_traces(&rig, kel.id, noa.id).await,
        before,
        "nothing charged, staged or vouched"
    );
}

/// The gate holds under the account lock: an approval validated before
/// the execution, which then claims the account lock first and stamps the
/// deletion executed, is refused at its mark with nothing funded, staged
/// or vouched. The other order — approved, then executed — is
/// `an_executed_applicant_never_lands` (account_execution.rs).
///
/// An execution holding the account lock refuses an approval racing it.
/// ´claim:onboarding:an-execution-under-the-lock-refuses-a-racing-approval´
#[sqlx::test(migrations = "../../migrations")]
async fn an_execution_under_the_lock_refuses_a_racing_approval(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let kel = member(&rig, "kel").await;
    let noa = registered_and_asked(&rig, &mira, &kel, "noa").await;
    confirm_deletion(&rig, &noa).await;
    let staged_before = count(
        &rig,
        "SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1",
        kel.id,
    )
    .await;

    let mut tx = rig.pool.begin().await.expect("begins");
    assert!(store::lock_account(&mut tx, noa.id).await.expect("locks"));
    let approval = approve(&rig, kel.id, noa.waiting);
    let account = noa.id;
    let execution = async move {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        sqlx::query(
            "UPDATE auth_account_deletions SET executed_at = NOW()
             WHERE user_id = $1 AND confirmed_at IS NOT NULL AND executed_at IS NULL",
        )
        .bind(account)
        .execute(&mut *tx)
        .await
        .expect("the execution's claim");
        tx.commit().await.expect("commits");
    };
    let (answer, ()) = tokio::join!(approval, execution);
    let faults = answer.expect_err("refused");
    assert!(
        matches!(
            &faults[..],
            [(Some(0), OnboardingError::BadInput { message, .. })] if message == "no longer approvable"
        ),
        "{faults:?}"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1",
            kel.id
        )
        .await,
        staged_before,
        "no Opinion was prepared"
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM auth_application_vouches WHERE application_id = $1",
            noa.waiting
        )
        .await,
        0
    );
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM auth_applications WHERE id = $1 AND approved_at IS NULL",
            noa.waiting
        )
        .await,
        1,
        "the mark was refused"
    );
}

/// An unfunded applicant deleted whole while an approval of it waits on
/// the account lock: the approval finds no account and reads as an
/// unknown application, and nothing is funded or staged.
///
/// An approval racing an unfunded applicant's deletion reads as an unknown application.
/// ´claim:onboarding:an-approval-racing-an-immediate-deletion-reads-unknown´
#[sqlx::test(migrations = "../../migrations")]
async fn an_approval_racing_an_immediate_deletion_reads_unknown(pool: PgPool) {
    let rig = rig(pool);
    let ana = member(&rig, "ana").await;
    let link: Uuid = rig
        .gql(
            Some(&ana.token),
            "mutation($input: CreateInviteLinkInput!) {
               createInviteLink(input: $input) { inviteLink { id } userErrors { code } }
             }",
            json!({ "input": { "expiresAt": "2099-01-01T00:00:00Z", "singleUse": false }}),
        )
        .await["createInviteLink"]["inviteLink"]["id"]
        .as_str()
        .expect("link")
        .parse()
        .expect("uuid");
    let registered = rig
        .gql(
            None,
            "mutation($input: RegisterInput!) {
               register(input: $input) { auth { accessToken } userErrors { code field } }
             }",
            json!({ "input": {
                "inviteLink": link, "handle": "ida",
                "email": "ida@example.com", "password": MEMBER_PASSWORD,
                "dateOfBirth": rig::ADULT_BIRTH,
            }}),
        )
        .await;
    assert!(registered["register"]["auth"]["accessToken"].is_string());
    let ida: Uuid =
        sqlx::query_scalar("SELECT actor_id FROM user_credentials WHERE email = 'ida@example.com'")
            .fetch_one(&rig.pool)
            .await
            .expect("account");
    sqlx::query("UPDATE user_credentials SET email_verified_at = NOW() WHERE actor_id = $1")
        .bind(ida)
        .execute(&rig.pool)
        .await
        .expect("verifies");
    let key = ActorKey::generate();
    onboarding::attach_actor_key(&rig.pool, ida, key.public_key_bytes(), key.address())
        .await
        .expect("attaches");
    let path: Uuid = sqlx::query_scalar("SELECT id FROM auth_applications WHERE account_id = $1")
        .bind(ida)
        .fetch_one(&rig.pool)
        .await
        .expect("path");

    let ana_staged = count(
        &rig,
        "SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1",
        ana.id,
    )
    .await;

    let mut tx = rig.pool.begin().await.expect("begins");
    assert!(store::lock_account(&mut tx, ida).await.expect("locks"));
    let approval = approve(&rig, ana.id, path);
    let deletion = async move {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        for sql in [
            "DELETE FROM staged_writes WHERE actor_id = $1",
            "DELETE FROM actor_profile_versions WHERE actor_id = $1",
            "DELETE FROM user_credentials WHERE actor_id = $1",
            "DELETE FROM actors WHERE id = $1",
        ] {
            sqlx::query(sql)
                .bind(ida)
                .execute(&mut *tx)
                .await
                .unwrap_or_else(|e| panic!("{sql}: {e}"));
        }
        tx.commit().await.expect("commits");
    };
    let (answer, ()) = tokio::join!(approval, deletion);
    let faults = answer.expect_err("refused");
    assert!(
        matches!(
            &faults[..],
            [(Some(0), OnboardingError::BadInput { message, .. })] if message == "unknown application"
        ),
        "{faults:?}"
    );
    let funded: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM auth_admission_fundings WHERE address = $1")
            .bind(key.address())
            .fetch_one(&rig.pool)
            .await
            .expect("fundings");
    assert_eq!(funded, 0, "nothing was funded");
    assert_eq!(
        count(
            &rig,
            "SELECT COUNT(*) FROM staged_writes WHERE actor_id = $1",
            ana.id
        )
        .await,
        ana_staged,
        "no Opinion was prepared"
    );
}

/// A deletion confirmed but still in its grace can be cancelled, so it
/// changes nothing here: the application stays in the queue and the
/// approval goes through.
///
/// A deletion in its grace leaves the applicant queued and approvable.
/// ´claim:onboarding:a-deletion-in-its-grace-leaves-the-applicant-approvable´
#[sqlx::test(migrations = "../../migrations")]
async fn a_deletion_in_its_grace_leaves_the_applicant_approvable(pool: PgPool) {
    let rig = rig(pool);
    let mira = member(&rig, "mira").await;
    let kel = member(&rig, "kel").await;
    let noa = registered_and_asked(&rig, &mira, &kel, "noa").await;
    confirm_deletion(&rig, &noa).await;
    assert_eq!(
        queue_ids(&rig.gql(Some(&kel.token), QUEUE, json!({})).await),
        vec![noa.waiting.to_string()]
    );
    let approved = rig
        .gql(
            Some(&kel.token),
            APPROVE,
            json!({ "input": { "approvals": [{
                "application": noa.waiting, "pDirected": 0.4, "pInterest": 0.2,
            }] } }),
        )
        .await;
    no_errors(&approved["approveApplicants"]);
}

/// The device's two signing legs over one staged write.
async fn sign(rig: &WireRig, key: &ActorKey, staged_id: Uuid) {
    let boundary = StandInBoundary(rig.standin.clone());
    let write = staged::load(&rig.pool, staged_id).await.expect("loads");
    let pre = common::l1::proposal::PreSigned::sign(key, write.proposal.clone());
    let sealed =
        api::relay::submit_pre_signed(&boundary, &rig.pool, staged_id, PreSignedParts::from(&pre))
            .await
            .expect("seals");
    let host_key = rig.standin.host_public_key().await.expect("host key");
    let witness = pre.approve(key, &sealed, &host_key).expect("approves");
    api::relay::submit_approval(&boundary, &rig.pool, staged_id, witness.approval_signature)
        .await
        .expect("relays");
}
