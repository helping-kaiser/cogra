// THE WORDMARK (design/components/brand/Wordmark.jsx): lowercase `cogra` with
// the mark standing in for the g, at the real glyph's own advance, sidebearing
// and descender, so "co" and "ra" keep Figtree's spacing. The mark is `Icon`'s,
// never redrawn. One size, 32px, and 700: the word is a picture of the name,
// so neither is on the type ramp.
//
// NEVER A LINK BY ITSELF. Where it names the page it is spoken as an image of
// the word, and a head that is decoration hides it whole (`entry-head.tsx`);
// the tab roots' band keeps its own identity (`cogra-band.tsx`).

import { testAttributes, type DataNode } from "@/lib/ui/data-node";
import { Icon } from "@/lib/ui/icons";

const SIZE = 32;

export function Wordmark({ node, className = "" }: { node?: DataNode; className?: string }) {
  return (
    <span
      role="img"
      aria-label="cogra"
      className={`inline-block whitespace-nowrap font-sans text-primary ${className}`}
      style={{ fontSize: SIZE, fontWeight: 700, lineHeight: 1, letterSpacing: "-0.01em" }}
      {...testAttributes(node)}
    >
      co
      <span className="relative inline-block h-px w-[0.601em] align-baseline">
        <Icon
          name="mark"
          size={Math.round(SIZE * 0.863 * 100) / 100}
          className="absolute bottom-[-0.282em] left-[-0.14em] max-w-none overflow-visible"
        />
      </span>
      ra
    </span>
  );
}
