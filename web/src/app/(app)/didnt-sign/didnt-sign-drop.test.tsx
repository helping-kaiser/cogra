// `Drop it` (DidntSign.md:67, :83, :85, :87; jakob 2026-12-28, answers 143):
// where it stands, what a press checks before it empties anything, and what is
// left on this device afterwards. The rows, the parked handshakes, the marks
// and the session are the real stores; the server's answers are scripted.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchStagedWrite } from "@/lib/api/writes-api";
import { readExpiredCards } from "@/lib/didnt-sign/expired-cards";
import { registerDidntSignKind, resetDidntSignRetryForTests } from "@/lib/didnt-sign/retry";
import {
  addDidntSignRow,
  listDidntSignRows,
  removeDidntSignRow,
  sweepDidntSignRows,
  updateDidntSignRow,
  writeFateOf,
  type NewDidntSignRow,
} from "@/lib/didnt-sign/rows";
import { createIdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import { createCarriedExpectationStore } from "@/lib/signing/carried";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { accessTokenLasting } from "@/test/access-token";
import { byNode } from "@/test/data-node";
import { settleFetches } from "@/test/fetch";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";

import { DidntSignView, NO_WORD_BACK_ROW } from "./didnt-sign-view";

/** The word this page opened with (`approval-marks.ts`); the setup clears the storage before each test. */
const START_WORD = localStorage.getItem("cogra.approvalWord");

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

/** What the server says of each write; null a write it no longer knows, `UNREACHABLE` no answer. */
let states: Record<string, string | null> = {};
/** What a read answers where that is not the state a withdrawal meets. */
let readAs: string | null = null;
/** The writes their author withdrew: EXPIRED, with `withdrawnAt` set. */
let withdrawn = new Set<string>();
/** The writes asked after, in order. */
let asked: string[] = [];
/** The withdrawals that reached the server: the writes each named, and the token it came with. */
let sent: { ids: string[]; token: string | null }[] = [];
/** What becomes of the next withdrawals, whatever the writes read: `LOST_YES` withdraws and loses the answer. */
let fault: "UNREACHABLE" | "LOST_YES" | "RATE_LIMITED" | "INTERNAL" | "ACCOUNT_FROZEN" | null = null;
/** Runs while the withdrawal is at the server, before it decides. */
let meanwhile: () => Promise<void> = async () => {};

/** Why a write in this state stops a withdrawal, as the contract has it (schema.graphql `withdrawActs`); null where none does. */
function inTheWay(state: string | null): string | null {
  switch (state) {
    case null:
      return "NOT_FOUND";
    case "EXPIRED":
      return "STAGED_WRITE_EXPIRED";
    case "RELAYING":
    case "APPROVAL_UNCONFIRMED":
      return "APPROVAL_OUTCOME_UNKNOWN";
    case "AWAITING_PRE_SIGN":
    case "SEALING":
    case "AWAITING_APPROVAL":
      return null;
    default:
      return "BAD_INPUT";
  }
}

const stateOf = (id: string) => (id in states ? states[id]! : "AWAITING_APPROVAL");
const transportError = (code: string) =>
  HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code } }] });
const withdrawal = (writes: string[] | null, userErrors: { code: string; field: string[] | null }[]) =>
  HttpResponse.json({
    data: {
      withdrawActs: {
        __typename: "WithdrawActsPayload",
        stagedWrites:
          writes?.map((id) => ({
            __typename: "StagedWrite",
            id,
            state: "EXPIRED",
            withdrawnAt: "2026-12-31T12:00:00Z",
          })) ?? null,
        userErrors: userErrors.map((error) => ({ __typename: "UserError", message: "no", ...error })),
      },
    },
  });

startMswServer(
  gqlLink.mutation("WithdrawActs", async ({ request, variables }) => {
    const ids = (variables as { input: { stagedWriteIds: string[] } }).input.stagedWriteIds;
    sent.push({ ids, token: request.headers.get("authorization") });
    await meanwhile();
    if (fault === "UNREACHABLE") return HttpResponse.error();
    if (fault === "RATE_LIMITED" || fault === "ACCOUNT_FROZEN") return transportError(fault);
    if (fault === "INTERNAL") return withdrawal(null, [{ code: "INTERNAL", field: null }]);
    const errors = ids.flatMap((id, index) => {
      const code = inTheWay(stateOf(id));
      return code === null ? [] : [{ code, field: ["stagedWriteIds", String(index)] }];
    });
    // Every named write, or none.
    if (errors.length > 0) return withdrawal(null, errors);
    for (const id of ids) {
      states[id] = "EXPIRED";
      withdrawn.add(id);
    }
    return fault === "LOST_YES" ? HttpResponse.error() : withdrawal(ids, []);
  }),
  gqlLink.query("StagedWrite", async ({ variables }) => {
    const id = String(variables.id);
    asked.push(id);
    const state = readAs ?? stateOf(id);
    if (state === "UNREACHABLE" || fault === "UNREACHABLE") return HttpResponse.error();
    return HttpResponse.json({
      data: {
        stagedWrite:
          state === null
            ? null
            : {
                __typename: "StagedWrite",
                id,
                state,
                carried: false,
                family: "OPINION",
                canonicalProposal: "AA==",
                verifiedAct: null,
                withdrawnAt: withdrawn.has(id) ? "2026-12-31T12:00:00Z" : null,
                record: null,
              },
      },
    });
  }),
);

const EXPECTATION: Expectation = { kind: "expectation", writes: [], netting: [] };
const DROP = "didntSign.unsigned.drop";
const RETRY = "didntSign.unsigned.retry";
const KINDS = ["opinion", "walkBack", "vouch"] as const;

const staged = (ids: string[]) => ({ kind: "staged" as const, writeIds: ids, expectation: EXPECTATION });

/** A failed opinion where nothing was said of its approval, as every row kept before this build. */
const UNKNOWN: NewDidntSignRow = {
  kind: "opinion",
  name: "Ada Lindqvist",
  mark: { kind: "person", handle: "ada", avatarUrl: null },
  pressedAt: Date.now(),
  retry: staged(["w-1"]),
};
/** A half-signed opinion: its signing failed and the signer said its approval never left. */
const HALF_SIGNED: NewDidntSignRow = { ...UNKNOWN, approvalNeverLeft: true };

const rows = () => listDidntSignRows("acct-1");
const rowNamed = (name: string) =>
  within(screen.getByText(name).closest<HTMLElement>('[data-testid="didntSign.unsigned"]')!);
const mark = (id: string) => localStorage.setItem(`cogra.approvalStarted.${id}`, String(Date.now()));

const HANDSHAKES = "handshake";
function identityDb<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opened = indexedDB.open("cogra.identity");
    opened.onerror = () => reject(opened.error);
    opened.onsuccess = () => {
      const db = opened.result;
      const transaction = db.transaction(HANDSHAKES, mode);
      const request = body(transaction.objectStore(HANDSHAKES));
      transaction.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      transaction.onabort = () => reject(transaction.error);
    };
  });
}
/** Every parked handshake on this device, by its custody key. */
const parked = async () => (await identityDb("readonly", (store) => store.getAllKeys())).map(String).sort();
/** Parks the material a signed write leaves, in the shape custody keeps it. */
const park = (id: string, account = "acct-1") => {
  const bytes = () => new Uint8Array([1]);
  return identityDb("readwrite", (store) =>
    store.put(
      { proposal: bytes(), authorPubkey: bytes(), contentNonce: bytes(), dependencyNonce: bytes(), preSignature: bytes() },
      `${account}/${id}`,
    ),
  );
};

function mount(signAgain: WriteSigner["signAgain"] = vi.fn(async () => []), accessToken = "a") {
  const store = createTokenStore();
  store.save({ accessToken, refreshToken: "r", accountId: "acct-1" });
  const writeSigner = fakeWriteSigner({ signAgain });
  renderWithProviders(
    <>
      <DidntSignView />
      <CarriedSnackbar />
    </>,
    { store, writeSigner },
  );
  return { store, writeSigner };
}

type LockBody = (lock: object | null) => Promise<unknown>;
/** Runs `during` in a browser whose Web Locks answer as `request` does; jsdom has none of its own. */
async function withLocks(request: (name: string, body: LockBody) => Promise<unknown>, during: () => Promise<void>) {
  const original = Object.getOwnPropertyDescriptor(navigator, "locks");
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: (name: string, _options: unknown, body: LockBody) => request(name, body),
      query: async () => ({ held: [], pending: [] }),
    },
  });
  try {
    await during();
  } finally {
    if (original === undefined) Reflect.deleteProperty(navigator, "locks");
    else Object.defineProperty(navigator, "locks", original);
  }
}

/** The feed's sweep, as it asks the server (`feed-view.tsx`): the cards it answers. */
function sweep() {
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    link: new HttpLink({ uri: "http://localhost/graphql" }),
  });
  return sweepDidntSignRows("acct-1", async (id) => writeFateOf(await fetchStagedWrite(client, id, "acct-1")));
}

/** Lets a press run to its end, whatever it decides. */
const settled = () =>
  act(async () => {
    await settleFetches();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

function nothingSaid() {
  expect(screen.queryByTestId("carried-snackbar")?.textContent ?? "").toBe("");
  expect(document.querySelector('dialog, [role="dialog"], [role="alertdialog"]')).toBeNull();
}

/** The act stands whole: its row, its material, and no word. */
async function nothingDropped() {
  expect(await rows()).toHaveLength(1);
  expect(await parked()).toEqual(["acct-1/w-1"]);
  nothingSaid();
}

beforeEach(async () => {
  if (START_WORD !== null) localStorage.setItem("cogra.approvalWord", START_WORD);
  states = {};
  readAs = null;
  withdrawn = new Set();
  asked = [];
  sent = [];
  fault = null;
  meanwhile = async () => {};
  // Opens the custody at its own version, then empties what the last test parked.
  await createIdentityStore({ activeAccountId: () => "acct-1" }).handshakeIds();
  await identityDb("readwrite", (store) => store.clear());
  await park("w-1");
});
afterEach(() => {
  vi.restoreAllMocks();
  resetDidntSignRetryForTests();
});

describe("where `Drop it` stands (DidntSign.md:67, :83, :85)", () => {
  it("the sidecar's words are the page's", () => {
    const law = readFileSync(
      join(process.cwd(), "..", "design", "designs", "canonical", "behavior", "DidntSign.md"),
      "utf8",
    );
    expect(law).toContain(
      "ALWAYS didntSign.unsigned.drop, Drop it, stands beside didntSign.unsigned.retry, which keeps the row's end",
    );
    expect(law).toContain("ALWAYS didntSign.unsigned.drop stands on no row whose approval got no word back");
  });

  it.each(KINDS)("on a half-signed %s, ahead of Retry and in its look", async (kind) => {
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, kind });
    mount();
    const drop = await screen.findByTestId(DROP);
    expect(drop).toHaveTextContent(/^Drop it$/);
    const retry = screen.getByTestId(RETRY);
    expect(drop.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(drop.className).toBe(retry.className);
    expect(asked).toEqual([]);
  });

  it.each(KINDS)("on no %s of which nothing is known, a row kept before this build among them", async (kind) => {
    await addDidntSignRow("acct-1", { ...UNKNOWN, kind, name: "unknown" });
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, kind, name: "half signed" });
    mount();
    await screen.findByText("unknown");
    expect(rowNamed("half signed").getByTestId(DROP)).toBeInTheDocument();
    expect(rowNamed("unknown").queryByTestId(DROP)).toBeNull();
    expect(rowNamed("unknown").getByTestId(RETRY)).toBeInTheDocument();
  });

  it("on a row that failed again, and on none whose approval got no word back", async () => {
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, name: "again", state: "failedAgain" });
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, name: "no word", state: "noWordBack" });
    mount();
    await screen.findByText("again");
    expect(rowNamed("again").getByTestId(DROP)).toBeInTheDocument();
    expect(rowNamed("no word").queryByTestId(DROP)).toBeNull();
  });

  it("on no other kind", async () => {
    for (const kind of ["post", "comment", "edit", "profileChange", "keptBatch"] as const) {
      await addDidntSignRow("acct-1", { ...HALF_SIGNED, kind, name: kind });
    }
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    await screen.findByText(HALF_SIGNED.name);
    expect(screen.getAllByTestId(RETRY)).toHaveLength(6);
    expect(screen.getAllByTestId(DROP)).toHaveLength(1);
    expect(rowNamed(HALF_SIGNED.name).getByTestId(DROP)).toBeInTheDocument();
  });

  it("on none this browser has since started an approval of", async () => {
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, name: "resumed", retry: staged(["w-7", "w-8"]) });
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mark("w-8");
    mount();
    await screen.findByText("resumed");
    expect(rowNamed(HALF_SIGNED.name).getByTestId(DROP)).toBeInTheDocument();
    expect(rowNamed("resumed").queryByTestId(DROP)).toBeNull();
  });

  it("goes from the row at its Retry's press; another row's stands and is refused until that one answers", async () => {
    let answer: (results: WriteResult[]) => void = () => {};
    await addDidntSignRow("acct-1", HALF_SIGNED);
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, name: "other", retry: staged(["w-2"]) });
    mount(vi.fn(() => new Promise<WriteResult[]>((resolve) => (answer = resolve))));
    await screen.findByText("other");
    expect(screen.getAllByTestId(DROP)).toHaveLength(2);
    fireEvent.click(rowNamed(HALF_SIGNED.name).getByTestId(RETRY));
    expect(rowNamed(HALF_SIGNED.name).queryByTestId(DROP)).toBeNull();
    fireEvent.click(rowNamed("other").getByTestId(DROP));
    await settled();
    expect(asked).toEqual([]);
    expect(sent).toEqual([]);
    expect(await rows()).toHaveLength(2);
    await act(async () => answer([{ kind: "done", id: "w-1", state: "RELAYING" }]));
    await waitFor(() => expect(screen.queryByText(HALF_SIGNED.name)).toBeNull());
    fireEvent.click(rowNamed("other").getByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
  });
});

describe("what a Retry on the page leaves known of the approval", () => {
  const failing = (never: readonly boolean[]) =>
    vi.fn(async (ids: readonly string[]) =>
      ids.map((id, i): WriteResult => ({
        kind: "failed",
        id,
        cause: new Error("offline"),
        ...(never[i] ? { approvalNeverLeft: true } : {}),
      })),
    );
  // The fault line comes with the row's new word while the Retry still runs, and
  // a running Retry hides `Drop it`: before this, its absence says nothing.
  const retryOver = (name: string) =>
    waitFor(() => expect(rowNamed(name).getByTestId(RETRY)).not.toHaveAttribute("aria-busy"));

  it.each([
    ["every write's approval never left", [true, true], true],
    ["one write's may have", [true, false], false],
    ["nothing is said", [false, false], false],
  ] as const)("%s", async (_case, never, stands) => {
    await addDidntSignRow("acct-1", { ...UNKNOWN, retry: staged(["w-1", "w-2"]) });
    // A row whose control stands beside it, so its absence is the row's own.
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, name: "beside", retry: staged(["w-9"]) });
    mount(failing(never));
    await screen.findByText("beside");
    expect(rowNamed("beside").getByTestId(DROP)).toBeInTheDocument();
    fireEvent.click(rowNamed(HALF_SIGNED.name).getByTestId(RETRY));
    await screen.findByText("That didn't sign.");
    await retryOver(HALF_SIGNED.name);
    expect(rowNamed(HALF_SIGNED.name).queryAllByTestId(DROP)).toHaveLength(stands ? 1 : 0);
  });

  it("the row says nothing of it from before the signing on, so a page closed meanwhile claims nothing", async () => {
    let atSigning: unknown = "not asked";
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount(
      vi.fn(async (ids: readonly string[]) => {
        atSigning = (await rows())[0]!.approvalNeverLeft;
        mark("w-1");
        return ids.map((id): WriteResult => ({ kind: "failed", id, cause: new Error("offline") }));
      }),
    );
    expect(await screen.findByTestId(DROP)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(RETRY));
    await screen.findByText("That didn't sign.");
    await retryOver(HALF_SIGNED.name);
    expect(atSigning).toBeUndefined();
    expect(screen.queryByTestId(DROP)).toBeNull();
  });

  // DidntSign.md:83: a Retry made offline fails at its first read, where the
  // signer cannot say it, and nothing left meanwhile.
  it("a Retry that failed with no approval started leaves the word that stood, and gives none to a row that had none", async () => {
    await addDidntSignRow("acct-1", HALF_SIGNED);
    await addDidntSignRow("acct-1", { ...UNKNOWN, name: "unknown", retry: staged(["w-2"]) });
    mount(failing([false]));
    await screen.findByText("unknown");
    for (const name of [HALF_SIGNED.name, "unknown"]) {
      fireEvent.click(rowNamed(name).getByTestId(RETRY));
      await waitFor(() => expect(rowNamed(name).getByText("That didn't sign.")).toBeInTheDocument());
      await retryOver(name);
    }
    expect(rowNamed(HALF_SIGNED.name).getByTestId(DROP)).toBeInTheDocument();
    expect(rowNamed("unknown").queryByTestId(DROP)).toBeNull();
  });

  // Another tab's Retry can take the row's lock the moment this one lets go: a
  // word written after that would be said of the other's signing.
  it("the answer is on the row before its lock goes", async () => {
    await addDidntSignRow("acct-1", UNKNOWN);
    const atRelease: unknown[] = [];
    await withLocks(
      async (_name, body) => {
        const answer = await body({});
        atRelease.push(...(await rows()).map(({ state, approvalNeverLeft }) => ({ state, approvalNeverLeft })));
        return answer;
      },
      async () => {
        mount(failing([true]));
        fireEvent.click(await screen.findByTestId(RETRY));
        await screen.findByText("That didn't sign.");
      },
    );
    // Read once, before the lock is let go: waiting lets that read finish, and a
    // word written after the release never gets into it.
    await waitFor(() => expect(atRelease).toEqual([{ state: "failedAgain", approvalNeverLeft: true }]));
  });
});

describe("a press with everything as it must be (DidntSign.md:87)", () => {
  it.each(KINDS)("%s: the row and its material go, nothing is said, no card is raised, nothing is signed", async (kind) => {
    states = { "w-1": "AWAITING_PRE_SIGN", "w-2": "SEALING", "w-3": "AWAITING_APPROVAL" };
    await park("w-2");
    await park("w-3");
    await park("w-other");
    await park("w-1", "acct-2");
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, kind, retry: staged(["w-1", "w-2", "w-3"]) });
    const { writeSigner } = mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(await rows()).toEqual([]);
    // Another act's material, and another account's, stay.
    expect(await parked()).toEqual(["acct-1/w-other", "acct-2/w-1"]);
    // Every write of the act in one call: the server withdraws them all, or none.
    expect(sent.map(({ ids }) => ids)).toEqual([["w-1", "w-2", "w-3"]]);
    expect(asked).toEqual([]);
    nothingSaid();
    expect(await readExpiredCards("acct-1")).toEqual([]);
    expect(writeSigner.signAgain).not.toHaveBeenCalled();
    expect(writeSigner.sign).not.toHaveBeenCalled();
    expect(writeSigner.resume).not.toHaveBeenCalled();
  });

  it("a second press while the first is out does nothing of its own", async () => {
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    const drop = await screen.findByTestId(DROP);
    fireEvent.click(drop);
    fireEvent.click(drop);
    await screen.findByTestId("didntSign.empty");
    await settled();
    expect(sent).toHaveLength(1);
    nothingSaid();
  });

  it("the withdrawal goes out as the account that pressed", async () => {
    const token = accessTokenLasting(600);
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount(undefined, token);
    fireEvent.click(await screen.findByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(sent).toEqual([{ ids: ["w-1"], token: `Bearer ${token}` }]);
  });

  it("the server's yes comes first, then the material goes, then the row", async () => {
    const order: string[] = [];
    // The row and its material stand whole while the server has yet to answer.
    meanwhile = async () => {
      await nothingDropped();
      order.push("server");
    };
    const drop = IDBObjectStore.prototype.delete;
    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (this: IDBObjectStore, key) {
      if (String(key).endsWith("/w-1")) order.push("material");
      if (String(key).startsWith("didntSign:")) order.push("row");
      return drop.call(this, key);
    });
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(order).toEqual(["server", "material", "row"]);
  });
});

describe("a press that finds the row is no longer the one drawn", () => {
  it("another tab's Retry holds it: nothing is asked or dropped, and a press after it drops", async () => {
    const id = await addDidntSignRow("acct-1", HALF_SIGNED);
    const original = Object.getOwnPropertyDescriptor(navigator, "locks");
    const held = new Set([`cogra-didnt-sign-retry:${id}`]);
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        request: (name: string, _options: unknown, body: (lock: object | null) => Promise<unknown>) =>
          Promise.resolve(body(held.has(name) ? null : { name })),
        query: async () => ({ held: [], pending: [] }),
      },
    });
    try {
      mount();
      fireEvent.click(await screen.findByTestId(DROP));
      await settled();
      expect(asked).toEqual([]);
      expect(sent).toEqual([]);
      await nothingDropped();
      held.clear();
      fireEvent.click(screen.getByTestId(DROP));
      await screen.findByTestId("didntSign.empty");
    } finally {
      if (original === undefined) Reflect.deleteProperty(navigator, "locks");
      else Object.defineProperty(navigator, "locks", original);
    }
  });

  it("another tab's approval got no word back while the server was asked: nothing is dropped", async () => {
    const id = await addDidntSignRow("acct-1", HALF_SIGNED);
    meanwhile = async () => {
      states = { "w-1": "APPROVAL_UNCONFIRMED" };
      await updateDidntSignRow("acct-1", id, { state: "noWordBack" });
    };
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    expect(await screen.findByText(NO_WORD_BACK_ROW)).toBeInTheDocument();
    await settled();
    await nothingDropped();
    expect(screen.queryByTestId(DROP)).toBeNull();
  });

  it("another tab dropped or landed it while the server was asked: it stays gone, and nothing is said", async () => {
    const id = await addDidntSignRow("acct-1", HALF_SIGNED);
    meanwhile = () => removeDidntSignRow("acct-1", id);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    await settled();
    expect(await rows()).toEqual([]);
    nothingSaid();
  });
});

// DidntSign.md:87 puts "no condition on why the act will not land": a write that
// is over already is given up as one the server withdraws now.
describe("a press on an act that is over already", () => {
  it.each([
    ["withdrawn by an earlier press whose answer was lost", "EXPIRED", true],
    ["expired by itself", "EXPIRED", false],
    ["gone from the server", null, false],
  ] as const)("%s: the row and its material go, and no sweep raises a card for it", async (_why, state, earlier) => {
    states = { "w-1": state };
    if (earlier) withdrawn.add("w-1");
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(await parked()).toEqual([]);
    expect(sent).toHaveLength(1);
    nothingSaid();
    expect(await sweep()).toEqual([]);
    expect(await readExpiredCards("acct-1")).toEqual([]);
  });

  it.each(["EXPIRED", null])("one write of several %s: the rest is withdrawn in a second call, and all of it goes", async (state) => {
    states = { "w-1": "AWAITING_APPROVAL", "w-2": state, "w-3": "AWAITING_PRE_SIGN" };
    await park("w-2");
    await park("w-3");
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, retry: staged(["w-1", "w-2", "w-3"]) });
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(sent.map(({ ids }) => ids)).toEqual([
      ["w-1", "w-2", "w-3"],
      ["w-1", "w-3"],
    ]);
    expect(await parked()).toEqual([]);
    nothingSaid();
  });

  it("the second call goes by its own answer, and there is no third", async () => {
    states = { "w-1": "AWAITING_APPROVAL", "w-2": "EXPIRED", "w-3": "AWAITING_APPROVAL" };
    // Another write of the act expires before each call.
    meanwhile = async () => {
      if (sent.length === 2) states["w-3"] = "EXPIRED";
    };
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, retry: staged(["w-1", "w-2", "w-3"]) });
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await waitFor(() => expect(sent).toHaveLength(2));
    await settled();
    expect(sent).toHaveLength(2);
    await nothingDropped();
    expect(screen.getByTestId(DROP)).toBeInTheDocument();
  });

  it("an answer lost after the server had withdrawn it: read once, and dropped", async () => {
    fault = "LOST_YES";
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(sent).toHaveLength(1);
    expect(asked).toEqual(["w-1"]);
    expect(await parked()).toEqual([]);
    nothingSaid();
  });
});

describe("a press on an act that was taken meanwhile (DidntSign.md:37)", () => {
  it.each(["RELAYING", "LANDED"])("%s: the row leaves as a landed one, and what it signed with stays", async (state) => {
    states = { "w-1": state };
    const landed = vi.fn();
    registerDidntSignKind("opinion", { snackbar: "Signed", landed });
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(await parked()).toEqual(["acct-1/w-1"]);
    // The act wears its own wait where it lands; the press says nothing.
    expect(landed).toHaveBeenCalledTimes(1);
    expect(landed).toHaveBeenCalledWith(expect.objectContaining({ name: HALF_SIGNED.name }), "acct-1");
    nothingSaid();
    expect(await sweep()).toEqual([]);
  });
});

describe("a press the server does not bear out", () => {
  it.each(["UNREACHABLE", "RATE_LIMITED", "INTERNAL", "ACCOUNT_FROZEN"] as const)(
    "%s: nothing is dropped, the row stands as it was with both controls, and nothing is said",
    async (answer) => {
      fault = answer;
      await addDidntSignRow("acct-1", HALF_SIGNED);
      mount();
      fireEvent.click(await screen.findByTestId(DROP));
      await waitFor(() => expect(sent).toHaveLength(1));
      await settled();
      await nothingDropped();
      // Asked after once, and only where an answer may have been lost.
      expect(asked).toEqual(answer === "UNREACHABLE" || answer === "INTERNAL" ? ["w-1"] : []);
      expect(sent).toHaveLength(1);
      expect(screen.getByTestId(DROP)).toBeInTheDocument();
      expect(screen.getByTestId(RETRY)).toBeInTheDocument();
      expect(screen.queryByTestId("didntSign.unsigned.state")).toBeNull();
    },
  );

  it.each(["CARRIED", "A_STATE_OF_A_LATER_SERVER"])(
    "%s: nothing is dropped, the row stands as it was, and the fault is reported",
    async (state) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      states = { "w-1": state };
      await addDidntSignRow("acct-1", HALF_SIGNED);
      mount();
      fireEvent.click(await screen.findByTestId(DROP));
      await waitFor(() => expect(warn).toHaveBeenCalledWith("cogra: dropping a row failed (Error)"));
      await settled();
      await nothingDropped();
      expect((await rows())[0]!.state).toBe("failed");
      expect(screen.getByTestId(DROP)).toBeInTheDocument();
      expect(screen.getByTestId(RETRY)).toBeInTheDocument();
      expect(screen.queryByTestId("didntSign.unsigned.state")).toBeNull();
    },
  );

  // Between the host's refusal of an approval and the next pass, a write reads
  // AWAITING_APPROVAL while a withdrawal of it is still refused.
  it.each(["AWAITING_APPROVAL", "UNREACHABLE"])("an approval that left, its write read as %s: the server's word stands", async (read) => {
    states = { "w-1": "APPROVAL_UNCONFIRMED" };
    readAs = read;
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    expect(await screen.findByText(NO_WORD_BACK_ROW)).toBeInTheDocument();
    await settled();
    await nothingDropped();
    expect(screen.queryByTestId(DROP)).toBeNull();
  });

  it("an approval with no word back: nothing is dropped, and the row says so in the page's own line", async () => {
    states = { "w-1": "APPROVAL_UNCONFIRMED" };
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    expect(await screen.findByText(NO_WORD_BACK_ROW)).toBeInTheDocument();
    await settled();
    await nothingDropped();
    expect(screen.queryByTestId(DROP)).toBeNull();
  });

  it("each state the server still withdraws from drops the row", async () => {
    const accepted = ["AWAITING_PRE_SIGN", "SEALING", "AWAITING_APPROVAL"];
    for (const state of accepted) await addDidntSignRow("acct-1", { ...HALF_SIGNED, name: state });
    mount();
    await screen.findByText("SEALING");
    for (const state of accepted) {
      states = { "w-1": state };
      fireEvent.click(rowNamed(state).getByTestId(DROP));
      await waitFor(() => expect(screen.queryByText(state)).toBeNull());
      await settled();
    }
  });

  it("one write of several approved: nothing of any is dropped", async () => {
    states = { "w-1": "AWAITING_APPROVAL", "w-2": "RELAYING" };
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, retry: staged(["w-1", "w-2"]) });
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await waitFor(() => expect(screen.queryByTestId(DROP)).toBeNull());
    await settled();
    await nothingDropped();
  });

  it("no answer is no yes: the row stands as it was, and a press once the server answers drops it", async () => {
    fault = "UNREACHABLE";
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await settled();
    expect(asked).toEqual(["w-1"]);
    await nothingDropped();
    expect(screen.queryByTestId("didntSign.unsigned.state")).toBeNull();
    fault = null;
    fireEvent.click(screen.getByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(await parked()).toEqual([]);
  });

  it("a write carried with the application is not this press's to drop: its landing would refuse the whole batch", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    states = { "w-1": "CARRIED" };
    const carried = createCarriedExpectationStore({ activeAccountId: () => "acct-1" });
    await carried.save("w-1", new Uint8Array([7]));
    try {
      await addDidntSignRow("acct-1", HALF_SIGNED);
      mount();
      fireEvent.click(await screen.findByTestId(DROP));
      await waitFor(() => expect(sent).toHaveLength(1));
      await settled();
      await nothingDropped();
      expect(await carried.get("w-1")).not.toBeNull();
    } finally {
      await carried.clear("w-1");
    }
  });
});

// What another tab sends of the act, the server puts before the withdrawal or
// after it: its answer decides, never this browser's marks (`drop-late-legs.test.ts`).
describe("a press while another tab starts an approval of the act", () => {
  it("started since the page was drawn and at the server first: nothing is dropped, and the control leaves", async () => {
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    const drop = await screen.findByTestId(DROP);
    mark("w-1");
    states = { "w-1": "APPROVAL_UNCONFIRMED" };
    fireEvent.click(drop);
    await waitFor(() => expect(screen.queryByTestId(DROP)).toBeNull());
    await settled();
    await nothingDropped();
    expect(screen.getByTestId(RETRY)).toBeInTheDocument();
  });

  it("started while the server withdraws it: the yes stands, and the act goes", async () => {
    await addDidntSignRow("acct-1", HALF_SIGNED);
    meanwhile = async () => mark("w-1");
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(await rows()).toEqual([]);
    expect(await parked()).toEqual([]);
    nothingSaid();
  });
});

// The withdrawal worked and this browser still holds the row: the tab closed
// before it let go, or another holds the row as it was.
describe("another tab that meets a withdrawn act", () => {
  /** The signer's answer on every EXPIRED write, however it ended (`write-signer.ts` `signOne`). */
  const refusedAsExpired = () =>
    vi.fn(async (ids: readonly string[]) =>
      ids.map(
        (id): WriteResult => ({
          kind: "refused",
          id,
          errors: [{ code: "STAGED_WRITE_EXPIRED", message: "garbage-collected unlanded", field: null }],
        }),
      ),
    );

  it("its sweep removes the row and raises no card, and still raises one for an act that expired", async () => {
    states = { "w-1": "EXPIRED", "w-2": "EXPIRED", "w-3": "EXPIRED" };
    withdrawn = new Set(["w-1", "w-3"]);
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, name: "withdrawn" });
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, name: "expired", retry: staged(["w-2"]) });
    // One write of it had expired before the rest was withdrawn.
    await addDidntSignRow("acct-1", { ...HALF_SIGNED, name: "both", retry: staged(["w-2", "w-3"]) });
    expect((await sweep()).map((card) => card.name)).toEqual(["expired"]);
    expect(await rows()).toEqual([]);
  });

  it("its Retry removes the row, says nothing, raises no card and stages nothing", async () => {
    states = { "w-1": "EXPIRED" };
    withdrawn.add("w-1");
    await addDidntSignRow("acct-1", HALF_SIGNED);
    const { writeSigner } = mount(refusedAsExpired());
    fireEvent.click(await screen.findByTestId(RETRY));
    await screen.findByTestId("didntSign.empty");
    nothingSaid();
    expect(await readExpiredCards("acct-1")).toEqual([]);
    expect(writeSigner.signAgain).toHaveBeenCalledTimes(1);
    expect(writeSigner.sign).not.toHaveBeenCalled();
    expect(writeSigner.signStaged).not.toHaveBeenCalled();
  });

  it("its Retry with no answer, the write withdrawn meanwhile: the same", async () => {
    states = { "w-1": "EXPIRED" };
    withdrawn.add("w-1");
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount(vi.fn(async (ids: readonly string[]) => ids.map((id): WriteResult => ({ kind: "failed", id, cause: new Error("offline") }))));
    fireEvent.click(await screen.findByTestId(RETRY));
    await screen.findByTestId("didntSign.empty");
    nothingSaid();
  });

  it("its Retry on an act that expired by itself reads as before", async () => {
    states = { "w-1": "EXPIRED" };
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount(refusedAsExpired());
    fireEvent.click(await screen.findByTestId(RETRY));
    expect(await screen.findByText("That didn't sign.")).toBeInTheDocument();
    expect(await rows()).toHaveLength(1);
  });
});

// Another tab's sign-in or sign-out is in the shared storage before this tab hears of it.
describe("a press whose account is not the one signed in", () => {
  it.each([
    ["another account", () => localStorage.setItem("cogra.activeAccount", "acct-2")],
    [
      "nobody",
      () => {
        localStorage.removeItem("cogra.refreshToken");
        localStorage.removeItem("cogra.activeAccount");
      },
    ],
  ])("%s at the press: nothing is asked and nothing is dropped", async (_who, change) => {
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    const drop = await screen.findByTestId(DROP);
    change();
    fireEvent.click(drop);
    await settled();
    expect(asked).toEqual([]);
    expect(sent).toEqual([]);
    await nothingDropped();
  });

  it("another account while the server is asked: the yes is the presser's, whose act goes and no other's", async () => {
    await park("w-1", "acct-2");
    await addDidntSignRow("acct-1", HALF_SIGNED);
    await addDidntSignRow("acct-2", HALF_SIGNED);
    meanwhile = async () => localStorage.setItem("cogra.activeAccount", "acct-2");
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await waitFor(async () => expect(await rows()).toEqual([]));
    await settled();
    expect(sent).toHaveLength(1);
    expect(await parked()).toEqual(["acct-2/w-1"]);
    expect(await listDidntSignRows("acct-2")).toHaveLength(1);
    nothingSaid();
  });
});

describe("a device that will not let go", () => {
  it("material that cannot be emptied keeps the row, says nothing on the page, and a later press drops it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const drop = IDBObjectStore.prototype.delete;
    let refuses = true;
    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (this: IDBObjectStore, key) {
      if (refuses && String(key).endsWith("/w-1")) throw new DOMException("no", "UnknownError");
      return drop.call(this, key);
    });
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await waitFor(() => expect(warn).toHaveBeenCalled());
    await settled();
    await nothingDropped();
    refuses = false;
    fireEvent.click(screen.getByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(await parked()).toEqual([]);
  });
});

// The row's key, so a test that reads it by place still names the page's own.
it("the control is the row's own part, keyed by the row's place", async () => {
  await addDidntSignRow("acct-1", HALF_SIGNED);
  mount();
  await screen.findByText(HALF_SIGNED.name);
  expect(within(screen.getByTestId(byNode("didntSign.unsigned", "1"))).getByTestId(DROP)).toBeInTheDocument();
});
