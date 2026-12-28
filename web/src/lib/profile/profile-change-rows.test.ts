// A closed profile change and its `Didn't sign` row (SigningAfterClose.md:47-55;
// ProfileEditSeal.md:81-85; AvatarSeal.md:73-79; DidntSign.md:53-55; jakob
// 2026-12-11, seam 650 points 1-2): written down at Close, kept up to date as
// the signing goes on, resolved when it ends — never a row while the seal is
// open, never lost to a reload, never re-sent by itself.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { claimInFlightAsk, raiseExpiredCards, resetDidntSignSyncForTests } from "@/lib/didnt-sign/didnt-sign-sync";
import { expiredCardsOf } from "@/lib/didnt-sign/expired-cards";
import { registerDidntSignKind, resetDidntSignRetryForTests } from "@/lib/didnt-sign/retry";
import {
  addDidntSignRow,
  listDidntSignRows,
  markDidntSignInFlight,
  reloadDidntSignForTests,
  resolveDidntSignInFlight,
  sweepDidntSignRows,
  UNSTAGED_ROW_WINDOW_MS,
  type DidntSignRetry,
  type WriteFate,
} from "@/lib/didnt-sign/rows";
import { tokenStore } from "@/lib/session/token-store";
import type { Expectation } from "@/lib/signing/intent";
import { resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";
import { readSignedProfile, resetSignedProfileForTests } from "./signed-profile";

import {
  closeProfileChangeSeal,
  noteProfileChangeTakenFromRow,
  noteProfileEditSignedAfresh,
  outcomeOf,
  PROFILE_CHANGE_FEEDER,
  PROFILE_EDIT_FEEDER,
  PROFILE_EDIT_KEPT_VERSION,
  profileChangeSuperseded,
  profileChangeRowsSettledForTests,
  readProfileChange,
  registerProfileChangeFateReader,
  resetProfileChangeForTests,
  signProfileChange,
  type KeptAsset,
  type ProfileChangeOutcome,
  type ProfileChangeRowSeed,
  type SigningProgress,
} from "./profile-change";

const EXPECTED: Expectation = { kind: "expectation", writes: [], netting: [] };
const ASSET: KeptAsset = { mediaId: "m-1", url: "https://media.test/m-1.webp", digest: "aa", mime: "image/webp" };
const BYTES = new Uint8Array([7, 7, 7]).buffer;

/** The picture's own seal: nothing staged before the press, the framed bytes kept. */
const PICTURE_ROW: ProfileChangeRowSeed = {
  name: "Ada",
  mark: { kind: "person", handle: "ada", avatarUrl: "https://media.test/old.webp" },
  kept: async () => ({ profileNode: "prof-ada", bytes: BYTES, mime: "image/webp", uploadDigest: "bb" }),
};
/** The edit's seal: staged before it opened, nothing else kept. */
const EDIT_ROW: ProfileChangeRowSeed = { name: "Ada", mark: { kind: "person", handle: "ada", avatarUrl: null } };

const signInAs = (account: string) =>
  tokenStore.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });

/** A signing whose legs the test drives: the progress it was handed, and its answer. */
function driven(row: ProfileChangeRowSeed) {
  let progress!: SigningProgress;
  let answer!: (outcome: ProfileChangeOutcome) => void;
  const signing = signProfileChange(
    (p) => {
      progress = p;
      return new Promise((resolve) => (answer = resolve));
    },
    { row },
  );
  return {
    signing,
    progress: () => progress,
    answer: async (outcome: ProfileChangeOutcome) => {
      answer(outcome);
      await signing;
      await profileChangeRowsSettledForTests();
    },
  };
}

/** Every entry of the account, in-flight ones included, as the next load would find them. */
async function entriesAfterReload(account: string, fate: (id: string) => Promise<WriteFate>) {
  reloadDidntSignForTests();
  return resolveDidntSignInFlight(account, fate);
}

beforeEach(() => signInAs("acct-a"));

afterEach(() => {
  resetProfileChangeForTests();
  resetCarriedSnackbarForTests();
  resetDidntSignSyncForTests();
  tokenStore.clear();
});

describe("while the seal stands open", () => {
  it("a failure is the seal's own, never a row (DidntSign.md:19)", async () => {
    const change = driven(PICTURE_ROW);
    await change.answer({ kind: "offline" });
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    reloadDidntSignForTests();
    expect(await resolveDidntSignInFlight("acct-a", async () => "open")).toEqual([]);
    expect(await listDidntSignRows("acct-a")).toEqual([]);
  });
});

describe("at Close while the change signs", () => {
  it("the change is written down at once, no row yet, the head's Signing… wait standing", async () => {
    driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await profileChangeRowsSettledForTests();
    expect(readProfileChange()).toEqual({ kind: "signing" });
    // An in-flight entry is no row: the page and the door card do not see it.
    expect(await listDidntSignRows("acct-a")).toEqual([]);
  });

  it("taken: the entry goes and nothing shows", async () => {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await change.answer({ kind: "taken" });
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    reloadDidntSignForTests();
    expect(await resolveDidntSignInFlight("acct-a", async () => "open")).toEqual([]);
    expect(await listDidntSignRows("acct-a")).toEqual([]);
  });

  it("expired: the entry goes, no row — the feed's card is the change's (ProfileEditSeal.md:89)", async () => {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await change.answer({ kind: "expired" });
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    expect(expiredCardsOf("acct-a").find((card) => card.kind === "profileChange")?.at).toEqual(expect.any(Number));
  });

  it("failing after its prepare answered: a Profile change row whose Retry is the same signing", async () => {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    change.progress().uploaded(ASSET);
    change.progress().staged(["w-1"], EXPECTED);
    await change.answer({ kind: "offline" });
    const rows = await listDidntSignRows("acct-a");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "profileChange",
      name: "Ada",
      mark: { kind: "person", handle: "ada" },
      state: "failed",
      retry: { kind: "staged", writeIds: ["w-1"], expectation: EXPECTED },
    });
    expect(readProfileChange()).toBeNull();
  });

  it("the edit's seal, staged before the press: its row asks that signing again", async () => {
    const change = driven(EDIT_ROW);
    change.progress().staged(["w-edit"], EXPECTED);
    closeProfileChangeSeal();
    await change.answer({ kind: "writeRule" });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.retry).toEqual({ kind: "staged", writeIds: ["w-edit"], expectation: EXPECTED });
  });

  it("its upload failing after Close: an unstaged row keeping the framed bytes, no asset", async () => {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await change.answer({ kind: "dropped" });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("failed");
    expect(row.retry.kind).toBe("unstaged");
    if (row.retry.kind !== "unstaged") return;
    expect(row.retry.payload.feeder).toBe(PROFILE_CHANGE_FEEDER);
    const data = row.retry.payload.data as { bytes: ArrayBuffer; asset: unknown; profileNode: string };
    expect(Array.from(new Uint8Array(data.bytes))).toEqual([7, 7, 7]);
    expect(data.asset).toBeNull();
    expect(data.profileNode).toBe("prof-ada");
  });

  it("refused before anything was staged, its picture up: the row keeps the asset, so a Retry never uploads again", async () => {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    change.progress().uploaded(ASSET);
    await change.answer({ kind: "writeRule" });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.retry.kind === "unstaged" && (row.retry.payload.data as { asset: KeptAsset }).asset).toEqual(ASSET);
  });

  // DidntSign.md:77, AvatarSeal.md:91, SigningAfterClose.md:61 (jakob 2026-12-17):
  // the limit past the bounded re-sends, the seal closed: Limit reached for
  // now. WITH the change's Retry, a fresh signing, nothing of it staged.
  it("didntsign_md_77_the_upload_limited_after_close_reads_the_limit_with_retry", async () => {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await change.answer({ kind: "dropped", limited: true });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("uploadLimited");
    expect(row.retry.kind).toBe("unstaged");
  });

  it("the server refusing its picture: One picture didn't upload. with no Retry (DidntSign.md:53)", async () => {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await change.answer({ kind: "dropped", refused: true });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("pictureRefused");
    expect(row.retry).toEqual({ kind: "none" });
  });

});

// DidntSign.md:61 (jakob 2026-12-11): the row reads `Can't reach the server —
// this may or may not have gone through.` GIVEN the act's approval got no word
// back, before or after its surface closed. A closed change that ends with no
// answer is asked after ONCE, its staged writes' fates read; nothing is signed
// or sent by the ask (SigningAfterClose.md:39).
describe("a closed change that ends with no answer", () => {
  let asked: string[];
  let unregister: () => void;
  const lend = (fates: Record<string, WriteFate | Error>) => {
    asked = [];
    unregister = registerProfileChangeFateReader(async (id) => {
      asked.push(id);
      const fate = fates[id] ?? "open";
      if (fate instanceof Error) throw fate;
      return fate;
    });
  };
  afterEach(() => unregister?.());

  /** A closed picture change whose prepare staged `writeIds`, then answered `outcome`. */
  async function closedWith(outcome: ProfileChangeOutcome, writeIds: string[] | null = ["w-1", "w-2"]) {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    change.progress().uploaded(ASSET);
    if (writeIds !== null) change.progress().staged(writeIds, EXPECTED);
    await change.answer(outcome);
    return change;
  }

  it("its approval left with no answer: the row reads no word back, its Retry the same signing", async () => {
    lend({ "w-1": "unconfirmed", "w-2": "unconfirmed" });
    await closedWith({ kind: "offline" });
    expect(asked).toEqual(["w-1", "w-2"]);
    const [row] = await listDidntSignRows("acct-a");
    expect(row).toMatchObject({
      state: "noWordBack",
      retry: { kind: "staged", writeIds: ["w-1", "w-2"], expectation: EXPECTED },
    });
  });

  it("never sent, its writes still awaiting their approval: the plain row", async () => {
    lend({ "w-1": "open", "w-2": "open" });
    await closedWith({ kind: "offline" });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("failed");
    expect(row.retry.kind).toBe("staged");
  });

  it("never staged, so never sent: the plain row, and nothing is asked", async () => {
    lend({});
    await closedWith({ kind: "offline" }, null);
    expect(asked).toEqual([]);
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("failed");
    expect(row.retry.kind).toBe("unstaged");
  });

  it("the fates unreadable, still offline: the plain row, as before (the law names no sentence for it)", async () => {
    lend({ "w-1": new Error("offline"), "w-2": "unknown" });
    await closedWith({ kind: "offline" });
    expect(asked).toEqual(["w-1", "w-2"]);
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("failed");
  });

  // DidntSign.md:61, :65: known to have left with no word back, the row reads
  // so even where the server cannot be asked.
  it("known to have got no word back, the fates unreadable: the row still reads no word back", async () => {
    lend({ "w-1": "unknown", "w-2": "unknown" });
    await closedWith(
      outcomeOf([
        { kind: "refused", id: "w-1", errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN", message: "", field: null }] },
      ]),
    );
    expect(asked).toEqual(["w-1", "w-2"]);
    const [row] = await listDidntSignRows("acct-a");
    expect(row).toMatchObject({ state: "noWordBack", retry: { kind: "staged", writeIds: ["w-1", "w-2"] } });
  });

  it("taken after all: no row, and its writes kept for the feed's card", async () => {
    lend({ "w-1": "taken", "w-2": "taken" });
    await closedWith({ kind: "offline" });
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    reloadDidntSignForTests();
    expect(await resolveDidntSignInFlight("acct-a", async () => "open")).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem("cogra.profileChangeFate.acct-a") ?? "{}").watching).toEqual([
      ["w-1", "w-2"],
    ]);
  });

  it("expired meanwhile: no row, the feed's card (ProfileEditSeal.md:89)", async () => {
    lend({ "w-1": "expired", "w-2": "unconfirmed" });
    await closedWith({ kind: "offline" });
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    expect(expiredCardsOf("acct-a").find((card) => card.kind === "profileChange")?.at).toEqual(expect.any(Number));
  });

  it("an answered refusal is never asked after: the plain row", async () => {
    lend({ "w-1": "unconfirmed", "w-2": "unconfirmed" });
    await closedWith({ kind: "writeRule" });
    expect(asked).toEqual([]);
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("failed");
  });

  it("taken by the signing itself is never asked after", async () => {
    lend({});
    await closedWith({ kind: "taken" });
    expect(asked).toEqual([]);
    expect(await listDidntSignRows("acct-a")).toEqual([]);
  });

  it("while the seal stands open, no answer is the seal's own: nothing is asked, no row", async () => {
    lend({ "w-1": "unconfirmed" });
    const change = driven(PICTURE_ROW);
    change.progress().staged(["w-1"], EXPECTED);
    await change.answer({ kind: "offline" });
    expect(asked).toEqual([]);
    expect(await listDidntSignRows("acct-a")).toEqual([]);
  });
});

/** An older profile change's row of `account`, pressed at `pressedAt`. */
function olderRow(
  account: string,
  pressedAt: number,
  state: "failed" | "failedAgain" | "noWordBack" | "pictureRefused",
  retry: DidntSignRetry,
) {
  return addDidntSignRow(account, { kind: "profileChange", name: "Ada", mark: PICTURE_ROW.mark, pressedAt, state, retry });
}

const UNSTAGED: DidntSignRetry = {
  kind: "unstaged",
  payload: { feeder: PROFILE_CHANGE_FEEDER, version: 1, data: { profileNode: null } },
};

describe("a newer profile change takes every older one's row with it (jakob 2026-12-15; DidntSign.md:55)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("at its press: every older profile change of the account leaves — every state, staged or not, entries in flight too — and nothing else", async () => {
    await olderRow("acct-a", 1, "pictureRefused", { kind: "none" });
    await olderRow("acct-a", 2, "failed", { kind: "staged", writeIds: ["w-old"], expectation: EXPECTED });
    await olderRow("acct-a", 3, "failedAgain", UNSTAGED);
    await olderRow("acct-a", 4, "noWordBack", { kind: "staged", writeIds: ["w-nwb"], expectation: EXPECTED });
    // An older change an earlier load left in flight, not yet asked after.
    await markDidntSignInFlight("acct-a", { kind: "profileChange", name: "Ada", mark: PICTURE_ROW.mark, pressedAt: 5, retry: UNSTAGED });
    await addDidntSignRow("acct-a", { kind: "post", name: "A post", mark: { kind: "cover", url: null }, pressedAt: 6, retry: UNSTAGED });
    // The round-87 rows of other kinds and states: a walk-back, and a post
    // refused for its citation (DidntSign.md:15, :45). Never this drop's.
    await addDidntSignRow("acct-a", {
      kind: "walkBack",
      name: "A walk-back",
      mark: { kind: "cover", url: null },
      pressedAt: 7,
      retry: { kind: "staged", writeIds: ["w-walk"], expectation: EXPECTED },
    });
    await addDidntSignRow("acct-a", {
      kind: "post",
      name: "A cited post",
      mark: { kind: "cover", url: null },
      pressedAt: 8,
      state: "citationRefused",
      retry: { kind: "none" },
    });
    await olderRow("acct-b", 1, "failed", { kind: "staged", writeIds: ["w-b"], expectation: EXPECTED });

    driven(EDIT_ROW);
    // Superseded from the press on, before any row has left.
    expect(profileChangeSuperseded("acct-a", 4)).toBe(true);
    expect(profileChangeSuperseded("acct-b", 1)).toBe(false);
    const others = [
      ["post", "citationRefused"],
      ["walkBack", "failed"],
      ["post", "failed"],
    ];
    const standing = async (account: string) =>
      (await listDidntSignRows(account)).map((row) => [row.kind, row.state]);
    await vi.waitFor(async () => expect(await standing("acct-a")).toEqual(others));
    expect((await listDidntSignRows("acct-b")).map((row) => row.kind)).toEqual(["profileChange"]);
    // The entry left in flight is gone too: the next load finds nothing to ask after.
    const fate = vi.fn(async (): Promise<WriteFate> => "open");
    await entriesAfterReload("acct-a", fate);
    expect(await standing("acct-a")).toEqual(others);
  });

  // The round's hour rule (DidntSign.md:31; `HOURLY_KINDS`) expires a profile
  // change's row past its hour into the did-not-land card. A superseded row
  // is decided FIRST: it leaves with no card, whatever its age.
  it("a superseded row past its hour leaves with no did-not-land card: superseded decides before the hour rule", async () => {
    resetDidntSignRetryForTests();
    registerDidntSignKind("profileChange", {
      snackbar: "",
      superseded: (account, row) => profileChangeSuperseded(account, row.pressedAt),
    });
    const now = vi.spyOn(Date, "now").mockReturnValue(10 * UNSTAGED_ROW_WINDOW_MS);
    // Written after the press (a straggler), so the sweep is what decides.
    window.localStorage.setItem("cogra.profileChangePressed.acct-a", String(5 * UNSTAGED_ROW_WINDOW_MS));
    await olderRow("acct-a", 1, "failed", { kind: "staged", writeIds: ["w-open"], expectation: EXPECTED });
    await olderRow("acct-a", 2, "failed", UNSTAGED);
    const expired = await sweepDidntSignRows("acct-a", async () => "open", now());
    raiseExpiredCards("acct-a", expired);
    expect(expired).toEqual([]);
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    expect(window.localStorage.getItem("cogra.profileChangeFate.acct-a")).toBeNull();
    resetDidntSignRetryForTests();
  });

  it("the newer change's own entry stays: failing after its Close, it is the one row", async () => {
    await olderRow("acct-a", 1, "failed", UNSTAGED);
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await change.answer({ kind: "offline" });
    await vi.waitFor(async () => expect(await listDidntSignRows("acct-a")).toHaveLength(1));
    const [row] = await listDidntSignRows("acct-a");
    expect(row.pressedAt).toBeGreaterThan(1);
    expect(profileChangeSuperseded("acct-a", row.pressedAt)).toBe(false);
  });

  it("an older change still signing when a newer one is pressed never becomes a row", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    const older = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await profileChangeRowsSettledForTests();
    now.mockReturnValue(2_000);
    const newer = driven(EDIT_ROW);
    await older.answer({ kind: "offline" });
    await newer.answer({ kind: "offline" });
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    reloadDidntSignForTests();
    expect(await resolveDidntSignInFlight("acct-a", async () => "open")).toEqual([]);
    expect(await listDidntSignRows("acct-a")).toEqual([]);
  });

  it("pressed in another tab after this one's entry was written: this older change fails into no row", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    const older = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await profileChangeRowsSettledForTests();
    // Another tab's press: its moment reaches this tab through storage alone.
    now.mockReturnValue(2_000);
    window.localStorage.setItem("cogra.profileChangePressed.acct-a", "2000");
    await older.answer({ kind: "offline" });
    expect(await listDidntSignRows("acct-a")).toEqual([]);
  });

  it("taken, it takes an older row written after its press (another tab's runner) with it", async () => {
    const change = driven(EDIT_ROW);
    await vi.waitFor(() => expect(profileChangeSuperseded("acct-a", 1)).toBe(true));
    await olderRow("acct-a", 1, "failed", UNSTAGED);
    await change.answer({ kind: "taken" });
    await vi.waitFor(async () => expect(await listDidntSignRows("acct-a")).toEqual([]));
  });

  it("a row signed from Didn't sign and taken takes the rows of changes pressed before it, never a later one", async () => {
    await olderRow("acct-a", 1, "failed", UNSTAGED);
    const middleId = await olderRow("acct-a", 2, "failed", { kind: "staged", writeIds: ["w-2"], expectation: EXPECTED });
    await olderRow("acct-a", 3, "failed", UNSTAGED);
    const middle = (await listDidntSignRows("acct-a")).find((row) => row.id === middleId)!;
    noteProfileChangeTakenFromRow("acct-a", middle);
    await vi.waitFor(async () =>
      expect((await listDidntSignRows("acct-a")).map((row) => row.pressedAt)).toEqual([3, 2]),
    );
    expect(profileChangeSuperseded("acct-a", 1)).toBe(true);
    expect(profileChangeSuperseded("acct-a", 3)).toBe(false);
  });

  it("the old row's did-not-land card is never raised: it was superseded, not expired", async () => {
    resetDidntSignRetryForTests();
    registerDidntSignKind("profileChange", {
      snackbar: "",
      superseded: (account, row) => profileChangeSuperseded(account, row.pressedAt),
    });
    await olderRow("acct-a", 1, "failed", { kind: "staged", writeIds: ["w-old"], expectation: EXPECTED });
    const change = driven(EDIT_ROW);
    await change.answer({ kind: "taken" });
    // A straggler written after the press, as a tab closed before the drop would leave it.
    await olderRow("acct-a", 1, "failed", { kind: "staged", writeIds: ["w-old"], expectation: EXPECTED });
    // The newer change's prepare superseded the old write on the server: it reads expired.
    const fate = vi.fn(async (): Promise<WriteFate> => "expired");
    const expired = await sweepDidntSignRows("acct-a", fate);
    raiseExpiredCards("acct-a", expired);
    expect(expired).toEqual([]);
    expect(fate).not.toHaveBeenCalled();
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    expect(window.localStorage.getItem("cogra.profileChangeFate.acct-a")).toBeNull();
    resetDidntSignRetryForTests();
  });
});

describe("reloaded while the closed change was still signing (seam 650 point 1)", () => {
  it("staged and landed meanwhile: the next load asks once and nothing shows", async () => {
    const change = driven(EDIT_ROW);
    change.progress().staged(["w-1"], EXPECTED);
    closeProfileChangeSeal();
    await profileChangeRowsSettledForTests();
    void change;
    const fate = vi.fn(async (): Promise<WriteFate> => "taken");
    expect(await entriesAfterReload("acct-a", fate)).toEqual([]);
    expect(fate).toHaveBeenCalledTimes(1);
    expect(await listDidntSignRows("acct-a")).toEqual([]);
  });

  it("staged and not landed: a row the reader retries, nothing re-sent by itself; asked once per load", async () => {
    const change = driven(EDIT_ROW);
    change.progress().staged(["w-1"], EXPECTED);
    closeProfileChangeSeal();
    await profileChangeRowsSettledForTests();
    void change;
    reloadDidntSignForTests();
    resetDidntSignSyncForTests();
    const fate = vi.fn(async (): Promise<WriteFate> => "unconfirmed");
    expect(claimInFlightAsk("acct-a")).toBe(true);
    await resolveDidntSignInFlight("acct-a", fate);
    expect(claimInFlightAsk("acct-a")).toBe(false);
    expect(fate).toHaveBeenCalledTimes(1);
    const rows = await listDidntSignRows("acct-a");
    expect(rows.map((row) => [row.kind, row.state])).toEqual([["profileChange", "noWordBack"]]);
    expect(rows[0].retry).toEqual({ kind: "staged", writeIds: ["w-1"], expectation: EXPECTED });
    // A second resolve in the same load finds nothing left to ask after.
    await resolveDidntSignInFlight("acct-a", fate);
    expect(fate).toHaveBeenCalledTimes(1);
  });

  it("nothing staged yet (the picture still going up): a row keeping the bytes, no server read", async () => {
    driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await profileChangeRowsSettledForTests();
    const fate = vi.fn(async (): Promise<WriteFate> => "open");
    expect(await entriesAfterReload("acct-a", fate)).toEqual([]);
    expect(fate).not.toHaveBeenCalled();
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("failed");
    expect(row.retry.kind).toBe("unstaged");
  });

  it("expired meanwhile: the change's did-not-land card, never a row", async () => {
    const change = driven(EDIT_ROW);
    change.progress().staged(["w-1"], EXPECTED);
    closeProfileChangeSeal();
    await profileChangeRowsSettledForTests();
    void change;
    const expired = await entriesAfterReload("acct-a", async () => "expired");
    raiseExpiredCards("acct-a", expired);
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    expect(expiredCardsOf("acct-a").find((card) => card.kind === "profileChange")?.at).toEqual(expect.any(Number));
  });
});

describe("another account sees nothing of it (SignOutConfirm.md:41)", () => {
  it("A's closed change failing: no row and no entry under B, before or after a reload", async () => {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    signInAs("acct-b");
    await change.answer({ kind: "offline" });
    expect(await listDidntSignRows("acct-b")).toEqual([]);
    reloadDidntSignForTests();
    expect(await resolveDidntSignInFlight("acct-b", async () => "open")).toEqual([]);
    expect(await listDidntSignRows("acct-b")).toEqual([]);
    expect(await listDidntSignRows("acct-a")).toHaveLength(1);
  });
});

// THE GATED EDIT'S ROW (ProfileEditSeal.md:21; DidntSign.md:33, :53, :77): it
// keeps the fields pressed WITH the picture's bytes under its own feeder, or
// nothing at all — never a Retry that signs the fields alone.
describe("the gated edit's row", () => {
  const FIELDS = { displayName: "CoGra", bio: "Curious.", websiteUrl: null };
  const gatedRow = (bytes: ArrayBuffer | null): ProfileChangeRowSeed => ({
    ...EDIT_ROW,
    keptEdit: async () =>
      bytes === null ? null : { profileNode: "prof-ada", fields: FIELDS, bytes, mime: "image/webp", uploadDigest: "bb" },
  });

  it("didntsign_md_77_gated_edit_closed_limited_keeps_fields_and_bytes", async () => {
    const change = driven(gatedRow(BYTES));
    closeProfileChangeSeal();
    await change.answer({ kind: "dropped", limited: true });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("uploadLimited");
    expect(row.retry).toEqual({
      kind: "unstaged",
      payload: {
        feeder: PROFILE_EDIT_FEEDER,
        version: PROFILE_EDIT_KEPT_VERSION,
        // Custody's structured clone may hand back another realm's buffer.
        data: { profileNode: "prof-ada", fields: FIELDS, bytes: expect.anything(), mime: "image/webp", uploadDigest: "bb", asset: null },
      },
    });
    const data = row.retry.kind === "unstaged" ? (row.retry.payload.data as { bytes: ArrayBuffer }) : null;
    expect(Array.from(new Uint8Array(data?.bytes ?? new ArrayBuffer(0)))).toEqual([7, 7, 7]);
  });

  it("didntsign_md_33_gated_edit_closed_failed_upload_has_retry", async () => {
    const change = driven(gatedRow(BYTES));
    closeProfileChangeSeal();
    await change.answer({ kind: "dropped" });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("failed");
    expect(row.retry.kind === "unstaged" && row.retry.payload.feeder).toBe(PROFILE_EDIT_FEEDER);
  });

  it("didntsign_md_53_gated_edit_closed_refused_no_retry", async () => {
    const change = driven(gatedRow(BYTES));
    closeProfileChangeSeal();
    await change.answer({ kind: "dropped", refused: true });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("pictureRefused");
    expect(row.retry).toEqual({ kind: "none" });
  });

  it("gated_edit_closed_after_upload_keeps_asset", async () => {
    const change = driven(gatedRow(BYTES));
    closeProfileChangeSeal();
    change.progress().uploaded(ASSET);
    await change.answer({ kind: "offline" });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.retry.kind === "unstaged" && (row.retry.payload.data as { asset: KeptAsset }).asset).toEqual(ASSET);
  });

  it("gated_edit_staged_retry_is_the_batch: once staged, the row asks that same signing, never the kept content", async () => {
    const change = driven(gatedRow(BYTES));
    closeProfileChangeSeal();
    change.progress().uploaded(ASSET);
    change.progress().staged(["w-edit"], EXPECTED);
    await change.answer({ kind: "offline" });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.retry).toEqual({ kind: "staged", writeIds: ["w-edit"], expectation: EXPECTED });
  });

  it("orchestrator_rule_gated_edit_closed_before_framing_has_no_retry", async () => {
    const change = driven(gatedRow(null));
    closeProfileChangeSeal();
    await change.answer({ kind: "dropped", limited: true });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.retry).toEqual({ kind: "none" });
  });

  it("orchestrator_rule_gated_edit_with_empty_bytes_has_no_retry", async () => {
    const change = driven(gatedRow(new ArrayBuffer(0)));
    closeProfileChangeSeal();
    await change.answer({ kind: "dropped" });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.retry).toEqual({ kind: "none" });
  });
});

// DidntSign.md:37 / ProfileEditSeal.md:45: the edit's row taken from its
// Retry wears the whole change at once, its fields and its new picture.
describe("the gated edit signed afresh from its row", () => {
  afterEach(() => resetSignedProfileForTests());

  it("lays its fields and its picture on the head, and keeps its writes for the feed's card", () => {
    noteProfileEditSignedAfresh(
      "acct-a",
      { profileNode: "prof-ada", fields: { displayName: "CoGra", bio: "Curious.", websiteUrl: null }, asset: ASSET },
      ["w-edit"],
    );
    expect(readSignedProfile("prof-ada")).toEqual({
      displayName: "CoGra",
      bio: "Curious.",
      websiteUrl: null,
      avatar: { id: ASSET.mediaId, url: ASSET.url },
    });
    expect(JSON.parse(window.localStorage.getItem("cogra.profileChangeFate.acct-a") ?? "{}").watching).toEqual([["w-edit"]]);
  });
});
