// `Drop it` (DidntSign.md:67, :83, :85, :87; jakob 2026-12-28, answers 143):
// where it stands, what a press checks before it empties anything, and what is
// left on this device afterwards. The rows, the parked handshakes, the marks
// and the session are the real stores; the server's answers are scripted.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readExpiredCards } from "@/lib/didnt-sign/expired-cards";
import { resetDidntSignRetryForTests } from "@/lib/didnt-sign/retry";
import {
  addDidntSignRow,
  listDidntSignRows,
  removeDidntSignRow,
  updateDidntSignRow,
  type NewDidntSignRow,
} from "@/lib/didnt-sign/rows";
import { createIdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import { createCarriedExpectationStore } from "@/lib/signing/carried";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { byNode } from "@/test/data-node";
import { settleFetches } from "@/test/fetch";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";

import { DidntSignView, NO_WORD_BACK_ROW } from "./didnt-sign-view";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

/** What the server says of each write; null a write it no longer knows, `UNREACHABLE` no answer. */
let states: Record<string, string | null> = {};
/** The writes asked after, in order. */
let asked: string[] = [];
/** Runs while the server is asked, before it answers. */
let meanwhile: (id: string) => Promise<void> = async () => {};
startMswServer(
  gqlLink.query("StagedWrite", async ({ variables }) => {
    const id = String(variables.id);
    asked.push(id);
    await meanwhile(id);
    const state = id in states ? states[id] : "AWAITING_APPROVAL";
    if (state === "UNREACHABLE") return HttpResponse.error();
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

function mount(signAgain: WriteSigner["signAgain"] = vi.fn(async () => [])) {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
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
  states = {};
  asked = [];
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
    expect(rowNamed(HALF_SIGNED.name).queryAllByTestId(DROP)).toHaveLength(stands ? 1 : 0);
  });

  it("the row says nothing of it from before the signing on, so a page closed meanwhile claims nothing", async () => {
    let atSigning: unknown = "not asked";
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount(
      vi.fn(async (ids: readonly string[]) => {
        atSigning = (await rows())[0]!.approvalNeverLeft;
        return ids.map((id): WriteResult => ({ kind: "failed", id, cause: new Error("offline") }));
      }),
    );
    expect(await screen.findByTestId(DROP)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(RETRY));
    await screen.findByText("That didn't sign.");
    expect(atSigning).toBeUndefined();
    expect(screen.queryByTestId(DROP)).toBeNull();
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
    expect(asked).toEqual(["w-1", "w-2", "w-3"]);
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
    expect(asked).toEqual(["w-1"]);
    nothingSaid();
  });

  it("the material goes before the row, so no moment has the act sendable and its row gone", async () => {
    const order: string[] = [];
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
    expect(order).toEqual(["material", "row"]);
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
      await nothingDropped();
      held.clear();
      fireEvent.click(screen.getByTestId(DROP));
      await screen.findByTestId("didntSign.empty");
    } finally {
      if (original === undefined) Reflect.deleteProperty(navigator, "locks");
      else Object.defineProperty(navigator, "locks", original);
    }
  });

  it("another tab's Retry got no word back while the server was asked: nothing is dropped", async () => {
    const id = await addDidntSignRow("acct-1", HALF_SIGNED);
    meanwhile = () => updateDidntSignRow("acct-1", id, { state: "noWordBack" });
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

describe("a press the server does not bear out", () => {
  it.each(["RELAYING", "LANDED", "EXPIRED", "CARRIED", "A_STATE_OF_A_LATER_SERVER", null])(
    "%s: nothing is dropped, the row keeps its Retry and loses the control",
    async (state) => {
      states = { "w-1": state };
      await addDidntSignRow("acct-1", HALF_SIGNED);
      mount();
      fireEvent.click(await screen.findByTestId(DROP));
      await waitFor(() => expect(screen.queryByTestId(DROP)).toBeNull());
      await settled();
      await nothingDropped();
      expect((await rows())[0]!.state).toBe("failed");
      expect(screen.getByTestId(RETRY)).toBeInTheDocument();
    },
  );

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

  // The press asks by the signer's own notion of a state no approval has reached
  // (its `UNSEALED` and `stillUnapproved`); a change there must be read here.
  it("the states a press accepts are the signer's, a carried write aside", async () => {
    const signer = readFileSync(join(process.cwd(), "src", "lib", "signing", "write-signer.ts"), "utf8");
    expect(signer).toContain('new Set(["CARRIED", "AWAITING_PRE_SIGN", "SEALING"]);');
    expect(signer).toContain('UNSEALED.has(current.state) || current.state === "AWAITING_APPROVAL"');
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
    states = { "w-1": "UNREACHABLE" };
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await settled();
    expect(asked).toEqual(["w-1"]);
    await nothingDropped();
    expect(screen.queryByTestId("didntSign.unsigned.state")).toBeNull();
    states = {};
    fireEvent.click(screen.getByTestId(DROP));
    await screen.findByTestId("didntSign.empty");
    expect(await parked()).toEqual([]);
  });

  it("a write carried with the application is not this press's to drop: its landing would refuse the whole batch", async () => {
    states = { "w-1": "AWAITING_PRE_SIGN" };
    const carried = createCarriedExpectationStore({ activeAccountId: () => "acct-1" });
    await carried.save("w-1", new Uint8Array([7]));
    try {
      await addDidntSignRow("acct-1", HALF_SIGNED);
      mount();
      fireEvent.click(await screen.findByTestId(DROP));
      await waitFor(() => expect(screen.queryByTestId(DROP)).toBeNull());
      await settled();
      await nothingDropped();
      expect(await carried.get("w-1")).not.toBeNull();
    } finally {
      await carried.clear("w-1");
    }
  });
});

describe("a press this browser's marks do not bear out", () => {
  it("an approval started since the page was drawn: nothing is dropped, and the control leaves", async () => {
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    const drop = await screen.findByTestId(DROP);
    mark("w-1");
    fireEvent.click(drop);
    await waitFor(() => expect(screen.queryByTestId(DROP)).toBeNull());
    await settled();
    expect(asked).toEqual([]);
    await nothingDropped();
    expect(screen.getByTestId(RETRY)).toBeInTheDocument();
  });

  it("an approval started while the server was asked: the same", async () => {
    await addDidntSignRow("acct-1", HALF_SIGNED);
    meanwhile = async () => mark("w-1");
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await waitFor(() => expect(screen.queryByTestId(DROP)).toBeNull());
    await settled();
    expect(asked).toEqual(["w-1"]);
    await nothingDropped();
  });

  it("a Resume that held the material already starts its approval as it is emptied: the row stays for its Retry", async () => {
    const drop = IDBObjectStore.prototype.delete;
    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (this: IDBObjectStore, key) {
      if (String(key).endsWith("/w-1")) mark("w-1");
      return drop.call(this, key);
    });
    await addDidntSignRow("acct-1", HALF_SIGNED);
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await waitFor(() => expect(screen.queryByTestId(DROP)).toBeNull());
    await settled();
    expect(await rows()).toHaveLength(1);
    expect(screen.getByTestId(RETRY)).toBeInTheDocument();
    nothingSaid();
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
    await nothingDropped();
  });

  it("another account while the server is asked: nothing is dropped", async () => {
    await addDidntSignRow("acct-1", HALF_SIGNED);
    meanwhile = async () => localStorage.setItem("cogra.activeAccount", "acct-2");
    mount();
    fireEvent.click(await screen.findByTestId(DROP));
    await waitFor(() => expect(asked).toEqual(["w-1"]));
    await settled();
    await nothingDropped();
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
