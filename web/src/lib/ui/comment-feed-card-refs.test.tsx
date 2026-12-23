import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { byNode } from "@/test/data-node";
import { gqlLink, startMswServer } from "@/test/msw";
import { profileComment } from "@/test/profile-comment";
import { renderWithProviders } from "@/test/providers";
import { CommentFeedCard, type CommentFeedView } from "./comment-feed-card";

const router = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: router.push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

function topic(name: string) {
  return {
    __typename: "TopicClaim",
    hashtag: {
      __typename: "Hashtag",
      id: `ht-${name}`,
      name: { __typename: "ModeratedText", value: name, status: "NORMAL" },
    },
    relevance: 0.4,
    confidence: 0.9,
    pending: false,
  };
}

/** Which comment's citations were read, in order. */
const reads: string[] = [];

const server = startMswServer(
  gqlLink.query("CommentReferences", ({ variables }) => {
    reads.push(String(variables.id));
    return HttpResponse.json({
      data: {
        comment: {
          __typename: "Comment",
          id: variables.id,
          references: [
            {
              __typename: "ReferenceClaim",
              targetId: "l1-u-ada",
              relevance: 0.4,
              support: -0.2,
              withdrawalCost: 1,
              pending: false,
              target: {
                __typename: "User",
                id: "u-ada",
                handle: "ada",
                displayName: { __typename: "ModeratedText", value: "Ada" },
              },
            },
          ],
        },
      },
    });
  }),
);

function mount(host: string, tagHere: string | null = null) {
  const comment = profileComment("c1", {
    topics: [topic("alpha"), topic("beta"), topic("gamma")],
    referenceCount: 1,
  }) as unknown as CommentFeedView;
  return renderWithProviders(
    <CommentFeedCard
      comment={comment}
      from={host}
      testId="card"
      node={{ path: `${host === "tag:alpha" ? "tagPage" : host}.commentCard`, key: "c1" }}
      tagHere={tagHere}
      onNotify={() => {}}
      onLinkCopied={() => {}}
    />,
  );
}

function openSheet(): HTMLElement {
  const sheets = screen.getAllByRole("dialog", { hidden: true }).filter((dialog) => dialog.hasAttribute("open"));
  expect(sheets).toHaveLength(1);
  return sheets[0]!;
}

// History.md:51, Saved.md:29, ProfileComments.md:11, TagPage.md:35 and the
// feed's own card (LadderTopics.md:17): a tap on a comment card's tags line
// counts raises the comment's tags-and-references sheet over the host, as a
// feed card's count opens the post's.
describe("CommentFeedCard's tags-and-references sheet", () => {
  beforeEach(() => {
    reads.length = 0;
    router.push.mockReset();
    server.resetHandlers();
  });

  it.each([
    ["history", "history.commentCard"],
    ["saved", "saved.commentCard"],
    ["profile.comments", "profile.comments.commentCard"],
    ["feed", "feed.commentCard"],
    ["tag:alpha", "tagPage.commentCard"],
  ])("opens from the counts on %s's card, reading the comment's citations", async (host, card) => {
    mount(host);
    const counts = screen.getByTestId(`${card}.tagsLine.counts`);
    fireEvent.click(counts);

    const sheet = openSheet();
    expect(within(sheet).getByText("Tags & references")).toBeInTheDocument();
    for (const name of ["alpha", "beta", "gamma"]) {
      expect(within(sheet).getByTestId(byNode("postDetail.refsSheet.tag", name))).toBeInTheDocument();
    }
    // The rows are the comment's own, read by id as the sheet rose.
    expect(await within(sheet).findByTestId(byNode("postDetail.refsSheet.reference", "1"))).toHaveTextContent("@ada");
    expect(reads).toEqual(["c1"]);
    // The counts are a door of their own: the card's place is not opened.
    expect(router.push).not.toHaveBeenCalled();
  });

  // TagPage.md:45 — over the tag page, the page's own tag row changes nothing;
  // another tag's row opens that tag's page (:45).
  it("leaves the tag page's own tag row inert in the sheet raised over it", async () => {
    mount("tag:alpha", "alpha");
    fireEvent.click(screen.getByTestId("tagPage.commentCard.tagsLine.counts"));
    const sheet = openSheet();
    expect(within(sheet).getByTestId(byNode("postDetail.refsSheet.tag", "alpha")).tagName).not.toBe("A");
    expect(within(sheet).getByTestId(byNode("postDetail.refsSheet.tag", "beta"))).toHaveAttribute(
      "href",
      expect.stringContaining("/topics/beta"),
    );
    await waitFor(() => expect(reads).toEqual(["c1"]));
  });

  // PostDetail.md:75, TagPage.md:91 (jakob 2026-12-15): Back to the comments is
  // for the thread only; a comment card on a list names its list, so a door out
  // of the sheet raised over it carries the list's origin, never the comments'.
  it.each(["saved", "history"])("gives a door out of %s's comment card the list's own origin", async (host) => {
    mount(host);
    fireEvent.click(screen.getByTestId(`${host}.commentCard.tagsLine.counts`));
    const href = within(openSheet()).getByTestId(byNode("postDetail.refsSheet.tag", "beta")).getAttribute("href");
    expect(href).toBe(`/topics/beta?from=${host}`);
    await waitFor(() => expect(reads).toEqual(["c1"]));
  });
});

// PostDetail.md:75: "a comment card on a list taking its list's own label
// (jakob 2026-12-15)" — a post its sheets open names the list.
describe("a post opened through a list's comment card names the list", () => {
  it.each(["history", "saved", "feed", "tag:alpha"])("through its references: %s", async (host) => {
    server.use(
      gqlLink.query("CommentReferences", ({ variables }) =>
        HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: variables.id,
              references: [
                {
                  __typename: "ReferenceClaim",
                  targetId: "l1-p-salt",
                  relevance: 0.4,
                  support: 0.2,
                  withdrawalCost: 1,
                  pending: false,
                  target: {
                    __typename: "Post",
                    id: "p-salt",
                    title: { __typename: "ModeratedText", value: "Salt maps", status: "NORMAL" },
                    content: { __typename: "ModeratedText", value: "words", status: "NORMAL" },
                    author: { __typename: "User", handle: "sol" },
                  },
                },
              ],
            },
          },
        }),
      ),
    );
    mount(host);
    fireEvent.click(screen.getByTestId(`${host === "tag:alpha" ? "tagPage" : host}.commentCard.tagsLine.counts`));
    const row = await within(openSheet()).findByTestId(byNode("postDetail.refsSheet.reference", "1"));
    expect(row.closest("a") ?? row).toHaveAttribute("href", `/posts/p-salt?from=${encodeURIComponent(host)}`);
  });
});
