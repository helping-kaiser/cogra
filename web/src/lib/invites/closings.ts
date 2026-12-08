// THE CLOSINGS ON THEIR WAY, on Invites — so a closing outlives the dialog it
// was pressed in (RejectConfirm.md:31-39, RejectAllConfirm.md:39-47).
//
// Pressed, the closing belongs to this store, not to the dialog: the dialog's
// `Close` (or the scrim, Back, Escape) lets go of the surface and NEVER
// cancels the closing. While the dialog stands it is the closing's surface —
// its fault line, its `Retry`. Once it is closed the application's own row (a
// row's closing) or the group's label (a link's) carries the wait —
// `Closing it…` / `Closing them…` — and, if the closing does not go through,
// `That didn't go through.` with `Retry`, which asks the same closing again.
// A closing signs nothing (RejectConfirm.md:41), so it never stands as a row
// on DidntSign.
//
// The removals' store (`lib/removal/removals.ts`) is the same law on another
// host; this one is the page's own, keyed by what is closed — an application,
// or a link's waiting applications — which also refuses a second press.

/** A closing's answer: taken, or not, with the dialog's fault line. */
export type CloseResult = { readonly ok: true } | { readonly ok: false; readonly fault: string };

export type ClosingEntry = {
  readonly phase: "inFlight" | "failed";
  /** The dialog's fault line for the last failed attempt. */
  readonly fault: string | null;
  /** The dialog was left while this closing was out: the row or the label carries it. */
  readonly closed: boolean;
  /**
   * The wait line stands from the start of this attempt: a dialog closed on a
   * closing already out (:33). A Retry from the line waits the 200ms first (:39).
   */
  readonly pendingAtOnce: boolean;
};

type Live = ClosingEntry & {
  readonly send: () => Promise<CloseResult>;
  /** The page's own aftermath: the row (or the group) leaves. */
  readonly onTaken: (dialogUp: boolean) => Promise<void> | void;
  /** Which attempt this is, so a stale answer never writes over a newer one. */
  readonly attempt: number;
  /** Taken, its aftermath running: the dialog's unmount must not re-mark it closed. */
  readonly taking?: boolean;
};

export class Closings {
  private readonly entries = new Map<string, Live>();
  private readonly listeners = new Set<() => void>();
  private version = 0;
  private attempts = 0;

  entry(key: string): ClosingEntry | null {
    return this.entries.get(key) ?? null;
  }

  /** A counter that moves with every change, for `useSyncExternalStore`. */
  snapshot = (): number => this.version;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * The dialog's `Close it` / `Close them` (or its Retry). Refuses a second
   * press: a closing still out sends nothing more (:15).
   */
  start(key: string, send: () => Promise<CloseResult>, onTaken: (dialogUp: boolean) => Promise<void> | void): void {
    if (this.entries.get(key)?.phase === "inFlight") return;
    this.run(key, send, onTaken, false, false);
  }

  /** The line's Retry: the same closing asked again, the dialog still closed (:39). */
  retry(key: string): void {
    const current = this.entries.get(key);
    if (current === undefined || current.phase !== "failed") return;
    this.run(key, current.send, current.onTaken, true, false);
  }

  /**
   * The dialog let go — Close, the scrim, Back, Escape. A closing still out
   * goes on, its wait now on the page (:33); one that failed in the dialog is
   * left as it stands — nothing was closed, and the dialog said so.
   */
  close(key: string): void {
    const current = this.entries.get(key);
    if (current === undefined || current.taking === true) return;
    if (current.phase === "inFlight") {
      this.entries.set(key, { ...current, closed: true, pendingAtOnce: true });
    } else if (!current.closed) {
      this.entries.delete(key);
    }
    this.bump();
  }

  /**
   * A dialog raised again over what this store holds: a closing still out is
   * the dialog's again, and a failed one is forgotten for a fresh asking.
   */
  reopen(key: string): void {
    const current = this.entries.get(key);
    if (current === undefined) return;
    if (current.phase === "inFlight") {
      this.entries.set(key, { ...current, closed: false });
    } else {
      this.entries.delete(key);
    }
    this.bump();
  }

  /** Switching accounts: nothing of the last reader's survives. */
  reset(): void {
    this.entries.clear();
    this.bump();
  }

  private run(
    key: string,
    send: () => Promise<CloseResult>,
    onTaken: (dialogUp: boolean) => Promise<void> | void,
    closed: boolean,
    pendingAtOnce: boolean,
  ): void {
    const attempt = ++this.attempts;
    this.entries.set(key, { phase: "inFlight", fault: null, closed, pendingAtOnce, send, onTaken, attempt });
    this.bump();
    void send().then(
      (result) => this.settle(key, attempt, result),
      () => this.settle(key, attempt, { ok: false, fault: "" }),
    );
  }

  private async settle(key: string, attempt: number, result: CloseResult): Promise<void> {
    const current = this.entries.get(key);
    if (current === undefined || current.attempt !== attempt) return;
    if (result.ok) {
      // TAKEN: the page's aftermath first (the row leaves), then the line or
      // the dialog goes — the row is never seen without its wait (:35).
      this.entries.set(key, { ...current, taking: true });
      await current.onTaken(!current.closed);
      if (this.entries.get(key)?.attempt === attempt) {
        this.entries.delete(key);
        this.bump();
      }
      return;
    }
    this.entries.set(key, { ...current, phase: "failed", fault: result.fault || null });
    this.bump();
  }

  private bump(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}
