// THE EXPIRED ACTS OF A PART-LANDED PRESS, SIGNED AFRESH (NetworkError.md:89).
//
// The post or the reply is out, and a tag or a citation staged with it expired
// under the open seal. Retry signs the rest: each act the server reads as
// EXPIRED is prepared once more, alone, on the content that is out, and its new
// write stands at the old one's place in the attempt. The place is what the
// press's expectation, the row and the landed counts read an act by, so all of
// them go on as they were. The post or the reply itself is never prepared here.
//
// PROOF FIRST. A new write beside a live one is the act twice: a citation's
// values add up, a tag is paid for twice. So a write is replaced only where
//   - its own read, made just before, answers EXPIRED. That is final: no
//     expired write is relayed. A write the server knows no more proves
//     nothing: a collected one and a redacted one both answer null;
//   - no other live write of this account is the very same act. A draft can
//     carry ids another tab has replaced since, and a prepare's answer can be
//     lost: the live write is then taken up, and nothing is prepared beside it.
//     Of several, `twinOf` says which, or that none may be.
//
// READ, PREPARE, SAVE, THEN SIGN: this module signs nothing, and an answer
// other than `afresh` means that its caller must not sign the new writes.

import { failed, type Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import type { SigningAttempt } from "@/lib/compose/same-signing";
import { batchOf } from "@/lib/compose/seal-fault";
import { fromBase64 } from "@/lib/crypto/bytes";
import type { StructuralBody } from "@/lib/crypto/handshake";
import { decodeProposal } from "@/lib/crypto/wire";
import { exclusively } from "@/lib/didnt-sign/retry";
import type { ReferenceDraft } from "@/lib/references/draft";
import type { TagDraft } from "@/lib/topics/draft";

export type RestAfresh =
  /** Nothing was replaced: the attempt is asked again as it stands. */
  | { readonly kind: "asIs" }
  /** The attempt's writes now, kept: they are what is signed. */
  | { readonly kind: "afresh"; readonly writes: readonly string[] }
  /** A prepare was not answered with its write. Nothing is signed; `writes` are the attempt's as kept. */
  | { readonly kind: "stopped"; readonly writes: readonly string[]; readonly outcome: Outcome<unknown> }
  /** The new writes could not be kept: nothing is signed. */
  | { readonly kind: "unsaved" };

type Prepared = Promise<Outcome<readonly StagedWriteView[]>>;

export type RestAfreshDeps = {
  readonly read: (id: string) => Promise<Outcome<StagedWriteView | null>>;
  /** The account's staged writes in every state, back to this one at the least. */
  readonly staged: (backTo: string) => Promise<Outcome<readonly StagedWriteView[]>>;
  /** Each stages one act on the content that is out. */
  readonly tag: (target: string, tag: TagDraft) => Prepared;
  readonly cite: (artifact: string, reference: ReferenceDraft) => Prepared;
  /** Keeps the attempt's writes where a later press finds them; false where that is not certain. */
  readonly keep: (writes: readonly string[]) => Promise<boolean>;
};

/** What the press ordered beside the post or the reply, in relay order. */
export type RestForm = {
  readonly tags: readonly TagDraft[];
  readonly references: readonly ReferenceDraft[];
};

const TAKEN: ReadonlySet<StagedWriteView["state"]> = new Set(["RELAYING", "LANDED"]);

/**
 * The states of a write this device has begun to sign, the furthest along
 * first. Every other live one, AWAITING_PRE_SIGN and CARRIED, is untouched:
 * nothing of it was signed (`StagedWriteState`).
 */
const BEGUN: readonly StagedWriteView["state"][] = [
  "LANDED",
  "RELAYING",
  // Its approval left and may still land: another one signed is the act twice.
  "APPROVAL_UNCONFIRMED",
  "AWAITING_APPROVAL",
  "SEALING",
];

function bodyOf(write: StagedWriteView): StructuralBody | null {
  try {
    return decodeProposal(fromBase64(write.canonicalProposal)).body;
  } catch {
    return null;
  }
}

/** The one act twice: the same author, carrier, target and values, whatever its sequence value. */
function sameAct(a: StructuralBody, b: StructuralBody | null): boolean {
  return (
    b !== null &&
    a.family === b.family &&
    a.author === b.author &&
    a.middle?.toString() === b.middle?.toString() &&
    a.target.toString() === b.target.toString() &&
    a.pD === b.pD &&
    a.pI === b.pI
  );
}

/**
 * Which of an act's live writes stands for it: the begun one furthest along,
 * else the only one; null for none. With two or more untouched ones it is
 * `unclear`: the lock covers read, prepare and save, not the signing, so another
 * tab can have saved one of them and be about to sign it.
 */
function twinOf(live: readonly StagedWriteView[]): StagedWriteView | "unclear" | null {
  for (const state of BEGUN) {
    const begun = live.find((write) => write.state === state);
    if (begun !== undefined) return begun;
  }
  return live.length > 1 ? "unclear" : (live[0] ?? null);
}

/**
 * Replaces what of the attempt's rest is proven expired. `mayPrepare` false
 * takes up a live write of the same act and prepares none.
 */
export async function restAfresh(
  deps: RestAfreshDeps,
  attempt: SigningAttempt,
  form: RestForm,
  mayPrepare = true,
): Promise<RestAfresh> {
  const [first] = attempt.writes;
  if (first === undefined || attempt.writes.length !== 1 + form.tags.length + form.references.length) {
    return { kind: "asIs" };
  }
  const reads: StagedWriteView[] = [];
  for (const id of attempt.writes) {
    const read = await deps.read(id);
    // One write without a word and the signer signs none of the batch
    // (`signAgain` reads it whole first): a new write would only wait there.
    if (read.kind !== "success" || read.value === null) return { kind: "asIs" };
    reads.push(read.value);
  }
  // A rest is only a rest while the post or the reply itself is out.
  if (!TAKEN.has(reads[0]!.state)) return { kind: "asIs" };

  const writes = [...attempt.writes];
  const unwritten: number[] = [];
  let staged: Outcome<readonly StagedWriteView[]> | null = null;
  // Every act is looked up before any is prepared: one unclear act and nothing
  // of the press is replaced.
  for (let place = 1; place < writes.length; place += 1) {
    const read = reads[place]!;
    if (read.state !== "EXPIRED" || read.withdrawn === true) continue;
    const act = bodyOf(read);
    if (act === null) continue;
    staged ??= await deps.staged(first);
    if (staged.kind !== "success") return { kind: "asIs" };
    const live = staged.value.filter(
      (write) => write.state !== "EXPIRED" && !writes.includes(write.id) && sameAct(act, bodyOf(write)),
    );
    const twin = twinOf(live);
    if (twin === "unclear") return { kind: "asIs" };
    if (twin !== null) writes[place] = twin.id;
    else if (mayPrepare) unwritten.push(place);
  }

  let stopped: Outcome<unknown> | null = null;
  for (const place of unwritten) {
    const tag = form.tags[place - 1];
    const prepared =
      tag !== undefined
        ? await deps.tag(attempt.node, tag)
        : await deps.cite(attempt.node, form.references[place - 1 - form.tags.length]!);
    if (prepared.kind !== "success") stopped = prepared;
    else if (prepared.value.length !== 1) stopped = failed(new Error("a prepare of one act staged another count"));
    else writes[place] = prepared.value[0]!.id;
    if (stopped !== null) break;
  }

  const replaced = batchOf(writes) !== batchOf(attempt.writes);
  if (replaced && !(await deps.keep(writes))) return { kind: "unsaved" };
  if (stopped !== null) return { kind: "stopped", writes, outcome: stopped };
  return replaced ? { kind: "afresh", writes } : { kind: "asIs" };
}

/** Whether `held` is this very press, whatever acts of its rest were replaced since. */
export function samePress(held: SigningAttempt | null, attempt: SigningAttempt): held is SigningAttempt {
  return (
    held !== null &&
    held.node === attempt.node &&
    held.intent === attempt.intent &&
    held.writes.length === attempt.writes.length &&
    held.writes[0] === attempt.writes[0]
  );
}

/**
 * The writes of a press that two holders on this device name differently, each
 * act by the newer of its two. `left` are the ones this composer knows to be
 * replaced. Of two it does not know, `stands` is asked of its own: only an
 * expired write is ever replaced, and that is final, so one that is not expired
 * never was. Where nothing says, the other holder's is taken.
 */
export async function newestWrites(
  mine: readonly string[],
  other: readonly string[],
  left: ReadonlySet<string>,
  stands: (id: string) => Promise<boolean> = async () => false,
): Promise<readonly string[]> {
  const writes: string[] = [];
  for (const [place, id] of mine.entries()) {
    const theirs = other[place] ?? id;
    writes.push(theirs === id || left.has(theirs) || (await stands(id)) ? id : theirs);
  }
  return writes;
}

/**
 * `restAfresh` for a post, whose draft another tab can hold too. TWO TABS NEVER
 * BOTH PREPARE: read, prepare and save run under the lock a row's Retry takes
 * (`exclusively`), named by the post's node, on the attempt as the draft holds
 * it now. Without such a lock, or while another tab has it, nothing is replaced.
 *
 * A PRESS THAT STANDS AS A ROW IS THE ROW'S (DidntSign.md:17), and its acts
 * that expired turn into their own cards (:31): nothing is replaced under it,
 * nor kept where it came up meanwhile.
 */
export async function postRestAfresh(
  deps: RestAfreshDeps & {
    /** The attempt the post's draft carries. */
    readonly held: () => Promise<SigningAttempt | null>;
    /** Whether a row holds this press, in any generation of its rest. */
    readonly rowStands: () => Promise<boolean>;
  },
  attempt: SigningAttempt,
  form: RestForm,
): Promise<RestAfresh> {
  if (typeof navigator === "undefined" || navigator.locks === undefined) return { kind: "asIs" };
  const underARow = () => deps.rowStands().catch(() => true);
  let entered = false;
  try {
    const answer = await exclusively(attempt.node, async (): Promise<RestAfresh> => {
      entered = true;
      if (await underARow()) return { kind: "asIs" };
      const held = await deps.held().catch(() => null);
      // With no draft of this press nothing says what became of it elsewhere:
      // a write that stands is taken up, and none is prepared.
      const mine = samePress(held, attempt);
      const from = mine ? held : attempt;
      const keep = async (writes: readonly string[]) => !(await underARow()) && (await deps.keep(writes));
      const answered = await restAfresh({ ...deps, keep }, from, form, mine);
      const moved = batchOf(from.writes) !== batchOf(attempt.writes);
      return answered.kind === "asIs" && moved ? { kind: "afresh", writes: from.writes } : answered;
    });
    return answer ?? { kind: "asIs" };
  } catch (cause) {
    // A browser that refuses the lock itself has none.
    if (!entered) return { kind: "asIs" };
    throw cause;
  }
}
