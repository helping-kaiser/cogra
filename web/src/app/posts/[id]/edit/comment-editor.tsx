"use client";

// The comment edit's controller: the batch, the bytes it takes, and the one
// signing pass (CommentEdit, CommentEditVideo, CommentEditActs). The surface
// is `comment-edit-view.tsx`; the gallery's law is `lib/compose/comment-edit.ts`
// and the batch's `lib/compose/edit-batch.ts`.
//
// IT IS ITS OWN COMPONENT because the comments sheet raises it — and, off the
// thread, the shell's door for a card's menu (`comment-edit-door.tsx`) — and
// nothing else about the host needs its state: the host says which comment and
// where the reader should land after, and the edit owns everything between —
// the way the reply wizard does.
//
// PREPARES EVERYTHING BEFORE SIGNING ANYTHING (F10): a refusal on the third
// tag must not leave the first two signed, and staged writes nobody signs are
// the server's own GC to collect.
//
// NOTHING SIGNS BEFORE THE BYTES EXIST: a picture the edit adds uploads at
// pick (a comment's pictures never crop), a clip's new face once the cover's
// crop hands it back, and a press of Sign while they run is HELD until the
// last lands; a failure drops it (CommentEdit.md, CommentEditVideo.md).
//
// THE EDIT IS THE ACCOUNT'S THAT OPENED IT (SignOutConfirm.md:41, :75, :79),
// as the post's edit is (`post-edit-route.tsx`): another tab can change the
// active account while it stands. A tag or a citation is any member's to add,
// so the server would take one sent as the wrong account. Each read, upload
// and press therefore has a hold of its own (`account-hold.ts`) and goes out as
// the opener or not at all.

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { commentEditHoldKey, holdEditForRestore, peekHeldEdit, takeHeldEdit } from "@/lib/compose/edit-restore-hold";
import type { AssetUpload } from "@/lib/compose/wizard";
import { useApolloClient } from "@apollo/client/react";

import type { CommentFieldsFragment } from "@/__generated__/graphql";
import { fetchComment, fetchCommentSelfMark, isPending, prepareCommentEdit, type CommentSelfMark } from "@/lib/api/content-api";
import { fetchEditStanding } from "@/lib/api/edit-standing-api";
import { readingOf, refusedAt, SETTLING_POLL_MS, useSettlingHold } from "@/lib/compose/settling-hold";
import {
  firstRefusalMessage,
  NO_ANSWER_LINE,
  NOT_THROUGH_LINE,
  NO_WORD_BACK_LINE,
  outcomeFaultLine,
  wholeActLine,
  WRITE_REFUSED_LINE,
} from "@/lib/ui/error-messages";
import { bestEffort, reportFault } from "@/lib/report-fault";
import { addDidntSignRow, readFates, writeFateOf, type WriteFate } from "@/lib/didnt-sign/rows";
import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";
import { guardAs, pressHearing, type PressHearing } from "@/lib/session/as-owner";
import { useTabOpener } from "@/lib/session/tab-follows-account";
import { tokenStore, type TokenStore } from "@/lib/session/token-store";
import { holdAccount, sentAsTheirs, type AccountHold } from "@/lib/profile/account-hold";
import { sealFaultOfResults } from "@/lib/compose/seal-fault";
import { failed, success, type Outcome } from "@/lib/api/outcome";
import type { Removal } from "@/lib/api/removal-api";
import { fetchStagedWrite, fetchViewerStagedWrites, type StagedWriteView } from "@/lib/api/writes-api";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useKeyOnDevice } from "@/lib/identity/use-key-on-device";
import { askAgain, expiredWhole, intentOf, type SigningAttempt } from "@/lib/compose/same-signing";
import {
  approvalReading,
  editedElsewhere,
  letGoOf,
  recordExpired,
  refusedCitations,
  refusedTagNames,
  unheardOf,
  type EditActs,
} from "@/lib/compose/edit-attempt";
import {
  landedOn,
  landedRow,
  recordFields,
  restOn,
  takenBack,
  type BatchAct,
  type EditStand,
  type FreshStand,
} from "@/lib/compose/edit-part";
import { askUnlandedCitation, unlandedCitation } from "@/lib/compose/unlanded-citation";
import type { WriteResult } from "@/lib/signing/write-signer";
import type { UserError } from "@/lib/api/outcome";
import { fetchGraphIds, graphIdOf, type GraphIds } from "@/lib/api/graph-ids-api";
import { fetchKnownMedia, type KnownMedia } from "@/lib/api/media-api";
import { prepareTag } from "@/lib/api/topics-api";
import { fetchNodeReferences, prepareReference, prepareReferenceWithdrawal } from "@/lib/api/references-api";
import { editExpectation } from "@/lib/compose/intent";
import { contentExpectation } from "@/lib/compose/payload-expectation";
import { commentEdit, type Expectation, type ExpectedWrite } from "@/lib/signing/intent";
import { PUBLIC_READ, type AuthGuard, type RunOptions } from "@/lib/session/guard";
import { useAuthGuard } from "@/lib/session/runtime";
import { useWriteSigner } from "@/lib/signing/provider";
import { signedValues, tagChanges, type TagDraft } from "@/lib/topics/draft";
import { refusesTagName, tagNameRefusal } from "@/lib/topics/picker";
import { referenceDrafts } from "@/lib/references/claims";
import { referenceChanges, type ReferenceDraft } from "@/lib/references/draft";
import { PUBLIC_DOMAIN, type License } from "@/lib/license";
import {
  editActCount,
  editActRows,
  undoReferenceWithdrawal,
  undoTagWithdrawal,
  wordsCardName,
  wordsName,
} from "@/lib/compose/edit-batch";
import {
  addTo,
  addedLedger,
  bodyClipOf,
  editBlocked,
  editClaims,
  editUploads,
  galleryOf,
  keptMediaIds,
  keptPreviews,
  pictureAltText,
  pictureId,
  removeFrom,
  uploadsFailed,
  uploadsPending,
  withAltText,
  withAutoCover,
  withClip,
  withNewCover,
  withUpload,
} from "@/lib/compose/comment-edit";
import { COMMENT_ATTACHMENT_CAP } from "@/lib/compose/comment-media";
import { newComposeId } from "@/lib/compose/ids";
import { COMMENT_SCALE, screenPick, TOO_MANY_COMMENT, type PickRefusal } from "@/lib/compose/pick";
import { useObjectUrl, usePreviewUrls } from "@/lib/compose/previews";
import { runUpload, runVideoUpload } from "@/lib/compose/uploads";
import { kindOf, sensitiveReasonProblem, type CoverAsset, type PickedAsset } from "@/lib/compose/wizard";
import { captureFrameZero } from "@/lib/ui2/media/video";
import type { SealFault } from "@/lib/compose/seal-fault";
import { useWaitedPast, SLOW_ANSWER_MS, SLOW_NETWORK_MS } from "@/lib/ui2/waiting-commit";
import type { ReferenceClaimNode } from "@/lib/references/claims";
import { useReferencesOnOpen } from "@/lib/references/use-references-on-open";
import { CENTERED } from "@/lib/ui2/media/crop";
import { DescribeSheet } from "@/lib/ui2/compose/describe-sheet";
import { DiscardConfirm } from "@/lib/ui2/compose/discard-confirm";
import { useReportProblem } from "@/lib/report/report-problem-layer";
import { HelpDialog, HELP_TOPICS, type HelpTopic } from "@/lib/ui2/help-dialog";
import { ReferencePicker } from "@/lib/ui2/compose/reference-picker";
import { TagPicker } from "@/lib/ui2/compose/tag-picker";
import { CommentEditNotFound, CommentEditView, CommentEditWaiting } from "./comment-edit-view";

/** The comment pager's square — the window a comment clip's face is cut to (CoverCrop.md). */
const COMMENT_COVER_RATIO = 1;

/** A comment's add control screens to its own cap, never dropping a picture in silence. */
const EDIT_SCALE = {
  ...COMMENT_SCALE,
  pictureCap: { count: COMMENT_ATTACHMENT_CAP, refusal: TOO_MANY_COMMENT },
};

type Editing = EditStand & {
  /**
   * Whether that mark is known: false until the author's own mark is read. An
   * edit re-states the mark, so none is prepared before it is.
   */
  markRead: boolean;
  /** What the author has set of the mark here, which a late read never takes back. */
  switchMoved: boolean;
  reasonMoved: boolean;
  license: License;
  /**
   * Whether the edit record is in the batch: set by the first change to a
   * field it carries and never cleared by typing it back — the guard is the
   * acts batch, never a byte comparison (EditComposeUnchanged.md:3). Only the
   * record's own landing takes it out again (`landedOn`).
   */
  recordStaged: boolean;
};

/** A comment's claims as the tag section drafts them. */
function tagDrafts(
  topics: readonly {
    hashtag: { name: { value?: string | null } };
    relevance: number;
    confidence: number;
  }[],
): readonly TagDraft[] {
  return topics.map((claim) => ({
    name: claim.hashtag.name.value ?? "",
    relevance: claim.relevance,
    confidence: claim.confidence,
  }));
}

/** A comment as the edit holds it: the card's read, and the citations read for the edit. */
type EditedComment = CommentFieldsFragment & { readonly references: readonly ReferenceClaimNode[] };

/** The comment as it arrived, ready to edit — an untouched editor stages nothing (F10). */
function editingOf(comment: EditedComment): Editing {
  const tags = tagDrafts(comment.topics);
  // A claim CoGra cannot type has no L2 id to name it back by, so it is left
  // out of the section — never staged, never read as a removal.
  const references = referenceDrafts(comment.references);
  const fields = {
    draft: comment.content.value ?? "",
    gallery: galleryOf(comment.attachments),
    // The OR is what a READER sees; the switch is the author's own mark and
    // arrives from its own read a moment later (round 4). Starting from the
    // OR would show a moderator's verdict as the author's until it landed,
    // so the switch starts unmarked and the read turns it on.
    sensitive: false,
    sensitiveReason: "",
  };
  return {
    ...fields,
    recordBase: fields,
    loadedTags: tags,
    tags,
    loadedReferences: references,
    references,
    standing: 0,
    markRead: false,
    switchMoved: false,
    reasonMoved: false,
    license: comment.license ?? PUBLIC_DOMAIN,
    recordStaged: false,
  };
}

/** The batch as it went to its signing: whose it is, when, and what it was checked against. */
type PressedEdit = EditActs & {
  readonly account: string | null;
  readonly pressedAt: number;
  readonly expected: Expectation;
  /** Which act each staged write is of, in relay order. */
  readonly acts: readonly BatchAct[];
  /** The edit as it was pressed: what is left of it once a part lands is read off this. */
  readonly stood: Editing;
  /** What the batch's expectation was built from, for the rest's own. */
  readonly recordExpected: ExpectedWrite | null;
  readonly commentGraphId: string;
  readonly graphIds: GraphIds;
};

/** What of the edit landed while the rest did not (CommentEdit.md:227-243). */
type EditPart = {
  /** The acts out since the edit last stood on a settled comment. */
  readonly acts: readonly BatchAct[];
  /** The writes out of an act only some of whose writes are: a withdrawal of several records. */
  readonly split: readonly string[];
  /** What the rest was when the part landed: an edit that differs from it was changed since. */
  readonly intent: string;
  /** Whether the edit stands on the comment as the part landed. */
  readonly settled: boolean;
  /** Whether a part before this one settled. */
  readonly before: boolean;
};

/** What the server said of a part's writes, and the comment read after; `fresh` null where it is gone. */
type SettledPart = {
  readonly kind: "settled";
  /** The writes that never landed after all. */
  readonly over: ReadonlySet<string>;
  readonly fresh: {
    readonly comment: CommentFieldsFragment;
    readonly references: readonly ReferenceClaimNode[];
    readonly mark: CommentSelfMark;
  } | null;
};

/** What a hold's reads found: the part settled, or more of the edit was taken meanwhile. */
type HeldReading = SettledPart | { readonly kind: "taken"; readonly out: readonly string[] };

/**
 * The comment read after its part settled, as the edit stands on it. An edit of
 * it that is signed and not landed, the rest's own record as much as another
 * device's, is served in the place of what landed: the fields then stay those
 * the edit knows to have landed, so its own words are never taken for them.
 */
function freshStand(fresh: NonNullable<SettledPart["fresh"]>, edit: Editing): FreshStand {
  return {
    fields: isPending(fresh.comment)
      ? edit.recordBase
      : {
          // Words the read does not serve are not words taken away.
          draft: fresh.comment.content.value ?? edit.draft,
          gallery: galleryOf(fresh.comment.attachments),
          sensitive: fresh.mark.sensitive,
          sensitiveReason: fresh.mark.reason,
        },
    tags: tagDrafts(fresh.comment.topics),
    references: referenceDrafts(fresh.references),
  };
}

/** The attempt as no edit equals it: the next press reads it and retires it, never asks it again as it was. */
function letGo(attempt: SigningAttempt): SigningAttempt {
  return { ...attempt, intent: `let go: ${attempt.intent}` };
}

/** Whether the edit holds no act at all. */
function stagesNothing(edit: Editing): boolean {
  return (
    !edit.recordStaged &&
    tagChanges(edit.loadedTags, edit.tags).length === 0 &&
    referenceChanges(edit.loadedReferences, edit.references).length === 0
  );
}

/** The gesture an edit is: its record as sent, its tags and its citations, null for a record not staged. */
function editIntent(commentId: string, edit: Editing): string {
  const { draft, gallery, sensitive, sensitiveReason } = edit;
  return intentOf({
    record: edit.recordStaged
      ? { id: commentId, content: draft, attachments: editClaims(gallery), sensitive, sensitiveReason }
      : null,
    tags: tagChanges(edit.loadedTags, edit.tags),
    references: referenceChanges(edit.loadedReferences, edit.references),
  });
}

/** Stamped as the batch goes to its signing, once. */
function pressedNow(batch: Omit<PressedEdit, "pressedAt">): PressedEdit {
  return { ...batch, pressedAt: Date.now() };
}

function writeRuleIn(errors: readonly UserError[]): boolean {
  return errors.some((error) => error.code === "WRITE_RULE_FAILED");
}

/** What stands on the chips while nothing of a press may be said. */
const NOTHING_SAID: Readonly<Record<number, string>> = {};

/**
 * `guard`, sending as `owner` while `theirs` says so or not at all, the replay
 * after a refused token included. What may not go answers `failed`.
 */
function guardHeld(guard: AuthGuard, owner: string | null, tokens: TokenStore, theirs: () => boolean): AuthGuard {
  const owned = owner === null ? guard : guardAs(guard, owner, tokens);
  return { ...owned, run: (send, options) => owned.run(() => sentAsTheirs(theirs, send), options) };
}

type CommentEditorProps = {
  /** The comment as any read serves it — the thread's, or a card's off the thread (`comment-edit-door.tsx`). */
  comment: CommentFieldsFragment;
  /** The comment this one hangs under, or null at the top level — the node it answers. */
  parentId: string | null;
  postId: string;
  /** What the comment is on, for the editor's lede. */
  targetLabel: string;
  /** Back to where the edit was opened — the thread, or a card's host — nothing kept. */
  onLeave: () => void;
  /**
   * In the place of `onLeave` where a part of the edit landed: what the host
   * holds of the comment is older than what stands, so it reads it again. An
   * edit opened over the old copy would sign the old words over the landed ones.
   */
  onLeftPart?: () => void;
  /** The signing was taken: the host it was opened from shows the edit settling. */
  onSigned: () => void;
  /**
   * The comment was removed while the edit stood open (CommentEdit.md:171):
   * the host closes the edit onto the post's page, the comment wearing its
   * mark.
   */
  onRemoved: (removal: Removal) => void;
  /** Test injection: the custody that holds this edit's handshake material. */
  store?: IdentityStore;
  /** Test injection: how often a held edit asks whether the last change landed. */
  settlingPollMs?: number;
  /**
   * The thread's own origin (`CommentsSheet` `from`), carried on the address
   * a restore begun at the key-absent seal returns to.
   */
  threadFrom?: string | null;
  /**
   * The edit opens back from a restore begun at its key-absent seal: it takes
   * the state it held (`edit-restore-hold.ts`), the changes as they were.
   */
  resume?: boolean;
};

/** What a comment's edit holds across a restore: enough to open it again over the thread. */
export type HeldCommentEdit = {
  readonly comment: CommentFieldsFragment;
  readonly parentId: string | null;
  readonly editing: unknown;
  /** What of it landed already, so the edit still holds and asks as it did. */
  readonly part?: unknown;
  /** The signing it had out, so what may have been signed is asked about first. */
  readonly signing?: unknown;
};

/** The signing an edit had out as its restore began (`HeldCommentEdit.signing`). */
type HeldSigning = {
  readonly attempt: SigningAttempt;
  readonly pressed: PressedEdit | null;
  /** Its approval had got no word back. */
  readonly unheard: boolean;
};

/** The query value the thread's address carries to open a held comment edit again. */
export const RESUME_COMMENT_EDIT = "editing";

/**
 * The address a restore begun at a comment edit's key-absent seal returns to
 * (Restore.md:39; CommentEdit.md, its last line; G5c): the post's own page,
 * its thread landed on the comment, the editor opening again over it — the
 * stream holding the clip for a clip at least as tall as it is wide, as every
 * door to the post (`stream-door.ts`).
 */
export function commentEditReturn(postId: string, commentId: string, from: string | null): string {
  const query = [
    `comment=${encodeURIComponent(commentId)}`,
    from === null || from === "" ? null : `from=${encodeURIComponent(from)}`,
    `${RESUME_COMMENT_EDIT}=${encodeURIComponent(commentId)}`,
  ].filter((part) => part !== null);
  return `/posts/${encodeURIComponent(postId)}?${query.join("&")}`;
}

/**
 * An upload that was moving when the page left did not finish under it: it
 * goes up again; a finished one keeps its media (`draft-store.ts` `afterReload`).
 */
function uploadAgain<T extends { readonly upload: AssetUpload }>(asset: T): T;
function uploadAgain<T extends { readonly upload: AssetUpload }>(asset: T | null): T | null;
function uploadAgain<T extends { readonly upload: AssetUpload }>(asset: T | null): T | null {
  if (asset === null) return null;
  const { upload } = asset;
  return upload.kind === "done" && upload.media !== undefined ? asset : { ...asset, upload: { kind: "waiting" } };
}

/** The held edit as it opens again: its unfinished uploads going up again. */
function resumedEditing(editing: Editing): Editing {
  return {
    ...editing,
    gallery: editing.gallery.map((picture) =>
      picture.kind === "kept"
        ? { ...picture, newCover: uploadAgain(picture.newCover) }
        : picture.kind === "added"
          ? { ...picture, asset: uploadAgain(picture.asset) }
          : {
              ...picture,
              asset: uploadAgain(picture.asset),
              newCover: uploadAgain(picture.newCover),
              autoCover: uploadAgain(picture.autoCover),
            },
    ),
  };
}

/**
 * THE EDIT OPENS ON THE WHOLE CITATION SET, OR NOT AT ALL. A comment's card
 * carries its citations as a count (`referenceCount`), so the edit reads the
 * rows by id as it opens (`useReferencesOnOpen`) and holds its fields back
 * until they are in: an edit that opened on fewer citations than stand would
 * offer a set the author never chose, and its batch is reckoned against what
 * it loaded (`referenceChanges`). Until then the edit's own header stands with
 * the house `Loading…` past 200ms (readme §4, *Loading*), and a read with no
 * answer says the house line over `Retry`, as the thread's read does.
 *
 * Rows that come while another account is active are not opened on: they are
 * read again once the edit's own is back. An edit that stands stays.
 */
export function CommentEditor(props: CommentEditorProps) {
  const { comment, onLeave } = props;
  const opener = useTabOpener();
  const active = useActiveAccountId();
  const [stands, setStands] = useState(false);
  const cited = useReferencesOnOpen({
    // A session that ended reads on as the visitor the tab then is.
    open: stands || active === null || active === opener,
    node: { kind: "Comment", id: comment.id },
    count: comment.referenceCount,
  });
  if (!stands && cited.references !== null) setStands(true);
  const late = useWaitedPast(cited.references === null && !cited.failed, SLOW_ANSWER_MS);
  if (cited.references !== null) {
    return <LoadedCommentEditor {...props} comment={{ ...comment, references: cited.references }} />;
  }
  return <CommentEditWaiting late={late} failed={cited.failed} onRetry={cited.retry} onLeave={onLeave} />;
}

function LoadedCommentEditor({
  comment,
  parentId,
  postId,
  targetLabel,
  onLeave: backOut,
  onLeftPart = backOut,
  onSigned,
  onRemoved,
  store = identityStore,
  settlingPollMs = SETTLING_POLL_MS,
  threadFrom = null,
  resume = false,
}: Omit<CommentEditorProps, "comment"> & { comment: EditedComment }) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const signer = useWriteSigner();
  const tokens = useTokenStore();
  // The tab's own account is what a press asks, never whether it stayed active;
  // null once the edit is gone.
  const opener = useTabOpener();
  const opened = useRef<{ readonly owner: string | null } | null>(null);
  /** The press that stands, from its key's read to its signing's end; `waits` while an upload holds it. */
  const standingPress = useRef<{ readonly hold: AccountHold; readonly hearing: PressHearing; waits: boolean } | null>(null);
  useEffect(() => {
    opened.current = { owner: opener };
    return () => {
      opened.current = null;
    };
  }, [opener]);
  useEffect(
    () => () => {
      // One that signs goes on when the edit is gone, and lets go itself.
      if (standingPress.current?.waits === true) standingPress.current.hold.release();
    },
    [],
  );
  const openersTurn = useCallback(
    () => opened.current !== null && tokenStore.activeAccountId() === opened.current.owner,
    [],
  );
  /** Whether the press that stands is still its account's to go on with. */
  const pressStill = () => standingPress.current?.hold.still() === true;
  /** The press that stands may not go on (`pressHearing`). */
  const pressRefused = () => standingPress.current?.hearing.refused();
  /** One sending of the press that stands. */
  const asPressed = <T,>(send: () => Promise<Outcome<T>>, options?: RunOptions) => {
    const asOpener = guardHeld(guard, opener, tokens, pressStill);
    return (standingPress.current?.hearing.watch(asOpener) ?? asOpener).run(send, options);
  };
  /**
   * A read of the press that may take several requests, only the first of them
   * the press's own check: an answer that spanned a change is not used.
   */
  const readAsPressed = async <T,>(read: () => Promise<Outcome<T>>): Promise<Outcome<T>> => {
    const outcome = await asPressed(read);
    if (pressStill()) return outcome;
    pressRefused();
    return failed(new Error("the account changed under the read"));
  };
  // THE HOLD (CommentEdit.md:161-171): the comment as the edit opens on it
  // says whether its last change landed — an unlanded edit, or a comment not
  // landed itself, leaves it PENDING — and a held edit re-reads until it lands.
  // Its read answers nothing where another account was active for any of it.
  const readStanding = async (): ReturnType<typeof fetchEditStanding> => {
    const hold = holdAccount();
    const theirs = () => hold.owner === opener && hold.still();
    try {
      const outcome = await guardHeld(guard, opener, tokens, theirs).run(
        () => fetchEditStanding(client, "comment", comment.id),
        PUBLIC_READ,
      );
      return theirs() ? outcome : failed(new Error("another account is active"));
    } finally {
      hold.release();
    }
  };
  const settling = useSettlingHold({
    initiallyHeld: isPending(comment),
    read: readStanding,
    pollMs: settlingPollMs,
  });
  const account = useActiveAccountId();
  // THE KEY-ABSENT SEAL (CommentEdit.md:147): Sign pressed with the key not
  // on this browser stages and signs nothing.
  const keyOnDevice = useKeyOnDevice(store);
  const [keyAbsent, setKeyAbsent] = useState(false);

  // BACK FROM THE RESTORE BEGUN AT ITS KEY-ABSENT SEAL, the edit stands again
  // with the changes as they were (CommentEdit.md, its last line; G5c): read
  // on the first render, taken once it stands.
  const holdKey = commentEditHoldKey(comment.id);
  const [resumed] = useState(() => (resume ? peekHeldEdit<HeldCommentEdit>(holdKey) : null));
  useEffect(() => {
    if (resumed !== null) takeHeldEdit(holdKey);
  }, [resumed, holdKey]);
  const heldSigning = (resumed?.signing as HeldSigning | null | undefined) ?? null;
  // The batch this edit prepared and that did not answer: what Retry asks
  // again. In memory only — an edit keeps no draft (SigningAfterClose.md:57).
  // One that comes back from the restore is read before anything new is signed,
  // whether or not the edit was changed (`letGo`).
  const attempt = useRef<SigningAttempt | null>(heldSigning === null ? null : letGo(heldSigning.attempt));
  const pressed = useRef<PressedEdit | null>(heldSigning?.pressed ?? null);
  const [editing, setEditing] = useState<Editing>(() =>
    resumed === null ? editingOf(comment) : resumedEditing(resumed.editing as Editing),
  );
  // A PART OF THE EDIT LANDED (CommentEdit.md:227-243). What is out has moved
  // the edit's baseline (`edit-part.ts`), so every count and every prepare is of
  // the rest alone; this holds what is still to settle.
  const [part, setPart] = useState<EditPart | null>(() => (resumed?.part as EditPart | null | undefined) ?? null);
  const partLanded = part !== null;
  const onLeave = partLanded ? onLeftPart : backOut;
  /** The tags the last signing answered as never landed (`commentEdit.tags.refused`). */
  const [refusedTags, setRefusedTags] = useState<readonly string[]>([]);
  const [describing, setDescribing] = useState<string | null>(null);
  const [actsOpen, setActsOpen] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  // Two help doors — the header's "Editing" and the mark sheet's "?" — plus
  // the write rule's own: the state is which topic is open.
  const [help, setHelp] = useState<HelpTopic | null>(null);
  /** The bug notice's `Report a problem`: the one report page, over the edit (ReportProblem.md:3,31). */
  const { openReport, reportLayer } = useReportProblem();
  const [sensitiveOpen, setSensitiveOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState(false);
  const signing = busy || held;
  // From the press itself, over the key's own read, until the press is held,
  // signing or dropped: the header's X is named by it (CommentEdit.md:191).
  const [asking, setAsking] = useState(false);
  const [countChanged, setCountChanged] = useState(false);
  const [fault, setFault] = useState<SealFault | null>(null);
  // The network error's foot: its line in the commit's place, Retry under it
  // (NetworkError.md:3, :13-19; CommentEdit.md:97). Null at rest.
  const [failedLine, setFailedLine] = useState<string | null>(null);
  // THE APPROVAL GOT NO WORD BACK (NetworkError.md:11, :25). The ref is what an
  // answer still under way reads; the state is what the edit draws.
  const [unheard, showUnheard] = useState(heldSigning?.unheard === true);
  const noWord = useRef(heldSigning?.unheard === true);
  const closing = useRef(false);
  // One press at a time, held from the press until its signing is over: `signing`
  // stands only once React has drawn it, after the key's read, and a second press
  // before that would sign a second edit.
  const pressing = useRef(false);
  // The count the footer read at the press, which a held press signs or drops (CommentEdit.md:91).
  const pressedCount = useRef(0);
  // The same comment's edit was prepared somewhere else (CommentEdit.md:183).
  const [elsewhere, setElsewhere] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [tagErrors, setTagErrors] = useState<Readonly<Record<number, string>>>({});
  const [referenceErrors, setReferenceErrors] = useState<Readonly<Record<number, string>>>({});
  const [refusals, setRefusals] = useState<readonly PickRefusal[]>([]);
  /** The account of an edit taken while it was away: the edit ends as signed once it is back. */
  const [ending, setEnding] = useState<{ readonly owner: string | null } | null>(null);
  const given = useRef(false);
  // WHAT A PRESS ANSWERED STANDS UNDER ITS OWN ACCOUNT ALONE, hidden under
  // another one and there again when it returns (SignOutConfirm.md:41). With
  // nobody signed in it is hidden too: who comes next may be another person. At
  // the sign-in screen the opener is null as well, so equality alone would say it.
  const sayable = account !== null && account === opener;
  const hasAnswer =
    failedLine !== null ||
    unheard ||
    fault !== null ||
    refusal !== null ||
    countChanged ||
    refusedTags.length > 0 ||
    Object.keys(tagErrors).length > 0 ||
    Object.keys(referenceErrors).length > 0;
  // THE READER'S RETURN TO THE TAB draws again, and so asks who is active,
  // while something here waits for the opener: the notice of a change can be lost.
  const [returns, setReturns] = useState(0);
  const awaitsOpener = ending !== null || (!sayable && hasAnswer);
  useEffect(() => {
    if (!awaitsOpener) return;
    const cameBack = () => setReturns((times) => times + 1);
    document.addEventListener("visibilitychange", cameBack);
    window.addEventListener("focus", cameBack);
    window.addEventListener("pageshow", cameBack);
    return () => {
      document.removeEventListener("visibilitychange", cameBack);
      window.removeEventListener("focus", cameBack);
      window.removeEventListener("pageshow", cameBack);
    };
  }, [awaitsOpener]);
  // A picture back from the picker for the clip's face, standing in the
  // cover's crop until Next sets it or the back arrow lets it go.
  const [cropping, setCropping] = useState<PickedAsset | null>(null);
  // The slow line speaks of the network, so a hold counts from the crop's
  // close: the time spent framing is the author's own (CommentEdit.md:87).
  const slow = useWaitedPast(busy || (held && cropping === null), SLOW_NETWORK_MS);
  // THE EDIT ADDS THROUGH THE PICKERS (CommentEdit draws `+ Add a tag` and
  // `+ Cite something`): every pick lands in the batch as it is made.
  const [picking, setPicking] = useState<"tags" | "references" | null>(null);
  /**
   * NOTHING OUTSIDE THE FORM CHANGES AN EDIT THAT SIGNS (NetworkError.md:11):
   * what stands open over it closes as its signing starts, and again as its
   * approval gets no word back. The form itself is inert under both.
   */
  const closeWhatIsOpen = () => {
    setPicking(null);
    setCropping(null);
    setDescribing(null);
    setSensitiveOpen(false);
    setActsOpen(false);
    setConfirmingDiscard(false);
  };
  // What a sheet or a crop still says on its way out, or one raised by a
  // picture screened meanwhile, reaches the edit only while it is free.
  const signingOut = busy || unheard;
  /** Sets or lifts the lock; what stood open over the edit gives way to the line. */
  const setUnheard = (next: boolean) => {
    noWord.current = next;
    showUnheard(next);
    if (next) closeWhatIsOpen();
  };
  const started = useRef(new Set<string>());
  // The editor as last committed, for the one decision an await can outlive
  // (`pick`): a ref written after commit, never during render.
  const latest = useRef(editing);
  useEffect(() => {
    latest.current = editing;
  }, [editing]);

  // THE AUTHOR'S OWN MARK IS READ BEFORE ANYTHING IS PREPARED: the edit's record
  // re-states it, so one prepared unread would sign it away. Until the read is
  // in, Sign is inert; a read that brought none is asked again by its Retry, as
  // the edit's own load is. An edit back from the restore brings its mark along.
  const [markFailed, setMarkFailed] = useState(false);
  // The read answered that there is no such comment (copy-voice.md:2010).
  const [missing, setMissing] = useState(false);
  const [markAsk, setMarkAsk] = useState(0);
  const markRead = editing.markRead;
  useEffect(() => {
    if (markRead) return;
    // A session that ended reads on as the visitor the tab then is.
    if (tokenStore.activeAccountId() !== null && !openersTurn()) return;
    let cancelled = false;
    const hold = holdAccount();
    const asOwner = guardHeld(guard, hold.owner, tokens, hold.still);
    void asOwner.run(() => fetchCommentSelfMark(client, comment.id)).then((outcome) => {
      const theirs = hold.still();
      hold.release();
      if (cancelled) return;
      if (!theirs) {
        setMarkAsk((asked) => asked + 1);
        return;
      }
      if (outcome.kind !== "success") {
        setMarkFailed(true);
        return;
      }
      if (outcome.value === null) {
        setMissing(true);
        return;
      }
      const mark = outcome.value;
      // It may have been asked again by a change of account, over a read that failed.
      setMarkFailed(false);
      // The read lands as the switch itself, so arriving marked is not a
      // change the editor offers to sign; what the author set since stands.
      setEditing((current) => ({
        ...current,
        markRead: true,
        recordBase: { ...current.recordBase, sensitive: mark.sensitive, sensitiveReason: mark.reason },
        sensitive: current.switchMoved ? current.sensitive : mark.sensitive,
        sensitiveReason: current.reasonMoved ? current.sensitiveReason : mark.reason,
      }));
    });
    return () => {
      cancelled = true;
    };
    // Asked again as the opener becomes the active account once more.
  }, [client, guard, tokens, comment.id, markRead, markAsk, openersTurn, opener, account]);

  // ---- the bytes the edit takes ---------------------------------------------

  const uploads = useMemo(() => editUploads(editing.gallery), [editing.gallery]);
  // A clip's own bytes are never drawn as a picture: its tile wears its frame
  // 0, minted below, and the preview hook mints only what an <img> can show.
  const local = useMemo(() => {
    const stills = uploads.filter((asset) => kindOf(asset) !== "video");
    return cropping === null ? stills : [...stills, cropping];
  }, [uploads, cropping]);
  const localPreviews = usePreviewUrls(local);
  const clip = bodyClipOf(editing.gallery);
  const addedClip = clip?.kind === "addedClip" ? clip : undefined;
  // THE PICKED CLIP'S TILE WEARS ITS FRAME 0 (ReplyVideo.md:9 — the stored
  // face, the same one the clip's leg uploads as its taken still).
  const clipFace = useObjectUrl(addedClip?.autoCover?.file ?? null);
  const previews = useMemo(
    () => ({
      ...keptPreviews(editing.gallery),
      ...localPreviews,
      ...(addedClip !== undefined && clipFace !== null ? { [addedClip.asset.id]: clipFace } : {}),
    }),
    [editing.gallery, localPreviews, addedClip, clipFace],
  );

  const step = (id: string) => (upload: PickedAsset["upload"]) =>
    setEditing((current) => ({ ...current, gallery: withUpload(current.gallery, id, upload) }));

  /** Where the picked clip's silent frame lands — handed to the leg like `step`. */
  const placeFace = (clipId: string) => (face: CoverAsset | null) =>
    setEditing((current) => ({ ...current, gallery: withAutoCover(current.gallery, clipId, face) }));

  /**
   * The picked clip's leg: its frame 0 first — taken silently, the face a
   * coverless clip stores (the feed-video rulings) — then the clip, at the
   * comment's scale, on the reply composer's own path (`runVideoUpload`). A
   * retry reuses the frame it already took — unless that frame was refused
   * outright, when the clip goes faceless rather than failing on it forever:
   * a taken face is silent, and a failed one counts as none (`effectiveCover`).
   */
  const sendClip = async (asOpener: AuthGuard, asset: PickedAsset, taken: CoverAsset | null) => {
    // A frame that already landed stays landed, and one refused outright is
    // left as it failed — `effectiveCover` reads a failed taken face as none —
    // so only the clip goes again.
    if (
      taken !== null &&
      (taken.upload.kind === "done" || (taken.upload.kind === "failed" && !taken.upload.retryable))
    ) {
      await runVideoUpload(client, asOpener, asset, null, step(asset.id), () => {}, COMMENT_SCALE);
      return;
    }
    // A frame whose upload failed retryably rides the leg again (its own steps
    // reset it); a clip with none yet takes its frame 0 first.
    let face = taken;
    if (face === null) {
      const frame = await captureFrameZero(asset.file).catch(() => null);
      const taking: CoverAsset | null =
        frame === null ? null : { id: newComposeId(), file: frame, frame: 0, upload: { kind: "waiting" } };
      face = taking;
      placeFace(asset.id)(taking);
    }
    await runVideoUpload(
      client,
      asOpener,
      asset,
      face,
      step(asset.id),
      face === null ? () => {} : step(face.id),
      COMMENT_SCALE,
    );
  };

  useEffect(() => {
    if (!openersTurn()) return;
    for (const asset of uploads) {
      if (asset.upload.kind !== "waiting" || started.current.has(asset.id)) continue;
      started.current.add(asset.id);
      // One the account changes under before its bytes leave ends as a failed
      // upload, its Retry sending it as the opener's.
      const hold = holdAccount();
      const asOpener = guardHeld(guard, opener, tokens, hold.still);
      if (kindOf(asset) === "video") {
        const taken = addedClip?.asset.id === asset.id ? addedClip.autoCover : null;
        void sendClip(asOpener, asset, taken).finally(() => hold.release());
        continue;
      }
      // A comment's pictures keep their own shape (no ratio); a clip's face
      // is cut to the comment pager's square.
      const ratio = clip?.newCover?.id === asset.id ? COMMENT_COVER_RATIO : undefined;
      void runUpload(client, asOpener, asset, ratio, step(asset.id)).finally(() => hold.release());
    }
    // `sendClip` and `step` close over nothing that changes but the setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploads, clip, addedClip, client, guard, tokens, openersTurn, opener, account]);

  const pendingUploads = uploadsPending(editing.gallery);
  const failedUploads = uploadsFailed(editing.gallery);
  // A failure drops the held press during render (React, "adjusting some
  // state when a prop changes"): the commit reads its resting label, the ways
  // out answer, nothing signs.
  if (held && failedUploads > 0) setHeld(false);

  // ---- the batch --------------------------------------------------------------

  // THE GUARD IS THE ACTS BATCH, NEVER A BYTE COMPARISON (EditComposeUnchanged.md
  // — the family's rule). The edit record is staged by the first change to a
  // field it carries — the words, the gallery, the face, the mark — and stays
  // staged when the field is typed back; each tag and citation change is its
  // own act, a citation's withdrawal at its counter-records (`withdrawalCost`).
  const changes = tagChanges(editing.loadedTags, editing.tags);
  const referenceChangeList = referenceChanges(editing.loadedReferences, editing.references);
  const recordName = wordsName(editing.draft) ?? "Your comment";
  const rows = editActRows({
    recordStaged: editing.recordStaged,
    recordName,
    loadedTags: editing.loadedTags,
    tags: editing.tags,
    loadedReferences: editing.loadedReferences,
    references: editing.references,
    landed: part?.acts.map(landedRow),
  });
  const count = editActCount(rows);
  const notLanded = refusedTags.filter(
    (name) => editing.tags.some((tag) => tag.name === name) && !editing.loadedTags.some((tag) => tag.name === name),
  );
  // CHANGED WHILE THE PART THAT LANDED IS UNSETTLED (CommentEdit.md:239): the
  // edit holds, since what it would sign is reckoned from a comment that is not
  // as it will stand. An act landed in part holds unchanged too: what is left of
  // it is only known from the comment read again.
  const partHeld =
    part !== null &&
    !part.settled &&
    !busy &&
    !unheard &&
    (part.split.length > 0 || editIntent(comment.id, editing) !== part.intent);
  const reasonProblem = editing.sensitive ? sensitiveReasonProblem(editing.sensitiveReason) : null;

  /**
   * One change of the author's, read off the editor as it stands when React
   * applies it — an upload's step can land between a render and a tap, and a
   * patch built from the render's copy would undo it. `stagesRecord` marks a
   * change to a field the edit record carries.
   */
  const update = (patch: (current: Editing) => Partial<Editing>, stagesRecord = false) =>
    setEditing((current) => ({
      ...current,
      ...patch(current),
      recordStaged: current.recordStaged || stagesRecord,
    }));

  /**
   * Whether the edit as it stands may be signed: the author's own mark read,
   * something staged, and words, gallery and reason within their caps. A comment
   * needs words (the reply's own gate); the reason answers to its cap only
   * while the mark is on, since an unmarked edit's reason is never sent (`sensitiveInput`).
   */
  const signable = () =>
    editing.markRead &&
    count > 0 &&
    editing.draft.trim() !== "" &&
    editBlocked(editing.gallery, editing.draft) === null &&
    reasonProblem === null;
  // WHAT A PRESS TAKES, the one answer read at the press and again as a held one
  // is released: nothing is signed that `Sign the edit` would refuse.
  const pressable = signable() && !partHeld;
  const bytesUp = () => uploadsPending(editing.gallery) === 0 && editClaims(editing.gallery) !== null;

  const end = () => setBusy(false);

  // A step that did not answer with what the edit needed: an answered fault of
  // the whole edit says its own line (NetworkError.md:13-19), anything else is
  // no answer at all (NetworkError.md:3). Neither says anything of an approval
  // that got no word back, whose line stands (NetworkError.md:11).
  const unanswered = (outcome: Outcome<unknown>) => {
    if (!noWord.current) setFailedLine(outcomeFaultLine(outcome) ?? NO_ANSWER_LINE);
  };

  const readWrite = (id: string) => asPressed(() => fetchStagedWrite(client, id, opener ?? undefined));
  const fateOf = async (id: string) => writeFateOf(await readWrite(id));

  /** Whether the press may sign; where its account changed under it, the edit reads that nothing went out. */
  const maySign = () => {
    if (pressStill()) return true;
    pressRefused();
    end();
    if (!noWord.current) setFailedLine(NO_ANSWER_LINE);
    return false;
  };

  /**
   * The signing was taken: the edit settles IN THE THREAD (`CommentEdit` → the
   * thread). The batch is let go of last, so a close that throws still knows it.
   *
   * Under another account nothing moves and nothing is said, and the edit ends so
   * once its own is back (`giveEnding`; SignOutConfirm.md:41).
   */
  const taken = () => {
    end();
    const owner = standingPress.current?.hold.owner ?? null;
    if (tokenStore.activeAccountId() !== owner) {
      setUnheard(false);
      closeWhatIsOpen();
      setEnding({ owner });
      return;
    }
    onSigned();
    attempt.current = null;
  };

  /** Ends the edit as signed where it was taken meanwhile, once; false where its account is still away. */
  const giveEnding = (): boolean => {
    if (ending === null || tokenStore.activeAccountId() !== ending.owner) return false;
    if (given.current) return true;
    given.current = true;
    try {
      onSigned();
      attempt.current = null;
    } catch (cause) {
      // The server took it and the close itself threw: never a free edit (`submit`).
      reportFault("comment edit: closing a signed edit", cause);
      // Out of the effect this may run in.
      void Promise.resolve().then(() => {
        given.current = false;
        setEnding(null);
        setUnheard(true);
      });
    }
    return true;
  };
  const whenBack = useEffectEvent(giveEnding);
  useEffect(() => {
    whenBack();
  }, [ending, account, returns]);

  /**
   * The ways out of an edit already taken: it ends as signed, never asked about
   * nor discarded. Nothing happens under another account; with nobody signed in
   * it only leaves.
   */
  const leaveTaken = () => {
    if (!giveEnding() && tokenStore.activeAccountId() === null) onLeave();
  };

  /**
   * `out` landed and the rest of the batch did not: each act out moves the
   * edit's baseline, and the batch remembered is the rest alone, so no landed
   * write is handed to the signer again and none is prepared for it
   * (CommentEdit.md:233). `spent`: this device let the rest's material go, so
   * the next press retires it instead of asking it again.
   */
  const takeIn = (out: readonly string[], spent: boolean) => {
    const batch = pressed.current;
    const asked = attempt.current;
    if (batch === null || asked === null || out.length === 0) return;
    const isOut = (id: string) => out.includes(id);
    // What is out is nothing this browser has left to sign.
    for (const id of out) void bestEffort("comment edit: letting go of a taken act", () => store.clearHandshake(id));
    const landed = batch.acts.filter((act) => act.writes.every(isOut));
    const split = batch.acts.filter((act) => !landed.includes(act) && act.writes.some(isOut));
    const acts = batch.acts
      .filter((act) => !landed.includes(act))
      .map((act): BatchAct => ({ ...act, writes: act.writes.filter((id) => !isOut(id)) }));
    const stood = landed.reduce<Editing>(landedOn, batch.stood);
    const intent = editIntent(comment.id, stood);
    const writes = acts.flatMap((act) => act.writes);
    const recordLeft = acts.some((act) => act.kind === "record");
    const rest = { node: asked.node, writes, intent };
    attempt.current = writes.length === 0 ? null : spent || split.length > 0 ? letGo(rest) : rest;
    pressed.current = {
      ...batch,
      acts,
      stood,
      record: recordLeft ? batch.record : null,
      expected: editExpectation(
        batch.commentGraphId,
        recordLeft ? batch.recordExpected : null,
        {
          tags: tagChanges(stood.loadedTags, stood.tags),
          references: referenceChanges(stood.loadedReferences, stood.references),
        },
        batch.graphIds,
      ),
    };
    setEditing((current) => landed.reduce<Editing>(landedOn, current));
    setPart((current) => {
      const open = current !== null && !current.settled ? current : null;
      return {
        acts: [...(open?.acts ?? []), ...landed],
        split: [...(open?.split ?? []), ...split.flatMap((act) => act.writes.filter(isOut))],
        intent,
        settled: false,
        before: current !== null && (current.before || current.settled),
      };
    });
  };

  /**
   * Every write of the batch is out. The FIRST version was approved whole and is
   * landing; an edit keeps no draft (SigningAfterClose.md:57), so the edit
   * finishes as taken. The rest of an edit already landed in part closes it only
   * where nothing was changed since: a change stays, and holds for what landed.
   */
  const takenWhole = () => {
    const stood = (pressed.current?.acts ?? []).reduce<Editing>(landedOn, editing);
    if (!partLanded || stagesNothing(stood)) {
      taken();
      return;
    }
    if (!maySign()) return;
    setUnheard(false);
    takeIn(attempt.current?.writes ?? [], false);
    end();
  };

  /**
   * The server took some of a batch this edit asked about (`fates`, in its
   * order): all of it ends the edit as signed, a part of it stays open over the
   * rest (CommentEdit.md:227).
   */
  const readTaken = async (
    remembered: SigningAttempt,
    fates: readonly WriteFate[],
    spent: boolean,
  ): Promise<void> => {
    if (fates.includes("unconfirmed")) {
      // Never closed as signed before the server says it was taken.
      setUnheard(true);
      end();
      return;
    }
    if (fates.includes("unknown")) {
      if (!noWord.current) setFailedLine(NO_ANSWER_LINE);
      end();
      return;
    }
    if (fates.every((fate) => fate === "taken")) {
      takenWhole();
      return;
    }
    if (!maySign()) return;
    setUnheard(false);
    const batch = pressed.current;
    takeIn(remembered.writes.filter((_, place) => fates[place] === "taken"), spent);
    const left = remembered.writes.flatMap((id, place): WriteResult[] => {
      const fate = fates[place];
      if (fate === "taken") return [];
      if (fate === "open") return [{ kind: "rejectedByDevice", id, reason: "never approved" }];
      return [{ kind: "refused", id, errors: [{ code: "STAGED_WRITE_EXPIRED", message: "", field: null }] }];
    });
    await sayLeft(left, batch, remembered.writes, true);
  };

  /**
   * RETRY ASKS THE SAME SIGNING AGAIN (SigningAfterClose.md:27,
   * CommentEdit.md:139): the batch this edit prepared, never a second prepare
   * beside it — the server refuses a second edit while the first is in flight,
   * and a second citation would be summed with the first. True only where the
   * batch is retired, nothing of it able to land, so a fresh prepare may run;
   * otherwise the edit already reads the answer.
   */
  const retired = async (remembered: SigningAttempt, intent: string, expected: Expectation): Promise<boolean> => {
    if (!maySign()) return false;
    const asked = await askAgain(
      {
        signer,
        read: readWrite,
        // An answer to another account gives up nothing: the batch may land yet.
        retire: async (id) => {
          if (pressStill()) await store.clearHandshake(id);
        },
      },
      remembered,
      intent,
      expected,
    );
    if (asked.kind === "unread") {
      end();
      unanswered(asked.outcome);
      return false;
    }
    if (asked.kind === "landing") {
      if (asked.confirmed) {
        // Some of the batch is out; which, a batch of several is asked.
        const fates: readonly WriteFate[] =
          remembered.writes.length === 1 ? ["taken"] : await readFates(fateOf, remembered.writes);
        await readTaken(remembered, fates, false);
      } else {
        // Never closed as signed before the server says it was taken.
        setUnheard(true);
        end();
      }
      return false;
    }
    if (asked.kind === "signed") {
      await settle(asked.results);
      return false;
    }
    // A batch refused whole comes back unread, and a refusal of the re-ask (a
    // key that is not the account's, say) is no word of an approval already
    // out: nothing new is prepared before the server says none of it is.
    const fates = await readFates(fateOf, remembered.writes);
    if (fates.some((fate) => fate === "unconfirmed" || fate === "unknown" || fate === "taken")) {
      await readTaken(remembered, fates, true);
      return false;
    }
    // Nothing of it can land. Where that is because the same comment's edit was
    // prepared somewhere else, a fresh prepare would drop that one in turn
    // (CommentEdit.md:183: "It can't be signed from here").
    setUnheard(false);
    const record = pressed.current?.record ?? null;
    if (record !== null) {
      const listed = await readAsPressed(() => fetchViewerStagedWrites(client, opener ?? undefined));
      if (listed.kind !== "success") {
        end();
        unanswered(listed);
        return false;
      }
      if (editedElsewhere(record, remembered.writes, listed.value)) {
        end();
        setElsewhere(true);
        return false;
      }
    }
    attempt.current = null;
    return true;
  };

  /** The kept pictures' digests, each asked as the press's account or not at all. */
  const readKeptMedia = async (): Promise<Outcome<ReadonlyMap<string, KnownMedia>>> => {
    const known = new Map<string, KnownMedia>();
    for (const id of new Set(keptMediaIds(editing.gallery))) {
      const read = await readAsPressed(() => fetchKnownMedia(client, [id]));
      if (read.kind !== "success") return read;
      for (const [of, media] of read.value) known.set(of, media);
    }
    return success(known);
  };

  /**
   * F10: prepares EVERYTHING before signing anything. The edit record is
   * staged only when a field it carries moved; staged writes nobody signs are
   * collected by the server's own GC.
   */
  const signTheEdit = async () => {
    setBusy(true);
    setHeld(false);
    closeWhatIsOpen();

    // AFTER NO WORD BACK the question is the signed batch's alone, asked as it
    // was pressed: nothing is read or rebuilt from the form first, so no fault
    // of those steps and no change that reached the form meanwhile can keep it
    // from being asked.
    if (noWord.current && attempt.current !== null && pressed.current !== null) {
      if (!(await retired(attempt.current, attempt.current.intent, pressed.current.expected))) return;
      if (!signable() || !bytesUp()) {
        end();
        return;
      }
    }

    // NOT READY IS NO EDIT, NEVER ONE WITHOUT ITS PICTURES (CommentEdit.md:81):
    // the record re-states the whole gallery, so a prepare short of a picture
    // takes that picture away for good. Whatever route came here, none is sent.
    // Nor is one whose mark is not read, for the same reason.
    const attachments = editClaims(editing.gallery);
    if (attachments === null || !editing.markRead) {
      end();
      return;
    }

    const writes: StagedWriteView[] = [];
    const perTag: Record<number, string> = {};
    const perReference: Record<number, string> = {};
    let general: string | null = null;
    let nextFault: SealFault | null = null;
    // An answered fault of the whole edit refuses it whole, never one chip: its
    // line in the fault's slot (NetworkError.md:13-19).
    let notThrough: string | null = null;

    // The L1 ids of the comment, the node it answers, and every cited node
    // the edit touches — read before anything is staged, so the batch is
    // checked against them before its first pre-signature (intent.ts).
    const parentUuid = parentId ?? postId;
    const graphIds = await readAsPressed(() =>
      fetchGraphIds(client, [
        comment.id,
        parentUuid,
        ...referenceChangeList.map((change) => change.reference.targetId),
      ]),
    );
    if (graphIds.kind !== "success") {
      end();
      const dead = unlandedCitation(
        graphIds,
        referenceChangeList.flatMap((change) => (change.kind === "reference" ? [change.reference] : [])),
      );
      if (dead !== null) setFault({ kind: "row", targetId: dead });
      else unanswered(graphIds);
      return;
    }
    const commentGraphId = graphIdOf(graphIds.value, comment.id);
    const sent = {
      id: comment.id,
      content: editing.draft,
      // Re-stated, never omitted: the edit carries the whole state — the
      // gallery for the same reason as the mark.
      attachments,
      sensitive: editing.sensitive,
      sensitiveReason: editing.sensitiveReason,
    };
    // The record's payload is complete state: the bytes uploaded here are
    // held to the digests this device computed, the kept ones to the digests
    // of the asset each names, read back by id (payload-expectation.ts).
    let record: ExpectedWrite | null = null;
    if (editing.recordStaged) {
      const kept = await readKeptMedia();
      if (kept.kind !== "success") {
        end();
        unanswered(kept);
        return;
      }
      const ledger = new Map([...kept.value, ...addedLedger(editing.gallery)]);
      record = commentEdit(
        graphIdOf(graphIds.value, parentUuid),
        commentGraphId,
        contentExpectation(comment.id, sent, "comment", ledger),
      );
    }
    const expected = editExpectation(
      commentGraphId,
      record,
      { tags: changes, references: referenceChangeList },
      graphIds.value,
    );
    const intent = editIntent(comment.id, editing);

    if (attempt.current !== null && !(await retired(attempt.current, intent, expected))) return;

    // THE RECORD IS PREPARED FIRST, and a refused record stops the batch: no
    // tag or citation is staged for an edit the server will not take.
    let recordRefused = false;
    let recordId: string | null = null;
    const citations = new Map<string, ReferenceDraft>();
    const acts: BatchAct[] = [];
    if (editing.recordStaged) {
      const prepared = await asPressed(() => prepareCommentEdit(client, sent));
      if (prepared.kind === "failed") {
        end();
        unanswered(prepared);
        return;
      }
      if (prepared.kind === "refused" && refusedAt(prepared.errors, "id")) {
        // ONE EDIT IN FLIGHT (CommentEdit.md:167-169): a refusal at the
        // comment's id holds the edit where the edit's own read finds the
        // comment or its last edit unlanded — never the bug notice, never
        // Retry, everything chosen kept. A removed comment is the same code's
        // other meaning.
        const read = await readStanding();
        if (read.kind === "failed") pressRefused();
        const reading = readingOf(read);
        if (reading === "settling") {
          end();
          settling.hold();
          return;
        }
        if (reading === "removed" && read.kind === "success" && read.value?.removal) {
          // REMOVED WHILE THE EDIT STOOD OPEN (CommentEdit.md:171): nothing of
          // the edit can be tried again, so it closes onto the post's page,
          // the comment wearing its mark.
          end();
          onRemoved(read.value.removal);
          return;
        }
        if (reading === "unread") {
          end();
          unanswered(read);
          return;
        }
      }
      if (prepared.kind === "refused") {
        recordRefused = true;
        if (writeRuleIn(prepared.errors)) nextFault = { kind: "writeRule" };
        else if (wholeActLine(prepared.errors) !== null) notThrough = notThrough ?? wholeActLine(prepared.errors);
        else general = firstRefusalMessage(prepared.errors, WRITE_REFUSED_LINE);
      } else {
        recordId = prepared.value.writes[0]?.id ?? null;
        acts.push({
          kind: "record",
          writes: prepared.value.writes.map((write) => write.id),
          sent: recordFields(editing),
          before: editing.recordBase,
        });
        writes.push(...prepared.value.writes);
      }
    }

    for (const change of recordRefused ? [] : changes) {
      const prepared = await asPressed(() =>
        prepareTag(client, {
          target: comment.id,
          name: change.tag.name,
          // Withdrawing is a Tag act at (0,0) (hashtag.md §4).
          ...signedValues(change),
        }),
      );
      if (prepared.kind === "failed") {
        end();
        unanswered(prepared);
        return;
      }
      if (prepared.kind === "refused") {
        if (writeRuleIn(prepared.errors)) {
          nextFault = { kind: "writeRule" };
          continue;
        }
        if (wholeActLine(prepared.errors) !== null) {
          notThrough = notThrough ?? wholeActLine(prepared.errors);
          continue;
        }
        // A PRE-STAGING refusal is a field error, never the signing line
        // (F2). An added tag carries it on its own chip; a withdrawal has no
        // chip left to carry it, so it reads on the general line. A refused
        // NAME reads as the picker's own line for it (TagPickerRefused).
        const message = prepared.errors.some(refusesTagName)
          ? tagNameRefusal(change.tag.name)
          : firstRefusalMessage(prepared.errors, WRITE_REFUSED_LINE);
        const index =
          change.kind === "tag" ? editing.tags.findIndex((tag) => tag.name === change.tag.name) : -1;
        if (index >= 0) perTag[index] = message;
        else general = general ?? message;
      } else {
        acts.push({
          kind: "tag",
          writes: prepared.value.map((write) => write.id),
          change,
          was: editing.loadedTags.find((tag) => tag.name === change.tag.name),
        });
        writes.push(...prepared.value);
      }
    }

    // One Reference act per added or re-tuned reference; a removal is a
    // WITHDRAWAL, whose counter-records the server assembles (D11).
    for (const change of recordRefused ? [] : referenceChangeList) {
      const prepared = await asPressed(() =>
        change.kind === "reference"
          ? prepareReference(client, {
              artifact: comment.id,
              target: change.reference.targetId,
              relevance: change.reference.relevance,
              support: change.reference.support,
            })
          : prepareReferenceWithdrawal(client, {
              artifact: comment.id,
              target: change.reference.targetId,
            }),
      );
      if (prepared.kind === "failed") {
        end();
        unanswered(prepared);
        return;
      }
      if (prepared.kind === "refused") {
        if (writeRuleIn(prepared.errors)) {
          nextFault = { kind: "writeRule" };
          continue;
        }
        if (wholeActLine(prepared.errors) !== null) {
          notThrough = notThrough ?? wholeActLine(prepared.errors);
          continue;
        }
        // A cited post that never landed: its row says so, with Remove it
        // (CommentEdit.md; copy-voice, *One staged act refused*).
        // The code is any refused target's, so the target itself says it
        // (`unlanded-citation.ts`).
        if (change.kind === "reference" && refusedAt(prepared.errors, "target")) {
          const dead = await askUnlandedCitation(readGraphIds, [change.reference]);
          if (dead !== null) {
            nextFault = nextFault ?? { kind: "row", targetId: dead };
            continue;
          }
        }
        const message = firstRefusalMessage(prepared.errors, WRITE_REFUSED_LINE);
        const index =
          change.kind === "reference"
            ? editing.references.findIndex((reference) => reference.targetId === change.reference.targetId)
            : -1;
        if (index >= 0) perReference[index] = message;
        else general = general ?? message;
      } else {
        if (change.kind === "reference") {
          for (const write of prepared.value) citations.set(write.id, change.reference);
        }
        acts.push({
          kind: "citation",
          writes: prepared.value.map((write) => write.id),
          change,
          was: editing.loadedReferences.find((reference) => reference.targetId === change.reference.targetId),
        });
        writes.push(...prepared.value);
      }
    }

    if (notThrough !== null && nextFault?.kind !== "writeRule") {
      end();
      setFailedLine(notThrough);
      return;
    }
    if (nextFault !== null) {
      end();
      setFault(nextFault);
      return;
    }
    if (general !== null || Object.keys(perTag).length > 0 || Object.keys(perReference).length > 0) {
      end();
      setTagErrors(perTag);
      setReferenceErrors(perReference);
      setRefusal(general);
      return;
    }
    // THE COUNT THE SIGNING PREPARED IS THE ONE THE FOOT READ, or nothing is
    // signed: the held press drops and the foot says so (CommentEdit.md).
    if (writes.length !== count) {
      end();
      setCountChanged(true);
      return;
    }

    if (!maySign()) return;

    // The batch is remembered BEFORE it is signed, so a press after a signing
    // that did not answer asks this one again (same-signing.ts).
    attempt.current = { node: comment.id, writes: writes.map((write) => write.id), intent };
    pressed.current = pressedNow({
      record: recordId,
      cited: citations,
      expected,
      account: standingPress.current?.hold.owner ?? null,
      acts,
      stood: editing,
      recordExpected: record,
      commentGraphId,
      graphIds: graphIds.value,
    });
    await settle(await signer.sign(writes, expected));
  };

  const readGraphIds = (ids: readonly string[]) => readAsPressed(() => fetchGraphIds(client, ids));

  /** What one signing of the batch answered, read onto the edit. */
  const settle = async (results: readonly WriteResult[]) => {
    if (results.every((result) => result.kind === "done")) {
      takenWhole();
      return;
    }
    // WHAT BECAME OF THE APPROVAL COMES FIRST (NetworkError.md:11): while it
    // may have gone through, no other answer of the batch may free the edit. A
    // signing with no answer whose own read gets none either may have, too.
    const read = new Map<string, WriteFate>();
    const approval = await approvalReading(
      results,
      async (id) => {
        const fate = await fateOf(id);
        read.set(id, fate);
        return fate;
      },
      noWord.current,
    );
    if (approval === "taken") {
      takenWhole();
      return;
    }
    if (approval === "noWordBack" || (approval === "unknown" && (noWord.current || results.some(unheardOf)))) {
      setUnheard(true);
      setBusy(false);
      return;
    }
    // What the signer was answered as another account is not this edit's answer.
    if (!maySign()) return;
    // A lock that stood goes here: the server holds no approval of the batch out.
    setUnheard(false);
    const batch = pressed.current;
    const mine = attempt.current?.writes ?? [];
    const isOut = (result: WriteResult) => result.kind === "done" || read.get(result.id) === "taken";
    const out = results.filter(isOut).map((result) => result.id);
    if (out.length === results.length) {
      takenWhole();
      return;
    }
    takeIn(out, false);
    await sayLeft(results.filter((result) => !isOut(result)), batch, mine, partLanded || out.length > 0);
  };

  /**
   * What the edit reads of the acts that did not go through (`results`, of the
   * signing `mine` that `batch` was). `partOut`: another part of the edit
   * landed, so what is said is said over the rest (CommentEdit.md:227-243).
   */
  const sayLeft = async (
    results: readonly WriteResult[],
    batch: PressedEdit | null,
    mine: readonly string[],
    partOut: boolean,
  ) => {
    if (batch !== null && recordExpired(results, batch.record)) {
      // A read that does not answer proves nothing: the fault below stands.
      const listed = await readAsPressed(() => fetchViewerStagedWrites(client, opener ?? undefined));
      if (batch.record !== null && listed.kind === "success" && editedElsewhere(batch.record, mine, listed.value)) {
        setBusy(false);
        setElsewhere(true);
        return;
      }
    }
    const dead =
      batch === null ? null : await askUnlandedCitation(readGraphIds, refusedCitations(results, batch.cited));
    setBusy(false);
    const record = results.find((result) => result.id === batch?.record);
    const recordRefused =
      record !== undefined &&
      (record.kind === "rejectedByDevice" || (record.kind === "refused" && !writeRuleIn(record.errors)));
    // A refused tag says so under the tags, whatever else the edit reads, and
    // Sign the edit stays (CommentEdit.md:229, :251, :255).
    const tagsOut = refusedTagNames(results, batch?.acts ?? [], partOut);
    setRefusedTags([...tagsOut.values()]);
    if (dead !== null) {
      setFault({ kind: "row", targetId: dead });
      if (partOut && recordRefused && tagsOut.size === 0) setFailedLine(NOT_THROUGH_LINE);
      return;
    }
    const others = results.filter((result) => !tagsOut.has(result.id));
    if (others.length === 0) return;
    // Both the record and a tag refused: the tags' line alone (CommentEdit.md:255).
    if (tagsOut.size > 0 && recordRefused && others.length === 1) return;
    if (partOut && recordRefused && tagsOut.size === 0) {
      // The record refused over a part that landed: the fault over Retry (CommentEdit.md:231).
      const own = sealFaultOfResults([record], []);
      setFailedLine(own.kind === "notThrough" ? own.line : NOT_THROUGH_LINE);
      return;
    }
    // An answered fault of the whole edit: its own line, never the bug notice
    // and never the no-answer line (NetworkError.md:13-19).
    const answered = sealFaultOfResults(others, []);
    if (answered.kind === "notThrough") {
      setFailedLine(answered.line);
      return;
    }
    // So is the server's word that the signing expired (NetworkError.md:5, :63).
    if (answered.kind === "bug" && !partOut && expiredWhole(results)) {
      setFailedLine(NOT_THROUGH_LINE);
      return;
    }
    const refused = others.find((result) => result.kind === "refused");
    if (refused !== undefined && refused.kind === "refused") {
      // A refused act whose target landed is a bug the picking stage should
      // have blocked: the notice in the bug's own words (CommentEdit.md).
      setFault(writeRuleIn(refused.errors) ? { kind: "writeRule" } : { kind: "bug" });
      return;
    }
    // No answer reached the edit: the network error answers, and everything
    // the reader chose stays as it was.
    setFailedLine(NO_ANSWER_LINE);
  };

  /**
   * A STEP OF THE SIGNING THREW, on this device and with no answer to read: the
   * edit ends in its fault with Retry (CommentEdit.md:137, :139,
   * NetworkError.md:7), never in a commit that signs for good. Before a batch is remembered nothing was signed. After,
   * its approval may be out, so the server is asked first: taken closes the edit
   * as signed, and one it cannot rule out reads no word back.
   */
  const brokeOff = async (cause: unknown) => {
    reportFault("comment edit: signing", cause);
    // The lock's own line stands, and its Retry asks again.
    if (noWord.current) {
      end();
      return;
    }
    const remembered = attempt.current;
    if (remembered !== null) {
      const fates = await readFates(fateOf, remembered.writes);
      if (fates.some((fate) => fate === "unconfirmed" || fate === "unknown")) {
        setUnheard(true);
        end();
        return;
      }
      if (fates.includes("taken")) {
        await readTaken(remembered, fates, false);
        return;
      }
    }
    setFailedLine(NOT_THROUGH_LINE);
    end();
  };

  /** The press is over: signed, refused, or let go before it signed. The tab hears last, with no press standing. */
  const endPress = () => {
    const over = standingPress.current;
    standingPress.current = null;
    over?.hold.release();
    over?.hearing.over();
  };

  const submit = async () => {
    if (standingPress.current !== null) standingPress.current.waits = false;
    try {
      await signTheEdit();
    } catch (cause) {
      try {
        await brokeOff(cause);
      } catch (again) {
        // The server took it and the close itself threw: never a free edit.
        reportFault("comment edit: closing a signed edit", again);
        setUnheard(true);
        end();
      }
    } finally {
      endPress();
    }
  };

  /** A held press whose account changed is let go: nothing is released later, and the commit rests again. */
  const letHeldPressGo = () => {
    endPress();
    setHeld(false);
  };
  // LET GO AT THE CHANGE ITSELF. The store tells of a change it reads; one gone
  // and back before this tab was told is in the notice alone (`account-hold.ts`),
  // which the hold's own listener hears first.
  const heard = useEffectEvent(() => {
    if (!pressStill()) letHeldPressGo();
  });
  useEffect(() => {
    if (!held) return;
    const onNotice = () => heard();
    const unsubscribe = tokenStore.subscribe(onNotice);
    window.addEventListener("storage", onNotice);
    return () => {
      unsubscribe();
      window.removeEventListener("storage", onNotice);
    };
  }, [held]);

  // The last upload landing releases a held press into `submit`, which takes
  // it over as `busy` (it clears `held`). A crop standing open holds it too: the
  // face in it is the author's until Next sends it up, and the arrow drops the
  // press (`leaveCrop`).
  useEffect(() => {
    if (!held || cropping !== null || pendingUploads > 0 || failedUploads > 0) return;
    const release = setTimeout(() => {
      if (!pressStill()) {
        letHeldPressGo();
        return;
      }
      const counted = count === pressedCount.current;
      if (counted && pressable) {
        void submit();
        return;
      }
      // The author changed the edit inside the hold, to another count than the
      // one pressed or into a form the commit rests over: nothing is prepared
      // and nothing open closes. Only a moved count has a line of its own.
      setHeld(false);
      if (!counted) setCountChanged(true);
    }, 0);
    return () => clearTimeout(release);
    // `submit` reads the state it is handed this render; the press is the
    // trigger, the upload counts and the crop are what release it, and the
    // count and what a press takes are what it is held to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, cropping, pendingUploads, failedUploads, count, pressable]);

  const press = () => {
    if (ending !== null) {
      giveEnding();
      return;
    }
    if (settling.held || partHeld || elsewhere || signing || pressing.current) return;
    // Retry after no word back asks about the batch as it was signed, whatever
    // the edit has become since.
    if (!noWord.current && !pressable) return;
    const hearing = pressHearing(opener, tokens);
    // Another account's press is not this edit's (SignOutConfirm.md:79).
    if (!openersTurn()) {
      hearing.refused();
      hearing.over();
      return;
    }
    pressedCount.current = count;
    setCountChanged(false);
    setRefusal(null);
    setFailedLine(null);
    setFault(null);
    setTagErrors({});
    setReferenceErrors({});
    setRefusedTags([]);
    // Sign is the confirmation: the count is said on the foot and in the acts
    // sheet, and no dialog asks again (CommentEditActs). With the key not on
    // this browser nothing is staged or signed: the key-absent seal stands,
    // the changes as they were (CommentEdit.md:147).
    pressing.current = true;
    setAsking(true);
    endPress();
    const mine = { hold: holdAccount(), hearing, waits: false };
    standingPress.current = mine;
    void (async () => {
      const keyHere = keyOnDevice !== false && (await store.actorKey()) !== null;
      if (!maySign()) return;
      if (!keyHere) {
        setKeyAbsent(true);
        return;
      }
      if (!noWord.current && !bytesUp()) {
        mine.waits = true;
        setHeld(true);
      } else await submit();
    })().finally(() => {
      if (!mine.waits && standingPress.current === mine) endPress();
      pressing.current = false;
      setAsking(false);
    });
  };

  // THE HOLD AFTER A PART LANDED (CommentEdit.md:239-241). Settled is read from
  // the landed writes themselves, each by its own id: a landed tag or citation
  // moves nothing on the comment that says it landed. The comment is read after,
  // and only what LANDED of it: its author is served every act signed and not
  // landed too, the rest's own among them, approved or not.
  //
  // THE REST IS ASKED AFTER AS WELL, before that read and after it: one taken
  // meanwhile (Resume in another tab) joins the part first, on the baseline that
  // does not hold it yet, so it is never put on the edit twice.
  const readPart = useEffectEvent(async (): Promise<HeldReading | null> => {
    if (part === null) return null;
    const rest = attempt.current?.writes ?? [];
    const hold = holdAccount();
    const theirs = () => hold.owner === opener && hold.still();
    const asOpener = guardHeld(guard, opener, tokens, theirs);
    const stateOf = (id: string) => asOpener.run(() => fetchStagedWrite(client, id, opener ?? undefined));
    const fatesOfRest = () => readFates(async (id) => writeFateOf(await stateOf(id)), rest);
    try {
      const before = await fatesOfRest();
      if (before.includes("unknown") || !theirs()) return null;
      const out = rest.filter((_, place) => before[place] === "taken");
      if (out.length > 0) return { kind: "taken", out };
      const over = new Set<string>();
      for (const id of [...part.acts.flatMap((act) => act.writes), ...part.split]) {
        const read = await stateOf(id);
        const fate = writeFateOf(read);
        if (fate === "expired" || fate === "withdrawn") over.add(id);
        else if (read.kind !== "success" || read.value?.state !== "LANDED") return null;
      }
      const now = await asOpener.run(() => fetchComment(client, comment.id, false), PUBLIC_READ);
      if (now.kind !== "success") return null;
      const references = await asOpener.run(
        () => fetchNodeReferences(client, { kind: "Comment", id: comment.id }, false),
        PUBLIC_READ,
      );
      if (references.kind !== "success") return null;
      const mark = await asOpener.run(() => fetchCommentSelfMark(client, comment.id));
      if (mark.kind !== "success") return null;
      const after = await fatesOfRest();
      if (after.some((fate, place) => fate !== before[place]) || !theirs()) return null;
      if (now.value === null || now.value.removal != null || references.value === null || mark.value === null) {
        return { kind: "settled", over, fresh: null };
      }
      return { kind: "settled", over, fresh: { comment: now.value, references: references.value, mark: mark.value } };
    } finally {
      hold.release();
    }
  });
  /** The edit as it stands on the comment read again; false while a press has it, or more is still to settle. */
  const standOn = useEffectEvent((read: HeldReading): boolean => {
    if (part === null || signing || asking) return false;
    if (read.kind === "taken") {
      takeIn(read.out, false);
      // All of it out, a lock that stood has nothing left to ask about.
      if (attempt.current === null) setUnheard(false);
      return false;
    }
    const { over, fresh } = read;
    const isOver = (act: BatchAct) => act.writes.some((id) => over.has(id));
    setEditing((current) => {
      const back = part.acts.filter(isOver).reduceRight<Editing>(takenBack, current);
      return fresh === null ? back : restOn(back, freshStand(fresh, back));
    });
    const landed = part.acts.some((act) => !isOver(act)) || part.split.some((id) => !over.has(id));
    setPart(
      landed || part.before ? { acts: [], split: [], intent: part.intent, settled: true, before: true } : null,
    );
    // It signs as an ordinary new edit: what the last press's commit read is over.
    setFailedLine(null);
    setFault((current) => (current?.kind === "row" ? current : null));
    return true;
  });
  useEffect(() => {
    if (!partHeld) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const read = await readPart().catch(() => null);
      if (cancelled) return;
      // A read that did not answer says nothing: the hold stands and asks again.
      if (read === null || !standOn(read)) timer = setTimeout(() => void ask(), settlingPollMs);
    };
    void ask();
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [partHeld, settlingPollMs]);

  // THE EDIT KEEPS NO DRAFT, so the way out reads the acts batch — the same
  // count the sign guard reads: an empty batch leaves at once, and a batch
  // holding an act is asked before anything is discarded (DiscardConfirm.md).
  const leave = () => {
    if (ending !== null) {
      leaveTaken();
      return;
    }
    if (asking || signing) return;
    if (unheard) {
      void closeUnheard();
      return;
    }
    if (count === 0) discard();
    else setConfirmingDiscard(true);
  };

  /**
   * THE WAY OUT THAT KEEPS NOTHING (DiscardConfirm.md): what is left of the
   * edit's own signing goes first, as a retire lets it go, so nothing on this
   * browser can sign an edit its author discarded. No press starts meanwhile.
   */
  const discard = () => {
    if (ending !== null) {
      leaveTaken();
      return;
    }
    const kept = attempt.current;
    if (kept === null) {
      onLeave();
      return;
    }
    if (pressing.current) return;
    pressing.current = true;
    void letGoOf(kept, (id) => store.clearHandshake(id)).then(() => {
      attempt.current = null;
      onLeave();
    });
  };

  /**
   * THE WAY OUT AFTER NO WORD BACK: nothing is asked and nothing cancelled. The
   * edit stands as a row on `Didn't sign` in the same words (DidntSign.md:61),
   * its Retry asking the server for this same batch (:63).
   */
  const closeUnheard = async () => {
    if (closing.current) return;
    closing.current = true;
    const batch = pressed.current;
    if (batch !== null && batch.account !== null && attempt.current !== null) {
      const { account: owner, pressedAt, expected } = batch;
      const writeIds = attempt.current.writes;
      await bestEffort("comment edit: keeping the row of an edit with no word back", () =>
        addDidntSignRow(owner, {
          kind: "edit",
          name: recordName,
          cardName: wordsCardName(editing.draft),
          mark: { kind: "comment" },
          pressedAt,
          state: "noWordBack",
          retry: { kind: "staged", writeIds, expectation: expected },
        }),
      );
    }
    onLeave();
  };

  /** What the restore's trip keeps: the edit, what of it landed, and the signing it has out. */
  const holdForTrip = () => {
    const out = attempt.current;
    const signingOut: HeldSigning | null =
      out === null ? null : { attempt: out, pressed: pressed.current, unheard: noWord.current };
    holdEditForRestore(holdKey, { comment, parentId, editing, part, signing: signingOut } satisfies HeldCommentEdit);
  };

  const retryUploads = () => {
    for (const asset of editUploads(editing.gallery)) {
      if (asset.upload.kind !== "failed") continue;
      started.current.delete(asset.id);
      setEditing((current) => ({
        ...current,
        gallery: withUpload(current.gallery, asset.id, { kind: "waiting" }),
      }));
    }
  };

  // `+ Add pictures · N of 4`, or `+ Add pictures or a video` on a body of
  // words alone: screened file by file against the comment's cap and its
  // pictures-or-one-video grammar; what is refused says why under the
  // pictures, never in a dialog (CommentEdit.md). "Words alone" is the edit's
  // own state, so a comment whose pictures this edit removed takes a clip
  // (CommentEditVideo.md:5 — the clip leaving makes "the comment its words").
  const pick = async (files: readonly File[]) => {
    const outcome = await screenPick(
      files,
      { hasVideo: clip !== undefined, count: editing.gallery.length },
      EDIT_SCALE,
    );
    if (outcome.refusals.length > 0) setRefusals((current) => [...current, ...outcome.refusals]);
    const [first] = outcome.accepted;
    if (first === undefined) return;
    if (outcome.kind === "video") {
      // The screening awaits the clip's bytes, so the body may have moved
      // under it — a second pick that landed first. A clip never mixes in and
      // never drops in silence: it is refused in the grammar's own words.
      const now = latest.current.gallery;
      if (now.length > 0) {
        const reason = bodyClipOf(now) !== undefined ? EDIT_SCALE.oneVideo : EDIT_SCALE.mixedBody;
        setRefusals((current) => [...current, { id: newComposeId(), name: first.name, reason, file: first }]);
        return;
      }
      // The clip arrives as the comment's video with its cover row
      // (CommentEdit.md:23), and starts uploading at once (ReplyVideo.md:5).
      const asset: PickedAsset = {
        id: newComposeId(),
        file: first,
        crop: CENTERED,
        altText: "",
        upload: { kind: "waiting" },
        kind: "video",
      };
      update((current) => ({ gallery: withClip(current.gallery, asset) }), true);
      return;
    }
    if (bodyClipOf(latest.current.gallery) !== undefined) {
      const reason = EDIT_SCALE.mixedBody;
      setRefusals((current) => [
        ...current,
        ...outcome.accepted.map((file) => ({ id: newComposeId(), name: file.name, reason, file })),
      ]);
      return;
    }
    const picked = outcome.accepted.map((file) => ({ id: newComposeId(), file }));
    update((current) => ({ gallery: addTo(current.gallery, picked) }), true);
  };

  const describingPicture =
    describing === null ? undefined : editing.gallery.find((picture) => pictureId(picture) === describing);

  /**
   * THE CROP'S ARROW: its picture is let go of, and with it a press held under
   * the crop. Nothing is prepared or signed; the author presses again (jakob
   * 2026-12-24, question 104).
   */
  const leaveCrop = () => {
    setCropping(null);
    setHeld(false);
  };

  // Nothing was prepared or signed: Sign waits for this same read.
  if (missing) return <CommentEditNotFound onLeave={onLeave} />;

  return (
    <>
      <CommentEditView
        targetLabel={targetLabel}
        words={editing.draft}
        gallery={editing.gallery}
        previews={previews}
        license={editing.license}
        tags={editing.tags}
        references={editing.references}
        loadedTags={editing.loadedTags}
        loadedReferences={editing.loadedReferences}
        tagErrors={sayable ? tagErrors : NOTHING_SAID}
        referenceErrors={sayable ? referenceErrors : NOTHING_SAID}
        refusedTags={sayable ? notLanded : []}
        onRemoveRefusedTags={() => {
          if (!signingOut) update((current) => ({ tags: current.tags.filter((tag) => !notLanded.includes(tag.name)) }));
        }}
        partLanded={partLanded}
        standing={editing.standing}
        sensitive={editing.sensitive}
        sensitiveReason={editing.sensitiveReason}
        markRead={editing.markRead}
        markFailed={markFailed}
        onMarkRetry={() => {
          setMarkFailed(false);
          setMarkAsk((asked) => asked + 1);
        }}
        sensitiveOpen={sensitiveOpen}
        acts={rows}
        actsOpen={actsOpen}
        busy={busy}
        locked={unheard}
        held={held}
        asking={asking}
        settling={settling.held || partHeld}
        elsewhere={elsewhere}
        slow={slow}
        countChanged={sayable && countChanged}
        fault={sayable ? fault : null}
        refusals={refusals}
        cropping={
          cropping === null
            ? null
            : {
                src: previews[cropping.id] ?? "",
                crop: cropping.crop,
                onCrop: (crop) => setCropping({ ...cropping, crop }),
                onNext: () => {
                  if (signingOut) return;
                  // The face is set and the cover row is back; its cropped
                  // export starts uploading (CoverCrop.md).
                  if (clip !== undefined) {
                    const face = cropping;
                    const clipId = pictureId(clip);
                    update((current) => ({ gallery: withNewCover(current.gallery, clipId, face) }), true);
                  }
                  setCropping(null);
                },
                onBack: leaveCrop,
              }
        }
        refusal={sayable ? refusal : null}
        failedLine={sayable ? (failedLine ?? (unheard && !signing ? NO_WORD_BACK_LINE : null)) : null}
        onWords={(draft) => update(() => ({ draft }), true)}
        onSensitive={(sensitive) => {
          if (!signingOut) update(() => ({ sensitive, switchMoved: true }), true);
        }}
        onSensitiveReason={(sensitiveReason) => {
          if (!signingOut) update(() => ({ sensitiveReason, reasonMoved: true }), true);
        }}
        onSensitiveOpen={setSensitiveOpen}
        onSensitiveHelp={() => setHelp(HELP_TOPICS.markingAsSensitive)}
        onSigningHelp={() => setHelp(HELP_TOPICS.howSigningWorks)}
        onPick={(files) => void pick(files)}
        onDismissRefusal={(id) => setRefusals((current) => current.filter((one) => one.id !== id))}
        onRemovePicture={(id) => update((current) => ({ gallery: removeFrom(current.gallery, id) }), true)}
        onRetryUploads={retryUploads}
        onRemoveFailed={() =>
          update((current) => {
            let gallery = current.gallery;
            for (const asset of editUploads(gallery)) {
              if (asset.upload.kind === "failed") gallery = removeFrom(gallery, asset.id);
            }
            return { gallery };
          }, true)
        }
        onDescribe={setDescribing}
        onPickCover={(file) =>
          setCropping({
            id: newComposeId(),
            file,
            crop: CENTERED,
            altText: "",
            upload: { kind: "waiting" },
            kind: "picture",
          })
        }
        onRemoveCover={() => {
          if (clip === undefined) return;
          const clipId = pictureId(clip);
          update((current) => ({ gallery: withNewCover(current.gallery, clipId, null) }));
        }}
        // A pair's sheet can stand open over the signing, past the form's own lock.
        onTags={(tags) => {
          if (!signingOut) update(() => ({ tags }));
        }}
        onReferences={(references) => {
          if (!signingOut) update(() => ({ references }));
        }}
        onOpenTagPicker={() => setPicking("tags")}
        onOpenReferencePicker={() => setPicking("references")}
        picker={
          picking === "tags" ? (
            <TagPicker
              tags={editing.tags}
              onTags={(tags) => {
                if (!signingOut) update(() => ({ tags }));
              }}
              onDone={() => setPicking(null)}
              origin="comment"
            />
          ) : picking === "references" ? (
            <ReferencePicker
              references={editing.references}
              onReferences={(references) => {
                if (!signingOut) update(() => ({ references }));
              }}
              onDone={() => setPicking(null)}
              origin="comment"
            />
          ) : null
        }
        onUndoTag={(name) => update((current) => ({ tags: undoTagWithdrawal(current.loadedTags, current.tags, name) }))}
        onUndoReference={(targetId) =>
          update((current) => ({
            references: undoReferenceWithdrawal(current.loadedReferences, current.references, targetId),
          }))
        }
        onActs={setActsOpen}
        onHelp={() => setHelp(HELP_TOPICS.editing)}
        onWriteRuleHelp={() => setHelp(HELP_TOPICS.whySigningWaitsAtEdit)}
        onNotNow={() => setFault(null)}
        keyAbsent={keyAbsent}
        onKeyHelp={() => setHelp(HELP_TOPICS.yourKey)}
        onKeyNotNow={() => setKeyAbsent(false)}
        // THE EDIT WAITS IN MEMORY FOR THE TRIP, never on the device
        // (`edit-restore-hold.ts`), and the restore returns over the thread.
        keyRestoreFrom={commentEditReturn(postId, comment.id, threadFrom)}
        onKeyRestore={holdForTrip}
        // The press itself, every guard of it included.
        onTryAgain={press}
        onReport={openReport}
        onDiscard={() => setConfirmingDiscard(true)}
        onRemoveRefusedCitation={(targetId) => {
          setFault(null);
          update((current) => ({
            references: current.references.filter((reference) => reference.targetId !== targetId),
          }));
        }}
        onSign={press}
        onLeave={leave}
      />
      {/* Discard keeps nothing: the edit's state lives here alone, and leaving
          drops it — the comment stands as it was, or as the part that landed
          left it, which the question then says (CommentEdit.md:257). */}
      <DiscardConfirm
        open={confirmingDiscard}
        subject={partLanded ? "rest" : "edit"}
        onKeepWriting={() => setConfirmingDiscard(false)}
        onDiscard={discard}
        testId="comment-edit-discard-confirm"
      />
      {/* One picture at a time, keyed by id: comments have no in-sheet
          stepping, on the editor as on the composer. */}
      <DescribeSheet
        open={describingPicture !== undefined}
        onClose={() => setDescribing(null)}
        src={
          describing === null
            ? null
            : describingPicture?.kind === "kept" && describingPicture.video
              ? describingPicture.coverUrl
              : describingPicture?.kind === "addedClip"
                ? // The clip's face, never its undecoded bytes: the face it
                  // was given here, or its frame 0.
                  ((describingPicture.newCover !== null ? previews[describingPicture.newCover.id] : undefined) ??
                  previews[describing] ??
                  null)
                : (previews[describing] ?? null)
        }
        crop={null}
        value={describingPicture === undefined ? "" : pictureAltText(describingPicture)}
        onChange={(altText) => {
          const id = describing;
          if (id !== null && !signingOut) update((current) => ({ gallery: withAltText(current.gallery, id, altText) }), true);
        }}
        video={
          describingPicture?.kind === "addedClip" || (describingPicture?.kind === "kept" && describingPicture.video)
        }
        testId="comment-edit-describe-sheet"
      />
      <HelpDialog
        open={help !== null}
        onClose={() => setHelp(null)}
        topic={help ?? HELP_TOPICS.editing}
        testId="comment-edit-help-dialog"
      />
      {reportLayer}
    </>
  );
}
