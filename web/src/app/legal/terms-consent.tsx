"use client";

// `Accept`, AT THE END OF THE TERMS' TEXT (TermsAccept.jsx, TermsAccept.md). It
// scrolls with the text, so the reader meets it having read down to it. A press
// accepts the version whose text stands above it and returns to where the page
// was opened from, the snackbar there saying so.
//
// A press that did not go through says why directly above it, by cause
// (copy-voice *Changed Terms and the legal pages*), and `Accept` stays, the
// retry. One refusal says nothing: CoGra announced a newer version while the
// page stood open, so the newer text takes the older one's place and `Accept`
// is for that one.
//
// While the answer is out the button is inert, never dimmed, and past 200ms its
// word says what is happening (copy-voice *In-flight labels*).

import { useApolloClient } from "@apollo/client/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { acceptTerms, type LegalReading } from "@/lib/api/legal-api";
import { hasCode, type Outcome } from "@/lib/api/outcome";
import { useTokenStore } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { buttonClassName } from "@/lib/ui/button";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { answeredFaultLine, NO_ANSWER_LINE, NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { TransportError } from "@/lib/ui/transport-error";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

function faultOf(outcome: Outcome<unknown>): string {
  if (outcome.kind === "failed") return answeredFaultLine(outcome.cause) ?? NO_ANSWER_LINE;
  return hasCode(outcome, "RATE_LIMITED") ? NOT_A_RETRY_LIMIT_LINE : NOT_THROUGH_LINE;
}

export function TermsConsent({
  version,
  returnTo,
  returnBeneath,
  reread,
  onNewer,
  node,
}: {
  /** The version whose text stands above. */
  version: number;
  /** Where the page was opened from. */
  returnTo: string;
  /** Goes back there where it is the page directly beneath, and says whether it did. */
  returnBeneath: (() => boolean) | undefined;
  reread: () => Promise<Outcome<LegalReading>>;
  onNewer: (newer: LegalReading) => void;
  /** The text this ends. */
  node: DataNode;
}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const tokens = useTokenStore();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const slow = useSlowAnswer(busy);
  const [fault, setFault] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const onAccept = async () => {
    setBusy(true);
    setFault(null);
    const pressedBy = tokens.activeAccountId();
    const accepted = await guard.run(() => acceptTerms(client, version));
    // The answer is the account's that pressed; whoever is here now hears nothing of it.
    if (tokens.activeAccountId() !== pressedBy) return;
    if (accepted.kind === "success") {
      // Said even to a reader who went back while it was sent: it is accepted.
      carrySnackbar("Terms accepted.");
      if (mounted.current && returnBeneath?.() !== true) router.replace(returnTo);
      return;
    }
    if (!hasCode(accepted, "BAD_INPUT")) {
      setFault(faultOf(accepted));
    } else {
      const newer = await reread();
      if (newer.kind === "success") onNewer(newer.value);
      else setFault(faultOf(newer));
    }
    setBusy(false);
  };

  return (
    <div className="mt-8 flex flex-col gap-2">
      {fault !== null && <TransportError testId={part(node, "fault").path} message={fault} />}
      <button
        type="button"
        aria-busy={busy || undefined}
        aria-disabled={busy || undefined}
        onClick={busy ? undefined : () => void onAccept()}
        className={`${buttonClassName({})} w-full`}
        {...testAttributes(part(node, "consent"))}
      >
        {slow ? "Accepting…" : "Accept"}
      </button>
    </div>
  );
}
