// The profile change as a `Didn't sign` feeder (seam 650 point 2; DidntSign.md
// :25, :37): a first try is recognised by its canonical proposal, never by its
// family; a Retry uploads at most once and signs a staged change only through
// `signAgain`; a refused picture's row loses its Retry. And the store's sweep
// asks this feeder before it expires a row with nothing staged.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { failed, success, type Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { fromHex, toBase64 } from "@/lib/crypto/bytes";
import { COGRA_GUILD_KEY, decodeEnvelope, encodeEnvelope, type EnvelopeValue } from "@/lib/crypto/envelope";
import { Proposal } from "@/lib/crypto/handshake";
import { decodeProposal, encodeProposal } from "@/lib/crypto/wire";
import {
  registerDidntSignFeeder,
  resetDidntSignRetryForTests,
  retryDidntSignRow,
  type DidntSignFeeder,
} from "@/lib/didnt-sign/retry";
import {
  addDidntSignRow,
  listDidntSignRows,
  sweepDidntSignRows,
  UNSTAGED_ROW_WINDOW_MS,
  updateDidntSignRow,
  type DidntSignRow,
} from "@/lib/didnt-sign/rows";
import { tokenStore } from "@/lib/session/token-store";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";

import type { PictureUpload } from "./avatar-upload";
import {
  PROFILE_CHANGE_FEEDER,
  PROFILE_CHANGE_KEPT_VERSION,
  profileChangeSuperseded,
  signProfileChange,
  type ProfileChangeKept,
} from "./profile-change";
import { keptExpectation, keptOf, profileChangeFeeder, type ProfileChangeFeederDeps } from "./profile-change-feeder";

// ---- a picture-only change's canonical proposal, from the Rust reference ----

type Vectors = {
  cases: {
    case: string;
    batch: string[];
    expectation: {
      writes: { payload: "empty" | { profile?: { node: string; avatar: { state: string; asset?: { digest: string; mime: string; uploadDigest: string } } } } }[];
    };
  }[];
};
const vectors = JSON.parse(
  readFileSync(join(process.cwd(), "..", "intent-vectors.json"), "utf-8"),
) as Vectors;
const accepted = vectors.cases.find((c) => c.case === "a profile update on this device's own profile")!;
const vectorProfile = (accepted.expectation.writes[0].payload as { profile: NonNullable<unknown> }).profile as {
  node: string;
  avatar: { asset: { digest: string; mime: string; uploadDigest: string } };
};
const stanceCase = vectors.cases.find((c) => c.batch.length === 1 && c.expectation.writes[0].payload === "empty")!;

/**
 * The vector's own profile update with its text fields taken out — the
 * picture-only change `prepareAvatarChange` stages — re-encoded canonically.
 */
function pictureOnlyProposal(): string {
  const original = decodeProposal(fromHex(accepted.batch[0]));
  const envelope = decodeEnvelope(original.payload);
  const extensions = envelope.extensions.map(([key, value]): readonly [bigint, EnvelopeValue] => {
    if (key !== COGRA_GUILD_KEY || value.kind !== "map") return [key, value];
    return [key, { kind: "map", entries: value.entries.filter(([field]) => field !== 7n && field !== 8n && field !== 9n) }];
  });
  const payload = encodeEnvelope({ ...envelope, extensions });
  return toBase64(encodeProposal(new Proposal(original.body, payload, original.deps)));
}

const PICTURE_ONLY = pictureOnlyProposal();
const STANCE = toBase64(fromHex(stanceCase.batch[0]));
const MEDIA_ID = "media-1";
const ASSET = {
  mediaId: MEDIA_ID,
  url: "https://media.test/1.webp",
  digest: vectorProfile.avatar.asset.digest,
  mime: vectorProfile.avatar.asset.mime,
};

function kept(asset: ProfileChangeKept["asset"], uploadDigest = vectorProfile.avatar.asset.uploadDigest): ProfileChangeKept {
  return {
    profileNode: vectorProfile.node,
    bytes: new Uint8Array([1, 2, 3]).buffer,
    mime: "image/webp",
    uploadDigest,
    asset,
  };
}

function rowOf(data: ProfileChangeKept, id = "row-1"): DidntSignRow {
  return {
    id,
    kind: "profileChange",
    name: "Ada",
    mark: { kind: "person", handle: "ada", avatarUrl: null },
    pressedAt: 0,
    state: "failed",
    retry: { kind: "unstaged", payload: { feeder: PROFILE_CHANGE_FEEDER, version: PROFILE_CHANGE_KEPT_VERSION, data } },
  };
}

const write = (id: string, state: StagedWriteView["state"], canonicalProposal = PICTURE_ONLY): StagedWriteView => ({
  id,
  state,
  family: "REGISTRATION" as StagedWriteView["family"],
  canonicalProposal,
  verifiedAct: null,
});

function deps(overrides: Partial<ProfileChangeFeederDeps> = {}) {
  const calls: string[] = [];
  const base: ProfileChangeFeederDeps = {
    activeAccount: () => "acct-a",
    upload: vi.fn(async (): Promise<PictureUpload> => {
      calls.push("upload");
      return {
        kind: "uploaded",
        selection: { mediaId: MEDIA_ID },
        picture: { id: MEDIA_ID, url: ASSET.url },
        ledger: new Map([[MEDIA_ID, { digest: ASSET.digest, uploadDigest: vectorProfile.avatar.asset.uploadDigest, mime: ASSET.mime }]]),
      };
    }),
    prepare: vi.fn(async (): Promise<Outcome<readonly StagedWriteView[]>> => {
      calls.push("prepare");
      return success([write("w-fresh", "AWAITING_PRE_SIGN")]);
    }),
    sign: vi.fn(async (writes: readonly StagedWriteView[]): Promise<WriteResult[]> => {
      calls.push("sign");
      return writes.map((w) => ({ kind: "done", id: w.id, state: "LANDED" }));
    }),
    keep: vi.fn(async () => {
      calls.push("keep");
    }),
    superseded: () => false,
    taken: vi.fn(),
  };
  return { deps: { ...base, ...overrides }, calls };
}

afterEach(() => resetDidntSignRetryForTests());

describe("what a profile change's row kept", () => {
  it("reads back its own shape and nothing else", () => {
    expect(keptOf(rowOf(kept(ASSET)))).toEqual(kept(ASSET));
    expect(keptOf({ retry: { kind: "unstaged", payload: { feeder: "post", version: 1, data: {} } } })).toBeNull();
    expect(keptOf({ retry: { kind: "unstaged", payload: { feeder: PROFILE_CHANGE_FEEDER, version: 2, data: {} } } })).toBeNull();
    expect(keptOf({ retry: { kind: "none" } })).toBeNull();
  });

  it("rebuilds no expectation before its picture was up", () => {
    expect(keptExpectation(kept(null))).toBeNull();
    expect(keptExpectation(kept(ASSET))?.writes).toHaveLength(1);
  });
});

describe("the first try, recognised by its canonical proposal", () => {
  const feeder = profileChangeFeeder(deps().deps);

  it("claims the picture-only change the row kept", () => {
    expect(feeder.firstTry(write("w-1", "AWAITING_APPROVAL"), rowOf(kept(ASSET)))).toBe(true);
  });

  it("never claims a write by its family alone: other bytes, another act, a row with no asset", () => {
    // The same registration family, but bytes uploaded under another digest.
    expect(feeder.firstTry(write("w-1", "AWAITING_APPROVAL"), rowOf(kept(ASSET, "00".repeat(32))))).toBe(false);
    // The vector's own update, restating the name and bio: not this change.
    expect(feeder.firstTry(write("w-2", "LANDED", toBase64(fromHex(accepted.batch[0]))), rowOf(kept(ASSET)))).toBe(false);
    expect(feeder.firstTry(write("w-3", "LANDED", STANCE), rowOf(kept(ASSET)))).toBe(false);
    expect(feeder.firstTry(write("w-4", "AWAITING_APPROVAL"), rowOf(kept(null)))).toBe(false);
  });

  it("rebuilds the prepare-time expectation for its one alive write, so it is adopted, not signed twice", () => {
    expect(feeder.rebuild?.([write("w-1", "APPROVAL_UNCONFIRMED")], rowOf(kept(ASSET)))).toEqual(keptExpectation(kept(ASSET)));
    expect(feeder.rebuild?.([write("w-1", "AWAITING_APPROVAL"), write("w-2", "AWAITING_APPROVAL")], rowOf(kept(ASSET)))).toBeNull();
  });
});

describe("a fresh signing from the row", () => {
  const signAfresh = (
    feeder: DidntSignFeeder,
    row: DidntSignRow,
    staged: (writeIds: readonly string[], expectation: Expectation) => Promise<void> = vi.fn(async () => {}),
  ) => feeder.signAfresh(row, { account: "acct-a", staged });

  it("uploads the kept bytes once, keeps the asset on the row, stages BEFORE it signs, and is taken", async () => {
    const { deps: d, calls } = deps();
    const staged = vi.fn<(writeIds: readonly string[], expectation: Expectation) => Promise<void>>(async () => {
      calls.push("staged");
    });
    expect(await signAfresh(profileChangeFeeder(d), rowOf(kept(null)), staged)).toBe("taken");
    expect(calls).toEqual(["upload", "keep", "prepare", "staged", "sign"]);
    const keptRetry = vi.mocked(d.keep).mock.calls[0][2].retry;
    expect(keptRetry.kind === "unstaged" && keptOf({ retry: keptRetry })?.asset).toEqual(ASSET);
    expect(staged).toHaveBeenCalledWith(["w-fresh"], keptExpectation(kept(ASSET)));
    expect(d.taken).toHaveBeenCalledWith("acct-a", { ...kept(null), asset: ASSET }, []);
  });

  it("with the asset kept, never uploads again", async () => {
    const { deps: d, calls } = deps();
    expect(await signAfresh(profileChangeFeeder(d), rowOf(kept(ASSET)))).toBe("taken");
    expect(d.upload).not.toHaveBeenCalled();
    expect(calls).toEqual(["prepare", "sign"]);
  });

  it("with no profile to bind the change to, prepares and signs nothing", async () => {
    const { deps: d, calls } = deps();
    const row = rowOf({ ...kept(ASSET), profileNode: null });
    expect(keptExpectation({ ...kept(ASSET), profileNode: null })).toBeNull();
    expect(await signAfresh(profileChangeFeeder(d), row)).toBe("failedAgain");
    expect(calls).toEqual([]);
  });

  it("a picture the server refuses: the row reads One picture didn't upload. with no Retry, nothing prepared or signed", async () => {
    const { deps: d } = deps({
      upload: vi.fn(async (): Promise<PictureUpload> => ({ kind: "problem", message: "no", refused: true })),
    });
    expect(await signAfresh(profileChangeFeeder(d), rowOf(kept(null)))).toBe("waiting");
    expect(d.keep).toHaveBeenCalledWith("acct-a", "row-1", { state: "pictureRefused", retry: { kind: "none" } });
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
  });

  // DidntSign.md:77: a Retry whose upload meets the limit again keeps the row
  // limited, its Retry kept, nothing prepared or signed.
  it("didntsign_md_77_a_retry_meeting_the_limit_again_keeps_the_row_limited_with_its_retry", async () => {
    const { deps: d } = deps({
      upload: vi.fn(async (): Promise<PictureUpload> => ({ kind: "problem", message: "Limit reached for now.", refused: false, limited: true })),
    });
    const row = rowOf(kept(null));
    expect(await signAfresh(profileChangeFeeder(d), row)).toBe("waiting");
    expect(d.keep).toHaveBeenCalledWith("acct-a", "row-1", { state: "uploadLimited", retry: row.retry });
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
  });

  it("an upload that fails again: not through, nothing kept, prepared or signed", async () => {
    const { deps: d } = deps({
      upload: vi.fn(async (): Promise<PictureUpload> => ({ kind: "problem", message: "no", refused: false })),
    });
    expect(await signAfresh(profileChangeFeeder(d), rowOf(kept(null)))).toBe("failedAgain");
    expect(d.keep).not.toHaveBeenCalled();
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
  });

  it("a prepare refused: not through, never signed — and the asset stays kept for the next Retry", async () => {
    const { deps: d } = deps({ prepare: vi.fn(async () => failed(new Error("offline"))) });
    expect(await signAfresh(profileChangeFeeder(d), rowOf(kept(null)))).toBe("failedAgain");
    expect(d.keep).toHaveBeenCalledTimes(1);
    expect(d.sign).not.toHaveBeenCalled();
  });

  // DidntSign.md:61 (seam 671): a fresh signing that ends with no answer is
  // `unanswered`, so the page asks its staged writes' fates; a refusal is not.
  it("a signing with no answer is unanswered; a refused one is not through", async () => {
    const lost = deps({
      sign: vi.fn(async (writes: readonly StagedWriteView[]): Promise<WriteResult[]> =>
        writes.map((w) => ({ kind: "failed", id: w.id, cause: new Error("offline") })),
      ),
    });
    expect(await signAfresh(profileChangeFeeder(lost.deps), rowOf(kept(ASSET)))).toBe("unanswered");
    const refused = deps({
      sign: vi.fn(async (writes: readonly StagedWriteView[]): Promise<WriteResult[]> =>
        writes.map((w) => ({
          kind: "refused",
          id: w.id,
          errors: [{ code: "WRITE_RULE_FAILED", message: "limit", field: null }],
        })),
      ),
    });
    expect(await signAfresh(profileChangeFeeder(refused.deps), rowOf(kept(ASSET)))).toBe("failedAgain");
  });

  // DidntSign.md:41, :61: the host's own word that the approval left with no
  // answer is no word back, whatever a read of its fate could add.
  it("an_approval_with_no_word_back_reads_so_never_as_failed_again", async () => {
    const unknown = deps({
      sign: vi.fn(async (writes: readonly StagedWriteView[]): Promise<WriteResult[]> =>
        writes.map((w) => ({
          kind: "refused",
          id: w.id,
          errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN", message: "", field: null }],
        })),
      ),
    });
    expect(await signAfresh(profileChangeFeeder(unknown.deps), rowOf(kept(ASSET)))).toBe("noWordBack");
    expect(unknown.deps.sign).toHaveBeenCalledTimes(1);
    expect(unknown.deps.taken).not.toHaveBeenCalled();
  });

  // A NEWER PROFILE CHANGE PRESSED WHILE THIS RETRY RUNS (jakob 2026-12-15):
  // from its press the old row can sign nothing over it.
  it("a newer change pressed while the picture goes up: nothing prepared, nothing signed", async () => {
    let newer = false;
    const { deps: d } = deps({
      superseded: () => newer,
      upload: vi.fn(async (): Promise<PictureUpload> => {
        newer = true;
        return {
          kind: "uploaded",
          selection: { mediaId: MEDIA_ID },
          picture: { id: MEDIA_ID, url: ASSET.url },
          ledger: new Map([[MEDIA_ID, { digest: ASSET.digest, uploadDigest: vectorProfile.avatar.asset.uploadDigest, mime: ASSET.mime }]]),
        };
      }),
    });
    expect(await signAfresh(profileChangeFeeder(d), rowOf(kept(null)))).toBe("waiting");
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
    expect(d.taken).not.toHaveBeenCalled();
  });

  it("a newer change pressed (and landed) while the prepare was out: never signed", async () => {
    let newer = false;
    const { deps: d } = deps({
      superseded: () => newer,
      prepare: vi.fn(async (): Promise<Outcome<readonly StagedWriteView[]>> => {
        newer = true;
        return success([write("w-fresh", "AWAITING_PRE_SIGN")]);
      }),
    });
    expect(await signAfresh(profileChangeFeeder(d), rowOf(kept(ASSET)))).toBe("waiting");
    expect(d.sign).not.toHaveBeenCalled();
    expect(d.taken).not.toHaveBeenCalled();
  });

  it("never signs a row while another account is active (SignOutConfirm.md:43)", async () => {
    const { deps: d } = deps({ activeAccount: () => "acct-b" });
    expect(await signAfresh(profileChangeFeeder(d), rowOf(kept(null)))).toBe("failedAgain");
    expect(d.upload).not.toHaveBeenCalled();
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
  });
});

describe("Retry from the page never uploads or signs twice", () => {
  it("a fresh signing that fails is staged on the row; the next Retry asks it again through signAgain", async () => {
    const { deps: d } = deps({
      keep: (account, id, patch) => updateDidntSignRow(account, id, patch),
      sign: vi.fn(async (writes: readonly StagedWriteView[]): Promise<WriteResult[]> =>
        writes.map((w) => ({ kind: "failed", id: w.id, cause: new Error("offline") })),
      ),
    });
    registerDidntSignFeeder(profileChangeFeeder(d));
    const id = await addDidntSignRow("acct-a", { ...rowOf(kept(null)), state: "failed" });
    const signAgain = vi.fn(async (ids: readonly string[]): Promise<WriteResult[]> =>
      ids.map((w) => ({ kind: "done", id: w, state: "RELAYING" })),
    );
    const retryDeps = {
      account: "acct-a",
      signer: { signAgain },
      pending: async () => success<readonly StagedWriteView[]>([]),
      restage: (writeIds: readonly string[], expectation: Expectation) =>
        updateDidntSignRow("acct-a", id, { retry: { kind: "staged", writeIds, expectation } }),
    };

    const first = (await listDidntSignRows("acct-a"))[0];
    expect(await retryDidntSignRow(first, retryDeps)).toBe("failedAgain");
    const second = (await listDidntSignRows("acct-a"))[0];
    expect(second.retry).toEqual({ kind: "staged", writeIds: ["w-fresh"], expectation: keptExpectation(kept(ASSET)) });
    expect(await retryDidntSignRow(second, retryDeps)).toBe("taken");

    expect(d.upload).toHaveBeenCalledTimes(1);
    expect(d.prepare).toHaveBeenCalledTimes(1);
    expect(d.sign).toHaveBeenCalledTimes(1);
    expect(signAgain).toHaveBeenCalledTimes(1);
    expect(signAgain).toHaveBeenCalledWith(["w-fresh"], keptExpectation(kept(ASSET)));
  });

  it("a first try alive on the server is adopted and asked again, never uploaded or signed afresh", async () => {
    const { deps: d } = deps();
    registerDidntSignFeeder(profileChangeFeeder(d));
    const id = await addDidntSignRow("acct-a", { ...rowOf(kept(ASSET)), state: "failed" });
    const signAgain = vi.fn(async (ids: readonly string[]): Promise<WriteResult[]> =>
      ids.map((w) => ({ kind: "done", id: w, state: "RELAYING" })),
    );
    const answer = await retryDidntSignRow((await listDidntSignRows("acct-a"))[0], {
      account: "acct-a",
      signer: { signAgain },
      pending: async () => success<readonly StagedWriteView[]>([write("w-first", "AWAITING_APPROVAL")]),
      restage: (writeIds, expectation) =>
        updateDidntSignRow("acct-a", id, { retry: { kind: "staged", writeIds, expectation } }),
    });
    expect(answer).toBe("taken");
    expect(signAgain).toHaveBeenCalledWith(["w-first"], keptExpectation(kept(ASSET)));
    expect(d.upload).not.toHaveBeenCalled();
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
  });

  // jakob 2026-12-15: an old row's Retry already running when a newer
  // profile change is pressed and lands signs nothing over it.
  it("an old row's Retry in flight while a newer change is pressed and lands: never signed, the row gone, no card", async () => {
    tokenStore.save({ accessToken: "a", refreshToken: "r", accountId: "acct-a" });
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const { deps: d } = deps({
      keep: (account, rowId, patch) => updateDidntSignRow(account, rowId, patch),
      superseded: (account, row) => profileChangeSuperseded(account, row.pressedAt),
      prepare: vi.fn(async (): Promise<Outcome<readonly StagedWriteView[]>> => {
        await held;
        return success([write("w-fresh", "AWAITING_PRE_SIGN")]);
      }),
    });
    registerDidntSignFeeder(profileChangeFeeder(d));
    const id = await addDidntSignRow("acct-a", { ...rowOf(kept(ASSET)), pressedAt: Date.now() - 60_000, state: "failed" });
    const retrying = retryDidntSignRow((await listDidntSignRows("acct-a"))[0], {
      account: "acct-a",
      signer: { signAgain: vi.fn(async () => []) },
      pending: async () => success<readonly StagedWriteView[]>([]),
      restage: (writeIds, expectation) =>
        updateDidntSignRow("acct-a", id, { retry: { kind: "staged", writeIds, expectation } }),
    });
    await vi.waitFor(() => expect(d.prepare).toHaveBeenCalledTimes(1));
    // The newer change, pressed while the old Retry's prepare is out, is taken.
    expect(await signProfileChange(async () => ({ kind: "taken" }))).toEqual({ kind: "taken" });
    release();
    expect(await retrying).toBe("waiting");
    expect(d.sign).not.toHaveBeenCalled();
    expect(d.taken).not.toHaveBeenCalled();
    await vi.waitFor(async () => expect(await listDidntSignRows("acct-a")).toEqual([]));
    expect(window.localStorage.getItem("cogra.profileChangeFate.acct-a")).toBeNull();
    tokenStore.clear();
  });
});

// The sweep (seam 650 point 3, and the page lane's finding): a row with
// nothing staged that is due asks the server once and its feeder before it
// expires — taken leaves, alive stays (adopted), nothing alive expires.
describe("the sweep asks the profile change's feeder before it expires a row", () => {
  const due = UNSTAGED_ROW_WINDOW_MS + 1;
  const noFate = vi.fn(async () => "unknown" as const);

  beforeEach(() => {
    registerDidntSignFeeder(profileChangeFeeder(deps().deps));
    noFate.mockClear();
  });

  async function sweepWith(writes: Outcome<readonly StagedWriteView[]>) {
    await addDidntSignRow("acct-a", { ...rowOf(kept(ASSET)), state: "failed" });
    const pending = vi.fn(async () => writes);
    const expired = await sweepDidntSignRows("acct-a", noFate, due, pending);
    return { expired, pending, rows: await listDidntSignRows("acct-a") };
  }

  it.each(["LANDED", "RELAYING"] as const)("its first try %s: the row leaves as taken, no did-not-land card", async (state) => {
    const { expired, rows } = await sweepWith(success([write("w-1", state)]));
    expect(rows).toEqual([]);
    expect(expired).toEqual([]);
  });

  it("its first try alive: the row stays, adopted as staged, nothing signed", async () => {
    const { expired, rows } = await sweepWith(success([write("w-1", "APPROVAL_UNCONFIRMED")]));
    expect(expired).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0].retry).toEqual({ kind: "staged", writeIds: ["w-1"], expectation: keptExpectation(kept(ASSET)) });
  });

  it("nothing of it alive (none, another act, or EXPIRED): it expires into the profile change's card", async () => {
    const { expired, rows } = await sweepWith(
      success([write("w-x", "LANDED", STANCE), write("w-1", "EXPIRED")]),
    );
    expect(rows).toEqual([]);
    expect(expired.map((row) => row.kind)).toEqual(["profileChange"]);
  });

  it("a read that does not answer keeps the row and decides nothing", async () => {
    const { expired, rows } = await sweepWith(failed(new Error("offline")));
    expect(expired).toEqual([]);
    expect(rows).toHaveLength(1);
  });

  it("reads the server once for every due row, and never for a row not yet due", async () => {
    await addDidntSignRow("acct-a", { ...rowOf(kept(ASSET)), state: "failed" });
    await addDidntSignRow("acct-a", { ...rowOf(kept(ASSET)), state: "failed" });
    const pending = vi.fn(async () => success<readonly StagedWriteView[]>([]));
    await sweepDidntSignRows("acct-a", noFate, 1, pending);
    expect(pending).not.toHaveBeenCalled();
    await sweepDidntSignRows("acct-a", noFate, due, pending);
    expect(pending).toHaveBeenCalledTimes(1);
  });
});
