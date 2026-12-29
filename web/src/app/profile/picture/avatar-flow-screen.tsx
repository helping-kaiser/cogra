"use client";

// The picture's own flow, the head's change badge's destination (Profile.md:65:
// "the picture's crop opens AND its Next leads to the picture's own seal"):
// the crop (`AvatarCrop`), then the seal (`AvatarSeal`), then the signed
// change. Changing the picture is frequent and mostly standalone
// (ProfileHeader.jsx, jakob 2026-09-01), so it is its own signed act — the
// picture alone, never the profile's other fields.
//
// NEXT OPENS THE SEAL AT ONCE, THE UPLOAD RUNNING BEHIND ITS GATE
// (AvatarCrop.md:23, AvatarSeal.md:13-23). A file the pick itself can refuse
// — a video, a moving GIF, one this browser cannot decode — opens the crop
// empty under its line (`avatar-pick.ts`, AvatarCrop.md:51-65). Next encodes
// the framed picture — the device's own leg, never weighed for its size
// (round 87) — then opens the seal and starts the
// upload. The seal reads `Uploading 0 of 1 —
// signing waits for the picture.` with `Sign the change` live; a press while
// it runs is the act: it waits for the picture, then prepares and signs. A
// failed upload reads the gate's fault with Retry and drops a held press; a
// refused one reads the fact alone, Back the way out to the crop.
//
// THE PREPARE RIDES THE PRESS. The change is prepared once its picture is up
// and the reader has pressed — picture-only (`prepareAvatarChange`): the text
// fields are omitted, which the contract reads as untouched, so nothing the
// reader did not see here is restated or cleared by it.
//
// THE ACT IS THE PRESSING ACCOUNT'S (#679, #692): the owner guard in
// `profile-change.ts` stops a change whose account is no longer active before
// it runs, and this flow checks again before each of its legs — the prepare
// and the signing — and that the picture went up under that same account.
// THE PICTURE IS THE ACCOUNT'S THE FLOW WAS OPENED AS: only while that one is
// active does it go up, and only that one's press is taken.
//
// RETRY ASKS THE SAME SIGNING AGAIN (SealSigning.md:31). The screen remembers
// the change it signed until that one is taken, or nothing of it can land: a
// second prepare beside a first that may still land is a second change, signed
// and paid for twice. A picture framed anew is another change, and one change
// is in flight at a time (AvatarSeal.md:83), so the first is only let go or
// waited for, never signed for the new picture's sake.
//
// THE WAYS OUT: the crop's arrow returns to its opener, the profile (seam
// 335, 325-2); the seal's arrow returns to the crop as it was framed; either X
// leaves, nothing signed; a change closed on while it signs — its upload
// included (design/readme.md, "A press held at the upload gate is the act") —
// goes on and lands under the profile's head (`ChangeSeal`).
//
// AN UPLOAD NOTHING WAITS ON IS ABORTED (AvatarSeal.md:69): leaving the flow,
// or `Next` pressed again on the crop, ends the request itself. From the press
// on `Sign the change` nothing is aborted; neither the seal's step back to the
// crop nor `Restore the key` on the key-absent notice aborts anything.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useApolloClient } from "@apollo/client/react";

import type { Outcome } from "@/lib/api/outcome";
import { fetchMyProfileStanding } from "@/lib/api/edit-standing-api";
import { fetchMyProfile, prepareAvatarChange } from "@/lib/api/profile-api";
import { readingOf, refusedAt, SETTLING_POLL_MS, useSettlingHold } from "@/lib/compose/settling-hold";
import { askAgain, intentOf, type SigningAttempt } from "@/lib/compose/same-signing";
import { reportFault } from "@/lib/report-fault";
import { fetchStagedWrite } from "@/lib/api/writes-api";
import { readFates, writeFateOf } from "@/lib/didnt-sign/rows";
import { useReaderState } from "@/lib/session/reader-state";
import { avatarExpectation } from "@/lib/compose/payload-expectation";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useKeyOnDevice } from "@/lib/identity/use-key-on-device";
import {
  abortUnlessPressed,
  encodeProfilePicture,
  PICTURE_NOT_UP,
  uploadEncodedPicture,
  type EncodedPicture,
  type PictureUpload,
  type UploadHold,
} from "@/lib/profile/avatar-upload";
import { holdAccount, sentAsTheirs, type AccountHold } from "@/lib/profile/account-hold";
import { heldPicture, releaseHeldPicture } from "@/lib/profile/held-picture";
import {
  approvalOf,
  NO_WORD_BACK,
  orUnanswered,
  outcomeAskedAfter,
  outcomeOf,
  PROFILE_SIGNED,
  refusalOutcomeOf,
  useProfileChange,
  type ProfileChangeOutcome,
  type SigningProgress,
} from "@/lib/profile/profile-change";
import type { SignedProfileChange } from "@/lib/profile/signed-profile";
import { useActiveAccountId } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { useSignedInOnly } from "@/lib/session/signed-in-only";
import { useTabOpener } from "@/lib/session/tab-follows-account";
import { tokenStore } from "@/lib/session/token-store";
import { expectation, profileUpdate, type Expectation } from "@/lib/signing/intent";
import { useWriteSigner } from "@/lib/signing/provider";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { outcomeFaultLine } from "@/lib/ui/error-messages";
import { CENTERED, type Crop } from "@/lib/ui2/media/crop";
import type { SealGate } from "../change-seal";
import { screenAvatarPick, type AvatarPick } from "@/lib/profile/avatar-pick";
import { AvatarCrop, AvatarCropRefusal, type AvatarCropPicked } from "../edit/avatar-crop";
import { PictureDisc } from "../edit/profile-media-field";
import { AvatarSeal } from "./avatar-seal";

/** Where the flow returns: the profile that opened it. */
const OPENER = "/profile";

/** One upload of the framed picture, and the account it went up under. */
type Upload = UploadHold & { readonly by: string | null; readonly answer: Promise<PictureUpload> };

/** A change this screen signed and that is not known to be taken, nor to be past landing. */
type SignedPicture = {
  readonly owner: string | null;
  /** The picture it sets: a picture framed anew goes up as another asset. */
  readonly mediaId: string;
  readonly attempt: SigningAttempt;
  readonly expected: Expectation;
  /** This device let go of it, so it can only be asked after, never signed again. */
  letGo: boolean;
  /** Its last press left it unknown whether the approval went out. */
  unheard: boolean;
};

/** The seal's line for a step that brought nothing: an answered fault's own, else no answer (NetworkError.md:3, :13). */
function unansweredBy(outcome: Outcome<unknown>): ProfileChangeOutcome {
  const line = outcomeFaultLine(outcome);
  return line === null ? { kind: "offline" } : { kind: "notThrough", line };
}

/** What the gate reads of the upload, or null once the picture is up. */
type GateReading = SealGate["reading"] | null;

/**
 * THE FLOW COMES TO STAND IN ITS OWN ACCOUNT'S TURN: what it asks once as it
 * mounts, whose key is on this browser among it (`useKeyOnDevice`), is asked as
 * the account this tab was opened as. Once it stands it stays, whichever
 * account another tab makes active (SignOutConfirm.md:75).
 */
export function AvatarFlowScreen({
  store = identityStore,
  settlingPollMs = SETTLING_POLL_MS,
}: {
  store?: IdentityStore;
  /** Test injection: how often a held crop asks whether the last change landed. */
  settlingPollMs?: number;
}) {
  const signedIn = useSignedInOnly();
  const router = useRouter();
  const opener = useTabOpener();
  const active = useActiveAccountId();
  // Taken as the page opens: a change of account lets the held pick go
  // (`held-picture.ts`), the one that ends the wait below included.
  const [heldFile] = useState<File | null>(() => heldPicture());
  // Adjusted during render (React's "adjusting state when a prop changes").
  const [begun, setBegun] = useState(false);
  if (!begun && signedIn && opener !== null && active === opener) setBegun(true);

  useEffect(() => {
    // Nothing picked — a reload, a typed address — leaves nothing to frame.
    if (signedIn && heldFile === null) router.replace(OPENER);
  }, [signedIn, heldFile, router]);

  if (!begun || heldFile === null) return null;
  return <AvatarFlow store={store} settlingPollMs={settlingPollMs} signedIn={signedIn} heldFile={heldFile} />;
}

function AvatarFlow({
  store,
  settlingPollMs,
  signedIn,
  heldFile,
}: {
  store: IdentityStore;
  settlingPollMs: number;
  signedIn: boolean;
  heldFile: File;
}) {
  const router = useRouter();
  const client = useApolloClient();
  const guard = useAuthGuard();
  const signer = useWriteSigner();
  const keyOnDevice = useKeyOnDevice(store);
  // THE CROP HOLDS WHILE THE LAST CHANGE SETTLES (AvatarCrop.md:23-29): one
  // profile or picture change is in flight at a time, so while the last one
  // has not landed Next stands inert under the settling line and the seal
  // never opens. The read and its lift are the profile edit's: an applicant's
  // profile reads PENDING until their Registration lands, which is no change
  // of theirs, so only a member's read holds, asked once the reader's state is
  // read (below).
  const reader = useReaderState();
  const changeSigning = useProfileChange()?.kind === "signing";
  // THE PICTURE IS THE TAB'S OWN ACCOUNT'S (auth.md "Multi-account device
  // custody"). That account is what is asked, never whether it stayed active:
  // back again, it goes on with its own picture. What was asked meanwhile is
  // another matter: each read, upload and press has a hold of its own, and one
  // the account changed under is used for nothing. `opened` is null once the
  // flow is gone.
  const opener = useTabOpener();
  const active = useActiveAccountId();
  // Counted only where it was read for the opener, in its turn: another
  // account's still stands as the opener comes back. A read that got no answer
  // says neither.
  const state = reader.settled && reader.account === opener && active === opener ? reader.accountState : null;
  const applicant = state === "APPLICANT";
  const mayBeHeld = state !== null && !applicant;
  const opened = useRef<{ readonly owner: string | null } | null>(null);
  useEffect(() => {
    opened.current = { owner: opener };
    return () => {
      opened.current = null;
    };
  }, [opener]);
  const openersTurn = useCallback(
    () => opened.current !== null && tokenStore.activeAccountId() === opened.current.owner,
    [],
  );
  /** Where the opener's profile stands; no answer where another account was active for any of it, or the flow is gone. */
  const readStanding = useCallback(async (): ReturnType<typeof fetchMyProfileStanding> => {
    const account = holdAccount();
    const unread = { kind: "failed", cause: new Error("the profile is another account's") } as const;
    try {
      if (account.owner !== opened.current?.owner) return unread;
      const outcome = await guard.run(() => fetchMyProfileStanding(client));
      return account.still() ? outcome : unread;
    } finally {
      account.release();
    }
  }, [client, guard]);
  const settling = useSettlingHold({ initiallyHeld: false, read: readStanding, pollMs: settlingPollMs });
  const holdSettling = settling.hold;
  const settlingHeld = (settling.held && !applicant) || changeSigning;
  useEffect(() => {
    if (!signedIn || !mayBeHeld || changeSigning) return;
    let cancelled = false;
    void readStanding().then((outcome) => {
      if (!cancelled && readingOf(outcome) === "settling") holdSettling();
    });
    return () => {
      cancelled = true;
    };
  }, [readStanding, signedIn, mayBeHeld, changeSigning, holdSettling]);

  // THE PICK IS SCREENED BEFORE THE CROP STANDS (AvatarCrop.md:51): a refused
  // file opens the crop empty under its line; nothing stands until it is read.
  const [pick, setPick] = useState<AvatarPick | null>(null);
  useEffect(() => {
    let cancelled = false;
    void screenAvatarPick(heldFile).then((answer) => {
      if (!cancelled) setPick(answer);
    });
    return () => {
      cancelled = true;
    };
  }, [heldFile]);
  const file = pick?.kind === "fine" ? pick.file : null;
  const [crop, setCrop] = useState<Crop>(CENTERED);
  // The account's own id: the node a profile payload binds to. A ref, since a
  // press that had to read it again goes on with it at once.
  const profileNode = useRef<string | null>(null);
  const [name, setName] = useState("");
  // The reader's own circle, the mark of the change's row on `Didn't sign`.
  const [handle, setHandle] = useState("");
  const [currentAvatar, setCurrentAvatar] = useState<string | null>(null);
  const [encoding, setEncoding] = useState(false);
  // A picture the device itself refused, on the crop that framed it.
  const [refusal, setRefusal] = useState<string | null>(null);
  // The framed picture's bytes once Next encoded them: the seal is open.
  const [encoded, setEncoded] = useState<EncodedPicture | null>(null);
  const [gate, setGate] = useState<GateReading>(null);
  // The failed reading met the rate limit (AvatarSeal.md, round 88 lane E).
  const [gateLimited, setGateLimited] = useState(false);
  // The upload the seal waits on; a Retry or a fresh Next replaces it.
  const upload = useRef<Upload | null>(null);
  // LEAVING THE FLOW ABORTS A RUNNING UPLOAD, whichever way it is left: either
  // arrow or X, the browser's own back. React runs this cleanup once the
  // screen is gone (react.dev, useEffect); `left` keeps a picture still being
  // encoded then from ever being sent.
  const left = useRef(false);
  // `Restore the key` takes the reader off this screen but never aborts the
  // upload (AvatarSeal.md:69).
  const restoring = useRef(false);
  useEffect(() => {
    left.current = false;
    restoring.current = false;
    return () => {
      left.current = true;
      if (upload.current !== null && !restoring.current) abortUnlessPressed(upload.current);
    };
  }, []);
  /** The change this screen signed, which its Retry asks again; in memory only. */
  const signedPicture = useRef<SignedPicture | null>(null);
  // What the change sets once its picture is up: the asset is known only then.
  const signedRef = useRef<SignedProfileChange | undefined>(undefined);

  const src = useMemo(() => (file === null ? null : URL.createObjectURL(file)), [file]);
  useEffect(() => {
    if (src === null) return;
    return () => URL.revokeObjectURL(src);
  }, [src]);

  // The opener's profile, asked in its turn, and again where another account
  // was active for any of it; one read at a time, as the profile edit's own
  // (`profile-edit-screen.tsx`). One that failed is the press's to ask again.
  const answered = useRef(false);
  const asking = useRef(false);
  const [readAgain, setReadAgain] = useState(0);
  useEffect(() => {
    if (!signedIn || !openersTurn() || answered.current || asking.current) return;
    asking.current = true;
    let cancelled = false;
    const account = holdAccount();
    void guard.run(() => sentAsTheirs(account.still, () => fetchMyProfile(client))).then((outcome) => {
      const theirs = account.still();
      account.release();
      asking.current = false;
      if (cancelled || !theirs) {
        setReadAgain((times) => times + 1);
        return;
      }
      answered.current = true;
      if (outcome.kind !== "success" || outcome.value === null) return;
      profileNode.current = outcome.value.id;
      setName(outcome.value.displayName.value ?? outcome.value.handle);
      setHandle(outcome.value.handle);
      setCurrentAvatar(outcome.value.avatar?.url ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, signedIn, openersTurn, opener, active, readAgain]);

  const picked: AvatarCropPicked | null =
    pick === null ? null : pick.kind === "refused" ? pick : src === null ? null : { kind: "fine", src };
  if (!signedIn || picked === null) return null;

  const leave = () => {
    releaseHeldPicture();
    // A return: the profile restores its own place (Profile.md:121).
    router.push(OPENER, { scroll: false });
  };

  /** Starts the picture's upload behind the gate (AvatarSeal.md:13, :23). */
  const startUpload = (bytes: EncodedPicture) => {
    if (upload.current !== null) abortUnlessPressed(upload.current);
    const abort = new AbortController();
    // The opener's alone, from its first byte to its answer: the asset is
    // whoever's session sent it. A hold of the upload's own, since a pressed
    // one outlives the screen.
    const asOpener = openersTurn();
    const account = holdAccount();
    const theirs = () => asOpener && account.still();
    const mine: Upload = {
      by: opened.current?.owner ?? null,
      answer: uploadEncodedPicture(client, guard, bytes, theirs, abort.signal)
        .then((answer) => (theirs() ? answer : PICTURE_NOT_UP))
        .finally(() => account.release()),
      abort,
      pressed: false,
    };
    upload.current = mine;
    setGate("uploading");
    void mine.answer.then((answer) => {
      // Only the latest upload speaks for the gate.
      if (upload.current !== mine) return;
      setGate(answer.kind === "uploaded" ? null : answer.refused ? "upload-refused" : "upload-failed");
      setGateLimited(answer.kind === "problem" && answer.limited === true);
    });
  };

  const next = async () => {
    // Next refuses a second press while the picture is being encoded, and
    // every press while the last change settles; a refused pick moves
    // nothing on (AvatarCrop.md:61).
    if (encoding || settlingHeld || file === null) return;
    setEncoding(true);
    setRefusal(null);
    const bytes = await encodeProfilePicture({ file, crop });
    if (left.current) return;
    setEncoding(false);
    if (bytes.kind === "problem") {
      setRefusal(bytes.message);
      return;
    }
    // AvatarCrop.md:23: from the badge, Next opens the picture's own seal —
    // at once, the upload running behind its gate.
    setEncoded(bytes);
    startUpload(bytes);
  };

  if (encoded !== null && file !== null) {
    const held = upload.current;
    const keyHere = async () => keyOnDevice !== false && (await store.actorKey()) !== null;
    const fateOf = async (id: string) => writeFateOf(await guard.run(() => fetchStagedWrite(client, id)));
    /** Back to the crop, held until the last change lands (AvatarSeal.md:89). */
    const holdTheCrop = (): ProfileChangeOutcome => {
      holdSettling();
      setGate(null);
      setEncoded(null);
      return { kind: "dropped" };
    };
    /**
     * What became of the change this screen already signed, asked before
     * another is prepared; null once nothing of it can land. A staged write is
     * read as the active account's, so once the owner is not that any more only
     * an answer that names this change taken speaks of it: another account is
     * never told so. Nothing else of it is forgotten, cleared or said then.
     */
    const askTheFirst = async (
      first: SignedPicture,
      mediaId: string,
      picture: SignedProfileChange,
      progress: SigningProgress,
      ownersStill: () => boolean,
    ): Promise<ProfileChangeOutcome | null> => {
      const { attempt, expected } = first;
      const read = (id: string) => guard.run(() => fetchStagedWrite(client, id));
      const taken = (unlanded: readonly string[] | undefined): ProfileChangeOutcome => {
        signedPicture.current = null;
        return unlanded === undefined ? { kind: "taken" } : { kind: "taken", unlanded };
      };
      const again = first.mediaId === mediaId;
      // Nothing decided: a closed seal's row asks these same writes, even where
      // the change was being let go of when the account changed. This very
      // change may have gone through (NetworkError.md:11); a picture framed
      // anew has sent nothing.
      const undecided = (): ProfileChangeOutcome => {
        if (!again) return { kind: "offline" };
        progress.staged(attempt.writes, expected);
        return NO_WORD_BACK;
      };
      if (again) {
        // The same change: a seal closed meanwhile leaves a row asking these same writes.
        signedRef.current = picture;
        progress.staged(attempt.writes, expected);
        // THE ASKING NEEDS NO KEY (NetworkError.md:17), and without it nothing
        // is signed or let go of: the key may come back and finish it.
        if (!(await keyHere())) {
          const without = await approvalOf(attempt.writes, fateOf, ownersStill);
          if (without === "taken") return taken(attempt.writes);
          if (without === "mayHaveLeft" || without === "unread") return NO_WORD_BACK;
          if (without === "unsent") return { kind: "offline" };
          signedPicture.current = null;
          return { kind: "expired" };
        }
      }
      if (!again || !first.letGo) {
        const asked = await askAgain(
          {
            signer,
            read,
            retire: async (id) => {
              if (!ownersStill()) return;
              first.letGo = true;
              if (again) progress.retired();
              await store.clearHandshake(id);
            },
          },
          attempt,
          intentOf({ avatarMediaId: mediaId }),
          expected,
        ).catch((cause: unknown) => {
          reportFault("a profile change", cause);
          return null;
        });
        // A fault of this device's own part-way: nothing says what became of it.
        if (asked === null) return undecided();
        if (again) {
          if (asked.kind === "landing" && asked.confirmed) return taken(attempt.writes);
          const signed = asked.kind === "signed" ? outcomeOf(asked.results) : null;
          if (signed?.kind === "taken") return taken(signed.unlanded);
        }
        if (!ownersStill()) return undecided();
        if (asked.kind === "unread") return again ? NO_WORD_BACK : unansweredBy(asked.outcome);
        if (!again) {
          // The first change may be landing: nothing is prepared beside it.
          if (asked.kind === "landing" && !asked.confirmed) return holdTheCrop();
          signedPicture.current = null;
          return null;
        }
        if (asked.kind === "landing") return NO_WORD_BACK;
        if (asked.kind === "signed") {
          const outcome = outcomeOf(asked.results);
          // A refusal of the asking says nothing of an approval already out.
          const states = [];
          for (const id of attempt.writes) states.push(await read(id));
          const fates = states.map(writeFateOf);
          if (fates.every((fate) => fate === "taken")) return taken(attempt.writes);
          if (!ownersStill()) return undecided();
          if (fates.includes("unconfirmed") || fates.includes("unknown")) return NO_WORD_BACK;
          // PAST THE PRE-SIGNATURE WITH NOTHING LEFT HERE TO APPROVE IT WITH (a
          // refusal spends what this device kept): only this device could, so
          // nothing of it can land, and asking it again would never end.
          const waits = states.every(
            (answer) =>
              answer.kind === "success" &&
              (answer.value?.state === "SEALING" || answer.value?.state === "AWAITING_APPROVAL"),
          );
          const kept = waits ? await store.handshakeIds().catch(() => attempt.writes) : attempt.writes;
          if (!ownersStill()) return undecided();
          if (attempt.writes.some((id) => kept.includes(id))) return outcome;
          signedPicture.current = null;
          progress.retired();
          return null;
        }
      }
      // Let go, and the server says whether its approval is out all the same.
      const fates = await readFates(fateOf, attempt.writes);
      if (again && fates.every((fate) => fate === "taken")) return taken(attempt.writes);
      if (!ownersStill()) return undecided();
      if (fates.includes("unconfirmed") || fates.includes("unknown")) {
        progress.staged(attempt.writes, expected);
        return undecided();
      }
      if (fates.includes("taken")) return taken(attempt.writes);
      signedPicture.current = null;
      progress.retired();
      // AvatarSeal.md:95: the seal closes and the feed's card says it.
      return fates.includes("expired") ? { kind: "expired" } : null;
    };
    // The change, signed: the picture once it is up, prepared and signed for
    // the account that pressed — checked again before every leg.
    const run = async (progress: SigningProgress): Promise<ProfileChangeOutcome> => {
      // `signProfileChange` runs this only while the pressing account — the
      // change's owner, a Retry's included — is the active one.
      const account = holdAccount();
      try {
        const outcome = await runAs(account, progress);
        if (signedPicture.current !== null) {
          signedPicture.current.unheard = outcome.kind === "offline" && outcome.noWordBack === true;
        }
        return outcome;
      } finally {
        account.release();
      }
    };
    const runAs = async (
      { owner, still: ownersStill }: AccountHold,
      progress: SigningProgress,
    ): Promise<ProfileChangeOutcome> => {
      const current = held;
      if (current === null) return { kind: "dropped" };
      const answer = await current.answer;
      // AvatarSeal.md:21: an upload failing under a held press drops it; a
      // refusal by the server is the closed change's `One picture didn't
      // upload.` row (AvatarSeal.md:81).
      if (answer.kind !== "uploaded") return { kind: "dropped", refused: answer.refused, limited: answer.limited === true };
      const known = answer.ledger.get(answer.selection.mediaId);
      if (known !== undefined) {
        progress.uploaded({ mediaId: answer.selection.mediaId, url: answer.picture.url, digest: known.digest, mime: known.mime });
      }
      if (current.by !== owner || !ownersStill()) {
        // Nothing was asked: what the last press of this change left unknown still is.
        const last = signedPicture.current;
        if (last === null || last.mediaId !== answer.selection.mediaId) return { kind: "offline" };
        progress.staged(last.attempt.writes, last.expected);
        return last.unheard ? NO_WORD_BACK : { kind: "offline" };
      }
      // THE PROFILE'S OWN ID IS KNOWN BEFORE ANYTHING IS ASKED: the payload binds
      // to it, and the device refuses to sign one that names no profile. A read
      // that failed as the screen opened is asked again, as part of the press.
      if (profileNode.current === null) {
        const mine = await guard.run(() => fetchMyProfile(client));
        if (mine.kind !== "success") return unansweredBy(mine);
        if (mine.value === null || !ownersStill()) return { kind: "offline" };
        profileNode.current = mine.value.id;
      }
      const node = profileNode.current;
      const mediaId = answer.selection.mediaId;
      const picture: SignedProfileChange = { profileId: node, fields: { avatar: answer.picture } };
      const first = signedPicture.current;
      if (first !== null && first.owner === owner) {
        const settled = await askTheFirst(first, mediaId, picture, progress, ownersStill);
        if (settled !== null) return settled;
        if (!ownersStill()) return { kind: "offline" };
      }
      const prepared = await guard.run(() =>
        sentAsTheirs(ownersStill, () => prepareAvatarChange(client, answer.selection)),
      );
      // Answered to another account, whatever it says: none of it is this change's.
      if (!ownersStill()) return { kind: "offline" };
      if (prepared.kind === "refused" && !applicant && refusedAt(prepared.errors, "input")) {
        // The last change is still in flight, or the server says otherwise
        // (AvatarSeal.md:83, :89): never the bug notice for a change that settles.
        const read = await readStanding();
        const reading = readingOf(read);
        if (reading === "settling") return holdTheCrop();
        if (reading === "unread") return unansweredBy(read);
      }
      if (prepared.kind === "refused") return refusalOutcomeOf(prepared.errors);
      // An INTERNAL is an answer: the not-through line, never the
      // unreachable one (NetworkError.md:13).
      if (prepared.kind === "failed") return unansweredBy(prepared);
      // One profile update on this device's own profile, its payload held to
      // the avatar this device uploaded and no other field.
      const expected = expectation([profileUpdate(avatarExpectation(node, answer.selection, answer.ledger))]);
      signedRef.current = picture;
      const writes = prepared.value.map((write) => write.id);
      // Staged: a closed change's row asks this same signing again, never a
      // fresh one, and so does this seal's own Retry. Both before the first signature.
      progress.staged(writes, expected);
      signedPicture.current = {
        owner,
        mediaId,
        attempt: { node, writes, intent: intentOf({ avatarMediaId: mediaId }) },
        expected,
        letGo: false,
        unheard: false,
      };
      const outcome = await outcomeAskedAfter(
        await orUnanswered(writes, signer.sign(prepared.value, expected)),
        fateOf,
        ownersStill,
        false,
      );
      if (outcome.kind === "taken" || outcome.kind === "expired") signedPicture.current = null;
      return outcome;
    };
    return (
      <AvatarSeal
        avatar={
          <PictureDisc name={name} currentUrl={null} choice={{ kind: "picked", file, crop }} testId="avatar-seal-avatar" />
        }
        gate={
          gate === null
            ? null
            : { reading: gate, limited: gateLimited, onRetry: () => startUpload(encoded), node: "avatarSeal.gate" }
        }
        hasKey={keyHere}
        owner={() => opened.current?.owner ?? null}
        stillTheirs={openersTurn}
        onPress={(stands) => {
          if (upload.current === null) return;
          upload.current.pressed = stands;
          // Refused once the flow is gone: nothing waits on the upload any more.
          if (!stands && left.current && !restoring.current) abortUnlessPressed(upload.current);
        }}
        sign={run}
        signed={() => signedRef.current}
        row={{
          name,
          mark: { kind: "person", handle, avatarUrl: currentAvatar },
          // Nothing of the change is staged before the press: what a fresh
          // signing needs is the framed picture itself (seam 650 point 2).
          kept: async () => ({
            profileNode: profileNode.current,
            bytes: await encoded.blob.arrayBuffer(),
            mime: encoded.blob.type,
            uploadDigest: encoded.uploadDigest,
          }),
        }}
        onTaken={() => {
          carrySnackbar(PROFILE_SIGNED);
          leave();
        }}
        onBack={() => {
          // The upload runs on, and leaving from the crop still aborts it.
          setGate(null);
          setEncoded(null);
        }}
        onLeave={leave}
        onRestoreKey={() => {
          restoring.current = true;
        }}
        onClosed={leave}
      />
    );
  }

  return (
    <AvatarCrop
      picked={picked}
      crop={crop}
      onCrop={setCrop}
      onNext={() => void next()}
      settling={settlingHeld}
      opener="badge"
      onBack={leave}
      onLeave={leave}
      problem={refusal === null ? null : <AvatarCropRefusal>{refusal}</AvatarCropRefusal>}
    />
  );
}
