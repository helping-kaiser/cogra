// The same signing asked again, by a press that may have its post or its reply
// out already.
//
// `askAgain` retires a batch once every write of it ENDED, whatever ended it.
// That is enough where nothing landed. Where the post itself was read as out,
// only expiry says that it is out no more (NetworkError.md:89): a write refused
// to this device, or one the server knows no more, says nothing of what landed,
// and a batch prepared after it would be the same words a second time. So such
// an answer keeps the signing, and its results are what the seal reads.

import { askAgain, type AskedAgain, type SigningAttempt } from "@/lib/compose/same-signing";
import { foundExpired } from "@/lib/compose/seal-fault";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";

export type AskedRest =
  | AskedAgain
  /** Ended, and not found expired: the signing stands, and nothing is prepared in its place. */
  | { readonly kind: "stands"; readonly results: readonly WriteResult[] };

export async function askRest(
  deps: Parameters<typeof askAgain>[0],
  attempt: SigningAttempt,
  intent: string,
  expected: Expectation,
  /** The post or the reply of this very batch was read as out. */
  out: boolean,
): Promise<AskedRest> {
  const heard: { results: readonly WriteResult[] } = { results: [] };
  const stands = () => out && intent === attempt.intent && !foundExpired(heard.results);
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
      // A signing that stands keeps what this device holds of it.
      retire: async (id) => {
        if (!stands()) await deps.retire(id);
      },
    },
    attempt,
    intent,
    expected,
  );
  return answer.kind === "fresh" && stands() ? { kind: "stands", results: heard.results } : answer;
}
