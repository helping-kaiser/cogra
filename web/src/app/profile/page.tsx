"use client";

// The viewer's own profile — the shell's profile tab. Client-gated
// like the (app) group: a signed-out arrival lands on /login.

import { useSignedInOnly } from "@/lib/session/signed-in-only";
import { ProfileRoute } from "@/app/u/[handle]/profile-route";

export default function OwnProfilePage() {
  const signedIn = useSignedInOnly();
  if (!signedIn) return null;
  return <ProfileRoute handle={null} />;
}
