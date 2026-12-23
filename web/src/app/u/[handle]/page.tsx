import type { Metadata } from "next";

import { UserProfileDocument } from "@/__generated__/graphql";
import { query } from "@/lib/apollo-client";
import { ProfileRoute } from "./profile-route";

// A profile URL is a shareable surface, so its unfurl metadata renders
// on the server (web.md "Links unfurl"). The page body stays a client
// view like every other read surface.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}): Promise<Metadata> {
  const { handle } = await params;
  try {
    const { data } = await query({
      query: UserProfileDocument,
      variables: { handle },
    });
    const user = data?.user;
    if (!user) return { title: "Profile — CoGra" };
    const name = user.displayName.value?.trim() ? user.displayName.value : user.handle;
    return {
      title: `${name} (@${user.handle}) — CoGra`,
      description: user.bio.value ?? undefined,
    };
  } catch {
    // An unreachable backend must not break the page render; the
    // client view carries its own error surface.
    return { title: "Profile — CoGra" };
  }
}

export default async function ProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { handle } = await params;
  const { from, thread, comment } = await searchParams;
  return (
    <ProfileRoute
      // A person's page opened out of the thread over their own posts, and the
      // way back to it, are arrivals of their own: Next keeps a page's state
      // when only its search params change, so what the address says is its key
      // (React, "Resetting state with a key").
      key={[from, thread, comment].join(" ")}
      handle={handle}
      // A Saved row's person reads `Back to Saved` (the origin-naming table).
      from={typeof from === "string" ? from : null}
    />
  );
}
