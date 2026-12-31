"use client";

// Keys the device's seen record to the signed-in account and runs its sync
// (`seen-sync.ts`) at app open and at sign-in. Mounted once, in the root
// layout, beside the preferences sync: the record is the reader's whichever
// surface is open, and the sync must never ride the feed path.
//
// ONCE PER ACCOUNT PER PAGE LOAD (`claimSync`). A switch back to an account
// already synced in this load asks no second time: mid-session seeing on
// another device waits for this device's next open (OS-22). A sync that
// failed, one that a change of accounts cut short among them, has not been
// done: it is asked once more each time its account becomes active again in
// this load, until one ends well (`runClaimedSync`). No timer asks, and
// nothing does while the account simply stays active.
//
// EVERY PAGE IS THE READER'S OR NONE (`guardAs`): another tab can change the
// account between two of them, and the sync files what it is handed under the
// reader it began for. A page that failed for want of a token alone is asked
// once more: the refresh it waited on can have been the last account's, or have
// got no answer, and the sync has no other try while its account stays active.
// The account is asked about after the answer too: Apollo joins a query to an
// equal one still in flight, which may be another account's. The request chain
// lets an answer through only while its sender is active (`answeredAsSender`),
// so while the reader is, the page is the reader's.

import { useEffect } from "react";
import { useApolloClient } from "@apollo/client/react";

import { fetchSeenPage } from "@/lib/api/history-api";
import { failed } from "@/lib/api/outcome";
import { guardAs } from "@/lib/session/as-owner";
import { NoTokenToAskWith } from "@/lib/session/guard";
import { useActiveAccountId, useAuthPhase, useTokenStore } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { seenRecord } from "./seen-record";
import { claimSync, runClaimedSync } from "./seen-sync";

export function SeenRecordSync() {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const store = useTokenStore();
  const phase = useAuthPhase();
  const account = useActiveAccountId();

  useEffect(() => {
    if (phase === "resolving") return;
    const reader = phase === "signedIn" ? account : null;
    void seenRecord.use(reader);
    if (reader === null || !claimSync(reader)) return;
    const asReader = guardAs(guard, reader, store);
    void runClaimedSync(seenRecord, reader, async (after) => {
      const ask = () => asReader.run(() => fetchSeenPage(client, after));
      let page = await ask();
      if (page.kind === "failed" && page.cause instanceof NoTokenToAskWith) page = await ask();
      if (store.activeAccountId() !== reader) return failed(new Error("the page is another account's"));
      return page;
    });
  }, [phase, account, client, guard, store]);

  return null;
}
