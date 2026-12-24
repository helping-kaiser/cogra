"use client";

// The held set is the viewer's own (`User.heldTopics` is viewer-only, and no
// guest can hold a topic — Explore.md:37 draws them no door), so the page is
// gated like Saved: a signed-out arrival lands on /login.

import { useSignedInOnly } from "@/lib/session/signed-in-only";
import { YourTopicsView } from "./your-topics-view";

export function YourTopicsGate() {
  const signedIn = useSignedInOnly();
  if (!signedIn) return null;
  return <YourTopicsView />;
}
