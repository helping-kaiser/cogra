// A HIDDEN PERSON IN AN OPEN THREAD, compiled from ReplyEntry.md:61-71 and
// CommentMenu.md:11-21, :51. The server below pages a thread the way the API
// does and is asked both ways: once still serving a hidden person's comments
// in its pages, once leaving them out and answering them by id alone. What the
// reader meets is the same either way.

import { useState } from "react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PostView } from "@/lib/api/content-api";
import { createTokenStore } from "@/lib/session/token-store";
import { byNode } from "@/test/data-node";
import { hiddenPage } from "@/test/hidden";
import { fakeIdentityStore } from "@/test/identity";
import { setsPageVisibility } from "@/test/media-env";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { stanceHandlers } from "@/test/stance";
import { CommentsSheet } from "./comments-sheet";
import { forgetThread, recallThread, type HeldThread } from "./thread-memory";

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

type Said = {
  id: string;
  by: string;
  /** Minutes into the thread; later is newer. */
  at: number;
  under?: string;
  /** The post it answers, where that is not `p1`. */
  on?: string;
};

type World = {
  said: Said[];
  hidden: Set<string>;
  /** The pages and counts leave the reader's hidden people out. */
  leavesOut: boolean;
  pageSize: number;
  failUnhide: boolean;
  threadReads: number;
  byId: string[];
};

function world(leavesOut: boolean, said: Said[], over: Partial<World> = {}): World {
  const it: World = {
    said,
    hidden: new Set(),
    leavesOut,
    pageSize: 20,
    failUnhide: false,
    threadReads: 0,
    byId: [],
    ...over,
  };
  server.use(...answers(it));
  return it;
}

const text = (value: string) => ({ __typename: "ModeratedText", value, status: "NORMAL" });

/** Direct children of `parent` (null: the post) in the thread's order. */
function children(w: World, parent: string | null): Said[] {
  const rows = w.said
    .filter((c) => (c.under ?? null) === parent && c.on === undefined)
    .filter((c) => !w.leavesOut || !w.hidden.has(c.by));
  return rows.sort((a, b) => (parent === null ? b.at - a.at : a.at - b.at));
}

function node(w: World, c: Said) {
  return {
    __typename: "Comment",
    id: c.id,
    content: text(`words of ${c.id}`),
    attachments: [],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: { __typename: "User", id: c.by, handle: c.by, displayName: { __typename: "ModeratedText", value: c.by }, avatar: null },
    createdAt: new Date(Date.UTC(2026, 7, 12, 10, c.at)).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 7, 12, 10, c.at)).toISOString(),
    landing: { __typename: "Landing", state: "LANDED" },
    moderationStatus: "NORMAL",
    removal: null,
    genesisRecordId: `rec-${c.id}`,
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: [],
    referenceCount: 0,
    viewerBookmarkedAt: null,
    replies: { __typename: "CommentConnection", totalCount: children(w, c.id).length },
  };
}

function connection(w: World, parent: string | null, after: unknown) {
  const rows = children(w, parent);
  // A cursor names a place in the order, so it still answers when the row it
  // was taken from is no longer served.
  const mark = typeof after === "string" ? w.said.find((c) => c.id === after) : undefined;
  const from =
    mark === undefined ? rows : rows.filter((c) => (parent === null ? c.at < mark.at : c.at > mark.at));
  const page = from.slice(0, w.pageSize);
  return {
    __typename: "CommentConnection",
    totalCount: rows.length,
    edges: page.map((c) => ({ __typename: "CommentEdge", node: node(w, c) })),
    pageInfo: {
      __typename: "PageInfo",
      hasNextPage: from.length > page.length,
      endCursor: page.at(-1)?.id ?? null,
    },
  };
}

function targetOf(c: Said) {
  return c.under === undefined ? { __typename: "Post", id: c.on ?? "p1" } : { __typename: "Comment", id: c.under };
}

function answers(w: World) {
  const find = (id: unknown) => w.said.find((c) => c.id === id);
  return [
    gqlLink.query("PostComments", ({ variables }) => {
      w.threadReads += 1;
      return HttpResponse.json({
        data: { post: { __typename: "Post", id: "p1", comments: connection(w, null, variables.after) } },
      });
    }),
    gqlLink.query("CommentReplies", ({ variables }) =>
      HttpResponse.json({
        data: {
          comment: {
            __typename: "Comment",
            id: variables.id,
            replies: connection(w, String(variables.id), variables.after),
          },
        },
      }),
    ),
    gqlLink.query("CommentParent", ({ variables }) => {
      const c = find(variables.id);
      return HttpResponse.json({
        data: { comment: c === undefined ? null : { __typename: "Comment", id: c.id, target: targetOf(c) } },
      });
    }),
    gqlLink.query("ThreadComment", ({ variables }) => {
      const c = find(variables.id);
      w.byId.push(String(variables.id));
      return HttpResponse.json({
        data: { comment: c === undefined ? null : { ...node(w, c), target: targetOf(c) } },
      });
    }),
    gqlLink.query("HiddenActorsPage", () =>
      HttpResponse.json(
        hiddenPage([...w.hidden].map((id) => ({ id, handle: id, displayName: id, hiddenAt: "2026-10-01T00:00:00Z" }))),
      ),
    ),
    gqlLink.mutation("HideActor", ({ variables }) => {
      w.hidden.add(String(variables.actor));
      return HttpResponse.json({
        data: {
          hideActor: {
            __typename: "HideActorPayload",
            hidden: { __typename: "HiddenActorEdge", hiddenAt: "2026-10-13T12:00:00Z" },
            userErrors: [],
          },
        },
      });
    }),
    gqlLink.mutation("UnhideActor", ({ variables }) => {
      if (w.failUnhide) {
        return HttpResponse.json({
          data: null,
          errors: [{ message: "unreachable", extensions: { code: "INTERNAL" } }],
        });
      }
      w.hidden.delete(String(variables.actor));
      return HttpResponse.json({
        data: { unhideActor: { __typename: "UnhideActorPayload", ok: true, userErrors: [] } },
      });
    }),
  ];
}

const POST = {
  __typename: "Post",
  id: "p1",
  title: text("The title"),
  description: text(""),
  content: text("The body"),
  author: null,
  comments: { __typename: "CommentConnection", totalCount: 0 },
} as unknown as PostView;

function Thread({
  landOn = null,
  resume = null,
  onCount,
}: {
  landOn?: string | null;
  resume?: HeldThread | null;
  onCount?: (total: number) => void;
}) {
  const [open, setOpen] = useState(true);
  const [pulls, setPulls] = useState(0);
  return (
    <>
      <button data-testid="raise" onClick={() => setOpen(true)} />
      <button data-testid="pull" onClick={() => setPulls((n) => n + 1)} />
      <CommentsSheet
        node={{ path: "postDetail.threadSheet" }}
        open={open}
        onOpenChange={setOpen}
        post={POST}
        store={fakeIdentityStore({ keyOnDevice: true })}
        landOn={landOn}
        resume={resume}
        onCount={onCount}
        refreshToken={pulls}
      />
    </>
  );
}

function open(props: Parameters<typeof Thread>[0] = {}, reader: string | null = "me") {
  const store = createTokenStore();
  if (reader !== null) store.save({ accessToken: "a", refreshToken: "r", accountId: reader });
  return renderWithProviders(<Thread {...props} />, { store, writeSigner: fakeWriteSigner() });
}

/** The comments on screen, in the order they stand. */
function standing(): string[] {
  return screen.queryAllByTestId(/^post-comment-/).map((li) => li.getAttribute("data-testid")!.slice("post-comment-".length));
}

const stands = (...ids: string[]) => waitFor(() => expect(standing()).toEqual(ids));

function hideRow(id: string): HTMLElement {
  fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", id)));
  return within(screen.getByTestId(`comment-menu-${id}-sheet-body`)).getByTestId("postDetail.menuSheet.hide");
}

const undo = () => fireEvent.click(screen.getByTestId("postDetail.snackbar.action"));

/** Every read a tap set off has answered and landed. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

const THREAD: Said[] = [
  { id: "c1", by: "ada", at: 1 },
  { id: "b1", by: "bob", at: 2 },
  { id: "b1-own", by: "me", at: 3, under: "b1" },
  { id: "b1-ada", by: "ada", at: 4, under: "b1" },
  { id: "b1-bob", by: "bob", at: 5, under: "b1" },
  { id: "c2", by: "ada", at: 6 },
  { id: "c2-bob", by: "bob", at: 7, under: "c2" },
  { id: "c2-cy", by: "cy", at: 8, under: "c2" },
  { id: "b2", by: "bob", at: 9 },
  { id: "c3", by: "cy", at: 10 },
];

describe.each([
  ["an API that still serves hidden people's comments", false],
  ["an API that leaves hidden people's comments out", true],
])("a hidden person in the thread, against %s", (_, leavesOut) => {
  // CommentMenu.md:11; ReplyEntry.md:61, :65.
  it("a hide takes their comments out at once, every reply under them too, and they stay out", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })));
    open();
    await stands("c3", "b2", "c2", "b1", "c1");
    fireEvent.click(screen.getByTestId("replies-more-b1"));
    await stands("c3", "b2", "c2", "b1", "b1-own", "b1-ada", "b1-bob", "c1");
    fireEvent.click(hideRow("b2"));
    // At the tap, before the server has answered.
    expect(standing()).toEqual(["c3", "c2", "c1"]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await screen.findByTestId("postDetail.snackbar")).toHaveTextContent("@bob is hidden.");
    await settle();
    expect(standing()).toEqual(["c3", "c2", "c1"]);
  });

  // CommentMenu.md:51; RowSigning.md:47 (undo answers at the tap); ReplyEntry.md:19.
  it("Undo brings them back at the tap, in their old places, the branch still unfolded", async () => {
    const w = world(leavesOut, THREAD.map((c) => ({ ...c })));
    open();
    await stands("c3", "b2", "c2", "b1", "c1");
    fireEvent.click(screen.getByTestId("replies-more-b1"));
    fireEvent.click(screen.getByTestId("replies-more-c2"));
    const whole = ["c3", "b2", "c2", "c2-bob", "c2-cy", "b1", "b1-own", "b1-ada", "b1-bob", "c1"];
    await stands(...whole);
    fireEvent.click(hideRow("b2"));
    expect(standing()).toEqual(["c3", "c2", "c2-cy", "c1"]);
    await waitFor(() => expect(w.hidden.has("bob")).toBe(true));
    await settle();
    undo();
    expect(standing()).toEqual(whole);
    await waitFor(() => expect(w.hidden.size).toBe(0));
    await settle();
    expect(standing()).toEqual(whole);
  });

  // The hide's re-read and an Undo that overtakes it never leave a half thread.
  it("an Undo tapped while the hide is on its way ends on the whole thread", async () => {
    const w = world(leavesOut, THREAD.map((c) => ({ ...c })));
    open();
    await stands("c3", "b2", "c2", "b1", "c1");
    fireEvent.click(hideRow("b2"));
    undo();
    expect(standing()).toEqual(["c3", "b2", "c2", "b1", "c1"]);
    await settle();
    expect(w.hidden.size).toBe(0);
    expect(standing()).toEqual(["c3", "b2", "c2", "b1", "c1"]);
  });

  // FeedHidden.md:13's shape, on the comment the hide was made from.
  it("an Undo that does not go through brings back its row alone, with the line and Retry", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })), { failUnhide: true });
    open();
    await stands("c3", "b2", "c2", "b1", "c1");
    fireEvent.click(hideRow("b2"));
    await settle();
    undo();
    const line = await screen.findByTestId("comment-b2-row-line");
    expect(line).toHaveTextContent("That didn't go through.");
    expect(standing()).toEqual(["c3", "b2", "c2", "c1"]);
  });

  // ReplyEntry.md:67, :71; CommentMenu.md:17.
  it("a door at a hidden person's comment lands on it in its place, their others out", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })), { hidden: new Set(["bob"]) });
    open({ landOn: "b1" });
    await waitFor(() => expect(screen.getByTestId("post-comment-b1")).toHaveFocus());
    await settle();
    expect(standing()).toEqual(["c3", "c2", "b1", "c1"]);
    expect(hideRow("b1")).toHaveTextContent("Unhide @bob");
  });

  // ReplyEntry.md:69, :71 — the branch stands with the comment it hangs from.
  it("a door into the branch under a hidden person's comment stands the branch and that comment", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })), { hidden: new Set(["bob"]) });
    open({ landOn: "b1-own" });
    await waitFor(() => expect(screen.getByTestId("post-comment-b1-own")).toHaveFocus());
    await settle();
    expect(standing()).toEqual(["c3", "c2", "b1", "b1-own", "b1-ada", "c1"]);
  });

  it("a door at a hidden person's reply stands it in its branch", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })), { hidden: new Set(["bob"]) });
    open({ landOn: "c2-bob" });
    await waitFor(() => expect(screen.getByTestId("post-comment-c2-bob")).toHaveFocus());
    await settle();
    expect(standing()).toEqual(["c3", "c2", "c2-bob", "c2-cy", "c1"]);
  });

  it("a door at a hidden person's reply under another of theirs stands them both", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })), { hidden: new Set(["bob"]) });
    open({ landOn: "b1-bob" });
    await waitFor(() => expect(screen.getByTestId("post-comment-b1-bob")).toHaveFocus());
    await settle();
    expect(standing()).toEqual(["c3", "c2", "b1", "b1-own", "b1-ada", "b1-bob", "c1"]);
  });

  // The place holds across pages: the landing reads as far as the comment's
  // own place, and the pages after it follow it.
  it("a comment pages down stands between its neighbours, and the next page follows it", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })), { hidden: new Set(["bob"]), pageSize: 1 });
    open({ landOn: "b1" });
    await waitFor(() => expect(screen.getByTestId("post-comment-b1")).toHaveFocus());
    await settle();
    expect(standing().filter((id) => id !== "c1")).toEqual(["c3", "c2", "b1"]);
    while (screen.queryByTestId("post-more-comments") !== null) {
      fireEvent.click(screen.getByTestId("post-more-comments"));
      await settle();
    }
    expect(standing()).toEqual(["c3", "c2", "b1", "c1"]);
  });

  // CommentMenu.md:11 — hidden from the thread it was opened at, it leaves.
  it("hiding the person whose comment the thread was opened at takes it out", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })));
    open({ landOn: "b1" });
    await waitFor(() => expect(screen.getByTestId("post-comment-b1")).toHaveFocus());
    fireEvent.click(hideRow("b1"));
    expect(standing()).toEqual(["c3", "c2", "c1"]);
    await settle();
    expect(standing()).toEqual(["c3", "c2", "c1"]);
  });

  // ReplyEntry.md:61's GIVEN — a thread raised again by its count has no door.
  it("closed and raised again by its count, the thread no longer holds the door's comment", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })), { hidden: new Set(["bob"]) });
    open({ landOn: "b1" });
    await waitFor(() => expect(screen.getByTestId("post-comment-b1")).toHaveFocus());
    act(() => (screen.getByTestId("postDetail.threadSheet") as HTMLDialogElement).close());
    await waitFor(() => expect(screen.getByTestId("postDetail.threadSheet")).not.toHaveAttribute("open"));
    fireEvent.click(screen.getByTestId("raise"));
    await stands("c3", "c2", "c1");
  });

  it("a pull keeps the comment the door reached, and its branch", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })), { hidden: new Set(["bob"]) });
    open({ landOn: "b1-own" });
    await waitFor(() => expect(screen.getByTestId("post-comment-b1-own")).toHaveFocus());
    fireEvent.click(screen.getByTestId("pull"));
    await settle();
    expect(standing()).toEqual(["c3", "c2", "b1", "b1-own", "b1-ada", "c1"]);
  });

  // The hidden set is read again when the tab is shown.
  it("a hide made in another tab takes them out when this one is shown again", async () => {
    const w = world(leavesOut, THREAD.map((c) => ({ ...c })));
    open();
    await stands("c3", "b2", "c2", "b1", "c1");
    await settle();
    w.hidden.add("bob");
    act(() => setsPageVisibility("visible"));
    await stands("c3", "c2", "c1");
    w.hidden.clear();
    act(() => setsPageVisibility("visible"));
    await stands("c3", "b2", "c2", "b1", "c1");
  });

  // Old rows and new pages: what was loaded stays loaded, once each.
  it("the pages a reader had loaded stay loaded across a hide and its Undo", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })), { pageSize: 2 });
    open();
    await stands("c3", "b2");
    fireEvent.click(screen.getByTestId("post-more-comments"));
    await stands("c3", "b2", "c2", "b1");
    fireEvent.click(hideRow("b2"));
    await settle();
    expect(standing().slice(0, 2)).toEqual(["c3", "c2"]);
    undo();
    await settle();
    expect(standing().slice(0, 4)).toEqual(["c3", "b2", "c2", "b1"]);
    if (screen.queryByTestId("post-more-comments") !== null) {
      fireEvent.click(screen.getByTestId("post-more-comments"));
    }
    await stands("c3", "b2", "c2", "b1", "c1");
  });

  it("a guest hides nobody: a door lands and every comment stands", async () => {
    world(leavesOut, THREAD.map((c) => ({ ...c })));
    open({ landOn: "b1" }, null);
    await waitFor(() => expect(screen.getByTestId("post-comment-b1")).toHaveFocus());
    expect(standing()).toEqual(["c3", "b2", "c2", "b1", "c1"]);
  });
});

// ReplyEntry.md:63 — both numbers are the server's, so both are read again.
it("a hide and its Undo re-read the thread's total and an unopened branch's count", async () => {
  world(true, THREAD.map((c) => ({ ...c })));
  const onCount = vi.fn();
  open({ onCount });
  await stands("c3", "b2", "c2", "b1", "c1");
  expect(onCount).toHaveBeenLastCalledWith(5);
  expect(screen.getByTestId("replies-more-c2")).toHaveTextContent("View 2 replies");
  fireEvent.click(hideRow("b2"));
  await waitFor(() => expect(onCount).toHaveBeenLastCalledWith(3));
  await waitFor(() => expect(screen.getByTestId("replies-more-c2")).toHaveTextContent("View 1 reply"));
  undo();
  await waitFor(() => expect(onCount).toHaveBeenLastCalledWith(5));
  await waitFor(() => expect(screen.getByTestId("replies-more-c2")).toHaveTextContent("View 2 replies"));
});

// A link can name a comment of another post: it never stands in this thread.
it("a comment of another post is not stood in the thread", async () => {
  const w = world(true, [...THREAD, { id: "x1", by: "bob", at: 4, on: "p2" }], { hidden: new Set(["bob"]) });
  open({ landOn: "x1" });
  await stands("c3", "c2", "c1");
  await waitFor(() => expect(w.byId).toEqual(["x1"]));
  await settle();
  expect(standing()).toEqual(["c3", "c2", "c1"]);
});

// A door out of the thread and back raises it as it was left.
it("back from a door out of the thread, the comment it was opened at still stands", async () => {
  world(true, THREAD, { hidden: new Set(["bob"]) });
  const { unmount } = open({ landOn: "b1" });
  await waitFor(() => expect(screen.getByTestId("post-comment-b1")).toHaveFocus());
  await settle();
  const author = screen.getByTestId("post-comment-b1").querySelector<HTMLAnchorElement>('a[href*="from="]')!;
  fireEvent.click(author);
  const held = recallThread({ reader: "me", postId: "p1", landOn: "b1", from: null });
  expect(held).not.toBeNull();
  unmount();
  open({ resume: held });
  await stands("c3", "c2", "b1", "c1");
  await settle();
  expect(standing()).toEqual(["c3", "c2", "b1", "c1"]);
});

it("the re-read after a hide refreshes a token that no longer holds, thread and branch alike", async () => {
  world(true, THREAD.map((c) => ({ ...c })));
  open();
  await stands("c3", "b2", "c2", "b1", "c1");
  fireEvent.click(screen.getByTestId("replies-more-c2"));
  await stands("c3", "b2", "c2", "c2-bob", "c2-cy", "b1", "c1");
  const asked: { read: string; bearer: string | null }[] = [];
  const refusedFirst = (read: string) =>
    gqlLink.query(read, ({ request }) => {
      const bearer = request.headers.get("authorization");
      asked.push({ read, bearer });
      return bearer === "Bearer a"
        ? HttpResponse.json({ data: null, errors: [{ message: "authentication required", extensions: { code: "UNAUTHENTICATED" } }] })
        : undefined;
    });
  server.use(
    refusedFirst("PostComments"),
    refusedFirst("CommentReplies"),
    gqlLink.mutation("RefreshSession", () =>
      HttpResponse.json({
        data: { refreshSession: { auth: { accessToken: "minted", refreshToken: "r2", user: { id: "me" } }, userErrors: [] } },
      }),
    ),
  );
  fireEvent.click(hideRow("b2"));
  await waitFor(() => {
    for (const read of ["PostComments", "CommentReplies"]) {
      expect(asked.filter((ask) => ask.read === read).map((ask) => ask.bearer)).toEqual(["Bearer a", "Bearer minted"]);
    }
  });
});
