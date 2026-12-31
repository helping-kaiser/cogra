"use client";

// WHAT A STANCE'S `Didn't sign` ROW DOES ON THE PAGE (DidntSign.md:33-37).
// `stance-row.ts` writes the rows of an opinion, a walk-back and a vouch; this
// is their Retry and their landing:
//
// - ITS RETRY (`stanceFeeder`), for a row whose act staged nothing: the same
//   act signed afresh from what the row kept, its writes written to the row
//   before the first signature. A row whose act had staged is asked again by
//   the page itself, never signed afresh.
// - NEVER WITHOUT ITS DIALOG (DidntSign.md:59; SeveranceConfirm.md;
//   EmptySignConfirm.md): where the pick lands is read first, and one that
//   would now walk everything back, or say nothing, signs only if that very
//   dialog was confirmed for it.
// - AN APPROVAL IS NEVER SENT TWICE (ApprovePad.md:37): the server stages the
//   vouch as it takes the approval, so a vouch toward the applicant's node, in
//   any state, says the approval was taken. One the server refuses leaves the
//   row without a Retry (:53).
// - ITS LANDING says what the act's own does: where the reader now stands.
//
// Mounted inside the stance provider, whose commit it signs with.

import { useEffect } from "react";
import { useApolloClient } from "@apollo/client/react";

import type { Outcome } from "@/lib/api/outcome";
import { fetchStagedWrite, type StagedWriteView } from "@/lib/api/writes-api";
import { fromBase64 } from "@/lib/crypto/bytes";
import type { Proposal } from "@/lib/crypto/handshake";
import { decodeProposal } from "@/lib/crypto/wire";
import {
  registerDidntSignFeeder,
  registerDidntSignKind,
  type DidntSignFeeder,
  type DidntSignKindHooks,
  type FreshSigningAnswer,
} from "@/lib/didnt-sign/retry";
import { updateDidntSignRow, writeFateOf } from "@/lib/didnt-sign/rows";
import { createApprovalStanceData } from "@/lib/invites/approval-stance-data";
import { forgetLandedApproval } from "@/lib/invites/landed-approvals";
import { reportFault } from "@/lib/report-fault";
import { settledAs } from "@/lib/session/as-owner";
import { useAuthGuard } from "@/lib/session/runtime";
import { tokenStore } from "@/lib/session/token-store";
import {
  checkIntent,
  expectation,
  severance,
  stanceFamilyOf,
  stanceRecord,
  type Expectation,
} from "@/lib/signing/intent";
import { useWriteSigner } from "@/lib/signing/provider";
import { signedLine } from "@/lib/ui/stance-readout";
import { dropSignedPicks } from "./kept-picks";
import type { StancePair } from "./model";
import { useStanceData } from "./provider";
import { markSettling } from "./settling";
import { announceStanceSigned } from "./signed-events";
import { noteLandedFromRow } from "./stance-attempts";
import type { StanceActProgress, StanceBundle, StanceCommit, StanceData } from "./stance-data";
import {
  registerStanceFateReader,
  STANCE_ROW_FEEDER,
  STANCE_ROW_VERSION,
  stanceKeptOf,
  type StanceRowKept,
} from "./stance-row";

export type StanceFeederDeps = {
  /** The account active in this tab now; a row of another account is never signed. */
  activeAccount(): string | null;
  /** Whether the tab's session, once settled, is still `account`'s. */
  settled(account: string): Promise<boolean>;
  readonly data: Pick<StanceData, "project" | "commit" | "sever">;
  /** Approves `application` with `pick` and signs the vouch it stages. */
  approve(
    application: { readonly id: string; readonly graphId: string },
    pick: StancePair,
    progress: StanceActProgress,
  ): Promise<Outcome<StanceCommit>>;
};

/** What the signer checked the act's writes against, rebuilt from the row. */
function expectationOf(kept: StanceRowKept, node: string): Expectation {
  return kept.act.act === "walkBack"
    ? expectation(
        [],
        [
          severance(node, {
            rawPDirected: kept.act.rawSum.pDirected,
            rawPInterest: kept.act.rawSum.pInterest,
            cost: kept.act.cost,
          }),
        ],
      )
    : expectation([stanceRecord(node, kept.act.pick.pDirected, kept.act.pick.pInterest)]);
}

function proposalOf(write: StagedWriteView): Proposal | null {
  try {
    return decodeProposal(fromBase64(write.canonicalProposal));
  } catch {
    return null;
  }
}

/** Whether the writes are exactly the act, as the signer checks a batch. */
function proposes(writes: readonly StagedWriteView[], expected: Expectation): boolean {
  const proposals = writes.map(proposalOf);
  if (proposals.length === 0 || !proposals.every((proposal) => proposal !== null)) return false;
  try {
    checkIntent(expected, proposals[0].body.author, proposals);
    return true;
  } catch {
    return false;
  }
}

/** The standing a walk-back was confirmed over, as the seam checks it. */
function shownOf(rawSum: StancePair, cost: number): StanceBundle {
  return { current: rawSum, rawSum, records: cost, inert: false, severed: false, severance: { records: cost } };
}

export function stanceFeeder(deps: StanceFeederDeps): DidntSignFeeder {
  return {
    feeder: STANCE_ROW_FEEDER,
    version: STANCE_ROW_VERSION,

    firstTry(write, row) {
      const kept = stanceKeptOf(row);
      if (kept === null || kept.node === null) return false;
      // ONE APPROVAL PER APPLICATION: its vouch counts in every state. An
      // opinion of the same pair may be an earlier act of the reader's, and
      // this row staged nothing it could have signed: only one still open is
      // read as its own.
      if (kept.act.act !== "vouch" && (write.state === "RELAYING" || write.state === "LANDED")) return false;
      if (kept.act.act !== "walkBack") return proposes([write], expectationOf(kept, kept.node));
      // A walk-back's records are only its own as one batch (`rebuild`).
      const body = proposalOf(write)?.body;
      return (
        body !== undefined &&
        body.family === stanceFamilyOf(kept.node) &&
        body.middle === null &&
        body.target.toString() === kept.node
      );
    },

    rebuild(writes, row) {
      const kept = stanceKeptOf(row);
      if (kept === null || kept.node === null) return null;
      const expected = expectationOf(kept, kept.node);
      return proposes(writes, expected) ? expected : null;
    },

    async signAfresh(row, { account, staged }): Promise<FreshSigningAnswer> {
      const kept = stanceKeptOf(row);
      const mine = () => deps.activeAccount() === account;
      // The row's own account only, the one active in this tab (SignOutConfirm.md:43).
      if (kept === null || !mine() || !(await deps.settled(account)) || !mine()) return "failedAgain";
      const { target, act, node } = kept;
      let vouchStaged = false;
      const progress: StanceActProgress = {
        named: () => {},
        staged: (writeIds, expected) => {
          vouchStaged = true;
          return staged(writeIds, expected);
        },
        answered: () => {},
      };

      let signing: Promise<Outcome<StanceCommit>>;
      if (act.act === "vouch") {
        if (act.applicationId === null || node === null) return "failedAgain";
        signing = deps.approve({ id: act.applicationId, graphId: node }, act.pick, progress);
      } else if (act.act === "walkBack") {
        signing = deps.data.sever(target, shownOf(act.rawSum, act.cost), { progress, fromRow: true });
      } else {
        const landed = await deps.data.project(target, act.pick);
        if (landed.kind !== "success") return "failedAgain";
        const { severed, standing } = landed.value;
        const owes = !severed ? "none" : standing.records === 0 || standing.severed ? "empty" : "walkBack";
        if (owes !== act.asked || !mine()) return "failedAgain";
        signing = deps.data.commit(target, act.pick, { progress, fromRow: true });
      }
      const outcome = await signing.catch((cause: unknown): Outcome<StanceCommit> => {
        reportFault("a stance row's fresh signing", cause);
        return { kind: "failed", cause };
      });
      if (outcome.kind === "success") return "taken";
      // No answer: the page asks the staged writes' fates (DidntSign.md:61).
      if (outcome.kind !== "refused") return "unanswered";
      if (outcome.errors.some((error) => error.code === "APPROVAL_OUTCOME_UNKNOWN")) return "noWordBack";
      const writeRule = outcome.errors.some((error) => error.code === "WRITE_RULE_FAILED");
      if (act.act === "vouch" && !vouchStaged && !writeRule) {
        await updateDidntSignRow(account, row.id, { state: "failedAgain", retry: { kind: "none" } });
        return "waiting";
      }
      return "failedAgain";
    },
  };
}

/** What an opinion's, a walk-back's and a vouch's landing are, on the page. */
export function stanceKindHooks(deps: {
  activeAccount(): string | null;
  readonly data: Pick<StanceData, "bundle">;
}): DidntSignKindHooks {
  return {
    keepsPayload: true,

    async snackbar(row, account) {
      const kept = stanceKeptOf(row);
      if (kept === null) return null;
      const { act, label, target } = kept;
      if (act.act === "vouch") return signedLine(act.pick, 1, false, label);
      if (act.act === "walkBack") return signedLine({ pDirected: 0, pInterest: 0 }, 1, true, label);
      // The standing is the active account's: another's is never said as this one's.
      const theirs = () => account === undefined || deps.activeAccount() === account;
      if (!theirs()) return null;
      const read = await deps.data.bundle(target, { fresh: true }).catch(() => null);
      if (!theirs()) return null;
      // Unread, it claims no opinion (PadFailed.md:75).
      return read !== null && read.kind === "success"
        ? signedLine(read.value.current, 1, read.value.severed, label)
        : "Signed, still settling.";
    },

    landed(row, account) {
      const kept = stanceKeptOf(row);
      // The pad's own memory of these writes is spent: the reader's next Set
      // of the same pick is a new act, never this one asked again.
      if (row.retry.kind === "staged") noteLandedFromRow(row.retry.writeIds);
      if (kept === null) return;
      const { act, target } = kept;
      if (act.act === "vouch" && act.applicationId !== null) forgetLandedApproval(account, act.applicationId);
      if (deps.activeAccount() === account) {
        if (act.act !== "vouch") markSettling([target]);
        announceStanceSigned();
      }
      if (act.act !== "walkBack") {
        void dropSignedPicks(account, [{ target, pick: act.pick }], act.act === "vouch" ? "approval" : "opinion").catch(
          () => {},
        );
      }
    },
  };
}

export function StanceRowSync() {
  const data = useStanceData();
  const client = useApolloClient();
  const guard = useAuthGuard();
  const signer = useWriteSigner();

  useEffect(() => {
    const activeAccount = () => tokenStore.activeAccountId();
    const hooks = stanceKindHooks({ activeAccount, data });
    const undo = [
      registerDidntSignFeeder(
        stanceFeeder({
          activeAccount,
          settled: async (account) => (await settledAs(guard, account)) !== "gone",
          data,
          // The approval's own seam, so a vouch it staged here is asked again
          // and its approval never is.
          approve: (application, pick, progress) =>
            createApprovalStanceData({ client, guard, signer, base: data }, application).commit(
              { kind: "profile", id: application.id },
              pick,
              { progress },
            ),
        }),
      ),
      registerDidntSignKind("opinion", hooks),
      registerDidntSignKind("walkBack", hooks),
      registerDidntSignKind("vouch", hooks),
      registerStanceFateReader(async (id, owner) =>
        writeFateOf(await guard.run(() => fetchStagedWrite(client, id, owner))),
      ),
    ];
    return () => {
      for (const off of undo) off();
    };
  }, [data, client, guard, signer]);

  return null;
}
