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
// may have gone through (PadFailed.md:63), and a vouch whose approval was
// taken, or got no answer and may have been, is still owed (ApprovePad.md:37).
//
// ONE ACT IS ONE ROW (SigningAfterClose.md:27): an act taken anywhere takes
// its other rows with it (`stanceActsLanded`), one written down joins the row
// that stands (`keepOneRow`), and its surface and its row never sign it at once.

import { CombinedGraphQLErrors } from "@apollo/client/errors";

import type { Outcome } from "@/lib/api/outcome";
import { keepExpiredCards } from "@/lib/didnt-sign/expired-cards";
import {
  addDidntSignRow,
  closedOfflineVerdict,
  dropDidntSignEntriesWhere,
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
import { forgetLandedApproval } from "@/lib/invites/landed-approvals";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";
import { dropSignedPicks, sameTarget } from "./kept-picks";
import type { StancePair } from "./model";
import { noteLandedFromRow } from "./stance-attempts";
import type { StanceActProgress, StanceCommit, StanceTarget } from "./stance-data";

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
/** The server's word that an application takes no approval: approved, refused or gone (onboarding.rs). */
export const UNUSABLE = "BAD_INPUT";
const says = (outcome: Outcome<unknown>, code: string) =>
  outcome.kind === "refused" && outcome.errors.some((error) => error.code === code);

type Staged = { readonly writeIds: readonly string[]; readonly expectation: Expectation };
type Verdict = "taken" | "expired" | "noWordBack" | "failed";

const sameIds = (row: DidntSignRow, ids: readonly string[]) =>
  row.retry.kind === "staged" &&
  row.retry.writeIds.length === ids.length &&
  row.retry.writeIds.every((id) => ids.includes(id));

// ---- one act is one row ------------------------------------------------------

type Act = Pick<StanceRowKept, "target" | "act">;

/**
 * Whether two acts sign the same thing: the same pick toward the same target
 * whatever dialog asked, a walk-back whatever it nets, a vouch of the same
 * application. A different pick toward the target is another act.
 */
export function sameStanceAct(a: Act, b: Act): boolean {
  const one = a.act;
  const other = b.act;
  if (one.act === "vouch" && other.act === "vouch" && one.applicationId !== null && other.applicationId !== null) {
    return one.applicationId === other.applicationId;
  }
  if (one.act !== other.act || !sameTarget(a.target, b.target)) return false;
  return (
    one.act !== "pick" ||
    other.act !== "pick" ||
    (one.pick.pDirected === other.pick.pDirected && one.pick.pInterest === other.pick.pInterest)
  );
}

/** Orders presses and landings within this page load, finer than the clock. */
let moment = 0;
/** What landed in this page load, for an act pressed before and written down after. */
const landings: { readonly account: string; readonly act: Act; readonly at: number }[] = [];

const landedSince = (account: string, act: Act, since: number) =>
  landings.some((landing) => landing.account === account && landing.at > since && sameStanceAct(landing.act, act));

/** Spends the kept pick of an act found taken where no surface says its landing. */
export async function spendKeptPick(account: string, { target, act }: Act): Promise<void> {
  if (act.act === "walkBack") return;
  await dropSignedPicks(account, [{ target, pick: act.pick }], act.act === "vouch" ? "approval" : "opinion");
}

/**
 * THESE ACTS OF THE ACCOUNT'S WERE TAKEN (SigningAfterClose.md:27), from a
 * pad, a dialog, a hold, a row's Retry or the kept batch: every other entry of
 * the same act leaves, since its Retry would sign the act a second time.
 * `writeIds`, where known, are the writes that were taken: the seam's own
 * memory of them is spent, so the reader's next press is a new act.
 */
export function stanceActsLanded(
  account: string,
  acts: readonly Act[],
  writeIds: readonly string[] = [],
): Promise<void> {
  const cutoff = Date.now();
  const at = ++moment;
  for (const act of acts) {
    landings.push({ account, act, at });
    if (act.act.act === "vouch" && act.act.applicationId !== null) forgetLandedApproval(account, act.act.applicationId);
  }
  noteLandedFromRow(writeIds);
  return track(
    dropDidntSignEntriesWhere(account, (row) => {
      if (row.pressedAt > cutoff) return false;
      if (writeIds.length > 0 && sameIds(row, writeIds)) return true;
      const kept = stanceKeptOf(row);
      return kept !== null && acts.some((act) => sameStanceAct(act, kept));
    }).catch(() => {}),
  );
}

/** What a commit that answered `success` landed: the act asked, or the earlier picks it names. */
export function stanceCommitLanded(
  account: string,
  asked: Act,
  commit: Partial<StanceCommit>,
  writeIds: readonly string[] = [],
): Promise<void> {
  // An approval the server holds no word on, or a detour that signed nothing: no landing is known.
  if (commit.unconfirmed === true || commit.records === 0) return Promise.resolve();
  if (commit.landed === undefined) return stanceActsLanded(account, [asked], writeIds);
  return stanceActsLanded(
    account,
    commit.landed.map(({ target, pick }): Act => ({ target, act: { act: "pick", pick, asked: "none" } })),
    writeIds,
  );
}

/** How much a row knows: writes to ask again over none, no Retry least, and no word back over a plain failure. */
const knows = ({ retry, state }: DidntSignRow) =>
  (retry.kind === "staged" ? 4 : retry.kind === "none" ? 0 : 2) + (state === "noWordBack" ? 1 : 0);

/**
 * The row `id` was just written: it and the account's other rows of the same
 * act become the one that knows most, itself where they know the same or hold
 * the very same writes.
 */
export async function keepOneRow(account: string, id: string): Promise<void> {
  const rows = await listDidntSignRows(account);
  const written = rows.find((row) => row.id === id);
  if (written === undefined) return;
  const act = stanceKeptOf(written);
  const ids = written.retry.kind === "staged" ? written.retry.writeIds : [];
  let best = written;
  const twins = [written];
  for (const row of rows) {
    if (row.id === id) continue;
    const sameWrites = ids.length > 0 && sameIds(row, ids);
    const kept = stanceKeptOf(row);
    if (!sameWrites && (act === null || kept === null || !sameStanceAct(act, kept))) continue;
    twins.push(row);
    if (!sameWrites && knows(row) > knows(best)) best = row;
  }
  for (const row of twins) if (row !== best) await removeDidntSignRow(account, row.id);
}

/** The acts being signed now, by the surface they were pressed on and by a row's Retry. */
type Signing = { readonly account: string; readonly act: () => Act };
const onSurfaces = new Set<Signing>();
const onRows = new Set<Signing>();

/** Every signing this load began, so an older answer is never read as the last one. */
const begun: (Signing & { readonly at: number })[] = [];

function hold(among: Set<Signing>, signing: Signing): () => void {
  among.add(signing);
  begun.push({ ...signing, at: ++moment });
  return () => void among.delete(signing);
}
const signedAgainSince = (account: string, act: Act, since: number) =>
  begun.some((signing) => signing.account === account && signing.at > since && sameStanceAct(signing.act(), act));
const holds = (among: Set<Signing>, account: string, act: Act) =>
  [...among].some((signing) => signing.account === account && sameStanceAct(signing.act(), act));

/** Holds an act no row is kept for (a hold, a line's Retry) while its surface signs it. */
export function surfaceSigns(account: string, act: Act): () => void {
  return hold(onSurfaces, { account, act: () => act });
}

/** Whether this very act is being signed by its row's Retry: a press beside it would sign it twice. */
export function signedByItsRow(account: string, act: Act): boolean {
  return holds(onRows, account, act);
}

/** Holds the act while its row's Retry signs it; null where its own surface is signing it already. */
export function rowSigns(account: string, act: Act): (() => void) | null {
  return holds(onSurfaces, account, act) ? null : hold(onRows, { account, act: () => act });
}

class Pressed implements PressedStanceAct {
  private readonly by: string;
  private readonly kind: StanceRowKind;
  private readonly subject: StanceSubject;
  private readonly pressedAt = Date.now();
  private kept: StanceRowKept;
  /** The writes its signing holds: its own, or the ones an earlier press of the same act staged. */
  private staged: Staged | null = null;
  /** Its place among this load's presses and landings. */
  private readonly at = ++moment;
  /** An approval of `staged` may have left in an earlier press, or did with no word back. */
  private knownUnanswered = false;
  /** An earlier press signed `staged`, and what became of its approval is not known here. */
  private again = false;
  /** This press came as far as its request: the seam named what it asks for. */
  private requested = false;
  /** An approval request got no answer: the server may have taken it and staged its vouch. */
  private approvalLost = false;
  /** Another surface or a row signed the same act since the press this one inherits from. */
  private readonly signedBetween: boolean = false;
  /** Ends its claim as an act being signed. */
  private readonly signed: () => void;
  /** The moment its own signing began: a later one of the same act is not its answer's. */
  private readonly began: number;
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
      this.knownUnanswered = earlier.mayHaveLeft();
      this.approvalLost = earlier.approvalLost;
      this.signedBetween = signedAgainSince(by, earlier.kept, earlier.began);
      this.earlier = earlier.earlier;
    } else {
      this.kept = pressed.kept;
      this.earlier = earlier;
    }
    this.signed = hold(onSurfaces, { account: by, act: () => this.kept });
    this.began = moment;
  }

  readonly progress: StanceActProgress = {
    named: (node, applicationId) => {
      this.requested = true;
      const act = this.kept.act;
      this.kept = {
        ...this.kept,
        node,
        act: act.act === "vouch" ? { ...act, applicationId: applicationId ?? act.applicationId } : act,
      };
      if (this.closed && this.entry === null) this.writeDown();
      else void this.onEntry((entry) => entry.update(this.retry()));
    },
    staged: (writeIds, expectation, again = false) => {
      const before = this.staged;
      const same =
        before !== null && before.writeIds.length === writeIds.length && before.writeIds.every((id) => writeIds.includes(id));
      if (!same) this.knownUnanswered = false;
      // What this surface's earlier press came to is known (`knownUnanswered`);
      // what a signing it never heard of came to is not.
      this.again = again && (!same || this.signedBetween);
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
    this.signed();
    void this.onEntry((entry) => entry.taken());
    if (this.closed) this.earlier?.close();
  }

  settle(outcome: Outcome<unknown>): Promise<StanceActEnd> {
    this.answer = outcome;
    this.signed();
    if (
      this.kept.act.act === "vouch" &&
      this.staged === null &&
      this.requested &&
      outcome.kind === "failed" &&
      !CombinedGraphQLErrors.is(outcome.cause)
    ) {
      this.approvalLost = true;
    }
    return track(this.settled(outcome).catch((): StanceActEnd => "surface"));
  }

  private async settled(outcome: Outcome<unknown>): Promise<StanceActEnd> {
    if (outcome.kind === "success") {
      // Its landing is the control's to show, and never waits on custody.
      void track(this.leave((outcome.value ?? {}) as Partial<StanceCommit>).catch(() => {}));
      return "taken";
    }
    if (!this.closed) return "surface";
    if (!this.reached) this.earlier?.close();
    const entry = await this.entry;
    // Nothing could be written down: the target's own row carries it, as ever.
    if (entry === null) return "surface";
    // THE APPLICATION TURNED UNUSABLE (ApprovePad.md:53: never a Retry that
    // would send it again): no vouch was staged, so there is nothing a row
    // could ask. Any other refusal passes, and its row keeps its Retry; so
    // does one after a request with no answer, which the server may have taken.
    if (this.kind === "vouch" && this.staged === null && !this.approvalLost && says(outcome, UNUSABLE)) {
      await this.onEntry((written) => written.taken());
      return "surface";
    }
    const verdict = await this.verdict(outcome);
    // The same act landed from another surface or its row meanwhile: nothing is owed.
    if (landedSince(this.by, this.kept, this.at)) {
      await this.onEntry((written) => written.taken());
      return "row";
    }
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
    await keepOneRow(this.by, entry.id);
    return "row";
  }

  /** Closed after its failure was said on the surface (the header's two exceptions). */
  private async closeAnswered(outcome: Outcome<unknown>): Promise<void> {
    if (outcome.kind === "success") return;
    if (!this.reached) this.earlier?.close();
    const { act } = this.kept;
    // An approval request that got no answer may have been taken, and then its
    // vouch is owed (ApprovePad.md:37): its row reads the staged writes first.
    const lost = this.staged === null && this.approvalLost && act.act === "vouch" && act.applicationId !== null;
    if (this.staged === null && !lost && !says(outcome, NO_WORD_BACK)) return;
    const owed = this.kind === "vouch";
    const fates: WriteFate[] = [];
    const verdict = await this.verdict(outcome, fates);
    if (landedSince(this.by, this.kept, this.at)) return;
    if (verdict === "taken") {
      await this.leave();
      await spendKeptPick(this.by, this.kept);
      return;
    }
    if (verdict === "expired" && owed) this.raiseCard();
    if (verdict !== "noWordBack" && !(verdict === "failed" && owed)) return;
    const id = await addDidntSignRow(this.by, {
      ...this.row(),
      state: verdict,
      // The surface's answer can be older than the writes' last signing: the
      // word is kept only where the server, asked now, holds every one open.
      approvalNeverLeft:
        this.neverLeft() &&
        !signedAgainSince(this.by, this.kept, this.began) &&
        fates.length > 0 &&
        fates.every((fate) => fate === "open"),
    });
    await keepOneRow(this.by, id);
  }

  /** DidntSign.md:29: the feed's did-not-land card stands in an expired row's place. */
  private raiseCard(): void {
    keepExpiredCards(this.by, [{ kind: this.kind, name: this.subject.name, at: Date.now() }]);
  }

  /**
   * What an act that did not go through came to (DidntSign.md:29, :61).
   * `asked` receives the fates where the caller reads them itself: the answer
   * is then not the moment's, so they are always asked for.
   */
  private async verdict(outcome: Outcome<unknown>, asked?: WriteFate[]): Promise<Verdict> {
    if (says(outcome, EXPIRED)) return "expired";
    if (says(outcome, NO_WORD_BACK)) return "noWordBack";
    if (this.staged === null) return "failed";
    // Every approval is known not to have left: there is nothing to ask after.
    if (asked === undefined && this.neverLeft()) return "failed";
    if (outcome.kind !== "failed" && !this.mayHaveLeft()) return "failed";
    const read = readFate;
    const { writeIds } = this.staged;
    const fates = read === null ? writeIds.map((): WriteFate => "unknown") : await readFates((id) => read(id, this.by), writeIds);
    asked?.push(...fates);
    const verdict = closedOfflineVerdict(fates);
    // An approval that may have left, and no server to say (PadFailed.md:63):
    // that is no plain failure. Asked and answered, the server's word stands.
    return verdict === "failed" && this.mayHaveLeft() && fates.some((fate) => fate === "unknown")
      ? "noWordBack"
      : verdict;
  }

  /** Taken: neither its entry nor any row of the same act stands, and its writes are spent. */
  private async leave(commit: Partial<StanceCommit> = {}): Promise<void> {
    const landed = stanceCommitLanded(
      this.by,
      this.kept,
      commit,
      // An earlier pick landed in this one's place: only writes told to this press are its own.
      commit.landed === undefined || this.reached ? (this.staged?.writeIds ?? []) : [],
    );
    await this.onEntry((entry) => entry.taken());
    await landed;
  }

  /** The signer's word that no approval of these writes ever left: every one of them, or it is not known. */
  private neverLeft(): boolean {
    const ids = this.staged?.writeIds ?? [];
    return (
      ids.length > 0 &&
      !this.knownUnanswered &&
      !this.again &&
      this.results.length === ids.length &&
      this.results.every((result) => result.kind === "failed" && result.approvalNeverLeft === true)
    );
  }

  /** Whether an approval of its writes left with no word back, or may have (`WriteResult.approvalNeverLeft`). */
  private mayHaveLeft(): boolean {
    if (this.staged === null) return false;
    if (this.knownUnanswered || this.again) return true;
    if (!this.reached) return this.signedBetween;
    if (this.answer !== null && says(this.answer, NO_WORD_BACK)) return true;
    return this.results.some((result) => result.kind === "failed" && result.approvalNeverLeft !== true);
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
