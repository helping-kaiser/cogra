import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createSecurityNotices } from "@/lib/session/security-notices";
import { createTokenStore } from "@/lib/session/token-store";
import { settleFetches } from "@/test/fetch";
import { backupAnswers } from "@/test/key-gone";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeFlow } from "@/test/registration";
import { SecurityNoticeHead, StatusBanners } from "./status-banners";

const server = startMswServer();

function meHandler(accountState: "APPLICANT" | "MEMBER", handle = "ada") {
  return gqlLink.query("Me", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "u1",
          handle,
          displayName: { __typename: "ModeratedText", value: null },
          accountState,
          hasReciprocated: true,
          vouchBackDismissed: false,
          invitedBy: null,
        },
      },
    }),
  );
}

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

describe("StatusBanners", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("says a dead device lock once, and Got it puts it away for good", async () => {
    // PR-62: the sign-in completed, the dead ciphertext was deleted, and the
    // shell says so in the notice vehicle.
    server.use(meHandler("MEMBER"), backupAnswers("none"));
    const notices = createSecurityNotices();
    notices.postLockLost("acct-1");
    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    expect(await screen.findByTestId("feed.lockLostNotice")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("feed.lockLostNotice.dismiss"));
    expect(screen.queryByTestId("feed.lockLostNotice")).not.toBeInTheDocument();
    expect(notices.lockLost()).toBe(false);
    // FeedLockLost.md:41: Your key goes on saying it.
    expect(notices.keyGone()).toBe(true);
  });

  // FeedLockLost.md (`code` = `none`, `wording` = `browser`; point 5): the
  // title and body as drawn, and `Got it` alone, outlined.
  it("says_the_dead_lock_in_the_drawn_words_with_got_it_alone", async () => {
    server.use(meHandler("MEMBER"), backupAnswers("none"));
    const notices = createSecurityNotices();
    notices.postLockLost("acct-1");
    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    expect(await screen.findByTestId("feed.lockLostNotice.title")).toHaveTextContent(/^Your key is gone for good$/);
    expect(screen.getByTestId("feed.lockLostNotice.body").textContent).toBe(
      "This browser held the only copy of your key, and it has no recovery code. Its lock can't be opened anymore. Your key, your draft and any opinions you kept pending here are gone — no one, including CoGra, can bring them back.",
    );
    expect(screen.getByTestId("feed.lockLostNotice").textContent).not.toContain("signed out from another device");
    const controls = screen.getByTestId("feed.lockLostNotice").querySelectorAll("button, a");
    expect(Array.from(controls, (control) => control.textContent)).toEqual(["Got it"]);
  });

  it("wears_every_path_the_registry_gives_FeedLockLosts_notice", async () => {
    server.use(meHandler("MEMBER"), backupAnswers("none"));
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    const paths = Object.keys(registry.screens.FeedLockLost!.nodes).filter((path) =>
      path.startsWith("feed.lockLostNotice"),
    );
    expect(paths).toHaveLength(4);
    const notices = createSecurityNotices();
    notices.postLockLost("acct-1");
    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    await screen.findByTestId("feed.lockLostNotice");
    for (const path of paths) expect(screen.getByTestId(path)).toBeInTheDocument();
  });

  // FeedLockLost.md:15, :17, :19: a backup still holds the key, so only what was
  // kept here is said to be gone.
  it("says_what_was_kept_here_is_gone_where_the_server_holds_a_backup", async () => {
    server.use(meHandler("MEMBER"), backupAnswers("one"));
    const notices = createSecurityNotices();
    notices.postLockLost("acct-1");
    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    expect((await screen.findByTestId("feed.lockLostNotice.title")).textContent).toBe("What you kept here is gone");
    expect(screen.getByTestId("feed.lockLostNotice.body").textContent).toBe(
      "Your draft and any opinions you kept pending here were locked, and that lock can't be opened anymore, so they're gone.",
    );
    const controls = screen.getByTestId("feed.lockLostNotice").querySelectorAll("button, a");
    expect(Array.from(controls, (control) => control.textContent)).toEqual(["Got it"]);
    fireEvent.click(screen.getByTestId("feed.lockLostNotice.dismiss"));
    expect(screen.queryByTestId("feed.lockLostNotice")).not.toBeInTheDocument();
    expect(notices.lockLost()).toBe(false);
  });

  // Neither body is known to be true, so neither is said, and the notice stays
  // kept for the next time the feed opens.
  it("says_nothing_of_the_dead_lock_until_the_server_answers", async () => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      meHandler("MEMBER"),
      gqlLink.query("KeyBackupState", async () => {
        await answered;
        return HttpResponse.json({ data: { me: { __typename: "User", id: "u1", keyBackupCreatedAt: null } } });
      }),
    );
    const notices = createSecurityNotices();
    notices.postLockLost("acct-1");
    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    await waitFor(() => expect(screen.queryByTestId("home_loading")).toBeNull());
    expect(screen.queryByTestId("feed.lockLostNotice")).toBeNull();
    expect(notices.lockLost()).toBe(true);
    answer();
    expect(await screen.findByTestId("feed.lockLostNotice.title")).toHaveTextContent(/^Your key is gone for good$/);
  });

  it("says_nothing_of_the_dead_lock_where_the_backups_read_failed", async () => {
    server.use(meHandler("MEMBER"), backupAnswers("failed"));
    const notices = createSecurityNotices();
    notices.postLockLost("acct-1");
    const first = renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    await waitFor(() => expect(screen.queryByTestId("home_loading")).toBeNull());
    await act(() => settleFetches());
    expect(screen.queryByTestId("feed.lockLostNotice")).toBeNull();
    expect(notices.lockLost()).toBe(true);
    first.unmount();
    // The next opening asks again.
    server.use(backupAnswers("one"));
    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    expect(await screen.findByTestId("feed.lockLostNotice")).toBeInTheDocument();
  });

  // One account's answer is never another's.
  it("asks_again_for_the_account_switched_to", async () => {
    let asked = 0;
    server.use(
      meHandler("MEMBER"),
      gqlLink.query("KeyBackupState", () => {
        asked += 1;
        return asked === 1
          ? HttpResponse.json({ data: { me: { __typename: "User", id: "u1", keyBackupCreatedAt: null } } })
          : HttpResponse.error();
      }),
    );
    const store = signedInStore();
    const notices = createSecurityNotices({ accounts: store });
    notices.postLockLost("acct-1");
    notices.postLockLost("acct-2");
    renderWithProviders(<StatusBanners notices={notices} />, { store });
    await screen.findByTestId("feed.lockLostNotice");
    act(() => store.save({ accessToken: "access-2", refreshToken: "refresh-2", accountId: "acct-2" }));
    expect(notices.lockLost()).toBe(true);
    expect(screen.queryByTestId("feed.lockLostNotice")).toBeNull();
    await waitFor(() => expect(asked).toBeGreaterThan(1));
    await act(() => settleFetches());
    expect(screen.queryByTestId("feed.lockLostNotice")).toBeNull();
  });

  it("keeps_the_dead_locks_notice_to_the_feed", () => {
    server.use(meHandler("MEMBER"));
    const notices = createSecurityNotices();
    notices.postLockLost("acct-1");
    renderWithProviders(<StatusBanners notices={notices} surface="profile" />, { store: signedInStore() });
    expect(screen.queryByTestId("feed.lockLostNotice")).toBeNull();
    expect(notices.lockLost()).toBe(true);
  });

  it("stays quiet for a settled member and starts no poll loop", async () => {
    server.use(meHandler("MEMBER"));
    const { flow } = fakeFlow();
    renderWithProviders(<StatusBanners />, { store: signedInStore(), flow });
    await waitFor(() =>
      expect(screen.queryByTestId("home_loading")).not.toBeInTheDocument(),
    );
    expect(flow.ensureAdvancing).not.toHaveBeenCalled();
    expect(screen.queryByTestId("home_status_loading")).not.toBeInTheDocument();
  });

  it("starts the poll loop for an applicant and renders its progress", async () => {
    server.use(
      meHandler("APPLICANT"),
      gqlLink.query("MyApplication", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              askLink: null,
              application: {
                __typename: "Application",
                id: "a1",
                approvedAt: null,
                rejectedAt: null,
                landedAt: null,
                approver: { __typename: "User", id: "u9", handle: "mira" },
              },
            },
          },
        }),
      ),
    );
    const { flow, emit } = fakeFlow();
    renderWithProviders(<StatusBanners />, { store: signedInStore(), flow });
    await waitFor(() => expect(flow.ensureAdvancing).toHaveBeenCalled());
    expect(screen.getByTestId("home_status_loading")).toBeInTheDocument();

    act(() => {
      emit({ kind: "awaitingApproval", emailVerified: false, keyAttached: false, keyOnDevice: false });
    });
    expect(screen.getByTestId("feed.verifyCard")).toBeInTheDocument();
    expect(await screen.findByTestId("feed.keyCard.create")).toBeInTheDocument();
  });

  // ApplicantFeed.md:51 (seam 697): the email verified elsewhere while the
  // page was hidden; on its return the loop asks at once, and the verify card
  // leaves without a reload.
  it("applicantfeed_md_51_a_return_to_the_page_asks_at_once_and_the_verify_card_leaves", async () => {
    server.use(meHandler("APPLICANT"));
    const { flow, emit } = fakeFlow();
    renderWithProviders(<StatusBanners />, { store: signedInStore(), flow });
    await waitFor(() => expect(flow.ensureAdvancing).toHaveBeenCalledTimes(1));
    act(() => {
      emit({ kind: "awaitingApproval", emailVerified: false, keyAttached: true, keyOnDevice: true });
    });
    expect(screen.getByTestId("feed.verifyCard")).toBeInTheDocument();

    const visibility = vi.spyOn(document, "visibilityState", "get");
    // Hidden: nothing asks.
    visibility.mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(flow.ensureAdvancing).toHaveBeenCalledTimes(1);
    // Visible again: one pass, now.
    visibility.mockReturnValue("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(flow.ensureAdvancing).toHaveBeenCalledTimes(2);
    // The pass finds the email verified: the card leaves, the cards still owed stay.
    act(() => {
      emit({ kind: "awaitingApproval", emailVerified: true, keyAttached: true, keyOnDevice: true });
    });
    expect(screen.queryByTestId("feed.verifyCard")).not.toBeInTheDocument();
    visibility.mockRestore();
  });

  it("a member's page never pokes the loop on a return", async () => {
    server.use(meHandler("MEMBER"));
    const { flow } = fakeFlow();
    renderWithProviders(<StatusBanners />, { store: signedInStore(), flow });
    await waitFor(() => expect(screen.queryByTestId("home_loading")).not.toBeInTheDocument());
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(flow.ensureAdvancing).not.toHaveBeenCalled();
  });

  it("greets a watched landing once and re-reads the viewer", async () => {
    server.use(meHandler("APPLICANT"));
    const { flow, emit } = fakeFlow();
    (flow.consumeLanded as ReturnType<typeof vi.fn>).mockReturnValueOnce(true);
    renderWithProviders(<StatusBanners />, { store: signedInStore(), flow });
    await waitFor(() =>
      expect(screen.queryByTestId("home_loading")).not.toBeInTheDocument(),
    );

    server.use(meHandler("MEMBER"));
    act(() => {
      emit({ kind: "member" });
    });
    expect(await screen.findByTestId("home_welcome")).toBeInTheDocument();
    // The applicant cards are gone once the refreshed viewer is a member.
    await waitFor(() =>
      expect(screen.queryByTestId("home_status_loading")).not.toBeInTheDocument(),
    );
  });

  it("surfaces a transport fault on the viewer read", async () => {
    server.use(gqlLink.query("Me", () => HttpResponse.error()));
    renderWithProviders(<StatusBanners />, { store: signedInStore() });
    expect(await screen.findByTestId("home_transport_error")).toBeInTheDocument();
  });

  it("renders a pending security notice and dismisses it for good", async () => {
    server.use(meHandler("MEMBER"));
    const notices = createSecurityNotices();
    notices.post("2026-08-10T09:30:00Z", "acct-1");
    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    expect(await screen.findByTestId("security_notice")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("security_notice_dismiss"));
    expect(screen.queryByTestId("security_notice")).not.toBeInTheDocument();
    expect(notices.reuseDetectedAt()).toBeNull();
  });

  // FeedSecurityNotice.jsx:36-44 and its sidecar (lines 3, 7, 11, 13, 15): the
  // olive task card in the board's words, `Change password` filled in inverse
  // opening the credential screen, `Got it` outlined putting the card away.
  it("says the security notice in the board's words, with its two controls", async () => {
    server.use(meHandler("MEMBER"));
    const notices = createSecurityNotices();
    notices.post("2026-08-10T09:30:00Z", "acct-1");
    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    const card = await screen.findByTestId("security_notice");
    expect(card.querySelector("h2")).toHaveTextContent(/^We signed out every device$/);
    expect(card.querySelector("p")).toHaveTextContent(
      /^A sign-in this account had already replaced was used again, which can mean someone else had a copy\. If your password might be known to anyone, change it\.$/,
    );
    expect(card).not.toHaveTextContent(/token/i);

    const change = screen.getByTestId("security_notice_change_password");
    expect(change).toHaveTextContent(/^Change password$/);
    expect(change).toHaveAttribute("href", "/settings/password");
    expect(change.className).toContain("bg-on-tertiary-container");

    const gotIt = screen.getByTestId("security_notice_dismiss");
    expect(gotIt).toHaveTextContent(/^Got it$/);
    expect(gotIt.className).toContain("border-outline");

    // Change password leaves the notice standing (FeedSecurityNotice.md:13, 17).
    fireEvent.click(change);
    expect(notices.reuseDetectedAt()).toBe("2026-08-10T09:30:00Z");
  });

  // A list that heads with the notice provides its head element: the card
  // stands there and the banners' own region holds nothing of it.
  it("stands the security notice in the head a list provides", async () => {
    server.use(meHandler("MEMBER"));
    const notices = createSecurityNotices();
    notices.post("2026-08-10T09:30:00Z", "acct-1");
    const head = document.createElement("li");
    document.body.appendChild(head);
    try {
      renderWithProviders(
        <SecurityNoticeHead.Provider value={head}>
          <StatusBanners notices={notices} />
        </SecurityNoticeHead.Provider>,
        { store: signedInStore() },
      );
      const card = await screen.findByTestId("security_notice");
      expect(head).toContainElement(card);
      await waitFor(() =>
        expect(screen.queryByTestId("home_loading")).not.toBeInTheDocument(),
      );
      expect(screen.getByRole("region", { name: "Account status" })).toBeEmptyDOMElement();

      fireEvent.click(screen.getByTestId("security_notice_dismiss"));
      expect(head).toBeEmptyDOMElement();
      expect(notices.reuseDetectedAt()).toBeNull();
    } finally {
      head.remove();
    }
  });

  // FeedSecurityNotice.md:17 — the card stands across an app restart: a
  // fresh store over the same browser storage still shows it.
  it("stands the security notice again after a restart", async () => {
    server.use(meHandler("MEMBER"));
    createSecurityNotices().post("2026-08-10T09:30:00Z", "acct-1");
    renderWithProviders(<StatusBanners notices={createSecurityNotices()} />, {
      store: signedInStore(),
    });
    expect(await screen.findByTestId("security_notice")).toBeInTheDocument();
  });

  // FeedSecurityNotice.md:15 — Got it, and the card never returns: not after
  // a restart either.
  it("never returns the security notice after Got it, across a restart", async () => {
    server.use(meHandler("MEMBER"));
    createSecurityNotices().post("2026-08-10T09:30:00Z", "acct-1");
    const first = renderWithProviders(<StatusBanners notices={createSecurityNotices()} />, {
      store: signedInStore(),
    });
    fireEvent.click(await screen.findByTestId("security_notice_dismiss"));
    first.unmount();
    renderWithProviders(<StatusBanners notices={createSecurityNotices()} />, {
      store: signedInStore(),
    });
    await waitFor(() =>
      expect(screen.queryByTestId("home_loading")).not.toBeInTheDocument(),
    );
    expect(screen.queryByTestId("security_notice")).not.toBeInTheDocument();
  });

  // A shared device: another account's pending notice never shows here.
  it("never shows another account's security notice", async () => {
    server.use(meHandler("MEMBER"));
    const notices = createSecurityNotices();
    notices.post("2026-08-10T09:30:00Z", "acct-2");
    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    await waitFor(() =>
      expect(screen.queryByTestId("home_loading")).not.toBeInTheDocument(),
    );
    expect(screen.queryByTestId("security_notice")).not.toBeInTheDocument();
  });

  // Got it in another tab puts this tab's card away (the `storage` event,
  // which the browser fires in every tab but the writing one).
  it("puts the security notice away when another tab dismisses it", async () => {
    server.use(meHandler("MEMBER"));
    const notices = createSecurityNotices();
    notices.post("2026-08-10T09:30:00Z", "acct-1");
    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    await screen.findByTestId("security_notice");
    act(() => {
      window.localStorage.removeItem("cogra.securityNotice.acct-1");
      window.dispatchEvent(
        new StorageEvent("storage", { key: "cogra.securityNotice.acct-1", newValue: null }),
      );
    });
    expect(screen.queryByTestId("security_notice")).not.toBeInTheDocument();
  });

  // The feed is the notice's only surface (FeedSecurityNotice.md:3, 5; jakob,
  // seam 513 item 24): the own profile's banners never show it, and the
  // pending card still stands when the feed comes back.
  it("never shows the security notice on the own profile, and keeps it for the feed", async () => {
    server.use(meHandler("MEMBER"));
    const notices = createSecurityNotices();
    notices.post("2026-08-10T09:30:00Z", "acct-1");
    const profile = renderWithProviders(<StatusBanners notices={notices} surface="profile" />, {
      store: signedInStore(),
    });
    await waitFor(() =>
      expect(screen.queryByTestId("home_loading")).not.toBeInTheDocument(),
    );
    expect(screen.queryByTestId("security_notice")).not.toBeInTheDocument();
    expect(notices.reuseDetectedAt()).toBe("2026-08-10T09:30:00Z");
    profile.unmount();

    renderWithProviders(<StatusBanners notices={notices} />, { store: signedInStore() });
    expect(await screen.findByTestId("security_notice")).toBeInTheDocument();
  });

  it("shows no security notice when none is pending", async () => {
    server.use(meHandler("MEMBER"));
    renderWithProviders(<StatusBanners notices={createSecurityNotices()} />, {
      store: signedInStore(),
    });
    await waitFor(() =>
      expect(screen.queryByTestId("home_loading")).not.toBeInTheDocument(),
    );
    expect(screen.queryByTestId("security_notice")).not.toBeInTheDocument();
  });
});
