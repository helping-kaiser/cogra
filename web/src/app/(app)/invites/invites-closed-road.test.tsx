// The invites' closed road, line by line: RejectConfirm.md:15, :31-39 and
// RejectAllConfirm.md:23, :39-47 (the boards' `answer` = `closing` and
// `closedFailed`) compiled into view-level tests. Every closing is mocked
// (MSW): nothing here closes anything anywhere real.

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { writeStanceTaught } from "@/lib/stance/stance-coach";
import {
  application,
  daysAgo,
  inviteLink,
  invitesHandler,
  MANY,
  meHandler,
  NOW,
  SINGLE,
  USED,
  type ApplicationFixture,
} from "@/test/invites";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { InvitesView } from "./invites-view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/invites",
  useSearchParams: () => new URLSearchParams(),
}));

const server = startMswServer();

function queue(): ApplicationFixture[] {
  return [
    application({ handle: "rafa", createdAt: daysAgo(3), link: USED }),
    application({ handle: "vora81", createdAt: daysAgo(1.2), link: MANY, keyAttached: false }),
    application({ handle: "imke", createdAt: daysAgo(9), link: MANY, emailVerified: false }),
    application({ handle: "vora82", createdAt: daysAgo(1.1), link: MANY, keyAttached: false }),
  ];
}

/** A closing that answers only when the test lets it: `lost` (no answer) or `taken`. */
type Gate = { calls: number; release: (answer: "lost" | "taken") => void };

function show() {
  const state = { queue: queue() };
  const gate: Gate = { calls: 0, release: () => {} };
  const held = () =>
    new Promise<"lost" | "taken">((resolve) => {
      gate.calls += 1;
      gate.release = resolve;
    });
  server.use(
    meHandler("MEMBER"),
    ...invitesHandler({
      queue: () => state.queue,
      links: () => [inviteLink({ id: SINGLE.id, singleUse: true }), inviteLink({ id: MANY.id, singleUse: false })],
      people: () => [],
    }),
    gqlLink.mutation("RejectApplication", async ({ variables }) => {
      const id = (variables as { input: { application: string } }).input.application;
      if ((await held()) === "lost") return HttpResponse.error();
      state.queue = state.queue.filter((a) => a.id !== id);
      return HttpResponse.json({
        data: {
          rejectApplication: {
            __typename: "RejectApplicationPayload",
            application: { __typename: "Application", id, rejectedAt: daysAgo(0) },
            userErrors: [],
          },
        },
      });
    }),
    gqlLink.mutation("RejectLinkApplications", async () => {
      if ((await held()) === "lost") return HttpResponse.error();
      state.queue = state.queue.filter((a) => a.link?.id !== MANY.id);
      return HttpResponse.json({
        data: {
          rejectLinkApplications: {
            __typename: "RejectLinkApplicationsPayload",
            rejectedCount: 3,
            userErrors: [],
          },
        },
      });
    }),
  );
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  renderWithProviders(<InvitesView from={null} now={() => NOW} />, { store, writeSigner: fakeWriteSigner() });
  return { gate };
}

/** An application's row, found by its own door — never by its registered key. */
const row = (handle: string) =>
  screen.queryByTestId(`invites-application-app-${handle}-open`)?.closest<HTMLElement>('[data-testid="invites.application"]') ?? null;
const dialog = () => screen.queryByTestId("invites.dialog");
const commit = () => screen.getByTestId("invites.dialog.close");
const keep = () => screen.getByTestId("invites.dialog.keep");

/** `a` stands before `b` in the document. */
function before(a: Element, b: Element) {
  expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
}

beforeEach(() => {
  window.localStorage.clear();
  writeStanceTaught();
});

describe("RejectConfirm's closed road", () => {
  async function pressCloseIt() {
    const { gate } = show();
    await waitFor(() => expect(row("imke")).not.toBeNull());
    fireEvent.click(within(row("imke")!).getByTestId("invites.application.close"));
    await screen.findByTestId("invites.dialog");
    fireEvent.click(commit());
    await waitFor(() => expect(gate.calls).toBe(1));
    return gate;
  }

  it(":15, :31 from the press Keep it reads Close, filled and live, and Close it refuses a second press", async () => {
    const gate = await pressCloseIt();
    expect(keep()).toHaveTextContent("Close");
    expect(keep().className).toContain("bg-primary");
    expect(keep()).not.toHaveAttribute("aria-disabled");
    expect(keep()).not.toBeDisabled();
    expect(commit()).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(commit());
    expect(gate.calls).toBe(1);
    gate.release("taken");
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    await waitFor(() => expect(row("imke")).toBeNull());
  });

  it(":33-:39 Close mid-closing: Closing it… under the row; not through, the line with Retry; Retry asks again; taken, the row leaves", async () => {
    const gate = await pressCloseIt();
    fireEvent.click(keep());
    expect(dialog()).not.toBeInTheDocument();
    const line = () => screen.queryByTestId("invites-closing-app-imke");
    // :33 the application's own row, in the pending marker's quiet register.
    expect(line()).toHaveTextContent("Closing it…");
    expect(line()).toHaveAttribute("role", "status");
    expect(line()!.className).toContain("text-on-surface-variant");
    before(row("imke")!, line()!);
    expect(row("imke")).not.toContainElement(line());
    // :37 not through: the row stands as it was, the line in the failure voice with Retry.
    gate.release("lost");
    await waitFor(() => expect(line()).toHaveTextContent("That didn't go through."));
    expect(line()).toHaveAttribute("role", "alert");
    expect(row("imke")).toBeInTheDocument();
    expect(screen.getAllByText("That didn't go through.")).toHaveLength(1);
    expect(dialog()).not.toBeInTheDocument();
    // :39 Retry asks the same closing again; taken, the line goes and the row leaves (:35).
    fireEvent.click(screen.getByTestId("invites-closing-app-imke-retry"));
    await waitFor(() => expect(gate.calls).toBe(2));
    expect(line()).toBeNull();
    await waitFor(() => expect(line()).toHaveTextContent("Closing it…"));
    gate.release("taken");
    await waitFor(() => expect(row("imke")).toBeNull());
    expect(line()).toBeNull();
  });

  it(":33 Escape mid-closing closes the dialog and the closing goes on", async () => {
    const gate = await pressCloseIt();
    fireEvent(dialog()!, new Event("cancel", { cancelable: true }));
    expect(dialog()).not.toBeInTheDocument();
    expect(screen.getByTestId("invites-closing-app-imke")).toHaveTextContent("Closing it…");
    gate.release("taken");
    await waitFor(() => expect(row("imke")).toBeNull());
    expect(gate.calls).toBe(1);
  });

  it(":23 a failure inside the dialog, then Keep it: nothing is closed and no line stands", async () => {
    const gate = await pressCloseIt();
    gate.release("lost");
    expect(await screen.findByTestId("invites-dialog-failed")).toHaveTextContent("That didn't send. Try again.");
    expect(keep()).toHaveTextContent("Keep it");
    fireEvent.click(keep());
    expect(dialog()).not.toBeInTheDocument();
    expect(screen.queryByTestId("invites-closing-app-imke")).toBeNull();
    expect(row("imke")).toBeInTheDocument();
  });

  it("the row's close raised again over a closing still out is that closing's dialog, and asks nothing more", async () => {
    const gate = await pressCloseIt();
    fireEvent.click(keep());
    fireEvent.click(within(row("imke")!).getByTestId("invites.application.close"));
    await screen.findByTestId("invites.dialog");
    expect(keep()).toHaveTextContent("Close");
    fireEvent.click(commit());
    expect(gate.calls).toBe(1);
    expect(screen.queryByTestId("invites-closing-app-imke")).toBeNull();
    gate.release("taken");
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    await waitFor(() => expect(row("imke")).toBeNull());
  });
});

describe("RejectAllConfirm's closed road", () => {
  it(":23, :39-:47 Close them, then Close: one line under the group's label, never per row; Retry asks the whole closing again", async () => {
    const { gate } = show();
    fireEvent.click(await screen.findByTestId("invites.group.close"));
    await screen.findByTestId("invites.dialog");
    fireEvent.click(commit());
    await waitFor(() => expect(gate.calls).toBe(1));
    expect(keep()).toHaveTextContent("Close");
    fireEvent.click(keep());
    expect(dialog()).not.toBeInTheDocument();
    const line = () => screen.queryByTestId(`invites-closing-${MANY.id}`);
    expect(line()).toHaveTextContent("Closing them…");
    // Under the group's label where Close all stands, before its rows.
    before(screen.getAllByTestId("invites.group.label")[0], line()!);
    before(line()!, row("imke")!);
    gate.release("lost");
    await waitFor(() => expect(line()).toHaveTextContent("That didn't go through."));
    // :45 the group stands whole, and no row carries a line of its own.
    expect(screen.getAllByText("That didn't go through.")).toHaveLength(1);
    for (const handle of ["vora81", "imke", "vora82"]) {
      expect(row(handle)).toBeInTheDocument();
      expect(screen.queryByTestId(`invites-closing-app-${handle}`)).toBeNull();
    }
    fireEvent.click(screen.getByTestId(`invites-closing-${MANY.id}-retry`));
    await waitFor(() => expect(gate.calls).toBe(2));
    gate.release("taken");
    await waitFor(() => expect(row("imke")).toBeNull());
    expect(line()).toBeNull();
    expect(row("rafa")).toBeInTheDocument();
  });
});
