"use client";

// The profile edit form — a parallel Registration prepared by the
// backend and signed in this browser (substrate.md §9). The form holds
// the full field set, and a blanked bio or website clears. Client-gated
// like the (app) group.
//
// THIS SURFACE INVENTS NO PRODUCT RULES OF ITS OWN (design/backlog.md item
// 36.2): the required display name (ProfileEdit.md:11) and the length
// caps (`lib/profile/caps.ts`, pinned to `client-constants.json`) are the write
// side's own limits, mirrored client-side, so a reader never runs into a refusal the server
// was always going to give. Save's outcomes past those are the seal's and the
// faults the seal owns.
//
// THE EDIT IS A WIZARD STAGE (ProfileEdit.jsx, ProfileEdit.md): its top
// pinned while the fields scroll, `Save` pinned in the foot, no bottom bar,
// the heading taking focus as it opens so no keyboard rises. Its picture row's
// `Change picture` opens the picker and then the picture's own crop screen
// (`AvatarCrop`), whose Next brings the framed picture back here, to be
// signed with the fields under one seal.
//
// SAVE ASKS THE SERVER AND SIGNS NOTHING (ProfileEdit.md:55). Save PREPARES
// the change — staging, never signing — so a refusal of a field still says
// itself on the edit, where it always did (seam 325, G-A4); the seal
// (`ProfileEditSeal`) opens only once the preparation passes, holds the
// prepared change, and its commit signs it. A NEW PICTURE THAT IS NOT UP is
// the exception: the seal opens at once, its gate reading the upload, running
// (ProfileEditSeal.md:23) or already failed or refused (:29, ProfileEdit.md:35),
// so the other changes are never signed without the picture.
//
// TWO REFUSALS AT THAT PREPARATION DIM SAVE (jakob 2026-12-10). The write
// rule — CoGra's rate limit on signing — puts `Signing limit reached for now.` on
// Save until a newly staged change or the next opening of the edit, an undone
// change never lifting it (ProfileEdit.md:57, :63, :65); a reserved display name puts `That name isn't
// available.` on its field and holds Save until the Display name field is edited
// (ProfileEdit.md:87, :89). Both are the server's answer to THIS press: no
// earlier refusal is remembered to decide what Save does.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useApolloClient } from "@apollo/client/react";

import { fetchMyProfile, prepareProfileUpdate, type ProfileView } from "@/lib/api/profile-api";
import { fetchStagedWrite } from "@/lib/api/writes-api";
import { answeredFaultLine, firstRefusalMessage, outcomeFaultLine } from "@/lib/ui/error-messages";
import { profileExpectation } from "@/lib/compose/payload-expectation";
import { writeFateOf } from "@/lib/didnt-sign/rows";
import { holdAccount, sentAsTheirs } from "@/lib/profile/account-hold";
import {
  abortUnlessPressed,
  encodeProfilePicture,
  PICTURE_NOT_UP,
  uploadEncodedPicture,
  type EncodedPicture,
  type PictureProblem,
  type PictureUpload,
  type UploadHold,
} from "@/lib/profile/avatar-upload";
import { UPLOAD_LIMITED } from "@/lib/compose/wizard";
import { UploadErrorLine } from "@/lib/ui2/compose/upload-notice";
import {
  BIO_MAX_CHARS,
  DISPLAY_NAME_MAX_CHARS,
  WEBSITE_URL_MAX_CHARS,
  bioProblem,
  displayNameProblem,
  websiteUrlProblem,
} from "@/lib/profile/caps";
import { useActiveAccountId } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { useSignedInOnly } from "@/lib/session/signed-in-only";
import { useTabOpener } from "@/lib/session/tab-follows-account";
import { tokenStore } from "@/lib/session/token-store";
import { expectation, profileUpdate } from "@/lib/signing/intent";
import { useWriteSigner } from "@/lib/signing/provider";
import { TransportError } from "@/lib/ui/transport-error";
import { HeaderBar } from "@/lib/ui2/header-bar";
import { PillButton } from "@/lib/ui2/pill-button";
import { TextField } from "@/lib/ui2/text-field";
import { CENTERED, type Crop } from "@/lib/ui2/media/crop";
import { PINNED_PAGE_STILL } from "@/lib/ui2/screen-layer";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { useKeyOnDevice } from "@/lib/identity/use-key-on-device";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import type { StagedWriteView } from "@/lib/api/writes-api";
import type { Expectation } from "@/lib/signing/intent";
import {
  approvalOf,
  NO_WORD_BACK,
  orUnanswered,
  outcomeAskedAfter,
  PROFILE_SIGNED,
  refusalOutcomeOf,
  useProfileChange,
  type ProfileChangeOutcome,
  type SigningProgress,
} from "@/lib/profile/profile-change";
import type { SealGate } from "../change-seal";
import { fetchMyProfileStanding } from "@/lib/api/edit-standing-api";
import { readingOf, refusedAt, SETTLING_POLL_MS, useSettlingHold } from "@/lib/compose/settling-hold";
import { useReaderState } from "@/lib/session/reader-state";
import type { SignedProfileChange } from "@/lib/profile/signed-profile";
import { screenAvatarPick } from "@/lib/profile/avatar-pick";
import { AvatarCrop, type AvatarCropPicked } from "./avatar-crop";
import { ActsFooter, SettlingLine } from "@/lib/ui2/compose/edit-acts";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { WRITE_RULE_ROW } from "@/lib/ui/row-line";
import { HELP_TOPICS, HelpDialog } from "@/lib/ui2/help-dialog";
import { HelpDot } from "@/lib/ui2/help-dot";
import { anythingStaged, changeSummary, NOTHING_STAGED, type StagedFields } from "./change-summary";
import { ProfileEditSeal } from "./profile-edit-seal";
import {
  PictureDisc,
  ProfileMediaField,
  UNCHANGED,
  type PickedPicture,
  type ProfileMediaChoice,
} from "./profile-media-field";

// The Display name field's own line for a reserved name (ProfileEdit.md:87);
// it stands until the next press of Save (ProfileEdit.md:93), never on typing.
const NAME_RESERVED_LINE = "That name isn't available.";

// The Display name field's line when Save is pressed with it empty
// (ProfileEdit.md, the board's `state: name-empty`; jakob 2026-12-22, seam
// 755). It goes at the field's next edit, and Save never dims for it.
const NAME_EMPTY_LINE = "A display name can't be empty.";

/** The registered screen (nodes.json `profileEdit`, ProfileEdit.jsx). */
const NODE: DataNode = { path: "profileEdit" };

/** The write rule's line on Save, in the row's quiet register (`RowWriteRule`). */
const REFUSED: DataNode = part(NODE, "refused");

/** One picture's way up, from the moment its crop hands it back. */
type PictureAttempt = UploadHold & {
  readonly choice: PickedPicture;
  /**
   * THIS attempt's framed bytes once the encode answered: what a closed gated
   * change's row keeps (DidntSign.md:51), gone with the attempt when a newer
   * pick or Undo replaces it.
   */
  encoded: EncodedPicture | null;
  readonly answer: Promise<PictureUpload>;
};

/** The text fields as Save sends them; the picture rides beside them. */
type SentFields = { readonly displayName: string; readonly bio: string | null; readonly websiteUrl: string | null };

/** A blank bio or website is the explicit clear. */
const sentBio = (bio: string) => (bio.trim() === "" ? null : bio);
const sentWebsite = (websiteUrl: string) => (websiteUrl.trim() === "" ? null : websiteUrl.trim());

/** The prepared change the seal holds and signs. */
type Sealing =
  | {
      readonly kind: "prepared";
      readonly writes: readonly StagedWriteView[];
      readonly expected: Expectation;
      readonly summary: string;
      readonly signed: SignedProfileChange;
    }
  | {
      // THE SEAL OPENED BEFORE THE PICTURE IS UP (ProfileEditSeal.md:23): the
      // change is prepared once it is, at the press, as the picture's own seal
      // prepares its change (`avatar-flow-screen.tsx`).
      readonly kind: "gated";
      readonly fields: SentFields;
      readonly choice: PickedPicture;
      readonly summary: string;
    };

/**
 * THE EDIT COMES TO STAND IN ITS OWN ACCOUNT'S TURN: what it asks once as it
 * mounts, whose key is on this browser among it (`useKeyOnDevice`), is asked as
 * the account this tab was opened as. Once it stands it stays, whichever
 * account another tab makes active (SignOutConfirm.md:75).
 */
export function ProfileEditScreen({
  store = identityStore,
  settlingPollMs = SETTLING_POLL_MS,
}: {
  store?: IdentityStore;
  /** Test injection: how often a held edit asks whether the last change landed. */
  settlingPollMs?: number;
}) {
  const signedIn = useSignedInOnly();
  const router = useRouter();
  const opener = useTabOpener();
  const active = useActiveAccountId();
  // Adjusted during render (React's "adjusting state when a prop changes").
  const [begun, setBegun] = useState(false);
  if (!begun && signedIn && opener !== null && active === opener) setBegun(true);

  if (begun) return <ProfileEditForm store={store} settlingPollMs={settlingPollMs} signedIn={signedIn} />;
  if (!signedIn) return null;
  return (
    <EditPage onBack={() => router.push("/profile", { scroll: false })}>
      <EditLoading />
    </EditPage>
  );
}

/** The edit's page: its pinned top, over what stands under it. */
function EditPage({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <main
      data-testid="profile-edit"
      // SEVERAL FIELDS (display name, bio, website): the foot stays under the keyboard
      // and the focused field takes the room (seam 388).
      className={`mx-auto flex ${PINNED_PAGE_STILL} w-full max-w-2xl flex-col bg-surface text-on-surface`}
    >
      <HeaderBar
        title="Edit profile"
        backLabel="Back"
        onBack={onBack}
        testId="profile-edit-header"
        node={part(NODE, "header")}
        focusTitle
      />
      {children}
    </main>
  );
}

function EditLoading() {
  return (
    <p data-testid="profile-edit-loading" className="m-0 px-6 pt-2">
      Loading…
    </p>
  );
}

function ProfileEditForm({
  store,
  settlingPollMs,
  signedIn,
}: {
  store: IdentityStore;
  settlingPollMs: number;
  signedIn: boolean;
}) {
  const router = useRouter();
  // EVERY WAY BACK IS A RETURN (Profile.md:121): the profile puts its list and
  // place back itself (`scroll-pin.ts`), so Next's scroll to the top is turned
  // off (`use-router.md`, "Disabling scroll to top") or it lands over the
  // restore.
  const backToProfile = () => router.push("/profile", { scroll: false });
  const client = useApolloClient();
  const guard = useAuthGuard();
  const signer = useWriteSigner();
  const keyOnDevice = useKeyOnDevice(store);
  // THE HOLD (ProfileEdit.md:103-109): one profile or picture change is in
  // flight at a time. The profile reads PENDING while the last change is
  // unlanded (`User.landing`); a change this tab is still signing holds it
  // too. An applicant's profile reads PENDING until their Registration lands,
  // which is no change of theirs, so only a member's open read holds, asked
  // once the reader's state is read (below).
  const reader = useReaderState();
  const changeSigning = useProfileChange()?.kind === "signing";
  // THE EDIT IS THE TAB'S OWN ACCOUNT'S (auth.md "Multi-account device
  // custody"): what was typed as one account is never prepared or signed as
  // another, whose profile it would change. That account is what a press
  // asks, never whether it stayed active: back again, it goes on with what was
  // typed (SignOutConfirm.md:75). What was asked meanwhile is another matter:
  // each read, upload and press has a hold of its own, and one the account
  // changed under is used for nothing (as `avatar-flow-screen.tsx` does).
  // `opened` is null once the screen is gone.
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
  /** Where the opener's profile stands; no answer where another account was active for any of it. */
  const readStanding = useCallback(async (): ReturnType<typeof fetchMyProfileStanding> => {
    const hold = holdAccount();
    const unread = { kind: "failed", cause: new Error("the profile is another account's") } as const;
    try {
      if (opened.current !== null && hold.owner !== opened.current.owner) return unread;
      const outcome = await guard.run(() => fetchMyProfileStanding(client));
      return hold.still() ? outcome : unread;
    } finally {
      hold.release();
    }
  }, [client, guard]);
  const settling = useSettlingHold({ initiallyHeld: false, read: readStanding, pollMs: settlingPollMs });
  const holdSettling = settling.hold;
  const settlingHeld = (settling.held && !applicant) || changeSigning;
  // Which fields hold a staged change: a field typed in is staged, even when
  // typed back (ProfileEdit.md:41 — the staged change, never the bytes).
  const [staged, setStaged] = useState<StagedFields>(NOTHING_STAGED);
  const [sealing, setSealing] = useState<Sealing | null>(null);

  const [loading, setLoading] = useState(true);
  const [transportFailed, setTransportFailed] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [refusedMessage, setRefusedMessage] = useState<string | null>(null);
  const [nameReserved, setNameReserved] = useState<string | null>(null);
  const [nameEmpty, setNameEmpty] = useState(false);
  // Save held after the reserved-name refusal until the Display name field is edited, any edit
  // (ProfileEdit.md:87, :89) — apart from the field's line, which stands
  // through typing until the next press of Save (:93).
  const [nameHeld, setNameHeld] = useState(false);
  // The write rule refused this press's preparation (ProfileEdit.md:57): the
  // line on Save and Save dimmed until a newly staged change (:63, :65).
  const [writeRule, setWriteRule] = useState(false);
  const [writeRuleHelp, setWriteRuleHelp] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  // The reader as the profile stands, the name and mark of the change's row
  // on `Didn't sign` (DidntSign.jsx: the person's circle and name).
  const [handle, setHandle] = useState("");
  const [standingName, setStandingName] = useState("");
  const [avatar, setAvatar] = useState<ProfileMediaChoice>(UNCHANGED);
  // What stood before the pick, which Undo brings back: the profile's own
  // picture or monogram, or a staged removal (ProfileEdit.md:117). A newer
  // pick over a pick leaves it alone.
  const [beforePick, setBeforePick] = useState<ProfileMediaChoice>(UNCHANGED);
  // THE NEW PICTURE GOES UP AS IT COMES BACK FROM THE CROP (ProfileEdit.md:31,
  // :33, :37, :113): its answer stands under the picture's row as it lands,
  // and Save takes the same upload rather than sending the bytes again.
  const pictureUpload = useRef<PictureAttempt | null>(null);
  // LEAVING THE EDIT ABORTS A RUNNING UPLOAD (ProfileEdit.md:119), whichever
  // way it is left: the arrow, the seal's X, the browser's own back. React
  // runs this cleanup once the screen is gone (react.dev, useEffect).
  useEffect(
    () => () => {
      if (pictureUpload.current !== null) abortUnlessPressed(pictureUpload.current);
    },
    [],
  );
  const [pictureProblem, setPictureProblem] = useState<PictureProblem | null>(null);
  // Whether the latest picture upload has answered: until it does, a Save
  // opens the seal with its gate reading the upload (ProfileEditSeal.md:23).
  const [pictureAnswered, setPictureAnswered] = useState(false);
  // What a gated change sets, learned by its run once the picture is up.
  const gatedSigned = useRef<SignedProfileChange | undefined>(undefined);
  // What a gated change's first press prepared: every later press signs it again.
  const gatedPrepared = useRef<{ readonly writes: readonly StagedWriteView[]; readonly expected: Expectation } | null>(
    null,
  );
  // What a gated change's press bound to, the profile read again at it: a
  // closed change's row is signed from these.
  const gatedBound = useRef<{ readonly node: string; readonly fields: SentFields } | null>(null);
  // The writes whose last press may have approved them, with no word back.
  const unheard = useRef<readonly StagedWriteView[] | null>(null);
  // The account's own id: the node a profile payload binds to.
  const [profileNode, setProfileNode] = useState<string | null>(null);
  // A picture on its crop screen, before Next hands it back to the row — or
  // the refusal of the picked file, which opens the crop empty
  // (AvatarCrop.md:51, :65).
  const [cropping, setCropping] = useState<
    { readonly kind: "fine"; readonly file: File; readonly crop: Crop } | { readonly kind: "refused"; readonly line: string } | null
  >(null);
  // Only the latest pick opens the crop: a second pick made while the first
  // is still being read wins, whichever answers first.
  const latestPick = useRef(0);
  const croppingFile = cropping?.kind === "fine" ? cropping.file : null;
  const croppingSrc = useMemo(
    () => (croppingFile === null ? null : URL.createObjectURL(croppingFile)),
    [croppingFile],
  );
  useEffect(() => {
    if (croppingSrc === null) return;
    return () => URL.revokeObjectURL(croppingSrc);
  }, [croppingSrc]);

  // The profile the fields open with, the opener's own: asked in its turn, and
  // again where another account was active for any of it. One read at a time:
  // Apollo answers a query like one still out with that one's answer
  // (`queryDeduplication`), which may be another account's.
  const filled = useRef(false);
  const asking = useRef(false);
  const [readAgain, setReadAgain] = useState(0);
  useEffect(() => {
    if (!signedIn || !openersTurn() || filled.current || asking.current) return;
    asking.current = true;
    let cancelled = false;
    const hold = holdAccount();
    void guard.run(() => sentAsTheirs(hold.still, () => fetchMyProfile(client))).then((outcome) => {
      const theirs = hold.still();
      hold.release();
      asking.current = false;
      if (cancelled || !theirs) {
        setReadAgain((times) => times + 1);
        return;
      }
      filled.current = true;
      setLoading(false);
      if (outcome.kind === "success" && outcome.value !== null) {
        setProfileNode(outcome.value.id);
        setDisplayName(outcome.value.displayName.value ?? "");
        setBio(outcome.value.bio.value ?? "");
        setWebsiteUrl(outcome.value.websiteUrl.value ?? "");
        setAvatarUrl(outcome.value.avatar?.url ?? null);
        setHandle(outcome.value.handle);
        setStandingName(outcome.value.displayName.value ?? outcome.value.handle);
      } else {
        setTransportFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, signedIn, openersTurn, opener, active, readAgain]);

  // The edit's own read of where the profile stands, as it opens and again
  // once a change this tab was signing has answered: a taken change is
  // unlanded from then on. Asked again as the opener becomes the active account
  // once more. A read without an answer holds nothing — the
  // server's refusal at `input` still holds the edit at the press.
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

  if (!signedIn) return null;

  /**
   * THE PROFILE'S OWN ID IS KNOWN BEFORE ANYTHING IS PREPARED: the payload
   * binds to it, and the device refuses to sign one that names no profile. A
   * read that failed as the edit opened is asked again, as part of the press.
   * The update restates every field, and a field the reader never touched
   * stood empty only for want of that read: it is sent, and stands, as the
   * profile has it, never as cleared. Only for the account the edit is of.
   */
  const boundToProfile = async (
    fields: SentFields,
    stillTheirs: () => boolean,
  ): Promise<
    | { readonly kind: "bound"; readonly node: string; readonly fields: SentFields }
    | { readonly kind: "unread"; readonly line: string | null }
  > => {
    if (!stillTheirs()) return { kind: "unread", line: null };
    if (profileNode !== null) return { kind: "bound", node: profileNode, fields };
    const mine = await guard.run(() => fetchMyProfile(client));
    if (!stillTheirs()) return { kind: "unread", line: null };
    if (mine.kind !== "success") return { kind: "unread", line: outcomeFaultLine(mine) };
    if (mine.value === null) return { kind: "unread", line: null };
    const own: ProfileView = mine.value;
    const standingBio = own.bio.value ?? "";
    const standingWebsite = own.websiteUrl.value ?? "";
    setProfileNode(own.id);
    setAvatarUrl(own.avatar?.url ?? null);
    setHandle(own.handle);
    setStandingName(own.displayName.value ?? own.handle);
    if (!staged.bio) setBio((was) => (was === "" ? standingBio : was));
    if (!staged.websiteUrl) setWebsiteUrl((was) => (was === "" ? standingWebsite : was));
    return {
      kind: "bound",
      node: own.id,
      fields: {
        displayName: fields.displayName,
        bio: staged.bio ? fields.bio : sentBio(standingBio),
        websiteUrl: staged.websiteUrl ? fields.websiteUrl : sentWebsite(standingWebsite),
      },
    };
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    // ProfileEdit.md:47: nothing staged -> NEVER the seal opens AND NEVER
    // anything is signed (Save is inert; an Enter in a field lands here too).
    // A dimmed Save answers no Enter either (ProfileEdit.md:57, :87).
    if (settlingHeld || submitting || writeRule || nameHeld || !anythingStaged(staged, avatar)) return;
    setRefusedMessage(null);
    setNameReserved(null);
    setTransportFailed(false);
    if (!openersTurn()) {
      setTransportFailed(true);
      return;
    }
    // The server never lets a display name be cleared: an empty one is refused
    // on its field, before the seal (the board's `state: name-empty`; seam 755).
    if (displayName.trim() === "") {
      setNameEmpty(true);
      return;
    }
    setSubmitting(true);
    // FROM HERE THE PRESS DECIDES BY ITS OWN HOLD: a change of the account on
    // its way, back again included, ends it with no seal.
    const account = holdAccount();
    try {
      await prepareTheSeal(account.still);
    } finally {
      account.release();
    }
  };

  /** What a press of Save does once it is taken: the change prepared and its seal opened, or its refusal said. */
  const prepareTheSeal = async (stillTheirs: () => boolean) => {
    const fields: SentFields = {
      displayName: displayName.trim(),
      bio: sentBio(bio),
      websiteUrl: sentWebsite(websiteUrl),
    };

    // A NEW PICTURE THAT IS NOT UP OPENS THE SEAL AT ONCE: its gate reads the
    // running upload (ProfileEditSeal.md:23), or the failure or refusal the
    // edit already met, `Sign the change` disabled under it (:29,
    // ProfileEdit.md:35). A press waits for the picture, then prepares and signs.
    const picture = avatar.kind === "picked" && pictureAnswered ? await pictureUpload.current?.answer : undefined;
    if (avatar.kind === "picked" && picture?.kind !== "uploaded") {
      setSubmitting(false);
      gatedSigned.current = undefined;
      gatedPrepared.current = null;
      gatedBound.current = null;
      setSealing({ kind: "gated", fields, choice: avatar, summary: changeSummary(staged, avatar) });
      return;
    }

    const bound = await boundToProfile(fields, stillTheirs);
    if (bound.kind === "unread") {
      setSubmitting(false);
      if (bound.line !== null) setRefusedMessage(bound.line);
      else setTransportFailed(true);
      return;
    }

    // THE PICTURE'S THREE VALUES: untouched stays `unchanged` and serialises to
    // an absent field, a removal is an explicit null, and a new picture is the
    // id of the asset its bytes made.
    const up = picture?.kind === "uploaded" ? picture : null;
    const sent = {
      ...bound.fields,
      avatar: up !== null ? up.selection : avatar.kind === "cleared" ? ({ clear: true } as const) : ("unchanged" as const),
    };
    const prepared = await guard.run(() => sentAsTheirs(stillTheirs, () => prepareProfileUpdate(client, sent)));
    // Answered to another account, whatever it says: no seal opens over it.
    if (!stillTheirs()) {
      setSubmitting(false);
      setTransportFailed(true);
      return;
    }
    if (prepared.kind === "refused" && !applicant && refusedAt(prepared.errors, "input")) {
      // ONE CHANGE IN FLIGHT (ProfileEditSeal.md:93, Profile.md:133): a
      // refusal at `input` holds the edit where the profile reads unlanded,
      // never the bug notice. The same code also refuses an update that
      // changes nothing; a landed profile says that is what this was.
      const read = await readStanding();
      if (!stillTheirs()) {
        setSubmitting(false);
        setTransportFailed(true);
        return;
      }
      const reading = readingOf(read);
      if (reading === "settling") {
        setSubmitting(false);
        holdSettling();
        return;
      }
      if (reading === "unread") {
        setSubmitting(false);
        // The read is part of the press, so its answer words the fault, as the
        // prepare's does below (NetworkError.md:5, :37).
        const answered = outcomeFaultLine(read);
        if (answered !== null) setRefusedMessage(answered);
        else setTransportFailed(true);
        return;
      }
    }
    if (prepared.kind === "refused") {
      setSubmitting(false);
      if (prepared.errors.some((e) => e.code === "DISPLAY_NAME_RESERVED" && e.field?.[0] === "displayName")) {
        setNameReserved(NAME_RESERVED_LINE);
        setNameHeld(true);
        return;
      }
      // The write rule is a rule working as meant, never a fault: the quiet
      // line on Save, no Retry, and nobody is sent to the seal.
      if (prepared.errors.some((e) => e.code === "WRITE_RULE_FAILED")) {
        setWriteRule(true);
        return;
      }
      setRefusedMessage(firstRefusalMessage(prepared.errors, "The server refused this update."));
      return;
    }
    if (prepared.kind === "failed") {
      setSubmitting(false);
      // An INTERNAL is an answer: the not-through line in the refusal's slot,
      // never "can't reach the server" (NetworkError.md:13).
      const answered = answeredFaultLine(prepared.cause);
      if (answered !== null) setRefusedMessage(answered);
      else setTransportFailed(true);
      return;
    }
    // One profile update on this device's own profile, its payload held to
    // the fields this form sent and the avatar this device uploaded
    // (payload-expectation.ts).
    const profile = profileExpectation(bound.node, sent, up?.ledger ?? new Map());
    setSubmitting(false);
    // The change's seal opens; nothing is signed before its own commit.
    setSealing({
      kind: "prepared",
      writes: prepared.value,
      expected: expectation([profileUpdate(profile)]),
      summary: changeSummary(staged, avatar),
      // What the profile's head wears once the change is taken: the fields as
      // sent, the picture only where the change touched it.
      signed: {
        profileId: bound.node,
        fields: {
          ...bound.fields,
          ...(up !== null ? { avatar: up.picture } : avatar.kind === "cleared" && { avatar: null }),
        },
      },
    });
  };

  // The write side's own caps, mirrored so an over-length value never reaches
  // Save — a client stricter than the server would be the one failure a
  // mirrored cap must not have, so these read the exact same limits
  // `lib/profile/caps.ts` pins to `client-constants.json`.
  const displayNameTooLong = displayNameProblem(displayName);
  const bioTooLong = bioProblem(bio);
  const websiteUrlTooLong = websiteUrlProblem(websiteUrl);
  // ProfileEdit.md:43, :45: with nothing staged Save stays visible and inert
  // and `Nothing to sign yet` stands on it; the first staged change takes the
  // line away and Save answers (:49).
  const atRest = !anythingStaged(staged, avatar);

  // A newly staged change ends the write rule's line and gives Save its one
  // fresh try (ProfileEdit.md:63). Unstaging — the picture's Undo — stages
  // nothing, so it never does.
  const stage = (field?: keyof StagedFields) => {
    if (field !== undefined) setStaged((was) => ({ ...was, [field]: true }));
    setWriteRule(false);
  };
  /**
   * Lets go of the picture's upload: aborted if it still runs, its bytes no
   * row's to keep, and its answer, however late, no longer the row's to show.
   */
  const dropPictureUpload = () => {
    const attempt = pictureUpload.current;
    pictureUpload.current = null;
    setPictureProblem(null);
    if (attempt === null) return;
    attempt.encoded = null;
    abortUnlessPressed(attempt);
  };
  /** Starts the picked picture's upload; only the latest answer speaks for the row. */
  const startPictureUpload = (choice: PickedPicture) => {
    dropPictureUpload();
    const abort = new AbortController();
    // THE PICTURE GOES UP AS THE ACCOUNT THE EDIT IS OF, asked here and again
    // once it is encoded. The upload has a hold of its own: a pressed one
    // outlives the edit, and the edit's hold.
    const asOpener = openersTurn();
    const account = holdAccount();
    const theirs = () => asOpener && account.still();
    // The two legs run apart so the bytes are held between them.
    const mine: PictureAttempt = {
      choice,
      encoded: null,
      answer: encodeProfilePicture(choice)
        .then((encoded) => {
          if (encoded.kind !== "encoded") return encoded;
          if (pictureUpload.current === mine) mine.encoded = encoded;
          return uploadEncodedPicture(client, guard, encoded, theirs, abort.signal);
        })
        // Answered over a change of the account it is not up: Retry sends it again.
        .then((answer) => (answer.kind !== "uploaded" || theirs() ? answer : PICTURE_NOT_UP))
        .finally(() => account.release()),
      abort,
      pressed: false,
    };
    pictureUpload.current = mine;
    setPictureAnswered(false);
    void mine.answer.then((answer) => {
      if (pictureUpload.current !== mine) return;
      setPictureProblem(answer.kind === "problem" ? answer : null);
      setPictureAnswered(true);
    });
  };
  const pickPicture = (next: PickedPicture) => {
    if (avatar.kind !== "picked") setBeforePick(avatar);
    setAvatar(next);
    stage();
    startPictureUpload(next);
  };
  const removePicture = () => {
    setAvatar({ kind: "cleared" });
    stage();
  };
  // Undo stages nothing, even where it brings a staged removal back, so the
  // write rule's line stands through it (ProfileEdit.md:65).
  const undoPicture = () => {
    setAvatar(avatar.kind === "picked" ? beforePick : UNCHANGED);
    dropPictureUpload();
  };

  // THE CHANGE'S SEAL stands in the edit's place; the edit waits as it was
  // left, one stage behind.
  if (sealing !== null) {
    const keyHere = async () => keyOnDevice !== false && (await store.actorKey()) !== null;
    const fateOf = async (id: string) => writeFateOf(await guard.run(() => fetchStagedWrite(client, id)));
    const prepared = async (
      progress: SigningProgress,
      writes: readonly StagedWriteView[],
      expected: Expectation,
      stillTheirs: () => boolean,
    ): Promise<ProfileChangeOutcome> => {
      // Staged before the signing: a closed change's row asks this same
      // signing again, never a fresh one.
      const ids = writes.map((write) => write.id);
      progress.staged(ids, expected);
      // THE LAST PRESS GOT NO WORD BACK: the server is asked what became of
      // it before anything is signed, which needs no key (NetworkError.md:17).
      const standing = unheard.current === writes;
      if (standing) {
        const held = await approvalOf(ids, fateOf, stillTheirs);
        if (held === "taken") return { kind: "taken", unlanded: ids };
        if (held === "expired") return { kind: "expired" };
        if (held === "unread") return NO_WORD_BACK;
        if (!(await keyHere())) return held === "unsent" ? { kind: "offline" } : NO_WORD_BACK;
        if (!stillTheirs()) return NO_WORD_BACK;
      }
      const outcome = await outcomeAskedAfter(
        await orUnanswered(ids, signer.sign(writes, expected)),
        fateOf,
        stillTheirs,
        standing,
      );
      unheard.current = outcome.kind === "offline" && outcome.noWordBack === true ? writes : null;
      return outcome;
    };
    // A GATED CHANGE, SIGNED: the picture once it is up, then prepared and
    // signed for the account that pressed — checked again before every leg,
    // as the picture's own seal does (`avatar-flow-screen.tsx`).
    const gated = async (
      progress: SigningProgress,
      fields: SentFields,
      choice: PickedPicture,
      ownersStill: () => boolean,
    ): Promise<ProfileChangeOutcome> => {
      // ONE PREPARATION PER CHANGE: once a press has prepared the change, every
      // later press (after an unanswered one, or `Try again`) asks that same
      // signing again, never a fresh preparation — which would spend a second
      // rate-limit unit and sign anew.
      const held = gatedPrepared.current;
      if (held !== null) return prepared(progress, held.writes, held.expected, ownersStill);
      const current = pictureUpload.current;
      if (current === null || current.choice !== choice) return { kind: "dropped" };
      current.pressed = true;
      const answer = await current.answer;
      // Answered over a change of the account: its row keeps nothing of it.
      if (!ownersStill()) return { kind: "offline" };
      // ProfileEditSeal.md:25, :27: an upload failing under a held press
      // drops it, the gate reading the fault.
      if (answer.kind !== "uploaded") return { kind: "dropped", refused: answer.refused, limited: answer.limited === true };
      // The picture is up: a closed change's row keeps its asset, so its
      // Retry never uploads it again (as `avatar-flow-screen.tsx` does).
      const known = answer.ledger.get(answer.selection.mediaId);
      if (known !== undefined) {
        progress.uploaded({ mediaId: answer.selection.mediaId, url: answer.picture.url, digest: known.digest, mime: known.mime });
      }
      const bound = await boundToProfile(fields, ownersStill);
      if (bound.kind === "unread") return bound.line === null ? { kind: "offline" } : { kind: "notThrough", line: bound.line };
      if (!ownersStill()) return { kind: "offline" };
      // The next press goes on with what was read, and so does a closed change's row.
      gatedBound.current = bound;
      setSealing((was) => (was?.kind === "gated" ? { ...was, fields: bound.fields } : was));
      const sent = { ...bound.fields, avatar: answer.selection };
      const answered = await guard.run(() => sentAsTheirs(ownersStill, () => prepareProfileUpdate(client, sent)));
      // Answered to another account, whatever it says: none of it is this change's.
      if (!ownersStill()) return { kind: "offline" };
      if (answered.kind === "refused") {
        // A REFUSAL THE EDIT ANSWERS SENDS THE READER BACK TO IT (jakob
        // 2026-12-17, point j): the gated press ends in the edit state Save
        // reaches. A reserved name: the field's line, Save held
        // (ProfileEdit.md:87). One change in flight: the edit held where the
        // profile reads unlanded (ProfileEdit.md:103, Profile.md:133) — or, the
        // standing unread, the edit's transport line, as Save has it. The
        // write rule, and anything else, stays the seal's (ProfileEditSeal.md:51).
        if (answered.errors.some((e) => e.code === "DISPLAY_NAME_RESERVED" && e.field?.[0] === "displayName")) {
          setSealing(null);
          setNameReserved(NAME_RESERVED_LINE);
          setNameHeld(true);
          return { kind: "dropped" };
        }
        if (!applicant && refusedAt(answered.errors, "input")) {
          const read = await readStanding();
          if (!ownersStill()) return { kind: "offline" };
          const reading = readingOf(read);
          if (reading === "settling") {
            setSealing(null);
            holdSettling();
            return { kind: "dropped" };
          }
          if (reading === "unread") {
            // An answered fault of the pressed signing stays the seal's, in
            // Sign the change's place (ProfileEditSeal.md:59).
            const line = outcomeFaultLine(read);
            if (line !== null) return { kind: "notThrough", line };
            setSealing(null);
            setTransportFailed(true);
            return { kind: "dropped" };
          }
        }
        return refusalOutcomeOf(answered.errors);
      }
      if (answered.kind === "failed") {
        // An INTERNAL is an answer: the not-through line, never the
        // unreachable one (NetworkError.md:13).
        const line = answeredFaultLine(answered.cause);
        return line === null ? { kind: "offline" } : { kind: "notThrough", line };
      }
      const expected = expectation([profileUpdate(profileExpectation(bound.node, sent, answer.ledger))]);
      gatedSigned.current = { profileId: bound.node, fields: { ...bound.fields, avatar: answer.picture } };
      gatedPrepared.current = { writes: answered.value, expected };
      return prepared(progress, answered.value, expected, ownersStill);
    };
    // THE PRESS HAS A HOLD OF ITS OWN, taken in the same turn as the seal's
    // check of the edit's: a closed seal's signing outlives the edit.
    const signHeld = async (progress: SigningProgress): Promise<ProfileChangeOutcome> => {
      const account = holdAccount();
      try {
        return await (sealing.kind === "prepared"
          ? prepared(progress, sealing.writes, sealing.expected, account.still)
          : gated(progress, sealing.fields, sealing.choice, account.still));
      } finally {
        account.release();
      }
    };
    const gate: SealGate | null =
      sealing.kind !== "gated"
        ? null
        : !pictureAnswered
          ? { reading: "uploading", onRetry: () => startPictureUpload(sealing.choice), node: "profileEditSeal.gate" }
          : pictureProblem === null
            ? null
            : {
                reading: pictureProblem.refused ? "upload-refused" : "upload-failed",
                limited: pictureProblem.limited === true,
                onRetry: () => startPictureUpload(sealing.choice),
                node: "profileEditSeal.gate",
              };
    return (
      <ProfileEditSeal
        avatar={<PictureDisc name={displayName} currentUrl={avatarUrl} choice={avatar} testId="profile-edit-seal-avatar" />}
        change={sealing.summary}
        gate={gate}
        hasKey={keyHere}
        owner={() => opened.current?.owner ?? null}
        stillTheirs={openersTurn}
        onPress={(stands) => {
          // The press waits on the picture's upload, so it is the change's
          // from here on (ProfileEditSeal.md:41).
          const attempt = pictureUpload.current;
          if (attempt === null || sealing.kind !== "gated" || attempt.choice !== sealing.choice) return;
          attempt.pressed = stands;
          // Refused once the edit is gone: nothing waits on the upload any more.
          if (!stands && opened.current === null) abortUnlessPressed(attempt);
        }}
        sign={signHeld}
        signed={sealing.kind === "prepared" ? sealing.signed : () => gatedSigned.current}
        row={{
          name: standingName,
          mark: { kind: "person", handle, avatarUrl },
          // THE GATED CHANGE, nothing of it staged before the press: its row
          // keeps the fields as pressed WITH the bytes of the attempt the
          // press waits on, and before those bytes are held it keeps nothing
          // and has no Retry (ProfileEditSeal.md:21; DidntSign.md:33, :77).
          // Nor has one whose profile never was read: nothing could sign it.
          ...(sealing.kind === "gated" && {
            keptEdit: async () => {
              const attempt = pictureUpload.current;
              if (attempt === null || attempt.choice !== sealing.choice || attempt.encoded === null) return null;
              const { blob, uploadDigest } = attempt.encoded;
              const node = gatedBound.current?.node ?? profileNode;
              if (node === null) return null;
              const fields = gatedBound.current?.fields ?? sealing.fields;
              return { profileNode: node, fields, bytes: await blob.arrayBuffer(), mime: blob.type, uploadDigest };
            },
          }),
        }}
        onTaken={() => {
          carrySnackbar(PROFILE_SIGNED);
          backToProfile();
        }}
        onBack={() => setSealing(null)}
        onLeave={backToProfile}
        onClosed={backToProfile}
      />
    );
  }

  // THE PICTURE'S OWN CROP SCREEN stands in the edit's place while it is up;
  // the edit's fields wait in this component's state, untouched.
  const picked: AvatarCropPicked | null =
    cropping === null
      ? null
      : cropping.kind === "refused"
        ? cropping
        : croppingSrc === null
          ? null
          : { kind: "fine", src: croppingSrc };
  if (cropping !== null && picked !== null) {
    return (
      <AvatarCrop
        picked={picked}
        crop={cropping.kind === "fine" ? cropping.crop : CENTERED}
        onCrop={(crop) => {
          if (cropping.kind === "fine") setCropping({ ...cropping, crop });
        }}
        onNext={() => {
          // AvatarCrop.md:61: a refused pick moves nothing on.
          if (cropping.kind !== "fine") return;
          // AvatarCrop.md:31: the edit comes back holding the new picture, and
          // NEVER the picture's own seal opens.
          pickPicture({ kind: "picked", file: cropping.file, crop: cropping.crop });
          setCropping(null);
        }}
        onBack={() => setCropping(null)}
        // THE X IS THE ARROW HERE: the edit comes back as it stood, the picture
        // unused, and is never left, so an earlier pick's upload goes on
        // (AvatarCrop.md:41). Off the badge it leaves the flow (:39).
        onLeave={() => setCropping(null)}
        opener="edit"
      />
    );
  }

  return (
    <EditPage onBack={backToProfile}>
      {loading && <EditLoading />}
      {!loading && transportFailed && displayName === "" && (
        <div className="px-6 pt-2">
          <TransportError testId="profile-edit-transport-error" />
        </div>
      )}
      {!loading && (
        <form
          className="flex min-h-0 flex-1 flex-col gap-4 px-6 pb-6 pt-2"
          onSubmit={(event) => void onSubmit(event)}
        >
          {/* The fields scroll under the pinned top; Save stays in the foot. */}
          <div className="-mx-6 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto *:shrink-0 px-6">
            <ProfileMediaField
              name={displayName}
              currentUrl={avatarUrl}
              choice={avatar}
              onRemove={removePicture}
              onUndo={undoPicture}
              onPick={(file) => {
                // The pick is screened before its crop opens (AvatarCrop.md:51):
                // a refused file opens the crop empty, under its line.
                const mine = ++latestPick.current;
                void screenAvatarPick(file).then((pick) => {
                  if (latestPick.current !== mine) return;
                  setCropping(pick.kind === "fine" ? { kind: "fine", file: pick.file, crop: CENTERED } : pick);
                });
              }}
              notice={
                pictureProblem !== null &&
                avatar.kind === "picked" && (
                  // THE PICTURE'S ROW LINE (ProfileEdit.md:31-39, :113): a
                  // failure a retry can change reads One picture didn't upload.
                  // with Retry; a file the server refused, the fact alone; the
                  // rate limit, the short limit line with Retry. The row's Undo
                  // is the one way back, and Save still answers.
                  <UploadErrorLine
                    message={pictureProblem.limited === true ? UPLOAD_LIMITED : "One picture didn't upload."}
                    onRetry={pictureProblem.refused ? undefined : () => startPictureUpload(avatar)}
                    testId="profile-edit-upload-error"
                    node={{ path: "profileEdit.uploadError" }}
                  />
                )
              }
              testIdPrefix="profile-edit"
              node={NODE}
            />
            <TextField
              label="Display name"
              value={displayName}
              onChange={(value) => {
                setDisplayName(value);
                stage("displayName");
                setNameEmpty(false);
                // The changed name answers Save again (ProfileEdit.md:89); the
                // field's line itself waits for the next press (:93).
                setNameHeld(false);
              }}
              testId="profile-edit-display-name"
              node={part(NODE, "name")}
              cap={DISPLAY_NAME_MAX_CHARS}
              error={displayNameTooLong ?? nameReserved ?? (nameEmpty ? NAME_EMPTY_LINE : undefined)}
            />
            <TextField
              label="Bio"
              optional
              value={bio}
              onChange={(value) => {
                setBio(value);
                stage("bio");
              }}
              multiline
              rows={3}
              testId="profile-edit-bio"
              node={part(NODE, "bio")}
              cap={BIO_MAX_CHARS}
              error={bioTooLong ?? undefined}
            />
            <TextField
              label="Website"
              optional
              value={websiteUrl}
              onChange={(value) => {
                setWebsiteUrl(value);
                stage("websiteUrl");
              }}
              testId="profile-edit-website"
              node={part(NODE, "website")}
              cap={WEBSITE_URL_MAX_CHARS}
              error={websiteUrlTooLong ?? undefined}
            />
            {/* A preparation refused at Save keeps today's line on the edit
                (seam 325, G-A4: no board draws where it stands). */}
            {refusedMessage !== null && (
              <p role="alert" data-testid="profile-edit-refused" className="m-0 text-body-small text-error">
                {refusedMessage}
              </p>
            )}
            {transportFailed && displayName !== "" && <TransportError testId="profile-edit-submit-transport" />}
          </div>
          {/* THE HOLD (ProfileEdit.md:103-109; the board's `state: settling`):
              the line on Save, where Nothing to sign yet stands, and Save
              visible and inert until the last change lands. The write rule's
              line takes the same place (the board's `state: refused`). */}
          {settlingHeld ? (
            <SettlingLine node={part(NODE, "settling")} />
          ) : atRest ? (
            <ActsFooter count={0} onOpen={() => {}} testId="profile-edit-acts" node={part(NODE, "acts")} />
          ) : (
            writeRule && <WriteRuleLine onHelp={() => setWriteRuleHelp(true)} />
          )}
          <PillButton
            testId="profile-edit-save"
            node={part(NODE, "save")}
            type="submit"
            full
            disabled={
              settlingHeld ||
              atRest ||
              submitting ||
              writeRule ||
              nameHeld ||
              displayNameTooLong !== null ||
              bioTooLong !== null ||
              websiteUrlTooLong !== null
            }
          >
            Save
          </PillButton>
        </form>
      )}
      <HelpDialog
        open={writeRuleHelp}
        onClose={() => setWriteRuleHelp(false)}
        topic={HELP_TOPICS.whySigningWaitsOnPad}
      />
    </EditPage>
  );
}

/**
 * The write rule's line on Save (ProfileEdit.md:57-61; the board's `refused`):
 * the quiet register, announced politely as a status, never the failure
 * voice, its `?` opening `Why signing waits` in the pad's no-draft reading.
 */
function WriteRuleLine({ onHelp }: { onHelp: () => void }) {
  return (
    <div role="status" className="flex items-center justify-center gap-1" {...testAttributes(REFUSED)}>
      <p className="m-0 text-label-small text-on-surface-variant" {...testAttributes(part(REFUSED, "line"))}>
        {WRITE_RULE_ROW}
      </p>
      <HelpDot ariaLabel={HELP_TOPICS.whySigningWaitsOnPad.title} onOpen={onHelp} node={part(REFUSED, "help")} />
    </div>
  );
}
