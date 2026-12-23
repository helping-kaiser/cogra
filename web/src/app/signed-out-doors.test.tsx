// THE THREE DOORS ON THE SCREENS THAT KEEP THEM (jakob 2026-12-23): each one's own
// rule is cited by its line, and the entry steps and the mail links' landings carry
// none.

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

const verifyAnswers = (ok: boolean) =>
  gqlLink.mutation("VerifyEmail", () =>
    HttpResponse.json({
      data: {
        verifyEmail: {
          __typename: "VerifyEmailPayload",
          ok,
          userErrors: ok ? [] : [userError("VERIFICATION_TOKEN_INVALID")],
        },
      },
    }),
  );

const deletionAnswers = (ok: boolean) =>
  gqlLink.mutation("ConfirmAccountDeletion", () =>
    HttpResponse.json({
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
    }),
  );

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

type Case = { rule: string; node: string; ui: ReactNode; ready: string };

const SIGN_IN: Case = { rule: "SignIn.md:103", node: "signIn.legal", ui: <LoginForm />, ready: "signIn.commit" };

const WITH_NO_SESSION: Case[] = [
  { rule: "About.md:31", node: "about.legal", ui: <AboutView />, ready: "about.header" },
  { rule: "WalletComingSoon.md:27", node: "wallet.legal", ui: <WalletView />, ready: "wallet.comingSoonCard" },
];

/** The entry steps and the mail links' landings, whose forms and answers end the screen. */
const BARE: { name: string; ui: ReactNode; query?: string; ready: string; arrange?: () => void }[] = [
  { name: "the invite door", ui: <InviteEntry />, ready: "inviteEntry.commit" },
  { name: "a dead invite", ui: <InviteEntry invalid />, ready: "inviteEntry.commit" },
  { name: "the join form", ui: <JoinView linkId={INVITE} origin="door" />, ready: "join.terms.open" },
  { name: "the reset", ui: <ResetForm />, ready: "reset.email" },
  { name: "the new password", ui: <ResetForm />, query: "token=t", ready: "reset.password" },
  {
    name: "a dead reset link",
    ui: <ResetForm />,
    query: "token=t",
    ready: "reset.again",
    arrange: () => server.use(resetLink(null)),
  },
  { name: "the email change's link", ui: <EmailChangeView />, query: "token=t", ready: "changeEmail.title" },
  {
    name: "a confirmed deletion",
    ui: deletion,
    query: "token=t",
    ready: "deleteAccount.title",
    arrange: () => server.use(deletionAnswers(true)),
  },
  {
    name: "a dead deletion link",
    ui: deletion,
    query: "token=t",
    ready: "deleteAccount.title",
    arrange: () => server.use(deletionAnswers(false)),
  },
  {
    name: "a verified email",
    ui: <VerifyView />,
    query: "token=t",
    ready: "verify.mark",
    arrange: () => server.use(verifyAnswers(true)),
  },
  {
    name: "a dead verification link",
    ui: <VerifyView />,
    query: "token=t",
    ready: "verify.resend",
    arrange: () => server.use(verifyAnswers(false)),
  },
];

describe("the line of three doors", () => {
  it.each([SIGN_IN, ...WITH_NO_SESSION])("$rule stands on the screen", async ({ node, ui, ready }) => {
    renderWithProviders(ui, { flow: fakeFlow().flow });
    await screen.findAllByTestId(ready);
    // The address names nothing about a screen whose own may hold a secret.
    expect(addressesOf(theLegalDoors(node))).toEqual(PLAIN_ADDRESSES);
  });

  it.each(WITH_NO_SESSION)("$rule and none for a signed-in reader", async ({ ui, ready }) => {
    server.use(
      gqlLink.query("NotificationBell", () =>
        HttpResponse.json({ data: { me: { __typename: "User", id: "me", hasUnreadNotifications: false } } }),
      ),
    );
    renderWithProviders(ui, { store: signedIn(), flow: fakeFlow().flow });
    await screen.findAllByTestId(ready);
    expectNoLegalDoors();
  });

  it.each(BARE)("stands nowhere on $name", async ({ ui, query, ready, arrange }) => {
    search = new URLSearchParams(query);
    arrange?.();
    renderWithProviders(ui, { flow: fakeFlow().flow });
    await screen.findAllByTestId(ready);
    expectNoLegalDoors();
  });

  it("Landing.md:63 follows About in the same foot", () => {
    renderWithProviders(<Landing device="any" />);
    const doors = theLegalDoors("landing.foot.legal");
    expect(addressesOf(doors)).toEqual(PLAIN_ADDRESSES);
    expect(screen.getByTestId("landing.foot.about").nextElementSibling).toBe(doors[0]!.parentElement);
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

// SignIn.md:83: the form's ways out refuse a press while it waits on its answer, undimmed.
it("the doors hold with the sign-in's other ways out", async () => {
  server.use(gqlLink.mutation("LogIn", () => new Promise<never>(() => {})));
  renderWithProviders(<LoginForm />);
  typeInto("signIn.email.input", "ada@example.org");
  typeInto("signIn.password.input", "correct horse battery");
  fireEvent.click(screen.getByTestId("signIn.commit.action"));
  const terms = screen.getByTestId("signIn.legal.terms");
  await waitFor(() => expect(terms).toHaveAttribute("aria-disabled", "true"));
  fireEvent.click(terms);
  expect(followed).toEqual([]);
});
