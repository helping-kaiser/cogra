"use client";

// The license terms as a reader meets them.

import { isPublicDomain, licenseReadings, type License } from "@/lib/license";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";

/**
 * The key a terms row is registered under (`...terms.axis`): the axis's name
 * as the terms print it, lowercased, each run of other characters one `-`.
 */
function axisKey(axis: string): string {
  return axis.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

/**
 * What a landed node's qualifiers oblige, on the read surface
 * (`LicenseChooser.jsx:110-176`).
 *
 * A QUIET INSET, NOT A PARAGRAPH. The terms are the one thing about a post a
 * reader may have to act on — a reuser checking what they owe — so they are
 * drawn as a block read at a glance rather than a sentence to be parsed: the
 * caption names the words the reader tapped, and each axis states its own
 * reading on its own row, the two aligned so the pair reads as a pair.
 *
 * It takes NO fill. The sheet it comes up in is a raised container already, so
 * a filled inset on top of it would either invert between the themes or claim
 * an elevation this owes nothing to; a hairline recesses it in both. Nothing
 * here is coloured — the terms are neither a warning nor a promotion.
 */
export function LicenseTerms({
  license,
  testId,
  node,
  selectable = false,
}: {
  license: License;
  testId: string;
  /**
   * Content, not chrome: the `License terms` sheet's terms are a legal text a
   * reader may copy (design/readme.md:611; jakob 2026-12-11, b2).
   */
  selectable?: boolean;
  /**
   * The registered inset (`feed.licenseSheet.terms`, `postDetail.licenseSheet.terms`);
   * it then names the block instead of `testId`, and each row is its keyed `axis`.
   */
  node?: DataNode;
}) {
  return (
    <div
      className={`${selectable ? "cg-selectable " : ""}flex flex-col gap-2 rounded-medium border border-outline-variant p-3`}
      {...testAttributes(node, testId)}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-label-small text-on-surface-variant">License terms</span>
        {/* THE NAME OF THE COMMON PAIR. Both axes at zero is the one reading
            readers already have a word for, and the word carries further than
            the two rows that spell it — so it rides the caption line rather
            than replacing the rows, which stay uniform across every license. */}
        {isPublicDomain(license) && (
          <span
            className="text-label-small"
            {...testAttributes(part(node, "publicDomain"), `${testId}-public-domain`)}
          >
            Public domain
          </span>
        )}
      </div>
      <div className="grid grid-cols-[116px_1fr] gap-x-2 gap-y-1">
        {licenseReadings(license).map((row) => {
          const axis = instance(node, "axis", axisKey(row.axis));
          return (
            <div key={row.axis} className="contents" {...testAttributes(axis)}>
              <span
                className="text-body-small text-on-surface-variant"
                {...testAttributes(part(axis, "label"))}
              >
                {row.axis}
              </span>
              <span className="text-body-small" {...testAttributes(part(axis, "value"))}>
                {row.reading}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
