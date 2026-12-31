// The device's half of the write handshake (api-spec.md "The write
// flow"; Android mirror: WriteSigner.kt): a batch is checked against the
// gesture its user ordered before its first pre-signature (intent.ts),
// material persists BEFORE the submit, and the approve step verifies
// against that persisted copy, never the server's echo — the user never
// signs blind bytes.

import type { ApolloClient } from "@apollo/client";

import type { StagedWriteState } from "@/__generated__/graphql";
import { fetchMe } from "@/lib/api/auth-api";
import type { UserError } from "@/lib/api/outcome";
import {
  approveAct,
  fetchStagedWrite,
  hostPublicKey,
  submitProposal,
  type StagedWriteView,
} from "@/lib/api/writes-api";
import { ActorKey, HandshakeError } from "@/lib/crypto/actor-key";
import { equalBytes, fromBase64, toBase64 } from "@/lib/crypto/bytes";
import { CryptoUnavailableError } from "@/lib/crypto/hashing";
import type { PreSignedProposal, Proposal } from "@/lib/crypto/handshake";
import { decodeProposal, decodeVerifiedAct, encodePreCommitmentOf, WireError } from "@/lib/crypto/wire";
import type { AuthGuard } from "@/lib/session/guard";
import type { IdentityStore } from "@/lib/identity/store";
import { MARK, replaceWord, startWordStands, takeWordAway } from "./approval-marks";
import {
  CARRIED_LANDING_ALWAYS_READY,
  carriedDigest,
  type CarriedExpectationStore,
  type CarriedLandingGate,
} from "./carried";
import {
  checkIntent,
  IntentMismatch,
  type Expectation,
  type RegistrationExemption,
} from "./intent";
import { keyUsable } from "./key-usable";

export type WriteResult =
  /** Approved and relaying (or already landed) — the device's part is done. */
  | { kind: "done"; id: string; state: StagedWriteState }
  /**
   * Carried with the application: checked against its form, its expectation
   * kept in custody (carried.ts). Nothing is signed now — it signs at
   * the landing.
   */
  | { kind: "carried"; id: string }
  /** Seal-poll budget exhausted; material kept, resume() continues. */
  | { kind: "awaitingSeal"; id: string }
  /** The API refused; TERMINAL_REFUSALS decides whether material is cleared. */
  | { kind: "refused"; id: string; errors: readonly UserError[] }
  /** The device refused to sign a failing verification; material cleared. */
  | { kind: "rejectedByDevice"; id: string; reason: string }
  /** Transport fault; material kept, resume() retries. */
  | {
      kind: "failed";
      id: string;
      cause: unknown;
      /**
       * True only where this browser, at the moment the call returns, holds no
       * mark of an approval of this write: each tab marks the write in the
       * browser's storage before it starts the call that hands one to the
       * server, answered or not. ABSENT MEANS THE APPROVAL MAY HAVE LEFT. It
       * is always absent where the marks cannot tell: a storage that cannot be
       * read, a page that failed to write one, a page open for a week.
       *
       * What it cannot know: a mark another tab has written that the browser
       * does not show here yet (the standard gives no bound between two
       * processes); one that could not be written there, the storage being
       * full; one cleared with the site's data since; a tab still running a
       * build from before the marks; and another DEVICE of the account, which
       * may have approved a write both can sign (a Registration each finds by
       * its status poll). Nor does it say what comes later: the material is
       * kept, and a resume() in any tab may still approve.
       *
       * SO IT IS NEVER, BY ITSELF, LICENCE to prepare the act afresh or to
       * promise that nothing will happen. A consumer asks the same signing
       * again, or reads the write from the server first.
       */
      approvalNeverLeft?: boolean;
    };

export type WriteSigner = {
  /**
   * Runs the handshake for one staged write discovered on a poll.
   * Dispatches on the staged state so a crash between any two legs heals
   * here. The write is checked against `intent` first — the form's
   * expectation, or the named Registration exemption (intent.ts).
   */
  signStaged(
    staged: StagedWriteView,
    intent: Expectation | RegistrationExemption,
  ): Promise<WriteResult>;
  /**
   * Signs a whole staged batch, in order, and answers one result per
   * write.
   *
   * A prepare stages a batch — a post mints its record and one act per
   * drafted topic and reference — and every one of them is this device's
   * to sign. The loop belongs here rather than at each of the surfaces
   * that submit one, because a loop copied per surface is a loop that
   * drifts per surface. Android's `WriteSigner.sign(prepared)` is the
   * same seam.
   *
   * THE BATCH IS CHECKED WHOLE BEFORE ANYTHING IS SIGNED. `expected` is
   * the gesture rebuilt from its form state; one write that disagrees
   * refuses every write of the batch, before the first pre-signature —
   * writes are independent priced acts, so a refusal midway would leave
   * half a gesture standing. There is no overload without an expectation.
   *
   * A CARRIED write in the batch — an applicant's once-each post, Opinion or
   * Affinity — is checked with the rest and then not signed: its verified
   * digest is kept for the landing (carried.ts) and it answers `carried`.
   *
   * Sequential by construction: the legs share one device key and one
   * custody store, and the batch is small enough that concurrency would
   * buy less than it risks.
   */
  sign(writes: readonly StagedWriteView[], expected: Expectation): Promise<WriteResult[]>;
  /**
   * Whether this device holds a signing key at all — asked BEFORE a gesture
   * stages anything, so a surface can say the key is elsewhere instead of
   * failing a signature (PadKeyAbsent.md). Custody that cannot be reached
   * answers false: a device that cannot read its key cannot sign. Optional,
   * so a stand-in that omits it is read as holding one.
   */
  hasKey?(): Promise<boolean>;
  /**
   * Signs the batch carried with this account's application, released by
   * the landing (PR-88). No form is held at the landing, so each write is
   * checked against what was verified at its prepare (carried.ts): a write
   * this device holds an expectation for signs only if the served proposal
   * digests to it, its dependencies aside — the landing appends the ruled
   * completion, `[admission Registration, winning vouch]`. A write it holds
   * none for is a mismatch (no family is exempt), and one mismatch refuses
   * the whole batch before its first pre-signature.
   * Then the landing gate (`CarriedLandingGate`) is asked; a batch it holds
   * back is not signed and nothing of it is spent.
   */
  signCarriedAtLanding(writes: readonly StagedWriteView[]): Promise<WriteResult[]>;
  /** Continues every persisted handshake — the parked-acts entry point. */
  resume(): Promise<WriteResult[]>;
  /**
   * Asks ONE earlier signing again: the batch a surface already prepared,
   * by its staged-write ids, against the same expectation — a Retry's
   * "the same signing is asked again … AND NEVER anything else is signed"
   * (SigningAfterClose.md:27). Nothing is prepared.
   *
   * Every id is read back first, and the batch is then signed exactly as
   * `sign` signs it — the whole-batch intent check, then each write from
   * the state it is in now, with the material this device stored for it:
   * an approved write answers `done`, a pre-committed one is approved from
   * its stored nonces, an unsubmitted one re-sends them, and one that never
   * reached its pre-signature is pre-signed for the first time.
   *
   * A batch not read whole is not signed: an id that did not answer keeps
   * its result (`failed` or a read refusal, material kept), one that is gone
   * answers NOT_FOUND (material spent), and every other id answers `failed`
   * with nothing decided.
   *
   * Optional, as `hasKey` is, so a stand-in that omits it still types; a
   * caller without it retires the attempt instead of asking it again.
   */
  signAgain?(ids: readonly string[], expected: Expectation): Promise<WriteResult[]>;
};

/**
 * The seal-poll budget. Exported so `client-constants.test.ts` can pin
 * both numbers to the repo-root `client-constants.json` — the backend's
 * own export of what every client waits.
 */
export const SEAL_POLL_ATTEMPTS = 5;
export const SEAL_POLL_DELAY_MS = 1_000;

/**
 * Refusal codes that end a handshake for good — the material is spent.
 * Anything else (RATE_LIMITED backoff, INTERNAL fault, UNAUTHENTICATED,
 * a code this build does not know) keeps the material for resume().
 *
 * Exported for the same reason as the poll budget: the set is the
 * contract's, and the test pins it member-for-member.
 */
export const TERMINAL_REFUSALS: ReadonlySet<UserError["code"]> = new Set([
  "SIGNATURE_INVALID",
  "STAGED_WRITE_EXPIRED",
  "NOT_FOUND",
  "BAD_INPUT",
  "FORBIDDEN",
  "WRITE_RULE_FAILED",
]);

/**
 * The states of a write whose act is not sealed. An approval signs the seal,
 * so a write the server reads in one of these had none before that read
 * (postgres-store staged.rs: no state after the seal leads back to one).
 */
const UNSEALED: ReadonlySet<StagedWriteState> = new Set(["CARRIED", "AWAITING_PRE_SIGN", "SEALING"]);

/**
 * What this page knows, by staged-write id: the writes it has taken up at
 * all, and those whose approval call it has started. Shared by every signer
 * of the page, and never cleared: an approval that left stays left.
 */
const takenUp = new Set<string>();
const approvalStarted = new Set<string>();

/** A mark's value, `Date.now()`. Any other value marks as well, and is not ours to drop. */
const MARK_TIME = /^\d{13}$/;

/**
 * Nothing that ends a write ends the need for its mark: another tab may still
 * hold a view from before the approval. So a mark lasts two weeks, and a page
 * claims nothing by a missing one past its own first week. A page that read a
 * write before its approval is then too old to claim before the mark can go;
 * the week between them is for a corrected clock.
 */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const pageOpened = Date.now();

/** This page failed to write a mark, so another tab may have failed too: a missing one proves nothing. */
let markFailed = false;

/** Null where there is none (server rendering) and where the browser refuses it: its getter throws. */
function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Drops the marks past their two weeks, the start word changed before the first
 * one goes: a wrong clock can make a fresh mark look old. This page keeps the
 * word it opened with, so it claims nothing after a drop either. Never throws.
 */
function dropOldMarks(): void {
  try {
    const storage = browserStorage();
    if (storage === null) return;
    const old: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key === null || !key.startsWith(MARK)) continue;
      const time = storage.getItem(key);
      if (time !== null && MARK_TIME.test(time) && Date.now() - Number(time) > 2 * WEEK_MS) old.push(key);
    }
    if (old.length === 0) return;
    replaceWord(storage);
    for (const key of old) storage.removeItem(key);
  } catch {
    // They wait for the next page.
  }
}

/** Marks an approval call about to start, here and for the browser's other tabs. Never throws. */
function startApproval(id: string): void {
  approvalStarted.add(id);
  try {
    const storage = browserStorage();
    if (storage === null) markFailed = true;
    else storage.setItem(MARK + id, String(Date.now()));
  } catch {
    // Full, or refused: the signing goes on without it, and the other tabs learn it by the word.
    markFailed = true;
    takeWordAway();
  }
}

/**
 * Whether the marks say that no tab of this browser has started the write's
 * approval call, read from the storage now and never kept. False where they
 * cannot tell: any tab may then have resumed the stored material unseen. The
 * start word is read last (approval-marks.ts).
 */
function noApprovalMarked(id: string): boolean {
  if (approvalStarted.has(id) || markFailed) return false;
  const age = Date.now() - pageOpened;
  if (age < 0 || age >= WEEK_MS) return false;
  try {
    const storage = browserStorage();
    return storage !== null && storage.getItem(MARK + id) === null && startWordStands();
  } catch {
    return false;
  }
}

/**
 * What the marks say of one write now, for a caller about to let go of it: true
 * where no tab of this browser has started its approval, false where one has or
 * the marks cannot tell. It signs, sends and writes nothing, and true alone is
 * no leave to drop: the server's state is the caller's to read beside it.
 */
export function noApprovalStarted(id: string): boolean {
  return noApprovalMarked(id);
}

/**
 * The ids of `writes` no approval can have left for, by the state each view
 * carries. A view this signer just read (`readNow`) is the server's word; one
 * a caller hands in is trusted on its first use only, since after that it no
 * longer says what became of the write.
 */
function unapprovedOf(writes: readonly StagedWriteView[], readNow: boolean): ReadonlySet<string> {
  const unapproved = new Set<string>();
  for (const { id, state } of writes) {
    if (UNSEALED.has(state) && (readNow || !takenUp.has(id))) unapproved.add(id);
  }
  for (const { id } of writes) takenUp.add(id);
  return unapproved;
}

/**
 * A write that failed before its own approval call. `unapproved` is what was
 * known when this pass began; a pass running beside it, in this tab or
 * another, may have started the approval since.
 */
function failedBeforeApproval(id: string, cause: unknown, unapproved: boolean): WriteResult {
  return unapproved && noApprovalMarked(id)
    ? { kind: "failed", id, cause, approvalNeverLeft: true }
    : { kind: "failed", id, cause };
}

/**
 * The results as they stand when a call returns them. A batch's first may be
 * seconds old by then, and its approval started since by a resume() here or
 * in another tab: its claim is asked again, and taken off where it is gone.
 */
function asOfNow(results: readonly WriteResult[]): WriteResult[] {
  return results.map((result) =>
    result.kind === "failed" && result.approvalNeverLeft === true
      ? failedBeforeApproval(result.id, result.cause, true)
      : result,
  );
}

function synthesized(code: UserError["code"], message: string): UserError {
  return { code, message, field: null };
}

export function createWriteSigner(deps: {
  client: ApolloClient;
  guard: AuthGuard;
  store: IdentityStore;
  /** The prepare-time expectations of carried writes (carried.ts). */
  carried: CarriedExpectationStore;
  /** The landing's precondition (PR-89(iii)); ready by default. */
  carriedGate?: CarriedLandingGate;
  /** Injectable for tests; production uses the real timer. */
  sleep?: (ms: number) => Promise<void>;
}): WriteSigner {
  dropOldMarks();
  const { client, guard, store, carried } = deps;
  const carriedGate = deps.carriedGate ?? CARRIED_LANDING_ALWAYS_READY;
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  /** A write-leg refusal: clears the material only when it is spent. */
  async function refuse(id: string, errors: readonly UserError[]): Promise<WriteResult> {
    if (errors.length > 0 && errors.every((e) => TERMINAL_REFUSALS.has(e.code))) {
      await store.clearHandshake(id);
    }
    return { kind: "refused", id, errors };
  }

  /** A read-leg refusal: the handshake is intact server-side — keep the material. */
  function refuseKeeping(id: string, errors: readonly UserError[]): WriteResult {
    return { kind: "refused", id, errors };
  }

  async function reject(id: string, reason: string): Promise<WriteResult> {
    await store.clearHandshake(id);
    return { kind: "rejectedByDevice", id, reason };
  }

  async function done(id: string, state: StagedWriteState): Promise<WriteResult> {
    await store.clearHandshake(id);
    return { kind: "done", id, state };
  }

  function preCommitmentSignature(pre: PreSignedProposal): string {
    return toBase64(encodePreCommitmentOf(pre));
  }

  /**
   * From a submitted pre-commitment to the approval: await the seal
   * (bounded — the seal may be synchronous, in which case the loop never
   * runs), verify everything, sign the witness.
   */
  async function approveFrom(
    key: ActorKey,
    id: string,
    pre: PreSignedProposal,
    staged: StagedWriteView,
    unapprovedBefore: boolean,
  ): Promise<WriteResult> {
    let current = staged;
    // A read that finds the write past AWAITING_APPROVAL has seen an approval.
    const stillUnapproved = () => UNSEALED.has(current.state) || current.state === "AWAITING_APPROVAL";
    let unapproved = unapprovedBefore && stillUnapproved();
    let attempts = 0;
    while (current.verifiedAct === null) {
      if (current.state === "EXPIRED") {
        return refuse(id, [synthesized("STAGED_WRITE_EXPIRED", "garbage-collected unlanded")]);
      }
      if (attempts >= SEAL_POLL_ATTEMPTS) return { kind: "awaitingSeal", id };
      attempts += 1;
      await sleep(SEAL_POLL_DELAY_MS);
      const read = await guard.run(() => fetchStagedWrite(client, id));
      if (read.kind === "refused") return refuseKeeping(id, read.errors);
      if (read.kind === "failed") return failedBeforeApproval(id, read.cause, unapproved);
      if (read.value === null) {
        return { kind: "failed", id, cause: new Error("staged write vanished mid-seal") };
      }
      current = read.value;
      unapproved = unapproved && stillUnapproved();
    }

    const hostKey = await hostPublicKey(client);
    if (hostKey.kind === "refused") return refuseKeeping(id, hostKey.errors);
    if (hostKey.kind === "failed") return failedBeforeApproval(id, hostKey.cause, unapproved);

    let approvalSignature: string;
    try {
      const act = decodeVerifiedAct(fromBase64(current.verifiedAct));
      const witness = await key.approve(pre, act, fromBase64(hostKey.value));
      approvalSignature = toBase64(witness.approvalSignature);
    } catch (e) {
      // AN ENVIRONMENT FAULT IS NOT A VERDICT. A browser that cannot run
      // Ed25519 learned nothing about the host's seal, so the material must
      // survive: `rejectedByDevice` clears it, and a reader who opens the same
      // account in a browser that can verify would find the write already
      // spent by a check that never ran.
      if (e instanceof CryptoUnavailableError) return failedBeforeApproval(id, e, unapproved);
      if (e instanceof HandshakeError || e instanceof WireError) {
        return reject(id, e.message);
      }
      throw e;
    }

    // From here on the approval may have left, whatever comes back.
    startApproval(id);
    const approved = await guard.run(() => approveAct(client, id, approvalSignature));
    if (approved.kind === "refused") return refuse(id, approved.errors);
    if (approved.kind === "failed") return { kind: "failed", id, cause: approved.cause };
    return done(id, approved.value.state);
  }

  async function submitAndApprove(
    key: ActorKey,
    id: string,
    pre: PreSignedProposal,
    unapproved: boolean,
  ): Promise<WriteResult> {
    const submitted = await guard.run(() => submitProposal(client, id, preCommitmentSignature(pre)));
    if (submitted.kind === "refused") return refuse(id, submitted.errors);
    if (submitted.kind === "failed") return failedBeforeApproval(id, submitted.cause, unapproved);
    return approveFrom(key, id, pre, submitted.value, unapproved);
  }

  async function signOne(key: ActorKey, staged: StagedWriteView, unapproved: boolean): Promise<WriteResult> {
    const id = staged.id;
    const pre = await store.handshake(id);
    switch (staged.state) {
      case "AWAITING_PRE_SIGN": {
        if (pre !== null) {
          // The submit response was lost: re-send THIS device's material
          // — both stored nonces, never fresh ones.
          return submitAndApprove(key, id, pre, unapproved);
        }
        let fresh: PreSignedProposal;
        try {
          fresh = await key.preSign(decodeProposal(fromBase64(staged.canonicalProposal)));
        } catch (e) {
          if (e instanceof CryptoUnavailableError) return failedBeforeApproval(id, e, unapproved);
          if (e instanceof WireError || e instanceof HandshakeError) return reject(id, e.message);
          throw e;
        }
        await store.saveHandshake(id, fresh);
        return submitAndApprove(key, id, fresh, unapproved);
      }
      case "SEALING":
      case "AWAITING_APPROVAL":
      // Sent with no answer recorded: the SAME approval again settles it —
      // RELAYING, or the host's refusal (Android: WriteSigner.kt:310).
      case "APPROVAL_UNCONFIRMED": {
        if (pre !== null) return approveFrom(key, id, pre, staged, unapproved);
        // Pre-signed by another device, or custody was cleared. Not a
        // device rejection — the expiry re-stage recovers an unsent approval;
        // an unconfirmed one waits for the server to report its fate.
        return refuse(id, [
          synthesized("INTERNAL", "handshake material lost — awaiting re-stage"),
        ]);
      }
      case "RELAYING":
      case "LANDED":
        return done(id, staged.state);
      case "EXPIRED":
        return refuse(id, [synthesized("STAGED_WRITE_EXPIRED", "garbage-collected unlanded")]);
      case "CARRIED":
        // Carried with the application: never this device's to sign before
        // the landing releases it as AWAITING_PRE_SIGN. Nothing is spent. (A
        // fresh prepare's carried write never reaches here: the checked batch
        // keeps its expectation instead, `keepCarried`.)
        return refuseKeeping(id, [
          synthesized("INTERNAL", "carried with the application — it signs at the landing"),
        ]);
      default:
        // A state this build does not know (the generated union lags the
        // server): refuse without spending the material — an updated
        // build resumes it. Android's WriteState.UNKNOWN twin.
        return refuseKeeping(id, [
          synthesized("INTERNAL", "staged-write state this app version does not know"),
        ]);
    }
  }

  /**
   * The staged write as the server holds it now, or the result that ends
   * this id when it cannot be read: a read-leg refusal or fault keeps the
   * material, a write that is gone spends it.
   */
  async function current(
    id: string,
  ): Promise<{ kind: "staged"; staged: StagedWriteView } | { kind: "ended"; result: WriteResult }> {
    const read = await guard.run(() => fetchStagedWrite(client, id));
    if (read.kind === "refused") return { kind: "ended", result: refuseKeeping(id, read.errors) };
    if (read.kind === "failed") return { kind: "ended", result: { kind: "failed", id, cause: read.cause } };
    if (read.value === null) {
      // Collected long ago — the handshake can never finish.
      return { kind: "ended", result: await refuse(id, [synthesized("NOT_FOUND", "staged write is gone")]) };
    }
    return { kind: "staged", staged: read.value };
  }

  async function resumeOne(key: ActorKey, id: string): Promise<WriteResult> {
    const pre = await store.handshake(id);
    if (pre === null) {
      return { kind: "failed", id, cause: new Error("no handshake material for this id") };
    }
    const read = await current(id);
    if (read.kind === "ended") return read.result;
    return signOne(key, read.staged, unapprovedOf([read.staged], true).has(id));
  }

  /**
   * The key this account may sign with, or why it may not.
   *
   * A CUSTODY SLOT HOLDING A KEY SAYS NOTHING ABOUT WHOSE IT IS
   * (`key-usable.ts`). The registration path has always compared the
   * slot against the account's attached public key before signing;
   * post-membership writes pass through here, so they get the same
   * check at the one place all of them cross.
   *
   * A `me` read that does not answer leaves the question OPEN, and an
   * open question is not a verdict: `failed` keeps the material and
   * resume() retries, where refusing would spend a write on a dropped
   * connection.
   *
   * THE READ IS LIVE, AND COSTS A ROUND TRIP. `fetchMe` is
   * `network-only`, so this adds one to a handshake that already spends
   * prepare, submit, approve and the seal poll — proportionate for the
   * check that decides whether this device may sign at all, and it is
   * paid once per BATCH rather than once per write.
   */
  async function accountKey(): Promise<
    | { kind: "key"; key: ActorKey }
    | { kind: "absent" }
    | { kind: "foreign" }
    | { kind: "unknown"; cause: unknown }
  > {
    const key = await store.actorKey();
    if (key === null) return { kind: "absent" };
    const me = await guard.run(() => fetchMe(client));
    if (me.kind === "refused") {
      return { kind: "unknown", cause: new Error("the account could not be read") };
    }
    if (me.kind === "failed") return { kind: "unknown", cause: me.cause };
    if (!keyUsable(toBase64(key.publicKeyBytes()), me.value.actorPubkey ?? null)) {
      return { kind: "foreign" };
    }
    return { kind: "key", key };
  }

  /** What a non-key answer means for one write. */
  function withoutKey(
    id: string,
    answer: { kind: "absent" } | { kind: "foreign" } | { kind: "unknown"; cause: unknown },
    unapproved: boolean,
  ): WriteResult {
    switch (answer.kind) {
      case "absent":
        return failedBeforeApproval(id, new Error("no actor key on this device"), unapproved);
      case "foreign":
        // LOUD, AND NOT SPENT. The write is intact server-side and a
        // restore of the account's own key finishes it, so this keeps
        // the material exactly as a read-leg refusal does.
        return refuseKeeping(id, [
          synthesized("FORBIDDEN", "the key on this device is not this account's"),
        ]);
      case "unknown":
        return failedBeforeApproval(id, answer.cause, unapproved);
    }
  }

  /**
   * Why the batch is not what its user ordered, or null when it is. A
   * proposal that does not parse is a refusal too — the device cannot
   * check what it cannot read.
   */
  async function intentRefusal(
    key: ActorKey,
    writes: readonly StagedWriteView[],
    intent: Expectation | RegistrationExemption,
  ): Promise<string | null> {
    try {
      const proposals = writes.map((staged) => decodeProposal(fromBase64(staged.canonicalProposal)));
      if (intent.kind === "registrationExemption") {
        return proposals.every((p) => p.body.family === "registration")
          ? null
          : "only a Registration is exempt from the intent check";
      }
      checkIntent(intent, await key.address(), proposals);
      return null;
    } catch (e) {
      if (e instanceof IntentMismatch || e instanceof WireError) return e.message;
      throw e;
    }
  }

  /** The whole batch refused by the device: nothing of it is signed. */
  async function rejectAll(
    writes: readonly StagedWriteView[],
    reason: string,
  ): Promise<WriteResult[]> {
    const results: WriteResult[] = [];
    for (const staged of writes) results.push(await reject(staged.id, reason));
    return results;
  }

  /** Every write of the batch failed on an environment fault: nothing decided, nothing spent. */
  function failedAll(
    writes: readonly StagedWriteView[],
    cause: unknown,
    unapproved: ReadonlySet<string>,
  ): WriteResult[] {
    return writes.map((staged) => failedBeforeApproval(staged.id, cause, unapproved.has(staged.id)));
  }

  /**
   * The carried branch at the prepare (PR-88 (a)): the write passed the
   * batch's intent check against its form, so what was verified is kept —
   * its digest, dependencies excluded — for the landing to sign against.
   * Nothing is pre-signed.
   */
  async function keepCarried(staged: StagedWriteView, unapproved: boolean): Promise<WriteResult> {
    try {
      const proposal = decodeProposal(fromBase64(staged.canonicalProposal));
      await carried.save(staged.id, await carriedDigest(proposal));
    } catch (e) {
      // The check already decoded these bytes, so what is left is the
      // environment or custody failing — not a verdict on the write. The
      // write stays carried server-side either way.
      return failedBeforeApproval(staged.id, e, unapproved);
    }
    return { kind: "carried", id: staged.id };
  }

  async function signChecked(
    writes: readonly StagedWriteView[],
    intent: Expectation | RegistrationExemption,
    unapproved: ReadonlySet<string>,
  ): Promise<WriteResult[]> {
    if (writes.length === 0) return [];
    const answer = await accountKey();
    if (answer.kind !== "key") return writes.map((staged) => withoutKey(staged.id, answer, unapproved.has(staged.id)));
    let refusal: string | null;
    try {
      refusal = await intentRefusal(answer.key, writes, intent);
    } catch (e) {
      // A browser that cannot hash learned nothing about the batch —
      // the same environment-fault rule as the approve step.
      if (e instanceof CryptoUnavailableError) return failedAll(writes, e, unapproved);
      throw e;
    }
    if (refusal !== null) return rejectAll(writes, refusal);
    const results: WriteResult[] = [];
    for (const staged of writes) {
      results.push(
        staged.state === "CARRIED" && intent.kind === "expectation"
          ? await keepCarried(staged, unapproved.has(staged.id))
          : await signOne(answer.key, staged, unapproved.has(staged.id)),
      );
    }
    return results;
  }

  /**
   * Why the released carried batch is not what this device verified at its
   * prepare, or null when every write matches its kept expectation.
   * Dependencies are never compared: the landing completes them.
   */
  async function carriedRefusal(writes: readonly StagedWriteView[]): Promise<string | null> {
    for (const staged of writes) {
      let proposal: Proposal;
      try {
        proposal = decodeProposal(fromBase64(staged.canonicalProposal));
      } catch (e) {
        if (e instanceof WireError) return e.message;
        throw e;
      }
      const kept = await carried.get(staged.id);
      if (kept === null) {
        return "this device holds no prepare-time check for the released carried write";
      }
      if (!equalBytes(kept, await carriedDigest(proposal))) {
        return "the released carried write is not the one this device verified at its prepare";
      }
    }
    return null;
  }

  /**
   * Whether the landing's expectation for a write has served its purpose: the
   * write was pre-signed and submitted (it has left the carried batch for the
   * handshake custody), or it is gone. Anything else keeps it — a write still
   * awaiting its pre-signature is checked against it again on the next poll,
   * and a refused one stays refused.
   */
  function expectationSpent(result: WriteResult): boolean {
    switch (result.kind) {
      case "done":
      case "awaitingSeal":
        return true;
      case "refused":
        return result.errors.some(
          (e) => e.code === "STAGED_WRITE_EXPIRED" || e.code === "NOT_FOUND",
        );
      default:
        return false;
    }
  }

  async function signReleased(writes: readonly StagedWriteView[]): Promise<WriteResult[]> {
    if (writes.length === 0) return [];
    const unapproved = unapprovedOf(writes, false);
    const answer = await accountKey();
    if (answer.kind !== "key") return writes.map((staged) => withoutKey(staged.id, answer, unapproved.has(staged.id)));
    let refusal: string | null;
    try {
      refusal = await carriedRefusal(writes);
    } catch (e) {
      if (e instanceof CryptoUnavailableError) return failedAll(writes, e, unapproved);
      throw e;
    }
    // The expectations are NOT cleared by a refusal: the write stays released
    // server-side and is checked against them again on the next poll.
    if (refusal !== null) return rejectAll(writes, refusal);
    const readiness = await carriedGate(writes);
    if (readiness.kind !== "ready") return failedAll(writes, new Error(readiness.reason), unapproved);
    const results: WriteResult[] = [];
    for (const staged of writes) {
      const result = await signOne(answer.key, staged, unapproved.has(staged.id));
      if (expectationSpent(result)) await carried.clear(staged.id);
      results.push(result);
    }
    return results;
  }

  return {
    async signStaged(staged, intent) {
      const [result] = asOfNow(await signChecked([staged], intent, unapprovedOf([staged], false)));
      return result;
    },

    async sign(writes, expected) {
      return asOfNow(await signChecked(writes, expected, unapprovedOf(writes, false)));
    },

    // THE SAME PREDICATE AS SIGNING (`keyUsable`, through `accountKey`): a
    // slot key the account has not attached is not here, so every pad and
    // row that asks agrees with what the signature will check. An attached
    // key that cannot be read (offline, a status fault) leaves the answer at
    // "here" — signing re-checks it before anything is signed, and an offline
    // reader is not shown a restore on a guess.
    hasKey() {
      return accountKey().then(
        (answer) => answer.kind === "key" || answer.kind === "unknown",
        () => false,
      );
    },

    async signCarriedAtLanding(writes) {
      return asOfNow(await signReleased(writes));
    },

    async resume() {
      const ids = await store.handshakeIds();
      if (ids.length === 0) return [];
      const answer = await accountKey();
      // No write was read back, so nothing is known of an earlier approval.
      if (answer.kind !== "key") return ids.map((id) => withoutKey(id, answer, false));
      const results: WriteResult[] = [];
      for (const id of ids) results.push(await resumeOne(answer.key, id));
      return asOfNow(results);
    },

    async signAgain(ids, expected) {
      const reads: Awaited<ReturnType<typeof current>>[] = [];
      for (const id of ids) reads.push(await current(id));
      const staged: StagedWriteView[] = [];
      for (const read of reads) if (read.kind === "staged") staged.push(read.staged);
      const unapproved = unapprovedOf(staged, true);
      if (staged.length === reads.length) return asOfNow(await signChecked(staged, expected, unapproved));
      // Nothing is awaited from here to the return, so these are as of now.
      return reads.map(
        (read, i): WriteResult =>
          read.kind === "ended"
            ? read.result
            : failedBeforeApproval(
                ids[i],
                new Error("the batch was not read whole; nothing signed"),
                unapproved.has(ids[i]),
              ),
      );
    },
  };
}
