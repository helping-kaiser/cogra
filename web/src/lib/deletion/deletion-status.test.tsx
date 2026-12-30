import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { useState } from "react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { deviceLockOf } from "@/lib/session/browser-guard";
import { takeSessionEnded } from "@/lib/session/ended-session";
import { createTokenStore } from "@/lib/session/token-store";
import { BorrowedViewBand } from "@/lib/ui/borrowed-view-band";
import { CograBand } from "@/lib/ui/cogra-band";
import { PageHeader } from "@/lib/ui/page-header";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import {
  accountOf,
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
  settled as wait,
  signedInAsFirst,
  storedSession,
  tokenOf,
} from "@/test/deletion-press";
import { composeKeys, deviceThings, plantDeviceThings } from "@/test/device-things";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { AccountDeletionProvider, BARE_VIEW, useAccountDeletion } from "./deletion-status";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
let pathname = "/settings";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => pathname,
}));

/** How many presses from here on reject instead of answering, whatever broke in them. */
const { rejecting } = vi.hoisted(() => ({ rejecting: { presses: 0 } }));
vi.mock("@/lib/session/act-surface", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/session/act-surface")>();
  return {
    ...actual,
    useActPress: function useActPress() {
      const pressed = actual.useActPress();
      return () => {
        const press = pressed();
        if (press === null || rejecting.presses === 0) return press;
        rejecting.presses -= 1;
        return { ...press, run: () => Promise.reject(new Error("broke")) };
      };
    },
  };
});

const server = startMswServer();

const DAY = 86_400_000;

function standing(accountDeletion: unknown, deletionPath = "BY_LINK") {
  return gqlLink.query("AccountDeletion", () =>
    HttpResponse.json({ data: { me: { __typename: "User", id: "u1", accountFreeze: null, deletionPath, accountDeletion } } }),
  );
}

function grace(days: number, includesContent = false) {
  return {
    __typename: "AccountDeletion",
    scheduledFor: new Date(Date.now() + days * DAY).toISOString(),
    includesContent,
  };
}

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

function renderUnder(ui: React.ReactNode, store = signedIn()) {
  return renderWithProviders(<AccountDeletionProvider>{ui}</AccountDeletionProvider>, { store });
}

beforeEach(() => {
  window.localStorage.clear();
  replace.mockReset();
  rejecting.presses = 0;
  pathname = "/settings";
});

describe("the deletion band", () => {
  it("rides_under_an_inner_header_while_the_grace_runs", async () => {
    server.use(standing(grace(6)));
    renderUnder(<PageHeader title="Settings" deletionBand={{ path: "settings.deletionBand" }} />);
    expect(await screen.findByTestId("settings.deletionBand.line")).toHaveTextContent(
      "Your account is deleted in 6 days.",
    );
  });

  it("rides_a_roots_band_and_names_the_sweep", async () => {
    server.use(standing(grace(6, true)));
    renderUnder(<CograBand deletionBandNode={{ path: "feed.deletionBand" }} />);
    expect(await screen.findByTestId("feed.deletionBand.line")).toHaveTextContent(
      "Your account and everything you posted are deleted in 6 days.",
    );
  });

  it("stands_nowhere_before_the_link_is_confirmed", async () => {
    let asked = false;
    server.use(
      gqlLink.query("AccountDeletion", () => {
        asked = true;
        return HttpResponse.json({ data: { me: { __typename: "User", id: "u1", accountFreeze: null, deletionPath: "BY_LINK", accountDeletion: null } } });
      }),
    );
    renderUnder(<PageHeader title="Settings" />);
    await waitFor(() => expect(asked).toBe(true));
    expect(screen.queryByTestId("deletion-band")).not.toBeInTheDocument();
  });

  it("steps_aside_on_the_deletions_own_page", async () => {
    server.use(standing(grace(6)));
    renderUnder(
      <>
        <PageHeader title="Delete account" deletionBand={false} />
        <PageHeader title="Other" />
      </>,
    );
    // The band the second header carries proves the read landed.
    expect(await screen.findAllByTestId("deletion-band")).toHaveLength(1);
  });

  it("is_not_read_signed_out", async () => {
    renderUnder(<PageHeader title="About" />, createTokenStore());
    await act(async () => {});
    expect(screen.queryByTestId("deletion-band")).not.toBeInTheDocument();
  });

  it("cancel_clears_the_band_and_says_so_without_undo", async () => {
    server.use(
      standing(grace(6)),
      gqlLink.mutation("CancelAccountDeletion", () =>
        HttpResponse.json({
          data: { cancelAccountDeletion: { __typename: "AccountDeletionPayload", accountDeletion: null, userErrors: [] } },
        }),
      ),
    );
    renderUnder(<CograBand deletionBandNode={{ path: "feed.deletionBand" }} />);
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    expect(await screen.findByTestId("deletion-snackbar")).toHaveTextContent(
      "Canceled — your account stays.",
    );
    expect(screen.queryByTestId("feed.deletionBand")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  // FeedDeleting.md:21, :25, SettingsDeleting.md:17, :19 (layout B, jakob
  // 2026-12-16, point 17): offline, the band stays, the deletion stands, its
  // sentence keeps its own line, and under it, on a line of its own,
  // `.deletionBand.fault` reads `That didn't go through.` in the failure voice
  // with `.fault.retry` at its end; Cancel is gone; never the snackbar.
  it.each([
    ["feed", () => <CograBand deletionBandNode={{ path: "feed.deletionBand" }} />],
    ["settings", () => <PageHeader title="Settings" deletionBand={{ path: "settings.deletionBand" }} />],
  ] as const)("deleting_md_cancel_with_no_answer_stands_the_fault_under_the_sentence_on_the_%s_band", async (host, draw) => {
    let calls = 0;
    server.use(
      standing(grace(6)),
      gqlLink.mutation("CancelAccountDeletion", async () => {
        calls += 1;
        await delay(1);
        return HttpResponse.error();
      }),
    );
    renderUnder(draw());
    fireEvent.click(await screen.findByTestId(`${host}.deletionBand.cancel`));
    const line = await screen.findByTestId(`${host}.deletionBand.fault`);
    expect(line).toHaveTextContent(/^That didn't go through. Retry$/);
    expect(line).toHaveAttribute("role", "alert");
    // The key card's attachFault row: label-small, the failure voice.
    expect(line.className).toContain("text-label-small");
    expect(within(line).getByText("That didn't go through.")).toHaveClass("text-error");
    const band = screen.getByTestId(`${host}.deletionBand`);
    // The row wraps; the sentence first, whole, and the fault on a line of its own under it.
    expect(band.className).toContain("flex-wrap");
    expect(band.children).toHaveLength(2);
    expect(band.firstElementChild).toBe(screen.getByTestId(`${host}.deletionBand.line`));
    expect(band.lastElementChild).toContainElement(line);
    expect((band.lastElementChild as HTMLElement).className).toContain("basis-full");
    expect(screen.queryByTestId(`${host}.deletionBand.cancel`)).toBeNull();
    expect(within(band).queryByText("Cancel")).toBeNull();
    expect(screen.queryByTestId("deletion-snackbar")).toBeNull();
    // FeedDeleting.md:25, SettingsDeleting.md:19: Retry asks the cancel again, the line staying when it fails again.
    fireEvent.click(screen.getByTestId(`${host}.deletionBand.fault.retry`));
    await waitFor(() => expect(calls).toBe(2));
    expect(await screen.findByTestId(`${host}.deletionBand.fault`)).toBeInTheDocument();
  });
});

describe("the fault's Retry (FeedDeleting.md:25, SettingsDeleting.md:19)", () => {
  it("deleting_md_25_a_retry_that_lands_answers_as_cancel_does_the_band_going", async () => {
    let calls = 0;
    server.use(
      standing(grace(6)),
      gqlLink.mutation("CancelAccountDeletion", () => {
        calls += 1;
        if (calls === 1) return HttpResponse.error();
        return HttpResponse.json({
          data: { cancelAccountDeletion: { __typename: "AccountDeletionPayload", accountDeletion: null, userErrors: [] } },
        });
      }),
    );
    renderUnder(<CograBand deletionBandNode={{ path: "feed.deletionBand" }} />);
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    fireEvent.click(await screen.findByTestId("feed.deletionBand.fault.retry"));
    expect(await screen.findByTestId("deletion-snackbar")).toHaveTextContent("Canceled — your account stays.");
    expect(screen.queryByTestId("feed.deletionBand")).not.toBeInTheDocument();
  });

  it("the_registry_names_the_fault_and_its_retry_on_both_boards", () => {
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    expect(Object.keys(registry.screens.FeedDeleting!.nodes)).toEqual(
      expect.arrayContaining(["feed.deletionBand.fault", "feed.deletionBand.fault.retry"]),
    );
    expect(Object.keys(registry.screens.SettingsDeleting!.nodes)).toEqual(
      expect.arrayContaining(["settings.deletionBand.fault", "settings.deletionBand.fault.retry"]),
    );
  });
});

describe("the band arbitration (ER-G4)", () => {
  it("the_deletion_band_wins_over_the_borrowed_view_band_while_the_grace_runs", async () => {
    server.use(standing(grace(6)));
    renderUnder(
      <CograBand deletionBandNode={{ path: "feed.deletionBand" }}>
        <BorrowedViewBand handle="ada" line="Borrowed from @ada." />
      </CograBand>,
    );
    expect(await screen.findByTestId("feed.deletionBand")).toBeInTheDocument();
    expect(screen.queryByTestId("borrowed-view")).not.toBeInTheDocument();
  });

  it("the_borrowed_view_band_stands_when_no_deletion_does", async () => {
    let asked = false;
    server.use(
      gqlLink.query("AccountDeletion", () => {
        asked = true;
        return HttpResponse.json({ data: { me: { __typename: "User", id: "u1", accountFreeze: null, deletionPath: "BY_LINK", accountDeletion: null } } });
      }),
    );
    renderUnder(
      <CograBand deletionBandNode={{ path: "feed.deletionBand" }}>
        <BorrowedViewBand handle="ada" line="Borrowed from @ada." />
      </CograBand>,
    );
    await waitFor(() => expect(asked).toBe(true));
    expect(screen.getByTestId("borrowed-view")).toBeInTheDocument();
    expect(screen.queryByTestId("feed.deletionBand")).not.toBeInTheDocument();
  });
});

describe("the band under a padded host's header", () => {
  it("bleeds_through_the_gutter_full_width_rather_than_inset_like_a_card", async () => {
    server.use(standing(grace(6)));
    renderUnder(
      <main className="px-6">
        <PageHeader title="Invites" inGutter />
        <PageHeader title="Settings" />
      </main>,
    );
    const [padded, flush] = await screen.findAllByTestId("deletion-band");
    expect(padded).toHaveClass("-mx-6");
    expect(flush).not.toHaveClass("-mx-6");
    // One block with its header, so no host gap opens between them.
    expect(padded.previousElementSibling?.tagName).toBe("HEADER");
  });
});

describe("the deadline met with a session on this device (ER-G6)", () => {
  function sessionRefused() {
    return gqlLink.mutation("RefreshSession", () =>
      HttpResponse.json({
        data: {
          refreshSession: {
            __typename: "RefreshSessionPayload",
            auth: null,
            userErrors: [{ __typename: "UserError", message: "gone", code: "REFRESH_TOKEN_INVALID", field: null }],
          },
        },
      }),
    );
  }

  it("lands_signed_out_on_the_bare_view_with_its_snackbar_never_the_sign_in", async () => {
    let reads = 0;
    server.use(
      gqlLink.query("AccountDeletion", () => {
        reads += 1;
        // The first read is a grace whose deadline has just passed (the
        // executor not yet run); the due re-read finds the deletion ran: the
        // server has ended every session and refuses the account's reads.
        // A deadline already past keeps the test off wall-clock timers.
        if (reads === 1) {
          return HttpResponse.json({
            data: {
              me: {
                __typename: "User",
                id: "u1",
                deletionPath: "BY_LINK",
                accountDeletion: {
                  __typename: "AccountDeletion",
                  scheduledFor: new Date(Date.now() - 1_000).toISOString(),
                  includesContent: false,
                },
              },
            },
          });
        }
        return HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "UNAUTHENTICATED" } }] });
      }),
      sessionRefused(),
    );
    const { store } = renderUnder(<PageHeader title="Settings" />);
    await waitFor(() => expect(store.hasSession()).toBe(false), { timeout: 10_000 });
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(await screen.findByTestId("deletion-snackbar")).toHaveTextContent("Your account is deleted.");
    await waitFor(() => expect(replace).toHaveBeenCalledWith(BARE_VIEW));
    expect(replace).not.toHaveBeenCalledWith("/login");
  });

  it("a_session_ending_inside_the_grace_is_no_deletion", async () => {
    server.use(standing(grace(6)));
    const { store } = renderUnder(<PageHeader title="Settings" />);
    await screen.findByTestId("deletion-band");
    act(() => store.clear());
    await act(async () => {});
    expect(screen.queryByText("Your account is deleted.")).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalledWith(BARE_VIEW);
  });
});

function Leave({ pressedBy = "acct-1" }: { pressedBy?: string }) {
  const status = useAccountDeletion();
  return (
    <button type="button" onClick={() => status.leaveDeleted(pressedBy)}>
      leave
    </button>
  );
}

describe("leaving after an applicant's deletion", () => {
  it("ends_the_session_and_lands_on_the_bare_view_with_its_snackbar", async () => {
    server.use(standing(null, "IMMEDIATE"));
    const { store } = renderUnder(<Leave />);
    fireEvent.click(screen.getByRole("button", { name: "leave" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith(BARE_VIEW));
    expect(store.hasSession()).toBe(false);
    expect(screen.getByTestId("deletion-snackbar")).toHaveTextContent("Your account is deleted.");
    expect(replace).not.toHaveBeenCalledWith("/login");
  });
});

// DeleteAccount.md:33, :37: an immediate deletion ends this browser's session
// as one ended elsewhere ends, then removes a "don't remember" account's things
// and keeps a remembered one's. The landing says the account is deleted, never
// that the session ended. What goes in each custody state is
// `device-removal.test.ts`; here, which account and which path reach it.
describe("the device after an applicant's deletion", () => {
  it("deleteaccount_md_33_37_ends_the_session_as_a_remote_end", async () => {
    server.use(standing(null, "IMMEDIATE"));
    const { store, client } = renderUnder(<Leave />);
    const engine = deviceLockOf(client);
    const ended = vi.spyOn(engine, "endLocalSession");
    const discarded = vi.spyOn(engine, "discard");
    fireEvent.click(screen.getByRole("button", { name: "leave" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith(BARE_VIEW));
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended.mock.calls[0]![0]).toBe("acct-1");
    // The tokens went inside the remote ending, by its own hand.
    expect(store.hasSession()).toBe(false);
    // The lock went with the account: no call names it.
    expect(discarded).not.toHaveBeenCalled();
    // The landing's reason is the deletion's, not a session ended elsewhere.
    expect(takeSessionEnded()).toBe(false);
    expect(screen.getByTestId("deletion-snackbar")).toHaveTextContent("Your account is deleted.");
  });

  /** The removal runs behind the landing: long enough for one that must not happen to show. */
  const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

  it("deleteaccount_md_37_a_dont_remember_account_s_things_leave_this_browser", async () => {
    server.use(standing(null, "IMMEDIATE"));
    await plantDeviceThings("acct-1", { forget: true });
    await plantDeviceThings("acct-2", { forget: true });
    const other = await deviceThings("acct-2");
    // A pick the first build kept outside custody goes with the rest.
    window.localStorage.setItem("cogra.keptPicks.acct-1", JSON.stringify({ "post:p": { pDirected: 1, pInterest: 1 } }));
    renderUnder(<Leave />);
    fireEvent.click(screen.getByRole("button", { name: "leave" }));
    await waitFor(async () => expect(await deviceThings("acct-1")).toEqual([]));
    await waitFor(() => expect(window.localStorage.getItem("cogra.keptPicks.acct-1")).toBeNull());
    await settled();
    expect(await deviceThings("acct-1")).toEqual([]);
    expect(await deviceThings("acct-2")).toEqual(other);
  });

  it("deleteaccount_md_37_a_remembered_account_s_things_all_stay", async () => {
    server.use(standing(null, "IMMEDIATE"));
    await plantDeviceThings("acct-1", { forget: false });
    const before = await deviceThings("acct-1");
    expect(before.length).toBe(composeKeys("acct-1").length + 4);
    const { store } = renderUnder(<Leave />);
    fireEvent.click(screen.getByRole("button", { name: "leave" }));
    await waitFor(() => expect(store.hasSession()).toBe(false));
    await settled();
    expect(await deviceThings("acct-1")).toEqual(before);
  });

  // Another tab signed another account in, or ended the session, while the
  // answer was out. What becomes of the deleted account's things then is not ruled.
  it.each([
    ["another account signed in", { accessToken: "access-2", refreshToken: "refresh-2", accountId: "acct-2" }],
    ["no session left", null],
  ])("removes nothing of either account with %s by the answer", async (_case, session) => {
    server.use(standing(null, "IMMEDIATE"));
    await plantDeviceThings("acct-1", { forget: true });
    await plantDeviceThings("acct-2", { forget: true });
    const before = [await deviceThings("acct-1"), await deviceThings("acct-2")];
    const store = createTokenStore();
    if (session !== null) store.save(session);
    renderUnder(<Leave pressedBy="acct-1" />, store);
    fireEvent.click(screen.getByRole("button", { name: "leave" }));
    await settled();
    expect(store.hasSession()).toBe(session !== null);
    expect([await deviceThings("acct-1"), await deviceThings("acct-2")]).toEqual(before);
  });

  it("a_deletion_by_link_meeting_its_deadline_removes_nothing", async () => {
    await plantDeviceThings("acct-1", { forget: true });
    const before = await deviceThings("acct-1");
    server.use(standing(grace(-1)));
    const { store } = renderUnder(<PageHeader title="Settings" />);
    await screen.findByTestId("deletion-band");
    act(() => store.clear());
    expect(await screen.findByTestId("deletion-snackbar")).toHaveTextContent("Your account is deleted.");
    await settled();
    expect(await deviceThings("acct-1")).toEqual(before);
  });
});

// SignOutConfirm.md:41, :79: the deletion is the first account's, and what it
// answers under a second one is hidden there. The pages' own presses are
// `settings/delete/own-account.test.tsx`; here the way out and the band.
describe("under a second account", () => {
  /** Each account's own standing, by the token it is asked with. */
  function standings(of: Record<string, () => unknown | Promise<unknown>>) {
    return gqlLink.query("AccountDeletion", async ({ request }) => {
      const account = request.headers.get("authorization")?.replace(/^Bearer access-/, "") ?? "";
      const accountDeletion = (await of[account]?.()) ?? null;
      return HttpResponse.json({
        data: { me: { __typename: "User", id: account, accountFreeze: null, deletionPath: "BY_LINK", accountDeletion } },
      });
    });
  }
  const snackbarSaysNothing = () => expect(screen.getByTestId("deletion-snackbar-region")).toBeEmptyDOMElement();

  it("signoutconfirm_md_41_a_deletion_answered_there_ends_nothing_and_says_nothing", async () => {
    server.use(refreshes(), standings({}));
    const { store, client } = renderUnder(<Leave pressedBy={FIRST} />, signedInAsFirst());
    const ended = vi.spyOn(deviceLockOf(client), "endLocalSession");
    switchInAnotherTab(SECOND);
    await waitFor(() => expect(store.accessToken()).toBe(`access-${SECOND}`));
    fireEvent.click(screen.getByRole("button", { name: "leave" }));
    await wait();
    expect(storedSession()).toEqual([SECOND, `refresh-${SECOND}`]);
    expect(store.accessToken()).toBe(`access-${SECOND}`);
    expect(ended).not.toHaveBeenCalled();
    snackbarSaysNothing();
    // That account's own sign-out goes its ordinary way, not the deletion's.
    signOutInAnotherTab();
    await wait();
    expect(replace).not.toHaveBeenCalled();
    snackbarSaysNothing();
  });

  it("signoutconfirm_md_79_one_signed_in_while_the_first_session_ends_keeps_its_own", async () => {
    server.use(refreshes(), standings({}));
    const { client } = renderUnder(<Leave pressedBy={FIRST} />, signedInAsFirst());
    let hears = () => {};
    vi.spyOn(deviceLockOf(client), "endLocalSession").mockImplementation(async (_account, clearTokens) => {
      hears = writeFromAnotherTab(SECOND);
      clearTokens();
      return "kept";
    });
    fireEvent.click(screen.getByRole("button", { name: "leave" }));
    await wait();
    expect(storedSession()).toEqual([SECOND, `refresh-${SECOND}`]);
    hears();
    await wait();
    snackbarSaysNothing();
    signOutInAnotherTab();
    await wait();
    expect(replace).not.toHaveBeenCalled();
  });

  it("signoutconfirm_md_79_a_band_s_refused_cancel_is_not_sent_again_as_it", async () => {
    const { sentAs, handler } = refusedOnce("CancelAccountDeletion", SECOND);
    server.use(refreshes(), handler, standings({ [FIRST]: () => grace(6), [SECOND]: () => grace(3) }));
    const { store } = renderUnder(<CograBand deletionBandNode={{ path: "feed.deletionBand" }} />, signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(store.accessToken()).toBe(`access-${SECOND}`));
    await wait();
    expect(sentAs).toEqual([FIRST]);
    expect(screen.getByTestId("feed.deletionBand.line")).toHaveTextContent("Your account is deleted in 3 days.");
    expect(screen.queryByTestId("feed.deletionBand.fault")).toBeNull();
    snackbarSaysNothing();
  });

  it("signoutconfirm_md_77_a_band_s_cancel_pressed_before_the_tab_hears_sends_nothing", async () => {
    const { sentAs, handler } = refusedOnce("CancelAccountDeletion", FIRST);
    server.use(refreshes(), handler, standings({ [FIRST]: () => grace(6), [SECOND]: () => grace(3) }));
    renderUnder(<CograBand deletionBandNode={{ path: "feed.deletionBand" }} />, signedInAsFirst());
    const cancel = await screen.findByTestId("feed.deletionBand.cancel");
    writeFromAnotherTab(SECOND);
    fireEvent.click(cancel);
    await wait();
    expect(sentAs).toEqual([]);
    snackbarSaysNothing();
  });

  it("the_first_account_s_cancel_answered_there_leaves_its_own_read_standing", async () => {
    const cancel = heldAct("CancelAccountDeletion");
    let answers = () => {};
    const asked = vi.fn();
    server.use(
      refreshes(),
      cancel.handler,
      standings({
        [FIRST]: () => grace(6),
        [SECOND]: async () => {
          asked();
          await new Promise<void>((resolve) => {
            answers = resolve;
          });
          return grace(3);
        },
      }),
    );
    renderUnder(<CograBand deletionBandNode={{ path: "feed.deletionBand" }} />, signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    switchInAnotherTab(SECOND);
    await waitFor(() => expect(asked).toHaveBeenCalled());
    await cancel.answers(DONE.CancelAccountDeletion);
    snackbarSaysNothing();
    answers();
    expect(await screen.findByTestId("feed.deletionBand.line")).toHaveTextContent("Your account is deleted in 3 days.");
  });

  // ---- a band's Cancel pressed with no token in hand (SignOutConfirm.md:77, :79)

  const band = () => <CograBand deletionBandNode={{ path: "feed.deletionBand" }} />;
  const both = () => standings({ [FIRST]: () => grace(6), [SECOND]: () => grace(3) });
  const DIDNT_GO_THROUGH = /^That didn't go through. Retry$/;

  it("signoutconfirm_md_79_a_band_s_cancel_sends_nothing_as_one_signed_in_behind_the_first_refresh", async () => {
    const { sentAs, handler } = recorded("CancelAccountDeletion");
    server.use(failedRefreshes(1), refreshes(), handler, both());
    const { store } = renderUnder(band(), signedInAsFirst());
    const cancel = await screen.findByTestId("feed.deletionBand.cancel");
    losesItsToken();
    refreshLock(
      () => {},
      () => void writeFromAnotherTab(SECOND),
    );
    fireEvent.click(cancel);
    await waitFor(() => expect(store.accessToken()).toBe(`access-${SECOND}`));
    await wait();
    expect(sentAs).toEqual([]);
    expect(screen.queryByTestId("feed.deletionBand.fault")).toBeNull();
    snackbarSaysNothing();
  });

  it("a_band_s_cancel_with_no_answer_to_two_refreshes_is_not_sent_and_says_so", async () => {
    const { sentAs, handler } = recorded("CancelAccountDeletion");
    server.use(failedRefreshes(Infinity), refreshes(), handler, both());
    renderUnder(band(), signedInAsFirst());
    const cancel = await screen.findByTestId("feed.deletionBand.cancel");
    losesItsToken();
    fireEvent.click(cancel);
    expect(await screen.findByTestId("feed.deletionBand.fault")).toHaveTextContent(DIDNT_GO_THROUGH);
    expect(sentAs).toEqual([]);
  });

  // ---- a cancel answered before this tab hears of the second account

  /** The band's Cancel, answered as done while the second account stands unheard. */
  async function canceledUnheard() {
    const cancel = heldAct("CancelAccountDeletion");
    const asked: (string | null)[] = [];
    server.use(
      refreshes(),
      cancel.handler,
      gqlLink.query("AccountDeletion", ({ request }) => {
        const account = request.headers.get("authorization")?.replace(/^Bearer access-/, "") ?? null;
        asked.push(account);
        return HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: account,
              accountFreeze: null,
              deletionPath: "BY_LINK",
              accountDeletion: grace(account === SECOND ? 3 : 6),
            },
          },
        });
      }),
    );
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    const hears = writeFromAnotherTab(SECOND);
    await cancel.answers(DONE.CancelAccountDeletion);
    return { asked, hears };
  }

  it("a_cancel_answered_unheard_starts_no_read_for_the_second_account_with_the_first_one_s_token", async () => {
    const { asked } = await canceledUnheard();
    expect(asked).toEqual([FIRST]);
    snackbarSaysNothing();
  });

  it("a_cancel_answered_unheard_leaves_the_second_account_its_own_standing", async () => {
    const { hears } = await canceledUnheard();
    hears();
    await wait();
    expect(screen.getByTestId("feed.deletionBand.line")).toHaveTextContent("Your account is deleted in 3 days.");
    snackbarSaysNothing();
  });

  // ---- the band's wait and fault, there again when their account returns (SignOutConfirm.md:41)

  const lineReads = (days: number) =>
    waitFor(() =>
      expect(screen.getByTestId("feed.deletionBand.line")).toHaveTextContent(`Your account is deleted in ${days} days.`),
    );

  it.each([
    ["before the second account came", true],
    ["under the second account", false],
  ])("signoutconfirm_md_41_a_band_s_cancel_that_failed_%s_says_so_to_its_presser_alone", async (_when, before) => {
    const cancel = heldAct("CancelAccountDeletion");
    server.use(refreshes(), cancel.handler, both());
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    if (before) {
      await cancel.answers("FORBIDDEN");
      expect(screen.getByTestId("feed.deletionBand.fault")).toHaveTextContent(DIDNT_GO_THROUGH);
    }
    switchInAnotherTab(SECOND);
    await lineReads(3);
    if (!before) await cancel.answers("FORBIDDEN");
    expect(screen.queryByTestId("feed.deletionBand.fault")).toBeNull();
    expect(screen.getByTestId("feed.deletionBand.cancel")).not.toHaveAttribute("aria-busy");
    switchInAnotherTab(FIRST);
    await lineReads(6);
    expect(screen.getByTestId("feed.deletionBand.fault")).toHaveTextContent(DIDNT_GO_THROUGH);
  });

  it("signoutconfirm_md_41_a_band_s_cancel_still_out_waits_again_when_its_presser_returns", async () => {
    const cancel = heldAct("CancelAccountDeletion");
    server.use(refreshes(), cancel.handler, both());
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    switchInAnotherTab(SECOND);
    await lineReads(3);
    expect(screen.getByTestId("feed.deletionBand.cancel")).not.toHaveAttribute("aria-busy");
    switchInAnotherTab(FIRST);
    await lineReads(6);
    expect(screen.getByTestId("feed.deletionBand.cancel")).toHaveAttribute("aria-busy", "true");
    fireEvent.click(screen.getByTestId("feed.deletionBand.cancel"));
    await wait();
    expect(cancel.sentAs).toEqual([FIRST]);
    await cancel.answers(DONE.CancelAccountDeletion);
    expect(screen.getByTestId("deletion-snackbar")).toHaveTextContent("Canceled — your account stays.");
    expect(screen.queryByTestId("feed.deletionBand")).toBeNull();
  });

  /** A band whose Cancel failed once, its Retry pressed and still out. */
  async function askedAgain() {
    const cancel = heldAct("CancelAccountDeletion");
    server.use(refreshes(), cancel.handler, both());
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    await cancel.answers("FORBIDDEN");
    const retry = screen.getByTestId("feed.deletionBand.fault.retry");
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST, FIRST]));
    return { cancel, retry };
  }
  const faultStands = () => {
    expect(screen.getByTestId("feed.deletionBand.fault")).toHaveTextContent(DIDNT_GO_THROUGH);
    expect(screen.queryByTestId("feed.deletionBand.cancel")).toBeNull();
  };

  it("feeddeleting_md_25_the_line_and_retry_stay_while_the_retry_is_out_and_when_it_fails_again", async () => {
    const { cancel, retry } = await askedAgain();
    faultStands();
    // The same button, so the reader's focus stays on it.
    expect(retry).toHaveFocus();
    fireEvent.click(retry);
    await wait();
    expect(cancel.sentAs).toEqual([FIRST, FIRST]);
    await cancel.answers("FORBIDDEN");
    faultStands();
    expect(retry).toHaveFocus();
    // Answered, it can be asked again; landed, it goes as a Cancel does (:25).
    fireEvent.click(retry);
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST, FIRST, FIRST]));
    await cancel.answers(DONE.CancelAccountDeletion);
    expect(screen.getByTestId("deletion-snackbar")).toHaveTextContent("Canceled — your account stays.");
    expect(screen.queryByTestId("feed.deletionBand")).toBeNull();
  });

  it("signoutconfirm_md_41_a_retry_still_out_keeps_its_line_for_its_presser_alone", async () => {
    const { cancel } = await askedAgain();
    switchInAnotherTab(SECOND);
    await lineReads(3);
    expect(screen.queryByTestId("feed.deletionBand.fault")).toBeNull();
    expect(screen.getByTestId("feed.deletionBand.cancel")).not.toHaveAttribute("aria-busy");
    switchInAnotherTab(FIRST);
    await lineReads(6);
    faultStands();
    fireEvent.click(screen.getByTestId("feed.deletionBand.fault.retry"));
    await wait();
    expect(cancel.sentAs).toEqual([FIRST, FIRST]);
  });

  it("a_band_s_fault_goes_with_the_deletion_it_was_about", async () => {
    let deletion: unknown = grace(6);
    const cancel = heldAct("CancelAccountDeletion");
    server.use(refreshes(), cancel.handler, standings({ [FIRST]: () => deletion }));
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    await cancel.answers("FORBIDDEN");
    expect(screen.getByTestId("feed.deletionBand.fault")).toBeInTheDocument();
    const comesBack = () => fireEvent(document, new Event("visibilitychange"));
    deletion = null;
    comesBack();
    await waitFor(() => expect(screen.queryByTestId("feed.deletionBand")).toBeNull());
    // Asked for anew, it opens on its own Cancel.
    deletion = grace(6);
    comesBack();
    expect(await screen.findByTestId("feed.deletionBand.cancel")).toBeInTheDocument();
    expect(screen.queryByTestId("feed.deletionBand.fault")).toBeNull();
  });

  // ---- a cancel answered while its presser is away, true when it returns (SignOutConfirm.md:41)

  /** Each account's reads, answered in turn with what `of` lists, and with a fault once it is used up. */
  function readsInTurn(of: Record<string, unknown[]>) {
    const asked: (string | null)[] = [];
    const handler = gqlLink.query("AccountDeletion", async ({ request }) => {
      const account = accountOf(request);
      asked.push(account);
      const next = await of[account ?? ""]?.shift();
      if (next === undefined) return HttpResponse.error();
      return HttpResponse.json({
        data: { me: { __typename: "User", id: account, accountFreeze: null, deletionPath: "BY_LINK", accountDeletion: next } },
      });
    });
    return { asked, handler };
  }
  const comesBack = () => fireEvent(document, new Event("visibilitychange"));

  it("signoutconfirm_md_41_a_deletion_called_off_under_the_second_account_stays_off_when_its_own_returns", async () => {
    const cancel = heldAct("CancelAccountDeletion");
    const first: unknown[] = [grace(6)];
    const { asked, handler } = readsInTurn({ [FIRST]: first });
    server.use(refreshes(), cancel.handler, handler);
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    switchInAnotherTab(SECOND);
    await waitFor(() => expect(asked).toEqual([FIRST, SECOND]));
    await wait();
    await cancel.answers(DONE.CancelAccountDeletion);
    switchInAnotherTab(FIRST);
    await waitFor(() => expect(asked).toEqual([FIRST, SECOND, FIRST]));
    await wait();
    // Neither read answered: what the cancel answered is all this tab knows.
    expect(screen.queryByTestId("feed.deletionBand")).toBeNull();
    // A deletion confirmed after it is no longer that one.
    first.push(grace(2));
    comesBack();
    await lineReads(2);
  });

  it("signoutconfirm_md_41_a_deletion_called_off_in_a_switch_and_back_heard_afterwards_is_off", async () => {
    const cancel = heldAct("CancelAccountDeletion");
    const { asked, handler } = readsInTurn({ [FIRST]: [grace(6)] });
    server.use(refreshes(), cancel.handler, handler);
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    const second = writeFromAnotherTab(SECOND);
    await cancel.answers(DONE.CancelAccountDeletion);
    const first = writeFromAnotherTab(FIRST);
    second();
    first();
    await wait();
    // No account changed for this tab, so no read was started that could say so.
    expect(asked).toEqual([FIRST]);
    expect(screen.queryByTestId("feed.deletionBand")).toBeNull();
  });

  it("a_read_that_left_before_the_cancel_answered_does_not_undo_it_after_a_switch_and_back", async () => {
    const cancel = heldAct("CancelAccountDeletion");
    let answers: (deletion: unknown) => void = () => {};
    const late = new Promise<unknown>((resolve) => {
      answers = resolve;
    });
    const { asked, handler } = readsInTurn({ [FIRST]: [grace(6), late] });
    server.use(refreshes(), cancel.handler, handler);
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    comesBack();
    await waitFor(() => expect(asked).toEqual([FIRST, FIRST]));
    const second = writeFromAnotherTab(SECOND);
    await cancel.answers(DONE.CancelAccountDeletion);
    const first = writeFromAnotherTab(FIRST);
    second();
    first();
    answers(grace(6));
    await wait();
    await wait();
    expect(screen.queryByTestId("feed.deletionBand")).toBeNull();
  });

  // ---- a band's Cancel whose sending breaks (FeedDeleting.md:21, :25)

  it("feeddeleting_md_21_a_cancel_whose_replay_has_its_refresh_refused_by_the_browser_can_be_asked_again", async () => {
    const { sentAs, handler } = refusedOnce("CancelAccountDeletion", FIRST);
    server.use(refreshes(), handler, both());
    renderUnder(band(), signedInAsFirst());
    const cancel = await screen.findByTestId("feed.deletionBand.cancel");
    refreshLock(() => {
      throw new DOMException("no", "SecurityError");
    });
    fireEvent.click(cancel);
    await wait();
    faultStands();
    fireEvent.click(screen.getByTestId("feed.deletionBand.fault.retry"));
    expect(await screen.findByTestId("deletion-snackbar")).toHaveTextContent("Canceled — your account stays.");
    expect(sentAs).toEqual([FIRST, FIRST]);
  });

  it("feeddeleting_md_25_a_cancel_and_a_retry_that_reject_each_leave_the_line_and_a_retry_that_sends", async () => {
    const { sentAs, handler } = recorded("CancelAccountDeletion");
    server.use(refreshes(), handler, both());
    renderUnder(band(), signedInAsFirst());
    const cancel = await screen.findByTestId("feed.deletionBand.cancel");
    rejecting.presses = 2;
    fireEvent.click(cancel);
    await wait();
    faultStands();
    const retry = screen.getByTestId("feed.deletionBand.fault.retry");
    fireEvent.click(retry);
    await wait();
    expect(rejecting.presses).toBe(0);
    faultStands();
    expect(sentAs).toEqual([]);
    fireEvent.click(retry);
    expect(await screen.findByTestId("deletion-snackbar")).toHaveTextContent("Canceled — your account stays.");
    expect(sentAs).toEqual([FIRST]);
  });

  // ---- the page drawn again before this tab hears of the second account (SignOutConfirm.md:41)

  /** The band's count read anew while the second account stands unheard, over tokens that say whose they are. */
  async function drawnAgainUnheard(ui = band(), before = () => {}) {
    // The count's own clock alone; every wait keeps the real one.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const { asked, handler } = readsInTurn({ [FIRST]: [grace(6), grace(6)], [SECOND]: [grace(3)] });
    server.use(refreshes(), handler);
    const store = createTokenStore();
    store.save({ accessToken: tokenOf(FIRST), refreshToken: `refresh-${FIRST}`, accountId: FIRST });
    renderUnder(ui, store);
    await screen.findByTestId("feed.deletionBand.line");
    await wait();
    before();
    const hears = writeFromAnotherTab(SECOND);
    act(() => void vi.advanceTimersByTime(60_000));
    await wait();
    return { asked, hears };
  }

  it("a_page_drawn_again_unheard_reads_nothing_for_the_second_account_with_the_first_one_s_token", async () => {
    const { asked } = await drawnAgainUnheard();
    expect(screen.queryByText(/deleted in 6 days/)).toBeNull();
    expect(asked.filter((account) => account === FIRST)).toEqual([FIRST]);
  });

  it("a_page_drawn_again_unheard_reads_the_second_account_s_standing_though_the_tab_is_never_told", async () => {
    const { asked, hears } = await drawnAgainUnheard();
    const reads = () => {
      expect(screen.getByTestId("feed.deletionBand.line")).toHaveTextContent("Your account is deleted in 3 days.");
      expect(asked).toEqual([FIRST, SECOND]);
    };
    reads();
    // Told late after all, it asks for nothing more.
    hears();
    await wait();
    reads();
  });

  // ---- a Cancel that ends after its deletion is gone (FeedDeleting.md:21, :25)

  it.each([
    ["cancel", false],
    ["retry", true],
  ])("a_%s_that_fails_once_its_deletion_is_gone_leaves_no_fault_on_a_later_one", async (_act, again) => {
    let deletion: unknown = grace(6);
    const cancel = heldAct("CancelAccountDeletion");
    server.use(refreshes(), cancel.handler, standings({ [FIRST]: () => deletion }));
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    if (again) {
      await cancel.answers("FORBIDDEN");
      fireEvent.click(screen.getByTestId("feed.deletionBand.fault.retry"));
      await waitFor(() => expect(cancel.sentAs).toEqual([FIRST, FIRST]));
    }
    deletion = null;
    comesBack();
    await waitFor(() => expect(screen.queryByTestId("feed.deletionBand")).toBeNull());
    await cancel.answers("FORBIDDEN");
    deletion = grace(4);
    comesBack();
    await lineReads(4);
    expect(screen.queryByTestId("feed.deletionBand.fault")).toBeNull();
    expect(screen.getByTestId("feed.deletionBand.cancel")).not.toHaveAttribute("aria-busy");
  });

  it("control_a_cancel_still_out_refuses_a_second_press_on_a_later_deletion_until_it_ends", async () => {
    let deletion: unknown = grace(6);
    const cancel = heldAct("CancelAccountDeletion");
    server.use(refreshes(), cancel.handler, standings({ [FIRST]: () => deletion }));
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    deletion = null;
    comesBack();
    await waitFor(() => expect(screen.queryByTestId("feed.deletionBand")).toBeNull());
    deletion = grace(4);
    comesBack();
    await lineReads(4);
    expect(screen.getByTestId("feed.deletionBand.cancel")).toHaveAttribute("aria-busy", "true");
    fireEvent.click(screen.getByTestId("feed.deletionBand.cancel"));
    await wait();
    expect(cancel.sentAs).toEqual([FIRST]);
  });

  // ---- each read of the standing is a request of its own

  /** The first account's band, its second read held until `answers`. */
  async function readHeld(of: Record<string, unknown[]>) {
    const cancel = heldAct("CancelAccountDeletion");
    let answers: (deletion: unknown) => void = () => {};
    const late = new Promise<unknown>((resolve) => {
      answers = resolve;
    });
    const { asked, handler } = readsInTurn({ ...of, [FIRST]: [grace(6), late, ...(of[FIRST] ?? [])] });
    server.use(refreshes(), cancel.handler, handler);
    renderUnder(band(), signedInAsFirst());
    await screen.findByTestId("feed.deletionBand.line");
    comesBack();
    await waitFor(() => expect(asked).toEqual([FIRST, FIRST]));
    return { asked, cancel, answers };
  }

  it("a_read_sent_after_a_cancel_answered_does_not_take_an_older_read_s_answer", async () => {
    const { asked, cancel, answers } = await readHeld({ [FIRST]: [null] });
    fireEvent.click(screen.getByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sentAs).toEqual([FIRST]));
    await cancel.answers(DONE.CancelAccountDeletion);
    expect(screen.queryByTestId("feed.deletionBand")).toBeNull();
    comesBack();
    await wait();
    answers(grace(6));
    await wait();
    expect(screen.queryByTestId("feed.deletionBand")).toBeNull();
    expect(asked).toEqual([FIRST, FIRST, FIRST]);
  });

  it("the_second_account_s_read_goes_out_while_the_first_one_s_is_still_out", async () => {
    const { asked, answers } = await readHeld({ [SECOND]: [grace(3)] });
    switchInAnotherTab(SECOND);
    await wait();
    answers(grace(6));
    await wait();
    expect(screen.getByTestId("feed.deletionBand.line")).toHaveTextContent("Your account is deleted in 3 days.");
    expect(asked).toEqual([FIRST, FIRST, SECOND]);
  });

  // ---- a `refresh` kept from before the switch, as a page's own late answer calls it

  function AsksAsOpened() {
    const { refresh } = useAccountDeletion();
    const [opened] = useState(() => refresh);
    return (
      <button type="button" onClick={() => void opened()}>
        ask
      </button>
    );
  }

  it("a_refresh_kept_from_the_first_account_leaves_the_second_one_s_read_standing", async () => {
    let answers: (deletion: unknown) => void = () => {};
    const late = new Promise<unknown>((resolve) => {
      answers = resolve;
    });
    const { asked, handler } = readsInTurn({ [FIRST]: [grace(6)], [SECOND]: [late] });
    server.use(refreshes(), handler);
    renderUnder(
      <>
        {band()}
        <AsksAsOpened />
      </>,
      signedInAsFirst(),
    );
    await lineReads(6);
    switchInAnotherTab(SECOND);
    await waitFor(() => expect(asked).toEqual([FIRST, SECOND]));
    fireEvent.click(screen.getByRole("button", { name: "ask" }));
    await wait();
    answers(grace(3));
    await wait();
    expect(screen.getByTestId("feed.deletionBand.line")).toHaveTextContent("Your account is deleted in 3 days.");
    expect(asked).toEqual([FIRST, SECOND]);
  });

  // ---- a line said to one account (SignOutConfirm.md:41)

  it("signoutconfirm_md_41_the_canceled_line_goes_as_the_second_account_comes", async () => {
    const { handler } = recorded("CancelAccountDeletion");
    server.use(refreshes(), handler, standings({ [FIRST]: () => grace(6) }));
    renderUnder(band(), signedInAsFirst());
    fireEvent.click(await screen.findByTestId("feed.deletionBand.cancel"));
    expect(await screen.findByTestId("deletion-snackbar")).toHaveTextContent("Canceled — your account stays.");
    switchInAnotherTab(SECOND);
    snackbarSaysNothing();
    // Said once: not again as its account returns.
    switchInAnotherTab(FIRST);
    snackbarSaysNothing();
  });

  function Says() {
    const { announce } = useAccountDeletion();
    return (
      <button type="button" onClick={() => announce("Said.")}>
        say
      </button>
    );
  }

  it("signoutconfirm_md_41_a_line_goes_with_a_page_drawn_again_unheard", async () => {
    await drawnAgainUnheard(
      <>
        {band()}
        <Says />
      </>,
      () => {
        fireEvent.click(screen.getByRole("button", { name: "say" }));
        expect(screen.getByTestId("deletion-snackbar")).toHaveTextContent("Said.");
      },
    );
    snackbarSaysNothing();
  });

  it("signoutconfirm_md_41_the_deleted_line_goes_as_another_account_signs_in_after_the_landing", async () => {
    pathname = BARE_VIEW;
    server.use(refreshes(), standings({}));
    renderUnder(<Leave pressedBy={FIRST} />, signedInAsFirst());
    fireEvent.click(screen.getByRole("button", { name: "leave" }));
    await waitFor(() => expect(storedSession()).toEqual([null, null]));
    await wait();
    expect(screen.getByTestId("deletion-snackbar")).toHaveTextContent("Your account is deleted.");
    switchInAnotherTab(SECOND);
    snackbarSaysNothing();
  });
});
