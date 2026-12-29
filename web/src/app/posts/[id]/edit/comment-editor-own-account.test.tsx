// A COMMENT'S EDIT BELONGS TO THE ACCOUNT THAT PRESSED (SignOutConfirm.md:41,
// :79). Another tab changes the browser's account while the edit still has
// something out, or holds a press: nothing goes up, is prepared, is signed or
// is said as the account that came after, and a press let go is never released
// later. A tag or a citation is any member's to add, so the server refuses
// none of what would go out as the wrong one.

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CommentView } from "@/lib/api/content-api";
import type { IdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { echoedMedia } from "@/test/media-echo";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { citable, stagedWriteState, viewerStagedWrites } from "@/test/staged-edits";
import { CommentEditor } from "./comment-editor";

// The device's upload digest, pinned so the server can echo it (test/media-echo.ts).
vi.mock("@/lib/api/media-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/media-api")>()),
  uploadDigestOf: async () => "ee".repeat(32),
}));

const A = "acct-a";
const B = "acct-b";
const PLAIN = "That didn't send. Try again.";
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
}: {
  signer?: Partial<WriteSigner>;
  target?: CommentView;
  identity?: IdentityStore;
} = {}) {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const onSigned = vi.fn();
  const writeSigner = fakeWriteSigner(signer);
  renderWithProviders(
    <CommentEditor
      store={identity}
      comment={target}
      parentId={null}
      postId="p1"
      targetLabel="The long way home"
      onLeave={vi.fn()}
      onSigned={onSigned}
      onRemoved={vi.fn()}
      settlingPollMs={20}
    />,
    { store, writeSigner },
  );
  return { onSigned, signer: writeSigner };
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
      switchInAnotherTab(A);
      await pressSign();
      await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
      expect(signer.signAgain).toHaveBeenCalledTimes(1);
      expect(signer.sign).toHaveBeenCalledTimes(1);
      expect(asked).toEqual([`PrepareTag ${A}`]);
    },
  );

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
    switchInAnotherTab(A);
    await addTag("headlands");
    await pressSign();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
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

describe("what the edit reads on its own", () => {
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
