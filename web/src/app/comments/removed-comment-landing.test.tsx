// WHERE A REMOVED COMMENT'S ROW LANDS (RefsSheet.md:33, CitedBy.md:25): the
// thread opens landed at the removed comment's place, the comment standing
// there as its mark, whoever removed it. The rows' own addresses are held in
// `refs-sheet.test.tsx` and `cited-by-sheet.test.tsx`; this is the arrival.

import { screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PostView } from "@/lib/api/content-api";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { stanceHandlers } from "@/test/stance";
import { CommentsSheet } from "./comments-sheet";
import { forgetThread } from "./thread-memory";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

const server = startMswServer(...stanceHandlers());
afterEach(() => forgetThread());

const AT = "2026-10-01T00:00:00Z";
const text = (value: string | null, status = "NORMAL") => ({ __typename: "ModeratedText", value, status });

function node(id: string, by: string | null, replies: number) {
  return {
    __typename: "Comment",
    id,
    content: by === null ? text(`words of ${id}`) : text(null, "REDACTED"),
    attachments: [],
    attachmentsStatus: by === null ? "NORMAL" : "REDACTED",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: { __typename: "User", id: "sol", handle: "sol", displayName: { __typename: "ModeratedText", value: "Sol" }, avatar: null },
    createdAt: AT,
    updatedAt: AT,
    landing: { __typename: "Landing", state: "LANDED" },
    moderationStatus: "NORMAL",
    removal: by === null ? null : { __typename: "Removal", at: AT, by },
    genesisRecordId: `rec-${id}`,
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: [],
    referenceCount: 0,
    viewerBookmarkedAt: null,
    replies: { __typename: "CommentConnection", totalCount: replies },
  };
}

const connection = (row: ReturnType<typeof node>) => ({
  __typename: "CommentConnection",
  totalCount: 1,
  edges: [{ __typename: "CommentEdge", node: row }],
  pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
});

const POST = {
  __typename: "Post",
  id: "p1",
  title: text("The title"),
  description: text(""),
  content: text("The body"),
  author: null,
  comments: { __typename: "CommentConnection", totalCount: 1 },
} as unknown as PostView;

describe("the thread a removed comment's row opens", () => {
  it.each([
    ["AUTHOR", "Removed by its author"],
    ["ACCOUNT", "Removed by its author"],
    ["PLATFORM", "Removed under the platform's rules"],
    ["MODERATION", "Removed under the platform's rules"],
  ])("lands at the place of a reply removed by %s, standing as its mark", async (by, line) => {
    server.use(
      gqlLink.query("PostComments", () =>
        HttpResponse.json({ data: { post: { __typename: "Post", id: "p1", comments: connection(node("c1", null, 1)) } } }),
      ),
      gqlLink.query("CommentReplies", () =>
        HttpResponse.json({ data: { comment: { __typename: "Comment", id: "c1", replies: connection(node("r1", by, 0)) } } }),
      ),
      gqlLink.query("CommentParent", ({ variables }) =>
        HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: variables.id,
              target: variables.id === "r1" ? { __typename: "Comment", id: "c1" } : { __typename: "Post", id: "p1" },
            },
          },
        }),
      ),
    );
    renderWithProviders(
      <CommentsSheet
        node={{ path: "postDetail.threadSheet" }}
        open
        onOpenChange={() => {}}
        post={POST}
        store={fakeIdentityStore({ keyOnDevice: true })}
        landOn="r1"
      />,
      { writeSigner: fakeWriteSigner() },
    );
    const landed = await screen.findByTestId("post-comment-r1");
    await waitFor(() => expect(document.activeElement).toBe(landed));
    expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.removalMark", "r1"))).toHaveTextContent(line);
  });
});
