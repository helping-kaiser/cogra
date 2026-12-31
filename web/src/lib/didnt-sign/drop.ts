// `Drop it` ON A HALF-SIGNED ROW (DidntSign.md:67, :83-87; jakob 2026-12-28,
// answers 143): an opinion, a walk-back or a vouch whose approval never left
// this device can be given up. THE SERVER WITHDRAWS IT (api-spec.md
// `withdrawActs`): a staged act counts from its prepare, a withdrawn one counts
// no more, and what was built on it expires with it.
//
// NOTHING GOES BEFORE THE SERVER'S YES. What this device holds of an act may be
// all that can finish it. The withdrawal is one transaction over every write of
// the act, and each signature or approval that comes after it is refused: a
// Resume or another tab that already holds the material is before it, and the
// server says so, or too late. This browser's marks and the row's kept fact
// show the control and decide nothing at its press.
//
// THE MATERIAL GOES BEFORE THE ROW, so a device that will not let go of it
// leaves the row to press again: the server then answers that the act is over.

import { refusedAsFrozen, type Outcome, type UserError } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { reportFault } from "@/lib/report-fault";
import { createIdentityStore } from "@/lib/identity/store";
import { noApprovalStarted, type WriteSigner } from "@/lib/signing/write-signer";

import { didntSignKindHooks, exclusively } from "./retry";
import {
  isOver,
  listDidntSignRows,
  readFates,
  refreshDidntSignRows,
  removeDidntSignRow,
  updateDidntSignRow,
  writeFateOf,
  type DidntSignKind,
  type DidntSignRow,
  type WriteFate,
} from "./rows";

/** DidntSign.md:67: "an opinion's, a walk-back's or a vouch's". */
const DROPPABLE: ReadonlySet<DidntSignKind> = new Set(["opinion", "walkBack", "vouch"]);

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

/** Whether `Drop it` stands on the row: half signed, and no approval of it started in this browser since. */
export function canDrop(row: DidntSignRow): boolean {
  return halfSigned(row) && writesOf(row).every((write) => noApprovalStarted(write));
}

export type DropDeps = {
  /** The account that pressed, and the only one whose act is dropped. */
  readonly account: string;
  /** Whether that account is the one signed in now. */
  readonly mine: () => boolean;
  /** Withdraws every named write or none, as that account or not at all (`writes-api.ts` `withdrawActs`). */
  readonly withdraw: (writeIds: readonly string[]) => Promise<Outcome<unknown>>;
  /** One staged write as the server holds it now, asked as that account or not at all. */
  readonly read: (writeId: string) => Promise<Outcome<StagedWriteView | null>>;
};

/**
 * What the server's answer means for the act: `over`, it never lands now;
 * `taken`, it relays or landed; `left`, an approval of it may still land;
 * `stands`, nothing is known to have changed.
 */
type Standing = "over" | "taken" | "left" | "stands";

/**
 * A write refused with one of these is over without this press: withdrawn by an
 * earlier one, expired, or expired and collected. To the reader they are one,
 * the drop having "no condition on why the act will not land" (DidntSign.md:87).
 */
const OVER: ReadonlySet<UserError["code"]> = new Set(["STAGED_WRITE_EXPIRED", "NOT_FOUND"]);

/** The writes of `asked` a refusal names as over, by their place in the list; none where anything else is in the way too. */
function overIn(errors: readonly UserError[], asked: readonly string[]): ReadonlySet<string> {
  if (!errors.every((error) => OVER.has(error.code))) return new Set();
  const places = new Set(errors.map((error) => error.field?.[1]));
  return new Set(asked.filter((_write, place) => places.has(String(place))));
}

/**
 * Asks the server to withdraw `writes`, and where only some of them were over
 * already, which withdrew nothing, once more for the rest.
 */
async function withdrawAct(
  writes: readonly string[],
  { mine, withdraw, read }: Pick<DropDeps, "mine" | "withdraw" | "read">,
): Promise<Standing> {
  let live = writes;
  let answer: Outcome<unknown>;
  for (let calls = 1; ; calls += 1) {
    if (!mine()) return "stands";
    answer = await withdraw(live);
    if (answer.kind === "success") return "over";
    const over = answer.kind === "refused" ? overIn(answer.errors, live) : new Set<string>();
    if (over.size === 0) break;
    live = live.filter((write) => !over.has(write));
    if (live.length === 0) return "over";
    if (calls === 2) return "stands";
  }

  const fates = () => readFates(async (write) => writeFateOf(await read(write)), writes);
  const taken = (fate: WriteFate) => fate === "taken";
  const says = (code: UserError["code"]) =>
    answer.kind === "refused" && answer.errors.some((error) => error.code === code);
  if (says("APPROVAL_OUTCOME_UNKNOWN")) {
    const now = await fates();
    // Not taken by what it reads, or not read: the server's word is that it may still land.
    return now.every(taken) ? "taken" : now.every(isOver) ? "over" : "left";
  }
  if (says("BAD_INPUT")) {
    if ((await fates()).every(taken)) return "taken";
    throw new Error("the server would not withdraw a row's act");
  }
  // The answer may be what was lost, the withdrawal having worked.
  if (says("INTERNAL") || (answer.kind === "failed" && !refusedAsFrozen(answer))) {
    return (await fates()).every(isOver) ? "over" : "stands";
  }
  return "stands";
}

/**
 * Drops the row's act, or leaves it: the row stands with its Retry, and only
 * what was learned changes. It throws where a store would not answer or the
 * server refused what it should not, the row standing.
 */
export async function dropDidntSignRow(id: string, { account, ...server }: DropDeps): Promise<void> {
  await exclusively(id, async () => {
    // The row as custody holds it now, under the lock its Retry takes in every tab.
    const row = (await listDidntSignRows(account)).find((stored) => stored.id === id);
    // Dropped, taken or changed meanwhile: the page draws what stands now.
    if (row === undefined || !halfSigned(row)) return refreshDidntSignRows(account);
    const writes = writesOf(row);
    // From the answer on, all of it is the pressing account's, whoever is signed in by then.
    switch (await withdrawAct(writes, server)) {
      case "over": {
        const custody = createIdentityStore({ activeAccountId: () => account });
        for (const write of writes) await custody.clearHandshake(write);
        return removeDidntSignRow(account, id);
      }
      case "taken":
        // As a taken Retry (DidntSign.md:37) but for the snackbar: a press on
        // `Drop it` is answered by none (:87).
        await removeDidntSignRow(account, id);
        didntSignKindHooks(row.kind)?.landed?.(row, account);
        return;
      case "left":
        return updateDidntSignRow(account, id, { state: "noWordBack", approvalNeverLeft: false });
      case "stands":
        return;
    }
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
  /**
   * A signing that failed before it read the write, offline first of all, says
   * nothing of its approval. A row that had the word keeps it while no tab has
   * started one; a row without gains none.
   */
  const stillNever = (write: string) => halfSigned(row) && noApprovalStarted(write);
  return {
    signer: {
      async signAgain(ids, expected) {
        heard = false;
        if (row.approvalNeverLeft === true) {
          await updateDidntSignRow(account, row.id, { approvalNeverLeft: false }).catch((cause: unknown) =>
            // The signing goes on: the server decides at a press, whatever the row says.
            reportFault("a row's word on its approval", cause),
          );
        }
        const results = await signer.signAgain!(ids, expected);
        heard =
          results.length === ids.length &&
          results.every(
            (result) =>
              result.kind === "failed" && (result.approvalNeverLeft === true || stillNever(result.id)),
          );
        return results;
      },
    },
    neverLeft: () => heard,
  };
}
