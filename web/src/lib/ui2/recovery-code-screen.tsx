"use client";

// THE RECOVERY CODE SCREEN, one for both doors (RecoveryCode.md:3-5): the
// ceremony's `Show my code` and Settings' made-late or replaced code open the
// same board — the band with no way out, `Your recovery code`, and the code's
// Card. The caller supplies only what the press does.

import { Card } from "@/lib/ui/card";
import { part, type DataNode } from "@/lib/ui/data-node";
import { RecoveryCode } from "@/lib/ui/recovery-code";

import { TaskPage } from "./task-page";

const NODE: DataNode = { path: "recoveryCode" };

export const RECOVERY_CODE_EXPLAINER =
  "This is the only way to restore your key. It is shown once and never stored — keep it offline, written down, somewhere safe.";

export function RecoveryCodeScreen({
  code,
  testId,
  onConfirmed,
}: {
  code: string;
  /** Names the parts the registry does not: the fault line and the back note. */
  testId: string;
  /** The typed-back press: null once it went through, else the line it stands (`pressFaultLine`). */
  onConfirmed: () => Promise<string | null>;
}) {
  return (
    <TaskPage bandOnly node={NODE} title="Your recovery code">
      <div className="mt-6">
        <Card node={part(NODE, "code")}>
          <RecoveryCode
            testId={testId}
            node={part(NODE, "code")}
            code={code}
            explainer={RECOVERY_CODE_EXPLAINER}
            onConfirmed={onConfirmed}
          />
        </Card>
      </div>
    </TaskPage>
  );
}
