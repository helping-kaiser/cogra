// THE REMOVALS ON THEIR WAY — one store for the whole app, so an author's
// Remove outlives the dialog it was pressed in (FeedRemoveConfirm.md:21-29,
// RemoveConfirm.md:21-29, CommentRemoveConfirm.md:21-29).
//
// Pressed, the removal belongs to this store, not to the dialog: the dialog's
// `Close` (or the scrim, Back, Escape) lets go of the surface and NEVER
// cancels the removal. While the dialog stands it is the removal's surface —
// its fault line, its `Retry`. Once it is closed the removed thing's own row
// carries the wait (`Removing…`) and, if the removal does not go through, the
// house line `That didn't go through.` with `Retry`, which asks the same
// removal again. A removal signs nothing (api-spec.md, `removeContent`), so
// it never stands as a row on DidntSign.
//
// Keyed by the node (post or comment id): a node has at most one removal on
// its way, which is also what refuses a second press.

import type { Removal } from "@/lib/api/removal-api";
import type { ActPress } from "@/lib/session/act-surface";

export type RemoveKind = "post" | "comment";

/** What one removal asks: the node, and the genesis record `removeContent` names. */
export type RemovalAsk = {
  readonly kind: RemoveKind;
  readonly node: string;
  readonly record: string;
  /** Whose removal it is: a Retry, wherever it stands, sends as no other account. */
  readonly press?: ActPress;
};

/** A removal's answer: taken with the node's mark, or not, with the dialog's fault line. */
export type RemovalResult =
  | { readonly ok: true; readonly removal: Removal }
  | { readonly ok: false; readonly fault: string };

export type RemovalSender = (ask: RemovalAsk) => Promise<RemovalResult>;

export type RemovalEntry = {
  readonly ask: RemovalAsk;
  readonly phase: "inFlight" | "failed";
  /** The dialog's fault line for the last failed attempt (the answered fault's, or the no-answer line). */
  readonly fault: string | null;
  /** The dialog was left while this removal was out: the node's own row carries it. */
  readonly closed: boolean;
  /**
   * The row's `Removing…` stands from the start of this attempt: a dialog
   * closed on a removal already out (`:23`). A Retry from the row waits the
   * 200ms first (`:29`).
   */
  readonly pendingAtOnce: boolean;
};

type Live = RemovalEntry & {
  /** The host's own swap, the node wearing its mark (RemoveConfirm.md:11). */
  readonly onTaken: (removal: Removal) => void;
  /** Which attempt this is, so a stale answer never writes over a newer one. */
  readonly attempt: number;
};

export class Removals {
  private readonly entries = new Map<string, Live>();
  private readonly listeners = new Set<() => void>();
  private version = 0;
  private attempts = 0;

  constructor(private readonly send: RemovalSender) {}

  entry(node: string): RemovalEntry | null {
    return this.entries.get(node) ?? null;
  }

  /**
   * The removals that stand failed right now — what a surface opened now
   * found already failed elsewhere (the stream's own snackbar carries only a
   * failure made while it is open, ReelMenu.md:57).
   */
  failedNow(): ReadonlySet<RemovalEntry> {
    return new Set([...this.entries.values()].filter((entry) => entry.phase === "failed"));
  }

  /** A counter that moves with every change, for `useSyncExternalStore`. */
  snapshot = (): number => this.version;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * The dialog's Remove (or its Retry). Refuses a second press: a node whose
   * removal is still out sends nothing more.
   */
  start(ask: RemovalAsk, onTaken: (removal: Removal) => void): void {
    const current = this.entries.get(ask.node);
    if (current?.phase === "inFlight") return;
    this.run(ask, onTaken, false, false);
  }

  /**
   * The row's Retry, under the node's words: the same removal asked again,
   * the dialog still closed.
   */
  retry(node: string): void {
    const current = this.entries.get(node);
    if (current === undefined || current.phase !== "failed") return;
    this.run(current.ask, current.onTaken, true, false);
  }

  /**
   * The dialog let go — Close, the scrim, Back, Escape. A removal still out
   * goes on, its wait now on the node's row; one that failed in the dialog is
   * left as it stands (nothing was removed, and the dialog said so).
   */
  close(node: string): void {
    const current = this.entries.get(node);
    if (current === undefined) return;
    if (current.phase === "inFlight") {
      this.entries.set(node, { ...current, closed: true, pendingAtOnce: true });
    } else if (!current.closed) {
      this.entries.delete(node);
    }
    this.bump();
  }

  /**
   * A dialog raised again over a node this store holds: a removal still out
   * is the dialog's again, and a failed one is forgotten for a fresh asking.
   */
  reopen(node: string): void {
    const current = this.entries.get(node);
    if (current === undefined) return;
    if (current.phase === "inFlight") {
      this.entries.set(node, { ...current, closed: false });
    } else {
      this.entries.delete(node);
    }
    this.bump();
  }

  /** Signing out or switching accounts: nothing of the last reader's survives. */
  reset(): void {
    this.entries.clear();
    this.bump();
  }

  private run(
    ask: RemovalAsk,
    onTaken: (removal: Removal) => void,
    closed: boolean,
    pendingAtOnce: boolean,
  ): void {
    const attempt = ++this.attempts;
    this.entries.set(ask.node, {
      ask,
      phase: "inFlight",
      fault: null,
      closed,
      pendingAtOnce,
      onTaken,
      attempt,
    });
    this.bump();
    void this.send(ask).then(
      (result) => this.settle(ask.node, attempt, onTaken, result),
      () => this.settle(ask.node, attempt, onTaken, { ok: false, fault: "" }),
    );
  }

  private settle(
    node: string,
    attempt: number,
    onTaken: (removal: Removal) => void,
    result: RemovalResult,
  ): void {
    const current = this.entries.get(node);
    const ours = current !== undefined && current.attempt === attempt;
    if (result.ok) {
      // TAKEN: the host gets the mark first, then the line (or the dialog)
      // goes — the node is never seen unmarked. A taken removal is the truth
      // even when the store was reset meanwhile.
      onTaken(result.removal);
      if (ours) {
        this.entries.delete(node);
        this.bump();
      }
      return;
    }
    if (!ours) return;
    this.entries.set(node, { ...current, phase: "failed", fault: result.fault || null });
    this.bump();
  }

  private bump(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}
