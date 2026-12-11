// A MAIL LINK'S CHECK THAT DID NOT ANSWER WITH THE LINK (ResetNew.jsx and
// Verified.jsx `FAULT`, their `link` chip; ResetNew.md:9-15, Verified.md:25-31):
// the fault family's one shape, leading the column in the screen's place — the
// line over an OUTLINED `Retry`, sized to its word, 12px under it — and never
// the form or the mark. `limited` is the check refused by its rate limit, `fault`
// the check with no answer; each is its own `<prefix>.fault` copy keyed by the
// chip's value (nodes.json `ResetNew`, `Verified`).

import type { Outcome } from "@/lib/api/outcome";
import { hasCode } from "@/lib/api/outcome";
import { Button } from "@/lib/ui/button";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { TransportError } from "@/lib/ui/transport-error";
import { RATE_LIMITED_LINE } from "@/lib/ui2/task-page";

/** The chip's two fault values. */
export type LinkFault = "limited" | "fault";

/** The reset link's own line (copy-voice *Faults by code*; blessed jakob 2026-11-13, N9). */
export const LINK_UNCHECKED_LINE = "Can't reach the server — this link can't be checked right now.";

/**
 * Which fault a check that did not answer with the link reads: its rate limit's
 * refusal, or the no-answer line every other unusable answer shares.
 */
export function linkFaultOf(outcome: Outcome<unknown>): LinkFault {
  return hasCode(outcome, "RATE_LIMITED") ? "limited" : "fault";
}

export function LinkCheckFault({
  node,
  answer,
  onRetry,
}: {
  /** The screen's registered prefix (`reset`, `verify`). */
  node: DataNode;
  answer: LinkFault;
  onRetry: () => void;
}) {
  const fault = instance(node, "fault", answer);
  return (
    <div className="flex flex-col items-start gap-3" {...testAttributes(fault)}>
      <TransportError
        testId={`${node.path}-link-fault-line`}
        message={answer === "limited" ? RATE_LIMITED_LINE : LINK_UNCHECKED_LINE}
      />
      <Button
        testId={`${node.path}-link-retry`}
        variant="outline"
        size="sm"
        selfStart
        onClick={onRetry}
        node={part(fault, "retry")}
      >
        Retry
      </Button>
    </div>
  );
}
