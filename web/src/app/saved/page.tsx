"use client";

// The reader's Saved list — private viewer state, so it is gated like the own
// profile it is reached from: a signed-out arrival lands on /login.

import { useSignedInOnly } from "@/lib/session/signed-in-only";
import { useNamedThread } from "@/app/comments/thread-over-list";
import { SavedScreen } from "./saved-view";

export default function SavedPage() {
  const signedIn = useSignedInOnly();
  if (!signedIn) return null;
  return <NamedThreadSaved />;
}

/** Mounted only once signed in, so the static page never waits on its address. */
function NamedThreadSaved() {
  return <SavedScreen thread={useNamedThread()} />;
}
