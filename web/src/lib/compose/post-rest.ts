// THE REST OF A PRESS THAT LANDED IN PART, AS ITS ROW ON `Didn't sign`
// (DidntSign.md:17; SealFaultBug.md:69; ReplySeal.md:57): the post or the
// reply itself is out, and Close leaves what is not as ONE row, named for what
// the press was about.
//
// THE RETRY NAMES THE WHOLE PRESS, writes and expectation: the signer reads
// each write first, answers one already taken `done` without signing it, and
// checks the batch against what the press ordered.
//
// A POST'S ROW KEEPS WHAT ITS SEAL IS DRAWN FROM, since a tap opens that seal
// again (:43), in the row itself: it is locked, restored and erased with the
// row, and goes with it (:51). A reply's row opens nothing (:49), so it keeps
// nothing but its Retry.

import { wordsName } from "@/lib/compose/edit-batch";
import { restored, storedOf, type StoredState } from "@/lib/compose/draft-store";
import type { ReplyState } from "@/lib/compose/reply-wizard";
import { faultReading, intentOf } from "@/lib/compose/same-signing";
import { batchOf, isLimited, outcomeUnknown, sealFaultOf, type PartLanded, type SealFault } from "@/lib/compose/seal-fault";
import { effectiveCover, isVideoPost, postRequestOf, type WizardState } from "@/lib/compose/wizard";
import {
  listDidntSignRows,
  type CustodyValue,
  type DidntSignPatch,
  type DidntSignRetry,
  type DidntSignRow,
  type NewDidntSignRow,
  type RestAct,
} from "@/lib/didnt-sign/rows";
import type { ReferenceDraft } from "@/lib/references/draft";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";
import type { TagDraft } from "@/lib/topics/draft";

const FEEDER = "postRest";
const VERSION = 1;

/** The query value the composer opens a row's seal by. */
export const REST_PARAM = "rest";

/** What the row of a part-landed post keeps for its seal. */
type Kept = {
  readonly node: string;
  readonly landed: PartLanded;
  readonly state: StoredState;
  readonly face: Face | null;
  /** Absent where no act was refused. The first is the one its seal shows. */
  readonly refusals?: readonly RestRefusal[];
};

/**
 * A refused tag or citation as the reopened seal draws it (DidntSign.md:47).
 * `place` is the refused write's in the batch, by which its own fate is asked.
 */
export type RestRefusal = ({ readonly kind: "bug" } | { readonly kind: "row"; readonly targetId: string }) & {
  readonly place?: number;
};
type Face = { readonly bytes: ArrayBuffer; readonly fileType: string };

function refusalOf(fault: SealFault | null): RestRefusal | null {
  if (fault?.kind === "bug") return { kind: "bug" };
  return fault?.kind === "row" ? { kind: "row", targetId: fault.targetId } : null;
}

/** Where a citation's write stands in a post's batch: the post, its tags, then its citations. */
function placeOfCitation(state: Pick<WizardState, "tags" | "references">, targetId: string): number | undefined {
  const at = state.references.findIndex((reference) => reference.targetId === targetId);
  return at === -1 ? undefined : 1 + state.tags.length + at;
}

/** The refusal that a citation's target never landed, met before anything was asked of the signer. */
export function deadCitation(state: Pick<WizardState, "tags" | "references">, targetId: string): RestRefusal {
  return { kind: "row", targetId, place: placeOfCitation(state, targetId) };
}

/**
 * The staged tags and citations a press was refused for, the post itself being
 * out. An expiry is no refusal, nor is an answer about the whole act, one that
 * leaves the approval's fate unknown, or the attempt limit (NetworkError.md:91;
 * DidntSign.md:39).
 */
function refusalsOf(
  results: readonly WriteResult[],
  references: readonly ReferenceDraft[],
): readonly RestRefusal[] {
  if (results[0]?.kind !== "done") return [];
  const read = faultReading(results);
  return results.flatMap((result, place) => {
    if (result.kind !== "refused" || !read.includes(result)) return [];
    if (outcomeUnknown(result) || isLimited(result)) return [];
    const refusal = refusalOf(sealFaultOf(result.errors, references));
    return refusal === null ? [] : [{ ...refusal, place }];
  });
}

const sameRefusal = (a: RestRefusal, b: RestRefusal) =>
  a.kind === "row" ? b.kind === "row" && a.targetId === b.targetId : b.kind === "bug";

/**
 * The refusals that stand after a press was answered: a kept one goes with its
 * own act taken and with nothing else, since a later answer can be the
 * refusal's own echo, its key material being spent. `met` are this press's own.
 */
export function refusalsAfter(
  before: readonly RestRefusal[],
  results: readonly WriteResult[],
  references: readonly ReferenceDraft[],
): { readonly met: readonly RestRefusal[]; readonly refusals: readonly RestRefusal[]; readonly oneWent: boolean } {
  const met = refusalsOf(results, references);
  const out = (refusal: RestRefusal) => refusal.place !== undefined && results[refusal.place]?.kind === "done";
  const again = (refusal: RestRefusal) =>
    met.some((one) => (refusal.place === undefined ? sameRefusal(one, refusal) : one.place === refusal.place));
  const standing = before.filter((refusal) => !out(refusal));
  return {
    met,
    refusals: [...met, ...standing.filter((refusal) => !again(refusal))],
    oneWent: standing.length < before.length,
  };
}

/**
 * What a seal closed on `fault` leaves its row: the refusal it showed, then the
 * others still standing, which stand under any other fault too (DidntSign.md:47).
 * A notice no refusal accounts for names no act, so there is none to keep: an
 * approval's with no word back, or a read's that was refused.
 */
function refusalsAtClose(
  fault: SealFault | null,
  refusals: readonly RestRefusal[],
  state: WizardState,
): readonly RestRefusal[] {
  const shown = refusalOf(fault);
  if (shown === null) return refusals;
  const named =
    refusals.find((refusal) => sameRefusal(refusal, shown)) ??
    (shown.kind === "row" ? deadCitation(state, shown.targetId) : null);
  if (named === null) return refusals;
  return [named, ...refusals.filter((refusal) => refusal !== named)];
}

/** What one press leaves behind, whichever seal it was made on. */
type Left = {
  readonly expectation: Expectation;
  /** When the act was pressed: its row's age (DidntSign.md:11). */
  readonly pressedAt: number;
  /** An approval of the rest left with no word back (DidntSign.md:61). */
  readonly unheard: boolean;
};

/** The moment of a press, for the row it may leave: asked at the press, never in a render. */
export const pressMoment = (): number => Date.now();

/** What the did-not-land card quotes of a post with no title (ComposeExpired.md:27). */
const CARD_WORDS_MAX = 60;

function cutAtWord(words: string): string {
  const line = words.trim().split("\n")[0]!.trim();
  if (line.length <= CARD_WORDS_MAX) return line;
  const cut = line.slice(0, CARD_WORDS_MAX + 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : [...line].slice(0, CARD_WORDS_MAX).join("")).trimEnd()}…`;
}

/**
 * The acts of the press in relay order, as their own did-not-land cards name
 * them (ComposeExpired.md:13): the minting record first, which has none here,
 * then the tags, then the citations. `on` is what the tag was put on, a title
 * quoted whole.
 */
export function restActsOf(
  tags: readonly TagDraft[],
  references: readonly ReferenceDraft[],
  on: string,
  titled: boolean,
): readonly (RestAct | null)[] {
  const quoted = titled ? on.trim() : cutAtWord(on);
  return [
    null,
    ...tags.map((tag) => ({ kind: "tag" as const, name: `#${tag.name.replace(/^#/, "")} on "${quoted}"` })),
    ...references.map((reference) => ({ kind: "citation" as const, name: reference.target.label })),
  ];
}

/** The picture the post's mark wears: its first, or its clip's still. */
async function faceOf(state: WizardState): Promise<Face | null> {
  if (state.mode !== "media") return null;
  const file = isVideoPost(state) ? effectiveCover(state.cover, state.autoCover)?.file : state.assets[0]?.file;
  return file === undefined ? null : { bytes: await file.arrayBuffer(), fileType: file.type };
}

/** The one row Close leaves of a new post's press. */
export async function postRestRow({
  state,
  landed,
  expectation,
  pressedAt,
  unheard,
  fault = null,
  refusals,
}: Left & {
  readonly state: WizardState;
  readonly landed: PartLanded;
  /** What stood on the seal as it was closed. */
  readonly fault?: SealFault | null;
  /** The tags and citations refused that are not out; not given, the one `fault` shows. */
  readonly refusals?: readonly RestRefusal[];
}): Promise<NewDidntSignRow> {
  if (state.attempt === null) throw new Error("a post with no signing left nothing to sign");
  const title = state.title.trim();
  const titled = title !== "";
  const name = titled ? title : (wordsName(state.mode === "words" ? state.words : state.description) ?? "The post");
  const shown = refusalOf(fault);
  const left = refusalsAtClose(fault, refusals ?? (shown?.kind === "bug" ? [shown] : []), state);
  const kept: Kept = {
    node: state.attempt.node,
    landed,
    state: await storedOf(state),
    face: await faceOf(state),
    ...(left.length === 0 ? {} : { refusals: left }),
  };
  return {
    kind: "post",
    name,
    ...(titled ? {} : { cardName: cutAtWord(name) }),
    // The post's pictures are on this device still: `postRestFace`.
    mark: { kind: "cover", url: null },
    pressedAt,
    state: unheard ? "noWordBack" : "failed",
    retry: {
      kind: "staged",
      writeIds: state.attempt.writes,
      expectation,
      // Plain values and buffers all through, which the draft's own custody
      // carries in the same shape.
      payload: { feeder: FEEDER, version: VERSION, data: kept as unknown as CustodyValue },
    },
    restActs: restActsOf(state.tags, state.references, name, titled),
  };
}

/** The one row Close leaves of a reply's press. */
export function replyRestRow({
  state,
  writes,
  expectation,
  pressedAt,
  unheard,
}: Left & { readonly state: ReplyState; readonly writes: readonly string[] }): NewDidntSignRow {
  const name = wordsName(state.words) ?? "Your comment";
  return {
    kind: "comment",
    name,
    // The comment's own card names what it stands on (ComposeExpired.md:13).
    cardName: state.target.kind === "post" ? state.target.label : cutAtWord(state.target.snippet),
    mark: { kind: "comment" },
    pressedAt,
    state: unheard ? "noWordBack" : "failed",
    retry: { kind: "staged", writeIds: writes, expectation },
    restActs: restActsOf(state.tags, state.references, name, false),
  };
}

function keptOf(row: DidntSignRow): Kept | null {
  if (row.kind !== "post" || row.retry.kind !== "staged") return null;
  const payload = row.retry.payload;
  if (payload === undefined || payload.feeder !== FEEDER || payload.version !== VERSION) return null;
  return payload.data as unknown as Kept;
}

/** What a part-landed post's row opens its seal with; null for any other row. */
export function readPostRest(row: DidntSignRow): {
  readonly node: string;
  readonly landed: PartLanded;
  readonly state: WizardState;
  readonly refusals: readonly RestRefusal[];
  /** The one its seal shows. */
  readonly fault: RestRefusal | null;
} | null {
  const kept = keptOf(row);
  if (kept === null) return null;
  const refusals = kept.refusals ?? [];
  return { node: kept.node, landed: kept.landed, state: restored(kept.state), refusals, fault: refusals[0] ?? null };
}

/** The row's Retry with its kept refusals replaced; null for a row that keeps no seal. */
function retryKeeping(row: DidntSignRow, refusals: readonly RestRefusal[]): DidntSignRetry | null {
  const kept = keptOf(row);
  if (kept === null || row.retry.kind !== "staged" || row.retry.payload === undefined) return null;
  const data = { ...kept, refusals } as unknown as CustodyValue;
  return { ...row.retry, payload: { ...row.retry.payload, data } };
}

/** The row's Retry, and the seal it opens, on `writes`; null for a row that keeps no seal. */
export function postRestOn(row: DidntSignRow, writes: readonly string[]): Pick<DidntSignPatch, "retry"> | null {
  const kept = keptOf(row);
  if (kept === null || row.retry.kind !== "staged" || row.retry.payload === undefined) return null;
  const { attempt } = kept.state;
  const state = { ...kept.state, attempt: attempt === null ? null : { ...attempt, writes } };
  const data = { ...kept, state } as unknown as CustodyValue;
  return { retry: { ...row.retry, writeIds: writes, payload: { ...row.retry.payload, data } } };
}

/** With no refusal left to open, a row that sent the reader to its seal has its Retry again. */
const unlessRefused = (row: DidntSignRow, refusals: readonly RestRefusal[]): Pick<DidntSignPatch, "state"> =>
  row.state === "citationRefused" && refusals.length === 0 ? { state: "failed" } : {};

/**
 * What a post's row says and keeps after its writes were asked again, on its
 * reopened seal or by its Retry; null where the answer changes nothing, and for
 * a row that keeps no seal (a reply's, whose Retry is its way back, :49).
 *
 * - a tag or a citation refused: the row says so and keeps which (:45, :47);
 * - `unheard`, an approval with no word back: the row says that (:61);
 * - a refusal kept before stands as `refusalsAfter` says.
 */
export function postRestHeard(
  row: DidntSignRow,
  results: readonly WriteResult[],
  unheard: boolean,
): DidntSignPatch | null {
  const kept = keptOf(row);
  // Without the post's own answer the batch was not read, and nothing was asked.
  if (kept === null || results[0]?.kind !== "done") return null;
  const { met, refusals, oneWent } = refusalsAfter(kept.refusals ?? [], results, kept.state.references);
  const retry = retryKeeping(row, refusals);
  if (retry === null) return null;
  if (unheard) return { state: "noWordBack", retry };
  if (met.length > 0) return { state: "citationRefused", retry };
  return oneWent ? { ...unlessRefused(row, refusals), retry } : null;
}

/**
 * The row of a post whose cited thing never landed, found as its seal was
 * pressed. Nothing was asked of the signer, so what the row says stands, its
 * Retry with it: :45 is for a signing that was refused, and the rest of the
 * press may still be signed by that Retry.
 */
export function postRestDead(row: DidntSignRow, dead: RestRefusal): DidntSignPatch | null {
  const others = (keptOf(row)?.refusals ?? []).filter((refusal) => !sameRefusal(refusal, dead));
  const retry = retryKeeping(row, [dead, ...others]);
  return retry === null ? null : { retry, approvalNeverLeft: row.approvalNeverLeft === true };
}

/** The refusals that still stand, by which writes are out; and what the row takes where one went. */
export function standingRefusals(
  row: DidntSignRow,
  taken: readonly boolean[],
): { readonly refusals: readonly RestRefusal[]; readonly patch: DidntSignPatch | null } {
  const before = keptOf(row)?.refusals ?? [];
  const refusals = before.filter((refusal) =>
    refusal.place === undefined ? refusal.kind === "bug" : taken[refusal.place] !== true,
  );
  const retry = refusals.length === before.length ? null : retryKeeping(row, refusals);
  return { refusals, patch: retry === null ? null : { ...unlessRefused(row, refusals), retry } };
}

/**
 * The row that holds a post's press, by the post's own write: the one write of
 * the press that is never replaced, where another tab can have signed an expired
 * tag or citation afresh (`rest-afresh.ts`). Throws where the rows do not answer.
 */
export async function pressRowOf(account: string, writes: readonly string[]): Promise<DidntSignRow | null> {
  const [post] = writes;
  if (post === undefined) return null;
  const rows = await listDidntSignRows(account);
  return rows.find((row) => keptOf(row) !== null && row.retry.kind === "staged" && row.retry.writeIds[0] === post) ?? null;
}

/**
 * The row a post's press already stands as, null for none: THE ROW IS THEN THE
 * ONE HOLDER of that press. No draft of it is offered, and a seal still open on
 * it signs the row's own writes. A custody that does not answer names no row.
 */
export const postRestRowOf = (account: string, writes: readonly string[]): Promise<DidntSignRow | null> =>
  pressRowOf(account, writes).catch(() => null);

/** Whether `state` is still the very press that a row of `batch` holds; changed words are another signing. */
export function heldByRow(batch: string | null, state: WizardState): boolean {
  const { attempt } = state;
  return attempt !== null && batch === batchOf(attempt.writes) && attempt.intent === intentOf(postRequestOf(state));
}

/** Where a tap on the row leads (DidntSign.md:43); null for a row that keeps no seal. */
export function postRestHref(row: DidntSignRow): string | null {
  return keptOf(row) === null ? null : `/compose?${new URLSearchParams({ [REST_PARAM]: row.id }).toString()}`;
}

/** The picture the row's mark wears, off this device; null where there is none. */
export function postRestFace(row: DidntSignRow): Blob | null {
  const face = keptOf(row)?.face ?? null;
  return face === null ? null : new Blob([face.bytes], { type: face.fileType });
}
