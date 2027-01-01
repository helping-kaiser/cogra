// The client legs of the write path (api-spec.md "The write flow"),
// lifted into outcomes. Submit and approve send one element per call and
// unwrap the single result (Android parity); the host key is fetched
// once per client — it never rotates within a deployment.

import type { ApolloClient } from "@apollo/client";

import {
  ApproveActsDocument,
  HostPublicKeyDocument,
  ViewerStagedWritesPageDocument,
  PrepareSeveranceDocument,
  PrepareStanceDocument,
  StagedWriteDocument,
  SubmitProposalsDocument,
  WithdrawActsDocument,
  type RecordFamily,
  type StagedWriteState,
} from "@/__generated__/graphql";
import { ASKED_AS_ACCOUNT } from "@/lib/apollo-link";
import { failed, fetchOutcome, payloadOutcome, success, viewerField, type Outcome } from "./outcome";
import { readToEnd } from "./pagination";

/** The one staged-write shape the signer consumes, across operations. */
export type StagedWriteView = {
  id: string;
  state: StagedWriteState;
  family: RecordFamily;
  canonicalProposal: string;
  verifiedAct: string | null;
  /** Set where the write is EXPIRED because its author withdrew it; only `fetchStagedWrite` asks. */
  withdrawn?: true;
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

/**
 * How an account's own writes are asked after: as `owner`, or as the account
 * standing now. One that names its owner shares no request already out (Apollo
 * joins reads by their query alone, whoever they were sent as).
 */
const askedAs = (owner: string | undefined) =>
  owner === undefined
    ? { [ASKED_AS_ACCOUNT]: true }
    : { [ASKED_AS_ACCOUNT]: owner, queryDeduplication: false };

/**
 * null: the id names no staged write of this session's actor (or it is long
 * gone). Asked as `owner`, or as the account standing now, and never as nobody.
 */
export async function fetchStagedWrite(
  client: ApolloClient,
  id: string,
  owner?: string,
): Promise<Outcome<StagedWriteView | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: StagedWriteDocument,
      variables: { id },
      fetchPolicy: "network-only",
      context: askedAs(owner),
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const write = fetched.value.stagedWrite;
  if (write === null) return success(null);
  const view = toView(write);
  if (typeof write.withdrawnAt === "string") view.withdrawn = true;
  return success(view);
}

/**
 * Takes back `owner`'s own staged opinions, walk-backs and vouches while no
 * approval of them was sent (api-spec.md `withdrawActs`): every named write, or
 * none. A refusal names each write that stands in the way by its place in
 * `ids`. Sent as `owner` or not at all.
 */
export async function withdrawActs(
  client: ApolloClient,
  ids: readonly string[],
  owner: string,
): Promise<Outcome<unknown>> {
  return payloadOutcome(
    () =>
      client.mutate({
        mutation: WithdrawActsDocument,
        variables: { input: { stagedWriteIds: [...ids] } },
        context: askedAs(owner),
      }),
    (data) => data.withdrawActs.userErrors,
    (data) => data.withdrawActs.stagedWrites,
  );
}

/** How many pages the set may take before the read gives up (50 apiece). */
const VIEWER_WRITES_MAX_PAGES = 20;

/** The viewer's staged writes page by page, newest first, asked as `owner`. */
const viewerStagedWritesPage = (client: ApolloClient, owner: string | undefined) => (after: string | null) =>
  viewerField(
    () =>
      client.query({
        query: ViewerStagedWritesPageDocument,
        variables: { after },
        fetchPolicy: "network-only",
        context: askedAs(owner),
      }),
    (data) => data.me?.stagedWrites,
  );

/**
 * The viewer's staged writes in every state, across devices
 * (`User.stagedWrites`), read to its last page. A set longer than the read
 * takes is no answer: a caller deciding that nothing is staged must never
 * decide it from part of the set. Asked as `owner`, as `fetchStagedWrite` is.
 */
export async function fetchViewerStagedWrites(client: ApolloClient, owner?: string): Promise<Outcome<StagedWriteView[]>> {
  const read = await readToEnd(viewerStagedWritesPage(client, owner), VIEWER_WRITES_MAX_PAGES);
  if (read.kind !== "success") return read;
  return success(read.value.map((edge) => toView(edge.node)));
}

/**
 * The same set, read no further than the page that holds `id`: every write
 * staged after that one is newer and stands before it. Without it in the set,
 * read to the last page.
 */
export async function fetchViewerStagedWritesBackTo(
  client: ApolloClient,
  id: string,
  owner?: string,
): Promise<Outcome<StagedWriteView[]>> {
  const page = viewerStagedWritesPage(client, owner);
  const read = await readToEnd(async (after) => {
    const fetched = await page(after);
    return fetched.kind === "success" && fetched.value.edges.some((edge) => edge.node.id === id)
      ? success({ edges: fetched.value.edges, pageInfo: { hasNextPage: false } })
      : fetched;
  }, VIEWER_WRITES_MAX_PAGES);
  if (read.kind !== "success") return read;
  return success(read.value.map((edge) => toView(edge.node)));
}
