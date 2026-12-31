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
import { batchOf, type PartLanded, type SealFault } from "@/lib/compose/seal-fault";
import { effectiveCover, isVideoPost, type WizardState } from "@/lib/compose/wizard";
import {
  listDidntSignRows,
  type CustodyValue,
  type DidntSignRow,
  type NewDidntSignRow,
  type RestAct,
} from "@/lib/didnt-sign/rows";
import type { ReferenceDraft } from "@/lib/references/draft";
import type { Expectation } from "@/lib/signing/intent";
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
  /** Absent where no act was refused. */
  readonly refusal?: RestRefusal;
};
/** A refused tag or citation the seal was closed on, as the reopened seal draws it (DidntSign.md:47). */
export type RestRefusal = { readonly kind: "bug" } | { readonly kind: "row"; readonly targetId: string };
type Face = { readonly bytes: ArrayBuffer; readonly fileType: string };

function refusalOf(fault: SealFault | null): RestRefusal | null {
  if (fault?.kind === "bug") return { kind: "bug" };
  return fault?.kind === "row" ? { kind: "row", targetId: fault.targetId } : null;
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
}: Left & {
  readonly state: WizardState;
  readonly landed: PartLanded;
  /** What stood on the seal as it was closed. */
  readonly fault?: SealFault | null;
}): Promise<NewDidntSignRow> {
  if (state.attempt === null) throw new Error("a post with no signing left nothing to sign");
  const title = state.title.trim();
  const titled = title !== "";
  const name = titled ? title : (wordsName(state.mode === "words" ? state.words : state.description) ?? "The post");
  const refusal = refusalOf(fault);
  const kept: Kept = {
    node: state.attempt.node,
    landed,
    state: await storedOf(state),
    face: await faceOf(state),
    ...(refusal === null ? {} : { refusal }),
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
  readonly fault: RestRefusal | null;
} | null {
  const kept = keptOf(row);
  return kept === null
    ? null
    : { node: kept.node, landed: kept.landed, state: restored(kept.state), fault: kept.refusal ?? null };
}

/**
 * Whether a post's press already stands as its row: THE ROW IS THEN THE ONE
 * HOLDER of that press, and a draft that still carries it signs nothing. A
 * custody that does not answer names no row.
 */
export async function postRestStands(account: string, writes: readonly string[]): Promise<boolean> {
  try {
    const batch = batchOf(writes);
    return (await listDidntSignRows(account)).some(
      (row) => keptOf(row) !== null && row.retry.kind === "staged" && batchOf(row.retry.writeIds) === batch,
    );
  } catch {
    return false;
  }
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
