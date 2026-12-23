import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { ResetForm } from "./reset-form";

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

// THE LINK IS READ FIRST (ResetNew.md: a used or expired link opens
// ResetExpired "AND NEVER ResetNew opens"): every test holding a link answers
// the read-only check, live unless it says otherwise.
const LINK_EMAIL = "pixeljoiner@example.com";
const resetCheck = (email: string | null) =>
  gqlLink.query("PasswordResetLink", () =>
    HttpResponse.json({
      data: {
        passwordResetLink:
          email === null ? null : { __typename: "PasswordResetLinkCheck", email },
      },
    }),
  );

const server = startMswServer(resetCheck(LINK_EMAIL));

/** ResetForm on a held link, once its check has answered live. */
async function renderNew() {
  renderWithProviders(<ResetForm />);
  await screen.findByRole("heading", { level: 1, name: "Set a new password" });
}

const requestOk = gqlLink.mutation("RequestPasswordReset", () =>
  HttpResponse.json({
    data: { requestPasswordReset: { __typename: "RequestPasswordResetPayload", ok: true } },
  }),
);

const confirmRefused = (code: string) =>
  gqlLink.mutation("ConfirmPasswordReset", () =>
    HttpResponse.json({
      data: {
        confirmPasswordReset: {
          __typename: "ConfirmPasswordResetPayload",
          ok: null,
          userErrors: [
            { __typename: "UserError", code, message: "refused", field: ["resetToken"] },
          ],
        },
      },
    }),
  );

const newInput = (field: "password" | "confirm") => screen.getByTestId(`reset.${field}.input`);
const typeIn = (field: "password" | "confirm", value: string) =>
  fireEvent.change(newInput(field), { target: { value } });
const pressSet = () => fireEvent.click(screen.getByTestId("reset.commit.action"));

/** The new password typed into both fields (or the repeat as given), then the press. */
function fillConfirm(password = "long enough password", repeat = password) {
  typeIn("password", password);
  typeIn("confirm", repeat);
  pressSet();
}

const MISMATCH = "The two passwords don't match.";

function requestFor(email = "a@b.c") {
  fireEvent.change(screen.getByTestId("reset.email.input"), { target: { value: email } });
  fireEvent.click(screen.getByTestId("reset.commit.action"));
}

/**
 * A commit's wait is its spoken description alone (_shared.jsx `WaitingCommit`;
 * Reset.md, ResetNew.md: "stands disabled with no line above it and its spoken
 * description reads …"): visually hidden, never a node.
 */
function expectSpokenWaitOnly(commit: HTMLElement, reason: string) {
  expect(commit).toBeDisabled();
  expect(commit).toHaveAccessibleDescription(reason);
  expect(screen.getByText(reason)).toHaveClass("sr-only");
  expect(screen.queryByTestId("reset.commit.reason")).not.toBeInTheDocument();
}

const rateLimited = (operation: string) =>
  gqlLink.mutation(operation, () =>
    HttpResponse.json({ errors: [{ message: "too many attempts", extensions: { code: "RATE_LIMITED" } }] }),
  );

/** An answered fault on the errors array — INTERNAL, or a BAD_INPUT (which names no field on that tier). */
const answeredFault = (operation: string, code: "INTERNAL" | "BAD_INPUT") =>
  gqlLink.mutation(operation, () => HttpResponse.json({ errors: [{ message: "fault", extensions: { code } }] }));

const SIGN_IN_ONLY =
  "This restores your sign-in only. Your key stays wherever it is — restoring the key is its own step, with your recovery code.";

beforeEach(() => {
  window.localStorage.clear();
  nav.replace.mockClear();
  nav.search = "";
});

// Reset.jsx / Reset.md
describe("the reset request (Reset)", () => {
  it("heads with Back to the sign-in and the drawn words", () => {
    renderWithProviders(<ResetForm />);
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Reset your password");
    expect(screen.getByText("Resetting the password signs out every device.")).toBeInTheDocument();
    expect(screen.getByText(SIGN_IN_ONLY)).toBeInTheDocument();
    expect(screen.queryByText(/reset token/i)).not.toBeInTheDocument();
  });

  // Reset.jsx registers the `reset` prefix (round 28): header, title, body,
  // the field `email`, the commit `commit`, the quiet note `note`.
  it("wears_the_boards_registered_nodes", () => {
    renderWithProviders(<ResetForm />);
    expect(screen.getByTestId("reset.header.back")).toHaveAccessibleName("Back");
    expect(screen.getByTestId("reset.title")).toHaveTextContent("Reset your password");
    expect(screen.getByTestId("reset.body")).toHaveTextContent("Resetting the password signs out every device.");
    expect(screen.getByTestId("reset.email.label")).toHaveTextContent("Email");
    expect(screen.getByTestId("reset.email.input")).toHaveAttribute("type", "email");
    expect(screen.getByTestId("reset.commit.action")).toHaveTextContent("Send reset link");
    expect(screen.getByTestId("reset.note")).toHaveTextContent(SIGN_IN_ONLY);
  });

  // Reset.md: "ALWAYS Send reset link stands disabled with no line above it
  // and its spoken description reads Waiting for your email GIVEN Email is
  // empty" · "WHEN the first character is typed in Email -> Send reset link
  // wakes AND its spoken description Waiting for your email goes".
  it("send_reset_link_stands_disabled_with_no_line_only_its_spoken_wait_until_the_email_holds_a_character", () => {
    renderWithProviders(<ResetForm />);
    const commit = screen.getByTestId("reset.commit.action");
    expectSpokenWaitOnly(commit, "Waiting for your email");
    fireEvent.change(screen.getByTestId("reset.email.input"), { target: { value: "a" } });
    expect(commit).toBeEnabled();
    expect(commit).not.toHaveAccessibleDescription();
    expect(screen.queryByText("Waiting for your email")).not.toBeInTheDocument();
  });

  // Reset.md: "ALWAYS the screen's ways out refuse a press, undimmed and
  // unchanged in face, from 200ms after the press of Send reset link until
  // its answer comes".
  it("the_back_arrow_refuses_a_press_from_200ms_after_send_until_the_answer", async () => {
    let answer: () => void = () => {};
    server.use(
      gqlLink.mutation("RequestPasswordReset", async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return HttpResponse.json({
          data: { requestPasswordReset: { __typename: "RequestPasswordResetPayload", ok: true } },
        });
      }),
    );
    renderWithProviders(<ResetForm />);
    const back = screen.getByTestId("reset.header.back");
    requestFor();
    expect(back).not.toHaveAttribute("aria-disabled");
    expect(await screen.findByText("Sending reset link…")).toBeInTheDocument();
    // The label and the ways out each count their own 200ms, the label first.
    await waitFor(() => expect(back).toHaveAttribute("aria-disabled", "true"));
    expect(fireEvent.click(back)).toBe(false);
    answer();
    expect(await screen.findByTestId("reset_requested")).toBeInTheDocument();
    expect(back).not.toHaveAttribute("aria-disabled");
  });

  it("the_status_line_stands_only_after_a_press_and_never_says_whether_the_email_has_an_account", async () => {
    server.use(requestOk);
    renderWithProviders(<ResetForm />);
    expect(screen.queryByTestId("reset_requested")).not.toBeInTheDocument();
    requestFor();
    expect(await screen.findByTestId("reset_requested")).toHaveTextContent(
      "If that email has an account, a reset link is on its way. The link works once and expires after 15 minutes.",
    );
  });

  it("no_answer_keeps_the_field_and_says_it_above_send_reset_link", async () => {
    server.use(gqlLink.mutation("RequestPasswordReset", () => HttpResponse.error()));
    renderWithProviders(<ResetForm />);
    requestFor();
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByTestId("reset.email.input")).toHaveValue("a@b.c");
    expect(screen.queryByTestId("reset_requested")).not.toBeInTheDocument();
  });

  // Reset.md:21 — an answered INTERNAL or fieldless BAD_INPUT is not "no answer".
  it.each(["INTERNAL", "BAD_INPUT"] as const)(
    "an_answered_%s_keeps_the_field_and_says_the_not_through_line",
    async (code) => {
      server.use(answeredFault("RequestPasswordReset", code));
      renderWithProviders(<ResetForm />);
      requestFor();
      expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through. Try again.");
      expect(screen.getByTestId("reset.email.input")).toHaveValue("a@b.c");
      expect(screen.queryByTestId("reset_requested")).not.toBeInTheDocument();
    },
  );

  it("renders a rate-limited request as a backoff — no sent-email claim, no connectivity copy", async () => {
    server.use(rateLimited("RequestPasswordReset"));
    renderWithProviders(<ResetForm />);
    requestFor();
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many tries. Wait a little, then try again.");
    expect(screen.queryByTestId("reset_requested")).not.toBeInTheDocument();
  });
});

// ResetNew.jsx / ResetNew.md
describe("the new password (ResetNew)", () => {
  beforeEach(() => {
    nav.search = "token=token-1";
  });

  it("holds the link's own secret and never asks for it; no header, the new password twice, one commitment", async () => {
    await renderNew();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Set a new password");
    expect(screen.getByText("Setting a new password signs out every device.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Back" })).not.toBeInTheDocument();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
    expect(screen.getByText("At least 12 characters.")).toBeInTheDocument();
    expect(screen.getByText(SIGN_IN_ONLY)).toBeInTheDocument();
  });

  it("routes to login after a confirmed reset — every session was revoked", async () => {
    let seen: unknown = null;
    server.use(
      gqlLink.mutation("ConfirmPasswordReset", ({ variables }) => {
        seen = variables;
        return HttpResponse.json({
          data: { confirmPasswordReset: { __typename: "ConfirmPasswordResetPayload", ok: true, userErrors: [] } },
        });
      }),
    );
    await renderNew();
    fillConfirm();
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/login"));
    expect(JSON.stringify(seen)).toContain("token-1");
  });

  it("a_short_password_answers_on_the_field_and_re_checks_live", async () => {
    await renderNew();
    fillConfirm("short");
    expect(await screen.findByText("A password is at least 12 characters.")).toBeInTheDocument();
    expect(screen.queryByText("At least 12 characters.")).not.toBeInTheDocument();
    typeIn("password", "long enough password");
    expect(screen.queryByText("A password is at least 12 characters.")).not.toBeInTheDocument();
  });

  // ResetNew.md: "ALWAYS the screen holds two password fields, New password
  // and under it Repeat password, masked alike, each with its own reveal
  // control, and one commitment" · "ALWAYS Repeat password carries no hint".
  it("holds_new_password_and_under_it_repeat_password_masked_alike_the_repeat_with_no_hint", async () => {
    await renderNew();
    const fields = screen.getAllByLabelText(/password$/i, { selector: "input" });
    expect(fields.map((field) => field.getAttribute("data-testid"))).toEqual(["reset.password.input", "reset.confirm.input"]);
    expect(screen.getByTestId("reset.confirm.label")).toHaveTextContent("Repeat password");
    expect(newInput("password")).toHaveAttribute("type", "password");
    expect(newInput("confirm")).toHaveAttribute("type", "password");
    expect(newInput("password")).toHaveAttribute("enterkeyhint", "next");
    expect(newInput("confirm")).toHaveAttribute("enterkeyhint", "go");
    expect(newInput("confirm")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.queryByTestId("reset.confirm.support")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^(Show|Hide) password$/ })).toHaveLength(2);
    fireEvent.click(screen.getByTestId("reset.confirm.reveal"));
    expect(newInput("confirm")).toHaveAttribute("type", "text");
    expect(screen.getByTestId("reset.confirm.reveal")).toHaveAccessibleName("Hide password");
    expect(newInput("password")).toHaveAttribute("type", "password");
    expect(screen.getByTestId("reset.title")).toHaveTextContent("Set a new password");
    expect(screen.getByTestId("reset.note")).toHaveTextContent(SIGN_IN_ONLY);
  });

  // ResetNew.md: "ALWAYS Set the new password stands disabled with no line
  // above it and its spoken description reads Waiting for a new password GIVEN
  // New password or Repeat password is empty" · "WHEN both password fields
  // hold a character -> Set the new password wakes AND its spoken description
  // Waiting for a new password goes".
  it("set_the_new_password_waits_with_no_line_only_its_spoken_wait_until_both_fields_hold_a_character", async () => {
    await renderNew();
    const commit = screen.getByTestId("reset.commit.action");
    expectSpokenWaitOnly(commit, "Waiting for a new password");
    typeIn("password", "x");
    expectSpokenWaitOnly(commit, "Waiting for a new password");
    typeIn("confirm", "y");
    expect(commit).toBeEnabled();
    expect(commit).not.toHaveAccessibleDescription();
    expect(screen.queryByText("Waiting for a new password")).not.toBeInTheDocument();
  });

  // ResetNew.md: "WHEN press Set the new password GIVEN Repeat password
  // differs from New password -> Repeat password's line reads The two
  // passwords don't match. AND the field takes the error state AND NEVER the
  // password changes".
  it("a_repeat_that_differs_reads_on_the_repeat_field_and_the_password_never_changes", async () => {
    const asked = vi.fn();
    server.use(
      gqlLink.mutation("ConfirmPasswordReset", () => {
        asked();
        return HttpResponse.json({
          data: { confirmPasswordReset: { __typename: "ConfirmPasswordResetPayload", ok: true, userErrors: [] } },
        });
      }),
    );
    await renderNew();
    fillConfirm("long enough password", "long enough passwrod");
    expect(await screen.findByTestId("reset.confirm.support")).toHaveTextContent(MISMATCH);
    expect(newInput("confirm")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("reset.confirm.label")).toHaveClass("text-error");
    expect(screen.getByTestId("reset.password.support")).toHaveTextContent("At least 12 characters.");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  // ResetNew.md: "WHEN typing in New password or Repeat password GIVEN
  // Repeat password carries The two passwords don't match. -> the line
  // re-checks as the text changes AND it goes once the two passwords match".
  it("the_mismatch_line_rechecks_as_either_field_changes_and_goes_once_they_match", async () => {
    await renderNew();
    fillConfirm("long enough password", "long enough");
    expect(await screen.findByTestId("reset.confirm.support")).toHaveTextContent(MISMATCH);
    typeIn("confirm", "long enough pass");
    expect(screen.getByTestId("reset.confirm.support")).toHaveTextContent(MISMATCH);
    typeIn("password", "long enough pass");
    expect(screen.queryByTestId("reset.confirm.support")).not.toBeInTheDocument();
    typeIn("confirm", "long enough pas");
    expect(screen.queryByTestId("reset.confirm.support")).not.toBeInTheDocument();
  });

  it("a_short_and_a_differing_password_each_answer_on_their_own_field", async () => {
    await renderNew();
    fillConfirm("short", "shirt");
    expect(await screen.findByTestId("reset.confirm.support")).toHaveTextContent(MISMATCH);
    expect(screen.getByTestId("reset.password.support")).toHaveTextContent("A password is at least 12 characters.");
  });

  it("typing_never_marks_a_field_before_the_press", async () => {
    await renderNew();
    typeIn("password", "short");
    typeIn("confirm", "shirt");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a_breached_password_reads_on_the_field", async () => {
    server.use(confirmRefused("WEAK_PASSWORD"));
    await renderNew();
    fillConfirm();
    expect(
      await screen.findByText("That password has turned up in a data breach — pick another one."),
    ).toBeInTheDocument();
    expect(newInput("password")).toHaveAttribute("aria-invalid", "true");
  });

  it("renders a rate-limited confirm as a backoff, not a connectivity failure", async () => {
    server.use(rateLimited("ConfirmPasswordReset"));
    await renderNew();
    fillConfirm();
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many tries. Wait a little, then try again.");
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("no_answer_keeps_the_field_and_says_it_above_the_commit", async () => {
    server.use(gqlLink.mutation("ConfirmPasswordReset", () => HttpResponse.error()));
    await renderNew();
    fillConfirm();
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't send. Try again.");
    expect(newInput("password")).toHaveValue("long enough password");
    expect(newInput("confirm")).toHaveValue("long enough password");
  });

  // ResetNew.md:45 — an answered INTERNAL or fieldless BAD_INPUT is not "no answer".
  it.each(["INTERNAL", "BAD_INPUT"] as const)(
    "an_answered_%s_keeps_the_fields_and_says_the_not_through_line",
    async (code) => {
      server.use(answeredFault("ConfirmPasswordReset", code));
      await renderNew();
      fillConfirm();
      expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through. Try again.");
      expect(newInput("password")).toHaveValue("long enough password");
      expect(newInput("confirm")).toHaveValue("long enough password");
      expect(nav.replace).not.toHaveBeenCalled();
    },
  );
});

// ResetExpired.jsx / ResetExpired.md
describe("the spent link (ResetExpired)", () => {
  beforeEach(() => {
    nav.search = "token=token-1";
  });

  it("a_link_spent_while_the_form_stood_opens_reset_expired_and_never_changes_the_password", async () => {
    server.use(confirmRefused("RESET_TOKEN_INVALID"));
    await renderNew();
    fillConfirm();
    expect(await screen.findByRole("heading", { level: 1, name: "This link doesn't work anymore" })).toBeInTheDocument();
    expect(screen.getByText("A reset link works once and expires after 15 minutes.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Back" })).not.toBeInTheDocument();
    expect(nav.replace).not.toHaveBeenCalledWith("/login");
    fireEvent.click(screen.getByRole("button", { name: "Reset your password" }));
    expect(nav.replace).toHaveBeenCalledWith("/reset");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(nav.replace).toHaveBeenCalledWith("/login");
  });

  // ResetExpired.jsx registers `title`, `body`, `again` and `onward` under
  // the `reset` prefix; ResetExpired.md: "ALWAYS Reset your password is
  // outlined and Sign in stands plain below it, both following the words".
  it("wears_the_boards_registered_nodes_the_outlined_act_above_the_plain_one", async () => {
    server.use(resetCheck(null));
    renderWithProviders(<ResetForm />);
    expect(await screen.findByTestId("reset.title")).toHaveTextContent("This link doesn't work anymore");
    expect(screen.getByTestId("reset.body")).toHaveTextContent("A reset link works once and expires after 15 minutes.");
    const again = screen.getByTestId("reset.again");
    const onward = screen.getByTestId("reset.onward");
    expect(again).toHaveTextContent("Reset your password");
    expect(onward).toHaveTextContent("Sign in");
    expect(again.compareDocumentPosition(onward) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("reset.body").compareDocumentPosition(again) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("reset_again")).not.toBeInTheDocument();
    expect(screen.queryByTestId("reset_sign_in")).not.toBeInTheDocument();
  });
});

// ResetNew.md:37 · ResetExpired.md:3 — the link is checked before the form.
describe("the link's check (ResetNew · ResetExpired)", () => {
  beforeEach(() => {
    nav.search = "token=token-1";
  });

  it("a_reset_link_already_used_or_past_its_time_opens_reset_expired_and_never_reset_new", async () => {
    let asked: unknown = null;
    server.use(
      gqlLink.query("PasswordResetLink", ({ variables }) => {
        asked = variables;
        return HttpResponse.json({ data: { passwordResetLink: null } });
      }),
    );
    renderWithProviders(<ResetForm />);
    expect(screen.queryByRole("heading", { level: 1, name: "Set a new password" })).not.toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1, name: "This link doesn't work anymore" })).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    expect(asked).toEqual({ token: "token-1" });
  });

  it("a_live_link_opens_reset_new_once_the_check_answers", async () => {
    renderWithProviders(<ResetForm />);
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    expect(await screen.findByLabelText("New password")).toBeInTheDocument();
  });

  // ResetNew.md:5-7 — nothing for the first 200ms, then Loading… at the column's head.
  it("the_check_in_flight_stands_bare_then_reads_loading_and_never_the_form", async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      gqlLink.query("PasswordResetLink", async () => {
        await held;
        return HttpResponse.json({
          data: { passwordResetLink: { __typename: "PasswordResetLinkCheck", email: LINK_EMAIL } },
        });
      }),
    );
    renderWithProviders(<ResetForm />);
    try {
      expect(screen.queryByTestId("reset.loading")).not.toBeInTheDocument();
      expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
      const loading = await screen.findByTestId("reset.loading");
      expect(loading).toHaveTextContent(/^Loading…$/);
      expect(loading).toHaveAttribute("role", "status");
      expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    } finally {
      // An unanswered check would hold the next tests' requests behind it.
      release();
    }
    expect(await screen.findByLabelText("New password")).toBeInTheDocument();
    expect(screen.queryByTestId("reset.loading")).not.toBeInTheDocument();
  });

  it("a_null_answer_shows_the_expired_state", async () => {
    server.use(resetCheck(null));
    renderWithProviders(<ResetForm />);
    expect(await screen.findByRole("heading", { level: 1, name: "This link doesn't work anymore" })).toBeInTheDocument();
    expect(document.querySelector('input[autocomplete="username"]')).toBeNull();
  });

  it("a_live_link_carries_the_account_email_in_one_hidden_username_input_before_the_password_fields", async () => {
    await renderNew();
    const hidden = document.querySelectorAll('input[autocomplete="username"]');
    expect(hidden).toHaveLength(1);
    const input = hidden[0] as HTMLInputElement;
    expect(input.value).toBe(LINK_EMAIL);
    expect(input.closest("form")).toBe(newInput("password").closest("form"));
    expect(input.compareDocumentPosition(newInput("password")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input).toHaveAttribute("hidden");
    expect(input).toHaveAttribute("tabindex", "-1");
    expect(input).toHaveAttribute("aria-hidden", "true");
    expect(newInput("password")).toHaveAttribute("autocomplete", "new-password");
    expect(newInput("confirm")).toHaveAttribute("autocomplete", "new-password");
  });

  it("the_email_never_appears_in_a_url", async () => {
    server.use(confirmRefused("WEAK_PASSWORD"));
    await renderNew();
    fillConfirm();
    await screen.findByText("That password has turned up in a data breach — pick another one.");
    const carries = (text: string | null) => (text ?? "").includes(LINK_EMAIL) || (text ?? "").includes(encodeURIComponent(LINK_EMAIL));
    expect(carries(window.location.href)).toBe(false);
    expect(carries(document.referrer)).toBe(false);
    for (const link of document.querySelectorAll("[href], form[action]")) {
      expect(carries(link.getAttribute("href") ?? link.getAttribute("action"))).toBe(false);
    }
    for (const call of nav.replace.mock.calls) expect(carries(String(call[0]))).toBe(false);
  });
});

// ResetNew.md:9-15 — a check that did not answer with the link: reset.fault
// over an outlined Retry in the form's place, NEVER the form.
describe("the link's check that did not answer (ResetNew · link chip)", () => {
  beforeEach(() => {
    nav.search = "token=token-1";
  });

  const LIMITED = "Too many tries. Wait a little, then try again.";
  const UNCHECKED = "Can't reach the server — this link can't be checked right now.";

  /** Answers each check with the next reply, counting the asks. */
  function answers(...replies: Array<() => Response>) {
    const asked: unknown[] = [];
    server.use(
      gqlLink.query("PasswordResetLink", ({ variables }) => {
        asked.push(variables);
        return replies[Math.min(asked.length, replies.length) - 1]();
      }),
    );
    return asked;
  }
  const limited = () =>
    HttpResponse.json({ errors: [{ message: "too many attempts", extensions: { code: "RATE_LIMITED" } }] });
  const internal = () => HttpResponse.json({ errors: [{ message: "boom", extensions: { code: "INTERNAL" } }] });
  const live = () =>
    HttpResponse.json({ data: { passwordResetLink: { __typename: "PasswordResetLinkCheck", email: LINK_EMAIL } } });
  const spent = () => HttpResponse.json({ data: { passwordResetLink: null } });

  async function expectFault(key: "limited" | "fault", line: string) {
    const fault = await screen.findByTestId("reset.fault");
    expect(fault).toHaveAttribute("data-testid-key", key);
    const alert = within(fault).getByRole("alert");
    expect(alert).toHaveTextContent(line);
    const retry = screen.getByTestId("reset.fault.retry");
    expect(retry).toHaveAttribute("data-testid-key", key);
    expect(retry).toHaveTextContent(/^Retry$/);
    expect(retry.className).toContain("border-outline");
    expect(alert.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // NEVER the form stands.
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "Set a new password" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("reset.commit")).not.toBeInTheDocument();
    expect(screen.queryByTestId("reset.loading")).not.toBeInTheDocument();
  }

  it("a_check_that_gets_no_answer_reads_the_links_line_over_retry_and_never_the_form", async () => {
    answers(() => HttpResponse.error());
    renderWithProviders(<ResetForm />);
    await expectFault("fault", UNCHECKED);
  });

  it("a_check_answered_with_a_fault_internal_reads_the_same_line", async () => {
    answers(internal);
    renderWithProviders(<ResetForm />);
    await expectFault("fault", UNCHECKED);
  });

  it("a_check_refused_by_its_rate_limit_reads_the_rate_limit_line_over_the_same_retry", async () => {
    answers(limited);
    renderWithProviders(<ResetForm />);
    await expectFault("limited", LIMITED);
    expect(screen.queryByText(UNCHECKED)).not.toBeInTheDocument();
  });

  it("an_answered_refusal_of_another_kind_never_opens_the_form", async () => {
    answers(() =>
      HttpResponse.json({ errors: [{ message: "no", extensions: { code: "FORBIDDEN" } }] }),
    );
    renderWithProviders(<ResetForm />);
    await expectFault("fault", UNCHECKED);
  });

  it("retry_checks_the_same_link_again_and_opens_the_form_when_it_is_live", async () => {
    const asked = answers(() => HttpResponse.error(), limited, live);
    renderWithProviders(<ResetForm />);
    await expectFault("fault", UNCHECKED);
    fireEvent.click(screen.getByTestId("reset.fault.retry"));
    await waitFor(() => expect(screen.getByTestId("reset.fault")).toHaveAttribute("data-testid-key", "limited"));
    await expectFault("limited", LIMITED);
    fireEvent.click(screen.getByTestId("reset.fault.retry"));
    expect(await screen.findByLabelText("New password")).toBeInTheDocument();
    expect(screen.queryByTestId("reset.fault")).not.toBeInTheDocument();
    expect(asked).toEqual([{ token: "token-1" }, { token: "token-1" }, { token: "token-1" }]);
  });

  it("retry_opens_reset_expired_when_the_link_is_spent", async () => {
    answers(limited, spent);
    renderWithProviders(<ResetForm />);
    await expectFault("limited", LIMITED);
    fireEvent.click(screen.getByTestId("reset.fault.retry"));
    expect(await screen.findByRole("heading", { level: 1, name: "This link doesn't work anymore" })).toBeInTheDocument();
    expect(screen.queryByTestId("reset.fault")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });
});
