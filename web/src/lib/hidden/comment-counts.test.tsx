// THE COMMENT COUNT ON A CARD COUNTS WHAT ITS READER CAN SEE (ReplyEntry.md:63):
// after a hide, and after its Undo, a card on screen reads its number again,
// whatever surface drew it.

import { useEffect, useState } from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useApolloClient } from "@apollo/client/react";
import { HttpResponse } from "msw/http";
import { expect, it, vi } from "vitest";

import type { PostView } from "@/lib/api/content-api";
import { fetchFeedWindow } from "@/lib/api/feed-api";
import { createTokenStore } from "@/lib/session/token-store";
import { PostCard } from "@/lib/ui/post-card";
import { hiddenHandlers, hiddenLog } from "@/test/hidden";
import { intersect } from "@/test/media-env";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { stanceHandlers } from "@/test/stance";
import { useHiddenSet } from "./provider";

const server = startMswServer(...stanceHandlers());

const text = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });

function post(id: string, count: number) {
  return {
    __typename: "Post",
    id,
    title: text(id),
    description: text(null),
    content: text("body"),
    attachments: [],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: { __typename: "User", id: "u1", handle: "ada", displayName: text("Ada"), avatar: null },
    createdAt: "2026-08-12T10:00:00Z",
    updatedAt: "2026-08-12T10:00:00Z",
    landing: { __typename: "Landing", state: "LANDED" },
    moderationStatus: "NORMAL",
    removal: null,
    genesisRecordId: `rec-${id}`,
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: [],
    referenceCount: 0,
    viewerBookmarkedAt: null,
    comments: { __typename: "CommentConnection", totalCount: count },
  };
}

/** A list of cards and one row that hides and unhides a person. */
function List() {
  const client = useApolloClient();
  const hidden = useHiddenSet();
  const [posts, setPosts] = useState<readonly PostView[]>([]);
  useEffect(() => {
    void fetchFeedWindow(client, ["p1", "p2"]).then((outcome) => {
      if (outcome.kind === "success") setPosts(outcome.value as unknown as PostView[]);
    });
  }, [client]);
  return (
    <>
      <button
        data-testid="hide"
        onClick={() =>
          hidden.hide({ id: "bob", handle: "bob", displayName: "Bob", avatarUrl: null, redacted: false }, "row")
        }
      />
      <button data-testid="unhide" onClick={() => hidden.unhide("bob", "row")} />
      {posts.map((each) => (
        <PostCard
          key={each.id}
          post={each}
          href={`/posts/${each.id}`}
          testId={each.id}
          authorTestId={`${each.id}-author`}
          stanceTestId={`${each.id}-stance`}
          comments={each.comments.totalCount}
          onOpenComments={vi.fn()}
          onLinkCopied={vi.fn()}
        />
      ))}
    </>
  );
}

function answers(counts: Record<string, number>, reads: string[]) {
  return [
    gqlLink.query("Feed", () =>
      HttpResponse.json({
        data: {
          feed: {
            __typename: "FeedConnection",
            edges: Object.entries(counts).map(([id, count]) => ({ __typename: "FeedEdge", node: post(id, count) })),
          },
        },
      }),
    ),
    gqlLink.query("PostCommentCount", ({ variables }) => {
      const id = String(variables.id);
      reads.push(id);
      return HttpResponse.json({
        data: {
          post: {
            __typename: "Post",
            id,
            comments: { __typename: "CommentConnection", totalCount: counts[id] ?? 0 },
          },
        },
      });
    }),
  ];
}

function mount() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "me" });
  return renderWithProviders(<List />, { store, writeSigner: fakeWriteSigner() });
}

const count = (id: string) => screen.getByTestId(`${id}-comments`).getAttribute("aria-label");

it("a hide and an unhide re-read the comment count of every card on screen", async () => {
  const counts = { p1: 5, p2: 2 };
  const reads: string[] = [];
  const log = hiddenLog();
  server.use(...answers(counts, reads), ...hiddenHandlers(log));
  mount();
  await waitFor(() => expect(screen.getByTestId("p1-comments")).toBeInTheDocument());
  expect(count("p1")).toBe("5 comments");
  expect(reads).toEqual([]);

  counts.p1 = 3;
  fireEvent.click(screen.getByTestId("hide"));
  await waitFor(() => expect(log.hides).toHaveLength(1));
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  // A card nobody is looking at asks nothing.
  expect(reads).toEqual([]);
  act(() => intersect(true));
  await waitFor(() => expect(count("p1")).toBe("3 comments"));
  expect([...reads].sort()).toEqual(["p1", "p2"]);
  expect(count("p2")).toBe("2 comments");

  counts.p1 = 5;
  fireEvent.click(screen.getByTestId("unhide"));
  await waitFor(() => expect(log.unhides).toHaveLength(1));
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  act(() => intersect(true));
  await waitFor(() => expect(count("p1")).toBe("5 comments"));
});

it("a hide that did not go through re-reads nothing", async () => {
  const reads: string[] = [];
  const log = hiddenLog();
  server.use(...answers({ p1: 5, p2: 2 }, reads), ...hiddenHandlers(log, { failHide: true }));
  mount();
  await waitFor(() => expect(screen.getByTestId("p1-comments")).toBeInTheDocument());
  fireEvent.click(screen.getByTestId("hide"));
  await waitFor(() => expect(log.hides).toHaveLength(1));
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  act(() => intersect(true));
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  expect(reads).toEqual([]);
  expect(count("p1")).toBe("5 comments");
});

it("a count read again with a token that no longer holds is read with the refreshed one", async () => {
  const counts = { p1: 5, p2: 2 };
  const log = hiddenLog();
  server.use(...answers(counts, []), ...hiddenHandlers(log));
  mount();
  await waitFor(() => expect(screen.getByTestId("p1-comments")).toBeInTheDocument());
  counts.p1 = 3;
  fireEvent.click(screen.getByTestId("hide"));
  await waitFor(() => expect(log.hides).toHaveLength(1));
  server.use(
    gqlLink.query("PostCommentCount", ({ request }) =>
      request.headers.get("authorization") === "Bearer a"
        ? HttpResponse.json({ data: null, errors: [{ message: "authentication required", extensions: { code: "UNAUTHENTICATED" } }] })
        : undefined,
    ),
    gqlLink.mutation("RefreshSession", () =>
      HttpResponse.json({
        data: { refreshSession: { auth: { accessToken: "minted", refreshToken: "r2", user: { id: "me" } }, userErrors: [] } },
      }),
    ),
  );
  act(() => intersect(true));
  await waitFor(() => expect(count("p1")).toBe("3 comments"));
});
