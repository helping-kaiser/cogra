// THE NOTICE'S OLIVE BAND IN SMALL (the master's NoticeBand in
// design/components/honesty/NoticePanel.jsx; jakob 2026-12-15): one line of a
// notice in a dialog, where the fault line would stand. The tertiary
// container's ground and its ink, 12 by 16 padding (space-3, space-4), the
// medium corner, no type size of its own so the words keep the dialog body's;
// no title, no "?", no glyph, no act. Announced politely, never as an alert and
// never in the error colour (SeveranceConfirm.md:49, EmptySignConfirm.md:39).

import type { ReactNode } from "react";

export function NoticeBand({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <p
      role="status"
      data-testid={testId}
      className="m-0 rounded-medium bg-tertiary-container px-4 py-3 text-on-tertiary-container"
    >
      {children}
    </p>
  );
}
