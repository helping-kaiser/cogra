// THE DELETION'S ACTS STAY THE ACCOUNT'S THAT PRESSED THEM (SignOutConfirm.md:41,
// :77, :79): the applicant's deletion, the request's mail and its Resend, and
// the cancel. Another tab signs a second account in while one is out; nothing
// is sent, said, moved or ended as that account.

import { act as run, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useReducer } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { byNode } from "@/test/data-node";
import {
  CONFIRMED_MEANWHILE,
  DONE,
  failedRefreshes,
  FIRST,
  heldAct,
  losesItsToken,
  recorded,
  refreshes,
  refreshLock,
  refusedOnce,
  SECOND,
  settled,
  signedInAsFirst,
  storedSession,
  tokenOf,
  type Answer,
  type DeletionAct,
} from "@/test/deletion-press";
import { fakeIdentityStore } from "@/test/identity";
import { fakeReveals } from "@/test/key-reveal";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { DeleteAccountView, mailRoute } from "./delete-account-view";
import { DeleteAccountMailView } from "./mail/delete-account-mail-view";
import { DeleteAccountPendingView } from "./pending/delete-account-pending-view";

const nav = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() }, path: "/settings/delete" }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  useSearchParams: () => new URLSearchParams("content=0"),
  usePathname: () => nav.path,
}));

/** How often the deletion's standing was read. */
let standingReads = 0;
let path = "BY_LINK";
let grace: unknown = null;

// Both accounts stand alike, so every page draws the same commit for either.
const server = startMswServer(
  refreshes(),
  gqlLink.query("AccountDeletion", () => {
    standingReads += 1;
    return HttpResponse.json({
      data: { me: { __typename: "User", id: "u1", accountFreeze: null, deletionPath: path, accountDeletion: grace } },
    });
  }),
  gqlLink.query("SettingsAccount", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "u1",
          handle: "sol",
          email: "sol@solferreira.art",
          emailVerified: true,
          accountState: "MEMBER",
          actorPubkey: "pk",
          passwordChangedAt: null,
          keyBackupCreatedAt: null,
          pendingEmailChange: null,
          preferences: null,
          sessions: [],
        },
      },
    }),
  ),
);

type Page = {
  readonly operation: DeletionAct;
  readonly commit: Parameters<typeof screen.getByTestId>[0];
  readonly stands: () => void;
  readonly draw: () => React.ReactNode;
};

const custody = () => ({ store: fakeIdentityStore({}), backup: fakeReveals() });

const DELETE: Page = {
  operation: "DeleteApplicantAccount",
  commit: byNode("deleteAccount.commit", "applicant"),
  stands: () => {
    path = "IMMEDIATE";
  },
  draw: () => <DeleteAccountView {...custody()} />,
};
const REQUEST: Page = {
  operation: "RequestAccountDeletion",
  commit: byNode("deleteAccount.commit", "member"),
  stands: () => {},
  draw: () => <DeleteAccountView {...custody()} />,
};
const RESEND: Page = {
  operation: "RequestAccountDeletion",
  commit: "deleteAccount.resend",
  stands: () => {
    nav.path = "/settings/delete/mail";
  },
  draw: () => <DeleteAccountMailView />,
};
const CANCEL: Page = {
  operation: "CancelAccountDeletion",
  commit: "deleteAccount.cancel",
  stands: () => {
    nav.path = "/settings/delete/pending";
    grace = {
      __typename: "AccountDeletion",
      scheduledFor: new Date(Date.now() + 6 * 86_400_000).toISOString(),
      includesContent: false,
    };
  },
  draw: () => <DeleteAccountPendingView {...custody()} />,
};

const PAGES = [
  ["the applicant's deletion", DELETE],
  ["the confirmation link", REQUEST],
  ["the link again", RESEND],
  ["the cancel", CANCEL],
] as const;

async function open(page: Page) {
  page.stands();
  const rendered = renderWithProviders(<AccountDeletionProvider>{page.draw()}</AccountDeletionProvider>, {
    store: signedInAsFirst(),
  });
  await screen.findByTestId(page.commit);
  // The page's own reads are in, the mail's address among them.
  await settled();
  return rendered;
}

/** Nothing said, by the shell or by a page. */
function saysNothing() {
  expect(screen.queryByTestId("commit-fault")).toBeNull();
  for (const region of ["deletion-snackbar-region", "delete-account-mail-snackbar-region"]) {
    expect(screen.queryByTestId(region)?.textContent ?? "").toBe("");
  }
}

function movesNowhere() {
  expect(nav.router.push).not.toHaveBeenCalled();
  expect(nav.router.replace).not.toHaveBeenCalled();
}

beforeEach(() => {
  window.localStorage.clear();
  nav.router.push.mockReset();
  nav.router.replace.mockReset();
  nav.path = "/settings/delete";
  path = "BY_LINK";
  grace = null;
  standingReads = 0;
});

describe.each(PAGES)("%s", (_name, page) => {
  it("signoutconfirm_md_79_a_refused_token_with_a_second_account_stored_sends_nothing_as_it", async () => {
    const { sentAs, handler } = refusedOnce(page.operation, SECOND);
    server.use(handler);
    const { store } = await open(page);
    fireEvent.click(screen.getByTestId(page.commit));
    await waitFor(() => expect(store.accessToken()).toBe(`access-${SECOND}`));
    await settled();
    expect(sentAs).toEqual([FIRST]);
    // Hidden under the second account, which stands as it was.
    expect(storedSession()).toEqual([SECOND, `refresh-${SECOND}`]);
    saysNothing();
    movesNowhere();
    expect(await screen.findByTestId(page.commit)).not.toHaveAttribute("aria-busy");
    // There again when the first one returns, in the words of a send that did not go through.
    switchInAnotherTab(FIRST);
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(/^That didn't send\. Try again\.$/);
  });

  it("signoutconfirm_md_77_a_press_before_the_tab_hears_of_the_second_account_does_nothing", async () => {
    const { sentAs, handler } = refusedOnce(page.operation, FIRST);
    server.use(handler);
    await open(page);
    const hears = writeFromAnotherTab(SECOND);
    fireEvent.click(screen.getByTestId(page.commit));
    await settled();
    expect(sentAs).toEqual([]);
    saysNothing();
    hears();
    await settled();
    saysNothing();
    movesNowhere();
    expect(storedSession()).toEqual([SECOND, `refresh-${SECOND}`]);
  });

  it.each([
    ["done", (): Answer => DONE[page.operation]],
    ["refused", (): Answer => "FORBIDDEN"],
  ] as const)("signoutconfirm_md_41_answered_%s_under_the_second_account_it_says_and_moves_nothing", async (_how, answer) => {
    const act = heldAct(page.operation);
    server.use(act.handler);
    await open(page);
    fireEvent.click(screen.getByTestId(page.commit));
    await waitFor(() => expect(act.sentAs).toEqual([FIRST]));
    switchInAnotherTab(SECOND);
    await settled();
    // The first account's wait is not the second one's.
    expect(await screen.findByTestId(page.commit)).not.toHaveAttribute("aria-busy");
    const reads = standingReads;
    await act.answers(answer());
    saysNothing();
    movesNowhere();
    expect(storedSession()).toEqual([SECOND, `refresh-${SECOND}`]);
    // The second account's standing is not asked for on the first one's answer.
    expect(standingReads).toBe(reads);
  });

  it("a_refused_token_with_the_same_account_stored_goes_through_as_before", async () => {
    const { sentAs, handler } = refusedOnce(page.operation, FIRST);
    server.use(handler);
    const { store } = await open(page);
    fireEvent.click(screen.getByTestId(page.commit));
    if (page === DELETE) {
      await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/feed"));
      expect(store.hasSession()).toBe(false);
      expect(screen.getByTestId("deletion-snackbar")).toHaveTextContent("Your account is deleted.");
    } else if (page === REQUEST) {
      await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith(mailRoute(false)));
    } else if (page === RESEND) {
      expect(await screen.findByTestId("delete-account-mail-snackbar")).toHaveTextContent(
        "Sent again — the link is on its way to sol@solferreira.art.",
      );
    } else {
      await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/settings?done=deletionCanceled"));
    }
    expect(sentAs).toEqual([FIRST, FIRST]);
  });
});

const DIDNT_SEND = /^That didn't send\. Try again\.$/;

// SignOutConfirm.md:77, :79: the token a press goes out with is the presser's,
// or it does not go out.
describe.each(PAGES)("%s, pressed with no token in hand", (_name, page) => {
  /** The page drawn for the first account, its token gone, `failing` refreshes ahead. */
  async function pressed(failing: number, ...waits: (() => void)[]) {
    const act = recorded(page.operation);
    server.use(act.handler, failedRefreshes(failing));
    const { store } = await open(page);
    losesItsToken();
    expect(store.accessToken()).toBeNull();
    refreshLock(...waits);
    fireEvent.click(screen.getByTestId(page.commit));
    return { store, sentAs: act.sentAs };
  }
  const secondSignsIn = () => void writeFromAnotherTab(SECOND);

  it("signoutconfirm_md_79_a_second_account_signed_in_behind_the_first_refresh_is_sent_nothing", async () => {
    const { store, sentAs } = await pressed(1, () => {}, secondSignsIn);
    await waitFor(() => expect(store.accessToken()).toBe(`access-${SECOND}`));
    await settled();
    expect(sentAs).toEqual([]);
    expect(storedSession()).toEqual([SECOND, `refresh-${SECOND}`]);
    saysNothing();
    movesNowhere();
  });

  it("signoutconfirm_md_41_what_was_not_sent_is_said_once_the_first_account_returns", async () => {
    const { store } = await pressed(1, () => {}, secondSignsIn);
    await waitFor(() => expect(store.accessToken()).toBe(`access-${SECOND}`));
    await settled();
    switchInAnotherTab(FIRST);
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(DIDNT_SEND);
    expect(screen.getByTestId(page.commit)).not.toHaveAttribute("aria-busy");
  });

  it("with_no_answer_to_two_refreshes_nothing_is_sent_and_the_page_says_so", async () => {
    const { sentAs } = await pressed(Infinity);
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(DIDNT_SEND);
    expect(screen.getByTestId(page.commit)).not.toHaveAttribute("aria-busy");
    expect(sentAs).toEqual([]);
  });

  it("goes_out_as_the_presser_once_the_second_refresh_answers", async () => {
    const { sentAs } = await pressed(1);
    await waitFor(() => expect(sentAs).toEqual([FIRST]));
    await settled();
    expect(sentAs).toEqual([FIRST]);
    expect(screen.queryByTestId("commit-fault")).toBeNull();
  });

  it("a_refresh_that_throws_ends_the_wait_with_its_line", async () => {
    const { sentAs } = await pressed(0, () => {
      throw new DOMException("no", "SecurityError");
    });
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(DIDNT_SEND);
    expect(screen.getByTestId(page.commit)).not.toHaveAttribute("aria-busy");
    expect(sentAs).toEqual([]);
  });
});

describe.each(PAGES)("%s, pressed with a token that says whose it is", (_name, page) => {
  const session = (account: string) => ({
    accessToken: tokenOf(account),
    refreshToken: `refresh-${account}`,
    accountId: account,
  });

  it("signoutconfirm_md_79_goes_out_as_the_account_the_tab_shows_never_as_the_second_whose_token_was_in_hand", async () => {
    const { sentAs, handler } = recorded(page.operation);
    server.use(handler);
    const { store } = await open(page);
    // The second account's refresh lands here; the first is stored again, unheard.
    run(() => {
      store.save(session(SECOND));
      writeFromAnotherTab(FIRST);
    });
    fireEvent.click(await screen.findByTestId(page.commit));
    await settled();
    expect(sentAs).toEqual([FIRST]);
    expect(screen.queryByTestId("commit-fault")).toBeNull();
    // It went through, as any press of the first account's does.
    if (page === RESEND) {
      expect(screen.getByTestId("delete-account-mail-snackbar")).toHaveTextContent(/^Sent again/);
    } else if (page === DELETE) {
      await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/feed"));
    } else {
      const lands = page === REQUEST ? mailRoute(false) : "/settings?done=deletionCanceled";
      expect(nav.router.push).toHaveBeenCalledWith(lands);
    }
  });

  it("signoutconfirm_md_79_is_not_sent_with_the_second_account_s_where_the_page_alone_is_drawn_again", async () => {
    const { sentAs, handler } = recorded(page.operation);
    server.use(handler);
    /** Draws the page again and nothing above it, as a tick of its own box does. */
    function Redrawn() {
      const [, again] = useReducer((count: number) => count + 1, 0);
      return (
        <>
          <button type="button" data-testid="draws-again" onClick={() => again()} />
          {page.draw()}
        </>
      );
    }
    const { store } = await open({ ...page, draw: () => <Redrawn /> });
    // The second account signs in here, and its standing is read.
    const second = session(SECOND);
    run(() => store.save(second));
    await settled();
    // The first is stored again, unheard: the page finds it, the shell does not.
    writeFromAnotherTab(FIRST);
    fireEvent.click(screen.getByTestId("draws-again"));
    expect(store.accessToken()).toBe(second.accessToken);
    fireEvent.click(screen.getByTestId(page.commit));
    await settled();
    expect(sentAs).toEqual([]);
    expect(screen.getByTestId("commit-fault")).toHaveTextContent(DIDNT_SEND);
    movesNowhere();
  });

  it("goes_out_with_the_presser_s_own", async () => {
    const { sentAs, handler } = recorded(page.operation);
    server.use(handler);
    const { store } = await open(page);
    run(() => store.save(session(FIRST)));
    fireEvent.click(screen.getByTestId(page.commit));
    await waitFor(() => expect(sentAs).toEqual([FIRST]));
    await settled();
    expect(screen.queryByTestId("commit-fault")).toBeNull();
  });
});

it("the applicant's deletion is not sent where two refreshes are lost on the way", async () => {
  const { sentAs, handler } = recorded("DeleteApplicantAccount");
  server.use(
    handler,
    gqlLink.mutation("RefreshSession", () => HttpResponse.error()),
  );
  const { store } = await open(DELETE);
  losesItsToken();
  fireEvent.click(screen.getByTestId(DELETE.commit));
  // Each refresh spends its own retries first (`refresher.ts`).
  expect(await screen.findByTestId("commit-fault", {}, { timeout: 8_000 })).toHaveTextContent(DIDNT_SEND);
  expect(sentAs).toEqual([]);
  expect(store.hasSession()).toBe(true);
}, 15_000);

it.each([
  ["the confirmation link", REQUEST],
  ["the link again", RESEND],
] as const)("%s, raced into a confirmed grace, opens no pending page for the second account", async (_name, page) => {
  const act = heldAct(page.operation);
  server.use(act.handler);
  await open(page);
  fireEvent.click(screen.getByTestId(page.commit));
  await waitFor(() => expect(act.sentAs).toEqual([FIRST]));
  switchInAnotherTab(SECOND);
  await settled();
  await act.answers(CONFIRMED_MEANWHILE);
  movesNowhere();
  saysNothing();
});
