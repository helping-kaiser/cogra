import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";

import { createTokenStore } from "@/lib/session/token-store";
import { writeFromAnotherTab } from "@/test/another-tab";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { ApplicantEmailView } from "./applicant/applicant-email-view";
import { ChangeEmailView } from "./change-email-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const server = startMswServer();

function account(overrides: Record<string, unknown> = {}) {
  return gqlLink.query("SettingsAccount", () =>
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
          ...overrides,
        },
      },
    }),
  );
}

const OPENED = {
  pendingEmailChange: {
    __typename: "PendingEmailChange",
    newEmail: "sol@ferreira.studio",
    requiresCode: true,
    codeConfirmed: false,
    linkConfirmed: false,
    expiresAt: "2026-10-08T12:00:00Z",
  },
  userErrors: [],
};

function answer(body: Record<string, unknown> | "offline" | "rateLimited" | "internal", wait = 0) {
  return gqlLink.mutation("RequestEmailChange", async () => {
    if (wait > 0) await delay(wait);
    if (body === "offline") return HttpResponse.error();
    if (body === "internal") {
      return HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] });
    }
    if (body === "rateLimited") {
      return HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "RATE_LIMITED" } }] });
    }
    return HttpResponse.json({
      data: { requestEmailChange: { __typename: "RequestEmailChangePayload", ...body } },
    });
  });
}

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
  return store;
}

const byKey = (path: string, key: string) =>
  screen.getAllByTestId(path).find((element) => element.getAttribute("data-testid-key") === key);
const emailInput = () => screen.getByTestId("changeEmail.email.input");
const passwordInput = () => screen.getByTestId("changeEmail.current.input");
const fill = (email: string, password: string) => {
  fireEvent.change(emailInput(), { target: { value: email } });
  fireEvent.change(passwordInput(), { target: { value: password } });
};
const press = () => fireEvent.click(screen.getByTestId("changeEmail.commit.action"));

beforeEach(() => {
  push.mockReset();
  server.use(account());
});

describe("ChangeEmail", () => {
  it("names the current address and what goes where", async () => {
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    expect(await screen.findByTestId("changeEmail.note")).toHaveTextContent(
      "A code goes to sol@solferreira.art and a link to the new address. Your email is unchanged until both have been answered.",
    );
    expect(screen.getByTestId("changeEmail.title")).toHaveTextContent("Change your email");
    expect(emailInput()).toHaveAttribute("type", "email");
    expect(emailInput()).toHaveAttribute("autocomplete", "email");
  });

  it("request_carries_no_code_field", () => {
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    expect(screen.queryByLabelText("Confirmation code")).not.toBeInTheDocument();
  });

  it("change_email_waits_for_both_fields", () => {
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    expect(screen.getByTestId("changeEmail.commit.action")).toBeDisabled();
    expect(screen.getByTestId("changeEmail.commit.action")).toHaveAccessibleDescription(
      "Waiting for a new email and your password",
    );
    // The nodes wear the fault chip's key — `none` at rest.
    expect(screen.getByTestId("changeEmail.commit.action")).toHaveAttribute("data-testid-key", "none");
    fill("sol@ferreira.studio", "pw");
    expect(screen.getByTestId("changeEmail.commit.action")).toBeEnabled();
  });

  it("malformed_address_reads_on_the_press_then_rechecks_live", () => {
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    fill("sol.ferreira", "pw");
    expect(screen.queryByTestId("changeEmail.email.support")).not.toBeInTheDocument();
    press();
    expect(byKey("changeEmail.email.support", "malformed")).toHaveTextContent(
      "That doesn't look like an email address.",
    );
    fireEvent.change(emailInput(), { target: { value: "sol@ferreira.studio" } });
    expect(screen.queryByTestId("changeEmail.email.support")).not.toBeInTheDocument();
  });

  it("wrong_password_reads_on_the_field_and_sends_nothing", async () => {
    server.use(
      answer({
        pendingEmailChange: null,
        userErrors: [{ __typename: "UserError", message: "x", code: "INVALID_CREDENTIALS", field: ["currentPassword"] }],
      }),
    );
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    fill("sol@ferreira.studio", "nope");
    press();
    await waitFor(() =>
      expect(byKey("changeEmail.current.support", "password")).toHaveTextContent("That password isn't right."),
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("taken_address_is_never_said and success_opens_the_confirmation", async () => {
    // An address another account holds reads exactly like success.
    server.use(answer(OPENED));
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    fill("taken@example.com", "pw");
    press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings/email/confirm"));
  });

  it("mail_rate_limit_line_stands_above_change_email", async () => {
    server.use(answer("rateLimited"));
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    fill("sol@ferreira.studio", "pw");
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(
      NOT_A_RETRY_LIMIT_LINE,
    );
  });

  it("offline_press_answers_in_slot", async () => {
    server.use(answer("offline"));
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    fill("sol@ferreira.studio", "pw");
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't send. Try again.");
    expect(emailInput()).toHaveValue("sol@ferreira.studio");
  });

  // ChangeEmail.md:25 — the server answers INTERNAL (it rides the errors array).
  it("an_answered_internal_says_the_not_through_line_and_keeps_the_fields", async () => {
    server.use(answer("internal"));
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    fill("sol@ferreira.studio", "pw");
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't go through. Try again.");
    expect(emailInput()).toHaveValue("sol@ferreira.studio");
    expect(passwordInput()).toHaveValue("pw");
    expect(push).not.toHaveBeenCalled();
  });

  it("changing_email_label_after_200ms", async () => {
    server.use(answer(OPENED, 400));
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    fill("sol@ferreira.studio", "pw");
    press();
    expect(screen.getByTestId("changeEmail.commit.action")).toHaveTextContent("Change email");
    await waitFor(() =>
      expect(screen.getByTestId("changeEmail.commit.action")).toHaveTextContent("Changing email…"),
    );
    // The delayed answer lands inside this test, never the next one's.
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings/email/confirm"));
  });

  it("back_sends_nothing", () => {
    renderWithProviders(<ChangeEmailView />, { store: signedIn() });
    expect(screen.getByTestId("changeEmail.header.back")).toHaveAttribute("href", "/settings");
  });
});

describe("ApplicantEmail", () => {
  it("names the address the standing link went to", async () => {
    server.use(account({ emailVerified: false, accountState: "APPLICANT", email: "noor@fieldmail.org" }));
    renderWithProviders(<ApplicantEmailView />, { store: signedIn() });
    await waitFor(() =>
      expect(screen.getByTestId("changeEmail.body")).toHaveTextContent(
        "Your email isn't verified yet, so the new address is all a change needs. A fresh link goes there, and the one sent to noor@fieldmail.org stops working.",
      ),
    );
    // seven_days_never_spoken
    expect(screen.getByTestId("changeEmail.body")).not.toHaveTextContent(/day/);
    expect(screen.queryByTestId("changeEmail.note")).not.toBeInTheDocument();
  });

  it("back_returns_to_settings — the origin it was opened from (G1)", () => {
    renderWithProviders(<ApplicantEmailView />, { store: signedIn() });
    const back = screen.getByTestId("changeEmail.header.back");
    expect(back).toHaveAttribute("href", "/settings");
    expect(back).toHaveAccessibleName("Back");
  });

  it("success_returns_to_settings_with_the_snackbar (G1) and no_code_goes_to_the_old_address", async () => {
    server.use(
      answer({
        ...OPENED,
        pendingEmailChange: { ...OPENED.pendingEmailChange, requiresCode: false },
      }),
    );
    renderWithProviders(<ApplicantEmailView />, { store: signedIn() });
    fill("noor@fieldnotes.org", "pw");
    press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=applicantSent"));
  });

  it("rate_limit_line", async () => {
    server.use(answer("rateLimited"));
    renderWithProviders(<ApplicantEmailView />, { store: signedIn() });
    fill("noor@fieldnotes.org", "pw");
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(
      NOT_A_RETRY_LIMIT_LINE,
    );
  });

  it("offline_in_slot_keeps_the_address_on_file", async () => {
    server.use(answer("offline"));
    renderWithProviders(<ApplicantEmailView />, { store: signedIn() });
    fill("noor@fieldnotes.org", "pw");
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't send. Try again.");
    expect(push).not.toHaveBeenCalled();
  });

  // ApplicantEmail.md:19 — the server answers INTERNAL.
  it("an_answered_internal_says_the_not_through_line", async () => {
    server.use(answer("internal"));
    renderWithProviders(<ApplicantEmailView />, { store: signedIn() });
    fill("noor@fieldnotes.org", "pw");
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't go through. Try again.");
    expect(emailInput()).toHaveValue("noor@fieldnotes.org");
    expect(push).not.toHaveBeenCalled();
  });
});

// SignOutConfirm.md:39, :41, :73-81: an act belongs to the account that pressed
// it. Another tab signs a second account in while the request is out.
describe("an email change asked for belongs to the account that pressed", () => {
  type Answer = {
    data: Record<string, unknown> | null;
    errors?: { message: string; extensions: { code: string } }[];
  };
  const B = "acct-2";
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

  const refreshes = () =>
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
    });

  /** B signs in while the first sending is out; `refuse` turns its token down. */
  function asBSignsIn(refuse: boolean) {
    const sent = { count: 0 };
    server.use(
      refreshes(),
      gqlLink.mutation("RequestEmailChange", () => {
        sent.count += 1;
        if (sent.count === 1) {
          writeFromAnotherTab(B);
          if (refuse) {
            return HttpResponse.json<Answer>({
              data: null,
              errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }],
            });
          }
        }
        return HttpResponse.json<Answer>({
          data: { requestEmailChange: { __typename: "RequestEmailChangePayload", ...OPENED } },
        });
      }),
    );
    return sent;
  }

  async function pressed(refuse: boolean) {
    const sent = asBSignsIn(refuse);
    const store = signedIn();
    renderWithProviders(<ChangeEmailView />, { store });
    fill("sol@ferreira.studio", "pw");
    press();
    await waitFor(() => expect(sent.count).toBeGreaterThan(0));
    await settle();
    expect(store.activeAccountId()).toBe(B);
    return sent;
  }

  it("a_refused_token_is_never_asked_again_as_the_next_account", async () => {
    const sent = await pressed(true);
    expect(sent.count).toBe(1);
    expect(screen.queryByTestId("commit-fault")).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("a_success_arriving_under_the_next_account_moves_nothing", async () => {
    await pressed(false);
    expect(push).not.toHaveBeenCalled();
  });
});
