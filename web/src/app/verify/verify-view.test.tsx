import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeFlow } from "@/test/registration";
import { VerifyView } from "./verify-view";

const { params } = vi.hoisted(() => ({ params: new Map<string, string>() }));
const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => ({ get: (key: string) => params.get(key) ?? null }),
  useRouter: () => ({ replace }),
}));

const server = startMswServer();

const verifyOk = gqlLink.mutation("VerifyEmail", () =>
  HttpResponse.json({
    data: { verifyEmail: { __typename: "VerifyEmailPayload", ok: true, userErrors: [] } },
  }),
);

const verifyInvalid = gqlLink.mutation("VerifyEmail", () =>
  HttpResponse.json({
    data: {
      verifyEmail: {
        __typename: "VerifyEmailPayload",
        ok: false,
        userErrors: [
          {
            __typename: "UserError",
            message: "invalid",
            code: "VERIFICATION_TOKEN_INVALID",
            field: null,
          },
        ],
      },
    },
  }),
);

describe("VerifyView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    params.clear();
    params.set("token", "token-1");
    replace.mockClear();
  });

  it("verifies the token and pokes the poll loop", async () => {
    server.use(verifyOk);
    const { flow } = fakeFlow();
    renderWithProviders(<VerifyView />, { flow });
    expect(await screen.findByTestId("verify.title")).toHaveTextContent("Email verified");
    expect(flow.ensureAdvancing).toHaveBeenCalled();
    // Verified.md: the mark, the heading and the line, and Back to CoGra — the sign-in without a session.
    expect(screen.getByTestId("verify.mark")).toBeInTheDocument();
    expect(screen.getByTestId("verify.body")).toHaveTextContent("You can go back to the app — it already knows.");
    expect(screen.getByTestId("verify.onward")).toHaveTextContent("Back to CoGra");
    expect(screen.queryByTestId("verify.fault")).not.toBeInTheDocument();
    expect(screen.queryByText(/moved a step/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Back" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to CoGra" }));
    expect(replace).toHaveBeenCalledWith("/login");
  });

  it("covers the conflated failure and offers the resend", async () => {
    server.use(
      verifyInvalid,
      gqlLink.mutation("ResendVerificationEmail", () =>
        HttpResponse.json({
          data: {
            resendVerificationEmail: { __typename: "ResendVerificationEmailPayload", ok: true },
          },
        }),
      ),
    );
    renderWithProviders(<VerifyView />);
    expect(await screen.findByTestId("verify.title")).toHaveTextContent("This link doesn't work anymore");
    expect(screen.getByTestId("verify.body")).toHaveTextContent(
      "It may have expired or already been used. If your account is still waiting on its email, the new link picks it back up.",
    );
    expect(screen.getByTestId("verify.body")).not.toHaveTextContent("Send yourself");
    // VerifyExpired.md: without a session the first press opens the field and sends nothing.
    expect(screen.queryByTestId("resend_email")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("verify.resend"));
    expect(screen.getByTestId("resend_email")).toBeInTheDocument();
    expect(screen.queryByTestId("verify_resent")).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("resend_email"), {
      target: { value: "ada@example.org" },
    });
    fireEvent.click(screen.getByTestId("verify.resend"));
    expect(await screen.findByTestId("verify_resent")).toHaveTextContent(
      "If that address has an account still waiting on its email, a fresh link is on its way.",
    );
    expect(screen.getByTestId("verify.onward")).toHaveTextContent("Sign in");
    fireEvent.click(screen.getByTestId("verify.onward"));
    expect(replace).toHaveBeenCalledWith("/login");
  });

  // A dev double-invoke re-runs the effect without a second request; the one
  // answer must still land (it stood on Verifying… for ever).
  it("the_one_answer_lands_under_strict_mode", async () => {
    server.use(verifyInvalid);
    renderWithProviders(
      <StrictMode>
        <VerifyView />
      </StrictMode>,
    );
    expect(await screen.findByTestId("verify.title")).toHaveTextContent("This link doesn't work anymore");
  });

  it("treats a missing token as a dead link", () => {
    params.delete("token");
    renderWithProviders(<VerifyView />);
    expect(screen.getByTestId("verify.title")).toBeInTheDocument();
  });

  // VerifyExpired.md, given a session: the account's own address, the feed as the way on.
  it("given_a_session_the_resend_goes_to_the_accounts_address_and_the_way_on_is_the_feed", async () => {
    let sentTo: unknown = null;
    server.use(
      verifyInvalid,
      gqlLink.query("SettingsAccount", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              handle: "noor",
              email: "noor@fieldmail.org",
              emailVerified: false,
              accountState: "APPLICANT",
              actorPubkey: null,
              passwordChangedAt: null,
              keyBackupCreatedAt: null,
              pendingEmailChange: null,
              preferences: null,
              sessions: [],
            },
          },
        }),
      ),
      gqlLink.mutation("ResendVerificationEmail", ({ variables }) => {
        sentTo = variables;
        return HttpResponse.json({
          data: { resendVerificationEmail: { __typename: "ResendVerificationEmailPayload", ok: true } },
        });
      }),
    );
    const store = createTokenStore();
    store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
    renderWithProviders(<VerifyView />, { store });
    expect(await screen.findByTestId("verify.onward")).toHaveTextContent("Go to the feed");
    fireEvent.click(screen.getByTestId("verify.resend"));
    expect(screen.queryByTestId("resend_email")).not.toBeInTheDocument();
    expect(await screen.findByTestId("verify_resent")).toHaveTextContent(
      "If your account is still waiting on its email, a fresh link is on its way to noor@fieldmail.org.",
    );
    expect(JSON.stringify(sentTo)).toContain("noor@fieldmail.org");
  });

  // VerifyExpired.md:27: no answer reaches the device.
  it("a_resend_without_an_answer_says_so_above_the_pair", async () => {
    server.use(verifyInvalid, gqlLink.mutation("ResendVerificationEmail", () => HttpResponse.error()));
    renderWithProviders(<VerifyView />);
    fireEvent.click(await screen.findByTestId("verify.resend"));
    fireEvent.change(screen.getByTestId("resend_email"), { target: { value: "a@b.c" } });
    fireEvent.click(screen.getByTestId("verify.resend"));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.queryByTestId("verify_resent")).not.toBeInTheDocument();
  });

  // VerifyExpired.md:29: the server answers INTERNAL. The screen stays, the
  // not-through line stands above Resend the link, and Resend the link stays,
  // the retry. Never the no-answer line of :27, never the sent line.
  it("verify_expired_md_29_a_resend_answered_internal_reads_the_not_through_line_above_resend_which_stays", async () => {
    let internal = true;
    server.use(
      verifyInvalid,
      gqlLink.mutation("ResendVerificationEmail", () =>
        internal
          ? HttpResponse.json({ errors: [{ message: "boom", extensions: { code: "INTERNAL" } }] })
          : HttpResponse.json({
              data: { resendVerificationEmail: { __typename: "ResendVerificationEmailPayload", ok: true } },
            }),
      ),
    );
    renderWithProviders(<VerifyView />);
    fireEvent.click(await screen.findByTestId("verify.resend"));
    fireEvent.change(screen.getByTestId("resend_email"), { target: { value: "a@b.c" } });
    fireEvent.click(screen.getByTestId("verify.resend"));
    const line = await screen.findByRole("alert");
    expect(line.textContent).toBe("That didn't go through. Try again.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByText("That didn't send. Try again.")).not.toBeInTheDocument();
    expect(screen.queryByTestId("verify_resent")).not.toBeInTheDocument();
    expect(screen.getByText("This link doesn't work anymore")).toBeInTheDocument();
    const resend = screen.getByTestId("verify.resend");
    expect(line.compareDocumentPosition(resend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(resend).toHaveTextContent("Resend the link");
    expect(resend).not.toHaveAttribute("aria-disabled");

    // Resend the link is the retry: the next answered press clears the line.
    internal = false;
    fireEvent.click(resend);
    expect(await screen.findByTestId("verify_resent")).toHaveTextContent(
      "If that address has an account still waiting on its email, a fresh link is on its way.",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // VerifyExpired.md:55: the caller's own attempt limit spent (a transport-tier
  // RATE_LIMITED) reads the limit's line above Resend the link, which stays;
  // nothing is said about the address. A later answered press clears it.
  it("a_resend_refused_by_the_attempt_limit_reads_the_limit_line_above_resend_which_stays", async () => {
    let limited = true;
    server.use(
      verifyInvalid,
      gqlLink.mutation("ResendVerificationEmail", () =>
        limited
          ? HttpResponse.json({ errors: [{ message: "too many attempts", extensions: { code: "RATE_LIMITED" } }] })
          : HttpResponse.json({
              data: { resendVerificationEmail: { __typename: "ResendVerificationEmailPayload", ok: true } },
            }),
      ),
    );
    renderWithProviders(<VerifyView />);
    fireEvent.click(await screen.findByTestId("verify.resend"));
    fireEvent.change(screen.getByTestId("resend_email"), { target: { value: "a@b.c" } });
    fireEvent.click(screen.getByTestId("verify.resend"));
    const line = await screen.findByRole("alert");
    expect(line.textContent).toBe("Limit reached for now. Try again in a little while.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByText("That didn't send. Try again.")).not.toBeInTheDocument();
    expect(screen.queryByTestId("verify_resent")).not.toBeInTheDocument();
    // The line stands above the pair; the button keeps its word and its press.
    const resend = screen.getByTestId("verify.resend");
    expect(line.compareDocumentPosition(resend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(resend).toHaveTextContent("Resend the link");
    expect(resend).not.toHaveAttribute("aria-disabled");
    expect(resend).not.toBeDisabled();
    expect(screen.getByTestId("resend_email")).toHaveValue("a@b.c");

    limited = false;
    fireEvent.click(resend);
    expect(await screen.findByTestId("verify_resent")).toHaveTextContent(
      "If that address has an account still waiting on its email, a fresh link is on its way.",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // Given a session, the press reads the account's address first where it has
  // not come yet, and that read is the press's own answer. VerifyExpired.md:29
  // WHEN press Resend the link GIVEN the server answers INTERNAL -> the screen
  // stays AND the line That didn't go through. Try again. stands above Resend
  // the link AND Resend the link stays, the retry; :27 GIVEN no answer reaches
  // the device -> That didn't send. Try again.; :55 GIVEN the server answers
  // RATE_LIMITED -> Limit reached for now. Try again in a little while.
  it.each([
    [
      "INTERNAL",
      () => HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      "That didn't go through. Try again.",
    ],
    [
      "RATE_LIMITED",
      () => HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "RATE_LIMITED" } }] }),
      "Limit reached for now. Try again in a little while.",
    ],
    ["no answer", () => HttpResponse.error(), "That didn't send. Try again."],
  ])("a press whose address read is answered %s says its line above resend and sends nothing", async (_a, reply, words) => {
    let sent = 0;
    server.use(
      verifyInvalid,
      gqlLink.query("SettingsAccount", () => reply()),
      gqlLink.mutation("ResendVerificationEmail", () => {
        sent += 1;
        return HttpResponse.json({
          data: { resendVerificationEmail: { __typename: "ResendVerificationEmailPayload", ok: true } },
        });
      }),
    );
    const store = createTokenStore();
    store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
    renderWithProviders(<VerifyView />, { store });
    expect(await screen.findByTestId("verify.onward")).toHaveTextContent("Go to the feed");
    fireEvent.click(screen.getByTestId("verify.resend"));
    const line = await screen.findByTestId("verify_resend_fault");
    expect(line.textContent).toBe(words);
    const resend = screen.getByTestId("verify.resend");
    expect(line.compareDocumentPosition(resend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(resend).toHaveTextContent("Resend the link");
    expect(resend).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByTestId("verify_resent")).not.toBeInTheDocument();
    expect(sent).toBe(0);
  });
});

// Verified.md:25-31 — the link's check answered with no link: the fault leads
// the screen over an outlined Retry, never the mark or the heading.
describe("the link's check (Verified · link chip)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    params.clear();
    params.set("token", "token-1");
  });

  const LIMITED = "Too many tries. Wait a little, then try again.";
  const UNCHECKED = "Can't reach the server — this link can't be checked right now.";

  /** Answers each VerifyEmail with the next handler's response, counting the asks. */
  function answers(...replies: Array<() => Response>) {
    const asked: unknown[] = [];
    server.use(
      gqlLink.mutation("VerifyEmail", ({ variables }) => {
        asked.push(variables);
        return replies[Math.min(asked.length, replies.length) - 1]();
      }),
    );
    return asked;
  }
  const limited = () =>
    HttpResponse.json({ errors: [{ message: "too many attempts", extensions: { code: "RATE_LIMITED" } }] });
  const internal = () => HttpResponse.json({ errors: [{ message: "boom", extensions: { code: "INTERNAL" } }] });
  const ok = () =>
    HttpResponse.json({ data: { verifyEmail: { __typename: "VerifyEmailPayload", ok: true, userErrors: [] } } });
  const refusedWith = (code: string) => () =>
    HttpResponse.json({
      data: {
        verifyEmail: {
          __typename: "VerifyEmailPayload",
          ok: false,
          userErrors: [{ __typename: "UserError", message: "refused", code, field: null }],
        },
      },
    });

  async function expectFault(key: "limited" | "fault", line: string) {
    const fault = await screen.findByTestId("verify.fault");
    expect(fault).toHaveAttribute("data-testid-key", key);
    expect(fault).toHaveTextContent(line);
    expect(within(fault).getByRole("alert")).toHaveTextContent(line);
    const retry = screen.getByTestId("verify.fault.retry");
    expect(retry).toHaveAttribute("data-testid-key", key);
    expect(retry).toHaveTextContent(/^Retry$/);
    expect(retry.className).toContain("border-outline");
    // The line stands over Retry.
    expect(within(fault).getByRole("alert").compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("verify.mark")).not.toBeInTheDocument();
    expect(screen.queryByTestId("verify.title")).not.toBeInTheDocument();
    expect(screen.queryByText("Email verified")).not.toBeInTheDocument();
  }

  it("a_check_refused_by_its_rate_limit_reads_the_rate_limit_line_over_retry_and_never_the_mark", async () => {
    answers(limited);
    renderWithProviders(<VerifyView />);
    await expectFault("limited", LIMITED);
    expect(screen.queryByText(UNCHECKED)).not.toBeInTheDocument();
  });

  it("a_check_with_no_answer_reads_the_reset_links_own_line_over_retry", async () => {
    answers(() => HttpResponse.error());
    renderWithProviders(<VerifyView />);
    await expectFault("fault", UNCHECKED);
    expect(screen.queryByText(LIMITED)).not.toBeInTheDocument();
  });

  it("a_check_answered_with_a_fault_reads_as_no_answer", async () => {
    answers(internal);
    renderWithProviders(<VerifyView />);
    await expectFault("fault", UNCHECKED);
  });

  it("retry_checks_the_same_link_again_and_the_screen_answers_as_the_check_does", async () => {
    const asked = answers(() => HttpResponse.error(), limited, ok);
    const { flow } = fakeFlow();
    renderWithProviders(<VerifyView />, { flow });
    await expectFault("fault", UNCHECKED);
    fireEvent.click(screen.getByTestId("verify.fault.retry"));
    await waitFor(() => expect(screen.getByTestId("verify.fault")).toHaveAttribute("data-testid-key", "limited"));
    await expectFault("limited", LIMITED);
    fireEvent.click(screen.getByTestId("verify.fault.retry"));
    expect(await screen.findByTestId("verify.title")).toHaveTextContent("Email verified");
    expect(screen.queryByTestId("verify.fault")).not.toBeInTheDocument();
    expect(asked).toEqual([
      { input: { verificationToken: "token-1" } },
      { input: { verificationToken: "token-1" } },
      { input: { verificationToken: "token-1" } },
    ]);
    expect(flow.ensureAdvancing).toHaveBeenCalledTimes(1);
  });

  it("a_used_or_expired_link_opens_verify_expired_never_the_fault", async () => {
    answers(refusedWith("VERIFICATION_TOKEN_INVALID"));
    renderWithProviders(<VerifyView />);
    expect(await screen.findByTestId("verify.title")).toHaveTextContent("This link doesn't work anymore");
    expect(screen.queryByTestId("verify.fault")).not.toBeInTheDocument();
  });

  it("an_answered_refusal_of_another_kind_keeps_verify_expired_never_the_fault", async () => {
    answers(refusedWith("EMAIL_IN_USE"));
    renderWithProviders(<VerifyView />);
    expect(await screen.findByTestId("verify.title")).toHaveTextContent("This link doesn't work anymore");
    expect(screen.queryByTestId("verify.fault")).not.toBeInTheDocument();
    expect(screen.queryByText("Email verified")).not.toBeInTheDocument();
  });
});
