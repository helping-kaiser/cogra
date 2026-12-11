// A closed profile change and its `Didn't sign` row (SigningAfterClose.md:39-47;
// ProfileEditSeal.md:79-83; AvatarSeal.md:71-77; DidntSign.md:37-39; jakob
// 2026-12-11, seam 650 points 1-2): written down at Close, kept up to date as
// the signing goes on, resolved when it ends — never a row while the seal is
// open, never lost to a reload, never re-sent by itself.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { claimInFlightAsk, raiseExpiredCards, resetDidntSignSyncForTests } from "@/lib/didnt-sign/didnt-sign-sync";
import {
  addDidntSignRow,
  listDidntSignRows,
  reloadDidntSignForTests,
  resolveDidntSignInFlight,
  type WriteFate,
} from "@/lib/didnt-sign/rows";
import { tokenStore } from "@/lib/session/token-store";
import type { Expectation } from "@/lib/signing/intent";
import { resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";

import {
  closeProfileChangeSeal,
  PROFILE_CHANGE_FEEDER,
  profileChangeRowsSettledForTests,
  readProfileChange,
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
  it("a failure is the seal's own, never a row (DidntSign.md:13)", async () => {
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

  it("expired: the entry goes, no row — the feed's card is the change's (ProfileEditSeal.md:87)", async () => {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await change.answer({ kind: "expired" });
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem("cogra.profileChangeFate.acct-a") ?? "{}").expiredAt).toEqual(
      expect.any(Number),
    );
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

  it("the server refusing its picture: One picture didn't upload. with no Retry (DidntSign.md:37)", async () => {
    const change = driven(PICTURE_ROW);
    closeProfileChangeSeal();
    await change.answer({ kind: "dropped", refused: true });
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("pictureRefused");
    expect(row.retry).toEqual({ kind: "none" });
  });

  it("the refused picture's row leaves at the next profile change, and no other row does (DidntSign.md:39)", async () => {
    await addDidntSignRow("acct-a", {
      kind: "profileChange",
      name: "Ada",
      mark: PICTURE_ROW.mark,
      pressedAt: 1,
      state: "pictureRefused",
      retry: { kind: "none" },
    });
    await addDidntSignRow("acct-a", {
      kind: "profileChange",
      name: "Ada",
      mark: PICTURE_ROW.mark,
      pressedAt: 2,
      retry: { kind: "staged", writeIds: ["w-old"], expectation: EXPECTED },
    });
    await addDidntSignRow("acct-b", {
      kind: "profileChange",
      name: "Bo",
      mark: PICTURE_ROW.mark,
      pressedAt: 1,
      state: "pictureRefused",
      retry: { kind: "none" },
    });
    const change = driven(EDIT_ROW);
    await change.answer({ kind: "taken" });
    await vi.waitFor(async () => expect((await listDidntSignRows("acct-a")).map((row) => row.state)).toEqual(["failed"]));
    expect((await listDidntSignRows("acct-b")).map((row) => row.state)).toEqual(["pictureRefused"]);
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
    expect(JSON.parse(window.localStorage.getItem("cogra.profileChangeFate.acct-a") ?? "{}").expiredAt).toEqual(
      expect.any(Number),
    );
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
