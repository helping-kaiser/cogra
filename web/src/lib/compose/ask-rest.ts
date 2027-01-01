// The same signing asked again, by a press that may have its post or its reply
// out already.
//
// `askAgain` retires a batch once every write of it ENDED, whatever ended it.
// That is enough where nothing landed. Where the post itself was read as out,
// only expiry says that it is out no more (NetworkError.md:89): a write refused
// to this device, or one the server knows no more, says nothing of what landed,
// and a batch prepared after it would be the same words a second time. So such
// an answer keeps the signing, and its results are what the seal reads.
//
// THE SERVER'S OWN READS SAY IT TOO: a batch the device refuses, every write of
// which the server reads as EXPIRED, is out no more either. A write it knows no
// more is no such read, and one of them keeps the signing. Nor is a batch a row
// holds let go that way: the row is the one holder of those words.
//
// A batch THE DEVICE REFUSED while the server holds a part of it as taken
// answers `landing`. For changed words that is the first content's; for the
// same words it is the press's own, landed in part or whole, so what the server
// holds of each act is what the seal reads (NetworkError.md:81).

import { askAgain, type AskedAgain, type SigningAttempt } from "@/lib/compose/same-signing";
import { foundExpired } from "@/lib/compose/seal-fault";
import type { Expectation } from "@/lib/signing/intent";
import type { Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { noApprovalStarted, type WriteResult } from "@/lib/signing/write-signer";

export type AskedRest =
  | AskedAgain
  /** Ended, and not found expired: the signing stands, and nothing is prepared in its place. */
  | { readonly kind: "stands"; readonly results: readonly WriteResult[] }
  /** The device refused the same words again; each act as the server holds it. */
  | { readonly kind: "readBack"; readonly results: readonly WriteResult[] };

const refusedAs = (id: string, code: "STAGED_WRITE_EXPIRED" | "NOT_FOUND" | "APPROVAL_OUTCOME_UNKNOWN"): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code, message: `read back: ${code}`, field: null }],
});

/**
 * One act by its own read. Only RELAYING and LANDED are taken: an approval with
 * no recorded answer is not (NetworkError.md:13). An act still open is what the
 * device said of it, `refused`.
 */
function readBackOf(id: string, read: Outcome<StagedWriteView | null>, refused: WriteResult): WriteResult {
  if (read.kind === "refused") return { kind: "refused", id, errors: read.errors };
  if (read.kind === "failed") {
    const { cause } = read;
    return noApprovalStarted(id) ? { kind: "failed", id, cause, approvalNeverLeft: true } : { kind: "failed", id, cause };
  }
  const state = read.value?.state;
  switch (state) {
    case undefined:
      return refusedAs(id, "NOT_FOUND");
    case "RELAYING":
    case "LANDED":
      return { kind: "done", id, state };
    case "EXPIRED":
      return refusedAs(id, "STAGED_WRITE_EXPIRED");
    case "APPROVAL_UNCONFIRMED":
      return refusedAs(id, "APPROVAL_OUTCOME_UNKNOWN");
    default:
      return refused;
  }
}

export async function askRest(
  deps: Parameters<typeof askAgain>[0],
  attempt: SigningAttempt,
  intent: string,
  expected: Expectation,
  /** The post or the reply of this very batch was read as out. */
  out: boolean,
  /** A row on `Didn't sign` holds this batch. */
  byRow = false,
): Promise<AskedRest> {
  const heard: { results: readonly WriteResult[] } = { results: [] };
  const reads = new Map<string, Outcome<StagedWriteView | null>>();
  const readExpired = () =>
    !byRow &&
    attempt.writes.length > 0 &&
    attempt.writes.every((id) => {
      const read = reads.get(id);
      return read?.kind === "success" && read.value?.state === "EXPIRED";
    });
  const stands = () => out && intent === attempt.intent && !foundExpired(heard.results) && !readExpired();
| null>>();
  const { signer } = deps;
  const answer = await askAgain(
    {
      ...deps,
      signer:
        signer.signAgain === undefined
          ? signer
          : {
              signAgain: async (ids, expectation) => {
                const results = await signer.signAgain!(ids, expectation);
                heard.results = results;
                return results;
              },
            },
      read: async (id) => {
        const read = await deps.read(id);
        reads.set(id, read);
        return read;
      },
      // A signing that stands keeps what this device holds of it.
      retire: async (id) => {
        if (!stands()) await deps.retire(id);
      },
    },
    attempt,
    intent,
    expected,
  );
  if (answer.kind === "landing" && intent === attempt.intent) {
    const results: WriteResult[] = [];
    for (const [place, id] of attempt.writes.entries()) {
      const read = reads.get(id) ?? (await deps.read(id));
      results.push(readBackOf(id, read, heard.results[place] ?? { kind: "rejectedByDevice", id, reason: "refused" }));
    }
    return { kind: "readBack", results };
  }
  return answer.kind === "fresh" && stands() ? { kind: "stands", results: heard.results } : answer;
}
