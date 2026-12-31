"use client";

// AN OPINION, A WALK-BACK OR A VOUCH WHOSE SURFACE WAS CLOSED WHILE IT SIGNED
// (DidntSign.md:3, :7, :15; RowSigning.md:9; ApprovePad.md:37). The pattern is
// `kept-batch.ts`'s: the act goes on when its pad or dialog closes, so at the
// close it is written down as an in-flight entry of the account that pressed
// (`markDidntSignInFlight`), and its answer takes the entry away or turns it
// into the row, whichever account is active by then.
//
// WHAT THE ROW KEEPS is enough to ask the SAME signing again: the staged
// writes and their expectation once the seam names them (`progress`), and the
// act itself for a signing that staged nothing. `stance-row-sync.tsx` reads it
// back on the page.
//
// WHILE THE SURFACE STANDS IT OWNS THE ANSWER (DidntSign.md:19) and nothing is
// written. Closed after its failure was said on it, the reader saw it and let
// it go (PadFailed.md:31), with two exceptions: an approval with no word back
// may have gone through (PadFailed.md:63), and a vouch whose approval was taken
// is still owed (ApprovePad.md:37).

import type { Outcome } from "@/lib/api/outcome";
import { keepExpiredCards } from "@/lib/didnt-sign/expired-cards";
import {
  addDidntSignRow,
  closedOfflineVerdict,
  listDidntSignRows,
  markDidntSignInFlight,
  readFates,
  removeDidntSignRow,
  type DidntSignMark,
  type DidntSignRetry,
  type DidntSignRow,
  type InFlightDidntSign,
  type UnstagedPayload,
  type WriteFate,
} from "@/lib/didnt-sign/rows";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";
import type { StancePair } from "./model";
import type { StanceActProgress, StanceTarget } from "./stance-data";

/** The kinds a stance's row reads (DidntSign.md:7, :15). */
export type StanceRowKind = "opinion" | "walkBack" | "vouch";

/** What a row names its target by: `didntSign.unsigned.name` and `.mark`. */
export type StanceSubject = { readonly name: string; readonly mark: DidntSignMark };

/** The act a row signs again. */
export type StanceRowAct =
  /** Exactly the pick; `asked` is the dialog the reader confirmed it through. */
  | { readonly act: "pick"; readonly pick: StancePair; readonly asked: "none" | "walkBack" | "empty" }
  /** The walk-back over the standing the reader confirmed. */
  | { readonly act: "walkBack"; readonly rawSum: StancePair; readonly cost: number }
  /** The vouch of an approval; its application is known once the pad's seam names it. */
  | { readonly act: "vouch"; readonly pick: StancePair; readonly applicationId: string | null };

/** What a row keeps of its act. */
export type StanceRowKept = {
  readonly target: StanceTarget;
  /** How copy names the target: "this post", "@ada". */
  readonly label: string;
  /** The node the act points at, once a read named it. */
  readonly node: string | null;
  readonly act: StanceRowAct;
};

/** The name a stance's rows carry in their payload, and the shape version this build reads. */
export const STANCE_ROW_FEEDER = "stance";
export const STANCE_ROW_VERSION = 1;

const pairOf = ({ pDirected, pInterest }: StancePair) => ({ pDirected, pInterest });

function payloadOf({ target, label, node, act }: StanceRowKept): UnstagedPayload {
  return {
    feeder: STANCE_ROW_FEEDER,
    version: STANCE_ROW_VERSION,
    data: {
      target: { id: target.id, kind: target.kind },
      label,
      node,
      act:
        act.act === "walkBack"
          ? { act: act.act, rawSum: pairOf(act.rawSum), cost: act.cost }
          : act.act === "vouch"
            ? { act: act.act, pick: pairOf(act.pick), applicationId: act.applicationId }
            : { act: act.act, pick: pairOf(act.pick), asked: act.asked },
    },
  };
}

const TARGET_KINDS: ReadonlySet<unknown> = new Set(["post", "comment", "profile", "topic"]);
const ASKED: ReadonlySet<unknown> = new Set(["none", "walkBack", "empty"]);

const isPair = (value: unknown): value is StancePair => {
  const pair = value as Partial<StancePair> | null | undefined;
  return Number.isFinite(pair?.pDirected) && Number.isFinite(pair?.pInterest);
};

function isAct(value: unknown): value is StanceRowAct {
  const act = value as Record<string, unknown> | null | undefined;
  switch (act?.act) {
    case "pick":
      return isPair(act.pick) && ASKED.has(act.asked);
    case "walkBack":
      return isPair(act.rawSum) && Number.isInteger(act.cost);
    case "vouch":
      return isPair(act.pick) && (act.applicationId === null || typeof act.applicationId === "string");
    default:
      return false;
  }
}

/** The act a row keeps, or null for a shape this build does not read. */
export function stanceKeptOf(row: Pick<DidntSignRow, "retry">): StanceRowKept | null {
  const payload = row.retry.kind === "none" ? undefined : row.retry.payload;
  if (payload === undefined || payload.feeder !== STANCE_ROW_FEEDER || payload.version !== STANCE_ROW_VERSION) {
    return null;
  }
  const data = payload.data as { target?: unknown; label?: unknown; node?: unknown; act?: unknown } | null | undefined;
  const target = data?.target as { id?: unknown; kind?: unknown } | null | undefined;
  if (typeof target?.id !== "string" || !TARGET_KINDS.has(target.kind)) return null;
  if (typeof data?.label !== "string" || !isAct(data.act)) return null;
  if (data.node !== null && typeof data.node !== "string") return null;
  return {
    target: { id: target.id, kind: target.kind as StanceTarget["kind"] },
    label: data.label,
    node: data.node,
    act: data.act,
  };
}

/** Where an act's answer stands: taken after all, on its row, or on the surface as ever. */
export type StanceActEnd = "taken" | "row" | "surface";

/** One pressed act, from its press to its answer. */
export type PressedStanceAct = {
  /** What the seam tells of the signing as it goes. */
  readonly progress: StanceActProgress;
  /** Its surface closed: from now on its answer is the row's. */
  close(): void;
  /** It turned out to be no act (a dialog is owed first): nothing of it is kept. */
  drop(): void;
  /** Its answer. A closed act's is written to its row before this resolves. */
  settle(outcome: Outcome<unknown>): Promise<StanceActEnd>;
};

/** One staged write's fate, asked as `owner`, the account that pressed. */
export type StanceFateReader = (writeId: string, owner: string) => Promise<WriteFate>;

let readFate: StanceFateReader | null = null;

/** Hands the acts their fate read (`StanceRowSync`); answers the unregister. */
export function registerStanceFateReader(read: StanceFateReader): () => void {
  readFate = read;
  return () => {
    if (readFate === read) readFate = null;
  };
}

/** Every row write queued so far, for tests to settle. */
let allWrites: Promise<unknown> = Promise.resolve();
function track<T>(write: Promise<T>): Promise<T> {
  allWrites = Promise.all([allWrites, write.catch(() => undefined)]);
  return write;
}

const EXPIRED = "STAGED_WRITE_EXPIRED";
const NO_WORD_BACK = "APPROVAL_OUTCOME_UNKNOWN";
const WRITE_RULE = "WRITE_RULE_FAILED";
const says = (outcome: Outcome<unknown>, code: string) =>
  outcome.kind === "refused" && outcome.errors.some((error) => error.code === code);

type Staged = { readonly writeIds: readonly string[]; readonly expectation: Expectation };
type Verdict = "taken" | "expired" | "noWordBack" | "failed";

const sameIds = (row: DidntSignRow, ids: readonly string[]) =>
  row.retry.kind === "staged" &&
  row.retry.writeIds.length === ids.length &&
  row.retry.writeIds.every((id) => ids.includes(id));

/** Drops the account's other rows of these very writes: one signing is one row, and none once taken. */
async function dropRowsOf(account: string, ids: readonly string[], except?: string): Promise<void> {
  for (const row of await listDidntSignRows(account)) {
    if (row.id !== except && sameIds(row, ids)) await removeDidntSignRow(account, row.id);
  }
}

class Pressed implements PressedStanceAct {
  private readonly by: string;
  private readonly kind: StanceRowKind;
  private readonly subject: StanceSubject;
  private readonly pressedAt = Date.now();
  private kept: StanceRowKept;
  /** The writes its signing holds: its own, or the ones an earlier press of the same act staged. */
  private staged: Staged | null = null;
  /** The approval of `staged` is known to have left with no word back. */
  private knownUnanswered = false;
  /** This press named writes to sign. */
  private reached = false;
  private results: readonly WriteResult[] = [];
  private closed = false;
  private dropped = false;
  private answer: Outcome<unknown> | null = null;
  private entry: Promise<InFlightDidntSign | null> | null = null;
  /** The entry's writes, in the order they were asked for. */
  private ops: Promise<void> = Promise.resolve();
  /** An earlier press of another act, still said on the same surface. */
  private readonly earlier: Pressed | null;

  constructor(
    by: string,
    pressed: { readonly kind: StanceRowKind; readonly subject: StanceSubject; readonly kept: StanceRowKept },
    earlier: Pressed | null,
  ) {
    this.by = by;
    this.kind = pressed.kind;
    this.subject = pressed.subject;
    // THE SAME ACT PRESSED AGAIN IS THE SAME SIGNING (SigningAfterClose.md:27):
    // until this press names its writes, the first press's are what it asks.
    if (earlier !== null && earlier.sameActAs(pressed.kept)) {
      this.kept = earlier.kept;
      this.staged = earlier.staged;
      this.knownUnanswered = earlier.unanswered();
      this.earlier = earlier.earlier;
    } else {
      this.kept = pressed.kept;
      this.earlier = earlier;
    }
  }

  readonly progress: StanceActProgress = {
    named: (node, applicationId) => {
      const act = this.kept.act;
      this.kept = {
        ...this.kept,
        node,
        act: act.act === "vouch" ? { ...act, applicationId: applicationId ?? act.applicationId } : act,
      };
      if (this.closed && this.entry === null) this.writeDown();
      else void this.onEntry((entry) => entry.update(this.retry()));
    },
    staged: (writeIds, expectation) => {
      this.staged = { writeIds: [...writeIds], expectation };
      this.reached = true;
      this.results = [];
      return this.onEntry((entry) => entry.update(this.retry()));
    },
    answered: (results) => {
      this.results = results;
    },
  };

  close(): void {
    if (this.closed || this.dropped) return;
    this.closed = true;
    if (this.answer === null) this.writeDown();
    else void track(this.closeAnswered(this.answer).catch(() => {}));
  }

  drop(): void {
    this.dropped = true;
    void this.onEntry((entry) => entry.taken());
    if (this.closed) this.earlier?.close();
  }

  settle(outcome: Outcome<unknown>): Promise<StanceActEnd> {
    this.answer = outcome;
    return track(this.settled(outcome).catch((): StanceActEnd => "surface"));
  }

  private async settled(outcome: Outcome<unknown>): Promise<StanceActEnd> {
    if (outcome.kind === "success") {
      // Its landing is the control's to show, and never waits on custody.
      void track(this.leave().catch(() => {}));
      return "taken";
    }
    if (!this.closed) return "surface";
    if (!this.reached) this.earlier?.close();
    const entry = await this.entry;
    // Nothing could be written down: the target's own row carries it, as ever.
    if (entry === null) return "surface";
    // THE APPROVAL ITSELF REFUSED (ApprovePad.md:53: never a Retry that would
    // send it again): no vouch was staged, so there is nothing a row could ask.
    if (this.kind === "vouch" && this.staged === null && outcome.kind === "refused" && !says(outcome, WRITE_RULE)) {
      await this.onEntry((written) => written.taken());
      return "surface";
    }
    const verdict = await this.verdict(outcome);
    if (verdict === "taken") {
      await this.leave();
      return "taken";
    }
    if (verdict === "expired") {
      await this.onEntry((written) => written.taken());
      this.raiseCard();
      return "row";
    }
    await this.onEntry((written) => written.failed(verdict, this.retry(), this.neverLeft()));
    if (this.staged !== null) await dropRowsOf(this.by, this.staged.writeIds, entry.id);
    return "row";
  }

  /** Closed after its failure was said on the surface (the header's two exceptions). */
  private async closeAnswered(outcome: Outcome<unknown>): Promise<void> {
    if (outcome.kind === "success") return;
    if (!this.reached) this.earlier?.close();
    if (this.staged === null && !says(outcome, NO_WORD_BACK)) return;
    const owed = this.kind === "vouch";
    const verdict = await this.verdict(outcome);
    if (verdict === "expired" && owed) this.raiseCard();
    if (verdict !== "noWordBack" && !(verdict === "failed" && owed)) return;
    const id = await addDidntSignRow(this.by, {
      ...this.row(),
      state: verdict,
      approvalNeverLeft: this.neverLeft(),
    });
    if (this.staged !== null) await dropRowsOf(this.by, this.staged.writeIds, id);
  }

  /** DidntSign.md:29: the feed's did-not-land card stands in an expired row's place. */
  private raiseCard(): void {
    keepExpiredCards(this.by, [{ kind: this.kind, name: this.subject.name, at: Date.now() }]);
  }

  /** What an act that did not go through came to (DidntSign.md:29, :61). */
  private async verdict(outcome: Outcome<unknown>): Promise<Verdict> {
    if (says(outcome, EXPIRED)) return "expired";
    if (says(outcome, NO_WORD_BACK)) return "noWordBack";
    // Every approval is known not to have left: there is nothing to ask after.
    if (outcome.kind !== "failed" || this.staged === null || this.neverLeft()) return "failed";
    const read = readFate;
    if (read === null) return this.knownUnanswered ? "noWordBack" : "failed";
    const fates = await readFates((id) => read(id, this.by), this.staged.writeIds);
    const verdict = closedOfflineVerdict(fates);
    // A lookup that answers nothing changes nothing about what is known (`retry.ts` `unansweredRetry`).
    return verdict === "failed" && this.knownUnanswered && fates.every((fate) => fate === "unknown")
      ? "noWordBack"
      : verdict;
  }

  /** Taken: neither its entry nor a row of the same writes stands. */
  private async leave(): Promise<void> {
    await this.onEntry((entry) => entry.taken());
    if (this.staged !== null) await dropRowsOf(this.by, this.staged.writeIds);
  }

  /** The signer's word that no approval of these writes ever left: every one of them, or it is not known. */
  private neverLeft(): boolean {
    const ids = this.staged?.writeIds ?? [];
    return (
      ids.length > 0 &&
      !this.knownUnanswered &&
      this.results.length === ids.length &&
      this.results.every((result) => result.kind === "failed" && result.approvalNeverLeft === true)
    );
  }

  private unanswered(): boolean {
    return this.knownUnanswered || (this.answer !== null && says(this.answer, NO_WORD_BACK));
  }

  /** Whether `kept` is this act pressed again; what a read named since (the node, the application) aside. */
  private sameActAs(kept: StanceRowKept): boolean {
    const bare = ({ target, act }: StanceRowKept) =>
      JSON.stringify([
        target.kind,
        target.id,
        act.act,
        // One gesture whatever it nets (`severanceIntent`).
        act.act === "walkBack" ? null : pairOf(act.pick),
      ]);
    return bare(this.kept) === bare(kept);
  }

  private retry(): DidntSignRetry {
    const payload = payloadOf(this.kept);
    return this.staged === null ? { kind: "unstaged", payload } : { kind: "staged", ...this.staged, payload };
  }

  private row() {
    return {
      kind: this.kind,
      name: this.subject.name,
      mark: this.subject.mark,
      pressedAt: this.pressedAt,
      retry: this.retry(),
    };
  }

  /** Written down at the close, as far as the signing has come. */
  private writeDown(): void {
    const { act } = this.kept;
    // A vouch no application is named for could not be asked again: it is
    // written down as soon as the seam names one.
    if (act.act === "vouch" && act.applicationId === null) return;
    const entry = markDidntSignInFlight(this.by, this.row()).catch(() => null);
    this.entry = entry;
    this.ops = this.ops.then(async () => {
      await entry;
    });
    void track(this.ops);
  }

  /** Queues one write to the entry, in order; nothing before the close. */
  private onEntry(write: (entry: InFlightDidntSign) => Promise<void>): Promise<void> {
    const entry = this.entry;
    if (entry === null) return this.ops;
    this.ops = this.ops
      .then(async () => {
        const written = await entry;
        if (written !== null) await write(written);
      })
      .catch(() => {});
    return track(this.ops);
  }
}

/**
 * Takes an act up as `by` presses it. `earlier` is the act the same surface
 * still says did not go through, if one stands there.
 */
export function pressStanceAct(
  by: string,
  pressed: { readonly kind: StanceRowKind; readonly subject: StanceSubject; readonly kept: StanceRowKept },
  earlier: PressedStanceAct | null = null,
): PressedStanceAct {
  return new Pressed(by, pressed, earlier instanceof Pressed ? earlier : null);
}

/** Settles the acts' row writes, for tests. */
export async function stanceRowsSettledForTests(): Promise<void> {
  let seen: Promise<unknown> | null = null;
  while (seen !== allWrites) {
    seen = allWrites;
    await seen;
  }
}
