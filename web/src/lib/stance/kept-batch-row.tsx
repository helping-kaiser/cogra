"use client";

// THE KEPT BATCH'S `Didn't sign` FEEDER (W-DS4; DidntSign.md:13,
// KeptPicksSeal.md:65-67). `kept-batch.ts` writes the row when a closed batch
// does not go through; this is what the row does on the page:
//
// - ITS RETRY (`signAfresh`), for a row whose batch had staged nothing:
//   the whole batch signed again through the same commit the seal uses, its
//   writes written to the row before the first signature, so every later
//   Retry asks that same signing (`signAgain`). A row whose batch had staged
//   is asked again by the page itself, never signed afresh (seam 650 point 2).
// - ITS LANDING (`registerDidntSignKind`): the picks are kept no longer and
//   settle, and the snackbar counts the batch, as the seal's landing does
//   (KeptPicksSeal.md:33; DidntSign.md:37).
// - ITS WAIT: each target's closed ring while the Retry signs
//   (KeptPicksSeal.md:67).
//
// Mounted inside the stance provider, whose commit it signs with.

import { useEffect } from "react";
import { useApolloClient } from "@apollo/client/react";

import { failed } from "@/lib/api/outcome";
import { fetchStagedWrite } from "@/lib/api/writes-api";
import {
  registerDidntSignFeeder,
  registerDidntSignKind,
  type DidntSignFeeder,
  type DidntSignKindHooks,
  type FreshSigningAnswer,
} from "@/lib/didnt-sign/retry";
import { writeFateOf } from "@/lib/didnt-sign/rows";
import { reportFault } from "@/lib/report-fault";
import { settledAs } from "@/lib/session/as-owner";
import { useAuthGuard } from "@/lib/session/runtime";
import { tokenStore } from "@/lib/session/token-store";

import {
  holdKeptBatchRings,
  KEPT_BATCH_ROW_FEEDER,
  KEPT_BATCH_ROW_VERSION,
  keptBatchEntriesOf,
  landKeptBatch,
  registerKeptBatchFateReader,
  signedBatchLine,
  type KeptBatchCommit,
} from "./kept-batch";
import { useStanceData } from "./provider";

export function keptBatchFeeder(deps: {
  /** The account active in this tab now; a row of another account is never signed. */
  activeAccount(): string | null;
  /** The kept batch's commit (`StanceData.commitBatch`). */
  commit: KeptBatchCommit;
}): DidntSignFeeder {
  return {
    feeder: KEPT_BATCH_ROW_FEEDER,
    version: KEPT_BATCH_ROW_VERSION,
    // A batch that staged is written to its row before its first signature,
    // so a row still reading `kept` never signed anything: a pending write
    // it did not record is no first try of its own.
    firstTry: () => false,

    async signAfresh(row, { account, staged }): Promise<FreshSigningAnswer> {
      const entries = keptBatchEntriesOf(row);
      // The row's own account only, the one active in this tab (SignOutConfirm.md:43).
      if (entries === null || deps.activeAccount() !== account) return "failedAgain";
      const outcome = await deps
        .commit(entries, { staged: (writeIds, expectation) => staged(writeIds, expectation) })
        .catch((cause: unknown) => {
          reportFault("a kept batch's fresh signing", cause);
          return { kind: "failed" as const, cause: undefined };
        });
      if (outcome.kind === "success") return "taken";
      // No answer: the page asks the staged writes' fates (DidntSign.md:61).
      return outcome.kind === "failed" ? "unanswered" : "failedAgain";
    },
  };
}

/** What a kept-batch row's landing and wait are, on the page. */
export const keptBatchKindHooks: DidntSignKindHooks = {
  snackbar: (row) => signedBatchLine(keptBatchEntriesOf(row)?.length ?? 0),
  landed: (row, account) => {
    const entries = keptBatchEntriesOf(row);
    // The page shows the snackbar itself.
    if (entries !== null) void landKeptBatch(account, entries, { snackbar: false });
  },
  signing: (row, account) => holdKeptBatchRings(account, keptBatchEntriesOf(row) ?? []),
};

export function KeptBatchRowSync() {
  const data = useStanceData();
  const client = useApolloClient();
  const guard = useAuthGuard();

  useEffect(() => {
    const feeder = registerDidntSignFeeder(
      keptBatchFeeder({
        activeAccount: () => tokenStore.activeAccountId(),
        // The commit reads its account as it starts, so the session settles
        // first: a refresh can end in another account's.
        commit: async (entries, progress) => {
          const by = tokenStore.activeAccountId();
          if (by !== null && (await settledAs(guard, by)) === "gone") {
            return failed(new Error("the kept batch is another account's"));
          }
          return data.commitBatch(entries, progress);
        },
      }),
    );
    const kind = registerDidntSignKind("keptBatch", keptBatchKindHooks);
    const fates = registerKeptBatchFateReader(async (id, owner) =>
      writeFateOf(await guard.run(() => fetchStagedWrite(client, id, owner))),
    );
    return () => {
      feeder();
      kind();
      fates();
    };
  }, [data, client, guard]);

  return null;
}
