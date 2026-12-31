// THE SEEN RECORD'S SYNC (PR-52; OS-22's cadence): the device record is a
// cache of the server's view log, kept fresh by a LAZY DELTA SYNC.
//
// - WHAT: page the reader's own `viewHistory` newest-first until the
//   WATERMARK — the newest first-seeing this device has already taken in.
//   The first sync on an empty record has no watermark, so it pages the whole
//   list: that IS the one-time seed (OS-22), newest pages first so the first
//   feed's cut is right for recent seeing. Every later sync is typically one
//   page.
// - WHEN: at app open and at sign-in — once per account per page load, one that
//   failed asked again when its account next becomes active — and never on the
//   feed path, never per fetch (jakob's "little refetching"). Seeing on
//   another device mid-session waits for this device's next open: the accepted
//   MVP looseness.
// - HOW FAR IT TRUSTS ITSELF: the watermark moves only when a sync reaches it
//   (or the list's end). A sync cut short keeps every page it took in — the
//   ids are already written — but leaves the watermark where it was, so the
//   next sync pages down to it again and nothing between is skipped.
//
// The stop compares instants as instants, never as strings: two renderings
// of one instant must not read as two. An entry exactly AT the watermark is
// taken again rather than trusted (the keyset breaks ties on the id, which
// the device does not order by); re-adding an id is a no-op.

import type { Outcome } from "@/lib/api/outcome";
import type { SeenPage } from "@/lib/api/history-api";
import type { SeenRecord } from "./seen-record";

/**
 * One page of the synced account's own list, or a failure: a page is filed
 * under that account as it comes, so it must never be answered as another.
 */
export type FetchSeenPage = (after: string | null) => Promise<Outcome<SeenPage>>;

/** What a sync came to. `pages` is how many reads it made. */
export type SyncResult = { readonly kind: "done" | "failed"; readonly pages: number };

// The accounts this page load has already synced (or is syncing), each with a
// mark of the claim it stands by: one claim is one run, and a run gives back
// its own claim alone.
let claimed = new Map<string, symbol>();

/** True where `account`'s sync is still to run in this page load; the caller runs it. */
export function claimSync(account: string): boolean {
  if (claimed.has(account)) return false;
  claimed.set(account, Symbol());
  return true;
}

/**
 * Runs the sync `account` has just been claimed for. One that did not end well
 * gives the claim back, so the account's next `claimSync` answers true again;
 * nothing here asks by itself. A run whose claim `forgetSeen` has taken writes
 * nothing more: what it holds was to leave this device. A claim made since is
 * another run's and stays.
 */
export async function runClaimedSync(
  record: SeenRecord,
  account: string,
  fetchPage: FetchSeenPage,
): Promise<SyncResult> {
  const claim = claimed.get(account);
  const stillMine = () => claimed.get(account) === claim;
  let done = false;
  try {
    const result = await syncSeenRecord(record, account, fetchPage, stillMine);
    done = result.kind === "done";
    return result;
  } finally {
    if (!done && stillMine()) claimed.delete(account);
  }
}

/**
 * A don't-remember sign-out's drop of `account`'s record and watermark. The
 * claim goes with them: the sign-in that follows in this same page load must
 * re-seed from the server's view log, not wait for a reload.
 */
export async function forgetSeen(record: SeenRecord, account: string): Promise<void> {
  claimed.delete(account);
  await record.forget(account);
}

/** Forget every claim — module state, reset per test. */
export function resetSeenSyncForTests(): void {
  claimed = new Map();
}

function instant(at: string): number {
  return Date.parse(at);
}

/**
 * Brings `account`'s record up to the server's view log. It ends as failed,
 * and writes nothing more, once `stillMine` says the run was called off.
 */
export async function syncSeenRecord(
  record: SeenRecord,
  account: string,
  fetchPage: FetchSeenPage,
  stillMine: () => boolean = () => true,
): Promise<SyncResult> {
  const mark = await record.watermark(account);
  const floor = mark === null ? null : instant(mark);
  let newest: string | null = null;
  let after: string | null = null;
  let pages = 0;
  for (;;) {
    const page = await fetchPage(after);
    pages += 1;
    if (page.kind !== "success" || !stillMine()) return { kind: "failed", pages };
    const fresh: string[] = [];
    let reached = false;
    for (const item of page.value.items) {
      newest ??= item.firstSeenAt;
      if (floor !== null && instant(item.firstSeenAt) < floor) {
        reached = true;
        break;
      }
      fresh.push(item.id);
    }
    try {
      await record.add(account, fresh);
    } catch {
      // Not durable this time: the watermark stays, so the next sync re-reads.
      return { kind: "failed", pages };
    }
    if (!stillMine()) return { kind: "failed", pages };
    if (reached || !page.value.hasNextPage || page.value.endCursor === null) break;
    after = page.value.endCursor;
  }
  if (newest !== null && (floor === null || instant(newest) >= floor)) {
    try {
      await record.setWatermark(account, newest);
    } catch {
      return { kind: "failed", pages };
    }
  }
  return { kind: "done", pages };
}
