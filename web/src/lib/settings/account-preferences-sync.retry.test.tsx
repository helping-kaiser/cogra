// THE READER DOES NOT STAY UNKNOWN. The session's one account read can fail, and
// while its answer is wanting no door knows an applicant. So a failed read is
// asked again, spaced and only so often, and any other `me` read of the account
// says who the reader is, the first one failed or not.

import { act, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMe } from "@/lib/api/auth-api";
import { useReaderState, type ReaderAccountState } from "@/lib/session/reader-state";
import { createTokenStore, tokenStore } from "@/lib/session/token-store";
import { BottomNav } from "@/lib/ui/bottom-nav";
import { signOutInAnotherTab, switchInAnotherTab } from "@/test/another-tab";
import { settleFetches } from "@/test/fetch";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { AccountPreferencesSync } from "./account-preferences-sync";
import { accountFilterLevel, setAccountFilterLevel, UNVEIL_LEVEL } from "./sensitive-content";

const A = "acct-a";
const B = "acct-b";

/** What `Me` answers each account; null is no answer at all. */
let says: Record<string, ReaderAccountState | null> = {};
let asked: (string | null)[] = [];

const server = startMswServer(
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
  }),
);

/** The spacing's clock, turned by hand: what waits, and how long it asked to. */
const waits: { ms: number; run: () => void; gone: boolean }[] = [];
const later = (run: () => void, ms: number) => {
  const wait = { ms, run, gone: false };
  waits.push(wait);
  return () => {
    wait.gone = true;
  };
};
const standing = () => waits.filter((wait) => !wait.gone);
/** Lets the last wait run out. */
const runOut = async () => {
  const wait = standing().at(-1);
  if (wait === undefined) throw new Error("nothing waits to be asked again");
  wait.gone = true;
  await act(async () => wait.run());
};

beforeEach(() => {
  says = {};
  asked = [];
  waits.length = 0;
  setAccountFilterLevel(null);
  server.use(
    gqlLink.query("Me", () => {
      const id = tokenStore.activeAccountId();
      asked.push(id);
      const accountState = id === null ? null : (says[id] ?? null);
      if (accountState === null) return HttpResponse.error();
      return HttpResponse.json({
        data: {
          me: {
            __typename: "User",
            id,
            handle: "noor",
            displayName: { __typename: "ModeratedText", value: "Noor" },
            actorPubkey: null,
            accountState,
            hasReciprocated: false,
            vouchBackDismissed: false,
            invitedBy: null,
            preferences: { __typename: "UserPreferences", contentFilteringSeverityLevel: UNVEIL_LEVEL },
          },
        },
      });
    }),
  );
});

function Probe() {
  const { settled, accountState } = useReaderState();
  return <output data-testid="probe">{settled ? (accountState ?? "none") : "unsettled"}</output>;
}
const probe = () => screen.getByTestId("probe");

function draw() {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  return renderWithProviders(
    <>
      <AccountPreferencesSync later={later} />
      <BottomNav active="feed" signedIn node={{ path: "feed.bottomBar" }} />
      <Probe />
    </>,
    { store, reader: "UNSETTLED" },
  );
}

/** Drawn, and its first read come back without an answer. */
async function drawnUnread() {
  const drawn = draw();
  await waitFor(() => expect(probe()).toHaveTextContent("none"));
  return drawn;
}

const composeSlot = () => screen.getByTestId("feed.bottomBar.composeSlot");

describe("a reader whose account read failed", () => {
  it("is known by any later me read of the account, and an applicant's doors shut at once", async () => {
    const { client } = await drawnUnread();
    expect(composeSlot()).toHaveAttribute("href", "/compose");
    says[A] = "APPLICANT";
    await act(async () => {
      await fetchMe(client);
    });
    await waitFor(() => expect(probe()).toHaveTextContent("APPLICANT"));
    expect(composeSlot().className).toContain("opacity-[var(--state-disabled)]");
    expect(composeSlot()).not.toHaveAttribute("href");
  });

  it("is asked about again, and the answer settles the state and the veil", async () => {
    await drawnUnread();
    await waitFor(() => expect(standing()).toHaveLength(1));
    says[A] = "APPLICANT";
    await runOut();
    await waitFor(() => expect(probe()).toHaveTextContent("APPLICANT"));
    await waitFor(() => expect(accountFilterLevel()).toBe(UNVEIL_LEVEL));
    expect(asked).toEqual([A, A]);
    expect(standing()).toHaveLength(0);
  });

  it("is asked about only so often, each wait longer than the last", async () => {
    await drawnUnread();
    await waitFor(() => expect(standing()).toHaveLength(1));
    let runs = 0;
    while (standing().length > 0 && runs < 10) {
      runs += 1;
      await runOut();
      await waitFor(() => expect(asked).toHaveLength(runs + 1));
      await act(() => settleFetches());
    }
    expect(runs).toBeGreaterThan(1);
    expect(runs).toBeLessThan(10);
    const spaced = waits.map((wait) => wait.ms);
    expect(spaced).toEqual([...new Set(spaced)].sort((one, other) => one - other));
    expect(spaced[0]).toBeGreaterThanOrEqual(1000);
    expect(probe()).toHaveTextContent("none");
  });

  it("stays known where another read answered and the next one asked fails", async () => {
    const { client } = await drawnUnread();
    await waitFor(() => expect(standing()).toHaveLength(1));
    says[A] = "APPLICANT";
    await act(async () => {
      await fetchMe(client);
    });
    await waitFor(() => expect(probe()).toHaveTextContent("APPLICANT"));
    says[A] = null;
    await runOut();
    await waitFor(() => expect(asked).toHaveLength(3));
    await act(() => settleFetches());
    expect(probe()).toHaveTextContent("APPLICANT");
  });

  it("is not asked about once another account is active", async () => {
    await drawnUnread();
    await waitFor(() => expect(standing()).toHaveLength(1));
    says = { [A]: "APPLICANT", [B]: "MEMBER" };
    const [wait] = waits;
    switchInAnotherTab(B);
    await waitFor(() => expect(probe()).toHaveTextContent("MEMBER"));
    expect(wait.gone).toBe(true);
    // Run out all the same, it asks nothing and says nothing of the first one.
    await act(async () => wait.run());
    await act(() => settleFetches());
    expect(probe()).toHaveTextContent("MEMBER");
    expect(asked).toEqual([A, B]);
  });

  it.each([
    ["the reader signed out", () => signOutInAnotherTab()],
    ["the page is gone", (unmount: () => void) => unmount()],
  ])("is not asked about once %s", async (_when, end) => {
    const { unmount } = await drawnUnread();
    await waitFor(() => expect(standing()).toHaveLength(1));
    const [wait] = waits;
    act(() => end(unmount));
    expect(wait.gone).toBe(true);
    await act(async () => wait.run());
    await act(() => settleFetches());
    expect(asked).toEqual([A]);
  });

  it("waits on the page's own clock where none is given", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    const store = createTokenStore();
    store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
    const { unmount } = renderWithProviders(
      <>
        <AccountPreferencesSync />
        <Probe />
      </>,
      { store, reader: "UNSETTLED" },
    );
    await waitFor(() => expect(probe()).toHaveTextContent("none"));
    expect(timers.mock.calls.map(([, ms]) => ms)).toContain(2000);
    unmount();
    timers.mockRestore();
  });
});

describe("a reader whose account read is slow", () => {
  it("CONTROL: is unsettled until it answers, and nothing waits to be asked again", async () => {
    says[A] = "APPLICANT";
    draw();
    expect(probe()).toHaveTextContent("unsettled");
    await waitFor(() => expect(probe()).toHaveTextContent("APPLICANT"));
    expect(waits).toHaveLength(0);
    expect(asked).toEqual([A]);
  });
});
