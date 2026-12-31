"use client";

// THE `Didn't sign` FEEDERS' APP-WIDE PART, mounted once in the root layout
// beside the other syncs (`seen-record-sync.tsx`):
//
// - REGISTERS what each feeder's rows do on the page: the profile change's
//   fresh signings (`profile-change-feeder.ts`: the picture's own change and
//   the gated edit's fields with its picture) and their kind's landing — the
//   snackbar "as the act's own landing does" (DidntSign.md:37;
//   AvatarSeal.md:37, `Signed — your profile shows it now, still settling.`)
//   and the profile reading itself again. Registered here, not on the page,
//   because the signer, the client and the guard live in the app's providers.
// - ASKS ONCE PER LOAD what became of an act an earlier load left in flight
//   (jakob 2026-12-11, seam 650 point 1; SigningAfterClose.md:37-45): for the
//   signed-in account, the first time it is seen in this page load, every
//   in-flight entry no live runner holds is read once
//   (`resolveDidntSignInFlight`): taken → it goes and nothing shows; expired
//   → the kind's did-not-land card; otherwise it stands
//   as a row. Nothing is signed or sent by it — only a row's Retry does.
// - LENDS THE PROFILE CHANGE ITS FATE READ (`registerProfileChangeFateReader`):
//   a change closed on that ends with no answer is asked after once, so an
//   approval that left with no word back reads as one (DidntSign.md:61).

import { useEffect } from "react";
import { useApolloClient } from "@apollo/client/react";

import { prepareAvatarChange, prepareProfileUpdate } from "@/lib/api/profile-api";
import { fetchStagedWrite } from "@/lib/api/writes-api";
import { postRestHref } from "@/lib/compose/post-rest";
import { uploadEncodedPicture } from "@/lib/profile/avatar-upload";
import {
  noteProfileChangeSignedAfresh,
  noteProfileChangeTakenFromRow,
  noteProfileEditSignedAfresh,
  PROFILE_SIGNED,
  profileChangeSuperseded,
  registerProfileChangeFateReader,
} from "@/lib/profile/profile-change";
import { profileChangeFeeder, profileEditFeeder } from "@/lib/profile/profile-change-feeder";
import { guardAs, settledAs } from "@/lib/session/as-owner";
import { useActiveAccountId, useAuthPhase } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { tokenStore } from "@/lib/session/token-store";
import { useWriteSigner } from "@/lib/signing/provider";
import type { WriteSigner } from "@/lib/signing/write-signer";

import { registerDidntSignFeeder, registerDidntSignKind, type DidntSignFeeder } from "./retry";
import { keepExpiredCards } from "./expired-cards";
import { resolveDidntSignInFlight, updateDidntSignRow, writeFateOf, type ExpiredDidntSignRow } from "./rows";

/** What a post's and a reply's landing say. */
const SETTLING = "Signed — it's in the thread now, still settling.";

/** The accounts whose left in-flight entries this page load already asked after. */
const asked = new Set<string>();

/** Claims the one ask of this load for `account`; false once it was claimed. */
export function claimInFlightAsk(account: string): boolean {
  if (asked.has(account)) return false;
  asked.add(account);
  return true;
}

/**
 * An expired act's did-not-land card (SigningAfterClose.md:41;
 * ComposeExpired.md:17): every family's, the post's and the profile change's
 * in their one slot.
 */
export function raiseExpiredCards(account: string, expired: readonly ExpiredDidntSignRow[]): void {
  keepExpiredCards(account, expired);
}

/**
 * A feeder whose fresh signing is the row's account's at every request, not
 * only where the feeder reads the active account between them: the session can
 * change under the refresh a request waits on, and what is prepared, sent and
 * signed afterwards would be the other account's own.
 */
function asRowOwner(build: (owner: string | null) => DidntSignFeeder): DidntSignFeeder {
  return { ...build(null), signAfresh: (row, context) => build(context.account).signAfresh(row, context) };
}

export function DidntSignSync() {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const signer = useWriteSigner();
  const phase = useAuthPhase();
  const account = useActiveAccountId();

  useEffect(() => {
    const as = (owner: string | null) => (owner === null ? guard : guardAs(guard, owner));
    const signAs =
      (owner: string | null): WriteSigner["sign"] =>
      async (writes, expected) =>
        owner === null || (await settledAs(guard, owner)) !== "gone"
          ? signer.sign(writes, expected)
          : writes.map((write) => ({ kind: "failed", id: write.id, cause: new Error("the act is another account's") }));
    const feeder = registerDidntSignFeeder(
      asRowOwner((by) =>
        profileChangeFeeder({
          activeAccount: () => tokenStore.activeAccountId(),
          upload: (picture) => uploadEncodedPicture(client, as(by), picture, () => true),
          prepare: (mediaId) => as(by).run(() => prepareAvatarChange(client, { mediaId })),
          sign: signAs(by),
          keep: (owner, rowId, patch) => updateDidntSignRow(owner, rowId, patch),
          superseded: (owner, row) => profileChangeSuperseded(owner, row.pressedAt),
          taken: noteProfileChangeSignedAfresh,
        }),
      ),
    );
    // The gated profile edit's rows: its fields and its picture, signed together.
    const editFeeder = registerDidntSignFeeder(
      asRowOwner((by) =>
        profileEditFeeder({
          activeAccount: () => tokenStore.activeAccountId(),
          upload: (picture) => uploadEncodedPicture(client, as(by), picture, () => true),
          prepare: (sent) => as(by).run(() => prepareProfileUpdate(client, sent)),
          sign: signAs(by),
          keep: (owner, rowId, patch) => updateDidntSignRow(owner, rowId, patch),
          superseded: (owner, row) => profileChangeSuperseded(owner, row.pressedAt),
          taken: noteProfileEditSignedAfresh,
        }),
      ),
    );
    const fates = registerProfileChangeFateReader(async (id) =>
      writeFateOf(await guard.run(() => fetchStagedWrite(client, id))),
    );
    const kind = registerDidntSignKind("profileChange", {
      snackbar: PROFILE_SIGNED,
      landed: (row, owner) => noteProfileChangeTakenFromRow(owner, row),
      superseded: (owner, row) => profileChangeSuperseded(owner, row.pressedAt),
    });
    // The rest of a press that landed in part: a taken Retry confirms as the
    // post's or the reply's own landing does (DidntSign.md:37), and a post's row
    // opens its seal (:43). A reply's opens nothing (:49).
    const post = registerDidntSignKind("post", { snackbar: SETTLING, opens: postRestHref });
    const comment = registerDidntSignKind("comment", { snackbar: SETTLING });
    return () => {
      post();
      comment();
      feeder();
      editFeeder();
      fates();
      kind();
    };
  }, [client, guard, signer]);

  useEffect(() => {
    if (phase !== "signedIn" || account === null || !claimInFlightAsk(account)) return;
    void resolveDidntSignInFlight(account, async (id) =>
      writeFateOf(await guard.run(() => fetchStagedWrite(client, id, account))),
    )
      .then((expired) => raiseExpiredCards(account, expired))
      .catch(() => {});
  }, [phase, account, client, guard]);

  return null;
}

/** Forgets which accounts this load asked after — for tests. */
export function resetDidntSignSyncForTests(): void {
  asked.clear();
}
