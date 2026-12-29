// THE PRESSES OF THE DON'T-REMEMBER SWITCH STILL ON THEIR WAY, for each account.
// A press flips the switch at once, but its choice is written and its device
// lock taken or given up behind it. A sign-out that clears this browser, and an
// erase, must neither run ahead of them nor find them writing behind it: each
// waits for them a bounded time, then stops what has not begun and takes no
// more.

import type { ActPress } from "@/lib/session/act-surface";

/**
 * How long a sign-out waits for this browser to say whether it is to forget
 * the account: storage that never answers must not keep the reader signed in.
 */
const FORGET_CHOICE_WAIT_MS = 3_000;

/** When the wait of a sign-out pressed now is over; one for all it waits for. */
export const forgetWaitEnd = () => Date.now() + FORGET_CHOICE_WAIT_MS;

/** `answer`, or `otherwise` once the wait that ends at `end` is over. */
export async function withinForgetWait<T>(answer: Promise<T>, otherwise: T, end: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(otherwise), end - Date.now());
  });
  try {
    return await Promise.race([answer, over]);
  } finally {
    clearTimeout(timer);
  }
}

export type ForgetPresses = {
  /**
   * Runs one press to its end, its lock included. The press it hands on is
   * nobody's once stopped. Nothing runs while the account's browser is closed.
   */
  run(press: ActPress, work: (own: ActPress) => Promise<void>): Promise<void>;
  /**
   * Queues an early press, made before the account's choice was read, behind
   * the account's others. `write` answers the choice it wrote, or null.
   */
  queue(account: string, write: () => Promise<boolean | null>): Promise<boolean | null>;
  /** The choice the account's early presses end on, null within where none was written; null while none is out. */
  early(account: string | null): Promise<boolean | null> | null;
  /** Takes no more presses of this account, waits for those out, then stops the rest. */
  close(account: string | null, end: number): Promise<void>;
  open(account: string | null): void;
};

export function createForgetPresses(): ForgetPresses {
  const queued = new Map<string | null, Promise<boolean | null>>();
  const out = new Set<{ readonly by: string | null; readonly done: Promise<void>; stop(): void }>();
  const closed = new Set<string | null>();

  return {
    async run(press, work) {
      if (closed.has(press.by)) return;
      let stopped = false;
      const done = work({
        ...press,
        still: () => !stopped && press.still(),
        mine: () => !stopped && press.mine(),
      });
      const entry = {
        by: press.by,
        done,
        stop: () => {
          stopped = true;
        },
      };
      out.add(entry);
      try {
        await done;
      } finally {
        out.delete(entry);
      }
    },

    queue(account, write) {
      const before = queued.get(account) ?? Promise.resolve(null);
      const landed: Promise<boolean | null> = before
        .then(write)
        .catch(() => null)
        .then((choice) => {
          if (queued.get(account) === landed) queued.delete(account);
          return choice;
        });
      queued.set(account, landed);
      return landed;
    },

    early: (account) => queued.get(account) ?? null,

    async close(account, end) {
      closed.add(account);
      const waited = [...out].filter(({ by }) => by === account);
      await withinForgetWait(Promise.allSettled(waited.map(({ done }) => done)), [], end);
      for (const { stop } of waited) stop();
    },

    open: (account) => void closed.delete(account),
  };
}
