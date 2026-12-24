// The small parts the post's and the comment's edit draw alike.

import { testAttributes, type DataNode } from "@/lib/ui/data-node";

/** A group's caption — the board's own label rung. */
export function FieldLabel({ children, node }: { children: string; node?: DataNode }) {
  return (
    <span className="text-label-large" {...testAttributes(node)}>
      {children}
    </span>
  );
}

// Material's `lock`, the 16px cut the board draws beside the licence. It is
// not in `icons.tsx`: `Icon` pins its paths to the master's, which spells this
// glyph with other curves.
export function LockGlyph() {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="currentColor" aria-hidden="true">
      <path d="M18 8h-1V6a5 5 0 00-10 0v2H6a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V10a2 2 0 00-2-2zM9 6a3 3 0 016 0v2H9V6zm3 13a2 2 0 110-4 2 2 0 010 4z" />
    </svg>
  );
}
