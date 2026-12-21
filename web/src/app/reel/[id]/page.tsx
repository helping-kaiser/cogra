import type { Metadata } from "next";

import { doorOf } from "@/lib/reel/stream-door";

import { ReelView } from "./reel-view";

// NO TITLE NAMES THE STREAM ON SCREEN (Reel.md:5: "no header labels the
// stream") — the document's title is the browser's tab, not a header.
export const metadata: Metadata = { title: "CoGra" };

export default async function ReelPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  // A DOOR'S ADDRESS (`stream-door.ts`): where it stood and what it asked —
  // the one-clip stream, the thread up, the landing (Reel.md:5-15).
  const door = doorOf(await searchParams);
  return <ReelView postId={id} door={door} />;
}
