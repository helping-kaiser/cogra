// `Drop it` ON A HALF-SIGNED ROW (DidntSign.md:67, :83-87; jakob 2026-12-28,
// answers 143): an opinion, a walk-back or a vouch whose approval never left
// this device can be given up. Nothing of it is counted, so nothing is undone:
// what this device holds of it goes, and nothing is said.
//
// THE ROW'S KEPT FACT SHOWS THE CONTROL AND NEVER DROPS. It is the signer's
// word of an earlier moment. The press asks three things again, each on its own
// and each able to stop it:
// - THE ROW, as custody holds it now, under the lock its Retry takes in every
//   tab: still this row, still half signed, its Retry running nowhere.
// - THE SERVER, for every write of it: waiting on this device's own signatures.
//   A read that did not answer is no yes.
// - THIS BROWSER'S MARKS: no tab has started an approval of it.
//
// THE MATERIAL GOES BEFORE THE ROW. An approval is made from the parked
// handshake (`identity/store.ts`), so once that is gone neither a Resume nor a
// Retry of any tab can send one. A failure in between leaves a row that still
// says what it is, never an act that could sign with nothing on the page.
// What the server prepared it collects itself, about an hour on
// (`STAGED_WRITE_GC_EPOCHS`).

import type { StagedWriteState } from "@/__generated__/graphql";
import type { Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { reportFault } from "@/lib/report-fault";
import { createIdentityStore } from "@/lib/identity/store";
import { createCarriedExpectationStore } from "@/lib/signing/carried";
import { noApprovalStarted, type WriteSigner } from "@/lib/signing/write-signer";

import { exclusively } from "./retry";
import {
  listDidntSignRows,
  refreshDidntSignRows,
  removeDidntSignRow,
  updateDidntSignRow,
  type DidntSignKind,
  type DidntSignRow,
} from "./rows";

/** DidntSign.md:67: "an opinion's, a walk-back's or a vouch's". */
const DROPPABLE: ReadonlySet<DidntSignKind> = new Set(["opinion", "walkBack", "vouch"]);

/**
 * Whether no approval has reached the server for a write it reads in this
 * state: the signer's own notion (`write-signer.ts` `UNSEALED`, and
 * `AWAITING_APPROVAL`, which a write leaves before its approval is relayed). A
 * CARRIED write waits for its landing with a whole batch, which a missing part
 * would refuse, so it is never dropped alone. A state this build does not know
 * is no yes.
 */
const UNAPPROVED: Readonly<Record<StagedWriteState, boolean>> = {
  AWAITING_PRE_SIGN: true,
  SEALING: true,
  AWAITING_APPROVAL: true,
  CARRIED: false,
  APPROVAL_UNCONFIRMED: false,
  RELAYING: false,
  LANDED: false,
  EXPIRED: false,
};

function writesOf(row: DidntSignRow): readonly string[] {
  return row.retry.kind === "staged" ? row.retry.writeIds : [];
}

/** Whether the row says of itself that its act is half signed. */
function halfSigned(row: DidntSignRow): boolean {
  return (
    DROPPABLE.has(row.kind) &&
    row.approvalNeverLeft === true &&
    (row.state === "failed" || row.state === "failedAgain") &&
    writesOf(row).length > 0
  );
}

/** Whether this browser's marks say, now, that no tab started an approval of any of `writes`. */
function noneStarted(writes: readonly string[]): boolean {
  return writes.every((write) => noApprovalStarted(write));
}

/** Whether `Drop it` stands on the row: half signed, and no approval of it started here since. */
export function canDrop(row: DidntSignRow): boolean {
  return halfSigned(row) && noneStarted(writesOf(row));
}

export type DropDeps = {
  /** The account that pressed, and the only one whose act is dropped. */
  readonly account: string;
  /** Whether that account is the one signed in now. */
  readonly mine: () => boolean;
  /** One staged write as the server holds it now, asked as that account or not at all. */
  readonly read: (writeId: string) => Promise<Outcome<StagedWriteView | null>>;
};

/**
 * Drops the row, or does nothing: where one of the three does not hold, the row
 * stands with its Retry and only what was learned changes. It throws where a
 * store would not answer, the row standing.
 */
export async function dropDidntSignRow(id: string, { account, mine, read }: DropDeps): Promise<void> {
  await exclusively(id, async () => {
    /** The row now, while it is still the one to drop. */
    const standing = async () => {
      const row = (await listDidntSignRows(account)).find((stored) => stored.id === id);
      return row !== undefined && halfSigned(row) ? row : null;
    };
    const row = await standing();
    // Dropped, taken or changed meanwhile: the page draws what stands now.
    if (row === null) return refreshDidntSignRows(account);
    const writes = writesOf(row);
    // Started already: the server need not be asked.
    if (!noneStarted(writes)) return refreshDidntSignRows(account);

    const carried = createCarriedExpectationStore({ activeAccountId: () => account });
    for (const write of writes) {
      if ((await carried.get(write)) !== null) return notHalfSigned(account, id);
      const answer = await read(write);
      if (answer.kind !== "success") return;
      const state = answer.value?.state;
      if (state === undefined || UNAPPROVED[state] !== true) return notHalfSigned(account, id, state);
    }

    // The server took its time: the row, the account and the marks once more,
    // the marks last, with nothing awaited between them and the first clearing.
    const still = await standing();
    if (still === null || writesOf(still).join() !== writes.join()) return refreshDidntSignRows(account);
    if (!mine()) return;
    if (!noneStarted(writes)) return refreshDidntSignRows(account);

    const custody = createIdentityStore({ activeAccountId: () => account });
    for (const write of writes) await custody.clearHandshake(write);
    // A Resume that had already read the material marks before it approves: its
    // act is then on its way, and its row stays for a Retry to follow.
    if (!noneStarted(writes)) return refreshDidntSignRows(account);
    await removeDidntSignRow(account, id);
  });
}

/** The server's word is another than the row's: it stands with its Retry, and nothing says it can be dropped. */
function notHalfSigned(account: string, id: string, state?: StagedWriteState): Promise<void> {
  return updateDidntSignRow(account, id, {
    approvalNeverLeft: false,
    ...(state === "APPROVAL_UNCONFIRMED" ? { state: "noWordBack" as const } : {}),
  });
}

/**
 * The signer a row's Retry asks, and what its answer says of the approval.
 * From just before the signing the row claims nothing, so a page closed
 * meanwhile leaves no old word behind. `neverLeft` is undefined where the
 * signer was never asked: the row's word then stands.
 */
export function hearingApproval(
  row: DidntSignRow,
  account: string,
  signer: Pick<WriteSigner, "signAgain">,
): { readonly signer: Pick<WriteSigner, "signAgain">; neverLeft(): boolean | undefined } {
  let heard: boolean | undefined;
  if (signer.signAgain === undefined || !DROPPABLE.has(row.kind)) return { signer, neverLeft: () => heard };
  return {
    signer: {
      async signAgain(ids, expected) {
        heard = false;
        if (row.approvalNeverLeft === true) {
          await updateDidntSignRow(account, row.id, { approvalNeverLeft: false }).catch((cause: unknown) =>
            // The signing goes on: the press asks the server and the marks again.
            reportFault("a row's word on its approval", cause),
          );
        }
        const results = await signer.signAgain!(ids, expected);
        heard =
          results.length === ids.length &&
          results.every((result) => result.kind === "failed" && result.approvalNeverLeft === true);
        return results;
      },
    },
    neverLeft: () => heard,
  };
}
