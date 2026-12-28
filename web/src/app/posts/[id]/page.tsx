import type { Metadata } from "next";
import { Suspense } from "react";

import { PostView } from "./post-view";
import { PublishedNotice } from "./published-notice";

export const metadata: Metadata = { title: "Post — CoGra" };

/** A single search parameter's value, or null (an array is never one we wrote). */
function one(value: string | string[] | undefined): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

export default async function PostPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  return (
    <>
      <PostView
        // A WAY BACK TO THIS POST'S THREAD, from a page of the same post, is
        // another arrival: Next keeps a page's state when only its search
        // params change, so the comment landed on is its key (React,
        // "Resetting state with a key").
        key={one(query.comment)}
        postId={id}
        // WHERE THE READER CAME FROM names the back arrow (the origin-naming
        // table, design/readme.md "Back labels"): `Back to Saved` from a
        // Saved row, the feed otherwise.
        from={one(query.from)}
        // A COMMENT'S ROW LANDS ON THE COMMENT (jakob 2026-10-01; Saved.md):
        // the thread opens over the post, scrolled to that comment.
        landOn={one(query.comment)}
        // ...AND A COMMENT CARD'S COMMENT GLYPH AIMS THE REPLY COMPOSER AT IT
        // (FeedKinds.md; Saved.md).
        aimReply={one(query.reply) === "1"}
        // A COMMENT'S HEAD ROW opens a clip post's stream with no sheet
        // (Reel.md:13; jakob 2026-12-16, point 15).
        headRow={one(query.head) === "1"}
        // A COMMENT EDIT BACK FROM ITS RESTORE opens again over the thread
        // (CommentEdit.md, its last line; G5c).
        resumeEdit={one(query.editing)}
        // THE AUTHOR'S OWN LANDINGS are no seeing (jakob 2026-12-10, 2026-12-16):
        // the wizard's `published` and the post edit's `edited` — handed on to
        // the stream for a post whose clip is at least as tall as it is wide
        // (Reel.md:13, :15).
        published={one(query.published)}
        edited={one(query.edited)}
      />
      {/* `useSearchParams` opts its subtree into client rendering, so it is
          bounded to the notice rather than allowed to reach the post itself.
          (node_modules/next/dist/docs/.../use-search-params: a Suspense
          boundary is required for a page that is otherwise statically
          rendered.) */}
      <Suspense fallback={null}>
        <PublishedNotice postId={id} />
      </Suspense>
    </>
  );
}
