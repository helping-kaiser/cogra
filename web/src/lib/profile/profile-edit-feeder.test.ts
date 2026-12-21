// THE GATED PROFILE EDIT AS A `Didn't sign` FEEDER (`profileEdit`): its row's
// Retry signs the fields as pressed AND the kept picture, together, or
// nothing (ProfileEditSeal.md:21; DidntSign.md:33, :53, :77). A first try of
// exactly this change is recognised by its canonical proposal and adopted,
// never signed twice; a picture-only change, or the same picture with other
// fields, is not this row's.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { failed, success, type Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { fromHex, toBase64 } from "@/lib/crypto/bytes";
import { COGRA_GUILD_KEY, decodeEnvelope, encodeEnvelope, type EnvelopeValue } from "@/lib/crypto/envelope";
import { Proposal } from "@/lib/crypto/handshake";
import { decodeProposal, encodeProposal } from "@/lib/crypto/wire";
import { feederOf, hasRetry, registerDidntSignFeeder, resetDidntSignRetryForTests } from "@/lib/didnt-sign/retry";
import type { DidntSignRow } from "@/lib/didnt-sign/rows";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";

import type { PictureUpload } from "./avatar-upload";
import {
  PROFILE_CHANGE_FEEDER,
  PROFILE_CHANGE_KEPT_VERSION,
  PROFILE_EDIT_FEEDER,
  PROFILE_EDIT_KEPT_VERSION,
  type ProfileEditKept,
} from "./profile-change";
import {
  keptEditExpectation,
  keptEditOf,
  keptOf,
  profileChangeFeeder,
  profileEditFeeder,
  type ProfileChangeFeederDeps,
  type ProfileEditFeederDeps,
} from "./profile-change-feeder";

// ---- the vector's profile update, its website set, from the Rust reference ----

type Vectors = {
  cases: {
    case: string;
    batch: string[];
    expectation: {
      writes: { payload: { profile?: { node: string; avatar: { asset: { digest: string; mime: string; uploadDigest: string } } } } }[];
    };
  }[];
};
const vectors = JSON.parse(readFileSync(join(process.cwd(), "..", "intent-vectors.json"), "utf-8")) as Vectors;
const accepted = vectors.cases.find((c) => c.case === "a profile update on this device's own profile")!;
const vectorProfile = accepted.expectation.writes[0].payload.profile!;

const WEBSITE = "https://ada.test";

/**
 * The vector's own update (`Ada`, `Curious.`, the picture set) with its
 * guild fields edited: field 9, the website, set; `drop` fields removed —
 * re-encoded canonically.
 */
function editedProposal({ website = WEBSITE, drop = [] as bigint[] } = {}): string {
  const original = decodeProposal(fromHex(accepted.batch[0]));
  const envelope = decodeEnvelope(original.payload);
  const extensions = envelope.extensions.map(([key, value]): readonly [bigint, EnvelopeValue] => {
    if (key !== COGRA_GUILD_KEY || value.kind !== "map") return [key, value];
    const entries = value.entries
      .filter(([field]) => field !== 9n && !drop.includes(field))
      .concat([[9n, { kind: "text", value: website }] as const])
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return [key, { kind: "map", entries }];
  });
  return toBase64(encodeProposal(new Proposal(original.body, encodeEnvelope({ ...envelope, extensions }), original.deps)));
}

/** `value` with its `key` taken out, as a row missing that key would read back. */
const without = (value: object, key: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));

const EDIT = editedProposal();
const MEDIA_ID = "media-1";
const ASSET = {
  mediaId: MEDIA_ID,
  url: "https://media.test/1.webp",
  digest: vectorProfile.avatar.asset.digest,
  mime: vectorProfile.avatar.asset.mime,
};
const FIELDS = { displayName: "Ada", bio: "Curious.", websiteUrl: WEBSITE };

function kept(asset: ProfileEditKept["asset"], fields = FIELDS): ProfileEditKept {
  return {
    profileNode: vectorProfile.node,
    fields,
    bytes: new Uint8Array([1, 2, 3]).buffer,
    mime: "image/webp",
    uploadDigest: vectorProfile.avatar.asset.uploadDigest,
    asset,
  };
}

function rowOf(data: unknown, { feeder = PROFILE_EDIT_FEEDER, version = PROFILE_EDIT_KEPT_VERSION } = {}): DidntSignRow {
  return {
    id: "row-1",
    kind: "profileChange",
    name: "Ada",
    mark: { kind: "person", handle: "ada", avatarUrl: null },
    pressedAt: 0,
    state: "failed",
    retry: { kind: "unstaged", payload: { feeder, version, data: data as never } },
  };
}

const write = (id: string, state: StagedWriteView["state"], canonicalProposal = EDIT): StagedWriteView => ({
  id,
  state,
  family: "REGISTRATION" as StagedWriteView["family"],
  canonicalProposal,
  verifiedAct: null,
});

function deps(overrides: Partial<ProfileEditFeederDeps> = {}) {
  const calls: string[] = [];
  const base: ProfileEditFeederDeps = {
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

const signAfresh = (
  row: DidntSignRow,
  d: ProfileEditFeederDeps,
  staged: (writeIds: readonly string[], expectation: Expectation) => Promise<void> = vi.fn(async () => {}),
) => profileEditFeeder(d).signAfresh(row, { account: "acct-a", staged });

afterEach(() => resetDidntSignRetryForTests());

describe("what the gated edit's row kept", () => {
  it("reads back its own shape, and is never read as the picture's", () => {
    expect(keptEditOf(rowOf(kept(ASSET)))).toEqual(kept(ASSET));
    expect(keptOf(rowOf(kept(ASSET)))).toBeNull();
    // A picture-only row is not the edit's, nor another version of it.
    const picture = without(kept(ASSET), "fields");
    expect(keptEditOf(rowOf(picture, { feeder: PROFILE_CHANGE_FEEDER, version: PROFILE_CHANGE_KEPT_VERSION }))).toBeNull();
    expect(keptEditOf(rowOf(kept(ASSET), { version: 2 }))).toBeNull();
  });

  it("edit_row_retry_never_signs_fields_alone: missing or empty bytes, or any missing field, is nothing", () => {
    const whole = kept(null);
    expect(keptEditOf(rowOf({ ...whole, bytes: new ArrayBuffer(0) }))).toBeNull();
    const noBytes = without(whole, "bytes");
    expect(keptEditOf(rowOf(noBytes))).toBeNull();
    const noFields = without(whole, "fields");
    expect(keptEditOf(rowOf(noFields))).toBeNull();
    for (const key of ["displayName", "bio", "websiteUrl"] as const) {
      const rest = without(FIELDS, key);
      expect(keptEditOf(rowOf({ ...whole, fields: rest })), key).toBeNull();
    }
    expect(keptEditOf(rowOf({ ...whole, fields: { ...FIELDS, displayName: null } }))).toBeNull();
    // A null bio or website is a field as pressed: cleared, never missing.
    expect(keptEditOf(rowOf({ ...whole, fields: { ...FIELDS, bio: null, websiteUrl: null } }))?.fields).toEqual({
      ...FIELDS,
      bio: null,
      websiteUrl: null,
    });
  });

  it("rebuilds no expectation before its picture was up", () => {
    expect(keptEditExpectation(kept(null))).toBeNull();
    expect(keptEditExpectation(kept(ASSET))?.writes).toHaveLength(1);
  });
});

describe("the first try, recognised by its canonical proposal", () => {
  const feeder = profileEditFeeder(deps().deps);

  it("claims the edit the row kept: these fields with this picture", () => {
    expect(feeder.firstTry(write("w-1", "AWAITING_APPROVAL"), rowOf(kept(ASSET)))).toBe(true);
  });

  it("never claims the picture alone, other fields, other bytes, or a row with no asset", () => {
    const pictureOnly = editedProposal({ drop: [7n, 8n] });
    expect(feeder.firstTry(write("w-1", "AWAITING_APPROVAL", pictureOnly), rowOf(kept(ASSET)))).toBe(false);
    expect(feeder.firstTry(write("w-2", "AWAITING_APPROVAL", editedProposal({ website: "https://other.test" })), rowOf(kept(ASSET)))).toBe(false);
    expect(feeder.firstTry(write("w-3", "AWAITING_APPROVAL"), rowOf(kept(ASSET, { ...FIELDS, bio: "Other." })))).toBe(false);
    expect(feeder.firstTry(write("w-4", "AWAITING_APPROVAL"), rowOf({ ...kept(ASSET), uploadDigest: "00".repeat(32) }))).toBe(false);
    expect(feeder.firstTry(write("w-5", "AWAITING_APPROVAL"), rowOf(kept(null)))).toBe(false);
  });

  it("edit_row_first_try_adopted_not_resigned: its one alive write rebuilds the expectation", () => {
    expect(feeder.rebuild?.([write("w-1", "APPROVAL_UNCONFIRMED")], rowOf(kept(ASSET)))).toEqual(keptEditExpectation(kept(ASSET)));
    expect(feeder.rebuild?.([write("w-1", "AWAITING_APPROVAL"), write("w-2", "AWAITING_APPROVAL")], rowOf(kept(ASSET)))).toBeNull();
  });

  it("the picture's own feeder never claims the edit's write, nor reads its row", () => {
    const picture = profileChangeFeeder(deps().deps as unknown as ProfileChangeFeederDeps);
    expect(picture.firstTry(write("w-1", "AWAITING_APPROVAL"), rowOf(kept(ASSET)))).toBe(false);
  });
});

describe("a fresh signing from the edit's row", () => {
  it("didntsign_md_33_edit_row_retry_uploads_once_and_signs_fields_with_picture", async () => {
    const { deps: d, calls } = deps();
    const staged = vi.fn<(writeIds: readonly string[], expectation: Expectation) => Promise<void>>(async () => {
      calls.push("staged");
    });
    expect(await signAfresh(rowOf(kept(null)), d, staged)).toBe("taken");
    expect(calls).toEqual(["upload", "keep", "prepare", "staged", "sign"]);
    // The asset is the row's before the prepare, the fields still with it.
    const keptRetry = vi.mocked(d.keep).mock.calls[0][2].retry;
    expect(keptEditOf({ retry: keptRetry })).toEqual(kept(ASSET));
    // The fields as pressed, with the picture: never the picture alone.
    expect(d.prepare).toHaveBeenCalledWith({ ...FIELDS, avatar: { mediaId: MEDIA_ID } });
    expect(staged).toHaveBeenCalledWith(["w-fresh"], keptEditExpectation(kept(ASSET)));
    expect(d.sign).toHaveBeenCalledWith([write("w-fresh", "AWAITING_PRE_SIGN")], keptEditExpectation(kept(ASSET)));
    expect(d.taken).toHaveBeenCalledWith("acct-a", kept(ASSET), []);
  });

  it("edit_row_with_asset_does_not_upload_again", async () => {
    const { deps: d, calls } = deps();
    expect(await signAfresh(rowOf(kept(ASSET)), d)).toBe("taken");
    expect(d.upload).not.toHaveBeenCalled();
    expect(calls).toEqual(["prepare", "sign"]);
  });

  it("edit_row_retry_never_signs_fields_alone: a row missing its bytes prepares and signs nothing", async () => {
    const { deps: d } = deps();
    const noBytes = without(kept(ASSET), "bytes");
    expect(await signAfresh(rowOf(noBytes), d)).toBe("failedAgain");
    expect(await signAfresh(rowOf({ ...kept(null), bytes: new ArrayBuffer(0) }), d)).toBe("failedAgain");
    expect(d.upload).not.toHaveBeenCalled();
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
  });

  it("didntsign_md_77_edit_row_limited_again_keeps_retry", async () => {
    const { deps: d } = deps({
      upload: vi.fn(async (): Promise<PictureUpload> => ({ kind: "problem", message: "Limit reached for now.", refused: false, limited: true })),
    });
    const row = rowOf(kept(null));
    expect(await signAfresh(row, d)).toBe("waiting");
    expect(d.keep).toHaveBeenCalledWith("acct-a", "row-1", { state: "uploadLimited", retry: row.retry });
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
  });

  it("didntsign_md_53_edit_row_refused_on_retry_drops_retry", async () => {
    const { deps: d } = deps({
      upload: vi.fn(async (): Promise<PictureUpload> => ({ kind: "problem", message: "no", refused: true })),
    });
    expect(await signAfresh(rowOf(kept(null)), d)).toBe("waiting");
    expect(d.keep).toHaveBeenCalledWith("acct-a", "row-1", { state: "pictureRefused", retry: { kind: "none" } });
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
  });

  // ProfileEditSeal.md:85 + DidntSign.md:33, option (i) granted 2026-12-20: a
  // closed change refused for its input keeps its Retry, which prepares the
  // same change again — and signs nothing while it is refused.
  it("edit_row_retry_after_input_refusal_prepares_again", async () => {
    let refuse = true;
    const { deps: d } = deps({
      prepare: vi.fn(async (): Promise<Outcome<readonly StagedWriteView[]>> =>
        refuse ? failed(new Error("refused")) : success([write("w-fresh", "AWAITING_PRE_SIGN")]),
      ),
    });
    const row = rowOf(kept(ASSET));
    expect(await signAfresh(row, d)).toBe("failedAgain");
    expect(d.sign).not.toHaveBeenCalled();
    refuse = false;
    expect(await signAfresh(row, d)).toBe("taken");
    expect(d.prepare).toHaveBeenCalledTimes(2);
    expect(vi.mocked(d.prepare).mock.calls[1][0]).toEqual({ ...FIELDS, avatar: { mediaId: MEDIA_ID } });
    expect(d.upload).not.toHaveBeenCalled();
  });

  it("a newer change pressed meanwhile: nothing prepared, nothing signed", async () => {
    const { deps: d } = deps({ superseded: () => true });
    expect(await signAfresh(rowOf(kept(ASSET)), d)).toBe("waiting");
    expect(d.prepare).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
  });

  it("never signs a row while another account is active", async () => {
    const { deps: d } = deps({ activeAccount: () => "acct-b" });
    expect(await signAfresh(rowOf(kept(ASSET)), d)).toBe("failedAgain");
    expect(d.prepare).not.toHaveBeenCalled();
  });
});

describe("the edit's rows carry a Retry only where this build reads them", () => {
  it("a profileEdit row has its Retry with the edit's feeder registered, and none without it", () => {
    const row = rowOf(kept(null));
    expect(hasRetry(row)).toBe(false);
    registerDidntSignFeeder(profileChangeFeeder(deps().deps as unknown as ProfileChangeFeederDeps));
    expect(hasRetry(row)).toBe(false);
    registerDidntSignFeeder(profileEditFeeder(deps().deps));
    expect(hasRetry(row)).toBe(true);
    expect(feederOf(row)?.feeder).toBe(PROFILE_EDIT_FEEDER);
  });
});
