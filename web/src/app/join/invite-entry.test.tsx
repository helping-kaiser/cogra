import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { followed } from "@/test/mock-link";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { InviteEntry } from "./invite-entry";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));
vi.mock("next/link", () => import("@/test/mock-link"));

const server = startMswServer();

const ID = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const NOT_A_LINK = "That doesn't look like an invite link.";
const DOOR = "Enter your invite";
const INVALID = "This invite can't be used anymore";

const field = () => screen.getByTestId("inviteEntry.link.input");
const commit = () => screen.getByTestId("inviteEntry.commit.action");
const heading = () => screen.getByRole("heading", { level: 1 });
const paste = (value: string) => fireEvent.change(field(), { target: { value } });

/** The link's check answers: usable, not usable, or an id that names no link. */
const checkAnswers = (usable: boolean | null, wait: Promise<void> = Promise.resolve()) =>
  server.use(
    gqlLink.query("InviteLinkCheck", async () => {
      await wait;
      return HttpResponse.json({
        data: {
          inviteLinkCheck:
            usable === null
              ? null
              : {
                  __typename: "InviteLinkCheck",
                  usable,
                  inviterHandle: "grace",
                  inviter: null,
                  expiresAt: "2026-08-08T00:00:00Z",
                },
        },
      });
    }),
  );

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockClear();
  followed.length = 0;
});
afterEach(historyUnknown);

describe("InviteEntry", () => {
  it.each([
    ["a pasted link", `https://cogra.example/join/${ID}`],
    ["a bare invite id pasted in its place", ID],
  ])("opens Join with %s once the link checks out", async (_what, value) => {
    checkAnswers(true);
    renderWithProviders(<InviteEntry />);
    paste(value);
    fireEvent.click(commit());
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/join/${ID}?from=door`));
    expect(heading()).toHaveTextContent(DOOR);
  });

  // JoinInvalid.md:3, :27: the field and its ways out stand as the door's.
  it.each([
    ["is no longer usable", false],
    ["resolves to nothing", null],
  ])("reads JoinInvalid in place for a link that %s", async (_what, usable) => {
    checkAnswers(usable);
    renderWithProviders(<InviteEntry />);
    paste(ID);
    fireEvent.click(commit());
    await waitFor(() => expect(heading()).toHaveTextContent(INVALID));
    expect(screen.getByTestId("inviteEntry.body")).toHaveTextContent(
      "It may have expired or already been used. Ask the person who invited you for a new link.",
    );
    expect(push).not.toHaveBeenCalled();
    // A different link pasted right there opens Join (:25).
    checkAnswers(true);
    paste(`https://cogra.example/join/${ID}`);
    fireEvent.click(commit());
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/join/${ID}?from=door`));
  });

  it.each([
    ["no answer reaches the device", () => HttpResponse.error(), "That didn't send. Try again."],
    [
      "the server answers INTERNAL",
      () => HttpResponse.json({ errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      "That didn't go through. Try again.",
    ],
  ])("keeps what was pasted and says it above Continue when %s", async (_when, answer, line) => {
    server.use(gqlLink.query("InviteLinkCheck", answer));
    renderWithProviders(<InviteEntry />);
    paste(ID);
    fireEvent.click(commit());
    expect(await screen.findByRole("alert")).toHaveTextContent(line);
    expect(screen.getByRole("alert").compareDocumentPosition(commit())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(field()).toHaveValue(ID);
    expect(heading()).toHaveTextContent(DOOR);
    // Continue stays, the retry.
    checkAnswers(true);
    fireEvent.click(commit());
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // InviteEntry.md:11, :13, :33.
  it("reads Continuing… past 200ms and holds the ways out, undimmed, until the answer", async () => {
    let answer = () => {};
    checkAnswers(true, new Promise<void>((resolve) => (answer = resolve)));
    renderWithProviders(<InviteEntry />);
    paste(ID);
    fireEvent.click(commit());
    expect(commit()).toHaveTextContent("Continue");
    await waitFor(() => expect(commit()).toHaveTextContent("Continuing…"));
    expect(commit()).toBeEnabled();
    const exits = ["header.back", "signInDoor", "browse"].map((name) => screen.getByTestId(`inviteEntry.${name}`));
    // The label and the ways out each count their own 200ms, the label first.
    await waitFor(() => expect(exits[0]).toHaveAttribute("aria-disabled", "true"));
    for (const exit of exits) {
      expect(exit).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(exit);
    }
    expect(followed).toEqual([]);
    answer();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    for (const exit of exits) expect(exit).not.toHaveAttribute("aria-disabled");
  });

  it("opens nothing for a reader who left before the answer", async () => {
    let answer = () => {};
    const wait = new Promise<void>((resolve) => (answer = resolve));
    checkAnswers(true, wait);
    const { unmount } = renderWithProviders(<InviteEntry />);
    paste(ID);
    fireEvent.click(commit());
    unmount();
    answer();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(push).not.toHaveBeenCalled();
  });

  // InviteEntryError.md
  it("flags_input_with_no_link_on_the_field_and_never_the_heading", () => {
    renderWithProviders(<InviteEntry />);
    paste("cogra");
    fireEvent.click(commit());
    expect(screen.getByTestId("inviteEntry.link.support")).toHaveTextContent(NOT_A_LINK);
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field()).toHaveValue("cogra");
    expect(heading()).toHaveTextContent(DOOR);
    expect(push).not.toHaveBeenCalled();
  });

  it("the_standing_line_re_checks_as_the_text_changes_and_goes_once_it_reads_as_a_link", () => {
    renderWithProviders(<InviteEntry />);
    paste("cogra");
    fireEvent.click(commit());
    paste("cogra2");
    expect(screen.getByRole("alert")).toHaveTextContent(NOT_A_LINK);
    paste(ID);
    expect(screen.queryByText(NOT_A_LINK)).not.toBeInTheDocument();
  });

  it("the_line_never_stands_before_a_press", () => {
    renderWithProviders(<InviteEntry />);
    paste("cogra");
    expect(screen.queryByText(NOT_A_LINK)).not.toBeInTheDocument();
  });

  it("continue_stands_disabled_with_its_waiting_line_while_the_field_is_empty", () => {
    renderWithProviders(<InviteEntry />);
    expect(commit()).toBeDisabled();
    expect(screen.getByText("Waiting for your invite link")).toBeInTheDocument();
    paste("c");
    expect(commit()).toBeEnabled();
    expect(screen.queryByText("Waiting for your invite link")).not.toBeInTheDocument();
  });

  it("heads with a plain Back and the door's own words", () => {
    renderWithProviders(<InviteEntry />);
    expect(screen.getByRole("link", { name: "Back" })).toBe(screen.getByTestId("inviteEntry.header.back"));
    expect(screen.getByTestId("inviteEntry.title")).toHaveTextContent(DOOR);
    expect(screen.getByTestId("inviteEntry.body")).toHaveTextContent("CoGra is invite-only.");
    expect(screen.getByLabelText("Invite link")).toBe(field());
  });

  it("keeps the sign-in path and anonymous browsing", () => {
    renderWithProviders(<InviteEntry />);
    expect(screen.getByTestId("inviteEntry.signInDoor")).toHaveAttribute("href", "/login");
    expect(screen.getByTestId("inviteEntry.signInDoor")).toHaveTextContent("Already have an account? Sign in");
    expect(screen.getByTestId("inviteEntry.browse")).toHaveAttribute("href", "/feed");
    expect(screen.getByTestId("inviteEntry.browse")).toHaveTextContent("Just looking? Browse the feed →");
  });

  // InviteEntry.md:47.
  it("wears the entry head, hidden from assistive technology", () => {
    const { container } = renderWithProviders(<InviteEntry />);
    expect(container.querySelector(".cg-entry-wash")).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("img", { name: "cogra" })).not.toBeInTheDocument();
  });
});

describe("the way back from the invite door", () => {
  const back = () => fireEvent.click(screen.getByTestId("inviteEntry.header.back"));

  // InviteEntry.md:3, :5; InviteEntryError.md:9, :11; JoinInvalid.md:17, :19.
  it.each([false, true])("is a link to the landing, never history (JoinInvalid: %s)", (invalid) => {
    const traversed = historyHolds("/posts/p1", "/join");
    renderWithProviders(<InviteEntry invalid={invalid} />);
    back();
    expect(followed).toEqual(["/"]);
    expect(traversed).toEqual([]);
  });

  // InviteEntry.md:45.
  it("over a signed-in account closes onto where the app stood", () => {
    const traversed = historyHolds("/posts/p1", "/join", `/join/${ID}?from=door`, `/about?from=join&invite=${ID}`, "/join");
    renderWithProviders(<InviteEntry />, { store: signedInStore() });
    back();
    expect(traversed).toEqual(["/posts/p1"]);
    expect(followed).toEqual([]);
  });

  it("over a signed-in account opens the feed where nothing is beneath", () => {
    renderWithProviders(<InviteEntry />, { store: signedInStore() });
    back();
    expect(followed).toEqual(["/feed"]);
  });

  it("from JoinInvalid leads to the root whoever reads it", () => {
    const traversed = historyHolds("/posts/p1", "/join");
    renderWithProviders(<InviteEntry invalid />, { store: signedInStore() });
    back();
    expect(followed).toEqual(["/"]);
    expect(traversed).toEqual([]);
  });
});
