// The client legs of the write path (api-spec.md "The write flow"),
// lifted into outcomes. Submit and approve send one element per call and
// unwrap the single result (Android parity); the host key is fetched
// once per client — it never rotates within a deployment.

import type { ApolloClient } from "@apollo/client";

import {
  ApproveActsDocument,
  HostPublicKeyDocument,
  PendingStagedWritesPageDocument,
  PrepareSeveranceDocument,
  PrepareStanceDocument,
  StagedWriteDocument,
  SubmitProposalsDocument,
  type RecordFamily,
  type StagedWriteState,
} from "@/__generated__/graphql";
import { failed, fetchOutcome, payloadOutcome, success, viewerField, type Outcome } from "./outcome";

/** The one staged-write shape the signer consumes, across operations. */
export type StagedWriteView = {
  id: string;
  state: StagedWriteState;
  family: RecordFamily;
  canonicalProposal: string;
  verifiedAct: string | null;
};

/**
 * A PreparePayload write, lifted into the signer's staged-write shape: a
 * fresh prepare is awaiting its pre-signature — unless it came back carried
 * with the author's application (`PreparedWrite.carried`), which the signer
 * checks and keeps for the landing rather than signs (carried.ts). Only the
 * post and stance prepares can carry, so only they select the flag.
 */
export function stagedFromPrepared(prepared: {
  id: string;
  family: RecordFamily;
  canonicalProposal: string;
  carried?: boolean;
}): StagedWriteView {
  return {
    id: prepared.id,
    family: prepared.family,
    canonicalProposal: prepared.canonicalProposal,
    state: prepared.carried === true ? "CARRIED" : "AWAITING_PRE_SIGN",
    verifiedAct: null,
  };
}

/** Projects any staged-write-shaped payload node down to the view. */
export function toView(fields: StagedWriteView): StagedWriteView {
  return {
    id: fields.id,
    state: fields.state,
    family: fields.family,
    canonicalProposal: fields.canonicalProposal,
    verifiedAct: fields.verifiedAct,
  };
}

const hostKeyCache = new WeakMap<ApolloClient, string>();

export async function hostPublicKey(client: ApolloClient): Promise<Outcome<string>> {
  const cached = hostKeyCache.get(client);
  if (cached !== undefined) return success(cached);
  const fetched = await fetchOutcome(() => client.query({ query: HostPublicKeyDocument }));
  if (fetched.kind !== "success") return fetched;
  hostKeyCache.set(client, fetched.value.hostPublicKey);
  return success(fetched.value.hostPublicKey);
}

function single(writes: readonly StagedWriteView[] | null): Outcome<StagedWriteView> {
  if (writes === null || writes.length !== 1) {
    return failed(new Error("expected exactly one staged write in the payload"));
  }
  return success(toView(writes[0]));
}

export async function submitProposal(
  client: ApolloClient,
  stagedWriteId: string,
  signature: string,
): Promise<Outcome<StagedWriteView>> {
  const outcome = await payloadOutcome(
    () =>
      client.mutate({
        mutation: SubmitProposalsDocument,
        variables: { input: { proposals: [{ stagedWriteId, signature }] } },
      }),
    (data) => data.submitProposals.userErrors,
    (data) => data.submitProposals.stagedWrites,
  );
  if (outcome.kind !== "success") return outcome;
  return single(outcome.value);
}

export async function approveAct(
  client: ApolloClient,
  stagedWriteId: string,
  signature: string,
): Promise<Outcome<StagedWriteView>> {
  const outcome = await payloadOutcome(
    () =>
      client.mutate({
        mutation: ApproveActsDocument,
        variables: { input: { approvals: [{ stagedWriteId, signature }] } },
      }),
    (data) => data.approveActs.userErrors,
    (data) => data.approveActs.stagedWrites,
  );
  if (outcome.kind !== "success") return outcome;
  return single(outcome.value);
}

/**
 * Names the node a stance gesture reaches: a minted node by id, or a
 * topic by its canonical name — a Type is anchored vacuously and its
 * id derives one-way from the name, so a topic nobody has tagged yet
 * has no id to look up (`PrepareStanceInput`/`PrepareSeveranceInput`,
 * "Exactly one of `target` and `topicName`").
 */
export type StanceSelector = { readonly target: string } | { readonly topicName: string };

function stanceInputOf(selector: StanceSelector): { target?: string; topicName?: string } {
  return "target" in selector ? { target: selector.target } : { topicName: selector.topicName };
}

/**
 * Prepares the viewer's stance toward a target — toward a Profile this
 * is the reciprocation gesture completing the CoGra-join mutual pair;
 * toward a topic (`topicName`) this is the follow gesture (D9, api-spec.md
 * "The generic stance"). Returns the staged writes for the device to sign.
 */
export async function prepareStance(
  client: ApolloClient,
  selector: StanceSelector,
  pDirected: number,
  pInterest: number,
): Promise<Outcome<readonly StagedWriteView[]>> {
  const outcome = await payloadOutcome(
    () =>
      client.mutate({
        mutation: PrepareStanceDocument,
        variables: { input: { ...stanceInputOf(selector), pDirected, pInterest } },
      }),
    (data) => data.prepareStance.userErrors,
    (data) => data.prepareStance.writes,
  );
  if (outcome.kind !== "success") return outcome;
  return success(outcome.value.map(stagedFromPrepared));
}

/**
 * Prepares severance toward a target: the counter-records that net the
 * viewer's bundle to `(0, 0)`, each its own priced act, so the batch
 * length is the gesture's cost (api-spec.md "The generic stance").
 * Refused when the bundle already nets there. Toward a topic
 * (`topicName`) this is the unfollow gesture (D9).
 */
export async function prepareSeverance(
  client: ApolloClient,
  selector: StanceSelector,
): Promise<Outcome<readonly StagedWriteView[]>> {
  const outcome = await payloadOutcome(
    () =>
      client.mutate({
        mutation: PrepareSeveranceDocument,
        variables: { input: stanceInputOf(selector) },
      }),
    (data) => data.prepareSeverance.userErrors,
    (data) => data.prepareSeverance.writes,
  );
  if (outcome.kind !== "success") return outcome;
  return success(outcome.value.map(stagedFromPrepared));
}

/** null: the id names no staged write of this session's actor (or it is long gone). */
export async function fetchStagedWrite(
  client: ApolloClient,
  id: string,
): Promise<Outcome<StagedWriteView | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({ query: StagedWriteDocument, variables: { id }, fetchPolicy: "network-only" }),
  );
  if (fetched.kind !== "success") return fetched;
  return success(fetched.value.stagedWrite === null ? null : toView(fetched.value.stagedWrite));
}

/** How many pages the pending set may take before the read gives up (50 apiece). */
const PENDING_MAX_PAGES = 20;

/**
 * Every act of the viewer's still mid-handshake, across devices
 * (`User.stagedWrites`), read to its last page. A set longer than the read
 * takes is no answer: a caller deciding that nothing is staged must never
 * decide it from part of the set.
 */
export async function fetchPendingStagedWrites(client: ApolloClient): Promise<Outcome<StagedWriteView[]>> {
  const writes: StagedWriteView[] = [];
  let after: string | null = null;
  for (let page = 0; page < PENDING_MAX_PAGES; page += 1) {
    const fetched = await viewerField(
      () =>
        client.query({
          query: PendingStagedWritesPageDocument,
          variables: { after },
          fetchPolicy: "network-only",
        }),
      (data) => data.me?.stagedWrites,
    );
    if (fetched.kind !== "success") return fetched;
    writes.push(...fetched.value.edges.map((edge) => toView(edge.node)));
    if (!fetched.value.pageInfo.hasNextPage) return success(writes);
    after = fetched.value.pageInfo.endCursor ?? null;
    if (after === null) break;
  }
  return failed(new Error("the pending staged writes were not read to their end"));
}
