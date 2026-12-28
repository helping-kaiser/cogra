"use client";

// The reader's History — private viewer state, so it is gated like the own
// profile it is reached from: a signed-out arrival lands on /login. An
// applicant has History like a member (ProfileApplicant.md:42).

import { useSignedInOnly } from "@/lib/session/signed-in-only";
import { useNamedThread } from "@/app/comments/thread-over-list";
import { HistoryScreen } from "./history-view";

export default function HistoryPage() {
  const signedIn = useSignedInOnly();
  if (!signedIn) return null;
  return <NamedThreadHistory />;
}

/** Mounted only once signed in, so the static page never waits on its address. */
function NamedThreadHistory() {
  return <HistoryScreen thread={useNamedThread()} />;
}
