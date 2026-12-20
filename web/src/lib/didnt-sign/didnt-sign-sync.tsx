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
//   → the kind's did-not-land card where one is drawn; otherwise it stands
//   as a row. Nothing is signed or sent by it — only a row's Retry does.
// - LENDS THE PROFILE CHANGE ITS FATE READ (`registerProfileChangeFateReader`):
//   a change closed on that ends with no answer is asked after once, so an
//   approval that left with no word back reads as one (DidntSign.md:61).

import { useEffect } from "react";
import { useApolloClient } from "@apollo/client/react";

import { prepareAvatarChange, prepareProfileUpdate } from "@/lib/api/profile-api";
import { fetchStagedWrite } from "@/lib/api/writes-api";
import { uploadEncodedPicture } from "@/lib/profile/avatar-upload";
import {
  noteProfileChangeSignedAfresh,
  noteProfileChangeTakenFromRow,
  noteProfileEditSignedAfresh,
  PROFILE_SIGNED,
  profileChangeSuperseded,
  registerProfileChangeFateReader,
} from "@/lib/profile/profile-change";
import { profileChangeFates } from "@/lib/profile/profile-change-fate";
import { profileChangeFeeder, profileEditFeeder } from "@/lib/profile/profile-change-feeder";
import { useActiveAccountId, useAuthPhase } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { tokenStore } from "@/lib/session/token-store";
import { useWriteSigner } from "@/lib/signing/provider";

import { registerDidntSignFeeder, registerDidntSignKind } from "./retry";
import { keepExpiredCards } from "./expired-cards";
import { resolveDidntSignInFlight, updateDidntSignRow, writeFateOf, type ExpiredDidntSignRow } from "./rows";

/** The accounts whose left in-flight entries this page load already asked after. */
const asked = new Set<string>();

/** Claims the one ask of this load for `account`; false once it was claimed. */
export function claimInFlightAsk(account: string): boolean {
  if (asked.has(account)) return false;
  asked.add(account);
  return true;
}

/** An expired act's did-not-land card, where its kind has one drawn. */
export function raiseExpiredCards(account: string, expired: readonly ExpiredDidntSignRow[]): void {
  // The profile change's card (ProfileEditSeal.md:87-89). A post's card is
  // the post feeder's to raise (the feed's sweep carries it).
  if (expired.some((row) => row.kind === "profileChange")) profileChangeFates.raise(account);
  // Every other kind's card (ComposeExpired.md:17; round 88 lane D).
  keepExpiredCards(account, expired);
}

export function DidntSignSync() {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const signer = useWriteSigner();
  const phase = useAuthPhase();
  const account = useActiveAccountId();

  useEffect(() => {
    const feeder = registerDidntSignFeeder(
      profileChangeFeeder({
        activeAccount: () => tokenStore.activeAccountId(),
        upload: (picture) => uploadEncodedPicture(client, guard, picture),
        prepare: (mediaId) => guard.run(() => prepareAvatarChange(client, { mediaId })),
        sign: (writes, expected) => signer.sign(writes, expected),
        keep: (owner, rowId, patch) => updateDidntSignRow(owner, rowId, patch),
        superseded: (owner, row) => profileChangeSuperseded(owner, row.pressedAt),
        taken: noteProfileChangeSignedAfresh,
      }),
    );
    // The gated profile edit's rows: its fields and its picture, signed together.
    const editFeeder = registerDidntSignFeeder(
      profileEditFeeder({
        activeAccount: () => tokenStore.activeAccountId(),
        upload: (picture) => uploadEncodedPicture(client, guard, picture),
        prepare: (sent) => guard.run(() => prepareProfileUpdate(client, sent)),
        sign: (writes, expected) => signer.sign(writes, expected),
        keep: (owner, rowId, patch) => updateDidntSignRow(owner, rowId, patch),
        superseded: (owner, row) => profileChangeSuperseded(owner, row.pressedAt),
        taken: noteProfileEditSignedAfresh,
      }),
    );
    const fates = registerProfileChangeFateReader(async (id) =>
      writeFateOf(await guard.run(() => fetchStagedWrite(client, id))),
    );
    const kind = registerDidntSignKind("profileChange", {
      snackbar: PROFILE_SIGNED,
      landed: (row, owner) => noteProfileChangeTakenFromRow(owner, row),
      superseded: (owner, row) => profileChangeSuperseded(owner, row.pressedAt),
    });
    return () => {
      feeder();
      editFeeder();
      fates();
      kind();
    };
  }, [client, guard, signer]);

  useEffect(() => {
    if (phase !== "signedIn" || account === null || !claimInFlightAsk(account)) return;
    void resolveDidntSignInFlight(account, async (id) =>
      writeFateOf(await guard.run(() => fetchStagedWrite(client, id))),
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
