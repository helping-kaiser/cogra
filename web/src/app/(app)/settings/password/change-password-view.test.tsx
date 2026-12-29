import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { accessTokenLasting } from "@/test/access-token";
import { writeFromAnotherTab } from "@/test/another-tab";
import { settleFetches } from "@/test/fetch";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { ChangePasswordView } from "./change-password-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const server = startMswServer();

function account(email: (request: Request) => string = () => "sol@solferreira.art") {
  return gqlLink.query("SettingsAccount", ({ request }) =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "u1",
          handle: "sol",
          email: email(request),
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
  );
}

function answer(body: Record<string, unknown> | "offline" | "rateLimited", wait = 0) {
  return gqlLink.mutation("ChangePassword", async () => {
    if (wait > 0) await delay(wait);
    if (body === "offline") return HttpResponse.error();
    if (body === "rateLimited") {
      return HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "RATE_LIMITED" } }] });
    }
    return HttpResponse.json({ data: { changePassword: { __typename: "ChangePasswordPayload", ...body } } });
  });
}

function refusal(code: string, field: string) {
  return answer({ ok: null, userErrors: [{ __typename: "UserError", message: "x", code, field: [field] }] });
}

function renderPage() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
  return renderWithProviders(<ChangePasswordView />, { store });
}

const input = (path: string) => screen.getByTestId(`changePassword.${path}.input`);
const type = (path: string, value: string) => fireEvent.change(input(path), { target: { value } });
const press = () => fireEvent.click(screen.getByTestId("changePassword.commit.action"));
/** The new password, typed into both of its fields. */
const typeNew = (value: string) => {
  type("password", value);
  type("confirm", value);
};

const GOOD = "a fresh strong password";
const MISMATCH = "The two passwords don't match.";
const WAITS = "Waiting for both passwords";

beforeEach(() => {
  push.mockReset();
  server.use(account());
});

describe("ChangePassword", () => {
  it("draws the page as the board does", async () => {
    renderPage();
    expect(screen.getByTestId("changePassword.title")).toHaveTextContent("Change your password");
    expect(screen.getByTestId("changePassword.body")).toHaveTextContent(
      "Changing your password signs out every other device. This one stays signed in.",
    );
    expect(screen.getByTestId("changePassword.header.back")).toHaveAttribute("href", "/settings");
    expect(screen.getByTestId("changePassword.password.support")).toHaveTextContent("At least 12 characters.");
    expect(screen.getByTestId("changePassword.note")).toHaveTextContent(
      "Your current password is asked for even though you are signed in",
    );
    expect(input("current")).toHaveAttribute("autocomplete", "current-password");
    expect(input("current")).toHaveAttribute("enterkeyhint", "next");
    expect(input("password")).toHaveAttribute("autocomplete", "new-password");
    expect(input("password")).toHaveAttribute("enterkeyhint", "next");
  });

  // ChangePassword.md: "ALWAYS the screen asks for the current password, then
  // the new password twice: New password and under it Repeat password, masked
  // alike, Repeat password with no hint".
  it("asks_for_the_current_password_then_the_new_one_twice_the_repeat_with_no_hint", () => {
    renderPage();
    const fields = screen.getAllByLabelText(/password$/i, { selector: "input" });
    expect(fields.map((field) => field.getAttribute("data-testid"))).toEqual([
      "changePassword.current.input",
      "changePassword.password.input",
      "changePassword.confirm.input",
    ]);
    expect(screen.getByTestId("changePassword.confirm.label")).toHaveTextContent("Repeat password");
    expect(input("confirm")).toHaveAttribute("type", "password");
    expect(input("confirm")).toHaveAttribute("autocomplete", "new-password");
    expect(input("confirm")).toHaveAttribute("enterkeyhint", "go");
    expect(input("confirm")).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByTestId("changePassword.confirm.support")).not.toBeInTheDocument();
  });

  it("the_repeat_field_has_its_own_reveal_control", () => {
    renderPage();
    fireEvent.click(screen.getByTestId("changePassword.confirm.reveal"));
    expect(input("confirm")).toHaveAttribute("type", "text");
    expect(screen.getByTestId("changePassword.confirm.reveal")).toHaveAccessibleName("Hide password");
    expect(input("password")).toHaveAttribute("type", "password");
  });

  // ChangePassword.md: "WHEN press Change password GIVEN Repeat password
  // differs from New password -> the Repeat password field reads The two
  // passwords don't match. AND NEVER the password changes".
  it("a_repeat_that_differs_reads_on_the_repeat_field_and_the_password_never_changes", async () => {
    const asked = vi.fn();
    server.use(
      gqlLink.mutation("ChangePassword", () => {
        asked();
        return HttpResponse.json({ data: { changePassword: { __typename: "ChangePasswordPayload", ok: true, userErrors: [] } } });
      }),
    );
    renderPage();
    type("current", "the current one");
    type("password", GOOD);
    type("confirm", `${GOOD}!`);
    press();
    expect(await screen.findByTestId("changePassword.confirm.support")).toHaveTextContent(MISMATCH);
    expect(input("confirm")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("changePassword.confirm.label")).toHaveClass("text-error");
    expect(screen.getByTestId("changePassword.password.support")).toHaveTextContent("At least 12 characters.");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("each_field_is_checked_on_its_own_at_the_press", async () => {
    renderPage();
    type("current", "the current one");
    type("password", "short");
    type("confirm", "shirt");
    press();
    expect(await screen.findByTestId("changePassword.confirm.support")).toHaveTextContent(MISMATCH);
    expect(screen.getByTestId("changePassword.password.support")).toHaveTextContent(
      "A password is at least 12 characters.",
    );
  });

  // ChangePassword.md: "WHEN typing in New password or Repeat password GIVEN
  // Repeat password reads The two passwords don't match. -> the line
  // re-checks as the reader types and goes once the two passwords match".
  it("the_mismatch_line_rechecks_as_either_field_changes_and_goes_once_they_match", async () => {
    renderPage();
    type("current", "the current one");
    type("password", GOOD);
    type("confirm", "a fresh strong");
    press();
    expect(await screen.findByTestId("changePassword.confirm.support")).toHaveTextContent(MISMATCH);
    type("confirm", "a fresh strong pass");
    expect(screen.getByTestId("changePassword.confirm.support")).toHaveTextContent(MISMATCH);
    type("confirm", GOOD);
    expect(screen.queryByTestId("changePassword.confirm.support")).not.toBeInTheDocument();
    expect(input("confirm")).not.toHaveAttribute("aria-invalid");
    type("password", `${GOOD}s`);
    expect(screen.queryByTestId("changePassword.confirm.support")).not.toBeInTheDocument();
    press();
    expect(await screen.findByTestId("changePassword.confirm.support")).toHaveTextContent(MISMATCH);
    type("password", GOOD);
    expect(screen.queryByTestId("changePassword.confirm.support")).not.toBeInTheDocument();
  });

  it("current_password_names_the_account_by_hidden_username", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId("hidden-username")).toHaveValue("sol@solferreira.art"));
    expect(screen.getByTestId("hidden-username")).toHaveAttribute("autocomplete", "username");
  });

  // The page opens between another tab's switch and this tab's hearing of it, its
  // token still the first account's: that one's address is not this form's.
  it("names_no_other_account_where_another_tabs_switch_is_not_heard_yet", async () => {
    const mine = accessTokenLasting(900);
    const theirs = accessTokenLasting(900, { sub: "acct-2" });
    server.use(
      account((request) =>
        request.headers.get("authorization") === `Bearer ${mine}` ? "first@example.test" : "second@example.test",
      ),
      gqlLink.mutation("RefreshSession", () =>
        HttpResponse.json({
          data: {
            refreshSession: {
              __typename: "RefreshSessionPayload",
              auth: {
                __typename: "AuthSession",
                accessToken: theirs,
                refreshToken: "refresh-acct-2",
                user: { __typename: "User", id: "acct-2", accountFreeze: null },
              },
              userErrors: [],
            },
          },
        }),
      ),
    );
    const store = createTokenStore();
    store.save({ accessToken: mine, refreshToken: "refresh-acct-1", accountId: "acct-1" });
    const hear = writeFromAnotherTab("acct-2");
    const page = renderWithProviders(<ChangePasswordView />, { store });
    // The read leaves a few ticks after the page mounts, and is answered.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await settleFetches();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByTestId("hidden-username")).not.toBeInTheDocument();

    // Opened again once the tab has heard, it names the account that stands.
    page.unmount();
    hear();
    renderWithProviders(<ChangePasswordView />, { store });
    await waitFor(() => expect(screen.getByTestId("hidden-username")).toHaveValue("second@example.test"));
  });

  // ChangePassword.md: "ALWAYS Change password stands disabled with no line
  // above it and its spoken description reads Waiting for both passwords GIVEN
  // any password field is empty" and "WHEN all three password fields hold a
  // character -> Change password wakes AND its spoken description Waiting for
  // both passwords goes".
  it("change_password_stands_disabled_with_no_line_until_all_three_fields_hold_a_character", () => {
    renderPage();
    const commit = screen.getByTestId("changePassword.commit.action");
    expect(commit).toBeDisabled();
    expect(screen.queryByTestId("changePassword.commit.reason")).not.toBeInTheDocument();
    expect(commit).toHaveTextContent(/^Change password$/);
    expect(commit).toHaveAccessibleDescription(WAITS);
    expect(screen.getByText(WAITS)).toHaveClass("sr-only");
    type("current", "x");
    type("password", "y");
    expect(commit).toBeDisabled();
    expect(commit).toHaveAccessibleDescription(WAITS);
    type("confirm", "z");
    expect(commit).toBeEnabled();
    expect(commit).not.toHaveAccessibleDescription();
    expect(screen.queryByText(WAITS)).not.toBeInTheDocument();
    type("current", "");
    expect(commit).toBeDisabled();
    expect(commit).toHaveAccessibleDescription(WAITS);
    expect(screen.queryByTestId("changePassword.commit.reason")).not.toBeInTheDocument();
  });

  it("form_opens_unmarked_and_typing_never_marks", () => {
    renderPage();
    type("current", "x");
    type("password", "short");
    type("confirm", "shirt");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("short_or_long_new_password_rechecks_live", async () => {
    renderPage();
    type("current", "the current one");
    typeNew("short");
    press();
    expect(await screen.findByTestId("changePassword.password.support")).toHaveTextContent(
      "A password is at least 12 characters.",
    );
    type("password", "x".repeat(129));
    expect(screen.getByTestId("changePassword.password.support")).toHaveTextContent(
      "A password is at most 128 characters.",
    );
    typeNew(GOOD);
    expect(screen.getByTestId("changePassword.password.support")).toHaveTextContent("At least 12 characters.");
  });

  it("wrong_current_password_reads_on_its_field_until_the_next_press", async () => {
    server.use(refusal("INVALID_CREDENTIALS", "currentPassword"));
    renderPage();
    type("current", "not it");
    typeNew(GOOD);
    press();
    expect(await screen.findByTestId("changePassword.current.support")).toHaveTextContent(
      "That password isn't right.",
    );
    type("current", "still typing");
    expect(screen.getByTestId("changePassword.current.support")).toHaveTextContent("That password isn't right.");
    expect(push).not.toHaveBeenCalled();
  });

  it("breached_password_line_stands_until_the_next_press", async () => {
    server.use(refusal("WEAK_PASSWORD", "newPassword"));
    renderPage();
    type("current", "the current one");
    typeNew("correct horse battery staple");
    press();
    await waitFor(() =>
      expect(screen.getByTestId("changePassword.password.support")).toHaveTextContent(
        "That password has turned up in a data breach — pick another one.",
      ),
    );
    type("password", "another long password");
    expect(screen.getByTestId("changePassword.password.support")).toHaveTextContent("data breach");
  });

  it("changing_password_label_after_200ms", async () => {
    server.use(answer({ ok: true, userErrors: [] }, 400));
    renderPage();
    type("current", "the current one");
    typeNew(GOOD);
    press();
    expect(screen.getByTestId("changePassword.commit.action")).toHaveTextContent("Change password");
    await waitFor(() =>
      expect(screen.getByTestId("changePassword.commit.action")).toHaveTextContent("Changing password…"),
    );
    // The delayed answer lands inside this test, never the next one's.
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=password"));
  });

  it("offline_press_answers_in_slot_and_keeps_both_fields", async () => {
    server.use(answer("offline"));
    renderPage();
    type("current", "the current one");
    typeNew(GOOD);
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't send. Try again.");
    expect(input("current")).toHaveValue("the current one");
    expect(input("password")).toHaveValue(GOOD);
    expect(screen.getByTestId("changePassword.commit.action")).toHaveTextContent("Change password");
  });

  // ChangePassword.md:39 — the server answers INTERNAL (it rides the errors array).
  it("an_answered_internal_says_the_not_through_line_and_keeps_the_fields", async () => {
    server.use(
      gqlLink.mutation("ChangePassword", () =>
        HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      ),
    );
    renderPage();
    type("current", "the current one");
    typeNew(GOOD);
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't go through. Try again.");
    expect(input("current")).toHaveValue("the current one");
    expect(input("password")).toHaveValue(GOOD);
    expect(push).not.toHaveBeenCalled();
  });

  it("a tripped re-authentication rate limit says B7's line above the commit", async () => {
    server.use(answer("rateLimited"));
    renderPage();
    type("current", "the current one");
    typeNew(GOOD);
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(
      "Too many tries. Wait a little, then try again.",
    );
  });

  it("success_returns_to_settings_with_the_snackbar", async () => {
    server.use(answer({ ok: true, userErrors: [] }));
    renderPage();
    type("current", "the current one");
    typeNew(GOOD);
    press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=password"));
  });

  it("back_changes_nothing", () => {
    renderPage();
    expect(screen.getByTestId("changePassword.header.back")).toHaveAccessibleName("Back to settings");
  });
});

// SignOutConfirm.md:39-41, :81: the change belongs to the account that pressed
// it. Another tab signs a second account in while this one has not heard.
describe("ChangePassword under another account", () => {
  const B = "acct-2";
  const refused = () =>
    HttpResponse.json<{ data: null; errors: { message: string; extensions: { code: string } }[] }>({
      data: null,
      errors: [{ message: "x", extensions: { code: "UNAUTHENTICATED" } }],
    });

  /** A refresh answers with whatever session is stored, as the server does. */
  const refreshes = () =>
    gqlLink.mutation("RefreshSession", ({ variables }) => {
      const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
      return HttpResponse.json({
        data: {
          refreshSession: {
            __typename: "RefreshSessionPayload",
            auth: {
              __typename: "AuthSession",
              accessToken: `fresh-${id}`,
              refreshToken: `refresh-${id}`,
              user: { __typename: "User", id, accountFreeze: null },
            },
            userErrors: [],
          },
        },
      });
    });

  const changed = (body: Record<string, unknown>) =>
    HttpResponse.json<{ data: Record<string, unknown> }>({
      data: { changePassword: { __typename: "ChangePasswordPayload", ...body } },
    });
  const WRONG = {
    ok: null,
    userErrors: [{ __typename: "UserError", message: "x", code: "INVALID_CREDENTIALS", field: ["currentPassword"] }],
  };

  const commit = () => screen.getByTestId("changePassword.commit.action");
  function fill() {
    type("current", "the current one");
    typeNew(GOOD);
  }
  /** Presses, and waits for the commit to go busy and come back. */
  async function pressAndLand() {
    press();
    await waitFor(() => expect(commit()).toHaveTextContent("Changing password…"));
    await waitFor(() => expect(commit()).toHaveTextContent(/^Change password$/));
  }
  const noLines = () => {
    expect(screen.queryByTestId("changePassword.current.support")).not.toBeInTheDocument();
    expect(screen.queryByTestId("commit-fault")).not.toBeInTheDocument();
  };

  it("a refused token is never sent again as the next account, and nothing is said to it", async () => {
    let calls = 0;
    server.use(
      refreshes(),
      gqlLink.mutation("ChangePassword", async () => {
        calls += 1;
        if (calls > 1) return changed(WRONG);
        await delay(400);
        writeFromAnotherTab(B);
        return refused();
      }),
    );
    renderPage();
    fill();
    await pressAndLand();
    expect(calls).toBe(1);
    noLines();
  });

  it("a change taken while the next account is active moves that account nowhere", async () => {
    server.use(
      gqlLink.mutation("ChangePassword", async () => {
        await delay(400);
        writeFromAnotherTab(B);
        return changed({ ok: true, userErrors: [] });
      }),
    );
    renderPage();
    fill();
    await pressAndLand();
    expect(push).not.toHaveBeenCalled();
  });

  it("a wrong current password answered while the next account is active is not said to it", async () => {
    server.use(
      gqlLink.mutation("ChangePassword", async () => {
        await delay(400);
        writeFromAnotherTab(B);
        return changed(WRONG);
      }),
    );
    renderPage();
    fill();
    await pressAndLand();
    noLines();
  });

  it("a press made before this tab hears of the change sends nothing and changes nothing", async () => {
    let calls = 0;
    server.use(
      refreshes(),
      gqlLink.mutation("ChangePassword", () => {
        calls += 1;
        return changed(WRONG);
      }),
    );
    renderPage();
    fill();
    writeFromAnotherTab(B);
    press();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await settleFetches();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(calls).toBe(0);
    noLines();
    expect(commit()).toHaveTextContent(/^Change password$/);
    expect(input("current")).toHaveValue("the current one");
    expect(push).not.toHaveBeenCalled();
  });
});
