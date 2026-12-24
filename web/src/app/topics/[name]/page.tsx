import type { Metadata } from "next";

import { HashtagDetailDocument } from "@/__generated__/graphql";
import { query } from "@/lib/apollo-client";
import { TopicRoute } from "./topic-route";

// A topic URL is a shareable surface (web.md "Links unfurl"), so its
// unfurl metadata renders on the server; the page body stays a client
// view like every other read surface.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string }>;
}): Promise<Metadata> {
  const { name } = await params;
  try {
    const { data } = await query({ query: HashtagDetailDocument, variables: { name } });
    const hashtag = data?.hashtag;
    if (!hashtag) return { title: "Tag — CoGra" };
    return { title: `#${hashtag.name.value} — CoGra` };
  } catch {
    // An unreachable backend must not break the page render; the
    // client view carries its own error surface.
    return { title: "Tag — CoGra" };
  }
}

export default async function TopicPage({
  params,
  searchParams,
}: {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { name } = await params;
  const { from, thread, comment } = await searchParams;
  // A History tag card's page reads `Back to History`, a search result's `Back
  // to the search` (the origin-naming table).
  return (
    <TopicRoute
      // The page opened out of the thread over its own posts, and the way back
      // to it, are arrivals of their own: Next keeps a page's state when only
      // its search params change, so what the address says is its key (React,
      // "Resetting state with a key").
      key={[from, thread, comment].join(" ")}
      name={name}
      from={typeof from === "string" ? from : null}
    />
  );
}
