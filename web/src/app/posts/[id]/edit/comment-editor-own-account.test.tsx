// A COMMENT'S EDIT BELONGS TO THE ACCOUNT THAT PRESSED (SignOutConfirm.md:41,
// :79). Another tab changes the browser's account while the edit still has
// something out, or holds a press: nothing goes up, is prepared, is signed or
// is said as the account that came after, and a press let go is never released
// later. A tag or a citation is any member's to add, so the server refuses
// none of what would go out as the wrong one.

import { InMemoryCache } from "@apollo/client";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Kind } from "graphql";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import type { CommentView } from "@/lib/api/content-api";
import type { IdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { echoedMedia } from "@/test/media-echo";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { citable, stagedEdit, stagedWriteState, viewerStagedWrites } from "@/test/staged-edits";
import { CommentEditor } from "./comment-editor";

// The device's upload digest, pinned so the server can echo it (test/media-echo.ts).
vi.mock("@/lib/api/media-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/media-api")>()),
  uploadDigestOf: async () => "ee".repeat(32),
}));

const A = "acct-a";
const B = "acct-b";
const PLAIN = "That didn't send. Try again.";
const NOT_THROUGH = "That didn't go through. Try again.";
const NO_WORD = "Can't reach the server — this may or may not have gone through.";
const SETTLING = "Your last change is still settling.";

const accountOf = (request: Request) =>
  (request.headers.get("authorization") ?? "").replace(/^Bearer ?/, "").replace(/^(access|fresh)-/, "") || null;

const refusedToken = () =>
  HttpResponse.json<{ data: null; errors: { message: string; extensions: Record<string, unknown> }[] }>({
    data: null,
    errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }],
  });

const unmarked = (id: unknown) =>
  HttpResponse.json<{ data: Record<string, unknown> }>({
    data: { comment: { __typename: "Comment", id, sensitiveSelfMark: false, sensitiveReason: null } },
  });

const server = startMswServer(
  viewerStagedWrites(),
  gqlLink.query("CommentSelfMark", ({ variables }) => unmarked(variables.id)),
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: `fresh-${id}`,
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id },
          },
          userErrors: [],
        },
      },
    });
  }),
);

const settle = (ms = 80) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** Something the test lets through when it says so. */
function gate() {
  let open: () => void = () => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { passed, open: () => act(async () => open()) };
}

const awayAndBack = () => {
  switchInAnotherTab(B);
  switchInAnotherTab(A);
};

const CHANGES = [
  ["heard_of", () => switchInAnotherTab(B)],
  ["not_heard_of_yet", () => void writeFromAnotherTab(B)],
  ["away_and_back", awayAndBack],
] as const;

type Answering = {
  /** Runs before the answer to the first ask. */
  readonly before?: () => Promise<void> | void;
  /** The first ask's token is refused, so the guard refreshes and asks again. */
  readonly refuseFirst?: boolean;
};

/** Answers every prepare an edit makes, and says which was asked, as whom. */
function prepares({ before = () => {}, refuseFirst = false }: Answering = {}) {
  const asked: string[] = [];
  const answer = (name: string, field: string, payload: string) =>
    gqlLink.mutation(name, async ({ request }) => {
      asked.push(`${name} ${accountOf(request)}`);
      if (asked.length === 1) {
        await before();
        if (refuseFirst) return refusedToken();
      }
      return HttpResponse.json({
        data: {
          [field]: {
            __typename: payload,
            ...(payload === "PrepareContentPayload" ? { node: "c1" } : {}),
            writes: [
              {
                __typename: "PreparedWrite",
                id: `w${asked.length}`,
                family: "TAG",
                canonicalProposal: "cHJvcG9zYWw=",
                gcAfterEpochs: 8,
              },
            ],
            userErrors: [],
          },
        },
      });
    });
  server.use(
    answer("PrepareCommentEdit", "prepareCommentEdit", "PrepareContentPayload"),
    answer("PrepareTag", "prepareTag", "PreparePayload"),
    answer("PrepareReference", "prepareReference", "PreparePayload"),
  );
  return asked;
}

/** Answers the uploads, and says as whom each one was sent. */
function uploads({ before = () => {}, refuseFirst = false }: Answering = {}) {
  const sentAs: (string | null)[] = [];
  server.use(
    gqlLink.mutation("UploadMedia", async ({ request }) => {
      sentAs.push(accountOf(request));
      const nth = sentAs.length;
      if (nth === 1) {
        await before();
        if (refuseFirst) return refusedToken();
      }
      return HttpResponse.json({
        data: {
          uploadMedia: { __typename: "UploadMediaPayload", media: echoedMedia(`up-${nth}`), userErrors: [] },
        },
      });
    }),
  );
  return sentAs;
}

/** jsdom has no canvas and no WebP encoder, so the encode is stubbed whole. */
function installEncoder(before: () => Promise<void> = () => Promise.resolve()) {
  const read = vi.fn(async () => {
    await before();
    return { width: 1200, height: 1200, close: () => {} };
  });
  vi.stubGlobal("createImageBitmap", read);
  class Canvas {
    constructor(
      public width: number,
      public height: number,
    ) {}
    getContext() {
      return { drawImage: () => {} };
    }
    async convertToBlob({ type }: { type: string }) {
      return new Blob([new Uint8Array(8)], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  return read;
}

beforeEach(() => {
  installEncoder();
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

function comment(over: Record<string, unknown> = {}): CommentView {
  return {
    __typename: "Comment",
    id: "c1",
    content: { __typename: "ModeratedText", value: "The headland.", status: "NORMAL" },
    attachments: [],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    topics: [],
    referenceCount: 0,
    landing: { __typename: "Landing", state: "LANDED" },
    license: { __typename: "License", attribution: 0, provenance: 0 },
    ...over,
  } as unknown as CommentView;
}

/** The edit as A opens it. */
function openEdit({
  signer = {},
  target = comment(),
  identity = fakeIdentityStore({ keyOnDevice: true }),
  onSigned = vi.fn<() => void>(),
  cache,
}: {
  signer?: Partial<WriteSigner>;
  target?: CommentView;
  identity?: IdentityStore;
  onSigned?: Mock<() => void>;
  cache?: InMemoryCache;
} = {}) {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const onLeave = vi.fn();
  const writeSigner = fakeWriteSigner(signer);
  const { unmount } = renderWithProviders(
    <CommentEditor
      store={identity}
      comment={target}
      parentId={null}
      postId="p1"
      targetLabel="The long way home"
      onLeave={onLeave}
      onSigned={onSigned}
      onRemoved={vi.fn()}
      settlingPollMs={20}
    />,
    { store, writeSigner, cache },
  );
  return { onSigned, onLeave, signer: writeSigner, unmount };
}

const commit = () => screen.getByTestId("commentEdit.sign");
async function pressSign() {
  await waitFor(() => expect(commit()).toBeEnabled());
  fireEvent.click(commit());
}

async function addTag(name = "tidepools") {
  fireEvent.click(await screen.findByTestId("commentEdit.tags.add"));
  fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), { target: { value: name } });
  fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", name)));
  fireEvent.click(screen.getByTestId(byNode("tagPicker.done")));
}

async function addCitation() {
  server.use(citable("p-cited"));
  fireEvent.click(await screen.findByTestId("commentEdit.references.add"));
  fireEvent.change(await screen.findByRole("searchbox", { name: "Cite something" }), { target: { value: "fold" } });
  fireEvent.click(await screen.findByTestId(byNode("referencePicker.result", "1")));
  fireEvent.click(screen.getByTestId(byNode("referencePicker.done")));
}

const CLAIMS = [
  ["tag", addTag, "PrepareTag"],
  ["citation", addCitation, "PrepareReference"],
] as const;

async function newWords() {
  fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "The far headland." } });
}

const leave = () => fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
const discardAsked = () => screen.getByTestId("comment-edit-discard-confirm").hasAttribute("open");

async function pickPicture() {
  const input = await screen.findByTestId("comment-edit-media-input");
  const file = new File([new Uint8Array([1, 2, 3])], "a.jpg", { type: "image/jpeg" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);
}

describe.each(CLAIMS)("an edit that changes only a %s", (_what, change, prepare) => {
  it("is_never_prepared_again_as_the_account_a_refused_token_finds", async () => {
    const asked = prepares({ before: () => void writeFromAnotherTab(B), refuseFirst: true });
    const { signer, onSigned } = openEdit();
    await change();
    await pressSign();
    await waitFor(() => expect(asked).toHaveLength(1));
    await settle();
    // Nothing of A's press is said while B is active, and it is there again for A.
    expect(screen.queryByText(PLAIN)).toBeNull();
    switchInAnotherTab(A);
    expect(await screen.findByText(PLAIN)).toBeInTheDocument();
    expect(asked).toEqual([`${prepare} ${A}`]);
    expect(signer.sign).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
  });

  it.each(CHANGES)("prepared_over_a_change_%s_is_not_signed", async (_way, moves) => {
    const asked = prepares({ before: moves });
    const { signer, onSigned } = openEdit();
    await change();
    await pressSign();
    await waitFor(() => expect(asked).toHaveLength(1));
    await settle();
    expect(screen.queryAllByText(PLAIN)).toHaveLength(moves === awayAndBack ? 1 : 0);
    switchInAnotherTab(A);
    expect(await screen.findByText(PLAIN)).toBeInTheDocument();
    expect(asked).toEqual([`${prepare} ${A}`]);
    expect(signer.sign).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
  });

  it("pressed_while_another_account_is_active_does_nothing", async () => {
    const asked = prepares();
    const { signer } = openEdit();
    await change();
    await waitFor(() => expect(commit()).toBeEnabled());
    switchInAnotherTab(B);
    fireEvent.click(commit());
    await settle();
    expect(asked).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
    expect(screen.queryByText(PLAIN)).toBeNull();
    // Its own account back again, the edit goes on with what was chosen.
    switchInAnotherTab(A);
    await pressSign();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(asked).toEqual([`${prepare} ${A}`]);
  });
});

describe("a press held for its uploads", () => {
  it.each(CHANGES)("is_let_go_by_a_change_%s", async (_way, moves) => {
    const asked = prepares();
    const landing = gate();
    const sentAs = uploads({ before: () => landing.passed });
    const { signer } = openEdit();
    await pickPicture();
    await waitFor(() => expect(sentAs).toHaveLength(1));
    await pressSign();
    await waitFor(() => expect(commit()).toHaveTextContent("Signing the edit…"), { timeout: 1000 });
    moves();
    await landing.open();
    await settle();
    expect(asked).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
    expect(commit()).toHaveTextContent("Sign the edit");
    expect(screen.queryByText(PLAIN)).toBeNull();
    switchInAnotherTab(A);
    await settle();
    expect(asked).toEqual([]);
  });

  it.each([CHANGES[0], CHANGES[2]])("rests_the_commit_at_the_change_itself_%s", async (_way, moves) => {
    prepares();
    const landing = gate();
    const sentAs = uploads({ before: () => landing.passed });
    openEdit();
    await pickPicture();
    await waitFor(() => expect(sentAs).toHaveLength(1));
    await pressSign();
    await waitFor(() => expect(commit()).toHaveTextContent("Signing the edit…"), { timeout: 1000 });
    moves();
    await waitFor(() => expect(commit()).toHaveTextContent("Sign the edit"));
    await landing.open();
    await settle();
  });
});

describe("an upload", () => {
  const gateLine = () =>
    waitFor(() =>
      expect(screen.getByTestId("commentEdit.gate")).toHaveTextContent(
        "One picture didn't upload. Signing waits for it.",
      ),
    );

  it.each(CHANGES)("encoded_over_a_change_%s_is_not_sent_and_reads_as_failed", async (_way, moves) => {
    const encoding = gate();
    const read = installEncoder(() => encoding.passed);
    const sentAs = uploads();
    openEdit();
    await pickPicture();
    await waitFor(() => expect(read).toHaveBeenCalled());
    moves();
    await encoding.open();
    await gateLine();
    expect(sentAs).toEqual([]);
  });

  it("is_never_sent_again_as_the_account_a_refused_token_finds", async () => {
    const sentAs = uploads({ before: () => void writeFromAnotherTab(B), refuseFirst: true });
    openEdit();
    await pickPicture();
    await gateLine();
    expect(sentAs).toEqual([A]);
  });

  it("taken_up_while_another_account_is_active_goes_up_once_its_own_is_back", async () => {
    const sentAs = uploads();
    openEdit();
    await screen.findByTestId("comment-edit-media-input");
    switchInAnotherTab(B);
    await pickPicture();
    await settle();
    expect(sentAs).toEqual([]);
    switchInAnotherTab(A);
    await waitFor(() => expect(sentAs).toEqual([A]));
  });
});

describe("a signing answered under another account", () => {
  /** A signer whose first answer comes over `moves`; asked again, it says the write is taken. */
  function answeredOver(moves: () => void, answer: (id: string) => WriteResult) {
    const signAgain = vi.fn(async (ids: readonly string[]): Promise<WriteResult[]> =>
      ids.map((id) => ({ kind: "done", id, state: "RELAYING" })),
    );
    const sign = vi.fn(async (writes: readonly { id: string }[]): Promise<WriteResult[]> => {
      moves();
      return writes.map((write) => answer(write.id));
    });
    return { sign, signAgain };
  }
  const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });

  it.each([CHANGES[0], CHANGES[1]])(
    "taken_%s_moves_and_says_nothing_and_is_never_prepared_or_sent_twice",
    async (_way, moves) => {
      const asked = prepares();
      const signer = answeredOver(moves, done);
      const { onSigned } = openEdit({ signer });
      await addTag();
      await pressSign();
      await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
      await settle();
      expect(onSigned).not.toHaveBeenCalled();
      expect(screen.queryByText(PLAIN)).toBeNull();
      // Never busy for good: the commit rests.
      expect(commit()).toHaveTextContent("Sign the edit");
      expect(commit()).toBeEnabled();
      // Its own account back, the edit ends as signed with no press.
      switchInAnotherTab(A);
      await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
      // Once: no later change, return or press gives it again.
      awayAndBack();
      fireEvent.focus(window);
      await pressSign();
      await settle();
      expect(onSigned).toHaveBeenCalledTimes(1);
      expect(signer.signAgain).not.toHaveBeenCalled();
      expect(signer.sign).toHaveBeenCalledTimes(1);
      expect(asked).toEqual([`PrepareTag ${A}`]);
    },
  );

  /** An edit of one tag, taken while B was active; nothing of it is given yet. */
  async function takenUnderB(over: Parameters<typeof openEdit>[0] = {}) {
    const asked = prepares();
    const signer = answeredOver(() => switchInAnotherTab(B), done);
    const identity = fakeIdentityStore({ keyOnDevice: true });
    const cleared = vi.spyOn(identity, "clearHandshake");
    const edit = openEdit({ signer, identity, ...over });
    await addTag();
    await pressSign();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    await settle();
    expect(edit.onSigned).not.toHaveBeenCalled();
    const nothingMore = () => {
      expect(signer.signAgain).not.toHaveBeenCalled();
      expect(signer.sign).toHaveBeenCalledTimes(1);
      expect(cleared).not.toHaveBeenCalled();
      expect(asked).toEqual([`PrepareTag ${A}`]);
    };
    return { ...edit, nothingMore };
  }

  it.each([
    ["visibilitychange", () => fireEvent(document, new Event("visibilitychange"))],
    ["focus", () => fireEvent.focus(window)],
    ["pageshow", () => fireEvent(window, new Event("pageshow"))],
  ] as const)("taken_ends_as_signed_at_a_return_seen_only_by_%s", async (_word, comesBack) => {
    const { onSigned, nothingMore } = await takenUnderB();
    writeFromAnotherTab(A);
    comesBack();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    nothingMore();
  });

  it.each([
    ["the_x", leave],
    ["a_press", () => fireEvent.click(commit())],
  ] as const)("taken_ends_as_signed_at_%s_where_no_word_of_the_return_came", async (_what, acts) => {
    const { onSigned, onLeave, nothingMore } = await takenUnderB();
    writeFromAnotherTab(A);
    acts();
    await settle();
    expect(onSigned).toHaveBeenCalledTimes(1);
    expect(onLeave).not.toHaveBeenCalled();
    expect(discardAsked()).toBe(false);
    nothingMore();
  });

  it("taken_the_x_does_nothing_while_the_other_account_is_active", async () => {
    const { onSigned, onLeave, nothingMore } = await takenUnderB();
    leave();
    await settle();
    expect(discardAsked()).toBe(false);
    expect(onLeave).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
    nothingMore();
  });

  it("taken_the_x_leaves_with_no_question_where_nobody_is_signed_in", async () => {
    const { onSigned, onLeave, nothingMore } = await takenUnderB();
    signOutInAnotherTab();
    leave();
    await settle();
    expect(discardAsked()).toBe(false);
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onSigned).not.toHaveBeenCalled();
    nothingMore();
  });

  it("taken_a_close_that_throws_reads_no_word_back_and_never_a_free_edit", async () => {
    const onSigned = vi.fn((): void => {
      throw new Error("the host broke");
    });
    await takenUnderB({ onSigned });
    switchInAnotherTab(A);
    expect(await screen.findByText(NO_WORD)).toBeInTheDocument();
    expect(onSigned).toHaveBeenCalledTimes(1);
  });

  // A control: green before the ending was remembered too.
  it("taken_gives_nothing_once_the_edit_is_gone", async () => {
    const { onSigned, unmount, nothingMore } = await takenUnderB();
    unmount();
    switchInAnotherTab(A);
    fireEvent.focus(window);
    await settle();
    expect(onSigned).not.toHaveBeenCalled();
    nothingMore();
  });

  it("taken_and_then_changed_closes_as_taken_and_prepares_nothing_more", async () => {
    server.use(stagedWriteState("RELAYING"));
    const asked = prepares();
    const signer = answeredOver(() => switchInAnotherTab(B), done);
    const { onSigned } = openEdit({ signer });
    await addTag();
    await pressSign();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    await settle();
    expect(onSigned).not.toHaveBeenCalled();
    // Changed while its account is away. Then the return this tab has no word
    // of: nothing is drawn between it and the press, so the press ends the edit.
    await addTag("headlands");
    expect(commit()).toBeEnabled();
    writeFromAnotherTab(A);
    expect(onSigned).not.toHaveBeenCalled();
    fireEvent.click(commit());
    // At once, with nothing asked of the server first.
    expect(onSigned).toHaveBeenCalledTimes(1);
    await settle();
    expect(onSigned).toHaveBeenCalledTimes(1);
    expect(signer.signAgain).not.toHaveBeenCalled();
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(asked).toEqual([`PrepareTag ${A}`]);
  });

  it("the_other_accounts_refusal_is_not_read_as_this_edits", async () => {
    prepares();
    const signer = answeredOver(
      () => switchInAnotherTab(B),
      (id) => ({ kind: "refused", id, errors: [{ code: "FORBIDDEN", message: "", field: ["id"] }] }),
    );
    openEdit({ signer });
    await addTag();
    await pressSign();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    await settle();
    expect(screen.queryByText(PLAIN)).toBeNull();
    switchInAnotherTab(A);
    expect(await screen.findByText(PLAIN)).toBeInTheDocument();
    expect(screen.queryByTestId("commentEdit.fault.notice")).toBeNull();
  });

  it("a_retry_answered_for_another_account_gives_up_nothing_of_the_first_signing", async () => {
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const asked = prepares();
    const identity = fakeIdentityStore({ keyOnDevice: true });
    const cleared = vi.spyOn(identity, "clearHandshake");
    const signAgain = vi.fn(async (ids: readonly string[]): Promise<WriteResult[]> => {
      awayAndBack();
      return ids.map((id) => ({ kind: "refused", id, errors: [{ code: "NOT_FOUND", message: "", field: null }] }));
    });
    const sign = vi.fn(async (writes: readonly { id: string }[]): Promise<WriteResult[]> =>
      writes.map((write) => ({ kind: "failed", id: write.id, cause: new Error("offline") })),
    );
    openEdit({ signer: { sign, signAgain }, identity });
    await addTag();
    await pressSign();
    fireEvent.click(await screen.findByTestId("commentEdit.fault.retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(PLAIN)).toBeInTheDocument();
    expect(cleared).not.toHaveBeenCalled();
    expect(asked).toEqual([`PrepareTag ${A}`]);
  });
});

describe("what a press answered over a change", () => {
  const refusedTag = (code: string) => ({
    writes: [],
    userErrors: [{ __typename: "UserError", code, field: null, message: "no" }],
  });
  const twoWrites = {
    writes: ["w1", "w2"].map((id) => ({
      __typename: "PreparedWrite",
      id,
      family: "TAG",
      canonicalProposal: "cHJvcG9zYWw=",
      gcAfterEpochs: 8,
    })),
    userErrors: [],
  };

  it.each([
    ["no_answer", null, () => screen.queryByText(PLAIN)],
    ["a_refusal_on_a_chip", refusedTag("NOT_FOUND"), () => screen.queryByText(/isn't there any more/)],
    ["a_refusal_of_the_whole_edit", refusedTag("INTERNAL"), () => screen.queryByText(NOT_THROUGH)],
    ["the_write_rule", refusedTag("WRITE_RULE_FAILED"), () => screen.queryByTestId("comment-edit-write-rule")],
    ["another_count", twoWrites, () => screen.queryByText(/The count changed while you were editing/)],
  ] as const)("%s_stands_under_its_own_account_alone", async (_what, answer, said) => {
    let asks = 0;
    server.use(
      gqlLink.mutation("PrepareTag", () => {
        asks += 1;
        switchInAnotherTab(B);
        return answer === null
          ? HttpResponse.error()
          : HttpResponse.json({ data: { prepareTag: { __typename: "PreparePayload", ...answer } } });
      }),
    );
    const { signer } = openEdit();
    await addTag();
    await pressSign();
    await waitFor(() => expect(asks).toBe(1));
    await settle();
    expect(said()).toBeNull();
    // Back again with no word of it but the reader's own return.
    writeFromAnotherTab(A);
    fireEvent.focus(window);
    await waitFor(() => expect(said()).toBeInTheDocument());
    expect(signer.sign).not.toHaveBeenCalled();
  });

  it("no_word_back_stands_under_its_own_account_alone_and_the_form_stays_locked", async () => {
    prepares();
    const sign = vi.fn(async (writes: readonly { id: string }[]): Promise<WriteResult[]> => {
      switchInAnotherTab(B);
      return writes.map(({ id }) => ({
        kind: "refused",
        id,
        errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN", message: "", field: null }],
      }));
    });
    openEdit({ signer: { sign } });
    await addTag();
    await pressSign();
    await waitFor(() => expect(sign).toHaveBeenCalledTimes(1));
    await settle();
    expect(screen.queryByText(NO_WORD)).toBeNull();
    expect(screen.getByTestId("commentEdit.header.leave")).toHaveAttribute("aria-label", "Close");
    switchInAnotherTab(A);
    expect(await screen.findByText(NO_WORD)).toBeInTheDocument();
  });
});

/**
 * Makes B the active account between two requests: once the `nth` answer to
 * `name` is taken, and before the next is asked. A change while a query is out
 * is no case of its own: the client's chain refuses that answer (`apollo-link.ts`).
 */
function movesAfter(name: string, nth: number) {
  const cache = new InMemoryCache();
  const write: InMemoryCache["write"] = cache.write.bind(cache);
  const moved = vi.fn(() => switchInAnotherTab(B));
  let answers = 0;
  cache.write = (options) => {
    const written = write(options);
    const [asked] = options.query.definitions;
    if (asked?.kind === Kind.OPERATION_DEFINITION && asked.name?.value === name) {
      answers += 1;
      if (answers === nth) queueMicrotask(moved);
    }
    return written;
  };
  return { cache, moved };
}

describe("what the edit reads on its own", () => {
  it("a_mark_read_after_a_failed_read_takes_its_fault_line_away", async () => {
    let fails = true;
    server.use(
      gqlLink.query("CommentSelfMark", ({ variables }) => (fails ? HttpResponse.error() : unmarked(variables.id))),
    );
    openEdit();
    expect(await screen.findByTestId("comment-edit-mark-failed")).toBeInTheDocument();
    fails = false;
    switchInAnotherTab(B);
    await settle();
    switchInAnotherTab(A);
    await waitFor(() => expect(screen.queryByTestId("comment-edit-mark-failed")).toBeNull());
    await addTag();
    await waitFor(() => expect(commit()).toBeEnabled());
  });

  it("the_kept_pictures_are_asked_after_as_its_own_account_or_not_at_all", async () => {
    const askedAs: (string | null)[] = [];
    server.use(
      gqlLink.query("MediaAttachmentStatus", ({ request, variables }) => {
        askedAs.push(accountOf(request));
        return HttpResponse.json({ data: { mediaAttachment: echoedMedia(String(variables.id)) } });
      }),
    );
    const asked = prepares();
    const { cache, moved } = movesAfter("MediaAttachmentStatus", 2);
    openEdit({ target: comment({ attachments: ["m1", "m2", "m3"].map((id) => echoedMedia(id)) }), cache });
    await newWords();
    await pressSign();
    await waitFor(() => expect(moved).toHaveBeenCalledTimes(1));
    await settle();
    expect(askedAs).toEqual([A, A]);
    expect(asked).toEqual([]);
  });

  it("its_staged_writes_read_over_a_change_let_go_of_no_edit", async () => {
    // The first signing expired because another edit of the comment was
    // prepared elsewhere; the account changes between the two pages that say so.
    const askedAs: (string | null)[] = [];
    const { cache, moved } = movesAfter("ViewerStagedWritesPage", 1);
    server.use(
      stagedWriteState("EXPIRED"),
      gqlLink.query("ViewerStagedWritesPage", ({ request, variables }) => {
        askedAs.push(accountOf(request));
        const more = (variables.after ?? null) === null;
        return HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              stagedWrites: {
                __typename: "StagedWriteConnection",
                edges: [],
                pageInfo: { __typename: "PageInfo", hasNextPage: more, endCursor: more ? "page-1" : null },
              },
            },
          },
        });
      }),
    );
    const asked = prepares();
    const sign = vi.fn(async (writes: readonly { id: string }[]): Promise<WriteResult[]> =>
      writes.map(({ id }) => ({ kind: "failed", id, cause: new Error("offline") })),
    );
    const signAgain = vi.fn(async (ids: readonly string[]): Promise<WriteResult[]> =>
      ids.map((id) => ({
        kind: "refused",
        id,
        errors: [{ code: "STAGED_WRITE_EXPIRED", message: "", field: null }],
      })),
    );
    openEdit({ signer: { sign, signAgain }, cache });
    await newWords();
    await pressSign();
    fireEvent.click(await screen.findByTestId("commentEdit.fault.retry"));
    await waitFor(() => expect(moved).toHaveBeenCalledTimes(1));
    await settle(150);
    expect(askedAs).toEqual([A]);
    server.use(
      viewerStagedWrites([
        stagedEdit({ id: "elsewhere", state: "AWAITING_APPROVAL", seq: 5 }),
        stagedEdit({ id: "w1", state: "EXPIRED", seq: 4 }),
      ]),
    );
    switchInAnotherTab(A);
    fireEvent.click(await screen.findByTestId("commentEdit.fault.retry"));
    await settle(150);
    expect(asked).toEqual([`PrepareCommentEdit ${A}`]);
    expect(screen.getByTestId("commentEdit.elsewhere")).toBeInTheDocument();
  });

  it("another_accounts_standing_never_lets_a_held_edit_go", async () => {
    const askedAs: (string | null)[] = [];
    server.use(
      gqlLink.query("CommentEditStanding", ({ request }) => {
        const by = accountOf(request);
        askedAs.push(by);
        return HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: "c1",
              landing: { __typename: "Landing", state: by === A ? "PENDING" : "LANDED" },
              removal: null,
            },
          },
        });
      }),
    );
    openEdit({ target: comment({ landing: { __typename: "Landing", state: "PENDING" } }) });
    await waitFor(() => expect(askedAs.length).toBeGreaterThan(0));
    expect(screen.getByText(SETTLING)).toBeInTheDocument();
    switchInAnotherTab(B);
    await settle(150);
    expect(screen.getByText(SETTLING)).toBeInTheDocument();
    expect(askedAs).not.toContain(B);
  });

  it("the_mark_is_asked_as_the_edits_own_account_and_again_once_it_is_back", async () => {
    const askedAs: (string | null)[] = [];
    server.use(
      gqlLink.query("CommentSelfMark", ({ request, variables }) => {
        askedAs.push(accountOf(request));
        if (askedAs.length > 1) return unmarked(variables.id);
        writeFromAnotherTab(B);
        return refusedToken();
      }),
    );
    openEdit();
    await waitFor(() => expect(askedAs.length).toBeGreaterThan(0));
    await settle();
    expect(askedAs).toEqual([A]);
    switchInAnotherTab(A);
    await waitFor(() => expect(askedAs).toEqual([A, A]));
    await addTag();
    await waitFor(() => expect(commit()).toBeEnabled());
  });

  it("citations_answered_under_another_account_are_read_again_for_its_own", async () => {
    const cited = (id: string) => ({
      __typename: "ReferenceClaim",
      targetId: `l1-${id}`,
      relevance: 0.1,
      support: 0.1,
      withdrawalCost: 1,
      rawRelevance: 0.1,
      rawSupport: 0.1,
      pending: false,
      target: { __typename: "User", id, handle: id, displayName: { __typename: "ModeratedText", value: id } },
    });
    let reads = 0;
    server.use(
      gqlLink.query("CommentReferences", () => {
        reads += 1;
        if (reads === 1) switchInAnotherTab(B);
        const references = reads === 1 ? [cited("ada")] : [cited("ada"), cited("bo")];
        return HttpResponse.json({ data: { comment: { __typename: "Comment", id: "c1", references } } });
      }),
    );
    openEdit({ target: comment({ referenceCount: 2 }) });
    await waitFor(() => expect(reads).toBe(1));
    await settle();
    expect(screen.queryByTestId("commentEdit.words.input")).toBeNull();
    switchInAnotherTab(A);
    const list = await screen.findByTestId("comment-edit-reference-list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    // Once it stands, a change of account takes nothing from it.
    switchInAnotherTab(B);
    await settle();
    expect(screen.getByTestId("commentEdit.words.input")).toBeInTheDocument();
  });
});
