// A COMMENT'S EDIT OPENED FROM A CARD STANDS IN THE SHELL, beside the pages, so
// no navigation takes it away. The tab can come to stand for another account
// under it, by way of the sign-in screen; the edit is gone then, with what was
// typed, and nothing says so (SignOutConfirm.md:77, :79, :81).

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useLayoutEffect, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CommentEditor } from "@/app/posts/[id]/edit/comment-editor";
import { TabOpenerContext, useTabFollowsAccount, useTabOpener } from "@/lib/session/tab-follows-account";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { viewerStagedWrites } from "@/test/staged-edits";

import { CommentEditDoor, useOpenCommentEdit, type CommentEditAsk, type CommentEditRequest } from "./comment-edit-door";

const place = vi.hoisted(() => ({ path: "/history", listeners: new Set<() => void>() }));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    place.listeners.add(listener);
    return () => void place.listeners.delete(listener);
  };
  const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
  return {
    useRouter: () => router,
    useSearchParams: () => new URLSearchParams(),
    usePathname: () =>
      useSyncExternalStore(
        subscribe,
        () => place.path,
        () => place.path,
      ),
  };
});

const A = "acct-a";
const B = "acct-b";

/** What A's own card asks for; `author` is null where the comment names none. */
function ask(id: string, author: string | null = A) {
  const onLeave = vi.fn<() => void>();
  const onSigned = vi.fn<() => void>();
  const asked: CommentEditAsk = {
    comment: {
      __typename: "Comment",
      id,
      author: author === null ? null : { __typename: "User", id: author },
      content: { __typename: "ModeratedText", value: "The headland.", status: "NORMAL" },
      attachments: [],
      attachmentsStatus: "NORMAL",
      sensitiveSelfMark: false,
      sensitiveReason: null,
      topics: [],
      referenceCount: 0,
      landing: { __typename: "Landing", state: "LANDED" },
      license: { __typename: "License", attribution: 0, provenance: 0 },
    } as unknown as CommentEditAsk["comment"],
    parentId: null,
    postId: "p1",
    threadFrom: "history",
    targetLabel: "The long way home",
    onLeave,
    onSigned,
  };
  return { asked, onLeave, onSigned };
}

/** A card whose menu opens its comment's edit. */
function Card({ asked }: { asked: CommentEditAsk }) {
  const open = useOpenCommentEdit();
  return (
    <button type="button" onClick={() => open?.(asked)}>
      {`open ${asked.comment.id}`}
    </button>
  );
}
const openFromCard = (id: string) => fireEvent.click(screen.getByRole("button", { name: `open ${id}` }));

beforeEach(() => {
  place.path = "/history";
  committed.mockClear();
});

/** Every edit drawn, and the account the tab stood for as it was. */
const committed = vi.fn<(request: CommentEditRequest, opener: string | null) => void>();

const REMOVAL = { __typename: "Removal", at: "2026-12-01T10:00:00Z", by: "AUTHOR" } as const;

/** An editor of one field and its three exits. */
function StandIn(request: CommentEditRequest) {
  const opener = useTabOpener();
  useLayoutEffect(() => committed(request, opener));
  return (
    <div data-testid={`edit-${request.comment.id}`}>
      <input aria-label="words" />
      <button type="button" onClick={request.onLeave}>
        leave
      </button>
      <button type="button" onClick={request.onSigned}>
        signed
      </button>
      <button
        type="button"
        onClick={() => request.onRemoved(REMOVAL)}
      >
        removed
      </button>
    </div>
  );
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const edit = (id = "c1") => screen.queryByTestId(`edit-${id}`);
/** The exits the first edit drawn was given: what a signing it began ends on. */
const firstExits = () => committed.mock.calls[0]?.[0];

describe("the door, over an editor that stands in", () => {
  /** The tab, standing for `first` until `standsFor` says otherwise; undefined is no gate over it. */
  function mount(first: string | null | undefined, asks: readonly CommentEditAsk[]) {
    const openPost = vi.fn();
    const tree = (opener: string | null | undefined) => (
      <TabOpenerContext value={opener}>
        <CommentEditDoor editor={StandIn} openPost={openPost}>
          {asks.map((asked, at) => (
            <Card key={`${at}-${asked.comment.id}`} asked={asked} />
          ))}
        </CommentEditDoor>
      </TabOpenerContext>
    );
    const { rerender, unmount } = render(tree(first));
    return {
      openPost,
      standsFor: (...openers: (string | null)[]) => openers.forEach((opener) => rerender(tree(opener))),
      unmount,
    };
  }

  it.each([
    ["by_way_of_nobody", [null, B]],
    ["straight", [B]],
  ] as const)("the_edit_is_gone_once_the_tab_stands_for_another_account_%s", (_way, openers) => {
    const { asked, onLeave, onSigned } = ask("c1");
    const { openPost, standsFor } = mount(A, [asked]);
    openFromCard("c1");
    expect(edit()).toBeInTheDocument();
    standsFor(...openers);
    expect(edit()).toBeNull();
    // Never drawn for the other account, not for one frame.
    expect(committed.mock.calls.map(([, opener]) => opener)).not.toContain(B);
    // None of the card's exits is told: nothing is said, and nothing moves.
    expect(onLeave).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
    expect(openPost).not.toHaveBeenCalled();
    // What was typed is gone for good, its own account back or not.
    standsFor(null, A);
    expect(edit()).toBeNull();
  });

  it("an_answer_that_comes_after_the_edit_is_gone_closes_no_later_edit", () => {
    const first = ask("c1");
    const later = ask("c2");
    const { standsFor } = mount(A, [first.asked, later.asked]);
    openFromCard("c1");
    const gone = committed.mock.calls[0]?.[0];
    standsFor(null, B, null, A);
    openFromCard("c2");
    act(() => gone?.onSigned());
    expect(first.onSigned).toHaveBeenCalledTimes(1);
    expect(edit("c2")).toBeInTheDocument();
  });

  it("asked_for_again_the_standing_edit_still_closes_as_its_signing_answers", () => {
    const { asked, onSigned } = ask("c1");
    mount(A, [asked]);
    openFromCard("c1");
    // The exits the signing began with.
    const signing = committed.mock.calls[0]?.[0];
    openFromCard("c1");
    act(() => signing?.onSigned());
    expect(edit()).toBeNull();
    expect(onSigned).toHaveBeenCalledTimes(1);
  });

  // A sign-in in another tab that this one was not told of: the card reads the
  // account from the store, and the tab stands for nobody yet.
  it.each([
    ["its_author_signed_in", A, A],
    ["the_store_moved_on_before_the_press", A, B],
    ["no_author_named", null, A],
  ] as const)("an_edit_opened_before_the_tab_stood_for_anyone_goes_too_%s", (_what, author, stored) => {
    const { asked, onLeave, onSigned } = ask("c1", author);
    const { standsFor } = mount(null, [asked]);
    writeFromAnotherTab(stored);
    openFromCard("c1");
    expect(edit()).toBeInTheDocument();
    standsFor(B);
    expect(edit()).toBeNull();
    expect(committed.mock.calls.map(([, opener]) => opener)).not.toContain(B);
    expect(onLeave).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
  });

  // A removal opens its post's page (CommentEdit.md:175) for the edit that
  // stands alone: nobody asked for a page under a later one.
  it("replaced_by_another_comments_edit_a_late_removal_opens_no_page_and_the_later_edit_stays", () => {
    const first = ask("c1");
    const later = ask("c2");
    const { openPost } = mount(A, [first.asked, later.asked]);
    openFromCard("c1");
    const replaced = firstExits();
    openFromCard("c2");
    act(() => replaced?.onRemoved(REMOVAL));
    expect(edit("c2")).toBeInTheDocument();
    expect(openPost).not.toHaveBeenCalled();
    expect(first.onLeave).toHaveBeenCalledTimes(1);
    expect(first.onSigned).not.toHaveBeenCalled();
    expect(later.onLeave).not.toHaveBeenCalled();
    expect(later.onSigned).not.toHaveBeenCalled();
  });

  // Its going said nothing and moved nothing (SignOutConfirm.md:77); its late
  // answer does not either.
  it.each([
    ["under_the_other_account", [null, B]],
    ["once_its_own_is_back", [null, B, null, A]],
  ] as const)("let_go_for_another_account_a_late_removal_opens_nothing_and_tells_no_exit_%s", (_when, openers) => {
    const { asked, onLeave, onSigned } = ask("c1");
    const { openPost, standsFor } = mount(A, [asked]);
    openFromCard("c1");
    const gone = firstExits();
    standsFor(...openers);
    expect(edit()).toBeNull();
    act(() => gone?.onRemoved(REMOVAL));
    expect(edit()).toBeNull();
    expect(openPost).not.toHaveBeenCalled();
    expect(onLeave).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
  });

  // The tab's landing for another account takes the shell, and the door with it.
  it("gone_with_the_door_itself_a_late_removal_opens_nothing_and_tells_no_exit", () => {
    const { asked, onLeave, onSigned } = ask("c1");
    const { openPost, unmount } = mount(A, [asked]);
    openFromCard("c1");
    const gone = firstExits();
    unmount();
    act(() => gone?.onRemoved(REMOVAL));
    expect(openPost).not.toHaveBeenCalled();
    expect(onLeave).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
  });

  // Controls: green before a late removal was held to the edit that stands.
  it("control_replaced_by_another_comments_edit_a_late_signing_leaves_the_later_edit_open", () => {
    const first = ask("c1");
    const later = ask("c2");
    const { openPost } = mount(A, [first.asked, later.asked]);
    openFromCard("c1");
    const replaced = firstExits();
    openFromCard("c2");
    act(() => replaced?.onSigned());
    expect(edit("c2")).toBeInTheDocument();
    expect(first.onSigned).toHaveBeenCalledTimes(1);
    expect(later.onLeave).not.toHaveBeenCalled();
    expect(later.onSigned).not.toHaveBeenCalled();
    expect(openPost).not.toHaveBeenCalled();
  });

  it("control_opened_before_the_tab_stood_for_anyone_the_edit_stays_once_the_tab_hears_of_the_same_account", () => {
    const { asked, onLeave, onSigned } = ask("c1");
    const { standsFor } = mount(null, [asked]);
    writeFromAnotherTab(A);
    openFromCard("c1");
    const words = screen.getByLabelText("words");
    fireEvent.change(words, { target: { value: "The far headland." } });
    standsFor(A);
    expect(screen.getByLabelText("words")).toBe(words);
    expect(words).toHaveValue("The far headland.");
    expect(onLeave).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
  });

  it("control_asked_for_again_then_left_the_edit_closes_and_tells_the_card_once", () => {
    const { asked, onLeave, onSigned } = ask("c1");
    const { openPost } = mount(A, [asked]);
    openFromCard("c1");
    const exits = firstExits();
    openFromCard("c1");
    act(() => exits?.onLeave());
    expect(edit()).toBeNull();
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onSigned).not.toHaveBeenCalled();
    expect(openPost).not.toHaveBeenCalled();
  });

  it("control_asked_for_again_then_removed_the_edit_closes_onto_the_posts_page_once", () => {
    const { asked, onLeave, onSigned } = ask("c1");
    const { openPost } = mount(A, [asked]);
    openFromCard("c1");
    const exits = firstExits();
    openFromCard("c1");
    act(() => exits?.onRemoved(REMOVAL));
    expect(edit()).toBeNull();
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onSigned).not.toHaveBeenCalled();
    expect(openPost).toHaveBeenCalledExactlyOnceWith("p1", "history");
  });

  it.each(["onLeave", "onSigned", "onRemoved"] as const)(
    "control_asked_for_again_from_another_card_the_first_cards_exits_run_and_the_second_cards_never_%s",
    (exit) => {
      const first = ask("c1");
      const second = ask("c1");
      mount(A, [first.asked, second.asked]);
      const cards = screen.getAllByRole("button", { name: "open c1" });
      expect(cards).toHaveLength(2);
      cards.forEach((card) => fireEvent.click(card));
      // As the edit stands after the second ask.
      const exits = committed.mock.lastCall?.[0];
      act(() => (exit === "onRemoved" ? exits?.onRemoved(REMOVAL) : exits?.[exit]()));
      expect(edit()).toBeNull();
      expect(first.onLeave).toHaveBeenCalledTimes(exit === "onSigned" ? 0 : 1);
      expect(first.onSigned).toHaveBeenCalledTimes(exit === "onSigned" ? 1 : 0);
      expect(second.onLeave).not.toHaveBeenCalled();
      expect(second.onSigned).not.toHaveBeenCalled();
    },
  );

  // The rest are controls: green before the door let an edit go too.
  it("control_the_same_edit_stands_while_nobody_is_signed_in_and_when_its_account_is_back", () => {
    const { asked, onLeave } = ask("c1");
    const { standsFor } = mount(A, [asked]);
    openFromCard("c1");
    const words = screen.getByLabelText("words");
    fireEvent.change(words, { target: { value: "The far headland." } });
    standsFor(null);
    expect(screen.getByLabelText("words")).toBe(words);
    standsFor(A);
    expect(screen.getByLabelText("words")).toBe(words);
    expect(words).toHaveValue("The far headland.");
    expect(onLeave).not.toHaveBeenCalled();
  });

  it("control_another_comments_edit_takes_the_standing_ones_place", () => {
    const first = ask("c1");
    mount(A, [first.asked, ask("c2").asked]);
    openFromCard("c1");
    openFromCard("c2");
    expect(edit("c1")).toBeNull();
    expect(edit("c2")).toBeInTheDocument();
    expect(first.onLeave).not.toHaveBeenCalled();
    expect(first.onSigned).not.toHaveBeenCalled();
  });

  it("control_with_no_gate_over_the_door_a_change_of_account_takes_nothing", () => {
    switchInAnotherTab(A);
    mount(undefined, [ask("c1").asked]);
    openFromCard("c1");
    signOutInAnotherTab();
    switchInAnotherTab(B);
    expect(edit()).toBeInTheDocument();
  });

  it("control_with_no_gate_over_the_door_a_sign_in_not_heard_of_takes_nothing", () => {
    mount(undefined, [ask("c1").asked]);
    writeFromAnotherTab(A);
    openFromCard("c1");
    switchInAnotherTab(B);
    expect(edit()).toBeInTheDocument();
  });

  it("control_leaving_closes_the_edit_and_tells_the_card", () => {
    const { asked, onLeave, onSigned } = ask("c1");
    const { openPost } = mount(A, [asked]);
    openFromCard("c1");
    press("leave");
    expect(edit()).toBeNull();
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onSigned).not.toHaveBeenCalled();
    expect(openPost).not.toHaveBeenCalled();
  });

  it("control_signed_closes_the_edit_and_tells_the_card", () => {
    const { asked, onLeave, onSigned } = ask("c1");
    const { openPost } = mount(A, [asked]);
    openFromCard("c1");
    press("signed");
    expect(edit()).toBeNull();
    expect(onSigned).toHaveBeenCalledTimes(1);
    expect(onLeave).not.toHaveBeenCalled();
    expect(openPost).not.toHaveBeenCalled();
  });

  it("control_a_removal_closes_the_edit_onto_the_posts_page", () => {
    const { asked, onLeave, onSigned } = ask("c1");
    const { openPost } = mount(A, [asked]);
    openFromCard("c1");
    press("removed");
    expect(edit()).toBeNull();
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onSigned).not.toHaveBeenCalled();
    expect(openPost).toHaveBeenCalledExactlyOnceWith("p1", "history");
  });
});

const server = startMswServer(
  viewerStagedWrites(),
  gqlLink.query("CommentSelfMark", ({ variables }) =>
    HttpResponse.json({
      data: { comment: { __typename: "Comment", id: variables.id, sensitiveSelfMark: false, sensitiveReason: null } },
    }),
  ),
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

describe("the door, over the comment's own editor in a tab that follows the account", () => {
  /** The gate's part in this: it says whom the tab's pages stand for (`account-frozen-gate.tsx`). */
  function Tab({ children }: { children: ReactNode }) {
    const { opener, landing } = useTabFollowsAccount();
    if (landing !== null) return null;
    return (
      <TabOpenerContext value={opener}>
        <output data-testid="stands-for">{opener ?? "nobody"}</output>
        {children}
      </TabOpenerContext>
    );
  }

  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 80)));
  const commits = () => screen.queryAllByTestId("commentEdit.sign");
  const standsFor = (account: string) => expect(screen.getByTestId("stands-for")).toHaveTextContent(account);

  /** The page's gate answers a sign-out with the sign-in screen, the edit still over it. */
  function signedOutToTheSignIn() {
    signOutInAnotherTab();
    act(() => {
      place.path = "/login";
      place.listeners.forEach((listener) => listener());
    });
    standsFor("nobody");
    expect(commits()).toHaveLength(1);
  }

  /** A's edit of one tag, opened from A's own card and ready to sign; says which tag was prepared, as whom. */
  async function openEdit() {
    const prepared: string[] = [];
    server.use(
      gqlLink.mutation("PrepareTag", ({ request }) => {
        prepared.push((request.headers.get("authorization") ?? "").replace(/^Bearer (access|fresh)-/, ""));
        return HttpResponse.json({
          data: {
            prepareTag: {
              __typename: "PreparePayload",
              writes: [
                {
                  __typename: "PreparedWrite",
                  id: `w${prepared.length}`,
                  family: "TAG",
                  canonicalProposal: "cHJvcG9zYWw=",
                  gcAfterEpochs: 8,
                },
              ],
              userErrors: [],
            },
          },
        });
      }),
    );
    let answers: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
      answers = resolve;
    });
    const sign = vi.fn(async (writes: readonly { id: string }[]): Promise<WriteResult[]> => {
      await answered;
      return writes.map(({ id }) => ({ kind: "done", id, state: "RELAYING" }));
    });
    const identity = fakeIdentityStore({ keyOnDevice: true });
    const Editor = (request: CommentEditRequest) => <CommentEditor {...request} store={identity} settlingPollMs={20} />;
    const store = createTokenStore();
    store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
    const card = ask("c1");
    renderWithProviders(
      <Tab>
        <CommentEditDoor editor={Editor}>
          <Card asked={card.asked} />
        </CommentEditDoor>
      </Tab>,
      { store, writeSigner: fakeWriteSigner({ sign }) },
    );
    standsFor(A);
    openFromCard("c1");
    fireEvent.click(await screen.findByTestId("commentEdit.tags.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), { target: { value: "tidepools" } });
    fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", "tidepools")));
    fireEvent.click(screen.getByTestId(byNode("tagPicker.done")));
    await waitFor(() => expect(screen.getByTestId("commentEdit.sign")).toBeEnabled());
    return { ...card, prepared, sign, theServerTakesIt: () => act(async () => answers()) };
  }

  /** The edit, signed and taken while nobody was signed in: it waits for its account. */
  async function takenWithNobodySignedIn() {
    const edited = await openEdit();
    fireEvent.click(screen.getByTestId("commentEdit.sign"));
    await waitFor(() => expect(edited.sign).toHaveBeenCalledTimes(1));
    signedOutToTheSignIn();
    await edited.theServerTakesIt();
    await settle();
    expect(edited.onSigned).not.toHaveBeenCalled();
    expect(commits()).toHaveLength(1);
    return edited;
  }

  it("an_edit_taken_with_nobody_signed_in_is_gone_unsaid_once_another_account_signs_in", async () => {
    const { onSigned, onLeave, prepared } = await takenWithNobodySignedIn();
    switchInAnotherTab(B);
    standsFor(B);
    expect(commits()).toHaveLength(0);
    await settle();
    expect(onSigned).not.toHaveBeenCalled();
    expect(onLeave).not.toHaveBeenCalled();
    expect(prepared).toEqual([A]);
  });

  // A control: green before the door let an edit go too.
  it("control_an_edit_taken_with_nobody_signed_in_ends_as_signed_once_its_account_is_back", async () => {
    const { onSigned, onLeave, prepared } = await takenWithNobodySignedIn();
    switchInAnotherTab(A);
    standsFor(A);
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    await settle();
    expect(onSigned).toHaveBeenCalledTimes(1);
    expect(onLeave).not.toHaveBeenCalled();
    expect(commits()).toHaveLength(0);
    expect(prepared).toEqual([A]);
  });

  it("the_other_accounts_press_prepares_nothing_of_an_edit_left_standing", async () => {
    const { prepared, sign } = await openEdit();
    signedOutToTheSignIn();
    switchInAnotherTab(B);
    standsFor(B);
    // Whatever commit still stands under the other account is pressed.
    commits().forEach((commit) => fireEvent.click(commit));
    await settle();
    expect(prepared).toEqual([]);
    expect(sign).not.toHaveBeenCalled();
  });

  // By keyboard the card behind the edit can still be reached.
  it("asked_for_again_while_it_signs_the_edit_closes_as_signed_once", async () => {
    const { onSigned, prepared, sign, theServerTakesIt } = await openEdit();
    fireEvent.click(screen.getByTestId("commentEdit.sign"));
    await waitFor(() => expect(sign).toHaveBeenCalledTimes(1));
    openFromCard("c1");
    await theServerTakesIt();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    await settle();
    expect(commits()).toHaveLength(0);
    expect(onSigned).toHaveBeenCalledTimes(1);
    expect(prepared).toEqual([A]);
  });
});
