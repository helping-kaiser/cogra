// WHAT ONE ACCOUNT SAW IS NEVER SENT, NOR FILED, AS ANOTHER'S. Another tab can
// change the browser's account at any moment, and this one hears later: in
// either key's event first, on the reader's return, or not at all before its
// token runs out. Every request here is read by the token the server was
// handed, so an act that went out as the second account shows as that.

import { screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore, type TokenStore } from "@/lib/session/token-store";
import { accessTokenLasting, longAgo } from "@/test/access-token";
import { switchInAnotherTab, writeFromAnotherTab, type Hear } from "@/test/another-tab";
import { settleFetches } from "@/test/fetch";
import { intersectEach, setsPageVisibility, whenObserved } from "@/test/media-env";
import { gqlLink, startMswServer } from "@/test/msw";
import { tabWithoutToken } from "@/test/no-token-tab";
import { renderWithProviders } from "@/test/providers";
import { resetSeenQueueForTests } from "./seen-queue";
import { seenRecord } from "./seen-record";
import { SeenRecordSync } from "./seen-record-sync";
import { SEEN_ATTRIBUTE, useSeenOnOpen, useSeenTracker } from "./seen-tracker";

const A = "acct-a";
const B = "acct-b";
const TOKENS: Record<string, string> = {
  [A]: accessTokenLasting(900, { sub: A }),
  [B]: accessTokenLasting(900, { sub: B }),
};
const askedAs = (request: Request) =>
  Object.keys(TOKENS).find((id) => request.headers.get("authorization") === `Bearer ${TOKENS[id]}`) ?? "guest";

/** Every `markSeen` the server was handed: as whom, and which ids. */
let sent: [as: string, ids: string[]][] = [];
/** Every page of the seen-list it was asked for: as whom, and after which cursor. */
let paged: [as: string, after: string | null][] = [];
/** What happens elsewhere while the server holds a call. */
let whileRefreshing: () => void = () => {};
let whileMarking: (as: string) => void = () => {};
/** The accounts whose session the server has ended: their token is refused. */
let ended = new Set<string>();

const UNAUTHENTICATED = {
  data: null,
  errors: [{ message: "sign in", extensions: { code: "UNAUTHENTICATED" } }],
};

type Entry = readonly [id: string, firstSeenAt: string];
type LogPage = { readonly entries: readonly Entry[]; readonly next: string | null };

/** The two view logs. A's has a second page; B's newest is newer than anything of A's. */
function logPage(account: string, after: string | null): LogPage {
  if (account === B) return { entries: [["b1", "2026-12-28T12:00:00.000Z"]], next: null };
  if (after === null) {
    return {
      entries: [
        ["a1", "2026-12-20T12:00:00.000Z"],
        ["a2", "2026-12-19T12:00:00.000Z"],
      ],
      next: "a-next",
    };
  }
  return { entries: [["a3", "2026-12-18T12:00:00.000Z"]], next: null };
}

startMswServer(
  gqlLink.mutation("MarkSeen", ({ request, variables }) => {
    const as = askedAs(request);
    sent.push([as, variables.nodes as string[]]);
    whileMarking(as);
    if (as === "guest" || ended.has(as)) return HttpResponse.json(UNAUTHENTICATED);
    return HttpResponse.json({
      data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } },
    });
  }),
  // A refresh answers for the session whose refresh token it was sent.
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const { refreshToken } = variables.input as { refreshToken: string };
    const id = refreshToken === `refresh-${B}` ? B : A;
    whileRefreshing();
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "RefreshSessionPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: TOKENS[id],
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id, accountFreeze: null },
          },
          userErrors: [],
        },
      },
    });
  }),
  gqlLink.query("ViewHistoryIds", ({ request, variables }) => {
    const as = askedAs(request);
    const after = (variables.after as string | null | undefined) ?? null;
    paged.push([as, after]);
    if (as === "guest") return HttpResponse.json({ data: { me: null } });
    const { entries, next } = logPage(as, after);
    return HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: as,
          viewHistory: {
            __typename: "ViewHistoryConnection",
            edges: entries.map(([id, firstSeenAt]) => ({
              __typename: "ViewHistoryEdge",
              firstSeenAt,
              node: { __typename: "Post", id },
            })),
            pageInfo: { __typename: "PageInfo", hasNextPage: next !== null, endCursor: next },
          },
        },
      },
    });
  }),
);

beforeEach(() => {
  window.localStorage.clear();
  resetSeenQueueForTests();
  sent = [];
  paged = [];
  whileRefreshing = () => {};
  whileMarking = () => {};
  ended = new Set();
});

const SESSION_A = { accessToken: TOKENS[A], refreshToken: `refresh-${A}`, accountId: A };

function signedInAsA(): TokenStore {
  const store = createTokenStore();
  store.save(SESSION_A);
  return store;
}

/** Everything under way has ended: requests, and what their answers go on to do. */
async function settle(): Promise<void> {
  await settleFetches();
  await new Promise((resolve) => setTimeout(resolve, 50));
  await settleFetches();
}

function List({ ids }: { ids: readonly string[] }) {
  const list = useRef<HTMLUListElement>(null);
  useSeenTracker({ root: null, list, ids });
  return (
    <ul ref={list}>
      {ids.map((id) => (
        <li key={id} data-testid={`card-${id}`} {...{ [SEEN_ATTRIBUTE]: id }}>
          {id}
        </li>
      ))}
    </ul>
  );
}

const IDS = ["a", "b"];

/** A's list, its first card seen and not sent yet. */
async function seenAndUnsent() {
  const store = signedInAsA();
  const view = renderWithProviders(<List ids={IDS} />, { store });
  const card = await screen.findByTestId("card-a");
  await whenObserved(card);
  await settle();
  intersectEach([{ target: card, ratio: 1 }]);
  return { store, unmount: view.unmount };
}

describe("a list's unsent cards, as another tab changes the account", () => {
  it.each([
    ["the account key is heard first", false],
    ["the refresh key is heard first", true],
  ])("are not sent as the second account: %s", async (_, signedOutFirst) => {
    await seenAndUnsent();
    const hear = writeFromAnotherTab(B, { signedOutFirst });
    hear(1);
    await settle();
    expect(sent).toEqual([]);
    hear();
    await settle();
    expect(sent).toEqual([]);

    // The queue is the second account's now, and sends what that one sees.
    const card = screen.getByTestId("card-b");
    await whenObserved(card);
    intersectEach([{ target: card, ratio: 1 }]);
    setsPageVisibility("hidden");
    await waitFor(() => expect(sent).toEqual([[B, ["b"]]]));
  });

  it("are not sent as the second account on the reader's return, the page gone before the token", async () => {
    const { store, unmount } = await seenAndUnsent();
    writeFromAnotherTab(B);
    // `tab-follows-account.ts`: the page goes, then the switch is heard.
    unmount();
    store.hearSwitch();
    await settle();
    expect(sent).toEqual([]);
  });

  // A control: the request chain's own gate stops this one too (`guard.ts`, `ready`).
  it("are not sent as the second account where nothing was heard and the token ran out", async () => {
    const { store } = await seenAndUnsent();
    longAgo(1000, () => store.save(SESSION_A));
    writeFromAnotherTab(B);
    setsPageVisibility("hidden");
    await settle();
    expect(sent).toEqual([]);
  });

  it("are not sent again as the second account where the first one's token was refused", async () => {
    await seenAndUnsent();
    ended.add(A);
    whileMarking = (as) => {
      if (as === A) writeFromAnotherTab(B);
    };
    setsPageVisibility("hidden");
    await settle();
    expect(sent).toEqual([[A, ["a"]]]);
  });

  // A control: it holds with and without the binding.
  it("go once, as their own account, where it was away and back unheard", async () => {
    await seenAndUnsent();
    writeFromAnotherTab(B);
    setsPageVisibility("hidden");
    await settle();
    writeFromAnotherTab(A);
    setsPageVisibility("visible");
    setsPageVisibility("hidden");
    await settle();
    expect(sent).toEqual([[A, ["a"]]]);
  });
});

function Opened({ id }: { id: string }) {
  useSeenOnOpen(id);
  return <p data-testid="opened">{id}</p>;
}

describe("an opened profile, as another tab changes the account", () => {
  it("is not sent as the second account, signed in before the send left", async () => {
    const store = tabWithoutToken(A);
    let written = false;
    whileRefreshing = () => {
      if (written) return;
      written = true;
      writeFromAnotherTab(B);
    };
    const { unmount } = renderWithProviders(<Opened id="u2" />, { store });
    await screen.findByTestId("opened");
    // The page goes with its account, as it does on the reader's return.
    unmount();
    await settle();
    expect(written).toBe(true);
    expect(sent).toEqual([]);
  });
});

/** What this browser keeps for `account`: which of the logs' ids, and the watermark. */
async function kept(account: string) {
  await seenRecord.use(account);
  return {
    ids: ["a1", "a2", "a3", "b1"].filter((id) => seenRecord.has(id)),
    watermark: await seenRecord.watermark(account),
  };
}

describe("the seen record's sync, as another tab changes the account", () => {
  it("files nothing of the second account under the first, the switch heard between two pages", async () => {
    const add = seenRecord.add.bind(seenRecord);
    vi.spyOn(seenRecord, "add").mockImplementationOnce(async (account, ids) => {
      await add(account, ids);
      switchInAnotherTab(B);
    });
    renderWithProviders(<SeenRecordSync />, { store: signedInAsA() });
    await waitFor(async () => expect(await seenRecord.watermark(B)).not.toBeNull());
    await settle();
    expect(await kept(A)).toEqual({ ids: ["a1", "a2"], watermark: null });
    expect(await kept(B)).toEqual({ ids: ["b1"], watermark: "2026-12-28T12:00:00.000Z" });
  });

  it("files nothing of the second account under the first, signed in while the first refresh was out", async () => {
    const written: Hear[] = [];
    whileRefreshing = () => {
      if (written.length === 0) written.push(writeFromAnotherTab(B));
    };
    renderWithProviders(<SeenRecordSync />, { store: tabWithoutToken(A) });
    await waitFor(() => expect(written).toHaveLength(1));
    await settle();
    // Heard once the first account's sync is over: a refresh of its own may
    // have told this tab of the second account already, or nothing has.
    for (const hear of written) hear();
    await waitFor(async () => expect(await seenRecord.watermark(B)).not.toBeNull());
    await settle();
    expect(await kept(A)).toEqual({ ids: [], watermark: null });
  });

  // A control: it holds with and without the binding.
  it("pages to the list's end and moves the watermark where the account stands", async () => {
    renderWithProviders(<SeenRecordSync />, { store: signedInAsA() });
    await waitFor(async () => expect(await seenRecord.watermark(A)).not.toBeNull());
    expect(paged).toEqual([
      [A, null],
      [A, "a-next"],
    ]);
    expect(await kept(A)).toEqual({ ids: ["a1", "a2", "a3"], watermark: "2026-12-20T12:00:00.000Z" });
  });
});
