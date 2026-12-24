import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { createTokenStore } from "@/lib/session/token-store";
import { dateline } from "@/lib/ui/timestamp";
import { byNode } from "@/test/data-node";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { DeleteAccountConfirmedView } from "./delete-account-confirmed-view";

const push = vi.fn();
const replace = vi.fn();
let search = new URLSearchParams("token=tok-1");
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => search,
  usePathname: () => "/delete-account",
}));

const server = startMswServer();

const SEVEN_DAYS = new Date(Date.now() + 7 * 86_400_000).toISOString();

function confirmed(includesContent: boolean, scheduledFor = SEVEN_DAYS) {
  return {
    data: {
      confirmAccountDeletion: {
        __typename: "AccountDeletionPayload",
        accountDeletion: { __typename: "AccountDeletion", scheduledFor, includesContent },
        userErrors: [],
      },
    },
  };
}

function standing() {
  return gqlLink.query("AccountDeletion", () =>
    HttpResponse.json({ data: { me: { __typename: "User", id: "u1", accountFreeze: null, deletionPath: "BY_LINK", accountDeletion: null } } }),
  );
}

function renderLanding({ signedIn = false } = {}) {
  const store = createTokenStore();
  if (signedIn) store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return renderWithProviders(
    <AccountDeletionProvider>
      <DeleteAccountConfirmedView />
    </AccountDeletionProvider>,
    { store },
  );
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
  replace.mockReset();
  search = new URLSearchParams("token=tok-1");
  server.use(standing());
});

describe("DeleteAccountConfirmed", () => {
  it("opening_the_link_confirms_without_a_session_and_states_the_deadline", async () => {
    const inputs: unknown[] = [];
    server.use(
      gqlLink.mutation("ConfirmAccountDeletion", ({ variables }) => {
        inputs.push(variables.input);
        return HttpResponse.json(confirmed(false));
      }),
    );
    renderLanding();
    expect(await screen.findByTestId("deleteAccount.title")).toHaveTextContent(/^Your account is deleted in 7 days$/);
    expect(screen.getByTestId("deleteAccount.body")).toHaveTextContent(
      `That's ${dateline(SEVEN_DAYS)}. Until then nothing changes, and you can cancel from any device.`,
    );
    expect(inputs).toEqual([{ deletionToken: "tok-1" }]);
    // No back arrow on a mail link's landing (`:11`).
    expect(screen.queryByRole("link", { name: /back/i })).not.toBeInTheDocument();
  });

  it("signed_out_says_the_link_was_the_proof_and_offers_sign_in", async () => {
    server.use(gqlLink.mutation("ConfirmAccountDeletion", () => HttpResponse.json(confirmed(false))));
    renderLanding();
    expect(await screen.findByTestId("delete-account-signed-out")).toHaveTextContent(
      "You're not signed in here, and you don't need to be — the link was the proof.",
    );
    expect(screen.getByTestId("deleteAccount.onward")).toHaveTextContent("Sign in");
    expect(screen.getByTestId("deleteAccount.onward")).toHaveAttribute("href", "/login");
  });

  it("signed_in_goes_to_the_feed", async () => {
    server.use(gqlLink.mutation("ConfirmAccountDeletion", () => HttpResponse.json(confirmed(false))));
    renderLanding({ signedIn: true });
    const onward = await screen.findByTestId("deleteAccount.onward");
    expect(onward).toHaveTextContent("Go to the feed");
    expect(screen.queryByTestId("delete-account-signed-out")).not.toBeInTheDocument();
    fireEvent.click(onward);
    expect(push).toHaveBeenCalledWith("/feed");
  });

  it("with_the_sweep_already_in_the_heading_is_the_longer_sentence_and_nothing_is_offered", async () => {
    server.use(gqlLink.mutation("ConfirmAccountDeletion", () => HttpResponse.json(confirmed(true))));
    renderLanding();
    expect(await screen.findByTestId("deleteAccount.title")).toHaveTextContent(
      "Your account and everything you posted are deleted in 7 days",
    );
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByTestId("deleteAccount.add")).not.toBeInTheDocument();
  });

  it("a_reopened_link_counts_the_days_left", async () => {
    const later = new Date(Date.now() + 3 * 86_400_000).toISOString();
    server.use(gqlLink.mutation("ConfirmAccountDeletion", () => HttpResponse.json(confirmed(false, later))));
    renderLanding();
    expect(await screen.findByTestId("deleteAccount.title")).toHaveTextContent("Your account is deleted in 3 days");
  });

  it("adding_the_sweep_joins_it_takes_the_longer_heading_and_says_so", async () => {
    const inputs: unknown[] = [];
    server.use(
      gqlLink.mutation("ConfirmAccountDeletion", ({ variables }) => {
        inputs.push(variables.input);
        return HttpResponse.json(confirmed(inputs.length > 1));
      }),
    );
    renderLanding();
    const box = await screen.findByRole("checkbox", { name: "Also remove what I posted" });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByTestId("deleteAccount.add"));
    expect(await screen.findByTestId("delete-account-snackbar")).toHaveTextContent("Added — what you posted goes too.");
    expect(screen.getByTestId("deleteAccount.title")).toHaveTextContent(
      "Your account and everything you posted are deleted in 7 days",
    );
    expect(screen.queryByTestId("deleteAccount.add")).not.toBeInTheDocument();
    expect(inputs[1]).toEqual({ deletionToken: "tok-1", includeContent: true });
  });

  it("adding_unticked_leaves_the_deletion_account_only", async () => {
    const inputs: unknown[] = [];
    server.use(
      gqlLink.mutation("ConfirmAccountDeletion", ({ variables }) => {
        inputs.push(variables.input);
        return HttpResponse.json(confirmed(false));
      }),
    );
    renderLanding();
    fireEvent.click(await screen.findByTestId("deleteAccount.add"));
    await waitFor(() => expect(inputs).toHaveLength(2));
    expect(inputs[1]).toEqual({ deletionToken: "tok-1" });
    expect(screen.getByTestId("deleteAccount.title")).toHaveTextContent(/^Your account is deleted in 7 days$/);
    expect(screen.queryByTestId("delete-account-snackbar")).not.toBeInTheDocument();
  });

  it("adding_reads_late_after_200ms", async () => {
    let calls = 0;
    server.use(
      gqlLink.mutation("ConfirmAccountDeletion", async () => {
        calls += 1;
        if (calls > 1) await delay(600);
        return HttpResponse.json(confirmed(calls > 1));
      }),
    );
    renderLanding();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Also remove what I posted" }));
    const add = screen.getByTestId("deleteAccount.add");
    fireEvent.click(add);
    await waitFor(() => expect(add).toHaveTextContent("Adding it to the deletion…"), { timeout: 500 });
  });

  it("adding_with_no_answer_keeps_the_tick_and_says_so", async () => {
    let calls = 0;
    server.use(
      gqlLink.mutation("ConfirmAccountDeletion", () => {
        calls += 1;
        return calls > 1 ? HttpResponse.error() : HttpResponse.json(confirmed(false));
      }),
    );
    renderLanding();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Also remove what I posted" }));
    fireEvent.click(screen.getByTestId("deleteAccount.add"));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByRole("checkbox", { name: "Also remove what I posted" })).toBeChecked();
    expect(screen.getByTestId("deleteAccount.add")).toHaveTextContent("Add it to the deletion");
  });

  // DeleteAccountConfirmed.md:43 WHEN press Add it to the deletion GIVEN the
  // server answers INTERNAL -> the box keeps its tick AND the line That didn't
  // go through. Try again. stands above Add it to the deletion AND Add it to
  // the deletion stays, the retry AND NEVER the sweep joins the deletion.
  // The other answers of the same press read as they did: the rate limit's own
  // line, the not-through line for a refusal, the no-answer line (:41) where none
  // reached the device.
  const topLevel = (code: string) => () =>
    HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code } }] });
  const payloadRefusal = (code: string) => () =>
    HttpResponse.json({
      data: {
        confirmAccountDeletion: {
          __typename: "AccountDeletionPayload",
          accountDeletion: null,
          userErrors: [{ __typename: "UserError", message: "x", code, field: null }],
        },
      },
    });
  it.each([
    ["INTERNAL as a top-level error", topLevel("INTERNAL"), "That didn't go through. Try again."],
    ["INTERNAL as a payload refusal", payloadRefusal("INTERNAL"), "That didn't go through. Try again."],
    ["FORBIDDEN", topLevel("FORBIDDEN"), "That didn't go through. Try again."],
    ["RATE_LIMITED", topLevel("RATE_LIMITED"), "Too many tries. Wait a little, then try again."],
    ["no answer", () => HttpResponse.error(), "That didn't send. Try again."],
  ])("adding answered %s keeps the tick and says its line above the add", async (_answer, reply, words) => {
    let calls = 0;
    let down = true;
    server.use(
      gqlLink.mutation("ConfirmAccountDeletion", () => {
        calls += 1;
        if (calls === 1) return HttpResponse.json(confirmed(false));
        return down ? reply() : HttpResponse.json(confirmed(true));
      }),
    );
    renderLanding();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Also remove what I posted" }));
    fireEvent.click(screen.getByTestId("deleteAccount.add"));
    const line = await screen.findByTestId("commit-fault");
    expect(line.textContent).toBe(words);
    expect(screen.getByRole("checkbox", { name: "Also remove what I posted" })).toBeChecked();
    const add = screen.getByTestId("deleteAccount.add");
    expect(add).toHaveTextContent(/^Add it to the deletion$/);
    expect(line.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("deleteAccount.title")).toHaveTextContent(/^Your account is deleted in 7 days$/);
    expect(screen.queryByTestId("delete-account-snackbar")).not.toBeInTheDocument();

    down = false;
    fireEvent.click(add);
    expect(await screen.findByTestId("delete-account-snackbar")).toHaveTextContent("Added — what you posted goes too.");
    expect(screen.queryByTestId("commit-fault")).not.toBeInTheDocument();
  });

  function deadLink() {
    return gqlLink.mutation("ConfirmAccountDeletion", () =>
      HttpResponse.json({
        data: {
          confirmAccountDeletion: {
            __typename: "AccountDeletionPayload",
            accountDeletion: null,
            userErrors: [
              { __typename: "UserError", message: "dead", code: "DELETION_TOKEN_INVALID", field: ["deletionToken"] },
            ],
          },
        },
      }),
    );
  }

  const DEAD_BODY =
    "It may have been used already, or a newer request replaced it. If you still mean to delete your account, ask again from settings.";

  it("a_dead_link_signed_out_lands_on_the_one_dead_landing_with_sign_in", async () => {
    server.use(deadLink());
    renderLanding();
    // DeleteLinkExpired.md:5-15 — one landing, never saying which happened.
    expect(await screen.findByTestId("deleteAccount.title")).toHaveTextContent("This link doesn't work anymore");
    expect(screen.getByTestId("deleteAccount.body")).toHaveTextContent(DEAD_BODY);
    const onward = screen.getByTestId("deleteAccount.onward");
    expect(onward).toHaveTextContent("Sign in");
    expect(onward).toHaveAttribute("href", "/login");
    // No mark, no arrow, no Resend, no address (`:9`, `:11`).
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("main")).not.toHaveTextContent(/@|expire|Resend/);
  });

  it("a_dead_link_signed_in_goes_back_to_settings", async () => {
    server.use(deadLink());
    renderLanding({ signedIn: true });
    expect(await screen.findByTestId("deleteAccount.title")).toHaveTextContent("This link doesn't work anymore");
    const onward = await screen.findByTestId("deleteAccount.onward");
    expect(onward).toHaveTextContent("Back to settings");
    expect(onward).toHaveAttribute("href", "/settings");
  });

  it("a_link_with_no_token_is_the_same_dead_landing_and_confirms_nothing", async () => {
    search = new URLSearchParams("");
    let answered = false;
    server.use(
      gqlLink.mutation("ConfirmAccountDeletion", () => {
        answered = true;
        return HttpResponse.json(confirmed(false));
      }),
    );
    renderLanding();
    expect(await screen.findByTestId("deleteAccount.title")).toHaveTextContent("This link doesn't work anymore");
    expect(answered).toBe(false);
  });

  it("no_answer_says_so_and_tries_the_same_link_again", async () => {
    let calls = 0;
    server.use(
      gqlLink.mutation("ConfirmAccountDeletion", () => {
        calls += 1;
        return calls === 1 ? HttpResponse.error() : HttpResponse.json(confirmed(false));
      }),
    );
    renderLanding();
    // DeleteAccountConfirmed.md:11 — the house fault's noun form over Try again,
    // the answer chip's `fault` face.
    const fault = await screen.findByTestId(byNode("deleteAccount.fault", "fault"));
    expect(within(fault).getByTestId("delete-account-unreachable")).toHaveTextContent(
      "Can't reach the server — the deletion can't be confirmed right now.",
    );
    const retry = within(fault).getByTestId(byNode("deleteAccount.fault.retry", "fault"));
    expect(retry).toHaveTextContent(/^Try again$/);
    // OUTLINED, sized to its word and leading the column (round 27).
    expect(retry.className).toContain("border-outline");
    expect(retry.className).toContain("self-start");
    expect(fault.className).toContain("gap-3");
    fireEvent.click(retry);
    expect(await screen.findByTestId("deleteAccount.title")).toHaveTextContent("Your account is deleted in 7 days");
  });

  // DeleteAccountConfirmed.md (jakob 2026-12-04, question 22; copy-voice):
  // the link's check is a read, so an INTERNAL answer reads the same no-answer
  // line over the same Try again, and nothing is confirmed.
  it.each([
    [
      "a top-level error",
      { data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] },
    ],
    [
      "a payload refusal",
      {
        data: {
          confirmAccountDeletion: {
            __typename: "AccountDeletionPayload",
            accountDeletion: null,
            userErrors: [{ __typename: "UserError", message: "x", code: "INTERNAL", field: null }],
          },
        },
      },
    ],
  ])("an INTERNAL answer as %s reads the no-answer line over Try again", async (_shape, answer) => {
    let calls = 0;
    server.use(
      gqlLink.mutation("ConfirmAccountDeletion", () => {
        calls += 1;
        return calls === 1 ? HttpResponse.json(answer) : HttpResponse.json(confirmed(false));
      }),
    );
    renderLanding();
    const fault = await screen.findByTestId(byNode("deleteAccount.fault", "fault"));
    expect(within(fault).getByTestId("delete-account-unreachable")).toHaveTextContent(
      "Can't reach the server — the deletion can't be confirmed right now.",
    );
    expect(screen.queryByTestId("deleteAccount.title")).not.toBeInTheDocument();
    expect(screen.getByRole("main")).not.toHaveTextContent("That didn't go through.");
    const retry = within(fault).getByTestId(byNode("deleteAccount.fault.retry", "fault"));
    expect(retry).toHaveTextContent(/^Try again$/);
    fireEvent.click(retry);
    expect(await screen.findByTestId("deleteAccount.title")).toHaveTextContent("Your account is deleted in 7 days");
    expect(calls).toBe(2);
  });

  it(":13 a confirm refused by its rate limit says so over the same outlined Try again", async () => {
    let calls = 0;
    server.use(
      gqlLink.mutation("ConfirmAccountDeletion", () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "RATE_LIMITED" } }] })
          : HttpResponse.json(confirmed(false));
      }),
    );
    renderLanding();
    const fault = await screen.findByTestId(byNode("deleteAccount.fault", "limited"));
    expect(fault).toHaveTextContent("Too many tries. Wait a little, then try again.");
    const retry = within(fault).getByTestId(byNode("deleteAccount.fault.retry", "limited"));
    expect(retry).toHaveTextContent(/^Try again$/);
    expect(retry.className).toContain("border-outline");
    // :15 — the same link checked again; the landing answers as the check does.
    fireEvent.click(retry);
    expect(await screen.findByTestId("deleteAccount.title")).toHaveTextContent("Your account is deleted in 7 days");
    expect(calls).toBe(2);
  });
});
