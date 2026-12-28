"use client";

// The reader's own opinions page (`ProfileStances`), under the profile tab's
// root. Client-gated like the own profile: a signed-out arrival lands on
// /login. A Client Component page reads its search params through `use`
// (Next `page.md`, "Reading searchParams and params in Client Components").

import { use } from "react";

import { OpinionsScreen } from "@/app/u/[handle]/opinions/opinions-view";
import { directionOf } from "@/lib/profile/opinions-route";
import { useSignedInOnly } from "@/lib/session/signed-in-only";

export default function OwnOpinionsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { tab } = use(searchParams);
  const signedIn = useSignedInOnly();
  if (!signedIn) return null;
  return <OpinionsScreen handle={null} tab={directionOf(typeof tab === "string" ? tab : null)} />;
}
