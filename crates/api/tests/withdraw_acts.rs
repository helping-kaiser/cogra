//! `withdrawActs` end to end (api-spec.md "The write flow"): an author
//! withdraws their own staged opinions and walk-backs while no approval of
//! them was sent, all or none; a withdrawn write stops counting at once,
//! and no later leg of it reaches Layer 1. The vouch's side is in
//! `entry_landing.rs`, the store's rules in `postgres-store/tests/staged.rs`.
//! Requires a live Postgres (`make up`).

use std::sync::atomic::{AtomicUsize, Ordering};

use api::l1::{BoundaryError, L1Boundary, StandInBoundary};
use api::ratelimit::RateLimitConfig;
use api::relay::RelayError;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use common::l1::client::ActorKey;
use common::l1::handshake::{
    AccountBalance, ApprovalWitness, BurnSettlement, BurnTicket, EpochPackage, Micro, Proposal,
};
use common::l1::proposal::{PreSigned, SealedAct, Submission};
use common::l1::wire;
use postgres_store::PgPool;
use postgres_store::freeze::{self, Act};
use postgres_store::staged::{self, PreSignedParts, StagedError, Withdrawal};
use serde_json::{Value, json};
use uuid::Uuid;

mod rig;
use rig::{WireRig, error_codes, no_errors};

const WITHDRAW: &str = "mutation($input: WithdrawActsInput!) {
  withdrawActs(input: $input) {
    stagedWrites { id state withdrawnAt }
    userErrors { code message field }
  }
}";

const PREPARE_POST: &str = "mutation($input: PreparePostInput!) {
  preparePost(input: $input) {
    node writes { id canonicalProposal } userErrors { code message field }
  }
}";

const PREPARE_COMMENT: &str = "mutation($input: PrepareCommentInput!) {
  prepareComment(input: $input) {
    node writes { id canonicalProposal } userErrors { code message field }
  }
}";

const PREPARE_COMMENT_EDIT: &str = "mutation($input: PrepareCommentEditInput!) {
  prepareCommentEdit(input: $input) {
    node writes { id canonicalProposal } userErrors { code message field }
  }
}";

const PREPARE_STANCE: &str = "mutation($input: PrepareStanceInput!) {
  prepareStance(input: $input) {
    writes { id canonicalProposal } userErrors { code message field }
  }
}";

const PREPARE_SEVERANCE: &str = "mutation($input: PrepareSeveranceInput!) {
  prepareSeverance(input: $input) {
    writes { id canonicalProposal } userErrors { code message field }
  }
}";

const SUBMIT: &str = "mutation($input: SubmitProposalsInput!) {
  submitProposals(input: $input) {
    stagedWrites { id state verifiedAct } userErrors { code message field }
  }
}";

const APPROVE: &str = "mutation($input: ApproveActsInput!) {
  approveActs(input: $input) {
    stagedWrites { id state } userErrors { code message field }
  }
}";

struct Author {
    id: Uuid,
    key: ActorKey,
    token: String,
}

async fn author(rig: &WireRig, handle: &str) -> Author {
    let email = format!("{handle}@example.com");
    let (id, key) = rig.seed_member(handle, &email).await;
    let token = rig.log_in(&email).await;
    Author { id, key, token }
}

/// One prepare, which must not refuse; its payload.
async fn prepare(rig: &WireRig, who: &Author, document: &str, input: Value) -> Value {
    let data = rig
        .gql(Some(&who.token), document, json!({ "input": input }))
        .await;
    let payload = data
        .as_object()
        .and_then(|o| o.values().next())
        .expect("one field")
        .clone();
    no_errors(&payload);
    payload
}

/// A post of the author's that landed; its node.
async fn landed_post(rig: &WireRig, who: &Author) -> String {
    let payload = prepare(
        rig,
        who,
        PREPARE_POST,
        json!({
            "content": "a body",
            "license": { "attribution": 0.0, "provenance": 0.0 },
            "pDirected": 0.1,
        }),
    )
    .await;
    rig.sign_prepared(&who.token, &who.key, &payload["writes"])
        .await;
    rig.close_and_ingest().await;
    payload["node"].as_str().expect("node").to_string()
}

async fn prepare_stance(rig: &WireRig, who: &Author, target: &str, p: f64) -> Value {
    prepare(
        rig,
        who,
        PREPARE_STANCE,
        json!({ "target": target, "pDirected": p, "pInterest": p }),
    )
    .await["writes"][0]
        .clone()
}

async fn prepare_severance(rig: &WireRig, who: &Author, target: &str) -> Value {
    prepare(rig, who, PREPARE_SEVERANCE, json!({ "target": target })).await["writes"].clone()
}

fn id_of(write: &Value) -> Uuid {
    write["id"].as_str().expect("id").parse().expect("uuid")
}

fn proposal_of(write: &Value) -> Proposal {
    wire::decode_proposal(
        &B64.decode(write["canonicalProposal"].as_str().expect("proposal"))
            .expect("b64"),
    )
    .expect("decodes")
}

/// A write its device pre-signed, with the approval it would send.
struct Signed {
    id: Uuid,
    pre: PreSigned,
    approval: Vec<u8>,
}

/// The first signing leg over the wire, and the approval drawn from its
/// answer but not sent.
async fn pre_sign(rig: &WireRig, who: &Author, write: &Value) -> Signed {
    let pre = PreSigned::sign(&who.key, proposal_of(write));
    let answer = submit(rig, who, id_of(write), &pre).await;
    no_errors(&answer);
    let act = SealedAct::decode(
        &B64.decode(
            answer["stagedWrites"][0]["verifiedAct"]
                .as_str()
                .expect("sealed"),
        )
        .expect("b64"),
    )
    .expect("decodes");
    let host_key = rig.standin.host_public_key().await.expect("host key");
    let approval = pre
        .approve(&who.key, &act, &host_key)
        .expect("approves")
        .approval_signature;
    Signed {
        id: id_of(write),
        pre,
        approval,
    }
}

async fn submit(rig: &WireRig, who: &Author, id: Uuid, pre: &PreSigned) -> Value {
    rig.gql(
        Some(&who.token),
        SUBMIT,
        json!({ "input": { "proposals": [{
            "stagedWriteId": id,
            "signature": B64.encode(pre.pre_commitment_blob().encode()),
        }]}}),
    )
    .await["submitProposals"]
        .clone()
}

async fn approve(rig: &WireRig, who: &Author, signed: &Signed) -> Value {
    rig.gql(
        Some(&who.token),
        APPROVE,
        json!({ "input": { "approvals": [{
            "stagedWriteId": signed.id,
            "signature": B64.encode(&signed.approval),
        }]}}),
    )
    .await["approveActs"]
        .clone()
}

async fn withdraw(rig: &WireRig, who: &Author, ids: &[Uuid]) -> Value {
    rig.gql(
        Some(&who.token),
        WITHDRAW,
        json!({ "input": { "stagedWriteIds": ids }}),
    )
    .await["withdrawActs"]
        .clone()
}

/// A withdrawal that must take every named write.
async fn withdraw_all(rig: &WireRig, who: &Author, ids: &[Uuid]) {
    let payload = withdraw(rig, who, ids).await;
    no_errors(&payload);
    let writes = payload["stagedWrites"].as_array().expect("writes");
    assert_eq!(writes.iter().map(id_of).collect::<Vec<_>>(), ids);
    for write in writes {
        assert_eq!(write["state"], "EXPIRED", "{payload}");
        assert!(write["withdrawnAt"].is_string(), "{payload}");
    }
}

/// The refusals of a withdrawal that must take nothing: each code with
/// its place in the list.
async fn refusals(rig: &WireRig, who: &Author, ids: &[Uuid]) -> Vec<(String, String)> {
    let payload = withdraw(rig, who, ids).await;
    assert!(payload["stagedWrites"].is_null(), "{payload}");
    payload["userErrors"]
        .as_array()
        .expect("errors")
        .iter()
        .map(|e| {
            assert_eq!(e["field"][0], "stagedWriteIds", "{payload}");
            (
                e["code"].as_str().expect("code").to_string(),
                e["field"][1].as_str().expect("index").to_string(),
            )
        })
        .collect()
}

fn at(code: &str, index: usize) -> (String, String) {
    (code.to_string(), index.to_string())
}

/// What the author's own poll reads of one write.
async fn read(rig: &WireRig, who: &Author, id: Uuid) -> (String, bool) {
    let data = rig
        .gql(
            Some(&who.token),
            "query($id: UUID!) { stagedWrite(id: $id) { state withdrawnAt } }",
            json!({ "id": id }),
        )
        .await;
    (
        data["stagedWrite"]["state"]
            .as_str()
            .unwrap_or_else(|| panic!("no state: {data}"))
            .to_string(),
        data["stagedWrite"]["withdrawnAt"].is_string(),
    )
}

fn untouched(state: &str) -> (String, bool) {
    (state.to_string(), false)
}

fn as_withdrawn() -> (String, bool) {
    ("EXPIRED".to_string(), true)
}

/// The stance shown on a post and what walking it back would cost.
async fn standing(rig: &WireRig, who: &Author, post: &str) -> (f64, i64) {
    let data = rig
        .gql(
            Some(&who.token),
            "query($id: UUID!) { post(id: $id) { viewerStance { pDirected severanceCost } } }",
            json!({ "id": post }),
        )
        .await;
    let bundle = &data["post"]["viewerStance"];
    (
        bundle["pDirected"].as_f64().expect("valence"),
        bundle["severanceCost"].as_i64().expect("cost"),
    )
}

/// An unsigned and a sealed opinion are withdrawn in one call. The sealed
/// one had counted toward what a walk-back must net; from the answer on it
/// does not, a new walk-back nets the landed opinion alone and declares
/// neither, and the shown stance never moved.
///
/// A withdrawn opinion stops counting at once, and the shown stance does not move.
/// ´claim:withdrawal:a-withdrawn-opinion-stops-counting´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawn_opinion_stops_counting(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let who = author(&rig, "author").await;
    let post = landed_post(&rig, &who).await;
    let landed = prepare_stance(&rig, &who, &post, 0.4).await;
    rig.sign_prepared(&who.token, &who.key, &json!([landed]))
        .await;
    rig.close_and_ingest().await;
    let unsigned = prepare_stance(&rig, &who, &post, 0.9).await;
    let sealed = prepare_stance(&rig, &who, &post, 0.9).await;
    let sealed = pre_sign(&rig, &who, &sealed).await;
    assert_eq!(standing(&rig, &who, &post).await, (0.4, 2), "⌈1.3⌉ to net");

    withdraw_all(&rig, &who, &[id_of(&unsigned), sealed.id]).await;

    assert_eq!(standing(&rig, &who, &post).await, (0.4, 1));
    let counters = prepare_severance(&rig, &who, &post).await;
    assert_eq!(counters.as_array().expect("writes").len(), 1);
    let counter = proposal_of(&counters[0]);
    assert_eq!(counter.body.p_d, -0.4);
    assert!(counter.deps.is_empty(), "tied to no withdrawn opinion");
    for id in [id_of(&unsigned), sealed.id] {
        assert_eq!(read(&rig, &who, id).await, as_withdrawn());
    }
}

/// A sealed walk-back counts as done, so a second one has nothing to net;
/// withdrawn, it stands in no new one's way.
///
/// A withdrawn walk-back can be ordered again at once.
/// ´claim:withdrawal:a-withdrawn-walk-back-can-be-ordered-again´
#[sqlx::test(migrations = "../../migrations")]
async fn a_withdrawn_walk_back_can_be_ordered_again(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let who = author(&rig, "author").await;
    let post = landed_post(&rig, &who).await;
    let landed = prepare_stance(&rig, &who, &post, 0.4).await;
    rig.sign_prepared(&who.token, &who.key, &json!([landed]))
        .await;
    rig.close_and_ingest().await;
    let counter = prepare_severance(&rig, &who, &post).await[0].clone();
    let counter = pre_sign(&rig, &who, &counter).await;
    assert_eq!(standing(&rig, &who, &post).await, (0.4, 0));

    withdraw_all(&rig, &who, &[counter.id]).await;

    assert_eq!(standing(&rig, &who, &post).await, (0.4, 1));
    let again = prepare_severance(&rig, &who, &post).await;
    rig.sign_prepared(&who.token, &who.key, &again).await;
    rig.close_and_ingest().await;
    assert_eq!(standing(&rig, &who, &post).await, (0.0, 0));
}

/// The stand-in behind a count of what reaches it. Its seal may withdraw
/// the write being sealed before it answers.
struct Watched {
    inner: StandInBoundary,
    calls: AtomicUsize,
    withdraws: Option<(PgPool, Uuid, Uuid)>,
}

impl Watched {
    fn new(rig: &WireRig, withdraws: Option<(PgPool, Uuid, Uuid)>) -> Self {
        Self {
            inner: StandInBoundary(rig.standin.clone()),
            calls: AtomicUsize::new(0),
            withdraws,
        }
    }
}

impl L1Boundary for Watched {
    async fn seal(&self, submission: Submission) -> Result<SealedAct, BoundaryError> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        if let Some((pool, actor, id)) = &self.withdraws {
            let answer = staged::withdraw(pool, *actor, &[*id]).await;
            assert!(matches!(answer, Ok(Withdrawal::Withdrawn(_))));
        }
        self.inner.seal(submission).await
    }

    async fn approve(&self, witness: ApprovalWitness) -> Result<(), BoundaryError> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        self.inner.approve(witness).await
    }

    async fn epochs_since(&self, after: i64) -> Result<Vec<EpochPackage>, BoundaryError> {
        self.inner.epochs_since(after).await
    }

    async fn balance(&self, address: &str) -> Result<AccountBalance, BoundaryError> {
        self.inner.balance(address).await
    }

    async fn host_public_key(&self) -> Result<Vec<u8>, BoundaryError> {
        self.inner.host_public_key().await
    }

    async fn current_theta(&self) -> Result<Micro, BoundaryError> {
        self.inner.current_theta().await
    }

    async fn max_payload_bytes(&self) -> Result<usize, BoundaryError> {
        self.inner.max_payload_bytes().await
    }

    async fn request_admission_burn(
        &self,
        address: &str,
        amount_micro: i64,
        key: Uuid,
    ) -> Result<BurnTicket, BoundaryError> {
        self.inner
            .request_admission_burn(address, amount_micro, key)
            .await
    }

    async fn burn_settlement(&self, ticket: &BurnTicket) -> Result<BurnSettlement, BoundaryError> {
        self.inner.burn_settlement(ticket).await
    }

    async fn drop_carriage(&self, act_ids: &[String]) -> Result<u64, BoundaryError> {
        self.inner.drop_carriage(act_ids).await
    }
}

fn is_expired<T>(answer: Result<T, RelayError>) -> bool {
    matches!(
        answer,
        Err(RelayError::Staged(StagedError::WrongState { actual, .. })) if actual == "expired"
    )
}

/// After the yes, a device that still holds the material sends it: the
/// pre-commitment of the unsigned write, and both legs of the sealed one.
/// Each is refused as expired, and none reaches Layer 1.
///
/// After a withdrawal no signature and no approval of the write reaches Layer 1.
/// ´claim:withdrawal:no-later-leg-reaches-layer-one´
#[sqlx::test(migrations = "../../migrations")]
async fn no_later_leg_reaches_layer_one(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let who = author(&rig, "author").await;
    let post = landed_post(&rig, &who).await;
    let unsigned = prepare_stance(&rig, &who, &post, 0.4).await;
    let sealed = prepare_stance(&rig, &who, &post, 0.4).await;
    let sealed = pre_sign(&rig, &who, &sealed).await;
    withdraw_all(&rig, &who, &[id_of(&unsigned), sealed.id]).await;

    let late = PreSigned::sign(&who.key, proposal_of(&unsigned));
    for answer in [
        submit(&rig, &who, id_of(&unsigned), &late).await,
        submit(&rig, &who, sealed.id, &sealed.pre).await,
        approve(&rig, &who, &sealed).await,
    ] {
        assert!(answer["stagedWrites"].is_null(), "{answer}");
        assert_eq!(answer["userErrors"][0]["code"], "STAGED_WRITE_EXPIRED");
    }

    let host = Watched::new(&rig, None);
    for (id, pre) in [(id_of(&unsigned), &late), (sealed.id, &sealed.pre)] {
        assert!(is_expired(
            api::relay::submit_pre_signed(&host, &rig.pool, id, PreSignedParts::from(pre)).await
        ));
    }
    assert!(is_expired(
        api::relay::submit_approval(&host, &rig.pool, sealed.id, sealed.approval.clone()).await
    ));
    assert_eq!(host.calls.load(Ordering::SeqCst), 0, "nothing was asked");
}

/// The late leg of a withdrawn write is told what happened, and is not
/// advised to make the act again: the author took it back. Both legs say
/// so, in the words of the one answer.
///
/// A late leg of a withdrawn write is told that its author withdrew it.
/// ´claim:withdrawal:a-late-leg-is-told-of-the-withdrawal´
#[sqlx::test(migrations = "../../migrations")]
async fn a_late_leg_is_told_of_the_withdrawal(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let who = author(&rig, "author").await;
    let post = landed_post(&rig, &who).await;
    let unsigned = prepare_stance(&rig, &who, &post, 0.4).await;
    let sealed = prepare_stance(&rig, &who, &post, 0.4).await;
    let sealed = pre_sign(&rig, &who, &sealed).await;
    withdraw_all(&rig, &who, &[id_of(&unsigned), sealed.id]).await;

    let late = PreSigned::sign(&who.key, proposal_of(&unsigned));
    for (answer, list) in [
        (
            submit(&rig, &who, id_of(&unsigned), &late).await,
            "proposals",
        ),
        (approve(&rig, &who, &sealed).await, "approvals"),
    ] {
        assert_eq!(
            answer["userErrors"],
            json!([{
                "code": "STAGED_WRITE_EXPIRED",
                "message": "the author withdrew the staged write",
                "field": [list, "0"],
            }])
        );
    }
}

/// The other end of the same code: a write that expired without its author
/// is still answered as collected, with the advice to prepare it again.
///
/// A late leg of a collected write is told to prepare it again.
/// ´claim:withdrawal:a-late-leg-of-a-collected-write-re-prepares´
#[sqlx::test(migrations = "../../migrations")]
async fn a_late_leg_of_a_collected_write_re_prepares(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let who = author(&rig, "author").await;
    let post = landed_post(&rig, &who).await;
    let write = prepare_stance(&rig, &who, &post, 0.4).await;
    staged::expire_one(&rig.pool, id_of(&write), 1)
        .await
        .expect("expires");

    let late = PreSigned::sign(&who.key, proposal_of(&write));
    let answer = submit(&rig, &who, id_of(&write), &late).await;
    assert_eq!(
        answer["userErrors"],
        json!([{
            "code": "STAGED_WRITE_EXPIRED",
            "message": "the staged write was garbage-collected unlanded; re-prepare",
            "field": ["proposals", "0"],
        }])
    );
}

/// The withdrawal commits while the host is sealing: the seal's answer
/// finds the write withdrawn and is not stored, so there is no act to
/// approve.
///
/// A write withdrawn while its seal is in flight stays withdrawn, and the seal is not stored.
/// ´claim:withdrawal:a-seal-in-flight-does-not-bring-a-write-back´
#[sqlx::test(migrations = "../../migrations")]
async fn a_seal_in_flight_does_not_bring_a_write_back(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let who = author(&rig, "author").await;
    let post = landed_post(&rig, &who).await;
    let write = prepare_stance(&rig, &who, &post, 0.4).await;
    let id = id_of(&write);
    let pre = PreSigned::sign(&who.key, proposal_of(&write));

    let host = Watched::new(&rig, Some((rig.pool.clone(), who.id, id)));
    let answer =
        api::relay::submit_pre_signed(&host, &rig.pool, id, PreSignedParts::from(&pre)).await;

    assert_eq!(host.calls.load(Ordering::SeqCst), 1);
    assert!(is_expired(answer));
    assert_eq!(read(&rig, &who, id).await, as_withdrawn());
    let write = staged::load(&rig.pool, id).await.expect("loads");
    assert!(write.sealed.is_none(), "the seal is not stored");
}

/// Two opinions, one approved: the call is refused at that one's place, as
/// an outcome not known, never as a code that says the act is dead. The
/// other keeps its state and is still approved after it; both land, and a
/// landed write is refused in its turn.
///
/// One sent approval refuses the whole withdrawal, and the other write goes on.
/// ´claim:withdrawal:one-sent-approval-refuses-the-whole-call´
#[sqlx::test(migrations = "../../migrations")]
async fn one_sent_approval_refuses_the_whole_call(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let who = author(&rig, "author").await;
    let post = landed_post(&rig, &who).await;
    let free = prepare_stance(&rig, &who, &post, 0.1).await;
    let free = pre_sign(&rig, &who, &free).await;
    let sent = prepare_stance(&rig, &who, &post, 0.2).await;
    let sent = pre_sign(&rig, &who, &sent).await;
    no_errors(&approve(&rig, &who, &sent).await);

    let ids = [free.id, sent.id];
    assert_eq!(
        refusals(&rig, &who, &ids).await,
        [at("APPROVAL_OUTCOME_UNKNOWN", 1)]
    );
    assert_eq!(
        read(&rig, &who, free.id).await,
        untouched("AWAITING_APPROVAL")
    );
    assert_eq!(read(&rig, &who, sent.id).await, untouched("RELAYING"));

    no_errors(&approve(&rig, &who, &free).await);
    rig.close_and_ingest().await;
    assert_eq!(
        refusals(&rig, &who, &ids).await,
        [at("BAD_INPUT", 0), at("BAD_INPUT", 1)]
    );
    for id in ids {
        assert_eq!(read(&rig, &who, id).await, untouched("LANDED"));
    }
}

/// Another author's write and an id nobody staged get one answer, message
/// included, and the foreign write and the caller's own beside it stay.
///
/// A foreign write and an unknown one are refused with one answer.
/// ´claim:withdrawal:a-foreign-write-reads-as-unknown´
#[sqlx::test(migrations = "../../migrations")]
async fn a_foreign_write_reads_as_unknown(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let who = author(&rig, "author").await;
    let other = author(&rig, "other").await;
    let post = landed_post(&rig, &who).await;
    let own = id_of(&prepare_stance(&rig, &who, &post, 0.4).await);
    let foreign = id_of(&prepare_stance(&rig, &other, &post, 0.4).await);

    let payload = withdraw(&rig, &who, &[own, foreign, Uuid::new_v4()]).await;
    assert!(payload["stagedWrites"].is_null(), "{payload}");
    let errors = payload["userErrors"].as_array().expect("errors");
    assert_eq!(errors.len(), 2, "{payload}");
    for error in errors {
        assert_eq!(error["code"], "NOT_FOUND");
        assert_eq!(error["message"], errors[0]["message"]);
    }
    assert_eq!(read(&rig, &who, own).await, untouched("AWAITING_PRE_SIGN"));
    assert_eq!(
        read(&rig, &other, foreign).await,
        untouched("AWAITING_PRE_SIGN")
    );
}

/// A post and a comment's edit are not withdrawn: they stay as they were,
/// signed or not, and can still be sent.
///
/// A post and an edit cannot be withdrawn.
/// ´claim:withdrawal:authored-content-cannot-be-withdrawn´
#[sqlx::test(migrations = "../../migrations")]
async fn authored_content_cannot_be_withdrawn(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let who = author(&rig, "author").await;
    let post = landed_post(&rig, &who).await;
    let comment = prepare(
        &rig,
        &who,
        PREPARE_COMMENT,
        json!({
            "target": post,
            "content": "a reply",
            "license": { "attribution": 0.0, "provenance": 0.0 },
            "pDirected": 0.1,
            "pInterest": 0.1,
        }),
    )
    .await;
    rig.sign_prepared(&who.token, &who.key, &comment["writes"])
        .await;
    rig.close_and_ingest().await;
    let edit = prepare(
        &rig,
        &who,
        PREPARE_COMMENT_EDIT,
        json!({ "id": comment["node"], "content": "a better reply" }),
    )
    .await;
    let edit = pre_sign(&rig, &who, &edit["writes"][0]).await;
    let new_post = prepare(
        &rig,
        &who,
        PREPARE_POST,
        json!({
            "content": "another body",
            "license": { "attribution": 0.0, "provenance": 0.0 },
            "pDirected": 0.1,
        }),
    )
    .await;
    let new_post = id_of(&new_post["writes"][0]);

    assert_eq!(
        refusals(&rig, &who, &[edit.id, new_post]).await,
        [at("BAD_INPUT", 0), at("BAD_INPUT", 1)]
    );
    assert_eq!(
        read(&rig, &who, edit.id).await,
        untouched("AWAITING_APPROVAL")
    );
    assert_eq!(
        read(&rig, &who, new_post).await,
        untouched("AWAITING_PRE_SIGN")
    );
    no_errors(&approve(&rig, &who, &edit).await);
}

/// A frozen account's withdrawal is refused like its every other write,
/// and its staged opinion stays. Unfrozen, the same call goes through, and
/// a repeat of it says the write is over.
///
/// A frozen account withdraws nothing, and a repeated withdrawal is refused as expired.
/// ´claim:withdrawal:a-frozen-account-withdraws-nothing´
#[sqlx::test(migrations = "../../migrations")]
async fn a_frozen_account_withdraws_nothing(pool: PgPool) {
    let rig = WireRig::unlimited(pool);
    let who = author(&rig, "author").await;
    let post = landed_post(&rig, &who).await;
    let id = id_of(&prepare_stance(&rig, &who, &post, 0.4).await);

    freeze::apply(&rig.pool, who.id, Act::Freeze)
        .await
        .expect("freezes");
    let answer = rig
        .gql_raw(
            Some(&who.token),
            WITHDRAW,
            json!({ "input": { "stagedWriteIds": [id] }}),
        )
        .await;
    assert_eq!(error_codes(&answer), ["ACCOUNT_FROZEN"], "{answer}");
    assert_eq!(read(&rig, &who, id).await, untouched("AWAITING_PRE_SIGN"));

    freeze::apply(&rig.pool, who.id, Act::Unfreeze)
        .await
        .expect("unfreezes");
    withdraw_all(&rig, &who, &[id]).await;
    assert_eq!(
        refusals(&rig, &who, &[id]).await,
        [at("STAGED_WRITE_EXPIRED", 0)]
    );
}

/// The list is held to the longest batch one prepare can stage, like the
/// two signing legs' lists: past it the call is refused at the list, before
/// any write is read.
///
/// A withdrawal list longer than one prepare's longest batch is refused whole.
/// ´claim:withdrawal:the-list-is-bounded-by-the-longest-batch´
#[sqlx::test(migrations = "../../migrations")]
async fn the_list_is_bounded_by_the_longest_batch(pool: PgPool) {
    let mut limits = RateLimitConfig::unlimited();
    limits.signing.any.limit = 3;
    let rig = WireRig::new(pool, limits);
    let who = author(&rig, "author").await;
    let ids: Vec<Uuid> = (0..4).map(|_| Uuid::new_v4()).collect();

    let payload = withdraw(&rig, &who, &ids).await;
    assert_eq!(payload["userErrors"][0]["code"], "BAD_INPUT", "{payload}");
    assert_eq!(payload["userErrors"][0]["field"], json!(["stagedWriteIds"]));
    assert_eq!(
        refusals(&rig, &who, &ids[..3]).await,
        [at("NOT_FOUND", 0), at("NOT_FOUND", 1), at("NOT_FOUND", 2)]
    );
}
