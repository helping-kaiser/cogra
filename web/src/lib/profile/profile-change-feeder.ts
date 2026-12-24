// THE PROFILE CHANGE AS A `Didn't sign` FEEDER (`didnt-sign/retry.ts`): what
// its rows' Retry does when nothing of the first try is staged on the server
// — the picture's own change (AvatarSeal.md:75-79), closed while its picture
// went up, or refused before anything was staged — and how a first try that
// IS staged is recognised and adopted, so a Retry never signs it twice
// (jakob 2026-12-11, seam 650 point 2: a fresh signing only when nothing of
// the first try is alive on the server).
//
// WHAT A ROW KEEPS (`ProfileChangeKept`): the framed picture's encoded bytes
// and their upload digest, the profile's own id, and — once the picture is up
// — its asset. With an asset kept, a Retry prepares from it and never uploads
// again; without one it uploads first and keeps the asset on the row before
// it prepares, so a Retry that dies after the upload does not upload twice.
//
// RECOGNISING THE FIRST TRY. `User.stagedWrites` lists every state, landed
// ones included (w-ds2 finding), so a write is this row's only if its
// canonical proposal is the change the row kept: decoded and held to the
// expectation rebuilt from the kept asset, exactly as the signer checks a
// batch (`checkIntent`) — never by family alone. The asset's rendition and
// upload digests name these bytes and no other picture. A row with no asset
// kept has no first try: nothing could be prepared before its picture was up.
//
// The list is the viewer's own writes, so the proposal is checked under its
// own author; the address is never computed from the key here (lane-common,
// "An identity outlives its key").
//
// THE GATED PROFILE EDIT IS A SECOND FEEDER, `profileEdit` (its seal opened
// while the picture went up and was closed before the change was staged):
// its rows keep the fields pressed WITH the picture's bytes, and its Retry
// signs both together or nothing (ProfileEditSeal.md:21; DidntSign.md:33). A
// shape of its own, not a field added to the picture's: a build that reads
// only the picture's shape would sign the picture alone from such a row,
// while under a name it does not know the row simply has no Retry
// (`feederOf`).

import type { Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { avatarExpectation, profileExpectation } from "@/lib/compose/payload-expectation";
import { fromBase64 } from "@/lib/crypto/bytes";
import { decodeProposal } from "@/lib/crypto/wire";
import type { DidntSignFeeder, FreshSigningAnswer } from "@/lib/didnt-sign/retry";
import type { CustodyValue, DidntSignRetry, DidntSignRow } from "@/lib/didnt-sign/rows";
import { checkIntent, expectation, profileUpdate, type Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";

import type { EncodedPicture, PictureUpload } from "./avatar-upload";
import {
  approvalUnknown,
  outcomeOf,
  PROFILE_CHANGE_FEEDER,
  PROFILE_CHANGE_KEPT_VERSION,
  PROFILE_EDIT_FEEDER,
  PROFILE_EDIT_KEPT_VERSION,
  type KeptAsset,
  type ProfileChangeKept,
  type ProfileEditFields,
  type ProfileEditKept,
} from "./profile-change";

export type ProfileChangeFeederDeps = {
  /** The account active in this tab now; a row of another account is never signed. */
  activeAccount(): string | null;
  /** The picture's way up (`uploadEncodedPicture`). */
  upload(picture: EncodedPicture): Promise<PictureUpload>;
  /** A picture-only change prepared from an asset already up (`prepareAvatarChange`). */
  prepare(mediaId: string): Promise<Outcome<readonly StagedWriteView[]>>;
  /** The signer's whole-batch signing. */
  sign(writes: readonly StagedWriteView[], expected: Expectation): Promise<WriteResult[]>;
  /** Rewrites the row (`updateDidntSignRow`). */
  keep(account: string, rowId: string, patch: { state?: "pictureRefused" | "uploadLimited"; retry: DidntSignRetry }): Promise<void>;
  /**
   * Whether a newer profile change of `account` was pressed since the row's
   * own (`profileChangeSuperseded`): asked right before the prepare and right
   * before the signature, so a Retry already running signs nothing over it.
   */
  superseded(account: string, row: DidntSignRow): boolean;
  /** A change taken: what the profile wears and asks after, as a seal's landing does. */
  taken(account: string, kept: ProfileChangeKept & { asset: KeptAsset }, unlanded: readonly string[]): void;
};

/** The gated edit's feeder: the picture's deps, but the edit's own prepare and landing. */
export type ProfileEditFeederDeps = Omit<ProfileChangeFeederDeps, "prepare" | "taken"> & {
  /** The edit prepared from its fields and its picture already up (`prepareProfileUpdate`). */
  prepare(
    sent: ProfileEditFields & { readonly avatar: { readonly mediaId: string } },
  ): Promise<Outcome<readonly StagedWriteView[]>>;
  /** A change taken: the fields and the picture the profile wears, as the edit's landing lays them. */
  taken(account: string, kept: ProfileEditKept & { asset: KeptAsset }, unlanded: readonly string[]): void;
};

const isString = (value: unknown): value is string => typeof value === "string";
const isNullableString = (value: unknown): value is string | null => value === null || isString(value);
/** An ArrayBuffer from any realm: custody's structured clone may hand back another realm's. */
const isBuffer = (value: unknown): value is ArrayBuffer =>
  Object.prototype.toString.call(value) === "[object ArrayBuffer]";

/** What the row kept, or null for a shape this build does not read. */
export function keptOf(row: Pick<DidntSignRow, "retry">): ProfileChangeKept | null {
  if (row.retry.kind !== "unstaged") return null;
  const { payload } = row.retry;
  if (payload.feeder !== PROFILE_CHANGE_FEEDER || payload.version !== PROFILE_CHANGE_KEPT_VERSION) return null;
  return pictureOf(payload.data);
}

/**
 * What the gated edit's row kept, or null for anything less than the whole
 * change: missing or empty bytes, or a field key missing or mistyped, is no
 * afresh signing at all — never the fields alone, never the picture alone.
 */
export function keptEditOf(row: Pick<DidntSignRow, "retry">): ProfileEditKept | null {
  if (row.retry.kind !== "unstaged") return null;
  const { payload } = row.retry;
  if (payload.feeder !== PROFILE_EDIT_FEEDER || payload.version !== PROFILE_EDIT_KEPT_VERSION) return null;
  const picture = pictureOf(payload.data);
  if (picture === null || picture.bytes.byteLength === 0) return null;
  const fields = (payload.data as { readonly fields?: unknown }).fields;
  if (fields === null || typeof fields !== "object") return null;
  const { displayName, bio, websiteUrl } = fields as Partial<Record<keyof ProfileEditFields, unknown>>;
  if (!isString(displayName) || !isNullableString(bio) || !isNullableString(websiteUrl)) return null;
  return { ...picture, fields: { displayName, bio, websiteUrl } };
}

/** The picture's part of what a row kept, read strictly; null for any other shape. */
function pictureOf(value: CustodyValue): ProfileChangeKept | null {
  const data = value as Partial<Record<keyof ProfileChangeKept, unknown>> | null;
  if (data === null || typeof data !== "object") return null;
  if (!isBuffer(data.bytes) || !isString(data.mime) || !isString(data.uploadDigest)) return null;
  if (data.profileNode !== null && !isString(data.profileNode)) return null;
  const asset = data.asset as Partial<Record<keyof KeptAsset, unknown>> | null | undefined;
  const assetOk =
    asset === null ||
    (typeof asset === "object" &&
      asset !== undefined &&
      isString(asset.mediaId) &&
      isString(asset.url) &&
      isString(asset.digest) &&
      isString(asset.mime));
  if (!assetOk) return null;
  return {
    profileNode: (data.profileNode as string | null) ?? null,
    bytes: data.bytes,
    mime: data.mime,
    uploadDigest: data.uploadDigest,
    asset: (asset as KeptAsset | null) ?? null,
  };
}

/**
 * The picture-only change's expectation, rebuilt from what the row kept; null
 * with no asset up, or with no profile to bind it to: nothing is prepared then.
 */
export function keptExpectation(kept: ProfileChangeKept): Expectation | null {
  if (kept.asset === null || kept.profileNode === null) return null;
  const { mediaId, digest, mime } = kept.asset;
  const ledger = new Map([[mediaId, { digest, uploadDigest: kept.uploadDigest, mime }]]);
  return expectation([profileUpdate(avatarExpectation(kept.profileNode, { mediaId }, ledger))]);
}

/**
 * The gated edit's expectation, rebuilt from what the row kept: the fields as
 * pressed and the kept picture set, as the edit's seal holds its batch
 * (`profile-edit-screen.tsx`, `profileExpectation`); null with no asset up,
 * or with no profile to bind it to.
 */
export function keptEditExpectation(kept: ProfileEditKept): Expectation | null {
  if (kept.asset === null || kept.profileNode === null) return null;
  const { mediaId, digest, mime } = kept.asset;
  const ledger = new Map([[mediaId, { digest, uploadDigest: kept.uploadDigest, mime }]]);
  return expectation([
    profileUpdate(profileExpectation(kept.profileNode, { ...kept.fields, avatar: { mediaId } }, ledger)),
  ]);
}

/** Whether a staged write's canonical proposal is exactly the change `expected` describes. */
function proposes(write: StagedWriteView, expected: Expectation): boolean {
  try {
    const proposal = decodeProposal(fromBase64(write.canonicalProposal));
    checkIntent(expected, proposal.body.author, [proposal]);
    return true;
  } catch {
    return false;
  }
}

/** One kept shape: how its rows are read back, recognised, prepared and worn once taken. */
type KeptShape<K extends ProfileChangeKept> = {
  readonly feeder: string;
  readonly version: number;
  read(row: Pick<DidntSignRow, "retry">): K | null;
  expectationOf(kept: K): Expectation | null;
  prepare(ready: K & { readonly asset: KeptAsset }): Promise<Outcome<readonly StagedWriteView[]>>;
  taken(account: string, ready: K & { asset: KeptAsset }, unlanded: readonly string[]): void;
};

type SharedDeps = Pick<ProfileChangeFeederDeps, "activeAccount" | "upload" | "sign" | "keep" | "superseded">;

function keptFeeder<K extends ProfileChangeKept>(deps: SharedDeps, shape: KeptShape<K>): DidntSignFeeder {
  const unstaged = (kept: K): DidntSignRetry => ({
    kind: "unstaged",
    payload: { feeder: shape.feeder, version: shape.version, data: { ...kept } },
  });
  return {
    feeder: shape.feeder,
    version: shape.version,

    firstTry(write, row) {
      const kept = shape.read(row);
      const expected = kept === null ? null : shape.expectationOf(kept);
      return expected !== null && proposes(write, expected);
    },

    rebuild(writes, row) {
      const kept = shape.read(row);
      const expected = kept === null ? null : shape.expectationOf(kept);
      // One profile change is one write: anything else is not the batch kept.
      return expected !== null && writes.length === 1 && writes.every((write) => proposes(write, expected))
        ? expected
        : null;
    },

    async signAfresh(row, { account, staged }): Promise<FreshSigningAnswer> {
      const kept = shape.read(row);
      // The row's own account only, the one active in this tab (SignOutConfirm.md:43).
      if (kept === null || deps.activeAccount() !== account) return "failedAgain";
      let ready: K & { asset: KeptAsset };
      if (kept.asset !== null) {
        ready = { ...kept, asset: kept.asset };
      } else {
        const blob = new Blob([kept.bytes], { type: kept.mime });
        const up = await deps.upload({ kind: "encoded", blob, uploadDigest: kept.uploadDigest });
        if (up.kind !== "uploaded") {
          // THE RATE LIMIT STOPPED THE PICTURE AGAIN (DidntSign.md:77): the row
          // reads `Limit reached for now.` and keeps its Retry, nothing signed.
          if (up.limited === true) {
            await deps.keep(account, row.id, { state: "uploadLimited", retry: row.retry });
            return "waiting";
          }
          if (!up.refused) return "failedAgain";
          // THE SERVER REFUSED THE PICTURE: the row reads `One picture didn't
          // upload.` with no Retry (DidntSign.md:53), and nothing is signed.
          await deps.keep(account, row.id, { state: "pictureRefused", retry: { kind: "none" } });
          return "waiting";
        }
        const known = up.ledger.get(up.selection.mediaId);
        if (known === undefined) return "failedAgain";
        ready = {
          ...kept,
          asset: { mediaId: up.selection.mediaId, url: up.picture.url, digest: known.digest, mime: known.mime },
        };
        // The asset is the row's from now on: a Retry never uploads it twice.
        await deps.keep(account, row.id, { retry: unstaged(ready) });
      }
      if (deps.activeAccount() !== account) return "failedAgain";
      // A NEWER CHANGE WAS PRESSED MEANWHILE (jakob 2026-12-15): its press
      // took this row away; nothing is prepared, which would supersede the
      // newer change on the server, and nothing signed.
      if (deps.superseded(account, row)) return "waiting";
      const expected = shape.expectationOf(ready);
      if (expected === null) return "failedAgain";
      const prepared = await shape.prepare(ready);
      if (prepared.kind !== "success") return "failedAgain";
      // What was staged is the row's BEFORE the first signature: every later
      // Retry asks this same signing again and never signs afresh.
      await staged(
        prepared.value.map((write) => write.id),
        expected,
      );
      if (deps.activeAccount() !== account) return "failedAgain";
      if (deps.superseded(account, row)) return "waiting";
      const results = await deps.sign(prepared.value, expected);
      // The approval left with no word back: known, whatever a read would add
      // (DidntSign.md:61, as the page's own Retry reads it).
      if (results.some(approvalUnknown)) return "noWordBack";
      const outcome = outcomeOf(results);
      // No answer: the page asks the staged writes' fates before it says
      // whether the approval left (DidntSign.md:61, seam 671).
      if (outcome.kind === "offline") return "unanswered";
      if (outcome.kind !== "taken") return "failedAgain";
      shape.taken(account, ready, outcome.unlanded ?? []);
      return "taken";
    },
  };
}

/** The picture's own change: its rows prepare a picture-only change from the kept asset. */
export function profileChangeFeeder(deps: ProfileChangeFeederDeps): DidntSignFeeder {
  return keptFeeder(deps, {
    feeder: PROFILE_CHANGE_FEEDER,
    version: PROFILE_CHANGE_KEPT_VERSION,
    read: keptOf,
    expectationOf: keptExpectation,
    prepare: (ready) => deps.prepare(ready.asset.mediaId),
    taken: deps.taken,
  });
}

/**
 * The gated profile edit: its rows prepare the fields as pressed together with
 * the kept picture, the one change its seal covered (ProfileEditSeal.md:21).
 */
export function profileEditFeeder(deps: ProfileEditFeederDeps): DidntSignFeeder {
  return keptFeeder(deps, {
    feeder: PROFILE_EDIT_FEEDER,
    version: PROFILE_EDIT_KEPT_VERSION,
    read: keptEditOf,
    expectationOf: keptEditExpectation,
    prepare: (ready) => deps.prepare({ ...ready.fields, avatar: { mediaId: ready.asset.mediaId } }),
    taken: deps.taken,
  });
}
