// The post edit, one screen and one batch — the EditCompose family's sidecars
// compiled to behavior (design/designs/canonical/behavior/EditCompose.md,
// EditComposeUnchanged.md, EditWords.md, EditPicked.md, EditActs.md). No Edit*
// board is registered yet (feed-card-rework §16), so these pin behavior by test
// id; the structural diff waits on registration.

import { InMemoryCache } from "@apollo/client";
import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { ActNotLandedNotice } from "@/app/feed/compose-notice";
import { FeedPostFragmentDoc, type FeedPostFragment } from "@/__generated__/graphql";
import { readCachedPost } from "@/lib/api/content-api";
import type { UserError } from "@/lib/api/outcome";
import type { WriteResult } from "@/lib/signing/write-signer";
import { forgetHeldEdits } from "@/lib/compose/edit-restore-hold";
import { listDidntSignRows, resetDidntSignForTests, sweepDidntSignRows } from "@/lib/didnt-sign/rows";
import { createTokenStore } from "@/lib/session/token-store";
import { postBackingHandler } from "@/test/backing";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore, holdKeyRead } from "@/test/identity";
import { meAttachedElsewhere, meHandler } from "@/test/invites";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { backupAnswers, forgetTheLostLock, KEY_GONE_LAW, loseTheLock, NO_BACKUP_LAW } from "@/test/key-gone";
import { gqlLink, startMswServer } from "@/test/msw";
import { echoedMedia } from "@/test/media-echo";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { citable, fateById, graphIdsWithout, stagedEdit, stagedWriteState, viewerStagedWrites } from "@/test/staged-edits";
import { PINNED_PAGE_STILL } from "@/lib/ui2/screen-layer";
import { TITLE_MAX_CHARS } from "@/lib/compose/wizard";
import { PostEditRoute, SLOW_SIGNING_MS } from "./post-edit-route";
import { EDIT_LEAVE_LABEL } from "./post-edit-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams("post=p1"),
}));

// No other edit of the post is staged, unless a test says so.
const server = startMswServer(viewerStagedWrites());

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

function writes(count: number, family = "PUBLISH") {
  return Array.from({ length: count }, (_, i) => ({
    __typename: "PreparedWrite",
    id: `w${i}`,
    family,
    canonicalProposal: "cHJvcG9zYWw=",
    gcAfterEpochs: 8,
  }));
}

function editPrepared(count = 1) {
  return {
    preparePostEdit: {
      __typename: "PrepareContentPayload",
      node: "p1",
      writes: writes(count),
      userErrors: [],
    },
  };
}

function topicClaim(name: string, relevance = 0.1, confidence = 1) {
  return {
    __typename: "TopicClaim",
    hashtag: {
      __typename: "Hashtag",
      id: `ht-${name}`,
      name: { __typename: "ModeratedText", value: name, status: "NORMAL" },
    },
    relevance,
    confidence,
    pending: false,
  };
}

function referenceClaim(id: string, handle: string, withdrawalCost = 1) {
  return {
    __typename: "ReferenceClaim",
    targetId: `l1-${id}`,
    relevance: 0.1,
    support: 0.1,
    withdrawalCost,
    rawRelevance: 0.1,
    rawSupport: 0.1,
    pending: false,
    target: {
      __typename: "User",
      id,
      handle,
      displayName: { __typename: "ModeratedText", value: handle },
    },
  };
}

function attachment(id: string, altText: string | null = null) {
  return {
    __typename: "MediaAttachment",
    id,
    url: `https://media.test/${id}.webp`,
    altText,
    status: "NORMAL",
    mimeType: "image/webp",
    options: { __typename: "MediaOptions", aspectRatio: "1:1", durationMs: null },
    coverMedia: null,
    coverTaken: false,
  };
}

function editablePost({
  topics = [] as ReturnType<typeof topicClaim>[],
  references = [] as ReturnType<typeof referenceClaim>[],
  attachments = [] as Record<string, unknown>[],
  description = null as string | null,
  license = { attribution: 0, provenance: 0 },
} = {}) {
  const media = attachments.length > 0;
  return {
    post: {
      __typename: "Post",
      id: "p1",
      title: { __typename: "ModeratedText", value: "Old title", status: "NORMAL" },
      description: { __typename: "ModeratedText", value: description, status: "NORMAL" },
      content: { __typename: "ModeratedText", value: media ? null : "Old body", status: "NORMAL" },
      attachments,
      attachmentsStatus: "NORMAL",
      author: { __typename: "User", id: "u1", handle: "alice" },
      createdAt: "2026-08-12T10:00:00Z",
      updatedAt: "2026-08-12T10:00:00Z",
      landing: { __typename: "Landing", state: "LANDED" },
      moderationStatus: "NORMAL",
      // No removal: the node stands (api-spec.md `Post.removal`).
      removal: null,
      genesisRecordId: "rec-genesis",
      license: { __typename: "License", ...license },
      sensitiveSelfMark: false,
      sensitiveReason: null,
      topics,
      references,
      comments: {
        __typename: "CommentConnection",
        totalCount: 0,
        edges: [],
        pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
      },
    },
  };
}

/**
 * The edit's two reads. `backing` is the author's raw sum (the wizard's +0.10
 * pre-fill by default); null answers as the server does for any viewer but the
 * creator — no backing served.
 */
function serve(data: ReturnType<typeof editablePost>, { backing = 0.1 as number | null } = {}) {
  server.use(
    gqlLink.query("PostDetail", () => HttpResponse.json({ data })),
    postBackingHandler({ p1: backing }),
    // The kept placements' digests, read back by id at sign time — no
    // gallery read selects them (payload-expectation.ts).
    gqlLink.query("MediaAttachmentStatus", ({ variables }) =>
      HttpResponse.json({
        data: {
          mediaAttachment: {
            ...attachment(variables.id as string),
            state: "READY",
            failureReason: null,
            digest: "11".repeat(32),
            uploadDigest: "11".repeat(32),
          },
        },
      }),
    ),
  );
}

function draw(
  options: {
    keyOnDevice?: boolean;
    signer?: ReturnType<typeof fakeWriteSigner>;
    settlingPollMs?: number;
    from?: string;
    store?: ReturnType<typeof fakeIdentityStore>;
  } = {},
) {
  const signer = options.signer ?? fakeWriteSigner();
  renderWithProviders(
    <PostEditRoute
      postId="p1"
      from={options.from ?? null}
      store={options.store ?? fakeIdentityStore({ keyOnDevice: options.keyOnDevice ?? true })}
      settlingPollMs={options.settlingPollMs}
    />,
    { store: signedInStore(), writeSigner: signer },
  );
  return signer;
}

/** The edit's own read of where the post stands (`PostEditStanding`). */
function standing({ landed, removed = false }: { landed: boolean; removed?: boolean }) {
  return gqlLink.query("PostEditStanding", () =>
    HttpResponse.json({
      data: {
        post: {
          __typename: "Post",
          id: "p1",
          landing: { __typename: "Landing", state: landed ? "LANDED" : "PENDING" },
          removal: removed ? { __typename: "Removal", at: "2026-12-01T10:00:00Z", by: "AUTHOR" } : null,
        },
      },
    }),
  );
}

const footer = () => screen.getByTestId("postEdit.acts.line");
const sign = () => screen.getByTestId("postEdit.sign");

/** A signer whose signing legs refuse the write with `code`, as the server names it there. */
const refusingSigner = (code: UserError["code"]) =>
  fakeWriteSigner({
    signStaged: vi.fn(() =>
      Promise.resolve({ kind: "refused" as const, id: "w0", errors: [{ code, message: "", field: ["proposals", "0"] }] }),
    ),
  });

describe("PostEditRoute — the guard is the acts batch (EditComposeUnchanged)", () => {
  beforeEach(() => push.mockClear());

  it("an_empty_batch_leaves_sign_inert_and_the_footer_not_a_control", async () => {
    let prepared = false;
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => {
        prepared = true;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    const signer = draw();
    await screen.findByTestId("post-edit");
    expect(footer()).toHaveTextContent("Nothing to sign yet");
    expect(footer().tagName).not.toBe("BUTTON");
    // Visible and inert, never hidden.
    expect(sign()).toBeVisible();
    expect(sign()).toBeDisabled();
    fireEvent.click(sign());
    expect(prepared).toBe(false);
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  // Reel.md, ReelMenu.md (jakob 2026-12-16, point 29): an edit begun from the
  // stream's menu returns to that stream on that clip, no second stream; one
  // begun elsewhere lands with its way back naming where it began.
  it.each([
    ["stream:p1/saved", "/reel/p1"],
    ["tag:coast", "/posts/p1?edited=1&from=tag%3Acoast"],
    // History's and Saved's own-post menus (seam 694 point 4): the page hands
    // a clip on to the one-clip stream, which names them (reel-view.test).
    ["history", "/posts/p1?edited=1&from=history"],
    ["saved", "/posts/p1?edited=1&from=saved"],
    // Begun on the post's own page: that page again, with its own way back.
    ["post:p1", "/posts/p1?edited=1"],
    ["post:p1:saved", "/posts/p1?edited=1&from=saved"],
  ])("reel_md_point_29_an_edit_begun_at_%s_lands_at_%s", async (from, landing) => {
    serve(editablePost());
    server.use(gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })));
    draw({ from });
    const title = await screen.findByTestId("postEdit.title.input");
    fireEvent.change(title, { target: { value: "Old title, edited" } });
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith(landing));
  });

  it("a_typed_then_reverted_title_still_signs", async () => {
    let sent: Record<string, unknown> | null = null;
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", ({ variables }) => {
        sent = variables.input as Record<string, unknown>;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    const signer = draw();
    const title = await screen.findByTestId("postEdit.title.input");
    fireEvent.change(title, { target: { value: "Old title, edited" } });
    fireEvent.change(title, { target: { value: "Old title" } });
    // The first typed change staged the record, and typing it back keeps it.
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    expect(sign()).not.toBeDisabled();
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(sent).toMatchObject({ id: "p1", title: "Old title", content: "Old body", description: null });
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
  });
});

// Round 15 (PR-101): the edit's record carries THE AUTHOR'S PICK — its own
// attachment, 0.00 unless moved (PICK-IS-THE-EDGE; EditCompose.md, EditPad.md).
describe("PostEditRoute — the stage pins its footer (design/readme.md, Spacing and layout)", () => {
  it("the_fields_scroll_above_the_pinned_stack", async () => {
    serve(editablePost());
    draw();
    const stage = await screen.findByTestId("post-edit");
    // The screen's height, never a floor a long body could push past.
    expect(stage.className.split(" ")).toContain(PINNED_PAGE_STILL);
    expect(stage.className).not.toMatch(/\bmin-h-/);
    const fields = screen.getByTestId("post-edit-fields");
    expect(fields.className.split(" ")).toEqual(expect.arrayContaining(["min-h-0", "flex-1", "overflow-y-auto"]));
    // The body and the facts scroll; the stack stands outside the scroller.
    expect(fields).toContainElement(screen.getByTestId("postEdit.body"));
    // Inside the scroller no row shrinks below its own content (measured at
    // 360 × 640: shrinking rows overlapped the title and the tags).
    expect(fields.className.split(" ")).toContain("*:shrink-0");
    expect(screen.getByTestId("postEdit.body").className.split(" ")).not.toContain("min-h-0");
    expect(fields).not.toContainElement(footer());
    expect(fields).not.toContainElement(sign());
  });
});

describe("PostEditRoute — your backing (EditCompose, EditPad)", () => {
  beforeEach(() => push.mockClear());

  it("stands Your backing under the License row, with Adjust", async () => {
    serve(editablePost());
    draw();
    await screen.findByTestId("post-edit");
    const row = screen.getByTestId("postEdit.facts.backing.action").parentElement!;
    expect(within(row).getByText("Your backing")).toBeInTheDocument();
    expect(screen.getByTestId("postEdit.facts.backing.action")).toHaveTextContent("Adjust");
    const license = screen.getByTestId("postEdit.facts.license.value").parentElement!;
    expect(license.nextElementSibling).toBe(row);
    // "opinion" is the face record's word, never the authoring row's.
    expect(screen.queryByText(/your opinion/i)).not.toBeInTheDocument();
  });

  // THE LIVE READ (`Post.viewerBacking`): the row reads the backing WITH the
  // edit — clip(raw sum + pick) — and moves with a Set (EditCompose.md).
  it("reads the row off the live backing, and a Set moves it by the pick", async () => {
    serve(editablePost(), { backing: 0.1 });
    draw();
    expect(await screen.findByTestId("postEdit.facts.backing.value")).toHaveTextContent("+0.10");
    // The number is geek mode's (StanceReadout.jsx `ReadoutLine`): a `cg-exact` span.
    expect(screen.getByTestId("postEdit.facts.backing.value.exact").className).toContain("cg-exact");
    expect(screen.queryByTestId("post-edit-backing-unread")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    fireEvent.keyDown(await screen.findByTestId("post-edit-backing-pad-field-strip"), {
      key: "ArrowRight",
      shiftKey: true,
    });
    fireEvent.click(screen.getByTestId("post-edit-backing-pad-set"));
    expect(screen.getByTestId("postEdit.facts.backing.value")).toHaveTextContent("+0.30");
  });

  it("the pad reads Current backing and Backing after off the live read", async () => {
    serve(editablePost(), { backing: 0.1 });
    draw();
    await screen.findByTestId("post-edit");
    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    await screen.findByTestId("post-edit-backing-pad");
    expect(screen.getByTestId("post-edit-backing-pad-current-exact")).toHaveTextContent("+0.10");
    expect(screen.getByTestId("post-edit-backing-pad-after-exact")).toHaveTextContent("+0.10");
    expect(screen.queryByTestId("post-edit-backing-pad-cap")).not.toBeInTheDocument();
  });

  // EditPad.md: past ±1 the after is clipped and a quiet line states the total.
  it("states the raw total and the cap when the live sum is past ±1", async () => {
    serve(editablePost(), { backing: 2 });
    draw();
    expect(await screen.findByTestId("postEdit.facts.backing.value")).toHaveTextContent("+1.00");
    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    await screen.findByTestId("post-edit-backing-pad");
    expect(screen.getByTestId("post-edit-backing-pad-current-exact")).toHaveTextContent("+1.00");
    expect(screen.getByTestId("post-edit-backing-pad-after-exact")).toHaveTextContent("+1.00");
    expect(screen.getByTestId("post-edit-backing-pad-cap")).toHaveTextContent(
      "Adds up to +2.00; your feed reads it capped at +1.00.",
    );
  });

  it("Walk it all back parks against the live sum, and the edit signs that pick", async () => {
    let sent: Record<string, unknown> | null = null;
    serve(editablePost(), { backing: 0.35 });
    server.use(
      gqlLink.mutation("PreparePostEdit", ({ variables }) => {
        sent = variables.input as Record<string, unknown>;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    draw();
    await screen.findByTestId("postEdit.facts.backing.value");
    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    const walk = await screen.findByTestId("post-edit-backing-pad-walk-back");
    expect(walk).not.toBeDisabled();
    fireEvent.click(walk);
    expect(screen.getByTestId("post-edit-backing-pad-pick-exact")).toHaveTextContent("−0.35");
    expect(screen.getByTestId("post-edit-backing-pad-after-exact")).toHaveTextContent("+0.00");
    fireEvent.click(screen.getByTestId("post-edit-backing-pad-set"));
    expect(screen.getByTestId("postEdit.facts.backing.value")).toHaveTextContent("+0.00");
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(sent).toMatchObject({ pDirected: -0.35 });
  });

  it("greys Walk it all back while the live backing already nets 0.00", async () => {
    serve(editablePost(), { backing: 0 });
    draw();
    await screen.findByTestId("postEdit.facts.backing.value");
    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    expect(await screen.findByTestId("post-edit-backing-pad-walk-back")).toBeDisabled();
  });

  // No backing served — the server answers only the post's creator.
  it("stands unread when no backing is served, the walk-back greyed", async () => {
    serve(editablePost(), { backing: null });
    draw();
    await screen.findByTestId("post-edit");
    expect(screen.getByTestId("post-edit-backing-unread")).toHaveTextContent("Not readable yet");
    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    await screen.findByTestId("post-edit-backing-pad");
    expect(screen.getByTestId("post-edit-backing-pad-current-unread")).toHaveTextContent("Not readable yet");
    expect(screen.getByTestId("post-edit-backing-pad-after-unread")).toHaveTextContent("Not readable yet");
    expect(screen.getByTestId("post-edit-backing-pad-walk-back")).toBeDisabled();
  });

  it("a failed backing read leaves the readouts unread and the edit opens anyway", async () => {
    serve(editablePost());
    server.use(gqlLink.query("PostBacking", () => HttpResponse.error()));
    draw();
    expect(await screen.findByTestId("postEdit.title.input")).toHaveValue("Old title");
    expect(screen.getByTestId("post-edit-backing-unread")).toHaveTextContent("Not readable yet");
    expect(screen.queryByTestId("post-edit-load-failed")).not.toBeInTheDocument();
  });

  // Viewer-scoped, so the read rides the guard: an access token that expired
  // refreshes and replays rather than reading as no backing at all.
  it("refreshes and replays the backing read on an expired token", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("RefreshSession", () =>
        HttpResponse.json({
          data: {
            refreshSession: {
              __typename: "AuthPayload",
              auth: {
                __typename: "AuthSession",
                accessToken: "access-2",
                refreshToken: "refresh-2",
                // The account the stored pair names: a refresh rotates a
                // session, it never hands the tab another account.
                user: { __typename: "User", id: "acct-1", accountFreeze: null },
              },
              userErrors: [],
            },
          },
        }),
      ),
      gqlLink.query("PostBacking", ({ request }) =>
        request.headers.get("authorization") === "Bearer access-2"
          ? HttpResponse.json({
              data: {
                post: {
                  __typename: "Post",
                  id: "p1",
                  viewerBacking: { __typename: "BackingBundle", rawPDirected: 0.4 },
                },
              },
            })
          : HttpResponse.json({
              data: null,
              errors: [{ message: "expired", extensions: { code: "UNAUTHENTICATED" } }],
            }),
      ),
    );
    draw();
    expect(await screen.findByTestId("postEdit.facts.backing.value")).toHaveTextContent("+0.40");
  });

  it("an unmoved pick leaves the batch empty and travels as 0 with any change", async () => {
    let sent: Record<string, unknown> | null = null;
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", ({ variables }) => {
        sent = variables.input as Record<string, unknown>;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    const signer = draw();
    await screen.findByTestId("post-edit");
    expect(footer()).toHaveTextContent("Nothing to sign yet");
    fireEvent.change(screen.getByTestId("postEdit.title.input"), { target: { value: "New title" } });
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(sent).toMatchObject({ pDirected: 0 });
    const expected = vi.mocked(signer.sign).mock.calls[0]![1] as unknown as { writes: { pDirected: number; pInterest: number }[] };
    expect(expected.writes[0]).toMatchObject({ pDirected: 0, pInterest: 1 });
  });

  it("a moved pick alone fills the batch and signs the edit at the pick, never a delta", async () => {
    let sent: Record<string, unknown> | null = null;
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", ({ variables }) => {
        sent = variables.input as Record<string, unknown>;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    const signer = draw();
    await screen.findByTestId("post-edit");

    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    const pad = await screen.findByTestId("post-edit-backing-pad");
    expect(pad).toHaveAttribute("open");
    // The pad opens at the edit's own pick: 0.00.
    expect(screen.getByTestId("post-edit-backing-pad-pick-exact")).toHaveTextContent("+0.00");
    // Moving the strip stages nothing: the footer holds until Set.
    fireEvent.keyDown(screen.getByTestId("post-edit-backing-pad-field-strip"), {
      key: "ArrowRight",
      shiftKey: true,
    });
    expect(footer()).toHaveTextContent("Nothing to sign yet");
    fireEvent.click(screen.getByTestId("post-edit-backing-pad-set"));
    expect(screen.queryByTestId("post-edit-backing-pad")).not.toBeInTheDocument();

    // A moved pick alone is a legal edit: one record, the count unmoved by the pick.
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    // Content-identical, the pick riding the edit's own record.
    expect(sent).toMatchObject({ id: "p1", title: "Old title", content: "Old body", pDirected: 0.2 });
    const expected = vi.mocked(signer.sign).mock.calls[0]![1] as unknown as { writes: { family: string; pDirected: number; pInterest: number }[] };
    expect(expected.writes).toHaveLength(1);
    expect(expected.writes[0]).toMatchObject({ family: "publish", pDirected: 0.2, pInterest: 1 });
  });

  it("re-opens at the pick as set, and Cancel puts nothing back", async () => {
    serve(editablePost());
    draw();
    await screen.findByTestId("post-edit");
    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    fireEvent.keyDown(await screen.findByTestId("post-edit-backing-pad-field-strip"), { key: "ArrowLeft" });
    fireEvent.click(screen.getByTestId("post-edit-backing-pad-set"));
    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    expect(await screen.findByTestId("post-edit-backing-pad-pick-exact")).toHaveTextContent("−0.05");
    fireEvent.keyDown(screen.getByTestId("post-edit-backing-pad-field-strip"), { key: "ArrowLeft" });
    fireEvent.click(screen.getByTestId("post-edit-backing-pad-cancel"));
    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    expect(await screen.findByTestId("post-edit-backing-pad-pick-exact")).toHaveTextContent("−0.05");
  });

  it("a Set at 0.00 asks nothing and adds no record", async () => {
    serve(editablePost());
    draw();
    await screen.findByTestId("post-edit");
    fireEvent.click(screen.getByTestId("postEdit.facts.backing.action"));
    fireEvent.click(await screen.findByTestId("post-edit-backing-pad-set"));
    expect(screen.queryByText("Start it unreachable?")).not.toBeInTheDocument();
    expect(screen.queryByTestId("post-edit-backing-pad")).not.toBeInTheDocument();
    expect(footer()).toHaveTextContent("Nothing to sign yet");
  });
});

describe("PostEditRoute — leaving (EditCompose, EditWords, DiscardConfirm): the edit keeps no draft", () => {
  beforeEach(() => push.mockClear());

  const ask = () => screen.getByTestId("post-edit-discard-confirm");

  it("the_x_is_named_leave_the_edit_is_discarded", async () => {
    serve(editablePost());
    draw();
    await screen.findByTestId("post-edit");
    expect(screen.getByRole("button", { name: "Leave — the edit is discarded" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Leave — your draft is kept" })).toBeNull();
  });

  it("an_empty_batch_leaves_at_once_by_the_x_and_the_back_arrow", async () => {
    serve(editablePost());
    draw();
    await screen.findByTestId("post-edit");
    fireEvent.click(screen.getByTestId("postEdit.header.leave"));
    expect(push).toHaveBeenCalledWith("/feed");
    fireEvent.click(screen.getByTestId("postEdit.header.back"));
    expect(push).toHaveBeenCalledTimes(2);
    expect(ask()).not.toHaveAttribute("open");
  });

  // EditCompose.md:179, :183: the edit is left toward where it began, and its
  // arrow names where it goes (design/readme.md, the header's arrow).
  const BEGAN = [
    ["the post's page", "post:p1:saved", "/posts/p1?from=saved", "Back to the post"],
    ["the post's page, no origin", "post:p1", "/posts/p1", "Back to the post"],
    ["the feed", undefined, "/feed", "Back to feed"],
    ["Saved", "saved", "/saved", "Back to Saved"],
    ["History", "history", "/history", "Back to History"],
    ["a tag's page", "tag:coast/search", "/topics/coast?from=search", "Back to #coast"],
    ["a profile", "u:ada", "/u/ada", "Back to the profile"],
    ["the stream", "stream:p1/saved", "/reel/p1", "Back to the stream"],
  ] as const;

  it.each(BEGAN)("an_empty_batch_is_left_toward_where_it_began: %s", async (_name, from, href, label) => {
    serve(editablePost());
    draw({ from });
    await screen.findByTestId("post-edit");
    const back = screen.getByTestId("postEdit.header.back");
    expect(back).toHaveAccessibleName(label);
    fireEvent.click(back);
    expect(push).toHaveBeenLastCalledWith(href);
  });

  it.each(BEGAN)("discard_is_left_toward_where_it_began: %s", async (_name, from, href) => {
    serve(editablePost());
    draw({ from });
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "New title" } });
    fireEvent.click(screen.getByTestId("postEdit.header.back"));
    fireEvent.click(screen.getByTestId("post-edit-discard-confirm-discard"));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenLastCalledWith(href);
  });

  it("a_staged_batch_asks_discard_the_changes_before_the_x_leaves", async () => {
    serve(editablePost());
    draw();
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "New title" } });
    fireEvent.click(screen.getByTestId("postEdit.header.leave"));
    expect(push).not.toHaveBeenCalled();
    expect(ask()).toHaveAttribute("open");
    expect(ask()).toHaveTextContent("Discard the changes?");
    expect(ask()).toHaveTextContent("Nothing is kept.");
  });

  it("a_staged_batch_asks_the_same_before_the_back_arrow_leaves", async () => {
    serve(editablePost());
    draw();
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "New title" } });
    fireEvent.click(screen.getByTestId("postEdit.header.back"));
    expect(push).not.toHaveBeenCalled();
    expect(ask()).toHaveAttribute("open");
  });

  it("a_withdrawal_alone_is_an_act_so_leaving_asks", async () => {
    serve(editablePost({ topics: [topicClaim("coastroad")] }));
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.tags.tag.remove"));
    fireEvent.click(screen.getByTestId("postEdit.header.leave"));
    expect(push).not.toHaveBeenCalled();
    expect(ask()).toHaveAttribute("open");
  });

  it("keep_writing_closes_the_ask_onto_the_edit_as_it_was", async () => {
    serve(editablePost());
    draw();
    const title = await screen.findByTestId("postEdit.title.input");
    fireEvent.change(title, { target: { value: "New title" } });
    fireEvent.click(screen.getByTestId("postEdit.header.leave"));
    fireEvent.click(screen.getByTestId("post-edit-discard-confirm-keep"));
    expect(ask()).not.toHaveAttribute("open");
    expect(push).not.toHaveBeenCalled();
    expect(title).toHaveValue("New title");
    expect(footer()).toHaveTextContent("You're signing 1 thing");
  });

  it("discard_stages_or_signs_nothing", async () => {
    let prepared = false;
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => {
        prepared = true;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    const signer = draw();
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "New title" } });
    fireEvent.click(screen.getByTestId("postEdit.header.leave"));
    fireEvent.click(screen.getByTestId("post-edit-discard-confirm-discard"));
    expect(push).toHaveBeenCalledTimes(1);
    expect(prepared).toBe(false);
    expect(signer.signStaged).not.toHaveBeenCalled();

    // Nothing is kept: the next edit opens on the post as it stands.
    cleanup();
    draw();
    expect(await screen.findByTestId("postEdit.title.input")).toHaveValue("Old title");
    expect(footer()).toHaveTextContent("Nothing to sign yet");
  });
});

describe("PostEditRoute — one batch (EditCompose, EditActs)", () => {
  beforeEach(() => push.mockClear());

  it("withdraws a standing tag in place, with Undo, and counts it", async () => {
    serve(editablePost({ topics: [topicClaim("coastroad")] }));
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.tags.tag.remove"));
    expect(screen.getByTestId("postEdit.tags.withdrawn")).toHaveTextContent(
      "Withdrawn: #coastroad",
    );
    // The undo is NAMED by what it undoes (EditCompose's `withdrawn.undo`): the
    // name rides the button itself, never a wrapper the button does not take.
    expect(screen.getByRole("button", { name: "Undo withdrawing #coastroad" })).toBe(
      screen.getByTestId("postEdit.tags.withdrawn.undo"),
    );
    expect(footer()).toHaveTextContent("You're signing 1 thing");

    fireEvent.click(screen.getByTestId("postEdit.tags.withdrawn.undo"));
    expect(screen.queryByTestId("postEdit.tags.withdrawn")).not.toBeInTheDocument();
    expect(screen.getByTestId("postEdit.tags.tag")).toBeInTheDocument();
    expect(footer()).toHaveTextContent("Nothing to sign yet");
  });

  it("TagPad.md:31 Un-tag in the tag's sheet stages the withdrawal the chip's × stages, asking nothing", async () => {
    serve(editablePost({ topics: [topicClaim("coastroad")] }));
    draw();
    fireEvent.click(await screen.findByTestId("post-edit-tag-0-select"));
    const sheet = screen.getByTestId("post-edit-tag-pair") as HTMLDialogElement;
    expect(within(sheet).getByTestId("post-edit-tag-pair-note").textContent).toBe(
      "Signed with the post, as its own action.",
    );
    fireEvent.click(within(sheet).getByTestId("post-edit-tag-pair-untag"));
    expect(screen.queryByTestId("postEdit.tags.tag")).not.toBeInTheDocument();
    expect(screen.getByTestId("postEdit.tags.withdrawn")).toHaveTextContent("Withdrawn: #coastroad");
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    await waitFor(() => expect(sheet.open).toBe(false));
    expect(document.querySelector("dialog[open]")).toBeNull();

    fireEvent.click(screen.getByTestId("postEdit.tags.withdrawn.undo"));
    expect(screen.getByTestId("postEdit.tags.tag")).toBeInTheDocument();
    expect(footer()).toHaveTextContent("Nothing to sign yet");
  });

  // EditCompose draws `+ Add a tag` and `+ Cite something` — the composer's
  // quiet doors — so the edit adds through the pickers, in the edit's place,
  // and Done brings the edit back with the pick already staged.
  it("adds a tag through the tag picker, in the edit's place, and Done returns to the edit", async () => {
    serve(editablePost());
    draw();
    expect(await screen.findByTestId("postEdit.tags.add")).toHaveTextContent("+ Add a tag");
    fireEvent.click(screen.getByTestId("postEdit.tags.add"));
    const field = await screen.findByRole("searchbox", { name: "Name a tag" });
    expect(screen.queryByTestId("post-edit")).not.toBeInTheDocument();
    fireEvent.change(field, { target: { value: "saltmaps" } });
    fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", "saltmaps")));
    fireEvent.click(screen.getByTestId("tagPicker.done"));
    expect(await screen.findByTestId(byNode("postEdit.tags.tag", "saltmaps"))).toBeInTheDocument();
    expect(footer()).toHaveTextContent("You're signing 1 thing");
  });

  // TagPicker.md:27 / ReferencePicker.md:35: the cap reads per post "from a
  // post's composer or its edit" (W-EDIT-PICKER-CAP).
  it("TagPicker.md:27 the edit's tag picker holds at ten, Up to 10 tags per post.", async () => {
    serve(editablePost({ topics: Array.from({ length: 10 }, (_, i) => topicClaim(`tag${i}`)) }));
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.tags.add"));
    await screen.findByRole("searchbox", { name: "Name a tag" });
    expect(screen.getByTestId("tagPicker.cap")).toHaveTextContent("Up to 10 tags per post.");
  });

  it("ReferencePicker.md:35 the edit's citation picker holds at ten, Up to 10 citations per post.", async () => {
    serve(
      editablePost({ references: Array.from({ length: 10 }, (_, i) => referenceClaim(`u-${i}`, `person${i}`)) }),
    );
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.references.add"));
    await screen.findByRole("searchbox", { name: "Cite something" });
    expect(screen.getByTestId("referencePicker.cap")).toHaveTextContent("Up to 10 citations per post.");
  });

  it("cites through the citation picker, in the edit's place", async () => {
    serve(editablePost());
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.references.add"));
    expect(await screen.findByRole("searchbox", { name: "Cite something" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("referencePicker.done"));
    expect(await screen.findByTestId("postEdit.header")).toBeInTheDocument();
    expect(footer()).toHaveTextContent("Nothing to sign yet");
  });

  it("unstages a tag picked in this same edit rather than withdrawing it", async () => {
    serve(editablePost());
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.tags.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), {
      target: { value: "saltmaps" },
    });
    fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", "saltmaps")));
    fireEvent.click(screen.getByTestId("tagPicker.done"));
    await screen.findByTestId("postEdit.header");
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    fireEvent.click(screen.getByTestId("postEdit.tags.tag.remove"));
    expect(screen.queryByText(/Withdrawn:/)).not.toBeInTheDocument();
    expect(footer()).toHaveTextContent("Nothing to sign yet");
  });

  // EditCompose.md:45 from the sheet's own door: what never stood is unstaged.
  it("unstages a tag picked in this same edit from its sheet's Un-tag too", async () => {
    serve(editablePost());
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.tags.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), {
      target: { value: "saltmaps" },
    });
    fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", "saltmaps")));
    fireEvent.click(screen.getByTestId("tagPicker.done"));
    await screen.findByTestId("postEdit.header");
    fireEvent.click(screen.getByTestId("post-edit-tag-0-select"));
    fireEvent.click(screen.getByTestId("post-edit-tag-pair-untag"));
    expect(screen.queryByText(/Withdrawn:/)).not.toBeInTheDocument();
    expect(footer()).toHaveTextContent("Nothing to sign yet");
  });

  // jakob 2026-11-13 (seam 327): a refused tag NAME reads as the picker's own
  // line (TagPickerRefused), never the server's `a topic name …` text.
  it("reads a refused tag name on its chip as the picker's line, never the server's text", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PrepareTag", () =>
        HttpResponse.json({
          data: {
            prepareTag: {
              __typename: "PreparePayload",
              writes: null,
              userErrors: [
                {
                  __typename: "UserError",
                  message: "a topic name is at most 128 bytes, got 129",
                  code: "BAD_INPUT",
                  field: ["name"],
                },
              ],
            },
          },
        }),
      ),
    );
    const signer = draw();
    fireEvent.click(await screen.findByTestId("postEdit.tags.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), {
      target: { value: "saltmaps" },
    });
    fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", "saltmaps")));
    fireEvent.click(screen.getByTestId("tagPicker.done"));
    await screen.findByTestId("postEdit.header");
    fireEvent.click(sign());
    const line = await screen.findByTestId("post-edit-tag-error-0");
    expect(line).toHaveTextContent("A tag name is plain letters (a–z), digits, dot, dash and underscore.");
    expect(screen.getByTestId("post-edit")).not.toHaveTextContent(/topic name/);
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  it("counts a citation's withdrawal at its counter-records", async () => {
    serve(editablePost({ references: [referenceClaim("u-juno", "juno", 2)] }));
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.references.stagedReference.remove"));
    expect(screen.getByText(/Withdrawn:/)).toBeInTheDocument();
    expect(footer()).toHaveTextContent("You're signing 2 things");
  });

  /** Answers `PrepareReference`, keeping what was asked. */
  function referencePrepared() {
    const inputs: unknown[] = [];
    server.use(
      gqlLink.mutation("PrepareReference", ({ variables }) => {
        inputs.push(variables.input);
        return HttpResponse.json({
          data: {
            prepareReference: { __typename: "PreparePayload", writes: writes(1, "REFERENCE"), userErrors: [] },
          },
        });
      }),
    );
    return inputs;
  }

  /** Opens the first citation's sheet and moves its pick by the two tracks. */
  function pickOnCitation(directed: number, interest: number) {
    fireEvent.click(screen.getByTestId("post-edit-reference-0-select"));
    fireEvent.click(screen.getByTestId("post-edit-reference-pair-exact-route"));
    fireEvent.change(screen.getByTestId("post-edit-reference-pair-tracks-directed"), {
      target: { value: String(directed) },
    });
    fireEvent.change(screen.getByTestId("post-edit-reference-pair-tracks-interest"), {
      target: { value: String(interest) },
    });
  }

  // RefPairEdit.md:25: a citation's records net, so the record carries the
  // pick. Standing +0.10, picked +0.20, resulting +0.30.
  it("signs a standing citation's pick, never the pair it comes to", async () => {
    serve(editablePost({ references: [referenceClaim("u-juno", "juno")] }));
    const inputs = referencePrepared();
    const signer = draw();
    await screen.findByTestId("post-edit");
    pickOnCitation(0.2, 0);
    expect(screen.getByTestId("post-edit-reference-pair-landing-exact")).toHaveTextContent("+0.30 / +0.10");
    expect(footer()).toHaveTextContent("Nothing to sign yet");
    fireEvent.click(screen.getByTestId("post-edit-reference-pair-done"));
    expect(footer()).toHaveTextContent("You're signing 1 thing");

    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(inputs).toEqual([{ artifact: "p1", target: "u-juno", relevance: 0.2, support: 0 }]);
    const expected = vi.mocked(signer.sign).mock.calls[0]![1] as unknown as {
      writes: { family: string; pDirected: number; pInterest: number }[];
    };
    expect(expected.writes).toHaveLength(1);
    expect(expected.writes[0]).toMatchObject({ family: "reference", pDirected: 0.2, pInterest: 0 });
  });

  it("RefPairEdit.md:27 leaves the batch empty on Done over an unmoved pick", async () => {
    serve(editablePost({ references: [referenceClaim("u-juno", "juno")] }));
    draw();
    await screen.findByTestId("post-edit");
    fireEvent.click(screen.getByTestId("post-edit-reference-0-select"));
    fireEvent.click(screen.getByTestId("post-edit-reference-pair-done"));
    expect(footer()).toHaveTextContent("Nothing to sign yet");
    expect(sign()).toBeDisabled();
  });

  it("Remove citation counts what the × counts, and Undo gives the row back as it stood", async () => {
    serve(editablePost({ references: [referenceClaim("u-juno", "juno", 2)] }));
    draw();
    await screen.findByTestId("post-edit");
    pickOnCitation(0.2, 0);
    fireEvent.click(screen.getByTestId("post-edit-reference-pair-remove"));
    expect(screen.getByText(/Withdrawn:/)).toBeInTheDocument();
    expect(footer()).toHaveTextContent("You're signing 2 things");
    fireEvent.click(screen.getByTestId("postEdit.references.withdrawn.undo"));
    expect(footer()).toHaveTextContent("Nothing to sign yet");
    expect(screen.getByTestId(byNode("postEdit.references.stagedReference"))).toHaveTextContent("+0.10 / +0.10");
  });

  it("opens the acts sheet from the foot, every kind counted in records", async () => {
    serve(
      editablePost({
        topics: [topicClaim("coastroad")],
        references: [referenceClaim("u-juno", "juno", 2)],
      }),
    );
    draw();
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), {
      target: { value: "Salt maps" },
    });
    fireEvent.click(screen.getByTestId("postEdit.tags.tag.remove"));
    fireEvent.click(screen.getByTestId("postEdit.references.stagedReference.remove"));
    expect(footer()).toHaveTextContent("You're signing 4 things");

    fireEvent.click(footer());
    const sheet = await screen.findByTestId("post-edit-acts");
    expect(within(sheet).getByText("4 things, signed together")).toBeInTheDocument();
    expect(within(sheet).getByTestId("post-edit-acts-row-edit")).toHaveTextContent("Salt maps");
    expect(within(sheet).getByTestId("post-edit-acts-row-tagsWithdrawn")).toHaveTextContent(
      "#coastroad",
    );
    expect(within(sheet).getByTestId("post-edit-acts-row-citationsWithdrawn")).toHaveTextContent(
      "2",
    );
    // EditActs.md (round 46): no land-together line; the title's ? opens How
    // signing works over the sheet, and nothing is signed by it.
    expect(within(sheet).queryByText("They land together, or none does.")).toBeNull();
    fireEvent.click(within(sheet).getByRole("button", { name: "How signing works" }));
    const help = await screen.findByTestId("post-edit-help");
    expect(help).toHaveTextContent("They sign together: all of them land, or none does.");
    expect(sheet).toHaveAttribute("open");
  });

  it("stages the edit record, the tag acts and a withdrawal in one signing pass", async () => {
    const tagInputs: unknown[] = [];
    let withdrawal: unknown;
    serve(
      editablePost({
        topics: [topicClaim("wasm", 0.1, 0.6)],
        references: [referenceClaim("u-juno", "juno", 2)],
      }),
    );
    server.use(
      gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
      gqlLink.mutation("PrepareTag", ({ variables }) => {
        tagInputs.push(variables.input);
        return HttpResponse.json({
          data: { prepareTag: { __typename: "PreparePayload", writes: writes(1, "TAG"), userErrors: [] } },
        });
      }),
      gqlLink.mutation("PrepareReferenceWithdrawal", ({ variables }) => {
        withdrawal = variables.input;
        return HttpResponse.json({
          data: {
            prepareReferenceWithdrawal: {
              __typename: "PreparePayload",
              writes: writes(2, "REFERENCE"),
              userErrors: [],
            },
          },
        });
      }),
    );
    const signer = draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), {
      target: { value: "New body" },
    });
    fireEvent.click(screen.getByTestId("postEdit.tags.tag.remove"));
    fireEvent.click(screen.getByTestId("postEdit.references.stagedReference.remove"));
    // Sign is the confirmation: no dialog asks again (EditActs.jsx).
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    // The un-tag signs (0,0) whatever the removed chip showed (hashtag.md §4),
    // never a hole the server would fill.
    expect(tagInputs).toEqual([{ target: "p1", name: "wasm", pDirected: 0, pInterest: 0 }]);
    expect(withdrawal).toEqual({ artifact: "p1", target: "u-juno" });
    expect(signer.signStaged).toHaveBeenCalledTimes(4);
  });

  // EditCompose.md:133 — "the post opens with the edit settling" (finding
  // 1.5.7). The post page paints first from the cache (`readCachedPost`) and
  // holds any later read that differs as a newer version (`detail-freeze.ts`),
  // so the cache must already hold the post AFTER the edit when the page opens.
  it("the_post_opens_with_the_edit_settling_not_the_version_before_it", async () => {
    // The post whole, as a card carries it: the edit is opened off a post the
    // feed already wrote into the cache, which is what the page paints from.
    const whole = (topics: ReturnType<typeof topicClaim>[]) => {
      const { post } = editablePost({ topics });
      return {
        ...post,
        author: {
          ...post.author,
          displayName: { __typename: "ModeratedText", value: "Alice" },
          avatar: null,
        },
        referenceCount: 0,
        viewerBookmarkedAt: null,
      };
    };
    const before = [topicClaim("wasm"), topicClaim("coast")];
    const cache = new InMemoryCache();
    cache.writeFragment({
      fragment: FeedPostFragmentDoc,
      fragmentName: "FeedPost",
      variables: { includePending: true },
      data: { ...whole(before), comments: { __typename: "CommentConnection", totalCount: 0 } } as unknown as FeedPostFragment,
    });
    let reads = 0;
    server.use(
      meHandler("MEMBER", "u1", "alice"),
      gqlLink.query("PostDetail", () => {
        reads += 1;
        // The first read is the edit's own; any later one is after the signing,
        // where the author's read serves the withdrawal in flight.
        return HttpResponse.json({ data: { post: whole(reads === 1 ? before : [topicClaim("coast")]) } });
      }),
      postBackingHandler({ p1: 0.1 }),
      gqlLink.mutation("PrepareTag", () =>
        HttpResponse.json({
          data: { prepareTag: { __typename: "PreparePayload", writes: writes(1, "TAG"), userErrors: [] } },
        }),
      ),
    );
    let paintedFirst: readonly string[] | null = null;
    const { client } = renderWithProviders(
      <PostEditRoute postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />,
      { store: signedInStore(), writeSigner: fakeWriteSigner(), cache },
    );
    push.mockImplementationOnce(() => {
      paintedFirst = readCachedPost(client, "p1")?.topics.map((topic) => topic.hashtag.id) ?? null;
    });
    const removes = await screen.findAllByTestId("postEdit.tags.tag.remove");
    fireEvent.click(removes[0]);
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(paintedFirst).toEqual(["ht-coast"]);
  });

  it("shows the license as signed, its name and the lock, with no action", async () => {
    serve(editablePost({ license: { attribution: 1, provenance: 0 } }));
    draw();
    expect(await screen.findByTestId("postEdit.facts.license.value")).toHaveTextContent(
      "Credit always · Not logged",
    );
    expect(screen.getByLabelText("The license never changes")).toBeInTheDocument();
  });
});

describe("PostEditRoute — the body (EditWords, EditPicked)", () => {
  beforeEach(() => push.mockClear());

  it("the words edit carries a title and no description field", async () => {
    serve(editablePost({ description: "left over" }));
    draw();
    expect(await screen.findByTestId("postEdit.body.words.input")).toHaveValue("Old body");
    expect(screen.queryByTestId("postEdit.description.input")).not.toBeInTheDocument();
    // EditWords: the words are the body and take the room — `WordsBody` at flex 1,
    // 12px inside its edge, labelled as the body.
    const box = screen.getByTestId("postEdit.body.words.input");
    expect(box).toHaveAccessibleName("What do you want to publish?");
    expect(box.className).toContain("flex-1");
    expect(box.className).toContain("p-3");
    expect(screen.getByTestId("postEdit.body").className).toContain("flex-1");
    expect(screen.getByText("A post’s body is words or media, never both.")).toBeInTheDocument();
  });

  it("puts the words body's cap line under it and holds the sign", async () => {
    serve(editablePost());
    draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), {
      target: { value: "x".repeat(5001) },
    });
    expect(screen.getByText("A post's words are at most 5,000 characters.")).toBeInTheDocument();
    expect(sign()).toBeDisabled();
  });

  it("re-states the gallery in its new order after a move in the manager", async () => {
    let sent: Record<string, unknown> | null = null;
    serve(editablePost({ attachments: [attachment("m-1", "A jetty"), attachment("m-2")] }));
    server.use(
      gqlLink.mutation("PreparePostEdit", ({ variables }) => {
        sent = variables.input as Record<string, unknown>;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    draw();
    fireEvent.click(await screen.findByLabelText("Manage the 2 pictures"));
    fireEvent.click(await screen.findByTestId(byNode("postEdit.pickedSheet.picture.makeCover", "2")));
    fireEvent.click(screen.getByTestId("postEdit.pickedSheet.done"));
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect((sent as unknown as { attachments: { mediaId: string }[] }).attachments.map((a) => a.mediaId)).toEqual([
      "m-2",
      "m-1",
    ]);
  });

  it("the_last_picture_leaving_drops_the_standing_description", async () => {
    let sent: Record<string, unknown> | null = null;
    serve(editablePost({ attachments: [attachment("m-1")], description: "Rubbings at low tide." }));
    server.use(
      gqlLink.mutation("PreparePostEdit", ({ variables }) => {
        sent = variables.input as Record<string, unknown>;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    draw();
    expect(await screen.findByTestId("postEdit.description.input")).toHaveValue("Rubbings at low tide.");
    fireEvent.click(screen.getByLabelText("Manage the picture"));
    fireEvent.click(await screen.findByTestId(byNode("postEdit.pickedSheet.picture.remove", "1")));
    // The sheet closes onto the words edit, the field empty and no description.
    const words = await screen.findByTestId("postEdit.body.words.input");
    expect(words).toHaveValue("");
    expect(screen.queryByTestId("postEdit.description.input")).not.toBeInTheDocument();
    fireEvent.change(words, { target: { value: "Now it is words." } });
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(sent).toMatchObject({ description: null, content: "Now it is words." });
  });
});

describe("PostEditRoute — signing", () => {
  beforeEach(() => push.mockClear());

  it("stands the key-absent seal and stages nothing without the key", async () => {
    let prepared = false;
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => {
        prepared = true;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    draw({ keyOnDevice: false });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    expect(await screen.findByTestId("post-edit-restore")).toBeInTheDocument();
    expect(prepared).toBe(false);
  });

  // Restore.md:39; EditCompose.md, EditWords.md (the last line of each; round
  // 88 lane G, jakob 2026-12-16, point e): a restore begun at the edit's
  // key-absent seal returns to that seal with the edit intact. The door carries
  // the edit's own address marked `resume=1`, and the edit holds its state in
  // the page's memory, nothing written to the device.
  it("restore_md_39_a_restore_begun_at_the_edit_seal_returns_to_it_with_the_edit_intact", async () => {
    forgetHeldEdits();
    serve(editablePost());
    draw({ keyOnDevice: false });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "Kept across the restore." } });
    fireEvent.click(sign());
    const door = await screen.findByTestId("post-edit-restore");
    expect(door).toHaveAttribute("href", `/restore?from=${encodeURIComponent("/compose?post=p1&resume=1")}`);
    const stored = window.localStorage.length;
    fireEvent.click(door);
    expect(window.localStorage.length).toBe(stored);
    cleanup();
    // The restore returns to the edit, marked: the batch as it was.
    renderWithProviders(
      <PostEditRoute postId="p1" resume store={fakeIdentityStore({ keyOnDevice: true })} />,
      { store: signedInStore(), writeSigner: fakeWriteSigner() },
    );
    expect(await screen.findByTestId("postEdit.body.words.input")).toHaveValue("Kept across the restore.");
    expect(screen.queryByTestId("post-edit-restore")).toBeNull();
    expect(sign()).toBeEnabled();
  });

  it("restore_md_39_an_opening_without_the_return_mark_reads_the_post_afresh_and_drops_the_hold", async () => {
    forgetHeldEdits();
    serve(editablePost());
    draw({ keyOnDevice: false });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "Abandoned." } });
    fireEvent.click(sign());
    fireEvent.click(await screen.findByTestId("post-edit-restore"));
    cleanup();
    draw();
    expect(await screen.findByTestId("postEdit.body.words.input")).not.toHaveValue("Abandoned.");
    cleanup();
    renderWithProviders(
      <PostEditRoute postId="p1" resume store={fakeIdentityStore({ keyOnDevice: true })} />,
      { store: signedInStore(), writeSigner: fakeWriteSigner() },
    );
    expect(await screen.findByTestId("postEdit.body.words.input")).not.toHaveValue("Abandoned.");
  });

  // W-HUSK-COMPARE-ATTACHED: the key-absent seal stands for a slot key the
  // account has not attached as for none.
  it("stands the key-absent seal when this browser's key is not the account's attached key", async () => {
    let prepared = false;
    serve(editablePost());
    server.use(
      meAttachedElsewhere(),
      gqlLink.mutation("PreparePostEdit", () => {
        prepared = true;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    draw({ keyOnDevice: true });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    expect(await screen.findByTestId("post-edit-restore")).toBeInTheDocument();
    expect(prepared).toBe(false);
  });

  // NetworkError.md:13 — the server's FORBIDDEN refuses the whole edit: the
  // not-through line, never "You can't do that here." and never on a chip.
  it("reads a FORBIDDEN prepare as That didn't go through., the whole edit's line, nothing signed", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () =>
        HttpResponse.json({
          data: null,
          errors: [{ message: "member account required", extensions: { code: "FORBIDDEN" } }],
        }),
      ),
    );
    const signer = draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    const line = await screen.findByTestId("post-edit-failed");
    expect(line).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.getByTestId("post-edit")).not.toHaveTextContent(/You can't do that here|reach the server/);
    expect(screen.queryByTestId("post-edit-refused")).toBeNull();
    expect(signer.signStaged).not.toHaveBeenCalled();
    // The network error's foot: the outlined Retry stands where Sign the edit stood.
    expect(screen.getByTestId("postEdit.fault.retry")).toHaveTextContent("Retry");
    expect(screen.queryByTestId("post-edit-sign")).toBeNull();
  });

  it("reads a FORBIDDEN tag prepare on the whole edit, never under the chip", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PrepareTag", () =>
        HttpResponse.json({
          data: null,
          errors: [{ message: "member account required", extensions: { code: "FORBIDDEN" } }],
        }),
      ),
    );
    const signer = draw();
    fireEvent.click(await screen.findByTestId("postEdit.tags.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), {
      target: { value: "saltmaps" },
    });
    fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", "saltmaps")));
    fireEvent.click(screen.getByTestId("tagPicker.done"));
    await screen.findByTestId("postEdit.header");
    fireEvent.click(sign());
    expect(await screen.findByTestId("post-edit-failed")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.queryByTestId("post-edit-tag-error-0")).toBeNull();
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  // NetworkError.md:13-19 — every answered fault of the whole edit says its
  // own line in the fault's slot; none of them is the no-answer line.
  it.each([
    ["an INTERNAL", "INTERNAL", "That didn't go through. Try again."],
    ["an EMAIL_NOT_VERIFIED", "EMAIL_NOT_VERIFIED", "Verify your email first — the link is in your inbox."],
  ])("reads %s prepare as its own line, never a lost answer", async (_name, code, line) => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () =>
        HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code } }] }),
      ),
    );
    const signer = draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    expect(await screen.findByTestId("post-edit-failed")).toHaveTextContent(line);
    expect(screen.queryByTestId("post-edit-refused")).toBeNull();
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(screen.getByTestId("postEdit.fault.retry")).toHaveTextContent("Retry");
  });

  it("reads a BAD_INPUT naming no field as That didn't go through.", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () =>
        HttpResponse.json({
          data: {
            preparePostEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: [],
              userErrors: [{ __typename: "UserError", code: "BAD_INPUT", field: null, message: "no" }],
            },
          },
        }),
      ),
    );
    draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    expect(await screen.findByTestId("post-edit-failed")).toHaveTextContent("That didn't go through. Try again.");
  });

  it.each([
    [
      "a SIGNATURE_INVALID",
      { kind: "refused" as const, id: "w0", errors: [{ code: "SIGNATURE_INVALID" as const, message: "", field: null }] },
    ],
    [
      "an INTERNAL on a signing leg",
      {
        kind: "failed" as const,
        id: "w0",
        cause: new CombinedGraphQLErrors({ errors: [{ message: "no", extensions: { code: "INTERNAL" } }] }),
      },
    ],
  ])("reads %s as That didn't go through., never the no-answer line", async (_name, result) => {
    serve(editablePost());
    server.use(gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })));
    draw({ signer: fakeWriteSigner({ signStaged: vi.fn(() => Promise.resolve(result)) }) });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    expect(await screen.findByTestId("post-edit-failed")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.getByTestId("postEdit.fault.retry")).toBeInTheDocument();
  });

  // NetworkError.md:3 — a lost answer is the network error's own line, never
  // TransportError's long "Can't reach the server…" fallback.
  it("says That didn't send. Try again. when no answer reaches the edit", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
      stagedWriteState("AWAITING_APPROVAL"),
    );
    draw({
      signer: fakeWriteSigner({
        signStaged: vi.fn(() => Promise.resolve({ kind: "failed" as const, id: "w0", cause: new Error("offline") })),
      }),
    });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    const line = await screen.findByTestId("post-edit-failed");
    expect(line).toHaveTextContent("That didn't send. Try again.");
    expect(line).not.toHaveTextContent(/reach the server/);
    // The line takes the commit's place, an outlined Retry under it where Sign
    // the edit stood (seam 352; CommentEdit.md:97, NetworkError.md:3).
    expect(screen.queryByTestId("post-edit-sign")).toBeNull();
    const retry = screen.getByTestId("postEdit.fault.retry");
    expect(retry).toHaveTextContent("Retry");
    expect(retry.className).toContain("border-outline");
  });

  // NetworkError.md:23 — Retry asks the same signing again.
  it("signs again from Retry and opens the post when it goes through", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
      stagedWriteState("AWAITING_APPROVAL"),
    );
    const signStaged = vi
      .fn()
      .mockResolvedValueOnce({ kind: "failed" as const, id: "w0", cause: new Error("offline") })
      .mockResolvedValue({ kind: "done" as const, id: "w0", state: "RELAYING" as const });
    draw({ signer: fakeWriteSigner({ signStaged }) });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    fireEvent.click(await screen.findByTestId("postEdit.fault.retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(signStaged).toHaveBeenCalledTimes(2);
  });

  // EditCompose.md:137: the signing refused by the write rule takes its notice,
  // whichever step of the signing answers it.
  it("takes the commit's place with the write rule's notice when the signing itself is refused by it", async () => {
    serve(editablePost());
    server.use(gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })));
    draw({ signer: refusingSigner("WRITE_RULE_FAILED") });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    const notice = await screen.findByTestId("post-edit-write-rule");
    expect(notice).toHaveTextContent("You've reached the signing limit");
    expect(notice).toHaveTextContent("Nothing was signed — your edit is still here.");
    expect(screen.queryByTestId("post-edit-failed")).toBeNull();
    expect(screen.queryByTestId("postEdit.fault.retry")).toBeNull();
    fireEvent.click(screen.getByTestId("post-edit-not-now"));
    expect(sign()).not.toBeDisabled();
    expect(screen.getByTestId("postEdit.body.words.input")).toHaveValue("x");
  });

  // EditCompose.md:147, :149: one staged act refused, its target landed.
  it.each(["BAD_INPUT", "NOT_FOUND"] as const)(
    "takes the commit's place with the bug's notice when a staged act is refused %s while signing",
    async (code) => {
      serve(editablePost());
      server.use(
        gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
        standing({ landed: true }),
      );
      const signer = refusingSigner(code);
      draw({ signer });
      fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
      fireEvent.click(sign());
      expect(await screen.findByTestId("postEdit.fault.notice")).toHaveTextContent("This shouldn't have happened");
      expect(screen.queryByTestId("post-edit-failed")).toBeNull();
      expect(screen.queryByTestId("postEdit.fault.retry")).toBeNull();
      expect(screen.queryByTestId("postEdit.sign")).toBeNull();

      fireEvent.click(screen.getByTestId("postEdit.fault.report"));
      expect(await screen.findByTestId("reportProblem.layer")).toBeInTheDocument();

      push.mockClear();
      fireEvent.click(screen.getByTestId("postEdit.fault.discard"));
      const asked = await screen.findByTestId("post-edit-discard-confirm");
      expect(asked).toHaveTextContent("Discard the changes?");
      expect(asked).toHaveTextContent("Nothing is kept.");
      expect(push).not.toHaveBeenCalled();
    },
  );

  it("signs again from Try again under the bug's notice", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
      standing({ landed: true }),
      // The refused batch is asked after before a second one is prepared.
      stagedWriteState("AWAITING_APPROVAL"),
    );
    const signer = refusingSigner("NOT_FOUND");
    draw({ signer });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    const again = await screen.findByTestId("postEdit.fault.notice.retry");
    vi.mocked(signer.signStaged).mockResolvedValue({ kind: "done", id: "w0", state: "RELAYING" });
    fireEvent.click(again);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
  });

  // EditCompose.md:161, :165: neither a post removed under the edit nor a
  // change still settling is ever answered with the bug's notice.
  it("closes onto the post's page when the signing is refused because the post was removed", async () => {
    push.mockClear();
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
      standing({ landed: false, removed: true }),
    );
    draw({ signer: refusingSigner("BAD_INPUT") });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1"));
    expect(screen.queryByTestId("postEdit.fault.notice")).toBeNull();
    expect(screen.queryByTestId("postEdit.fault.retry")).toBeNull();
  });

  it("holds the edit when the signing is refused while the last change settles", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
      standing({ landed: false }),
    );
    draw({ signer: refusingSigner("BAD_INPUT") });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    expect(await screen.findByTestId("postEdit.settling.line")).toBeInTheDocument();
    expect(sign()).toBeDisabled();
    expect(screen.queryByTestId("postEdit.fault.notice")).toBeNull();
    expect(screen.queryByTestId("postEdit.fault.retry")).toBeNull();
  });

  // The bug's notice says that nothing was signed, so a refusal that does not
  // say so keeps the line it had.
  it.each(["STAGED_WRITE_EXPIRED", "APPROVAL_OUTCOME_UNKNOWN", "RATE_LIMITED"] as const)(
    "never calls %s while signing a bug",
    async (code) => {
      serve(editablePost());
      server.use(gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })));
      draw({ signer: refusingSigner(code) });
      fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
      fireEvent.click(sign());
      expect(await screen.findByTestId("post-edit-failed")).toBeInTheDocument();
      expect(screen.queryByTestId("postEdit.fault.notice")).toBeNull();
    },
  );

  it("takes the commit's place with the write rule's notice and no Retry", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () =>
        HttpResponse.json({
          data: {
            preparePostEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: [],
              userErrors: [
                { __typename: "UserError", code: "WRITE_RULE_FAILED", field: null, message: "no" },
              ],
            },
          },
        }),
      ),
    );
    const signer = draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    // EditCompose.md: "the notice's fact ends Nothing was signed —
    // your edit is still here. AND the way out under the notice reads Not now
    // AND NEVER the notice says a draft is kept AND NEVER Retry appears".
    const notice = await screen.findByTestId("post-edit-write-rule");
    expect(notice).toHaveTextContent("You've reached the signing limit");
    expect(notice).toHaveTextContent(/Nothing was signed — your edit is still here\.$/);
    expect(notice).not.toHaveTextContent(/draft/);
    expect(screen.queryByTestId("postEdit.sign")).not.toBeInTheDocument();
    expect(screen.queryByText(/Retry/)).not.toBeInTheDocument();
    expect(signer.signStaged).not.toHaveBeenCalled();
    // Not now: the notice goes and the edit stands again with the batch as it was.
    fireEvent.click(screen.getByTestId("post-edit-not-now"));
    expect(screen.queryByTestId("post-edit-write-rule")).not.toBeInTheDocument();
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    expect(sign()).not.toBeDisabled();
  });

  it("drops the held press when the prepared count is not the one the foot read", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared(2) })),
    );
    const signer = draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    expect(await screen.findByTestId("post-edit-acts-footer-subline")).toHaveTextContent(
      "The count changed while you were editing — check it, then sign again.",
    );
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});

// ---- the add paths (FC-8 remainder) -----------------------------------------
//
// EditCompose.md, EditComposeVideo.md and EditWords.md compiled: `+ Add
// pictures`, the crop locked to the post's one shape, a clip's new face
// through the cover's crop, and the upload gate with the held press. The
// bytes really go up — the encoder stubbed (jsdom has no canvas), the upload
// answered by MSW and held open where a line needs it running.

// The device's upload digest, pinned so the server can echo it (test/media-echo.ts).
vi.mock("@/lib/api/media-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/media-api")>()),
  uploadDigestOf: async () => "ee".repeat(32),
}));

/** jsdom has no canvas and no WebP encoder, so the encode is stubbed whole. */
function installEncoder() {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1200, height: 1500, close: () => {} })),
  );
  class Canvas {
    constructor(
      public width: number,
      public height: number,
    ) {}
    getContext() {
      return { drawImage: () => {} };
    }
    async convertToBlob({ type }: { type: string }) {
      return new Blob([new Uint8Array(8) as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
}

/**
 * The upload, answered as the test says: each call waits on its own latch,
 * and lands READY under the next id or fails on the network.
 */
function uploads() {
  const latches: { release: (outcome: "land" | "fail") => void }[] = [];
  let next = 0;
  let calls = 0;
  server.use(
    gqlLink.mutation("UploadMedia", async () => {
      calls += 1;
      const outcome = await new Promise<"land" | "fail">((resolve) => latches.push({ release: resolve }));
      if (outcome === "fail") return HttpResponse.error();
      return HttpResponse.json({
        data: {
          uploadMedia: {
            __typename: "UploadMediaPayload",
            media: echoedMedia(`up-${next++}`),
            userErrors: [],
          },
        },
      });
    }),
  );
  return {
    calls: () => calls,
    /** Lets the oldest waiting upload answer, once it has been asked. */
    async answer(outcome: "land" | "fail" = "land") {
      await waitFor(() => expect(latches.length).toBeGreaterThan(0));
      latches.shift()!.release(outcome);
    },
  };
}

function picture(name: string, type = "image/jpeg") {
  return new File([new Uint8Array([1, 2, 3]) as BlobPart], name, { type });
}

/** Hands files to a hidden input the way a real picker's change event does. */
async function pickInto(testId: string, files: File[]) {
  const input = await screen.findByTestId(testId);
  Object.defineProperty(input, "files", { value: files, configurable: true });
  fireEvent.change(input);
  // The screening reads each file's bytes before anything joins.
  await act(async () => {});
}

function clipAttachment({ coverTaken = false, cover = true } = {}) {
  return {
    __typename: "MediaAttachment",
    id: "clip-1",
    url: "https://media.test/clip-1.mp4",
    altText: null,
    status: "NORMAL",
    mimeType: "video/mp4",
    options: { __typename: "MediaOptions", aspectRatio: "9:16", durationMs: 18_000 },
    coverMedia: cover
      ? {
          __typename: "MediaAttachment",
          id: "face-1",
          url: "https://media.test/face-1.webp",
          status: "NORMAL",
          options: { __typename: "MediaOptions", aspectRatio: "9:16" },
        }
      : null,
    coverTaken,
  };
}

const gate = () => screen.queryByTestId("postEdit.gate");

/** One more picture picked on a picture post, the crop standing. */
async function cropOneMore() {
  fireEvent.click(await screen.findByTestId("postEdit.body.add"));
  await pickInto("post-edit-add-pictures-input", [picture("third.jpg")]);
  return screen.findByTestId("post-edit-crop");
}

describe("PostEditRoute — + Add pictures (EditCompose)", () => {
  beforeEach(() => {
    push.mockClear();
    installEncoder();
  });

  it("reads the cap on the add control and opens the device's own picker, never a pick stage", async () => {
    serve(editablePost({ attachments: [attachment("m-1"), attachment("m-2")] }));
    draw();
    const add = await screen.findByTestId("postEdit.body.add");
    expect(add).toHaveTextContent("+ Add pictures · 2 of 10");
    const input = screen.getByTestId("post-edit-add-pictures-input") as HTMLInputElement;
    const opened = vi.spyOn(input, "click");
    fireEvent.click(add);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(input.accept).toBe("image/*");
    expect(screen.queryByTestId("wizard-file-input")).not.toBeInTheDocument();
    // The body rule stands under the add control.
    expect(screen.getByTestId("postEdit.body.rule")).toHaveTextContent(
      "A post’s body is words or media, never both.",
    );
  });

  // ComposeCrop.md: "the crop is reached by adding pictures to a published
  // post's edit -> the crop is locked to the post's one shape".
  it("passes the picked pictures through the crop locked to the post's shape, the row growing by them", async () => {
    serve(editablePost({ attachments: [attachment("m-1"), attachment("m-2")] }));
    uploads();
    draw();
    const crop = await cropOneMore();
    expect(within(crop).queryByRole("group", { name: "The post's shape" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("composeCrop.shapes.tallChip")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    expect(await screen.findByLabelText("Manage the 3 pictures")).toBeInTheDocument();
    expect(footer()).toHaveTextContent("You're signing 1 thing");
  });

  it("the crop's back arrow returns to the edit as it was, the pictures unused", async () => {
    serve(editablePost({ attachments: [attachment("m-1"), attachment("m-2")] }));
    const sent = uploads();
    draw();
    await cropOneMore();
    fireEvent.click(within(screen.getByTestId("composeCrop.header")).getByLabelText("Back to the edit"));
    expect(await screen.findByLabelText("Manage the 2 pictures")).toBeInTheDocument();
    expect(footer()).toHaveTextContent("Nothing to sign yet");
    expect(sent.calls()).toBe(0);
  });

  // ComposeCrop.md: "press the header X GIVEN the crop was entered from an
  // edit -> DiscardConfirm opens, as the edit's own X raises it".
  it("the crop's X is the edit's own X: it asks first where the batch holds an act", async () => {
    serve(editablePost({ attachments: [attachment("m-1"), attachment("m-2")] }));
    draw();
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "New title" } });
    await cropOneMore();
    fireEvent.click(within(screen.getByTestId("composeCrop.header")).getByLabelText(EDIT_LEAVE_LABEL));
    await waitFor(() => expect(screen.getByTestId("post-edit-discard-confirm")).toHaveAttribute("open"));
    expect(push).not.toHaveBeenCalled();
  });

  // EditCompose.md: "break the cap of ten or come in a format nothing here
  // reads -> the refusal says why on the media row AND NEVER a dialog opens".
  it("refuses past ten and an unreadable file on the media row, never in a dialog", async () => {
    serve(editablePost({ attachments: Array.from({ length: 9 }, (_, i) => attachment(`m-${i}`)) }));
    uploads();
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.body.add"));
    await pickInto("post-edit-add-pictures-input", [
      picture("ten.jpg"),
      picture("eleven.jpg"),
      picture("notes.txt", "text/plain"),
    ]);
    // What fit goes on through the crop; the edit holds the refusals for its return.
    fireEvent.click(await screen.findByTestId("composeCrop.next"));
    const refusals = await screen.findByTestId("post-edit-refusals");
    expect(refusals).toHaveTextContent("That's more than a post carries — up to ten pictures.");
    expect(refusals).toHaveTextContent("That file isn't a picture or a video CoGra can read.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // Remove it is the only way out, and the line leaves with it.
    const overCap = within(refusals)
      .getAllByRole("listitem")
      .find((row) => /up to ten pictures/.test(row.textContent ?? ""))!;
    fireEvent.click(within(overCap).getByText("Remove it"));
    expect(screen.getByTestId("post-edit-refusals")).not.toHaveTextContent("up to ten pictures");
  });

  it("stands the gate over the foot while the picture uploads, enabled, and lets it go when the bytes land", async () => {
    serve(editablePost({ attachments: [attachment("m-1"), attachment("m-2")] }));
    const sent = uploads();
    draw();
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    expect(await screen.findByTestId("postEdit.gate")).toHaveTextContent(
      "Uploading 0 of 1 — signing waits for the picture.",
    );
    // EditCompose.md: "Sign the edit is enabled GIVEN an upload is running".
    expect(sign()).not.toBeDisabled();
    await sent.answer("land");
    await waitFor(() => expect(gate()).not.toBeInTheDocument());
    // EditCompose.md: "the last upload lands GIVEN Sign the edit was not
    // pressed -> the upload line goes AND Sign the edit stays as it was".
    expect(sign()).not.toBeDisabled();
    expect(sign()).toHaveTextContent("Sign the edit");
    expect(push).not.toHaveBeenCalled();
  });

  it("counts the pictures the edit took in the gate's noun", async () => {
    serve(editablePost({ attachments: [attachment("m-1")] }));
    uploads();
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.body.add"));
    await pickInto("post-edit-add-pictures-input", [picture("a.jpg"), picture("b.jpg")]);
    fireEvent.click(await screen.findByTestId("composeCrop.next"));
    expect(await screen.findByTestId("postEdit.gate")).toHaveTextContent(
      "Uploading 0 of 2 — signing waits for the pictures.",
    );
  });

  // EditCompose.md: "press Sign the edit GIVEN an upload is running -> Sign the
  // edit refuses a second press AND NEVER anything is signed before the last
  // upload lands AND NEVER Sign the edit dims" … "the last upload lands GIVEN
  // Sign the edit was pressed while the uploads ran -> signing proceeds AND
  // NEVER a second press is asked".
  it("holds a press at the gate and signs the moment the last upload lands, with no second press", async () => {
    let sent: { attachments: { mediaId: string }[] } | null = null;
    serve(editablePost({ attachments: [attachment("m-1"), attachment("m-2")] }));
    server.use(
      gqlLink.mutation("PreparePostEdit", ({ variables }) => {
        sent = variables.input as never;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    const bytes = uploads();
    const signer = draw();
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await screen.findByTestId("postEdit.gate");
    fireEvent.click(sign());
    fireEvent.click(sign());
    expect(sign()).not.toBeDisabled();
    // Past 200ms the commit reads its in-flight label in its own place.
    await waitFor(() => expect(sign()).toHaveTextContent("Signing the edit…"), { timeout: 1000 });
    expect(signer.signStaged).not.toHaveBeenCalled();
    // The ways out refuse while it is held, the X named Close (EditCompose.md:189).
    fireEvent.click(within(screen.getByTestId("postEdit.header")).getByLabelText("Close"));
    expect(screen.getByTestId("post-edit-discard-confirm")).not.toHaveAttribute("open");
    await bytes.answer("land");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
    expect(sent!.attachments.map((entry) => entry.mediaId)).toEqual(["m-1", "m-2", "up-0"]);
  });

  // EditCompose.md: "an upload fails GIVEN Sign the edit was pressed while the
  // uploads ran -> the held press drops AND the gate line takes its fault
  // reading AND Sign the edit reads Sign the edit again AND the header back
  // arrow and the header X answer again AND NEVER anything is signed" …
  // "Sign the edit is disabled GIVEN the gate line shows its fault reading".
  it("drops the held press on a failed upload, the gate in its fault reading and Sign disabled", async () => {
    serve(editablePost({ attachments: [attachment("m-1"), attachment("m-2")] }));
    const bytes = uploads();
    const signer = draw();
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await screen.findByTestId("postEdit.gate");
    fireEvent.click(sign());
    await bytes.answer("fail");
    await waitFor(() =>
      expect(gate()).toHaveTextContent("One picture didn't upload. Signing waits for it."),
    );
    expect(sign()).toHaveTextContent("Sign the edit");
    expect(sign()).toBeDisabled();
    expect(signer.signStaged).not.toHaveBeenCalled();
    // The tile is marked and the row's own line carries Retry and Remove it.
    expect(screen.getByTestId("postEdit.body.uploadError")).toHaveTextContent("One picture didn't upload.");
    // The ways out answer again.
    fireEvent.click(within(screen.getByTestId("postEdit.header")).getByLabelText(EDIT_LEAVE_LABEL));
    await waitFor(() => expect(screen.getByTestId("post-edit-discard-confirm")).toHaveAttribute("open"));
  });

  // EditCompose.md: "press Retry GIVEN the held press dropped -> the gate runs
  // again AND NEVER signing proceeds until Sign the edit is pressed again".
  it("Retry re-gates the upload and nothing signs until Sign is pressed again", async () => {
    serve(editablePost({ attachments: [attachment("m-1"), attachment("m-2")] }));
    server.use(gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })));
    const bytes = uploads();
    const signer = draw();
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    fireEvent.click(sign());
    await bytes.answer("fail");
    fireEvent.click(await screen.findByTestId("postEdit.gate.retry"));
    expect(await screen.findByTestId("postEdit.gate")).toHaveTextContent("Uploading 0 of 1");
    await bytes.answer("land");
    await waitFor(() => expect(gate()).not.toBeInTheDocument());
    expect(signer.signStaged).not.toHaveBeenCalled();
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
  });

  // EditCompose.md: "press Remove it under the picked row GIVEN nothing else
  // the edit took is uploading -> the failed picture leaves the batch AND the
  // gate line goes AND Sign the edit is enabled".
  it("Remove it under the row takes the failed picture out and un-gates Sign", async () => {
    serve(editablePost({ attachments: [attachment("m-1"), attachment("m-2")] }));
    const bytes = uploads();
    draw();
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await bytes.answer("fail");
    fireEvent.click(await screen.findByTestId("postEdit.body.uploadError.remove"));
    expect(await screen.findByLabelText("Manage the 2 pictures")).toBeInTheDocument();
    expect(gate()).not.toBeInTheDocument();
    expect(sign()).not.toBeDisabled();
  });
});

describe("PostEditRoute — a clip's cover (EditComposeVideo)", () => {
  beforeEach(() => {
    push.mockClear();
    installEncoder();
  });

  it("draws the clip, its one description and the quiet line where an add control would stand", async () => {
    serve(editablePost({ attachments: [clipAttachment()] }));
    draw();
    expect(await screen.findByTestId("postEdit.video.thumb")).toBeInTheDocument();
    expect(screen.getByTestId("postEdit.video.rule")).toHaveTextContent("A video is the whole post.");
    expect(screen.queryByTestId("postEdit.body.add")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("postEdit.video.describeRow.describe"));
    expect(await screen.findByTestId("post-edit-describe")).toBeInTheDocument();
  });

  it("shows the chosen face and Change the cover where a cover was chosen", async () => {
    serve(editablePost({ attachments: [clipAttachment({ coverTaken: false })] }));
    draw();
    expect(await screen.findByTestId("postEdit.cover.change")).toHaveTextContent("Change the cover");
    expect(screen.getByTestId("postEdit.cover.thumb")).toBeInTheDocument();
    expect(screen.queryByTestId("postEdit.cover.add")).not.toBeInTheDocument();
  });

  // EditComposeVideo.md: "the cover field reads Add a cover GIVEN no cover was
  // ever chosen, even when a taken still exists".
  it("offers the door over a taken still", async () => {
    serve(editablePost({ attachments: [clipAttachment({ coverTaken: true })] }));
    draw();
    expect(await screen.findByTestId("postEdit.cover.add")).toHaveTextContent("Add a cover");
    expect(screen.queryByTestId("postEdit.cover.thumb")).not.toBeInTheDocument();
  });

  it("offers the door over a clip with no face at all", async () => {
    serve(editablePost({ attachments: [clipAttachment({ cover: false })] }));
    draw();
    expect(await screen.findByTestId("postEdit.cover.add")).toBeInTheDocument();
  });

  it("opens the device's own picker for the face, never the clip's frames", async () => {
    serve(editablePost({ attachments: [clipAttachment({ coverTaken: true })] }));
    draw();
    const input = (await screen.findByTestId("post-edit-cover-input")) as HTMLInputElement;
    const opened = vi.spyOn(input, "click");
    fireEvent.click(screen.getByTestId("postEdit.cover.add"));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(input.accept).toBe("image/*");
    expect(screen.queryByTestId("wizard-cover-frame-0")).not.toBeInTheDocument();
  });

  // EditComposeVideo.md: "a picture is picked for the cover -> it passes the
  // crop locked to the clip's shape AND the new cover joins the edit's batch".
  it("crops the face at the clip's locked shape and joins it to the batch behind the cover gate", async () => {
    serve(editablePost({ attachments: [clipAttachment({ coverTaken: true })] }));
    uploads();
    draw();
    await pickInto("post-edit-cover-input", [picture("face.jpg")]);
    const crop = await screen.findByTestId("post-edit-cover-crop");
    expect(within(crop).getByTestId("coverCrop.viewport")).toBeInTheDocument();
    expect(crop).not.toHaveTextContent("The cover takes the video's shape.");
    expect(within(crop).queryByRole("group", { name: "The post's shape" })).not.toBeInTheDocument();
    expect(within(crop).getByRole("heading", { name: "The cover" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("coverCrop.next"));
    expect(await screen.findByTestId("postEdit.gate")).toHaveTextContent(
      "Uploading 0 of 1 — signing waits for the cover.",
    );
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    // The field now holds the face and its other half, Change the cover.
    expect(screen.getByTestId("postEdit.cover.change")).toBeInTheDocument();
  });

  // EditComposeVideo.md:33 WHEN a new cover lands on the edit GIVEN the edit's
  // own record is already staged -> NEVER the footer's count moves AND NEVER a
  // record of the cover's own is staged (round 24: a new face rides the Edit
  // record — `Cover changed` is no row).
  it("adds nothing to the count when the edit's record is already staged", async () => {
    serve(editablePost({ attachments: [clipAttachment({ coverTaken: true })] }));
    uploads();
    draw();
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "A new title" } });
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    await pickInto("post-edit-cover-input", [picture("face.jpg")]);
    fireEvent.click(await screen.findByTestId("coverCrop.next"));
    await screen.findByTestId("postEdit.cover.change");
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    expect(screen.queryByText("Cover changed")).not.toBeInTheDocument();
  });

  // EditComposeVideo.md: "press Sign the edit GIVEN the signing is taken -> the
  // post opens with the edit settling AND the clip points at the cover the
  // edit set".
  it("signs the clip pointing at the face it set, the clip itself unchanged", async () => {
    let sent: { attachments: Record<string, unknown>[] } | null = null;
    serve(editablePost({ attachments: [clipAttachment()] }));
    server.use(
      gqlLink.mutation("PreparePostEdit", ({ variables }) => {
        sent = variables.input as never;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    const bytes = uploads();
    draw();
    fireEvent.click(await screen.findByTestId("postEdit.cover.change"));
    await pickInto("post-edit-cover-input", [picture("face.jpg")]);
    fireEvent.click(await screen.findByTestId("coverCrop.next"));
    fireEvent.click(sign());
    await bytes.answer("land");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(sent!.attachments).toEqual([
      expect.objectContaining({ mediaId: "clip-1", coverMediaId: "up-0", coverTaken: null }),
    ]);
  });

  // EditComposeVideo.md: "the cover the edit set fails to upload -> the
  // cover's thumbnail is marked AND the line One picture didn't upload. stands
  // under the cover row with Retry and Remove it" … "press Remove it under the
  // cover row -> the new cover leaves the batch AND the cover field reads as it
  // stood before the edit".
  it("marks a failed face under the cover row, and Remove it puts the field back as it stood", async () => {
    serve(editablePost({ attachments: [clipAttachment({ coverTaken: true })] }));
    const bytes = uploads();
    draw();
    await pickInto("post-edit-cover-input", [picture("face.jpg")]);
    fireEvent.click(await screen.findByTestId("coverCrop.next"));
    await bytes.answer("fail");
    expect(await screen.findByTestId("post-edit-cover-error")).toHaveTextContent(
      "One picture didn't upload.",
    );
    expect(gate()).toHaveTextContent("One picture didn't upload. Signing waits for it.");
    expect(sign()).toBeDisabled();
    fireEvent.click(screen.getByTestId("post-edit-cover-error-remove"));
    expect(await screen.findByTestId("postEdit.cover.add")).toBeInTheDocument();
    expect(gate()).not.toBeInTheDocument();
    expect(sign()).not.toBeDisabled();
  });

  it("the cover crop's back arrow gives the cover row back, the picture unused", async () => {
    serve(editablePost({ attachments: [clipAttachment({ coverTaken: true })] }));
    const bytes = uploads();
    draw();
    await pickInto("post-edit-cover-input", [picture("face.jpg")]);
    await screen.findByTestId("post-edit-cover-crop");
    fireEvent.click(screen.getByLabelText("Back to the edit"));
    expect(await screen.findByTestId("postEdit.cover.add")).toBeInTheDocument();
    expect(footer()).toHaveTextContent("Nothing to sign yet");
    expect(bytes.calls()).toBe(0);
  });

  // EditComposeVideo.md: "tap the clip's remove control -> the clip leaves
  // whole AND the words edit stands with its field empty".
  it("the clip's remove control leaves it whole, onto the words edit with its field empty", async () => {
    serve(editablePost({ attachments: [clipAttachment()] }));
    draw();
    fireEvent.click(await screen.findByLabelText("Remove this video"));
    expect(await screen.findByTestId("postEdit.body.words.input")).toHaveValue("");
    expect(screen.queryByTestId("postEdit.video.thumb")).not.toBeInTheDocument();
  });
});

// EditWords.md: "press + Add pictures or a video -> the device's own picker
// opens" … "pictures are picked -> they pass the crop AND the words they
// replace are gone from the body".
describe("PostEditRoute — + Add pictures or a video (EditWords)", () => {
  beforeEach(() => {
    push.mockClear();
    installEncoder();
  });

  it("takes pictures through the crop, its chips offered, and the words they replace go", async () => {
    let sent: Record<string, unknown> | null = null;
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", ({ variables }) => {
        sent = variables.input as never;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    const bytes = uploads();
    draw();
    const add = await screen.findByTestId("postEdit.body.add");
    expect(add).toHaveTextContent("+ Add pictures or a video");
    await pickInto("post-edit-add-media-input", [picture("a.jpg")]);
    // A words post has no shape yet, so the chips choose one.
    fireEvent.click(await screen.findByTestId("composeCrop.shapes.wideChip"));
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    expect(await screen.findByLabelText("Manage the picture")).toBeInTheDocument();
    expect(screen.queryByTestId("postEdit.body.words.input")).not.toBeInTheDocument();
    await bytes.answer("land");
    await waitFor(() => expect(gate()).not.toBeInTheDocument());
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(sent).toMatchObject({ content: "", attachments: [expect.objectContaining({ mediaId: "up-0" })] });
  });
});

// EditCompose.md: "WHEN the stage opens -> focus lands on the stage's heading
// AND NEVER the keyboard rises before a field is tapped".
describe("PostEditRoute — opening", () => {
  it("lands focus on the heading, never on a field", async () => {
    serve(editablePost());
    draw();
    const heading = await screen.findByRole("heading", { name: "Edit post" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});

// RETRY ASKS THE SAME SIGNING AGAIN (SigningAfterClose.md:27, EditCompose.md:79):
// the batch this edit prepared, never a second prepare — which the server
// would refuse while the first is in flight.
describe("PostEditRoute — Retry after a signing that did not answer", () => {
  beforeEach(() => push.mockClear());

  it("asks the first batch again: preparePostEdit runs once and the post opens", async () => {
    let prepares = 0;
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => {
        prepares += 1;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    const signer = fakeWriteSigner({
      signStaged: async (write) => ({ kind: "failed", id: write.id, cause: new Error("no answer") }),
      signAgain: vi.fn(async (ids: readonly string[]) =>
        ids.map((id) => ({ kind: "done" as const, id, state: "RELAYING" as const })),
      ),
    });
    draw({ signer });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    fireEvent.click(await screen.findByTestId("postEdit.fault.retry"));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(prepares).toBe(1);
    expect(signer.signAgain).toHaveBeenCalledWith(["w0"], expect.anything());
  });

  // K-REJECTED-SAME-INTENT-SKIPS-STATE-READ: the same edit, its re-ask refused
  // by the device's intent check, over a first edit whose approval went out
  // with its answer lost: it is landing, and nothing is prepared again.
  it("a re-ask the device refuses reads the states first: an edit already relaying finishes as taken", async () => {
    let prepares = 0;
    let reads = 0;
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => {
        prepares += 1;
        return HttpResponse.json({ data: editPrepared() });
      }),
      gqlLink.query("StagedWrite", ({ variables }) => {
        // The press's own read goes unanswered too, so the Retry stands.
        reads += 1;
        if (reads === 1) return HttpResponse.error();
        return HttpResponse.json({
          data: {
            stagedWrite: {
              __typename: "StagedWrite",
              id: variables.id,
              state: "RELAYING",
              carried: false,
              family: "PUBLISH",
              canonicalProposal: "AA==",
              verifiedAct: null,
              record: null,
            },
          },
        });
      }),
    );
    const signer = fakeWriteSigner({
      signStaged: async (write) => ({ kind: "failed", id: write.id, cause: new Error("no answer") }),
      signAgain: vi.fn(async (ids: readonly string[]) =>
        ids.map((id) => ({ kind: "rejectedByDevice" as const, id, reason: "intent mismatch" })),
      ),
    });
    draw({ signer });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    fireEvent.click(await screen.findByTestId("postEdit.fault.retry"));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(signer.signAgain).toHaveBeenCalledWith(["w0"], expect.anything());
    expect(prepares).toBe(1);
  });

  // EditCompose.md:161 — BAD_INPUT at id for a post removed while the edit
  // stood open closes the edit onto the post's page, its mark standing:
  // nothing signed, no Retry, no bug notice.
  it("closes onto the post's page when the post was removed while the edit stood open", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () =>
        HttpResponse.json({
          data: {
            preparePostEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: null,
              userErrors: [
                { __typename: "UserError", code: "BAD_INPUT", message: "removed content takes no edit", field: ["id"] },
              ],
            },
          },
        }),
      ),
      standing({ landed: false, removed: true }),
    );
    const signer = draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1"));
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(screen.queryByTestId("postEdit.fault.retry")).toBeNull();
    expect(screen.queryByTestId("post-edit-refused")).toBeNull();
    expect(screen.queryByText("This shouldn't have happened")).toBeNull();
  });

  // PostDetail.md:75: that page names where the edit began, as a taken edit's
  // landing does.
  it.each([
    ["saved", "/posts/p1?from=saved"],
    ["post:p1:saved", "/posts/p1?from=saved"],
    ["tag:coast/search", "/posts/p1?from=tag%3Acoast%2Fsearch"],
    ["stream:p1/saved", "/posts/p1?from=stream%3Ap1%2Fsaved"],
  ])("a removed post's page names where the edit began: %s", async (from, address) => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () =>
        HttpResponse.json({
          data: {
            preparePostEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: null,
              userErrors: [
                { __typename: "UserError", code: "BAD_INPUT", message: "removed content takes no edit", field: ["id"] },
              ],
            },
          },
        }),
      ),
      standing({ landed: false, removed: true }),
    );
    draw({ from });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenLastCalledWith(address));
  });

  it("a refused edit record stages nothing else: no tag is prepared for it", async () => {
    let tagPrepares = 0;
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () =>
        HttpResponse.json({
          data: {
            preparePostEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: null,
              userErrors: [
                {
                  __typename: "UserError",
                  code: "BAD_INPUT",
                  message: "removed content takes no edit",
                  field: ["id"],
                },
              ],
            },
          },
        }),
      ),
      // The edit's own read finds the post landed and whole: the refusal is
      // the general one, never the hold (EditCompose.md:159).
      standing({ landed: true }),
      gqlLink.mutation("PrepareTag", () => {
        tagPrepares += 1;
        return HttpResponse.json({
          data: { prepareTag: { __typename: "PreparePayload", writes: writes(1, "TAG"), userErrors: [] } },
        });
      }),
    );
    const signer = draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(await screen.findByTestId("postEdit.tags.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), {
      target: { value: "saltmaps" },
    });
    fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", "saltmaps")));
    fireEvent.click(screen.getByTestId("tagPicker.done"));
    await screen.findByTestId("postEdit.header");
    fireEvent.click(sign());

    await screen.findByTestId("post-edit-refused");
    expect(tagPrepares).toBe(0);
    expect(signer.signStaged).not.toHaveBeenCalled();
  });
});

// BN-EDIT-SETTLING: one edit of a post is in flight at a time, so while the
// post or its last edit has not landed the edit holds (EditCompose.md:147-161,
// EditComposeVideo.md:119-123, EditWords.md:77-81).
describe("PostEditRoute — the edit holds while the last change settles (EditCompose.md:147-161)", () => {
  beforeEach(() => push.mockClear());

  function pendingPost() {
    const data = editablePost();
    return { post: { ...data.post, landing: { __typename: "Landing", state: "PENDING" } } };
  }

  it("opens_held_while_the_last_edit_has_not_landed", async () => {
    let prepared = false;
    serve(pendingPost());
    server.use(
      standing({ landed: false }),
      gqlLink.mutation("PreparePostEdit", () => {
        prepared = true;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    const signer = draw();
    const line = await screen.findByTestId("postEdit.settling.line");
    expect(line).toHaveTextContent("Your last change is still settling.");
    // A status, politely announced, in the quiet voice — never the failure one.
    expect(screen.getByTestId("postEdit.settling")).toHaveAttribute("role", "status");
    expect(line.className).toContain("text-on-surface-variant");
    expect(line.className).not.toContain("text-error");
    // In the foot's place: the count line is not drawn beside it.
    expect(screen.queryByTestId("postEdit.acts")).toBeNull();
    // Sign the edit stays visible and inert, even with a change staged.
    fireEvent.change(screen.getByTestId("postEdit.body.words.input"), { target: { value: "new words" } });
    expect(sign()).toBeVisible();
    expect(sign()).toBeDisabled();
    expect(sign()).toHaveTextContent("Sign the edit");
    fireEvent.click(sign());
    expect(prepared).toBe(false);
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(screen.queryByTestId("post-edit-refused")).toBeNull();
    expect(screen.queryByTestId("postEdit.fault.retry")).toBeNull();
  });

  it("the_hold_goes_when_the_last_edit_lands_and_the_footer_reads_the_batch", async () => {
    let landed = false;
    serve(pendingPost());
    server.use(
      gqlLink.query("PostEditStanding", () =>
        HttpResponse.json({
          data: {
            post: {
              __typename: "Post",
              id: "p1",
              landing: { __typename: "Landing", state: landed ? "LANDED" : "PENDING" },
              removal: null,
            },
          },
        }),
      ),
      gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
    );
    const signer = draw({ settlingPollMs: 20 });
    await screen.findByTestId("postEdit.settling.line");
    fireEvent.change(screen.getByTestId("postEdit.body.words.input"), { target: { value: "new words" } });
    landed = true;
    await waitFor(() => expect(screen.queryByTestId("postEdit.settling")).toBeNull());
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    expect(sign()).not.toBeDisabled();
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
  });

  it("a_refusal_at_id_while_the_last_edit_settles_holds_the_edit_never_the_bug_notice", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () =>
        HttpResponse.json({
          data: {
            preparePostEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: null,
              userErrors: [
                {
                  __typename: "UserError",
                  code: "BAD_INPUT",
                  message: "an edit of this content is already in flight",
                  field: ["id"],
                },
              ],
            },
          },
        }),
      ),
      standing({ landed: false }),
    );
    const signer = draw();
    const words = await screen.findByTestId("postEdit.body.words.input");
    fireEvent.change(words, { target: { value: "new words" } });
    fireEvent.click(sign());

    await screen.findByTestId("postEdit.settling.line");
    expect(sign()).toBeDisabled();
    // Everything the reader chose stays as it was; nothing signs, nothing retries.
    expect(screen.getByTestId("postEdit.body.words.input")).toHaveValue("new words");
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(screen.queryByTestId("post-edit-refused")).toBeNull();
    expect(screen.queryByTestId("post-edit-failed")).toBeNull();
    expect(screen.queryByTestId("postEdit.fault.retry")).toBeNull();
  });

  it("a_refusal_at_id_the_read_cannot_place_is_the_no_answer_line_never_the_hold", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () =>
        HttpResponse.json({
          data: {
            preparePostEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: null,
              userErrors: [{ __typename: "UserError", code: "BAD_INPUT", message: "x", field: ["id"] }],
            },
          },
        }),
      ),
      gqlLink.query("PostEditStanding", () => HttpResponse.error()),
    );
    draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    await screen.findByTestId("post-edit-failed");
    expect(screen.queryByTestId("postEdit.settling")).toBeNull();
  });

  // The edit's own read is part of the press (EditCompose.md:163), so its
  // answer words the fault: EditCompose.md:79 GIVEN ... the server answers
  // INTERNAL ... -> postEdit.fault reads That didn't go through. Try again.;
  // NetworkError.md:37 AND NEVER the line says the server can't be reached.
  // :77 no answer keeps That didn't send. Try again.
  it.each([
    [
      "INTERNAL",
      () => HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      "That didn't go through. Try again.",
    ],
    ["no answer", () => HttpResponse.error(), "That didn't send. Try again."],
  ])("a_refusal_at_id_whose_read_is_answered_%s_says_that_answers_line", async (_answer, reply, words) => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () =>
        HttpResponse.json({
          data: {
            preparePostEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: null,
              userErrors: [{ __typename: "UserError", code: "BAD_INPUT", message: "x", field: ["id"] }],
            },
          },
        }),
      ),
      gqlLink.query("PostEditStanding", () => reply()),
    );
    const signer = draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    expect(await screen.findByTestId("post-edit-failed")).toHaveTextContent(words);
    expect(screen.getByTestId("postEdit.fault.retry")).toBeInTheDocument();
    expect(screen.getByTestId("postEdit.body.words.input")).toHaveValue("x");
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(screen.queryByTestId("postEdit.settling")).toBeNull();
  });

  it("a_landed_post_opens_and_signs_as_before", async () => {
    serve(editablePost());
    server.use(gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })));
    const signer = draw();
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    expect(screen.queryByTestId("postEdit.settling")).toBeNull();
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
  });
});

// EditCompose.md:193, given an account that can never sign again; :135 names
// `Not now` the seal's way out, back to the edit.
it("says the account can't sign anymore at Sign the edit, with Not now alone", async () => {
  serve(editablePost());
  server.use(backupAnswers("none"));
  loseTheLock("acct-1");
  try {
    draw({ keyOnDevice: false });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    await waitFor(() => expect(screen.getByTestId("post-edit-key-absent").textContent).toBe(KEY_GONE_LAW));
    const notice = screen.getByTestId("post-edit-key-absent");
    expect(notice.querySelectorAll("a, button")).toHaveLength(0);
    expect(screen.queryByTestId("post-edit-restore")).not.toBeInTheDocument();
    expect(screen.queryByText("Delete account")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("post-edit-not-now"));
    expect(screen.getByTestId("postEdit.body.words.input")).toHaveValue("x");
    expect(sign()).toBeInTheDocument();
  } finally {
    forgetTheLostLock("acct-1");
  }
});

// EditCompose.md:135: the seal's way out reads `Not now`, back to the edit
// with the batch as it was, and no draft is offered.
it("gives the key-absent seal its Not now, back to the edit as it was", async () => {
  serve(editablePost());
  draw({ keyOnDevice: false });
  fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
  fireEvent.click(sign());
  const notice = await screen.findByTestId("post-edit-key-absent");
  expect(notice).toHaveTextContent("Your key isn't on this browser");
  expect(screen.getByTestId("post-edit-restore")).toBeInTheDocument();
  expect(screen.queryByText(/Keep the draft/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId("post-edit-key-help"));
  expect(screen.getByTestId("post-edit-help")).toBeInTheDocument();
  fireEvent.click(screen.getByTestId("post-edit-not-now"));
  expect(screen.queryByTestId("post-edit-key-absent")).not.toBeInTheDocument();
  expect(screen.getByTestId("postEdit.body.words.input")).toHaveValue("x");
  expect(sign()).toBeInTheDocument();
});

// KeyElsewhereNoBackup.md:17
it("says at the key-absent seal that there is no backup, with no restore", async () => {
  serve(editablePost());
  server.use(backupAnswers("none"));
  draw({ keyOnDevice: false });
  fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
  fireEvent.click(sign());
  await waitFor(() => expect(screen.getByTestId("post-edit-key-absent")).toHaveTextContent(NO_BACKUP_LAW));
  expect(screen.queryByTestId("post-edit-restore")).not.toBeInTheDocument();
  expect(screen.getByTestId("post-edit-not-now")).toBeInTheDocument();
});

// EditCompose.md:139, a staged citation whose target never landed: "that
// citation's row reads This post didn't land, so it can't be cited. followed
// by Remove it AND NEVER Retry appears". The server refuses such a target
// BAD_INPUT at `target` (references.rs) and an act over it STAGED_WRITE_EXPIRED,
// and neither says so by its code: what says it is that nothing answers for the
// target any more, since one that landed always does.
describe("PostEditRoute — a cited post that never landed (EditCompose.md:139)", () => {
  beforeEach(() => push.mockClear());

  const line = () => screen.findByTestId("post-edit-citation-fault");

  async function cite() {
    fireEvent.click(await screen.findByTestId("postEdit.references.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Cite something" }), { target: { value: "fold" } });
    fireEvent.click(await screen.findByTestId(byNode("referencePicker.result", "1")));
    fireEvent.click(screen.getByTestId(byNode("referencePicker.done")));
    await screen.findByTestId("postEdit.header");
  }

  function prepares() {
    const asked = { edits: 0, citations: 0 };
    server.use(
      gqlLink.mutation("PreparePostEdit", () => {
        asked.edits += 1;
        return HttpResponse.json({ data: editPrepared() });
      }),
      gqlLink.mutation("PrepareReference", () => {
        asked.citations += 1;
        return HttpResponse.json({
          data: {
            prepareReference: {
              __typename: "PreparePayload",
              writes: [{ ...writes(1, "REFERENCE")[0], id: "w-cite" }],
              userErrors: [],
            },
          },
        });
      }),
    );
    return asked;
  }

  const refusedCitation = gqlLink.mutation("PrepareReference", () =>
    HttpResponse.json({
      data: {
        prepareReference: {
          __typename: "PreparePayload",
          writes: null,
          userErrors: [
            { __typename: "UserError", code: "BAD_INPUT", message: "no such reference target", field: ["target"] },
          ],
        },
      },
    }),
  );

  it.each([
    ["Post", "This post didn't land, so it can't be cited."],
    ["Comment", "This comment didn't land, so it can't be cited."],
  ] as const)("a_dead_%s_says_so_on_its_row_before_anything_is_staged_and_remove_it_unstages_it", async (kind, words) => {
    serve(editablePost());
    server.use(citable("p-dead", kind), ...graphIdsWithout(() => ["p-dead"]));
    const asked = prepares();
    const signer = draw();
    await cite();
    fireEvent.change(screen.getByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    expect(footer()).toHaveTextContent("You're signing 2 things");
    fireEvent.click(sign());

    expect(await line()).toHaveTextContent(`${words} Remove it`);
    expect(screen.queryByText("Retry")).toBeNull();
    expect(screen.queryByTestId("post-edit-failed")).toBeNull();
    // The commit stays live (SealFaultRow.md:5), and a press with the citation
    // still staged brings the same line back and signs nothing (:23).
    expect(sign()).not.toBeDisabled();
    let reads = 0;
    server.use(...graphIdsWithout(() => (void (reads += 1), ["p-dead"])));
    fireEvent.click(sign());
    await waitFor(() => expect(reads).toBeGreaterThan(0));
    expect(await line()).toHaveTextContent(`${words} Remove it`);
    expect(asked).toEqual({ edits: 0, citations: 0 });
    expect(signer.signStaged).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("post-edit-citation-fault-remove"));
    expect(screen.queryByTestId("post-edit-citation-fault")).toBeNull();
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    expect(sign()).not.toBeDisabled();
    expect(screen.getByTestId("postEdit.body.words.input")).toHaveValue("x");
  });

  it("a_target_that_dies_before_its_prepare_says_so_on_its_row", async () => {
    let reads = 0;
    serve(editablePost());
    server.use(citable("p-dead"), ...graphIdsWithout(() => (++reads > 1 ? ["p-dead"] : [])), refusedCitation);
    const signer = draw();
    await cite();
    fireEvent.click(sign());
    expect(await line()).toHaveTextContent("This post didn't land, so it can't be cited. Remove it");
    expect(screen.queryByText("Retry")).toBeNull();
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  // EditCompose.md:147's side of the same code: the target still answers, so
  // the refusal is something else and never says that the post didn't land.
  it("a_refused_citation_whose_target_still_answers_never_says_it_did_not_land", async () => {
    serve(editablePost());
    server.use(citable("p-alive"), refusedCitation);
    draw();
    await cite();
    fireEvent.click(sign());
    await waitFor(() => expect(screen.getByTestId("post-edit")).toHaveTextContent("Something in this wasn't accepted"));
    expect(screen.queryByTestId("post-edit-citation-fault")).toBeNull();
    expect(screen.queryByText(/didn't land/)).toBeNull();
  });

  it.each(["STAGED_WRITE_EXPIRED", "NOT_FOUND"] as const)(
    "a_citation_refused_%s_while_signing_says_so_on_its_row_when_its_target_died",
    async (code) => {
      let dead = false;
      let reads = 0;
      serve(editablePost());
      server.use(citable("p-dead"), ...graphIdsWithout(() => (void (reads += 1), dead ? ["p-dead"] : [])));
      const asked = prepares();
      const signAgain = vi.fn(async () => []);
      const signer = draw({
        signer: fakeWriteSigner({
          signAgain,
          signStaged: vi.fn(async (staged) => {
            if (staged.id !== "w-cite") return { kind: "done" as const, id: staged.id, state: "RELAYING" as const };
            dead = true;
            return { kind: "refused" as const, id: staged.id, errors: [{ code, message: "", field: ["proposals", "0"] }] };
          }),
        }),
      });
      await cite();
      fireEvent.change(screen.getByTestId("postEdit.body.words.input"), { target: { value: "x" } });
      fireEvent.click(sign());
      expect(await line()).toHaveTextContent("This post didn't land, so it can't be cited. Remove it");
      expect(screen.queryByText("Retry")).toBeNull();
      expect(screen.queryByTestId("postEdit.fault.notice")).toBeNull();
      // SealFaultRow.md:23 again, now over a batch that was signed once.
      expect(sign()).not.toBeDisabled();
      const before = reads;
      const signed = vi.mocked(signer.signStaged).mock.calls.length;
      fireEvent.click(sign());
      await waitFor(() => expect(reads).toBeGreaterThan(before));
      expect(await line()).toHaveTextContent("This post didn't land, so it can't be cited. Remove it");
      expect(signer.signStaged).toHaveBeenCalledTimes(signed);
      expect(signAgain).not.toHaveBeenCalled();
      expect(asked).toEqual({ edits: 1, citations: 1 });
    },
  );
});

// EditCompose.md:85-95, the edit's approval got no word back.
describe("PostEditRoute — the approval got no word back (EditCompose.md:85)", () => {
  const NO_WORD_BACK = "Can't reach the server — this may or may not have gone through.";

  beforeEach(() => {
    push.mockClear();
    resetDidntSignForTests(() => idb);
  });
  let idb = new IDBFactory();
  beforeEach(() => {
    idb = new IDBFactory();
  });

  function prepared() {
    const asked = { edits: 0 };
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => {
        asked.edits += 1;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    return asked;
  }

  const unanswered = (overrides: Parameters<typeof fakeWriteSigner>[0] = {}) =>
    fakeWriteSigner({
      signStaged: vi.fn(async (staged) => ({ kind: "failed" as const, id: staged.id, cause: new Error("offline") })),
      ...overrides,
    });

  async function press() {
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
  }

  function stands() {
    expect(screen.getByRole("alert")).toHaveTextContent(NO_WORD_BACK);
    expect(screen.getByText("Retry").closest("button")?.className).toContain("border-outline");
    // The acts stay above the line, the X is Close, and nothing in the edit opens (:85, :87).
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    expect(screen.getByTestId("postEdit.header.leave")).toHaveAttribute("aria-label", "Close");
    expect(screen.getByTestId("post-edit-fields")).toHaveAttribute("inert");
    expect(screen.queryByTestId("postEdit.sign")).toBeNull();
  }

  it("an_approval_the_server_could_not_settle_reads_no_word_back", async () => {
    prepared();
    draw({ signer: refusingSigner("APPROVAL_OUTCOME_UNKNOWN") });
    await press();
    await screen.findByText(NO_WORD_BACK);
    stands();
  });

  it("a_lost_answer_the_server_holds_an_unconfirmed_approval_for_reads_no_word_back", async () => {
    prepared();
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    draw({ signer: unanswered() });
    await press();
    await screen.findByText(NO_WORD_BACK);
    stands();
  });

  // The server is asked once what became of a signing with no answer; where
  // that read says nothing either, the approval may have gone through (:85).
  it.each([
    ["gets_no_answer", () => HttpResponse.error()],
    [
      "is_answered_internal",
      () => HttpResponse.json({ errors: [{ message: "m", extensions: { code: "INTERNAL" } }] }),
    ],
  ] as const)("a_lost_answer_whose_own_read_%s_reads_no_word_back", async (_how, answer) => {
    const asked = prepared();
    let reads = 0;
    server.use(
      gqlLink.query("StagedWrite", () => {
        reads += 1;
        return answer();
      }),
    );
    const signAgain = vi.fn(async () => []);
    const signer = draw({ signer: unanswered({ signAgain }) });
    await press();
    await screen.findByText(NO_WORD_BACK);
    stands();
    expect(reads).toBe(1);
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
    expect(signAgain).not.toHaveBeenCalled();
    expect(asked.edits).toBe(1);
  });

  // Every write counts: one taken says nothing of the one that got no answer.
  it("a_lost_answer_beside_a_taken_write_reads_no_word_back_when_its_read_gets_none", async () => {
    preparedTwo();
    server.use(gqlLink.query("StagedWrite", () => HttpResponse.error()));
    draw({
      signer: fakeWriteSigner({
        signStaged: vi.fn(async (staged) =>
          staged.id === "w0"
            ? { kind: "done" as const, id: staged.id, state: "RELAYING" as const }
            : { kind: "failed" as const, id: staged.id, cause: new Error("offline") },
        ),
      }),
    });
    await pressTwo();
    await screen.findByText(NO_WORD_BACK);
    expect(screen.getByTestId("post-edit-fields")).toHaveAttribute("inert");
    expect(push).not.toHaveBeenCalled();
  });

  // :89: the lock lifts on the server's word alone, and no second edit is
  // prepared before it.
  it("the_lock_after_two_lost_answers_lifts_only_when_the_server_says_no_approval_is_out", async () => {
    const asked = prepared();
    server.use(gqlLink.query("StagedWrite", () => HttpResponse.error()));
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map((id) => refusedAs(id, "INTERNAL")));
    draw({ signer: unanswered({ signAgain }) });
    await press();
    await screen.findByText(NO_WORD_BACK);
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    await screen.findByText(NO_WORD_BACK);
    stands();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert"));
    expect(screen.queryByText(NO_WORD_BACK)).toBeNull();
    expect(asked.edits).toBe(1);
  });

  // NetworkError.md:3's side: no approval left, so the plain line stays and the
  // content is free to change.
  it("a_lost_answer_before_the_approval_keeps_that_didnt_send_and_a_free_edit", async () => {
    prepared();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    draw({ signer: unanswered() });
    await press();
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByTestId("postEdit.header.leave")).toHaveAttribute("aria-label", EDIT_LEAVE_LABEL);
    expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert");
  });

  // EditCompose.md:91: taken after all, the edit closes as a signed edit.
  it("a_lost_answer_the_server_already_took_closes_as_a_signed_edit", async () => {
    prepared();
    server.use(stagedWriteState("RELAYING"));
    draw({ signer: unanswered() });
    await press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
  });

  // EditCompose.md:67 refuses a second press; so does the press itself, while the
  // key is still being looked up.
  it("a_second_press_before_the_first_has_read_the_key_signs_nothing_more", async () => {
    const asked = prepared();
    const signer = draw();
    await press();
    fireEvent.click(sign());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(asked.edits).toBe(1);
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
  });

  // EditCompose.md:89: Retry asks what became of it, never a second edit; an
  // answer that says nothing new keeps the sentence.
  it("retry_asks_the_same_signing_and_an_unreachable_server_keeps_the_line", async () => {
    const asked = prepared();
    const signAgain = vi.fn(async (ids: readonly string[]) =>
      ids.map((id) => ({ kind: "failed" as const, id, cause: new Error("offline") })),
    );
    draw({
      signer: fakeWriteSigner({
        signStaged: vi.fn(async (staged) => ({
          kind: "refused" as const,
          id: staged.id,
          errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN" as const, message: "", field: null }],
        })),
        signAgain,
      }),
    });
    await press();
    await screen.findByText(NO_WORD_BACK);
    server.use(gqlLink.query("StagedWrite", () => HttpResponse.error()));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledWith(["w0"], expect.anything()));
    await screen.findByText(NO_WORD_BACK);
    stands();
    expect(asked.edits).toBe(1);
  });

  const outcomeUnknown = async (staged: { id: string }) => ({
    kind: "refused" as const,
    id: staged.id,
    errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN" as const, message: "", field: null }],
  });
  const refusedAs = (id: string, code: UserError["code"]) => ({
    kind: "refused" as const,
    id,
    errors: [{ code, message: "", field: null }],
  });
  const answeredInternal = (query: string, seen: () => void = () => {}) =>
    gqlLink.query(query, () => {
      seen();
      return HttpResponse.json({ errors: [{ message: "m", extensions: { code: "INTERNAL" } }] });
    });

  // NetworkError.md:11, the third state: while the approval may still have
  // gone through, no answer about something else takes the line's place.
  it("a_retry_whose_own_read_is_answered_internal_keeps_the_no_word_back_line", async () => {
    const asked = prepared();
    const signAgain = vi.fn(async (ids: readonly string[]) =>
      ids.map((id) => ({ kind: "failed" as const, id, cause: new Error("offline") })),
    );
    draw({ signer: fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }) });
    await press();
    await screen.findByText(NO_WORD_BACK);
    let reads = 0;
    const seen = () => void (reads += 1);
    server.use(answeredInternal("ContentGraphIds", seen), answeredInternal("StagedWrite", seen));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(reads).toBeGreaterThan(0));
    await screen.findByText("Retry");
    stands();
    expect(asked.edits).toBe(1);
  });

  it("a_re_ask_answered_internal_keeps_the_no_word_back_line", async () => {
    const asked = prepared();
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map((id) => refusedAs(id, "INTERNAL")));
    draw({ signer: fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }) });
    await press();
    await screen.findByText(NO_WORD_BACK);
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalled());
    await screen.findByText("Retry");
    stands();
    expect(asked.edits).toBe(1);
  });

  // The same way through a plain fault: the first press was answered INTERNAL,
  // which says nothing of whether the approval went out (EditCompose.md:89).
  const answeredPlainly = () =>
    vi.fn(async (staged: { id: string }) => ({
      kind: "failed" as const,
      id: staged.id,
      cause: new CombinedGraphQLErrors({ errors: [{ message: "no", extensions: { code: "INTERNAL" } }] }),
    }));
  async function pressThenPlainFault() {
    const asked = prepared();
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map((id) => refusedAs(id, "FORBIDDEN")));
    server.use(gqlLink.query("StagedWrite", () => HttpResponse.error()));
    draw({ signer: fakeWriteSigner({ signStaged: answeredPlainly(), signAgain }) });
    await press();
    await screen.findByText("That didn't go through. Try again.");
    return { asked, signAgain };
  }

  it("a_re_ask_refused_whole_after_a_plain_fault_never_prepares_beside_an_unconfirmed_approval", async () => {
    const { asked } = await pressThenPlainFault();
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText(NO_WORD_BACK);
    stands();
    expect(asked.edits).toBe(1);
  });

  it("a_re_ask_refused_whole_after_a_plain_fault_prepares_nothing_while_the_server_cannot_say", async () => {
    const { asked, signAgain } = await pressThenPlainFault();
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    await screen.findByText("That didn't send. Try again.");
    expect(asked.edits).toBe(1);
    expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert");
  });

  it("a_re_ask_refused_whole_after_a_plain_fault_closes_an_edit_the_server_took", async () => {
    const { asked } = await pressThenPlainFault();
    server.use(stagedWriteState("RELAYING"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(asked.edits).toBe(1);
  });

  // The header's X, named from the press itself (EditCompose.md:189, :81), and
  // as at rest again once nothing signs (:107).
  const wayOut = () => screen.getByTestId("postEdit.header.leave");

  it("the_x_is_named_close_from_the_press_itself_until_the_fault", async () => {
    let answer: () => void = () => {};
    prepared();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    draw({
      signer: fakeWriteSigner({
        signStaged: vi.fn(async (staged) => {
          await new Promise<void>((resolve) => (answer = resolve));
          return { kind: "failed" as const, id: staged.id, cause: new Error("offline") };
        }),
      }),
    });
    await screen.findByTestId("postEdit.body.words.input");
    expect(wayOut()).toHaveAttribute("aria-label", EDIT_LEAVE_LABEL);
    await press();
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    await waitFor(() => expect(sign()).toHaveTextContent("Signing the edit…"), { timeout: 1000 });
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    fireEvent.click(wayOut());
    expect(screen.getByTestId("post-edit-discard-confirm")).not.toHaveAttribute("open");
    answer();
    await screen.findByText("That didn't send. Try again.");
    await waitFor(() => expect(wayOut()).toHaveAttribute("aria-label", EDIT_LEAVE_LABEL));
  });

  // EditCompose.md:189, its second half, in the moment the press reads the key.
  it("the_x_asks_nothing_while_the_press_still_reads_the_key", async () => {
    prepared();
    const store = fakeIdentityStore({ keyOnDevice: true });
    draw({ store });
    await screen.findByTestId("postEdit.body.words.input");
    const key = holdKeyRead(store);
    await press();
    expect(key.asked()).toBeGreaterThan(0);
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    fireEvent.click(wayOut());
    await act(async () => {});
    expect(screen.getByTestId("post-edit-discard-confirm")).not.toHaveAttribute("open");
    expect(push).not.toHaveBeenCalled();
    await act(() => key.answer());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
  });

  it("the_x_answers_again_once_the_key_is_found_missing", async () => {
    prepared();
    const store = fakeIdentityStore({ keyOnDevice: true });
    draw({ store });
    await screen.findByTestId("postEdit.body.words.input");
    const key = holdKeyRead(store);
    await press();
    await act(() => key.answer("none"));
    await screen.findByTestId("post-edit-key-absent");
    await waitFor(() => expect(wayOut()).toHaveAttribute("aria-label", EDIT_LEAVE_LABEL));
    fireEvent.click(wayOut());
    await waitFor(() => expect(screen.getByTestId("post-edit-discard-confirm")).toHaveAttribute("open"));
  });

  it("the_x_is_named_close_from_a_plain_faults_retry", async () => {
    let answer: () => void = () => {};
    prepared();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const signAgain = vi.fn(async (ids: readonly string[]) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return ids.map((id) => ({ kind: "failed" as const, id, cause: new Error("offline") }));
    });
    draw({ signer: unanswered({ signAgain }) });
    await press();
    await screen.findByText("That didn't send. Try again.");
    await waitFor(() => expect(wayOut()).toHaveAttribute("aria-label", EDIT_LEAVE_LABEL));
    fireEvent.click(screen.getByText("Retry"));
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    answer();
    await screen.findByText("That didn't send. Try again.");
    await waitFor(() => expect(wayOut()).toHaveAttribute("aria-label", EDIT_LEAVE_LABEL));
  });

  // A crop's X is the edit's own (ComposeCrop.md), so it is named as it is.
  it("a_crop_opened_over_a_held_press_names_its_x_close", async () => {
    installEncoder();
    serve(editablePost({ attachments: [attachment("m-1")] }));
    uploads();
    draw();
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await screen.findByTestId("postEdit.gate");
    fireEvent.click(sign());
    await cropOneMore();
    expect(screen.getByTestId("composeCrop.header.leave")).toHaveAttribute("aria-label", "Close");
  });

  // The batch of two: the record, and a citation beside it.
  function preparedTwo() {
    const asked = prepared();
    server.use(
      citable("p-alive"),
      gqlLink.mutation("PrepareReference", () =>
        HttpResponse.json({
          data: {
            prepareReference: {
              __typename: "PreparePayload",
              writes: [{ ...writes(1, "REFERENCE")[0], id: "w-cite" }],
              userErrors: [],
            },
          },
        }),
      ),
    );
    return asked;
  }
  async function citeAlone() {
    fireEvent.click(await screen.findByTestId("postEdit.references.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Cite something" }), { target: { value: "fold" } });
    fireEvent.click(await screen.findByTestId(byNode("referencePicker.result", "1")));
    fireEvent.click(screen.getByTestId(byNode("referencePicker.done")));
    await screen.findByTestId("postEdit.header");
  }
  async function pressTwo() {
    await citeAlone();
    await press();
  }

  // EditCompose.md:89, "NEVER a second edit is signed": the edit was taken and
  // the citation beside it is dead, so nothing is prepared over what landed.
  it("a_re_ask_refused_whole_over_a_batch_taken_in_part_closes_and_never_prepares_again", async () => {
    const asked = preparedTwo();
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map((id) => refusedAs(id, "FORBIDDEN")));
    const signer = draw({ signer: fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }) });
    await pressTwo();
    await screen.findByText(NO_WORD_BACK);
    const signed = vi.mocked(signer.signStaged).mock.calls.length;
    server.use(fateById({ w0: "RELAYING", "w-cite": "EXPIRED" }));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(signAgain).toHaveBeenCalledTimes(1);
    expect(asked.edits).toBe(1);
    expect(signer.signStaged).toHaveBeenCalledTimes(signed);
  });

  // NetworkError.md:5, :11, :63: the server answered that the signing expired.
  // Its Retry asks what became of it and signs a fresh edit, nothing of the
  // first being alive (DidntSign.md:33, SigningAfterClose.md:27).
  it("an_expired_signing_reads_the_answered_refusal_and_retry_signs_a_fresh_edit", async () => {
    const asked = prepared();
    server.use(stagedWriteState("EXPIRED"), viewerStagedWrites([]));
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map((id) => refusedAs(id, "NOT_FOUND")));
    let signings = 0;
    const signer = draw({
      signer: fakeWriteSigner({
        signStaged: vi.fn(async (staged) =>
          (signings += 1) === 1
            ? refusedAs(staged.id, "STAGED_WRITE_EXPIRED")
            : { kind: "done" as const, id: staged.id, state: "RELAYING" as const },
        ),
        signAgain,
      }),
    });
    await press();
    const fault = await screen.findByRole("alert");
    expect(fault.textContent).toBe("That didn't go through. Try again.");
    expect(screen.queryByTestId("postEdit.sign")).toBeNull();
    expect(screen.queryByTestId("postEdit.fault.notice")).toBeNull();
    expect(screen.queryByText("Back")).toBeNull();
    expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert");
    expect(asked.edits).toBe(1);
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(signAgain).toHaveBeenCalledWith(["w0"], expect.anything());
    expect(asked.edits).toBe(2);
    expect(signer.signStaged).toHaveBeenCalledTimes(2);
  });

  // The lock goes only when nothing of the batch can still be out.
  it.each([
    ["STAGED_WRITE_EXPIRED", "INTERNAL"],
    ["BAD_INPUT", "APPROVAL_OUTCOME_UNKNOWN"],
    ["NOT_FOUND", "INTERNAL"],
  ] as const)("a_mixed_answer_%s_beside_%s_keeps_the_lock_while_one_write_is_unconfirmed", async (first, second) => {
    preparedTwo();
    const signAgain = vi.fn(async () => [refusedAs("w0", first), refusedAs("w-cite", second)]);
    draw({ signer: fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }) });
    await pressTwo();
    await screen.findByText(NO_WORD_BACK);
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalled());
    await screen.findByText("Retry");
    expect(screen.getByRole("alert")).toHaveTextContent(NO_WORD_BACK);
    expect(screen.getByTestId("post-edit-fields")).toHaveAttribute("inert");
    expect(screen.getByTestId("postEdit.header.leave")).toHaveAttribute("aria-label", "Close");
  });

  it("a_refused_write_beside_a_taken_one_keeps_the_lock_while_the_refused_one_is_unconfirmed", async () => {
    preparedTwo();
    const signAgain = vi.fn(async () => [
      refusedAs("w0", "BAD_INPUT"),
      { kind: "done" as const, id: "w-cite", state: "RELAYING" as const },
    ]);
    draw({ signer: fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }) });
    await pressTwo();
    await screen.findByText(NO_WORD_BACK);
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"), answeredInternal("PostEditStanding"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalled());
    await screen.findByText("Retry");
    expect(screen.getByRole("alert")).toHaveTextContent(NO_WORD_BACK);
    expect(screen.getByTestId("post-edit-fields")).toHaveAttribute("inert");
  });

  // The signer answers FORBIDDEN for every write where the key here is not the
  // account's, whatever became of the approval; that ends a batch for
  // `askAgain`, and is no word of the approval.
  it("a_re_ask_refused_whole_keeps_the_lock_while_the_approval_is_unconfirmed", async () => {
    const asked = prepared();
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map((id) => refusedAs(id, "FORBIDDEN")));
    draw({ signer: fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }) });
    await press();
    await screen.findByText(NO_WORD_BACK);
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalled());
    await screen.findByText("Retry");
    stands();
    expect(asked.edits).toBe(1);
  });

  // Untaken, and nothing left to sign: the edit stands free and nothing is prepared.
  it("an_expired_signing_whose_change_was_undone_frees_the_edit_and_prepares_nothing", async () => {
    preparedTwo();
    const signStaged = vi.fn(outcomeUnknown);
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map((id) => refusedAs(id, "STAGED_WRITE_EXPIRED")));
    const store = fakeIdentityStore({ keyOnDevice: true });
    draw({ store, signer: fakeWriteSigner({ signStaged, signAgain }) });
    await citeAlone();
    // Undone while the press still reads the key, the form not yet locked: the
    // press signs what stood as it was made.
    const key = holdKeyRead(store);
    fireEvent.click(sign());
    await waitFor(() => expect(key.asked()).toBeGreaterThan(0));
    fireEvent.click(screen.getByTestId("postEdit.references.stagedReference.remove"));
    await act(() => key.answer());
    await screen.findByText(NO_WORD_BACK);
    server.use(stagedWriteState("EXPIRED"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert"));
    expect(sign()).toBeDisabled();
    expect(screen.queryByText(NO_WORD_BACK)).toBeNull();
    expect(signStaged).toHaveBeenCalledTimes(1);
  });

  it("a_mixed_answer_frees_the_edit_once_the_server_holds_no_approval_out", async () => {
    preparedTwo();
    const signAgain = vi.fn(async () => [refusedAs("w0", "STAGED_WRITE_EXPIRED"), refusedAs("w-cite", "INTERNAL")]);
    draw({ signer: fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }) });
    await pressTwo();
    await screen.findByText(NO_WORD_BACK);
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(screen.queryByText(NO_WORD_BACK)).toBeNull());
    expect(await screen.findByText("Retry")).toBeInTheDocument();
    expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert");
  });

  // NetworkError.md:11, the second state: "nothing free to change".
  it("the_fields_are_inert_while_the_signing_is_out_and_free_again_after_a_plain_fault", async () => {
    prepared();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    let answer = () => {};
    draw({
      signer: fakeWriteSigner({
        signStaged: vi.fn(
          (staged) =>
            new Promise<WriteResult>((resolve) => {
              answer = () => resolve({ kind: "failed", id: staged.id, cause: new Error("offline") });
            }),
        ),
      }),
    });
    await screen.findByTestId("postEdit.body.words.input");
    expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert");
    await press();
    await waitFor(() => expect(screen.getByTestId("post-edit-fields")).toHaveAttribute("inert"));
    await waitFor(() => {
      answer();
      expect(screen.getByRole("alert")).toHaveTextContent("That didn't send. Try again.");
    });
    expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert");
  });

  // A picker opened over a held press is still open when the signing goes, so
  // a change can outrun the lock; Retry still asks about what was signed.
  it.each(["an_over_long_body", "the_only_change_undone"])("retry_answers_after_%s_during_the_signing", async (change) => {
    preparedTwo();
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map((id) => refusedAs(id, "APPROVAL_OUTCOME_UNKNOWN")));
    let answer: (() => void) | null = null;
    draw({
      signer: fakeWriteSigner({
        signStaged: vi.fn(
          (staged) =>
            new Promise<WriteResult>((resolve) => {
              answer = () => void outcomeUnknown(staged).then(resolve);
            }),
        ),
        signAgain,
      }),
    });
    const long = change === "an_over_long_body";
    if (long) await press();
    else {
      await citeAlone();
      fireEvent.click(sign());
    }
    await waitFor(() => expect(answer).not.toBeNull());
    if (long) fireEvent.change(screen.getByTestId("postEdit.body.words.input"), { target: { value: "x".repeat(5001) } });
    else fireEvent.click(screen.getByTestId("postEdit.references.stagedReference.remove"));
    answer!();
    await screen.findByText(NO_WORD_BACK);
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledWith([long ? "w0" : "w-cite"], expect.anything()));
    await screen.findByText(NO_WORD_BACK);
  });

  // EditCompose.md:91 closes the edit only where "the server answers that the
  // attempt was taken".
  it("a_changed_edit_whose_first_approval_is_unconfirmed_reads_no_word_back_and_never_closes_as_signed", async () => {
    const asked = prepared();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    draw({ signer: unanswered({ signAgain: vi.fn(async () => []) }) });
    await press();
    await screen.findByText("That didn't send. Try again.");
    fireEvent.change(screen.getByTestId("postEdit.body.words.input"), { target: { value: "y" } });
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText(NO_WORD_BACK);
    stands();
    expect(push).not.toHaveBeenCalled();
    expect(asked.edits).toBe(1);
  });

  // The first signing expired untaken, so the press signs afresh (:93). That
  // one's lost answer is its own: the plain line, and a free edit.
  it("a_new_signing_after_an_expired_one_does_not_inherit_no_word_back", async () => {
    const asked = prepared();
    let signings = 0;
    draw({
      signer: fakeWriteSigner({
        signStaged: vi.fn(async (staged) =>
          ++signings === 1
            ? {
                kind: "refused" as const,
                id: staged.id,
                errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN" as const, message: "", field: null }],
              }
            : { kind: "failed" as const, id: staged.id, cause: new Error("offline") },
        ),
        signAgain: vi.fn(async (ids: readonly string[]) =>
          ids.map((id) => ({
            kind: "refused" as const,
            id,
            errors: [{ code: "STAGED_WRITE_EXPIRED" as const, message: "", field: null }],
          })),
        ),
      }),
    });
    await press();
    await screen.findByText(NO_WORD_BACK);
    server.use(
      gqlLink.query("StagedWrite", ({ variables }) =>
        HttpResponse.json({
          data: {
            stagedWrite: stagedEdit({
              id: variables.id as string,
              state: signings === 1 ? "EXPIRED" : "AWAITING_APPROVAL",
              seq: 4,
            }),
          },
        }),
      ),
    );
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText("That didn't send. Try again.");
    expect(asked.edits).toBe(2);
    expect(screen.queryByText(NO_WORD_BACK)).toBeNull();
    expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert");
  });

  // EditCompose.md:95
  it.each(["postEdit.header.leave", "postEdit.header.back"])(
    "%s_closes_the_edit_unasked_and_leaves_its_row_on_didnt_sign",
    async (way) => {
      prepared();
      draw({ signer: refusingSigner("APPROVAL_OUTCOME_UNKNOWN") });
      await press();
      await screen.findByText(NO_WORD_BACK);
      push.mockClear();
      fireEvent.click(screen.getByTestId(way));
      await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
      expect(push).not.toHaveBeenCalledWith(expect.stringContaining("edited=1"));
      expect(screen.getByTestId("post-edit-discard-confirm")).not.toHaveAttribute("open");
      const rows = await listDidntSignRows("acct-1");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        kind: "edit",
        name: "Old title",
        state: "noWordBack",
        retry: { kind: "staged", writeIds: ["w0"] },
      });
    },
  );

  // DidntSign.jsx draws the name on one line under its own ellipsis, so the
  // row keeps more of an untitled post's words than a line can show.
  it("an_untitled_posts_row_keeps_its_words_for_the_rows_own_ellipsis", async () => {
    const words = "The tide tables were wrong again this morning, so we waited on the slipway for an hour.";
    prepared();
    draw({ signer: refusingSigner("APPROVAL_OUTCOME_UNKNOWN") });
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("postEdit.body.words.input"), { target: { value: words } });
    fireEvent.click(sign());
    await screen.findByText(NO_WORD_BACK);
    push.mockClear();
    fireEvent.click(screen.getByTestId("postEdit.header.leave"));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect((await listDidntSignRows("acct-1"))[0]!.name).toBe(words);
  });

  // ComposeExpired.md:13: the card quotes the name inside a sentence that
  // wraps, so it keeps the first 60 characters while the row keeps the words.
  it("an_untitled_posts_did_not_land_card_quotes_its_first_60_characters", async () => {
    const words = "The tide tables were wrong again this morning, so we waited on the slipway for an hour.";
    prepared();
    draw({ signer: refusingSigner("APPROVAL_OUTCOME_UNKNOWN") });
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("postEdit.body.words.input"), { target: { value: words } });
    fireEvent.click(sign());
    await screen.findByText(NO_WORD_BACK);
    push.mockClear();
    fireEvent.click(screen.getByTestId("postEdit.header.leave"));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const expired = await sweepDidntSignRows("acct-1", async () => "expired");
    expect(expired).toHaveLength(1);
    render(<ActNotLandedNotice card={{ id: "c1", kind: "edit", name: expired[0]!.name, at: 1 }} onDismiss={() => {}} />);
    expect(screen.getByTestId(byNode("feed.didntLand.body")).textContent).toBe(
      "Your edit of \"The tide tables were wrong again this morning, so we waited \" couldn't finish settling. Nothing was signed.",
    );
  });
});

// EditCompose.md:173, the same post's edit prepared somewhere else.
describe("PostEditRoute — the edit was opened somewhere else (EditCompose.md:173)", () => {
  beforeEach(() => push.mockClear());

  const ELSEWHERE = "This edit was opened somewhere else. It can't be signed from here, but your text stays to copy.";
  const mine = stagedEdit({ id: "w0", state: "EXPIRED", seq: 4 });

  function prepared() {
    const asked = { edits: 0 };
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => {
        asked.edits += 1;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
    return asked;
  }

  function stands() {
    expect(screen.getByTestId("postEdit.elsewhere")).toHaveAttribute("role", "status");
    expect(screen.getByTestId("postEdit.elsewhere.line")).toHaveTextContent(ELSEWHERE);
    expect(screen.queryByTestId("postEdit.acts")).toBeNull();
    expect(sign()).toBeVisible();
    expect(sign()).toBeDisabled();
    expect(screen.getByTestId("postEdit.body.words.input")).toHaveValue("x");
    expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert");
    expect(screen.queryByText("Retry")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  }

  it("an_edit_dropped_for_a_newer_one_of_the_same_post_says_so_at_the_press", async () => {
    prepared();
    server.use(viewerStagedWrites([stagedEdit({ id: "w-other", state: "AWAITING_PRE_SIGN", seq: 5 }), mine]));
    draw({ signer: refusingSigner("STAGED_WRITE_EXPIRED") });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    await screen.findByText(ELSEWHERE);
    stands();
  });

  it("retry_finding_the_edit_dropped_says_so_and_never_prepares_over_the_newer_one", async () => {
    const asked = prepared();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    draw({
      signer: fakeWriteSigner({
        signStaged: vi.fn(async (staged) => ({ kind: "failed" as const, id: staged.id, cause: new Error("offline") })),
        signAgain: vi.fn(async (ids: readonly string[]) =>
          ids.map((id) => ({
            kind: "refused" as const,
            id,
            errors: [{ code: "STAGED_WRITE_EXPIRED" as const, message: "", field: null }],
          })),
        ),
      }),
    });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    await screen.findByText("Retry");
    server.use(viewerStagedWrites([stagedEdit({ id: "w-other", state: "AWAITING_PRE_SIGN", seq: 5 }), mine]));
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText(ELSEWHERE);
    stands();
    expect(asked.edits).toBe(1);
  });

  // Collected at its horizon, or beside an edit of another post: not this case.
  it.each([
    ["nothing newer", [mine]],
    ["a newer edit of another post", [stagedEdit({ id: "w-other", state: "AWAITING_PRE_SIGN", seq: 5, of: 3 }), mine]],
    ["an older edit of this post", [mine, stagedEdit({ id: "w-other", state: "EXPIRED", seq: 3 })]],
  ] as const)("an_expired_edit_beside_%s_never_says_somewhere_else", async (_beside, listed) => {
    prepared();
    server.use(viewerStagedWrites(listed));
    draw({ signer: refusingSigner("STAGED_WRITE_EXPIRED") });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.queryByText(ELSEWHERE)).toBeNull();
  });
});

// The registered ids are the ids (nodes.json, `postEdit.fault`): the fault's
// slot, its Retry, and the bug's notice with its two ways on.
describe("PostEditRoute — the fault wears its registered ids", () => {
  async function fail(code: UserError["code"]) {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
      standing({ landed: true }),
    );
    draw({ signer: refusingSigner(code) });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
  }

  it("names_the_line_and_its_retry", async () => {
    await fail("SIGNATURE_INVALID");
    expect(await screen.findByTestId("postEdit.fault")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.getByTestId("postEdit.fault.retry")).toHaveTextContent("Retry");
  });

  it("names_the_bugs_notice_and_its_ways_on", async () => {
    await fail("BAD_INPUT");
    const fault = await screen.findByTestId("postEdit.fault");
    const inside = within(fault);
    expect(inside.getByTestId("postEdit.fault.notice.title")).toHaveTextContent("This shouldn't have happened");
    expect(inside.getByTestId("postEdit.fault.notice.body")).toHaveTextContent("Nothing was signed");
    expect(inside.getByTestId("postEdit.fault.notice.retry")).toHaveTextContent("Try again");
    expect(inside.getByTestId("postEdit.fault.report")).toHaveTextContent("Report a problem");
    expect(inside.getByTestId("postEdit.fault.discard")).toHaveTextContent("Discard the edit");
  });
});

// EditCompose.md:79, NetworkError.md:37: the standing read behind a refused
// signing is part of the press, so an answered fault of it reads as answered.
it("a_refused_signing_whose_standing_read_is_answered_internal_says_that_answers_line", async () => {
  serve(editablePost());
  server.use(
    gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
    gqlLink.query("PostEditStanding", () =>
      HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
    ),
  );
  draw({ signer: refusingSigner("BAD_INPUT") });
  fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
  fireEvent.click(sign());
  expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through. Try again.");
});

// DiscardConfirm.md: Nothing is kept. The feed's Resume signs every staged
// write this browser still holds material for, so a discarded edit keeps none.
describe("PostEditRoute — a discarded edit can no longer be signed", () => {
  beforeEach(() => push.mockClear());

  it("discard_lets_go_of_the_staged_attempt_before_it_leaves", async () => {
    serve(editablePost());
    server.use(
      gqlLink.mutation("PreparePostEdit", () => HttpResponse.json({ data: editPrepared() })),
      stagedWriteState("AWAITING_APPROVAL"),
    );
    const store = fakeIdentityStore({ keyOnDevice: true, handshakeIds: ["w-other"] });
    const cleared = vi.spyOn(store, "clearHandshake");
    draw({
      store,
      signer: fakeWriteSigner({
        signStaged: vi.fn(async (staged) => {
          await store.saveHandshake(staged.id, null as never);
          return { kind: "failed" as const, id: staged.id, cause: new Error("offline") };
        }),
      }),
    });
    fireEvent.change(await screen.findByTestId("postEdit.body.words.input"), { target: { value: "x" } });
    fireEvent.click(sign());
    await screen.findByText("That didn't send. Try again.");
    expect(await store.handshakeIds()).toEqual(["w-other", "w0"]);
    fireEvent.click(screen.getByTestId("postEdit.header.leave"));
    fireEvent.click(screen.getByTestId("post-edit-discard-confirm-discard"));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    // The edit's own write alone, and before the way out.
    expect(await store.handshakeIds()).toEqual(["w-other"]);
    expect(cleared.mock.invocationCallOrder[0]).toBeLessThan(push.mock.invocationCallOrder[0]!);
  });
});

// EditCompose.md:85, NetworkError.md:11: still working reads with nothing free
// to change.
describe("PostEditRoute — nothing stands open over an edit that signs", () => {
  beforeEach(() => {
    push.mockClear();
    installEncoder();
  });

  /** An edit over two pictures, or over `post`, whose signing answers `offline` when told. */
  function overPictures(post: Parameters<typeof editablePost>[0] = { attachments: [attachment("m-1"), attachment("m-2")] }) {
    const sent: { attachments: { mediaId: string }[]; title: string | null; sensitive: boolean }[] = [];
    serve(editablePost(post));
    server.use(
      gqlLink.mutation("PreparePostEdit", ({ variables }) => {
        sent.push(variables.input as never);
        return HttpResponse.json({ data: editPrepared() });
      }),
      stagedWriteState("AWAITING_APPROVAL"),
    );
    const out: { answer: ((result?: WriteResult) => void) | null } = { answer: null };
    draw({
      signer: fakeWriteSigner({
        signStaged: vi.fn(
          (staged) =>
            new Promise<WriteResult>((resolve) => {
              out.answer = (result) =>
                resolve(result ?? { kind: "failed", id: staged.id, cause: new Error("offline") });
            }),
        ),
      }),
    });
    return { sent, out, ids: () => sent.map((input) => input.attachments.map((entry) => entry.mediaId)) };
  }

  /** The landing, the render it brings and the release that could follow: a turn each. */
  async function turns() {
    for (let turn = 0; turn < 3; turn++) await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
  }

  /** Sign held for the first picture's upload, another picture in the crop, the first picture landed. */
  async function anotherPictureInTheCrop() {
    const bytes = uploads();
    const edit = overPictures();
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await screen.findByTestId("postEdit.gate");
    fireEvent.click(sign());
    await cropOneMore();
    await bytes.answer("land");
    await turns();
    // EditCompose.md:33, :77: what the author chose stays theirs.
    expect(edit.ids()).toEqual([]);
    expect(edit.out.answer).toBeNull();
    expect(screen.getByTestId("post-edit-crop")).toBeInTheDocument();
    return { ...edit, bytes };
  }

  it("a_crop_open_over_a_held_press_keeps_it_held_and_next_signs_its_picture_too", async () => {
    const { bytes, out, ids } = await anotherPictureInTheCrop();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await waitFor(() => expect(bytes.calls()).toBe(2));
    expect(ids()).toEqual([]);
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    expect(ids()).toEqual([["m-1", "m-2", "up-0", "up-1"]]);
    out.answer!();
    await screen.findByText("That didn't send. Try again.");
  });

  /** The held press is over with no word of it, and the edit is the author's again. */
  async function restsUnsigned({ sent, out }: Pick<ReturnType<typeof overPictures>, "sent" | "out">) {
    await turns();
    expect(sent).toEqual([]);
    expect(out.answer).toBeNull();
    expect(sign()).toHaveTextContent("Sign the edit");
    expect(sign()).toBeEnabled();
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    expect(screen.getByTestId("postEdit.header.leave")).toHaveAttribute("aria-label", EDIT_LEAVE_LABEL);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(COUNT_CHANGED)).not.toBeInTheDocument();
  }

  // jakob 2026-12-24, question 104: leaving the crop by its arrow drops the press.
  it("a_crop_open_over_a_held_press_left_by_its_arrow_drops_the_press", async () => {
    const { bytes, sent, out, ids } = await anotherPictureInTheCrop();
    fireEvent.click(within(screen.getByTestId("composeCrop.header")).getByLabelText("Back to the edit"));
    await restsUnsigned({ sent, out });
    expect(bytes.calls()).toBe(1);
    fireEvent.click(sign());
    await waitFor(() => expect(out.answer).not.toBeNull());
    expect(ids()).toEqual([["m-1", "m-2", "up-0"]]);
    out.answer!();
    await screen.findByText("That didn't send. Try again.");
  });

  it("a_cover_crop_open_over_a_held_press_keeps_it_held_and_next_signs_that_cover", async () => {
    const bytes = uploads();
    const { sent, out } = overPictures({ attachments: [clipAttachment()] });
    await pickInto("post-edit-cover-input", [picture("first.jpg")]);
    fireEvent.click(await screen.findByTestId("coverCrop.next"));
    await screen.findByTestId("postEdit.gate");
    fireEvent.click(sign());
    await pickInto("post-edit-cover-input", [picture("second.jpg")]);
    await screen.findByTestId("post-edit-cover-crop");
    await bytes.answer("land");
    await turns();
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByTestId("coverCrop.next"));
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    expect(sent).toHaveLength(1);
    expect(sent[0]!.attachments).toEqual([expect.objectContaining({ mediaId: "clip-1", coverMediaId: "up-1" })]);
    out.answer!();
    await screen.findByText("That didn't send. Try again.");
  });

  it("a_cover_crop_open_over_a_held_press_left_by_its_arrow_drops_the_press", async () => {
    const bytes = uploads();
    const { sent, out } = overPictures({ attachments: [clipAttachment()] });
    await pickInto("post-edit-cover-input", [picture("first.jpg")]);
    fireEvent.click(await screen.findByTestId("coverCrop.next"));
    await screen.findByTestId("postEdit.gate");
    fireEvent.click(sign());
    await pickInto("post-edit-cover-input", [picture("second.jpg")]);
    await screen.findByTestId("post-edit-cover-crop");
    // Left while the first cover is still on its way: its landing signs nothing.
    fireEvent.click(within(screen.getByTestId("coverCrop.header")).getByLabelText("Back to the edit"));
    await bytes.answer("land");
    await restsUnsigned({ sent, out });
  });

  it.each([
    ["tag", "post-edit-tag-0-select", "post-edit-tag-pair-untag"],
    ["reference", "post-edit-reference-0-select", "post-edit-reference-pair-remove"],
  ])("a_%s_let_go_of_in_its_sheet_while_the_edit_signs_stays", async (_kind, chip, letGo) => {
    const bytes = uploads();
    const { out, ids } = overPictures({
      attachments: [attachment("m-1"), attachment("m-2")],
      topics: [topicClaim("coastroad")],
      references: [referenceClaim("u-juno", "juno")],
    });
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await screen.findByTestId("postEdit.gate");
    fireEvent.click(sign());
    fireEvent.click(screen.getByTestId(chip));
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    fireEvent.click(screen.getByTestId(letGo));
    expect(screen.queryByText(/Withdrawn:/)).not.toBeInTheDocument();
    expect(ids()).toEqual([["m-1", "m-2", "up-0"]]);
    out.answer!();
    await screen.findByText("That didn't send. Try again.");
    // The edit is what was signed: the record alone, the chip still on it.
    expect(screen.getByTestId(chip)).toBeInTheDocument();
    expect(screen.queryByText(/Withdrawn:/)).not.toBeInTheDocument();
  });

  it("a_sheet_opened_over_a_held_press_closes_when_the_signing_starts_and_changes_nothing", async () => {
    const bytes = uploads();
    const { sent, out, ids } = overPictures();
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await screen.findByTestId("postEdit.gate");
    fireEvent.click(sign());
    fireEvent.click(screen.getByLabelText("Manage the 3 pictures"));
    expect(screen.getByTestId("postEdit.pickedSheet")).toHaveAttribute("open");
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    await waitFor(() => expect(screen.getByTestId("postEdit.pickedSheet")).not.toHaveAttribute("open"));
    // A tap that still reaches the sheet on its way out changes nothing.
    const remove = screen.queryByTestId(byNode("postEdit.pickedSheet.picture.remove", "1"));
    if (remove !== null) fireEvent.click(remove);
    expect(screen.getByLabelText("Manage the 3 pictures")).toBeInTheDocument();
    expect(ids()).toEqual([["m-1", "m-2", "up-0"]]);
    expect(sent[0]!.sensitive).toBe(false);
    out.answer!();
    await screen.findByText("That didn't send. Try again.");
  });

  it("a_crop_raised_while_the_edit_signs_adds_its_picture_only_once_the_edit_is_free", async () => {
    const bytes = uploads();
    const { out, ids } = overPictures();
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "New title" } });
    fireEvent.click(sign());
    await waitFor(() => expect(out.answer).not.toBeNull());
    // The picker was open at the press; its picture is screened under the lock.
    await pickInto("post-edit-add-pictures-input", [picture("late.jpg")]);
    fireEvent.click(await screen.findByTestId("composeCrop.next"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(bytes.calls()).toBe(0);
    expect(ids()).toEqual([["m-1", "m-2"]]);
    out.answer!();
    await waitFor(() => {
      fireEvent.click(screen.getByTestId("composeCrop.next"));
      expect(screen.getByLabelText("Manage the 3 pictures")).toBeInTheDocument();
    });
    await waitFor(() => expect(bytes.calls()).toBe(1));
  });

  /** Sign held for one picture's upload, over an edit that carries a tag and a citation. */
  async function heldOverPairs() {
    const bytes = uploads();
    const edit = overPictures({
      attachments: [attachment("m-1"), attachment("m-2")],
      topics: [topicClaim("coastroad")],
      references: [referenceClaim("u-juno", "juno")],
    });
    server.use(
      gqlLink.mutation("PrepareTag", () =>
        HttpResponse.json({
          data: {
            prepareTag: {
              __typename: "PreparePayload",
              writes: [{ ...writes(1, "TAG")[0], id: "w-tag" }],
              userErrors: [],
            },
          },
        }),
      ),
    );
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await screen.findByTestId("postEdit.gate");
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    fireEvent.click(sign());
    return { ...edit, bytes };
  }

  const COUNT_CHANGED = "The count changed while you were editing — check it, then sign again.";

  // EditCompose.md:97: "the count the signing prepared differs from the count
  // the footer read -> the held press drops … AND NEVER anything is signed":
  // the footer read is the one the press was made on.
  it("a_count_that_moved_inside_the_hold_drops_the_press_and_prepares_nothing", async () => {
    const { bytes, out, ids } = await heldOverPairs();
    fireEvent.click(screen.getByTestId("post-edit-tag-0-select"));
    fireEvent.click(screen.getByTestId("post-edit-tag-pair-untag"));
    expect(footer()).toHaveTextContent("You're signing 2 things");
    await bytes.answer("land");
    await turns();
    expect(ids()).toEqual([]);
    expect(out.answer).toBeNull();
    expect(await screen.findByText(COUNT_CHANGED)).toBeInTheDocument();
    expect(footer()).toHaveTextContent("You're signing 2 things");
    expect(sign()).toHaveTextContent("Sign the edit");
    expect(screen.getByTestId("postEdit.header.leave")).toHaveAttribute("aria-label", EDIT_LEAVE_LABEL);
    // The press after it signs the count it reads (:99).
    fireEvent.click(sign());
    await waitFor(() => expect(out.answer).not.toBeNull());
    expect(ids()).toEqual([["m-1", "m-2", "up-0"]]);
    expect(screen.queryByText(COUNT_CHANGED)).not.toBeInTheDocument();
  });

  // The commit rests over a title past its cap, so a press held into one drops.
  it("a_form_broken_inside_the_hold_drops_the_press_and_prepares_nothing", async () => {
    const { bytes, sent, out } = await heldOverPairs();
    fireEvent.change(screen.getByTestId("postEdit.title.input"), {
      target: { value: "x".repeat(TITLE_MAX_CHARS + 1) },
    });
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    await bytes.answer("land");
    await turns();
    expect(sent).toEqual([]);
    expect(out.answer).toBeNull();
    expect(sign()).toHaveTextContent("Sign the edit");
    expect(sign()).toBeDisabled();
    expect(screen.getByTestId("postEdit.header.leave")).toHaveAttribute("aria-label", EDIT_LEAVE_LABEL);
    expect(screen.queryByText(COUNT_CHANGED)).not.toBeInTheDocument();
    // Mended, it waits for a press of its own.
    fireEvent.change(screen.getByTestId("postEdit.title.input"), { target: { value: "Mended" } });
    await turns();
    expect(sent).toEqual([]);
    expect(sign()).toBeEnabled();
    fireEvent.click(sign());
    await waitFor(() => expect(out.answer).not.toBeNull());
    expect(sent.map((input) => input.title)).toEqual(["Mended"]);
  });

  it("a_form_broken_and_mended_inside_the_hold_still_signs", async () => {
    const { bytes, sent, out } = await heldOverPairs();
    const title = screen.getByTestId("postEdit.title.input");
    fireEvent.change(title, { target: { value: "x".repeat(TITLE_MAX_CHARS + 1) } });
    await turns();
    fireEvent.change(title, { target: { value: "Mended" } });
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    expect(sent.map((input) => input.title)).toEqual(["Mended"]);
  });

  it("a_count_moved_and_put_back_inside_the_hold_signs_as_it_was_pressed", async () => {
    const { bytes, out, ids } = await heldOverPairs();
    fireEvent.click(screen.getByTestId("post-edit-tag-0-select"));
    fireEvent.click(screen.getByTestId("post-edit-tag-pair-untag"));
    fireEvent.click(within(screen.getByTestId(byNode("postEdit.tags.withdrawn"))).getByRole("button"));
    expect(footer()).toHaveTextContent("You're signing 1 thing");
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    expect(ids()).toEqual([["m-1", "m-2", "up-0"]]);
    expect(screen.queryByText(COUNT_CHANGED)).not.toBeInTheDocument();
  });

  // EditCompose.md:73: the line says the network is slow, so the time the
  // author spent framing is none of it.
  it("time_spent_framing_over_a_held_press_never_reads_as_a_slow_network", async () => {
    const SLOW = "Still signing — the network is slow right now.";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    try {
      const { bytes } = await anotherPictureInTheCrop();
      await act(() => vi.advanceTimersByTimeAsync(SLOW_SIGNING_MS + 1000));
      fireEvent.click(screen.getByTestId("composeCrop.next"));
      await waitFor(() => expect(bytes.calls()).toBe(2));
      expect(screen.queryByText(SLOW)).not.toBeInTheDocument();
      // From the crop's close it counts as from a press.
      await act(() => vi.advanceTimersByTimeAsync(SLOW_SIGNING_MS));
      expect(screen.getByText(SLOW)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  // NetworkError.md:11: nothing is free to change once it signs. While the
  // press is only held, what is open stays open.
  it.each([
    ["tag", "post-edit-tag-0-select", "post-edit-tag-pair"],
    ["reference", "post-edit-reference-0-select", "post-edit-reference-pair"],
  ])("a_%s_sheet_open_over_a_held_press_closes_when_the_signing_starts", async (_kind, chip, pair) => {
    const { bytes, out, ids } = await heldOverPairs();
    fireEvent.click(screen.getByTestId(chip));
    await turns();
    expect(screen.getByTestId(pair)).toHaveAttribute("open");
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    await waitFor(() => expect(screen.getByTestId(pair)).not.toHaveAttribute("open"));
    fireEvent.click(screen.getByTestId(`${pair}-done`));
    expect(ids()).toEqual([["m-1", "m-2", "up-0"]]);
    out.answer!();
    await screen.findByText("That didn't send. Try again.");
    // Free again, the sheet stays down and the edit is what was signed.
    expect(screen.getByTestId(pair)).not.toHaveAttribute("open");
    expect(footer()).toHaveTextContent("You're signing 1 thing");
  });

  it("the_mark_and_describe_sheets_open_over_a_held_press_close_when_the_signing_starts", async () => {
    const { bytes, sent, out } = await heldOverPairs();
    fireEvent.click(screen.getByLabelText("Manage the 3 pictures"));
    fireEvent.click(screen.getByTestId(byNode("postEdit.pickedSheet.picture.describe", "1")));
    fireEvent.change(within(screen.getByTestId("post-edit-describe")).getByRole("textbox"), {
      target: { value: "Never confirmed." },
    });
    fireEvent.click(screen.getByTestId("postEdit.facts.sensitive.action"));
    expect(screen.getByTestId("post-edit-describe")).toHaveAttribute("open");
    expect(screen.getByTestId("post-edit-sensitive-sheet")).toHaveAttribute("open");
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    await waitFor(() => expect(screen.getByTestId("post-edit-describe")).not.toHaveAttribute("open"));
    await waitFor(() => expect(screen.getByTestId("post-edit-sensitive-sheet")).not.toHaveAttribute("open"));
    expect(JSON.stringify(sent)).not.toContain("Never confirmed.");
    expect(sent[0]!.sensitive).toBe(false);
  });

  // EditCompose.md:85, :87: the line and Retry stand, with no picture open
  // over them: a crop raised under the lock gives way.
  it("a_crop_raised_while_the_edit_signs_gives_way_to_no_word_back", async () => {
    uploads();
    const { out } = overPictures();
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "New title" } });
    fireEvent.click(sign());
    await waitFor(() => expect(out.answer).not.toBeNull());
    await pickInto("post-edit-add-pictures-input", [picture("late.jpg")]);
    await screen.findByTestId("post-edit-crop");
    out.answer!({
      kind: "refused",
      id: "w0",
      errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN", message: "", field: null }],
    });
    await screen.findByText("Can't reach the server — this may or may not have gone through.");
    expect(screen.queryByTestId("post-edit-crop")).not.toBeInTheDocument();
    expect(screen.getByText("Retry")).toBeInTheDocument();
  });
});

// EditCompose.md:79, :85, NetworkError.md:7: a signing that breaks off on this
// device ends in the edit's fault, never in a commit that signs for good.
describe("PostEditRoute — a signing that throws", () => {
  const THROWN = "store full: seed-looking-text";
  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    push.mockClear();
    installEncoder();
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  /** An edit whose signing throws; the server says `state` of its write. */
  function throwing(state: Parameters<typeof stagedWriteState>[0]) {
    const asked = { edits: 0 };
    serve(editablePost({ attachments: [attachment("m-1"), attachment("m-2")] }));
    server.use(
      gqlLink.mutation("PreparePostEdit", () => {
        asked.edits += 1;
        return HttpResponse.json({ data: editPrepared() });
      }),
      stagedWriteState(state),
    );
    const signAgain = vi.fn(async (ids: readonly string[]) =>
      ids.map((id) => ({ kind: "done" as const, id, state: "RELAYING" as const })),
    );
    const signStaged = vi.fn(async (): Promise<WriteResult> => {
      throw new Error(THROWN);
    });
    draw({ signer: fakeWriteSigner({ signStaged, signAgain }) });
    return { asked, signAgain, signStaged };
  }
  async function pressed() {
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "New title" } });
    fireEvent.click(sign());
  }
  async function readsTheFaultAndRetrySignsTheSame({ asked, signAgain, signStaged }: ReturnType<typeof throwing>) {
    await screen.findByText("That didn't go through. Try again.");
    expect(screen.getByTestId("postEdit.header.leave")).toHaveAttribute("aria-label", EDIT_LEAVE_LABEL);
    expect(screen.getByTestId("post-edit-fields")).not.toHaveAttribute("inert");
    // Said once in the console, by its kind and never its words.
    expect(warn.mock.calls.flat().join("\n")).toContain("(Error)");
    expect(warn.mock.calls.flat().join("\n")).not.toContain(THROWN);
    fireEvent.click(screen.getByTestId("postEdit.fault.retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(signAgain).toHaveBeenCalledWith(["w0"], expect.anything());
    expect(signStaged).toHaveBeenCalledTimes(1);
    expect(asked.edits).toBe(1);
  }

  it("a_signing_that_throws_at_the_press_reads_the_fault_and_retry_signs_the_same_edit", async () => {
    const edit = throwing("AWAITING_PRE_SIGN");
    await pressed();
    await readsTheFaultAndRetrySignsTheSame(edit);
  });

  it("a_signing_that_throws_after_a_held_press_reads_the_fault_and_retry_signs_the_same_edit", async () => {
    const bytes = uploads();
    const edit = throwing("AWAITING_PRE_SIGN");
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await screen.findByTestId("postEdit.gate");
    fireEvent.click(sign());
    await bytes.answer("land");
    await readsTheFaultAndRetrySignsTheSame(edit);
  });

  it("a_signing_that_throws_once_its_approval_was_taken_closes_as_a_signed_edit", async () => {
    const { asked } = throwing("RELAYING");
    await pressed();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/p1?edited=1"));
    expect(asked.edits).toBe(1);
  });

  it("a_signing_that_throws_while_its_approval_is_unconfirmed_reads_no_word_back", async () => {
    throwing("APPROVAL_UNCONFIRMED");
    await pressed();
    await screen.findByText("Can't reach the server — this may or may not have gone through.");
    expect(screen.getByTestId("postEdit.header.leave")).toHaveAttribute("aria-label", "Close");
    expect(screen.getByTestId("post-edit-fields")).toHaveAttribute("inert");
  });
});

// THE EDIT IS THE ACCOUNT'S THAT OPENED IT, and stands while another tab's
// change comes and goes (SignOutConfirm.md:75, :79). What was on its way when
// the account changed is not gone on with; what the opener presses after is.
describe("PostEditRoute — the account changes while the edit stands open", () => {
  const A = "acct-1";
  const B = "acct-2";
  const activeNow = () => window.localStorage.getItem("cogra.activeAccount");
  const awayAndBack = () => {
    switchInAnotherTab(B);
    switchInAnotherTab(A);
  };
  const settled = (ms = 60) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const typeTitle = async () =>
    fireEvent.change(await screen.findByTestId("postEdit.title.input"), { target: { value: "Titled by its author" } });

  /** Every edit prepared, by the account active as it was asked for. */
  let prepared: (string | null)[] = [];
  /** Runs once, before the next preparation answers. */
  let meanwhile: (() => void) | null = null;
  beforeEach(() => {
    push.mockClear();
    installEncoder();
    prepared = [];
    meanwhile = null;
    server.use(
      gqlLink.mutation("RefreshSession", () =>
        HttpResponse.json({
          data: {
            refreshSession: {
              __typename: "AuthPayload",
              auth: {
                __typename: "AuthSession",
                accessToken: `access-${activeNow()}`,
                refreshToken: `refresh-${activeNow()}`,
                user: { __typename: "User", id: activeNow(), accountFreeze: null },
              },
              userErrors: [],
            },
          },
        }),
      ),
      gqlLink.mutation("PreparePostEdit", () => {
        prepared.push(activeNow());
        meanwhile?.();
        meanwhile = null;
        return HttpResponse.json({ data: editPrepared() });
      }),
    );
  });

  /** The edit with one picture more, still going up. */
  async function pictureGoingUp() {
    serve(editablePost({ attachments: [attachment("m-1")] }));
    const bytes = uploads();
    const signer = draw();
    await cropOneMore();
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await waitFor(() => expect(bytes.calls()).toBe(1));
    return { bytes, signer };
  }

  it("signs_what_was_typed_once_its_author_is_active_again", async () => {
    serve(editablePost());
    const signer = draw();
    await typeTitle();
    awayAndBack();
    expect(screen.getByTestId("postEdit.title.input")).toHaveValue("Titled by its author");
    fireEvent.click(sign());
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(prepared).toEqual([A]);
  });

  it("a_press_while_another_account_is_active_prepares_and_signs_nothing", async () => {
    serve(editablePost());
    const signer = draw();
    await typeTitle();
    switchInAnotherTab(B);
    fireEvent.click(sign());
    await settled();
    expect(prepared).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
    switchInAnotherTab(A);
    fireEvent.click(sign());
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(prepared).toEqual([A]);
  });

  it("a_change_away_and_back_while_the_edit_is_prepared_signs_nothing_and_retry_does", async () => {
    serve(editablePost());
    const signer = draw();
    await typeTitle();
    meanwhile = awayAndBack;
    fireEvent.click(sign());
    const retry = await screen.findByText("Retry");
    expect(signer.sign).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(prepared).toEqual([A, A]);
  });

  it.each([
    ["to_another_account", () => switchInAnotherTab(B)],
    ["away_and_back", awayAndBack],
  ])("a_press_held_for_a_picture_is_let_go_by_a_change_%s", async (_way, moves) => {
    const { bytes, signer } = await pictureGoingUp();
    fireEvent.click(sign());
    await screen.findByLabelText("Close");
    moves();
    await bytes.answer("land");
    await settled();
    expect(prepared).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
    // NetworkError.md:3: a press that ended with nothing sent says so.
    expect(screen.getByText("That didn't send. Try again.")).toBeInTheDocument();
    switchInAnotherTab(A);
    // The picture goes up again as its author's, and the edit waits for a press.
    await waitFor(() => expect(bytes.calls()).toBe(2));
    await bytes.answer("land");
    await waitFor(() => expect(gate()).toBeNull());
    await settled();
    expect(prepared).toEqual([]);
    fireEvent.click(screen.getByTestId("postEdit.fault.retry"));
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(prepared).toEqual([A]);
  });

  it("a_picture_framed_while_another_account_is_active_goes_up_once_its_author_is_back", async () => {
    serve(editablePost({ attachments: [attachment("m-1")] }));
    const bytes = uploads();
    draw();
    await cropOneMore();
    switchInAnotherTab(B);
    fireEvent.click(screen.getByTestId("composeCrop.next"));
    await settled();
    expect(bytes.calls()).toBe(0);
    switchInAnotherTab(A);
    await waitFor(() => expect(bytes.calls()).toBe(1));
    await bytes.answer("land");
    await waitFor(() => expect(gate()).toBeNull());
  });

  it.each([
    ["to_another_account_and_later_back", () => switchInAnotherTab(B)],
    ["away_and_back", awayAndBack],
  ])("a_post_read_over_a_change_%s_is_read_again_for_its_author", async (_way, moves) => {
    serve(editablePost());
    const reads: (string | null)[] = [];
    server.use(
      gqlLink.query("PostDetail", () => {
        reads.push(activeNow());
        if (reads.length === 1) moves();
        const data = editablePost();
        data.post.title.value = `read ${reads.length}`;
        return HttpResponse.json({ data });
      }),
    );
    draw();
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    await settled();
    switchInAnotherTab(A);
    expect(await screen.findByTestId("postEdit.title.input")).toHaveValue("read 2");
    expect(reads).toEqual([A, A]);
  });

  it("another_accounts_read_never_lets_go_of_a_change_still_settling", async () => {
    const post = editablePost();
    post.post.landing.state = "PENDING";
    serve(post);
    const asked: (string | null)[] = [];
    server.use(
      gqlLink.query("PostEditStanding", ({ request }) => {
        // Who it was sent as: the switch can land before it is answered.
        const sent = request.headers.get("authorization");
        const as =
          sent === "Bearer access-1" || sent === `Bearer access-${A}` ? A : sent === `Bearer access-${B}` ? B : null;
        asked.push(as);
        const state = as === A ? "PENDING" : "LANDED";
        return HttpResponse.json({
          data: { post: { __typename: "Post", id: "p1", landing: { __typename: "Landing", state }, removal: null } },
        });
      }),
    );
    draw({ settlingPollMs: 20 });
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    const line = "Your last change is still settling.";
    expect(screen.getByText(line)).toBeInTheDocument();
    switchInAnotherTab(B);
    await settled(100);
    expect(screen.getByText(line)).toBeInTheDocument();
    expect(asked).not.toContain(B);
  });

  // The result stands under the account that pressed alone, "hidden under
  // another account and there again when it returns" (SignOutConfirm.md:41).
  describe("an edit taken while its account is away", () => {
    const LANDING = "/posts/p1?edited=1";
    const AWAY = [
      ["heard_of", () => switchInAnotherTab(B)],
      ["not_heard_of_yet", () => void writeFromAnotherTab(B)],
      ["to_nobody_signed_in", signOutInAnotherTab],
    ] as const;
    const returned = () => fireEvent(window, new Event("focus"));
    const taken: WriteResult[] = [{ kind: "done", id: "w0", state: "RELAYING" }];

    /** A presses, `change` comes while the signing is out, and then its answer. */
    async function signedOver(
      change: () => void,
      { results = taken, from }: { results?: WriteResult[]; from?: string } = {},
    ) {
      serve(editablePost());
      let answer: () => void = () => {};
      const out = new Promise<void>((resolve) => {
        answer = resolve;
      });
      const signer = draw({ from, signer: fakeWriteSigner({ sign: vi.fn(async () => (await out, results)) }) });
      await typeTitle();
      fireEvent.click(sign());
      await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
      change();
      await act(async () => answer());
      await settled();
      return signer;
    }

    /** Counts the post's reads from here on; `during` runs inside the first. */
    function readsOfThePost(during: () => void = () => {}) {
      const as: (string | null)[] = [];
      server.use(
        gqlLink.query("PostDetail", () => {
          as.push(activeNow());
          if (as.length === 1) during();
          return HttpResponse.json({ data: editablePost() });
        }),
      );
      return as;
    }

    it.each(AWAY)("nothing_opens_and_nothing_is_said_a_change_%s", async (_way, change) => {
      await signedOver(change);
      returned();
      await settled();
      expect(push).not.toHaveBeenCalled();
      expect(screen.queryByTestId("postEdit.fault.retry")).toBeNull();
    });

    it.each(AWAY)("the_post_opens_once_its_author_is_back_and_never_again_a_change_%s", async (_way, change) => {
      await signedOver(change);
      push.mockClear();
      const reads = readsOfThePost();
      switchInAnotherTab(A);
      await waitFor(() => expect(push.mock.calls).toEqual([[LANDING]]));
      // As at any taken edit, the page opens on the post read again.
      expect(reads).toEqual([A]);
      switchInAnotherTab(B);
      switchInAnotherTab(A);
      returned();
      await settled();
      expect(push).toHaveBeenCalledTimes(1);
    });

    it("an_edit_begun_in_the_stream_returns_to_it_once_its_author_is_back", async () => {
      await signedOver(() => switchInAnotherTab(B), { from: "stream:p1/saved" });
      expect(push).not.toHaveBeenCalled();
      switchInAnotherTab(A);
      await waitFor(() => expect(push.mock.calls).toEqual([["/reel/p1"]]));
    });

    it("the_post_opens_as_the_author_comes_back_to_a_tab_told_of_no_change", async () => {
      await signedOver(() => void writeFromAnotherTab(B));
      push.mockClear();
      writeFromAnotherTab(A);
      await settled();
      expect(push).not.toHaveBeenCalled();
      returned();
      returned();
      await settled();
      expect(push.mock.calls).toEqual([[LANDING]]);
    });

    it.each([
      ["sign", () => fireEvent.click(sign())],
      ["leave", () => fireEvent.click(screen.getByLabelText(EDIT_LEAVE_LABEL))],
    ])("a_press_on_%s_in_a_tab_told_of_no_change_opens_the_post_and_signs_nothing_more", async (_what, presses) => {
      const signer = await signedOver(() => void writeFromAnotherTab(B));
      push.mockClear();
      writeFromAnotherTab(A);
      presses();
      await settled();
      expect(push.mock.calls).toEqual([[LANDING]]);
      expect(prepared).toEqual([A]);
      expect(signer.sign).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("post-edit-discard-confirm")).not.toHaveAttribute("open");
    });

    it("a_change_in_the_instant_the_post_is_read_again_opens_nothing_until_the_return", async () => {
      await signedOver(() => void readsOfThePost(() => switchInAnotherTab(B)));
      expect(push).not.toHaveBeenCalled();
      switchInAnotherTab(A);
      await waitFor(() => expect(push.mock.calls).toEqual([[LANDING]]));
    });

    it("an_author_gone_again_while_the_return_reads_the_post_finds_it_at_the_next_return", async () => {
      await signedOver(() => switchInAnotherTab(B));
      push.mockClear();
      const reads = readsOfThePost(() => switchInAnotherTab(B));
      switchInAnotherTab(A);
      await waitFor(() => expect(reads).toHaveLength(1));
      await settled();
      expect(push).not.toHaveBeenCalled();
      switchInAnotherTab(A);
      await waitFor(() => expect(push.mock.calls).toEqual([[LANDING]]));
      await settled();
      expect(push).toHaveBeenCalledTimes(1);
    });

    // The router drops a navigation on its way at a step through the history or
    // a newer one (`go-until-gone.ts`), and the edit still stands.
    it.each([
      ["sign", () => fireEvent.click(sign())],
      ["leave", () => fireEvent.click(screen.getByLabelText(EDIT_LEAVE_LABEL))],
    ])("a_page_lost_on_its_way_opens_again_at_%s_and_nothing_more_is_signed", async (_what, presses) => {
      const signer = await signedOver(() => switchInAnotherTab(B));
      push.mockClear();
      switchInAnotherTab(A);
      await waitFor(() => expect(push.mock.calls).toEqual([[LANDING]]));
      await settled();
      presses();
      await settled();
      expect(push.mock.calls).toEqual([[LANDING], [LANDING]]);
      expect(prepared).toEqual([A]);
      expect(signer.sign).toHaveBeenCalledTimes(1);
    });

    it("the_returns_read_is_sent_as_its_author_or_not_at_all", async () => {
      await signedOver(() => switchInAnotherTab(B));
      push.mockClear();
      const sentWith: (string | null)[] = [];
      let refreshed = 0;
      server.use(
        gqlLink.query("PostDetail", ({ request }) => {
          sentWith.push(request.headers.get("authorization"));
          return HttpResponse.json({ data: editablePost() });
        }),
        // The return left no token in hand; B signs in while the refresh is out.
        gqlLink.mutation("RefreshSession", ({ variables }) => {
          const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
          refreshed += 1;
          if (refreshed === 1) writeFromAnotherTab(B);
          return HttpResponse.json({
            data: {
              refreshSession: {
                __typename: "AuthPayload",
                auth: {
                  __typename: "AuthSession",
                  accessToken: `access-${id}`,
                  refreshToken: `refresh-${id}`,
                  user: { __typename: "User", id, accountFreeze: null },
                },
                userErrors: [],
              },
            },
          });
        }),
      );
      switchInAnotherTab(A);
      await waitFor(() => expect(refreshed).toBeGreaterThan(0));
      await settled(150);
      expect(sentWith).toEqual([]);
      expect(push).not.toHaveBeenCalled();
      switchInAnotherTab(A);
      await waitFor(() => expect(push.mock.calls).toEqual([[LANDING]]));
      expect(sentWith).toEqual([`Bearer access-${A}`]);
    });

    it("an_edit_gone_with_its_tab_opens_nothing_there_though_its_author_is_active_by_the_answer", async () => {
      await signedOver(() => {
        cleanup();
        awayAndBack();
      });
      expect(push).not.toHaveBeenCalled();
    });

    it("control_an_edit_its_own_author_left_meanwhile_still_opens_the_post", async () => {
      await signedOver(cleanup);
      expect(push.mock.calls).toEqual([[LANDING]]);
    });

    describe("a_post_found_removed_once_the_edit_is_gone", () => {
      /** The edit goes and `change` comes while the preparation, or the signing, is out; then its refusal. */
      async function removedOver(at: "prepare" | "signing", change: () => void) {
        serve(editablePost());
        let refuse: () => void = () => {};
        const out = new Promise<void>((resolve) => {
          refuse = resolve;
        });
        const reads: (string | null)[] = [];
        server.use(
          gqlLink.query("PostEditStanding", () => {
            reads.push(activeNow());
            return HttpResponse.json({
              data: {
                post: {
                  __typename: "Post",
                  id: "p1",
                  landing: { __typename: "Landing", state: "LANDED" },
                  removal: { __typename: "Removal", at: "2026-12-01T10:00:00Z", by: "AUTHOR" },
                },
              },
            });
          }),
        );
        const refused = { code: "BAD_INPUT", message: "removed content takes no edit", field: ["id"] } as const;
        let asked = 0;
        if (at === "prepare") {
          server.use(
            gqlLink.mutation("PreparePostEdit", async () => {
              asked += 1;
              await out;
              return HttpResponse.json({
                data: {
                  preparePostEdit: {
                    __typename: "PrepareContentPayload",
                    node: null,
                    writes: null,
                    userErrors: [{ __typename: "UserError", ...refused }],
                  },
                },
              });
            }),
          );
        }
        // The refusal names its write; one that names nothing is the whole act's own line.
        const results: WriteResult[] = [
          { kind: "refused", id: "w0", errors: [{ ...refused, field: ["proposals", "0"] }] },
        ];
        draw({
          signer: fakeWriteSigner({
            sign: vi.fn(async () => {
              asked += 1;
              await out;
              return results;
            }),
          }),
        });
        await typeTitle();
        const before = reads.length;
        fireEvent.click(sign());
        await waitFor(() => expect(asked).toBe(1));
        cleanup();
        change();
        await act(async () => refuse());
        await settled(150);
        return reads.slice(before);
      }

      it.each([
        ["prepare", "another_account_active", () => switchInAnotherTab(B)],
        ["prepare", "its_author_away_and_back", awayAndBack],
        ["signing", "another_account_active", () => switchInAnotherTab(B)],
        ["signing", "its_author_away_and_back", awayAndBack],
      ] as const)("moves_nothing_at_the_%s_%s", async (at, _who, change) => {
        // The post was asked about, and found removed.
        expect(await removedOver(at, change)).toHaveLength(1);
        expect(push).not.toHaveBeenCalled();
      });

      it.each(["prepare", "signing"] as const)("control_opens_its_page_for_its_own_author_at_the_%s", async (at) => {
        await removedOver(at, () => {});
        expect(push.mock.calls).toEqual([["/posts/p1"]]);
      });
    });

    it("an_edit_that_is_gone_opens_nothing_at_the_return", async () => {
      await signedOver(() => switchInAnotherTab(B));
      push.mockClear();
      cleanup();
      switchInAnotherTab(A);
      returned();
      await settled();
      expect(push).not.toHaveBeenCalled();
    });

    it("control_a_failed_signing_opens_nothing_at_the_return", async () => {
      await signedOver(() => switchInAnotherTab(B), {
        results: [{ kind: "refused", id: "w0", errors: [{ message: "no", code: "NOT_FOUND", field: null }] }],
      });
      switchInAnotherTab(A);
      returned();
      await settled();
      expect(push).not.toHaveBeenCalled();
    });

    it("control_with_no_change_the_post_is_read_once_and_opens_once", async () => {
      let reads: (string | null)[] = [];
      await signedOver(() => {
        reads = readsOfThePost();
      });
      returned();
      await settled();
      expect(reads).toEqual([A]);
      expect(push.mock.calls).toEqual([[LANDING]]);
    });
  });
});
