import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";

import { createTokenStore } from "@/lib/session/token-store";
import { writeFromAnotherTab } from "@/test/another-tab";
import { setsPageVisibility } from "@/test/media-env";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { expectWrapsLongWords } from "@/test/written";
import { ChangeEmailConfirmView, resendMessage } from "./change-email-confirm-view";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const server = startMswServer();

const OLD = "sol@solferreira.art";
const NEW = "sol@ferreira.studio";

function pending(overrides: Record<string, unknown> = {}) {
  return {
    __typename: "PendingEmailChange",
    newEmail: NEW,
    requiresCode: true,
    codeConfirmed: false,
    linkConfirmed: false,
    expiresAt: "2026-10-08T12:00:00Z",
    ...overrides,
  };
}

function meWith(change: Record<string, unknown> | null) {
  return {
    __typename: "User",
    id: "u1",
    handle: "sol",
    email: OLD,
    emailVerified: true,
    accountState: "MEMBER",
    actorPubkey: "pk",
    passwordChangedAt: null,
    keyBackupCreatedAt: null,
    pendingEmailChange: change,
    preferences: null,
    sessions: [],
  };
}

function account(change: Record<string, unknown> | null = pending()) {
  return gqlLink.query("SettingsAccount", () => HttpResponse.json({ data: { me: meWith(change) } }));
}

function confirmAnswer(body: Record<string, unknown> | "offline", wait = 0) {
  return gqlLink.mutation("ConfirmEmailChange", async () => {
    if (wait > 0) await delay(wait);
    if (body === "offline") return HttpResponse.error();
    return HttpResponse.json({
      data: { confirmEmailChange: { __typename: "ConfirmEmailChangePayload", ...body } },
    });
  });
}

/** The server answered, with INTERNAL on the errors array. */
const ANSWERED_INTERNAL = { data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] };

function refused(code: string, field: string[] | null = null) {
  return confirmAnswer({ user: null, userErrors: [{ __typename: "UserError", message: "x", code, field }] });
}

function rendered() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
  return renderWithProviders(<ChangeEmailConfirmView />, { store });
}

const code = () => screen.getByTestId("changeEmail.code.input");
const typeCode = (value: string) => fireEvent.change(code(), { target: { value } });
const press = () => fireEvent.click(screen.getByTestId("changeEmail.commit.action"));

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  server.use(account());
});

describe("ChangeEmailConfirm", () => {
  it("commit_reads_confirm_the_code", async () => {
    rendered();
    expect(await screen.findByTestId("changeEmail.commit.action")).toHaveTextContent("Confirm the code");
    expect(screen.getByTestId("changeEmail.commit.action")).toHaveAccessibleDescription("Waiting for the code");
    expect(screen.getByTestId("changeEmail.title")).toHaveTextContent("Confirm the change");
    // The false "either message's code" line is gone.
    expect(document.body).not.toHaveTextContent("either message");
  });

  // ChangeEmailConfirm.jsx: both sides carry `overflowWrap: anywhere`.
  it("pair_breaks_a_long_address_inside_it", async () => {
    rendered();
    expectWrapsLongWords(await screen.findByTestId("changeEmail.pair.codeSide"));
    expectWrapsLongWords(screen.getByTestId("changeEmail.pair.linkSide"));
  });

  it("pair_names_both_addresses_still_waiting", async () => {
    rendered();
    expect(await screen.findByTestId("changeEmail.pair.label")).toHaveTextContent("Both have to land");
    expect(screen.getByTestId("changeEmail.pair.codeSide")).toHaveTextContent(`${OLD} — still waiting`);
    expect(screen.getByTestId("changeEmail.pair.linkSide")).toHaveTextContent(`${NEW} — still waiting`);
    expect(screen.getByTestId("changeEmail.code.support")).toHaveTextContent(`From the message to ${OLD}.`);
    expect(screen.getByTestId("changeEmail.cancel")).toHaveTextContent("Cancel the change");
  });

  it("code_field_is_numeric_one_time_code", async () => {
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    expect(code()).toHaveAttribute("inputmode", "numeric");
    expect(code()).toHaveAttribute("autocomplete", "one-time-code");
    expect(code()).toHaveAttribute("enterkeyhint", "go");
    expect(code()).toHaveClass("font-mono");
  });

  it("reopen_lands_on_the_owed_side: the code landed, so the field and commit go (G3)", async () => {
    server.use(account(pending({ codeConfirmed: true })));
    rendered();
    expect(await screen.findByTestId("changeEmail.pair.codeSide")).toHaveTextContent(`${OLD} — confirmed`);
    expect(screen.queryByTestId("changeEmail.code.input")).not.toBeInTheDocument();
    expect(screen.queryByTestId("changeEmail.commit.action")).not.toBeInTheDocument();
    expect(screen.getByTestId("changeEmail.pair.resend")).toBeInTheDocument();
  });

  it("code_confirmed_reads_the_interim_line_with_the_new_address (seam 115.3)", async () => {
    server.use(account(pending({ codeConfirmed: true })));
    rendered();
    const line = await screen.findByTestId("changeEmail.interim");
    expect(line.textContent).toBe(`Done on this side — now open the link at ${NEW}.`);
  });

  it("the interim line is absent while the code is still owed", async () => {
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    expect(screen.queryByTestId("changeEmail.interim")).not.toBeInTheDocument();
  });

  it("right_code_with_link_done_moves_the_address_with_snackbar", async () => {
    server.use(
      account(pending({ linkConfirmed: true })),
      confirmAnswer({ user: { __typename: "User", id: "u1", email: NEW, pendingEmailChange: null }, userErrors: [] }),
    );
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("123456");
    press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=email"));
  });

  it("a right code with the link still owed keeps the page open on the link", async () => {
    server.use(
      confirmAnswer({
        user: { __typename: "User", id: "u1", email: OLD, pendingEmailChange: pending({ codeConfirmed: true }) },
        userErrors: [],
      }),
    );
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("123456");
    press();
    await waitFor(() =>
      expect(screen.getByTestId("changeEmail.pair.codeSide")).toHaveTextContent(`${OLD} — confirmed`),
    );
    expect(screen.queryByTestId("changeEmail.code.input")).not.toBeInTheDocument();
    expect(screen.getByTestId("changeEmail.interim").textContent).toBe(
      `Done on this side — now open the link at ${NEW}.`,
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("wrong_code_reads_that_code_doesnt_check_out", async () => {
    server.use(refused("VERIFICATION_TOKEN_INVALID", ["code"]));
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("000000");
    press();
    await waitFor(() =>
      expect(screen.getByTestId("changeEmail.code.support")).toHaveTextContent("That code doesn't check out."),
    );
  });

  it("disabled_code_line_stands_until_a_fresh_code_is_sent", async () => {
    server.use(
      refused("EMAIL_CHANGE_CODE_DISABLED", ["code"]),
      gqlLink.mutation("ResendEmailChange", () =>
        HttpResponse.json({
          data: {
            resendEmailChange: {
              __typename: "ResendEmailChangePayload",
              pendingEmailChange: pending(),
              userErrors: [],
            },
          },
        }),
      ),
    );
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("000000");
    press();
    const line =
      "Too many tries — for safety we have disabled your current code. Resend sends a fresh one.";
    await waitFor(() => expect(screen.getByTestId("changeEmail.code.support")).toHaveTextContent(line));
    typeCode("111111");
    expect(screen.getByTestId("changeEmail.code.support")).toHaveTextContent(line);
    fireEvent.click(screen.getByTestId("changeEmail.pair.resend"));
    await waitFor(() =>
      expect(screen.getByTestId("changeEmail.code.support")).toHaveTextContent(`From the message to ${OLD}.`),
    );
  });

  it("ran_out_fault_line_above_the_commit", async () => {
    server.use(refused("EMAIL_CHANGE_EXPIRED"));
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("123456");
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(
      "This change ran out before both sides landed. Your email stays as it is — start again from settings.",
    );
  });

  it("taken_fault_line_and_retry_applies_when_freed", async () => {
    let tries = 0;
    server.use(
      gqlLink.mutation("ConfirmEmailChange", () => {
        tries += 1;
        return HttpResponse.json({
          data: {
            confirmEmailChange:
              tries === 1
                ? {
                    __typename: "ConfirmEmailChangePayload",
                    user: { __typename: "User", id: "u1", email: OLD, pendingEmailChange: pending({ linkConfirmed: true }) },
                    userErrors: [{ __typename: "UserError", message: "x", code: "EMAIL_IN_USE", field: null }],
                  }
                : {
                    __typename: "ConfirmEmailChangePayload",
                    user: { __typename: "User", id: "u1", email: NEW, pendingEmailChange: null },
                    userErrors: [],
                  },
          },
        });
      }),
    );
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("123456");
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(
      "That address now belongs to another account.",
    );
    press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=email"));
  });

  it("confirming_the_code_label_after_200ms", async () => {
    server.use(
      confirmAnswer(
        { user: { __typename: "User", id: "u1", email: NEW, pendingEmailChange: null }, userErrors: [] },
        400,
      ),
    );
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("123456");
    press();
    await waitFor(() =>
      expect(screen.getByTestId("changeEmail.commit.action")).toHaveTextContent("Confirming the code…"),
    );
    // The delayed confirm must land inside THIS test: left in flight, its
    // `push` fires during whichever test runs next (CI caught it in
    // cancel_offline_keeps_the_change).
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=email"));
  });

  it("confirm_ip_rate_limited_line", async () => {
    server.use(
      gqlLink.mutation("ConfirmEmailChange", () =>
        HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "RATE_LIMITED" } }] }),
      ),
    );
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("123456");
    press();
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(
      "Too many tries. Wait a little, then try again.",
    );
  });

  it("resend_both_waiting_snackbar", async () => {
    server.use(
      gqlLink.mutation("ResendEmailChange", () =>
        HttpResponse.json({
          data: {
            resendEmailChange: { __typename: "ResendEmailChangePayload", pendingEmailChange: pending(), userErrors: [] },
          },
        }),
      ),
    );
    rendered();
    fireEvent.click(await screen.findByTestId("changeEmail.pair.resend"));
    expect(await screen.findByTestId("change-email-snackbar")).toHaveTextContent("Sent again — check both inboxes.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("resend_link_confirmed_mails_only_the_code and resend_code_confirmed_mails_only_the_link", () => {
    expect(resendMessage(OLD, pending({ linkConfirmed: true }) as never)).toBe(
      `Sent again — the code is on its way to ${OLD}.`,
    );
    expect(resendMessage(OLD, pending({ codeConfirmed: true }) as never)).toBe(
      `Sent again — the link is on its way to ${NEW}.`,
    );
  });

  it("resend_rate_limit_spent_line_and_no_snackbar", async () => {
    server.use(
      gqlLink.mutation("ResendEmailChange", () =>
        HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "RATE_LIMITED" } }] }),
      ),
    );
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("123456");
    fireEvent.click(screen.getByTestId("changeEmail.pair.resend"));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(
      NOT_A_RETRY_LIMIT_LINE,
    );
    expect(screen.getByTestId("change-email-snackbar-region")).toBeEmptyDOMElement();
  });

  // ChangeEmailConfirm.md:50 (round 87) — offline, the line stands above
  // Confirm the code; never a snackbar, never Sent again.
  it("resend_offline_stands_the_line_above_confirm", async () => {
    server.use(gqlLink.mutation("ResendEmailChange", () => HttpResponse.error()));
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    fireEvent.click(screen.getByTestId("changeEmail.pair.resend"));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByTestId("change-email-snackbar-region")).toBeEmptyDOMElement();
  });

  // NetworkError.md:5, :79: an answered refusal never reads as no answer, and
  // a page with a place for a line never says a failure on its snackbar.
  it.each(["INTERNAL", "FORBIDDEN"])("a_resend_answered_%s_stands_the_answered_line_above_confirm", async (code) => {
    server.use(
      gqlLink.mutation("ResendEmailChange", () =>
        HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code } }] }),
      ),
    );
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    fireEvent.click(screen.getByTestId("changeEmail.pair.resend"));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(/^That didn't go through\. Try again\.$/);
    expect(screen.getByTestId("change-email-snackbar-region")).toBeEmptyDOMElement();
  });

  it("a resend with nothing pending reroutes by the settings row", async () => {
    server.use(
      gqlLink.mutation("ResendEmailChange", () =>
        HttpResponse.json({
          data: {
            resendEmailChange: {
              __typename: "ResendEmailChangePayload",
              pendingEmailChange: null,
              userErrors: [{ __typename: "UserError", message: "x", code: "NOT_FOUND", field: null }],
            },
          },
        }),
      ),
    );
    rendered();
    fireEvent.click(await screen.findByTestId("changeEmail.pair.resend"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
  });

  it("cancel_returns_with_change_canceled_snackbar", async () => {
    server.use(
      gqlLink.mutation("CancelEmailChange", () =>
        HttpResponse.json({
          data: {
            cancelEmailChange: {
              __typename: "CancelEmailChangePayload",
              user: { __typename: "User", id: "u1", email: OLD, pendingEmailChange: null },
              userErrors: [],
            },
          },
        }),
      ),
    );
    rendered();
    fireEvent.click(await screen.findByTestId("changeEmail.cancel"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=canceled"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  // ChangeEmailConfirm.md:54 (jakob 2026-12-15): offline, the line That didn't
  // send. Try again. stands above Confirm the code, where Resend's offline line
  // stands, AND the change still stands AND NEVER the snackbar answers.
  it("cancel_offline_keeps_the_change_with_the_line_above_confirm", async () => {
    server.use(gqlLink.mutation("CancelEmailChange", () => HttpResponse.error()));
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    fireEvent.click(screen.getByTestId("changeEmail.cancel"));
    const line = await screen.findByTestId("commit-fault");
    expect(line).toHaveTextContent(/^That didn't send\. Try again\.$/);
    expect(
      line.compareDocumentPosition(screen.getByTestId("changeEmail.commit.action")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId("change-email-snackbar-region")).toBeEmptyDOMElement();
    expect(screen.getByTestId("changeEmail.cancel")).toHaveTextContent("Cancel the change");
    expect(push).not.toHaveBeenCalled();
  });

  // ChangeEmailConfirm.md:60, :62 (jakob 2026-12-16, point 8): a server
  // refusal stands as the line above Confirm the code, never the snackbar;
  // any other refusal reads the house line, `Try again.` included (:58,
  // jakob 2026-12-16, point 22).
  it.each([
    ["RATE_LIMITED", /^Limit reached for now\. Try again in a little while\.$/],
    ["NOT_FOUND", /^That didn't go through\. Try again\.$/],
    ["INTERNAL", /^That didn't go through\. Try again\.$/],
  ])("change_email_confirm_md_56_58_cancel_refused_with_%s_reads_its_line_above_confirm", async (code, words) => {
    server.use(
      gqlLink.mutation("CancelEmailChange", () =>
        HttpResponse.json({
          data: {
            cancelEmailChange: {
              __typename: "CancelEmailChangePayload",
              user: null,
              userErrors: [{ __typename: "UserError", code, field: null, message: "no" }],
            },
          },
        }),
      ),
    );
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    fireEvent.click(screen.getByTestId("changeEmail.cancel"));
    const line = await screen.findByTestId("commit-fault");
    expect(line).toHaveTextContent(words);
    expect(
      line.compareDocumentPosition(screen.getByTestId("changeEmail.commit.action")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId("change-email-snackbar-region")).toBeEmptyDOMElement();
    expect(push).not.toHaveBeenCalled();
  });

  // ChangeEmailConfirm.md:36: the server ANSWERED INTERNAL, which rides the
  // errors array; never the no-answer line (NetworkError.md:37).
  it("change_email_confirm_md_36_an_answered_internal_reads_the_not_through_line_and_keeps_the_code", async () => {
    server.use(gqlLink.mutation("ConfirmEmailChange", () => HttpResponse.json(ANSWERED_INTERNAL)));
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("123456");
    press();
    const line = await screen.findByText(/^That didn't (go through|send)\. Try again\.$/);
    expect(line).toHaveTextContent(/^That didn't go through\. Try again\.$/);
    expect(
      line.compareDocumentPosition(screen.getByTestId("changeEmail.commit.action")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(code()).toHaveValue("123456");
    expect(screen.getByTestId("changeEmail.commit.action")).toHaveTextContent("Confirm the code");
    expect(push).not.toHaveBeenCalled();
  });

  // ChangeEmailConfirm.md:34, the other half of the same split.
  it("change_email_confirm_md_34_no_answer_reads_the_no_answer_line_and_keeps_the_code", async () => {
    server.use(confirmAnswer("offline"));
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    typeCode("123456");
    press();
    expect(await screen.findByText(/^That didn't send\. Try again\.$/)).toBeInTheDocument();
    expect(code()).toHaveValue("123456");
  });

  // ChangeEmailConfirm.md:58, "any other answer": INTERNAL on the errors array.
  it("change_email_confirm_md_58_cancel_answered_internal_reads_the_not_through_line", async () => {
    server.use(gqlLink.mutation("CancelEmailChange", () => HttpResponse.json(ANSWERED_INTERNAL)));
    rendered();
    await screen.findByTestId("changeEmail.code.input");
    fireEvent.click(screen.getByTestId("changeEmail.cancel"));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(/^That didn't go through\. Try again\.$/);
    expect(screen.getByTestId("change-email-snackbar-region")).toBeEmptyDOMElement();
    expect(push).not.toHaveBeenCalled();
  });

  it("back_keeps_the_change_live", async () => {
    rendered();
    expect(await screen.findByTestId("changeEmail.header.back")).toHaveAttribute("href", "/settings");
  });

  it("opens settings when nothing is pending any more", async () => {
    server.use(account(null));
    rendered();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
  });

  // THE PAGE RE-READS ON EVERY RETURN (jakob's hand test 2026-10-09): the
  // link's side lands in another tab or app, so coming back is when the
  // change may have moved. A return is the page going hidden, then visible.
  describe("coming back", () => {
    const awayAndBack = () => {
      act(() => setsPageVisibility("hidden"));
      act(() => setsPageVisibility("visible"));
    };

    it("reads each side as it stands when the reader returns", async () => {
      rendered();
      expect(await screen.findByTestId("changeEmail.pair.linkSide")).toHaveTextContent(`${NEW} — still waiting`);
      server.use(account(pending({ linkConfirmed: true })));
      awayAndBack();
      await waitFor(() =>
        expect(screen.getByTestId("changeEmail.pair.linkSide")).toHaveTextContent(`${NEW} — confirmed`),
      );
      // The code is still owed here, so its field stays.
      expect(screen.getByTestId("changeEmail.code.input")).toBeInTheDocument();
    });

    it("routes to settings when the change finished while the reader was away", async () => {
      server.use(account(pending({ codeConfirmed: true })));
      rendered();
      await screen.findByTestId("changeEmail.pair.codeSide");
      // Applied (or ran out, or called off): nothing pending any more.
      server.use(account(null));
      awayAndBack();
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
      // A return that finds the change applied is silent (seam 132): no
      // `?done=` notice for settings, no snackbar here — the Email row speaks.
      expect(replace).toHaveBeenCalledTimes(1);
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByTestId("change-email-snackbar-region")).toBeEmptyDOMElement();
    });

    it("reads nothing while hidden, and once more on the return", async () => {
      let reads = 0;
      server.use(
        gqlLink.query("SettingsAccount", () => {
          reads += 1;
          return HttpResponse.json({ data: { me: meWith(pending()) } });
        }),
      );
      rendered();
      await screen.findByTestId("changeEmail.pair.linkSide");
      expect(reads).toBe(1);
      act(() => setsPageVisibility("hidden"));
      await delay(20);
      expect(reads).toBe(1);
      act(() => setsPageVisibility("visible"));
      await waitFor(() => expect(reads).toBe(2));
    });

    it("leaves a confirm in flight to answer for itself", async () => {
      server.use(
        account(pending({ linkConfirmed: true })),
        confirmAnswer({ user: { __typename: "User", id: "u1", email: NEW, pendingEmailChange: null }, userErrors: [] }, 150),
      );
      rendered();
      await screen.findByTestId("changeEmail.code.input");
      typeCode("123456");
      press();
      // The change has applied server-side by now; a return mid-confirm must
      // not route to settings ahead of the confirm's own `Email changed`.
      server.use(account(null));
      awayAndBack();
      await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=email"));
      expect(replace).not.toHaveBeenCalled();
    });
  });
});

// SignOutConfirm.md:39, :41, :73-81: an act belongs to the account that pressed
// it. Another tab signs a second account in while a sending is out.
describe("a sending on the change in flight belongs to the account that pressed", () => {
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

  const SENDINGS = [
    {
      name: "confirm",
      operation: "ConfirmEmailChange",
      data: {
        confirmEmailChange: {
          __typename: "ConfirmEmailChangePayload",
          user: { __typename: "User", id: "u1", email: NEW, pendingEmailChange: null },
          userErrors: [],
        },
      },
      send: () => {
        typeCode("123456");
        press();
      },
    },
    {
      name: "resend",
      operation: "ResendEmailChange",
      data: {
        resendEmailChange: {
          __typename: "ResendEmailChangePayload",
          pendingEmailChange: pending({ linkConfirmed: true }),
          userErrors: [],
        },
      },
      send: () => fireEvent.click(screen.getByTestId("changeEmail.pair.resend")),
    },
    {
      name: "cancel",
      operation: "CancelEmailChange",
      data: {
        cancelEmailChange: {
          __typename: "CancelEmailChangePayload",
          user: { __typename: "User", id: "u1", email: OLD, pendingEmailChange: null },
          userErrors: [],
        },
      },
      send: () => fireEvent.click(screen.getByTestId("changeEmail.cancel")),
    },
  ];

  /** Sends once; B signs in while it is out, and `refuse` turns its token down. */
  async function pressedAsBSignsIn({ operation, data, send }: (typeof SENDINGS)[number], refuse: boolean) {
    const sent = { count: 0 };
    server.use(
      refreshes(),
      gqlLink.mutation(operation, () => {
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
        return HttpResponse.json<Answer>({ data });
      }),
    );
    const store = createTokenStore();
    store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
    renderWithProviders(<ChangeEmailConfirmView />, { store });
    await screen.findByTestId("changeEmail.code.input");
    send();
    await waitFor(() => expect(sent.count).toBeGreaterThan(0));
    await settle();
    expect(store.activeAccountId()).toBe(B);
    return sent;
  }

  it.each(SENDINGS)("$name: a refused token is never asked again as the next account", async (sending) => {
    const sent = await pressedAsBSignsIn(sending, true);
    expect(sent.count).toBe(1);
    expect(screen.queryByTestId("commit-fault")).not.toBeInTheDocument();
    expect(screen.getByTestId("change-email-snackbar-region")).toBeEmptyDOMElement();
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it.each(SENDINGS)("$name: a success arriving under the next account is neither said nor acted on", async (sending) => {
    await pressedAsBSignsIn(sending, false);
    expect(screen.getByTestId("change-email-snackbar-region")).toBeEmptyDOMElement();
    expect(screen.getByTestId("changeEmail.pair.linkSide")).toHaveTextContent(`${NEW} — still waiting`);
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
