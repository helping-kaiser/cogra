import { bundleReadout, EMPTY_PICK_LABEL } from "@/lib/stance/anchors";
import type { StancePair } from "@/lib/stance/model";
import { formatStancePair, formatStanceWords } from "@/lib/ui/stance-format";

/**
 * The face and the exact pair of a pick being staged (design.md §8.3), as the
 * post's and the reply's seals read it: the face carries the feel and the pair
 * carries the fact. The digits are the geek reading (readme §13): drawn in a
 * `cg-exact` span, painted only in geek mode, and spoken in both.
 */
export function StagedStance({
  pair,
  large = false,
  testId,
}: {
  pair: StancePair;
  large?: boolean;
  testId?: string;
}) {
  // A pick being staged: its face follows its value (seam 243).
  const anchor = bundleReadout(pair, EMPTY_PICK_LABEL);
  return (
    <span className="inline-flex items-baseline gap-1" data-testid={testId}>
      <span aria-hidden="true" className={large ? "text-headline-small" : "text-body-medium"}>
        {anchor.emoji}
      </span>
      <span aria-hidden="true" className="cg-exact text-body-small text-on-surface-variant">
        {formatStancePair(pair)}
      </span>
      <span className="sr-only">
        {anchor.label}, {formatStanceWords(pair)}
      </span>
    </span>
  );
}
