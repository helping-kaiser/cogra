// THE THREE DOORS ON THE ENTRY SCREENS, THE MAIL LINKS' LANDINGS, ABOUT AND THE
// LANDING (jakob 2026-12-22): each screen's own rule is cited by its line. The
// reading surfaces' doors are tested beside each surface.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { createTokenStore } from "@/lib/session/token-store";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { opinionGiven, opinionRecord, userOpinions } from "@/test/inbound";
import { addressesOf, expectNoLegalDoors, PLAIN_ADDRESSES, theLegalDoors } from "@/test/legal-doors";
import { followed } from "@/test/mock-link";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeFlow } from "@/test/registration";

import { AboutView } from "./about/about-view";
import { DeleteAccountConfirmedView } from "./delete-account/delete-account-confirmed-view";
import { EmailChangeView } from "./email-change/email-change-view";
import { JoinView, forgetTyped } from "./join/[linkId]/join-view";
import { InviteEntry } from "./join/invite-entry";
import { Landing } from "./landing/landing";
import { LoginForm } from "./login/login-form";
import { ResetForm } from "./reset/reset-form";
import { OpinionsScreen } from "./u/[handle]/opinions/opinions-view";
import { VerifyView } from "./verify/verify-view";
import { WalletView } from "./wallet/wallet-view";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => search,
  usePathname: () => "/",
}));
vi.mock("next/link", () => import("@/test/mock-link"));

const server = startMswServer();
const INVITE = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
  return store;
}

const userError = (code: string) => ({ __typename: "UserError", message: "no", code, field: null });

const verifyAnswers = (ok: boolean, count?: () => void) =>
  gqlLink.mutation("VerifyEmail", () => {
    count?.();
    return HttpResponse.json({
      data: {
        verifyEmail: {
          __typename: "VerifyEmailPayload",
          ok,
          userErrors: ok ? [] : [userError("VERIFICATION_TOKEN_INVALID")],
        },
      },
    });
  });

const deletionAnswers = (ok: boolean, count?: () => void) =>
  gqlLink.mutation("ConfirmAccountDeletion", () => {
    count?.();
    return HttpResponse.json({
      data: {
        confirmAccountDeletion: {
          __typename: "AccountDeletionPayload",
          accountDeletion: ok
            ? {
                __typename: "AccountDeletion",
                scheduledFor: new Date(Date.now() + 7 * 86_400_000).toISOString(),
                includesContent: false,
              }
            : null,
          userErrors: ok ? [] : [userError("DELETION_TOKEN_INVALID")],
        },
      },
    });
  });

const resetLink = (email: string | null) =>
  gqlLink.query("PasswordResetLink", () =>
    HttpResponse.json({
      data: { passwordResetLink: email === null ? null : { __typename: "PasswordResetLinkCheck", email } },
    }),
  );

const emailChangeLink = gqlLink.query("EmailChangeLinkCheck", () =>
  HttpResponse.json({
    data: { emailChangeLinkCheck: { __typename: "EmailChangeLinkCheck", newEmail: "a@example.org", state: "PENDING" } },
  }),
);

const inviteLink = gqlLink.query("InviteLinkCheck", () =>
  HttpResponse.json({
    data: {
      inviteLinkCheck: {
        __typename: "InviteLinkCheck",
        usable: true,
        inviterHandle: "grace",
        inviter: null,
        expiresAt: "2026-08-08T00:00:00Z",
      },
    },
  }),
);

const standing = gqlLink.query("AccountDeletion", () =>
  HttpResponse.json({
    data: { me: { __typename: "User", id: "u1", accountFreeze: null, deletionPath: "BY_LINK", accountDeletion: null } },
  }),
);

const deletion = (
  <AccountDeletionProvider>
    <DeleteAccountConfirmedView />
  </AccountDeletionProvider>
);

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  search = new URLSearchParams();
  followed.length = 0;
  forgetTyped();
  server.use(standing, resetLink("ada@example.org"), emailChangeLink, inviteLink);
});
afterEach(historyUnknown);

type Case = { rule: string; node: string; ui: ReactNode; query?: string; ready: string; arrange?: () => void };

const FOR_EVERYBODY: Case[] = [
  { rule: "SignIn.md:103", node: "signIn.legal", ui: <LoginForm />, ready: "signIn.commit" },
  { rule: "InviteEntry.md:49", node: "inviteEntry.legal", ui: <InviteEntry />, ready: "inviteEntry.commit" },
  { rule: "JoinInvalid.md:51", node: "inviteEntry.legal", ui: <InviteEntry invalid />, ready: "inviteEntry.commit" },
  { rule: "Reset.md:37", node: "reset.legal", ui: <ResetForm />, ready: "reset.email" },
  { rule: "ResetNew.md:71", node: "reset.legal", ui: <ResetForm />, query: "token=t", ready: "reset.password" },
  {
    rule: "ResetNew.md:75",
    node: "reset.legal",
    ui: <ResetForm />,
    query: "token=t",
    ready: "reset.fault",
    arrange: () => server.use(gqlLink.query("PasswordResetLink", () => HttpResponse.error())),
  },
  {
    rule: "ResetExpired.md:25",
    node: "reset.legal",
    ui: <ResetForm />,
    query: "token=t",
    ready: "reset.again",
    arrange: () => server.use(resetLink(null)),
  },
];

const WITH_NO_SESSION: Case[] = [
  {
    rule: "ChangeEmailLinkedSignedOut.md:21",
    node: "changeEmail.legal",
    ui: <EmailChangeView />,
    query: "token=t",
    ready: "changeEmail.title",
  },
  {
    rule: "DeleteAccountConfirmed.md:53",
    node: "deleteAccount.legal",
    ui: deletion,
    query: "token=t",
    ready: "deleteAccount.title",
    arrange: () => server.use(deletionAnswers(true)),
  },
  {
    rule: "DeleteLinkExpired.md:27",
    node: "deleteAccount.legal",
    ui: deletion,
    query: "token=t",
    ready: "deleteAccount.title",
    arrange: () => server.use(deletionAnswers(false)),
  },
  {
    rule: "Verified.md:33",
    node: "verify.legal",
    ui: <VerifyView />,
    query: "token=t",
    ready: "verify.mark",
    arrange: () => server.use(verifyAnswers(true)),
  },
  {
    rule: "VerifyExpired.md:59",
    node: "verify.legal",
    ui: <VerifyView />,
    query: "token=t",
    ready: "verify.resend",
    arrange: () => server.use(verifyAnswers(false)),
  },
  { rule: "About.md:31", node: "about.legal", ui: <AboutView />, ready: "about.header" },
  { rule: "WalletComingSoon.md:27", node: "wallet.legal", ui: <WalletView />, ready: "wallet.comingSoonCard" },
];

describe("the line of three doors", () => {
  it.each([...FOR_EVERYBODY, ...WITH_NO_SESSION])("$rule stands on the screen", async (screenCase) => {
    search = new URLSearchParams(screenCase.query);
    screenCase.arrange?.();
    renderWithProviders(screenCase.ui, { flow: fakeFlow().flow });
    await screen.findAllByTestId(screenCase.ready);
    // The address names nothing about a screen whose own may hold a secret.
    expect(addressesOf(theLegalDoors(screenCase.node))).toEqual(PLAIN_ADDRESSES);
  });

  it.each([...WITH_NO_SESSION.filter(({ node }) => node !== "changeEmail.legal")])(
    "$rule and none for a signed-in reader",
    async (screenCase) => {
      search = new URLSearchParams(screenCase.query);
      screenCase.arrange?.();
      server.use(
        gqlLink.query("NotificationBell", () =>
          HttpResponse.json({ data: { me: { __typename: "User", id: "me", hasUnreadNotifications: false } } }),
        ),
        gqlLink.query("SettingsAccount", () => HttpResponse.error()),
      );
      renderWithProviders(screenCase.ui, { store: signedIn(), flow: fakeFlow().flow });
      await screen.findAllByTestId(screenCase.ready);
      expectNoLegalDoors();
    },
  );

  it("ResetNew.md:75 stands while the link is checked", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      gqlLink.query("PasswordResetLink", async () => {
        await held;
        return HttpResponse.error();
      }),
    );
    search = new URLSearchParams("token=t");
    renderWithProviders(<ResetForm />);
    await screen.findByTestId("reset.loading");
    theLegalDoors("reset.legal");
    release();
    await screen.findByTestId("reset.fault");
  });

  it("Landing.md:63 follows About in the same foot", () => {
    renderWithProviders(<Landing device="any" />);
    const doors = theLegalDoors("landing.foot.legal");
    expect(addressesOf(doors)).toEqual(PLAIN_ADDRESSES);
    expect(screen.getByTestId("landing.foot.about").nextElementSibling).toBe(doors[0]!.parentElement);
  });

  it("Join.md:133-:139 names the form, so Terms reads the version in force and Back finds the form", async () => {
    const { unmount } = renderWithProviders(<JoinView linkId={INVITE} origin="door" />);
    await screen.findByTestId("join.handle.input");
    const query = `?from=join&invite=${INVITE}&door=1`;
    expect(addressesOf(theLegalDoors("join.legal"))).toEqual([`/imprint${query}`, `/privacy${query}`, `/terms${query}`]);
    expect(screen.getByTestId("join.terms.open")).toBeInTheDocument();
    expect(screen.getByTestId("join.privacy.open")).toBeInTheDocument();
    unmount();
    // The form's rule names no reader: it stands over a signed-in account too.
    renderWithProviders(<JoinView linkId={INVITE} origin="door" />, { store: signedIn() });
    await screen.findByTestId("join.handle.input");
    theLegalDoors("join.legal");
  });
});

/** Leaves by a door at history entry `entry-1`, and comes back to that entry with Back. */
function trip(ui: ReactNode, address: string) {
  const here = () => historyHolds("/feed", address);
  here();
  const first = renderWithProviders(ui, { flow: fakeFlow().flow });
  return {
    leaveBy: (door: string) => {
      fireEvent.click(screen.getByTestId(door));
      expect(followed).toHaveLength(1);
      first.unmount();
      historyHolds("/feed", address, "/terms");
    },
    comeBack: () => {
      here();
      return renderWithProviders(ui, { flow: fakeFlow().flow });
    },
    comeAnew: () => {
      historyHolds("/feed", address, "/terms", "/feed", address);
      return renderWithProviders(ui, { flow: fakeFlow().flow });
    },
  };
}
const valueOf = (input: string) => (screen.getByTestId(input) as HTMLInputElement).value;
const typeInto = (input: string, value: string) =>
  fireEvent.change(screen.getByTestId(input), { target: { value } });

describe("Back from a door's page", () => {
  it("SignIn.md:105 returns every field as it was left, once, in no address and no storage", async () => {
    const at = trip(<LoginForm />, "/login");
    typeInto("signIn.email.input", "ada@example.org");
    typeInto("signIn.password.input", "correct horse battery");
    at.leaveBy("signIn.legal.imprint");
    expect(followed[0]).not.toContain("correct");
    expect(JSON.stringify({ ...window.localStorage, ...window.sessionStorage })).not.toContain("correct");
    const back = at.comeBack();
    expect(valueOf("signIn.email.input")).toBe("ada@example.org");
    expect(valueOf("signIn.password.input")).toBe("correct horse battery");
    back.unmount();
    at.comeBack();
    expect(valueOf("signIn.password.input")).toBe("");
  });

  it("SignIn.md:105 a sign-in opened anew starts empty, and finds nothing later either", () => {
    const at = trip(<LoginForm />, "/login");
    typeInto("signIn.password.input", "correct horse battery");
    at.leaveBy("signIn.legal.terms");
    const anew = at.comeAnew();
    expect(valueOf("signIn.password.input")).toBe("");
    anew.unmount();
    at.comeBack();
    expect(valueOf("signIn.password.input")).toBe("");
  });

  it("drops what a form held when an account begins or ends in this browser", async () => {
    const { tokenStore } = await import("@/lib/session/token-store");
    const at = trip(<LoginForm />, "/login");
    typeInto("signIn.password.input", "correct horse battery");
    at.leaveBy("signIn.legal.terms");
    act(() => tokenStore.save({ accessToken: "a", refreshToken: "r", accountId: "acct-9" }));
    act(() => tokenStore.clear());
    at.comeBack();
    expect(valueOf("signIn.password.input")).toBe("");
  });

  it("SignInError.md:65 returns the line the server answered", async () => {
    server.use(gqlLink.mutation("LogIn", () => HttpResponse.error()));
    const at = trip(<LoginForm />, "/login");
    typeInto("signIn.email.input", "ada@example.org");
    typeInto("signIn.password.input", "correct horse battery");
    fireEvent.click(screen.getByTestId("signIn.commit.action"));
    await screen.findByTestId("signIn.fault");
    at.leaveBy("signIn.legal.terms");
    at.comeBack();
    expect(screen.getByTestId("signIn.fault")).toHaveTextContent("That didn't send. Try again.");
  });

  it("InviteEntry.md:51, InviteEntryError.md:47 returns the link as typed, its line with it", () => {
    const at = trip(<InviteEntry />, "/join");
    typeInto("inviteEntry.link.input", "not a link");
    fireEvent.click(screen.getByTestId("inviteEntry.commit.action"));
    expect(screen.getByText("That doesn't look like an invite link.")).toBeInTheDocument();
    at.leaveBy("inviteEntry.legal.privacy");
    at.comeBack();
    expect(valueOf("inviteEntry.link.input")).toBe("not a link");
    expect(screen.getByText("That doesn't look like an invite link.")).toBeInTheDocument();
  });

  it("Reset.md:39 returns the email", () => {
    const at = trip(<ResetForm />, "/reset");
    typeInto("reset.email.input", "ada@example.org");
    at.leaveBy("reset.legal.terms");
    at.comeBack();
    expect(valueOf("reset.email.input")).toBe("ada@example.org");
  });

  it("ResetNew.md:73 returns both passwords, on the link as it was checked", async () => {
    search = new URLSearchParams("token=t");
    const at = trip(<ResetForm />, "/reset?token=t");
    await screen.findByTestId("reset.password.input");
    typeInto("reset.password.input", "correct horse battery");
    typeInto("reset.confirm.input", "correct horse");
    at.leaveBy("reset.legal.imprint");
    at.comeBack();
    expect(valueOf("reset.password.input")).toBe("correct horse battery");
    expect(valueOf("reset.confirm.input")).toBe("correct horse");
  });

  it("Verified.md:35 returns the answer, never spending the link a second time", async () => {
    let sent = 0;
    server.use(verifyAnswers(true, () => (sent += 1)));
    search = new URLSearchParams("token=t");
    const at = trip(<VerifyView />, "/verify?token=t");
    await screen.findByTestId("verify.mark");
    at.leaveBy("verify.legal.terms");
    at.comeBack();
    expect(screen.getByTestId("verify.mark")).toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(sent).toBe(1);
  });

  it("Verified.md:35 a link left while it is still checked lands its one answer on the return", async () => {
    let sent = 0;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      gqlLink.mutation("VerifyEmail", async () => {
        sent += 1;
        await held;
        return HttpResponse.json({ data: { verifyEmail: { __typename: "VerifyEmailPayload", ok: true, userErrors: [] } } });
      }),
    );
    search = new URLSearchParams("token=t");
    const at = trip(<VerifyView />, "/verify?token=t");
    await waitFor(() => expect(sent).toBe(1));
    at.leaveBy("verify.legal.terms");
    release();
    at.comeBack();
    expect(await screen.findByTestId("verify.mark")).toBeInTheDocument();
    expect(sent).toBe(1);
  });

  it("VerifyExpired.md:61 returns the screen with its Email field as it stood", async () => {
    server.use(verifyAnswers(false));
    search = new URLSearchParams("token=t");
    const at = trip(<VerifyView />, "/verify?token=t");
    fireEvent.click(await screen.findByTestId("verify.resend"));
    typeInto("resend_email", "ada@example.org");
    at.leaveBy("verify.legal.terms");
    at.comeBack();
    expect(valueOf("resend_email")).toBe("ada@example.org");
  });

  it("DeleteAccountConfirmed.md:55 returns the answer, never sending the link a second time", async () => {
    let sent = 0;
    server.use(deletionAnswers(true, () => (sent += 1)));
    search = new URLSearchParams("token=t");
    const at = trip(deletion, "/delete-account?token=t");
    const title = (await screen.findByTestId("deleteAccount.title")).textContent;
    at.leaveBy("deleteAccount.legal.privacy");
    at.comeBack();
    expect(screen.getByTestId("deleteAccount.title")).toHaveTextContent(title!);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(sent).toBe(1);
  });

  it("About.md:33 returns the page with the same topics open, at the same place", () => {
    const scroller = document.createElement("div");
    document.body.append(scroller);
    const ui = (
      <ScrollHostProvider value={{ current: scroller }}>
        <AboutView />
      </ScrollHostProvider>
    );
    const at = trip(ui, "/about");
    fireEvent.click(screen.getAllByTestId("about.topic.row")[2]!);
    scroller.scrollTop = 310;
    at.leaveBy("about.legal.imprint");
    scroller.scrollTop = 0;
    at.comeBack();
    expect(screen.getAllByTestId("about.topic.row").map((row) => row.getAttribute("aria-expanded"))).toEqual(
      ["false", "false", "true", "false", "false", "false", "false", "false", "false"],
    );
    expect(scroller.scrollTop).toBe(310);
    scroller.remove();
  });

  it("ProfileStances.md:63 returns the opinions on the tab they stood on, at the same place, asking nothing again", async () => {
    let asked = 0;
    const words = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
    server.use(
      gqlLink.query("UserProfile", () => {
        asked += 1;
        return HttpResponse.json({
          data: {
            user: {
              __typename: "User",
              id: "u-ada",
              handle: "ada",
              displayName: words("Ada Okonkwo"),
              bio: words(null),
              websiteUrl: words(null),
              viewerBookmarkedAt: null,
            },
          },
        });
      }),
      userOpinions("on", [[opinionRecord("sol", 0.6, 0.3, { displayName: "Sol Ferreira" })]], () => (asked += 1)),
      userOpinions("by", [[opinionGiven("rafa", 0.3, 0.2, { displayName: "Rafa Quintero" })]], () => (asked += 1)),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    const at = trip(
      <ScrollHostProvider value={{ current: scroller }}>
        <OpinionsScreen handle="ada" />
      </ScrollHostProvider>,
      "/u/ada/opinions",
    );
    await screen.findByText("Sol Ferreira");
    fireEvent.click(screen.getByTestId("profileStances.tabRow.byTab"));
    await screen.findByText("Rafa Quintero");
    scroller.scrollTop = 310;
    at.leaveBy("profileStances.legal.privacy");
    expect(followed[0]).toMatch(/\/privacy$/);
    scroller.scrollTop = 0;
    const before = asked;
    at.comeBack();
    expect(screen.getByText("Rafa Quintero")).toBeInTheDocument();
    expect(screen.getByTestId("profileStances.tabRow.byTab")).toHaveAttribute("aria-pressed", "true");
    expect(scroller.scrollTop).toBe(310);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(asked).toBe(before);
    scroller.remove();
  });
});

// Imprint.md:23, :29, SignIn.md:105: the way back is held for one trip. Once
// the reader stands where that trip does not lead, nothing is held, so a later
// arrival at the same history entry finds the fields empty.
describe("what a form held for the way back", () => {
  /** Fills the sign-in form and leaves it by its door to the Terms. */
  function leaveSignIn() {
    const at = trip(<LoginForm />, "/login");
    typeInto("signIn.email.input", "ada@example.org");
    typeInto("signIn.password.input", "correct horse battery");
    at.leaveBy("signIn.legal.terms");
    return at;
  }
  const fields = () => [valueOf("signIn.email.input"), valueOf("signIn.password.input")];

  it.each([
    ["a page opened over the legal one", ["/feed", "/login", "/terms", "/explore"]],
    ["a jump past the form, down the history", ["/feed"]],
    ["another page in the legal one's place", ["/feed", "/login", "/explore"]],
    ["another page in the form's own place", ["/feed", "/feed"]],
    ["a legal page beneath the form, which no trip from it opened", ["/terms"]],
  ])("is dropped by %s", (_way, history) => {
    const at = leaveSignIn();
    historyHolds(...history);
    at.comeBack();
    expect(fields()).toEqual(["", ""]);
  });

  it("is dropped by a page opened from a second legal page", () => {
    const at = leaveSignIn();
    historyHolds("/feed", "/login", "/terms", "/privacy?from=terms");
    historyHolds("/feed", "/login", "/terms", "/privacy?from=terms", "/explore");
    at.comeBack();
    expect(fields()).toEqual(["", ""]);
  });

  it("survives a trip through two legal pages and Back twice", () => {
    const at = leaveSignIn();
    historyHolds("/feed", "/login", "/terms", "/imprint?from=terms");
    historyHolds("/feed", "/login", "/terms");
    at.comeBack();
    expect(fields()).toEqual(["ada@example.org", "correct horse battery"]);
  });

  it("survives the browser letting its oldest entry go", () => {
    const at = leaveSignIn();
    // A full history drops its first entry, and every other one moves down by one.
    const [, form, page] = window.navigation.entries();
    Object.assign(form!, { index: 0 });
    Object.assign(page!, { index: 1 });
    Object.assign(window.navigation, { entries: () => [form, page] });
    window.navigation.dispatchEvent(new Event("currententrychange"));
    at.comeBack();
    expect(fields()).toEqual(["ada@example.org", "correct horse battery"]);
  });
});

// SignIn.md:83, InviteEntry.md:33, Reset.md:27, ResetNew.md:77, Join.md:51: a form's ways
// out refuse a press while it waits on its answer, undimmed.
describe("the doors hold with the screen's other ways out", () => {
  const pending = () => new Promise<never>(() => {});
  it.each([
    {
      name: "sign-in",
      ui: <LoginForm />,
      door: "signIn.legal.terms",
      send: () => {
        server.use(gqlLink.mutation("LogIn", pending));
        typeInto("signIn.email.input", "ada@example.org");
        typeInto("signIn.password.input", "correct horse battery");
        fireEvent.click(screen.getByTestId("signIn.commit.action"));
      },
    },
    {
      name: "the invite door",
      ui: <InviteEntry />,
      door: "inviteEntry.legal.imprint",
      send: () => {
        server.use(gqlLink.query("InviteLinkCheck", pending));
        typeInto("inviteEntry.link.input", INVITE);
        fireEvent.click(screen.getByTestId("inviteEntry.commit.action"));
      },
    },
    {
      name: "the reset",
      ui: <ResetForm />,
      door: "reset.legal.privacy",
      send: () => {
        server.use(gqlLink.mutation("RequestPasswordReset", pending));
        typeInto("reset.email.input", "ada@example.org");
        fireEvent.click(screen.getByTestId("reset.commit.action"));
      },
    },
    {
      name: "the new password",
      ui: <ResetForm />,
      link: "token=t",
      door: "reset.legal.terms",
      send: async () => {
        server.use(gqlLink.mutation("ConfirmPasswordReset", pending));
        await screen.findByTestId("reset.password.input");
        typeInto("reset.password.input", "correct horse battery");
        typeInto("reset.confirm.input", "correct horse battery");
        fireEvent.click(screen.getByTestId("reset.commit.action"));
      },
    },
  ])("on $name", async ({ ui, link = "", door, send }) => {
    search = new URLSearchParams(link);
    renderWithProviders(ui);
    await send();
    await waitFor(() => expect(screen.getByTestId(door)).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(screen.getByTestId(door));
    expect(followed).toEqual([]);
  });
});
