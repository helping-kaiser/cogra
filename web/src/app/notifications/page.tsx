"use client";

// The reader's notification list — private viewer state, gated like the own
// profile: a signed-out arrival lands on /login. `useSearchParams` reads the
// root the bell was tapped on, and needs a Suspense boundary on a page that
// is otherwise statically rendered (Next `use-search-params`).

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

import { useSignedInOnly } from "@/lib/session/signed-in-only";
import { NotificationsScreen } from "./notifications-view";

function Gate() {
  const signedIn = useSignedInOnly();
  const from = useSearchParams().get("from");
  if (!signedIn) return null;
  return <NotificationsScreen from={from} />;
}

export default function NotificationsPage() {
  return (
    <Suspense fallback={null}>
      <Gate />
    </Suspense>
  );
}
