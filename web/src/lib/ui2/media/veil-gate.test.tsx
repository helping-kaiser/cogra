// WHAT A TAP ON A VEIL ASKS FIRST, compiled from behavior/
// ShowSensitiveConfirm.md line by line, with GuestGate.md's veil door. The
// hosts that carry it are held where they are drawn: the stream in
// `reel-view.test.tsx`, the shell's mounting in `shell.test.tsx`, Settings'
// own window in `settings-view.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { accountFilterLevel, setAccountFilterLevel } from "@/lib/settings/sensitive-content";
import { CommentFeedCard, type CommentFeedView } from "@/lib/ui/comment-feed-card";
import { BodyRegion, VeilPart, sensitiveSignature } from "@/lib/ui/post-media";
import { signOutInAnotherTab, switchInAnotherTab } from "@/test/another-tab";
import { byNode } from "@/test/data-node";
import { gqlLink, startMswServer } from "@/test/msw";
import { profileComment } from "@/test/profile-comment";
import { renderWithProviders } from "@/test/providers";

import { forgetReveals } from "./reveal";
import { VeilGate } from "./veil-gate";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const server = startMswServer();

const MARKED = { attachmentsStatus: "SENSITIVE", moderationStatus: "SENSITIVE" };
const SIGNATURE = sensitiveSignature(MARKED);

beforeEach(() => {
  forgetReveals();
  setAccountFilterLevel(null);
});

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
  return store;
}

/** Two posts, the first with two veiled parts, as a card draws them. */
function Posts() {
  return (
    <VeilGate>
      <VeilPart veiled testId="media" nodeId="post-1" signature={SIGNATURE}>
        <p>the first picture</p>
      </VeilPart>
      <VeilPart veiled face="text" testId="words" nodeId="post-1" signature={SIGNATURE}>
        <p>the first words</p>
      </VeilPart>
      <BodyRegion veiled testId="other" nodeId="post-2" signature={SIGNATURE}>
        <p>the second body</p>
      </BodyRegion>
    </VeilGate>
  );
}

const veilButton = (testId: string) => screen.getByTestId(`${testId}-veil-reveal`);
const dialog = () => screen.getByTestId(byNode("feed.dialog"));
const answer = (name: "cancel" | "show" | "always") => screen.getByTestId(byNode(`feed.dialog.${name}`));

/** The server's answer to the switch's write, recording what was asked. */
function write(sent: unknown[], answers: readonly ("ok" | "noAnswer" | "refused")[]) {
  return gqlLink.mutation("SetPreferences", ({ variables }) => {
    sent.push(variables.input);
    const reply = answers[sent.length - 1] ?? "ok";
    if (reply === "noAnswer") return HttpResponse.error();
    return HttpResponse.json({
      data: {
        setPreferences: {
          __typename: "SetPreferencesPayload",
          preferences:
            reply === "ok"
              ? { __typename: "UserPreferences", defaultLicense: null, contentFilteringSeverityLevel: 0 }
              : null,
          userErrors:
            reply === "ok" ? [] : [{ __typename: "UserError", code: "INTERNAL", message: "no", field: null }],
        },
      },
    });
  });
}

// ShowSensitiveConfirm.md:35
describe("a comment unveiled", () => {
  const SENSITIVE = { attachmentsStatus: "SENSITIVE", sensitiveSelfMark: true };
  const card = (id: string, testId: string) => (
    <CommentFeedCard
      comment={profileComment(id, SENSITIVE) as unknown as CommentFeedView}
      shape="thread"
      from="feed"
      testId={testId}
      onNotify={() => {}}
      onLinkCopied={() => {}}
    />
  );

  it.each(["show", "always"] as const)("by %s stays so for the session, on every screen, and no other with it", async (how) => {
    // The switch's write fails, so `always` leaves the setting off and only the comment itself unveiled.
    server.use(write([], ["refused"]));
    const store = signedIn();
    const first = renderWithProviders(
      <VeilGate>
        {card("c1", "one")}
        {card("c2", "two")}
      </VeilGate>,
      { store },
    );
    fireEvent.click(await screen.findByTestId("one-veil-reveal"));
    fireEvent.click(answer(how));
    expect(screen.queryByTestId("one-veil")).toBeNull();
    expect(screen.getByTestId("two-veil")).toBeInTheDocument();
    first.unmount();

    renderWithProviders(<VeilGate>{card("c1", "elsewhere")}</VeilGate>, { store });
    expect(screen.getByText("Words of c1")).toBeInTheDocument();
    expect(screen.queryByTestId("elsewhere-veil")).toBeNull();
  });
});

describe("a member's tap on a veil", () => {
  it("opens the window and unveils nothing before an answer", () => {
    renderWithProviders(<Posts />, { store: signedIn() });
    fireEvent.click(veilButton("media"));
    expect(screen.getByTestId(byNode("feed.dialog.title"))).toHaveTextContent("Show sensitive content?");
    expect(screen.getByTestId(byNode("feed.dialog.title"))).toHaveFocus();
    expect(screen.getByTestId("media-veil")).toBeInTheDocument();
    expect(screen.getByTestId("words-veil")).toBeInTheDocument();
    expect(within(dialog()).queryByRole("button", { name: "?" })).toBeNull();
  });

  it("the answers read Cancel, Show, Always show, one per row, Show alone filled", () => {
    renderWithProviders(<Posts />, { store: signedIn() });
    fireEvent.click(veilButton("words"));
    const buttons = within(dialog()).getAllByRole("button");
    expect(buttons).toEqual([answer("cancel"), answer("show"), answer("always")]);
    expect(buttons.map((button) => button.textContent)).toEqual(["Cancel", "Show", "Always show"]);
    expect(answer("show").className).toMatch(/\bbg-primary\b/);
    expect(answer("cancel").className).not.toMatch(/\bbg-primary\b/);
    expect(answer("always").className).not.toMatch(/\bbg-primary\b/);
    expect(answer("show").parentElement?.className).toMatch(/\bflex-col\b.*\bitems-end\b/);
  });

  it("Show unveils every veil of the post and no other, writing nothing", () => {
    const sent: unknown[] = [];
    server.use(write(sent, []));
    renderWithProviders(<Posts />, { store: signedIn() });
    fireEvent.click(veilButton("media"));
    fireEvent.click(answer("show"));
    expect(screen.queryByTestId(byNode("feed.dialog"))).toBeNull();
    expect(screen.queryByTestId("media-veil")).toBeNull();
    expect(screen.queryByTestId("words-veil")).toBeNull();
    expect(screen.getByTestId("other-veil")).toBeInTheDocument();
    expect(sent).toEqual([]);
    expect(accountFilterLevel()).toBeNull();
  });

  it.each([
    ["Cancel", () => fireEvent.click(answer("cancel"))],
    ["a tap on the scrim", () => fireEvent.click(dialog())],
    ["Escape", () => void fireEvent(dialog(), new Event("cancel", { cancelable: true }))],
  ])("%s closes it, the post still veiled, focus back on the veil", (_, close) => {
    renderWithProviders(<Posts />, { store: signedIn() });
    const veil = veilButton("words");
    fireEvent.click(veil);
    close();
    expect(screen.queryByTestId(byNode("feed.dialog"))).toBeNull();
    expect(screen.getByTestId("words-veil")).toBeInTheDocument();
    expect(veil).toHaveFocus();
  });

  it("Always show unveils the post, writes the switch and unveils the rest once it is on", async () => {
    const sent: unknown[] = [];
    server.use(write(sent, ["ok"]));
    renderWithProviders(<Posts />, { store: signedIn() });
    fireEvent.click(veilButton("media"));
    fireEvent.click(answer("always"));
    expect(screen.queryByTestId("media-veil")).toBeNull();
    await waitFor(() => expect(accountFilterLevel()).toBe(0));
    expect(sent).toEqual([{ contentFilteringSeverityLevel: 0 }]);
    expect(screen.queryByTestId("other-veil")).toBeNull();
    expect(screen.queryByTestId(byNode("feed.snackbar"))).toBeNull();
  });

  it.each(["noAnswer", "refused"] as const)(
    "a write with %s leaves the post unveiled and the switch off, with Retry",
    async (reply) => {
      const sent: unknown[] = [];
      server.use(write(sent, [reply, "ok"]));
      renderWithProviders(<Posts />, { store: signedIn() });
      fireEvent.click(veilButton("media"));
      fireEvent.click(answer("always"));
      expect(await screen.findByTestId(byNode("feed.snackbar.message"))).toHaveTextContent(
        /^That didn't go through\.$/,
      );
      expect(screen.getByTestId("veil-snackbar-alert-region")).toContainElement(
        screen.getByTestId(byNode("feed.snackbar")),
      );
      expect(screen.queryByTestId("media-veil")).toBeNull();
      expect(screen.getByTestId("other-veil")).toBeInTheDocument();
      expect(accountFilterLevel()).toBeNull();

      fireEvent.click(screen.getByTestId(byNode("feed.snackbar.action")));
      await waitFor(() => expect(accountFilterLevel()).toBe(0));
      expect(sent).toEqual([{ contentFilteringSeverityLevel: 0 }, { contentFilteringSeverityLevel: 0 }]);
      expect(screen.queryByTestId("media-veil")).toBeNull();
      expect(screen.queryByTestId(byNode("feed.snackbar"))).toBeNull();
    },
  );

  it("says the failure inside the sheet the veil stands in, and on the page once that closes", async () => {
    server.use(write([], ["noAnswer"]));
    renderWithProviders(
      <VeilGate>
        <dialog open data-testid="sheet">
          <BodyRegion veiled testId="row" nodeId="comment-1" signature={SIGNATURE}>
            <p>a comment</p>
          </BodyRegion>
        </dialog>
      </VeilGate>,
      { store: signedIn() },
    );
    fireEvent.click(veilButton("row"));
    fireEvent.click(answer("always"));
    const sheet = screen.getByTestId("sheet") as HTMLDialogElement;
    await waitFor(() => expect(sheet).toContainElement(screen.getByTestId(byNode("feed.snackbar"))));
    fireEvent(sheet, new Event("close"));
    await waitFor(() => expect(sheet).not.toContainElement(screen.getByTestId(byNode("feed.snackbar"))));
  });

  it("a window dropped with its account never comes back", () => {
    const store = signedIn();
    renderWithProviders(<Posts />, { store });
    fireEvent.click(veilButton("media"));
    act(() => store.clear());
    expect(screen.queryByTestId(byNode("feed.dialog"))).toBeNull();
    act(() => store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" }));
    expect(screen.queryByTestId(byNode("feed.dialog"))).toBeNull();
    expect(screen.getByTestId("media-veil")).toBeInTheDocument();
  });

  it("an applicant holds the switch too, so the same window opens", () => {
    renderWithProviders(<Posts />, { store: signedIn(), reader: "APPLICANT" });
    fireEvent.click(veilButton("media"));
    expect(dialog()).toBeInTheDocument();
  });

  it("with the switch on there is no veil to tap", () => {
    setAccountFilterLevel(0);
    renderWithProviders(<Posts />, { store: signedIn() });
    expect(screen.queryByTestId("media-veil")).toBeNull();
    expect(screen.queryByTestId(byNode("feed.dialog"))).toBeNull();
  });
});

describe("a guest's tap on a veil (GuestGate.md)", () => {
  it.each(["media", "words", "other"])("asks to join from the %s veil and never unveils", (testId) => {
    renderWithProviders(<Posts />);
    fireEvent.click(veilButton(testId));
    expect(screen.getByTestId("join-prompt")).toHaveTextContent("Join the conversation");
    expect(screen.queryByTestId(byNode("feed.dialog"))).toBeNull();
    expect(screen.getByTestId(`${testId}-veil`)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("join-prompt-dismiss"));
    expect(screen.getByTestId(`${testId}-veil`)).toBeInTheDocument();
  });
});

// SignOutConfirm.md:41: an act's result stands under the account that pressed
// it alone, hidden under another account and there again when it returns.
describe("a switch write answered after its writer's place changed", () => {
  const answered = (reply: "ok" | "refused") => ({
    data: {
      setPreferences: {
        __typename: "SetPreferencesPayload",
        preferences:
          reply === "ok" ? { __typename: "UserPreferences", defaultLicense: null, contentFilteringSeverityLevel: 0 } : null,
        userErrors: reply === "ok" ? [] : [{ __typename: "UserError", code: "INTERNAL", message: "no", field: null }],
      },
    },
  });

  /** `Always show` pressed on `veil`, its write out until the answer. */
  async function writeOut(veil: string) {
    let release: (reply: "ok" | "refused") => void = () => {};
    const sent = vi.fn();
    server.use(
      gqlLink.mutation("SetPreferences", async () => {
        sent();
        return HttpResponse.json(answered(await new Promise<"ok" | "refused">((resolve) => (release = resolve))));
      }),
    );
    fireEvent.click(veilButton(veil));
    fireEvent.click(answer("always"));
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    return async (reply: "ok" | "refused") => {
      release(reply);
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));
    };
  }

  const line = () => screen.queryByTestId(byNode("feed.snackbar.message"));

  it("an answered refusal says nothing to the guest, and its line stands when the writer returns", async () => {
    renderWithProviders(<Posts />, { store: signedIn() });
    const reply = await writeOut("media");
    signOutInAnotherTab();
    await reply("refused");
    expect(line()).toBeNull();
    expect(accountFilterLevel()).toBeNull();
    switchInAnotherTab("acct-1");
    await waitFor(() => expect(line()).toHaveTextContent(/^That didn't go through\.$/));
    expect(screen.getByTestId(byNode("feed.snackbar.action"))).toHaveTextContent("Retry");
  });

  it("a veil in a sheet keeps its line in that sheet through the writer's sign-out and return", async () => {
    renderWithProviders(
      <VeilGate>
        <dialog open data-testid="sheet">
          <BodyRegion veiled testId="row" nodeId="comment-1" signature={SIGNATURE}>
            <p>a comment</p>
          </BodyRegion>
        </dialog>
      </VeilGate>,
      { store: signedIn() },
    );
    const reply = await writeOut("row");
    signOutInAnotherTab();
    await reply("refused");
    expect(line()).toBeNull();
    switchInAnotherTab("acct-1");
    await waitFor(() => expect(line()).toBeInTheDocument());
    expect(screen.getByTestId("sheet")).toContainElement(line());
  });

  it("another account taking over meanwhile sees neither the level nor the line, and the writer finds the line again", async () => {
    renderWithProviders(<Posts />, { store: signedIn() });
    const reply = await writeOut("media");
    switchInAnotherTab("acct-2");
    await reply("refused");
    expect(line()).toBeNull();
    expect(accountFilterLevel()).toBeNull();
    switchInAnotherTab("acct-1");
    await waitFor(() => expect(line()).toHaveTextContent(/^That didn't go through\.$/));
  });

  it("another account taking over meanwhile keeps its own veils over a write that went through", async () => {
    renderWithProviders(<Posts />, { store: signedIn() });
    const reply = await writeOut("media");
    switchInAnotherTab("acct-2");
    await reply("ok");
    expect(accountFilterLevel()).toBeNull();
    expect(screen.getByTestId("other-veil")).toBeInTheDocument();
  });
});
