// THE STREAM'S PLATE (`design/components/media/ReelRail.jsx` `ReelPlate`; jakob
// 2026-10-12, the slice-3 round: RL-G4, RL-G13).
//
// A line the stream owes the reader — the load that did not come, the last
// clip, the wait for the first picture — has no row to stand on over a clip,
// so it stands on the wash's own black, a pill at 60 %, the one surface a word
// can be read on over any frame. It stands until it is answered and never
// fades on a timer. A failed act on the stream is no plate's: the error
// snackbar says it (jakob 2026-12-09).
//
// So nothing here times anything out: a plate is taken down by whoever put it
// up, when the line is answered.

import type { CSSProperties, ReactNode } from "react";

import { testAttributes, type DataNode } from "@/lib/ui/data-node";

/**
 * The plate's dress (ReelRail.jsx `ReelPlate`). The black is a literal like
 * the washes it continues: it reads over any frame in either theme.
 */
const PLATE_STYLE: CSSProperties = {
  margin: 0,
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  padding: "4px 10px",
  borderRadius: "9999px", // `--radius-full`
  background: "rgba(0,0,0,0.6)",
  color: "#fff",
  whiteSpace: "nowrap",
  textShadow: "none",
  // A LINE AS WIDE AS ITS WORDS: the board's plate is an inline box in a
  // block, so it hugs its words at the head of the caption; a flex column
  // would otherwise stretch it to the caption's width.
  alignSelf: "flex-start",
};

/** The plate's type: label-medium (ReelRail.jsx:71-73). */
const PLATE_CLASS = "text-label-medium";

export function ReelPlate({
  children,
  role = "status",
  node,
  testId,
}: {
  children: ReactNode;
  /** `status` for a notice, `alert` for a failure (ReelRail.d.ts `ReelPlateProps`). */
  role?: "status" | "alert";
  node?: DataNode;
  testId?: string;
}) {
  return (
    <p role={role} {...testAttributes(node, testId)} className={PLATE_CLASS} style={PLATE_STYLE}>
      {children}
    </p>
  );
}
