/* EDIT A POST (legacy conversion, lane C): one screen, one batch. Everything
   the edit changes — the words, the tags added and withdrawn, the citations
   — signs together, and `ActsFooter` says how much before the button does it.

   IT IS `EditComposeVideo`'s TEXT-AND-PICTURES TWIN, and `CommentEdit` at post
   scale: same header with its one "?", same fields, same tags and references
   blocks, same locked license, same foot. The picture body arrives as
   `PickedRow` — the whole row opens Show all — because a post being edited is
   a post being composed with its answers already filled in.

   THE BODY EDITS LIKE A COMPOSER'S, because an edit carries complete state:
   the row's manager reorders, recovers the cover, removes, describes and
   crops, and "+ Add pictures · 2 of 10" takes more, through the post's crop
   with its shape row and every picture of the post in its strip (round 53).
   The two together are the whole of what the ruling asked for — the body may end up a different KIND than the
   one that was published, and the manager is where that begins.

   THE LICENSE IS LOCKED, and the lock is a mark rather than an action: a
   licence is published with the post and never changes, so the row shows what
   was declared and says why nothing can be done about it.

   A WITHDRAWAL READS BACK WHERE THE THING STOOD, WITH ITS `Undo` (jakob's
   ruling, the night batch 2026-10-01 — audit K5.3). A tag taken off and a
   citation removed are acts in the batch — the acts sheet counts them — so
   each leaves a `Withdrawn:` line under its block, one per item, and the
   line's `Undo` unstages that withdrawal. Re-picking the same name in a picker
   does the same; it never stages a second, cancelling record.

   A CITATION'S WITHDRAWAL COUNTS ITS REAL RECORDS. It is the severance shape —
   the counter-records that net the bundle to (0, 0), each its own priced act —
   so it adds `ReferenceClaim.withdrawalCost` to the count, possibly more than
   one: the citation drawn withdrawn here was revised past 1 and stages two,
   which is why the foot reads five. Sign is the confirmation (jakob): the
   count is said on the foot and in the acts sheet, and no dialog asks again.

   A STANDING CITATION WHOSE TARGET WAS REMOVED WEARS THE REMOVED-MARK FACE
   (jakob 2026-10-05, the 134 residue's 3a), `KeptPicksReview`'s face and words
   unchanged: the tile empty, `Removed by its author` in the name's place in
   the system's voice. Nothing leaves the graph, so the citation still stands —
   its pair, its row's sheet and its × stay, and the count does not move. The
   `target` chip draws it: `removed` the author's mark, `moderated` the
   platform's, `Removed under the platform's rules`, which wraps to a second
   line and grows the row, never cut (jakob 2026-12-03, question 74 (a)).

   AN EDIT THAT TOOK NEW PICTURES GATES ITS SIGN ON THEIR UPLOAD (jakob
   2026-10-05, the 134 residue's 3b) — the seal's grammar unchanged
   (`ComposeSealUploading`). `UploadStatusLine` stands over the foot and `Sign
   the edit` stays enabled. Pressed, its label swaps in place to `Signing the
   edit…`, the X named `Close` from the press, and signing proceeds the moment the
   bytes land, with no second press. An upload that fails drops the held press:
   the line takes its fault reading — `One picture didn't upload. Signing waits
   for it.` with `Retry` — `Sign the edit` reads itself again, disabled until
   `Retry` re-gates, and the reader presses again. The `upload` chip's
   `uploading` draws the running gate, and the second tile wears the compose
   row's upload ring (jakob 2026-10-05: the edit's row is the compose row).

   THE FIXTURE'S STORY (jakob 2026-10-05, the 136 round's 5a): both pictures
   in the row were added in this edit. A picture the post already carried
   uploads again only when the crop re-framed it or changed the post's shape
   (round 53, jakob 2026-11-17, option C), so the gate counts the new and the
   re-framed ones alone, and `Uploading 1 of 2` is true of this row: the
   first has landed, the second is going up.

   A FAILED UPLOAD MARKS ITS TILE TOO (jakob 2026-10-05, the 136 round's 2).
   The edit's media row is the compose media row, so it fails the compose way
   — the tile wears `MediaThumb`'s badge and `One picture didn't upload.`
   stands under the row with `Retry · Remove it` (`ComposeUploading`) — and,
   in addition, the gate line takes its fault reading and `Sign the edit` is
   disabled. `Remove it` on the failed new picture un-gates Sign: nothing is
   left to upload. The `upload` chip's `failed` draws the three together, the
   second picture the one that failed.

   PAST 5s THE SLOW LINE STANDS UNDER THE COUNT (jakob 2026-10-05, the 136
   round's 1). An edit has no acts card, so `ActsFooter` carries the seals'
   line as its subline, `Still signing — the network is slow right now.`,
   counted from the press and gone when the signing answers, with `Sign the
   edit` reading `Signing the edit…` and the X named `Close`, as on
   `SealSigningSlow`. It holds for every edit's signing, gated or not, and for
   all five edit boards; this chip draws it once. The `signing` chip's `slow`
   draws it; with `upload` at `failed` it draws nothing, because a failed
   upload drops the held press.

   THE AUTHOR'S BACKING RIDES THE EDIT (jakob 2026-10-16, PR-101). `Your
   backing` stands under the License row, as on the seal: one number, where
   the backing stands with the edit, and `Adjust` opens the one-axis pad
   (`EditPad`), whose pick is the edit's own record — 0.00 until moved, so an
   edit nobody adjusts moves the backing by exactly nothing. The pick rides
   the edit's own record, so the foot's count does not move
   (`EditBackingRow`). `EditWords` and `EditComposeVideo` draw the same row.

   THE BODY IS `_shared.jsx`'s `EditComposeBody`, because the acts sheet stands
   on this edit and draws it whole.

   REGISTERED under the `postEdit` prefix (seam 248): the names are
   `EditComposeBody`'s, and each chip-drawn copy keeps its element's path,
   keyed by the chip value that draws it (`chipCopy`). 
   CLOSE WHILE IT SIGNS (round 37, jakob 2026-11-11): the `signing` chip's
   `slow` is the edit past its press, so its header's X is named `Close` and
   it and the arrow close the edit while the edit goes on; the edited card
   carries the wait and the answer (`SigningAfterClose`). */
/* THE `tag` CHIP (round 50, jakob 2026-11-17, his 19): `refused` is the
   server's answer at Sign that `#saltmaps`, picked in this edit, did not
   land — `This tag didn't land.` with `Remove it` under the chips, the chip
   ringed in the error ink, `Sign the edit` standing (`editTagRefusedLine`). */
/* THE `upload` CHIP'S `refused` (round 51 act 2, jakob 2026-11-17, B3): the
   server refused the second picture at its upload — a refusal, not a fault.
   The tile is marked as at `failed`; under the row `One picture didn't
   upload.` with `Remove it` alone; the gate reads the fact alone, no `Signing
   waits for it.` and no `Retry`; `Sign the edit` disabled until `Remove it`
   takes the picture out. */
/* THE `fault` CHIP (round 51, jakob 2026-11-17, impl 348): the signing
   failed while the edit stood open — `unsent`, no answer, `That didn't send.
   Try again.`; `refused`, an answered refusal, `That didn't go through. Try
   again.` — the line in `Sign the edit`'s place with an outlined `Retry`
   under it, the count kept above (`editFault`). It overrides the other
   chips' foot: a failed signing has no gate running and no wait.
   `no-word-back` (jakob 2026-11-30, 18a + 20) is the edit's approval with no
   word back, taken or not: `Can't reach the server — this may or may not have
   gone through.` over the same `Retry`, which asks the server first; the
   edit stays locked as while it signs — the fields do not open, the X is
   named `Close` — and `Close` leaves the edit as a row on `DidntSign`.
   `bug` (round 74, seam 508 and 510) is a refusal of one staged act whose
   target landed: `SealFaultBug`'s notice in the commit's place, `Try again`
   in it, `Report a problem` and `Discard the edit` under it. */
/* THE `last` CHIP (round 77; jakob 2026-11-30, 21: one edit in flight).
   `landed`, the default, is every other state. `settling` is the edit opened
   while the last edit of this post has not landed — `ProfileEdit`'s
   `settling`, mirrored (`EditSettlingLine`): its `Withdrawn:` lines stay
   (jakob 2026-12-04, question 24: the withdrawn lines stay while an edit
   is held; `EditCompose.md`), `Your last change is still settling.` in the place the
   footer's `Nothing to sign yet` takes, `Sign the edit` visible and inert,
   never the bug notice. The same drawing stands for a post that has itself
   never landed since it was signed (round 77; blessed, jakob 2026-12-03,
   question 48). It overrides the other chips' foot. */
/* THE `opened` CHIP (jakob 2026-12-03, question 45): `elsewhere` is the open
   edit the server dropped, unsigned, because the same post's edit was
   prepared in another tab or on another device. `This edit was opened
   somewhere else. It can't be signed from here, but your text stays to
   copy.` stands in the footer's place in the settling line's quiet voice
   (`EditElsewhereLine`, `EditSettlingLine`'s shape), `Sign the edit`
   visible and inert, and the edit stands as it was typed, its withdrawn
   lines kept. It overrides the other chips' foot, `last` included.

   THE `upload` CHIP'S `limited` (jakob 2026-12-16, point 25, in its short form): the picture
   the server refused with its rate limit, past the client's bounded
   re-sends, reads `Limit reached for now.` in
   the fault's place, under the row with `Retry` and `Remove it` and on the
   gate before `Signing waits for it.` with `Retry`, as at `failed`: waiting
   helps where an immediate retry does not. */
/* THE `part` CHIP (jakob 2026-12-28, G): the edit is still open after part of
   it landed and the rest was refused. `content-landed` is the edit's own
   record out, its withdrawals with it, and the tag picked in it refused:
   `This tag didn't land.` under the tags, `Sign the edit` standing.
   `content-refused` is the reverse, the tags and the citation out and the
   edit's own record refused: `That didn't go through. Try again.` over
   `Retry` in the commit's place. In both the footer counts only what is left
   and the `Withdrawn:` line of a withdrawal that landed is gone, nothing being
   left to undo; the acts sheet reads each landed row `Landed` (its own `part`
   chip). The next press signs only the rest. An edit CHANGED after that is
   held as `last` = `settling` draws it.
   `both-refused` (jakob 2026-12-29, answers 147, point 8) is the withdrawals
   out, and the picked tag and the edit's own record both refused: the tag's
   line stands alone, `Sign the edit` stays and no `Retry` appears, the tag
   being the one thing the reader can fix; the footer still counts both.

   THE `tag` CHIP'S `several` (the same answers, point 7): two tags picked in
   this edit refused together, one line for both, `2 tags didn't land.` with
   `Remove them`, and the ring on every refused chip. */
export const NODE = "postEdit";
export const PROPS = {
  target: { editor: "enum", options: ["live", "removed", "moderated"], default: "live" },
  upload: { editor: "enum", options: ["none", "uploading", "failed", "limited", "refused", "recrop-failed"], default: "none" },
  signing: { editor: "enum", options: ["none", "slow"], default: "none" },
  tag: { editor: "enum", options: ["landed", "refused", "several"], default: "landed" },
  fault: { editor: "enum", options: ["none", "unsent", "refused", "no-word-back", "bug"], default: "none" },
  last: { editor: "enum", options: ["landed", "settling"], default: "landed" },
  part: { editor: "enum", options: ["none", "content-landed", "content-refused", "both-refused"], default: "none" },
  opened: { editor: "enum", options: ["here", "elsewhere"], default: "here" },
};
/* THE `upload` CHIP'S `recrop-failed` (round 53 act 2, jakob 2026-11-17,
   B2 = (b)): the first picture, one the post already carries, was re-framed
   in the crop and its new cut-out did not upload — its tile marked, `Retry ·
   Undo` under the row in `Remove it`'s place, `Undo` dropping the re-crop
   alone; the gate's fault reading and the disabled `Sign the edit` as at
   `failed`. */
export const VALS = `liveShown: this.props.target === "live" ? "block" : "none", removedShown: this.props.target === "removed" ? "block" : "none", moderatedShown: this.props.target === "moderated" ? "block" : "none", gateShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : this.props.upload === "uploading" && (this.props.fault === "none" && this.props.part !== "content-refused") ? "block" : "none", rowShown: this.props.upload === "none" ? "block" : "none", rowUploadingShown: this.props.upload === "uploading" ? "block" : "none", rowFailedShown: (this.props.upload === "failed" || this.props.upload === "limited") ? "block" : "none", errorShown: (this.props.upload === "failed" || this.props.upload === "limited") ? "block" : "none", rowRecropShown: this.props.upload === "recrop-failed" ? "block" : "none", gateFailedShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : ((this.props.upload === "failed" || this.props.upload === "limited") || this.props.upload === "recrop-failed") && (this.props.fault === "none" && this.props.part !== "content-refused") ? "block" : "none", footQuietShown: this.props.tag === "several" ? "none" : (this.props.last === "settling" || this.props.opened === "elsewhere" || this.props.part !== "none") ? "none" : this.props.signing === "slow" && this.props.upload !== "failed" && this.props.upload !== "recrop-failed" && this.props.upload !== "refused" && (this.props.fault === "none" && this.props.part !== "content-refused") ? "none" : "flex", footSeveralShown: this.props.tag !== "several" ? "none" : (this.props.last === "settling" || this.props.opened === "elsewhere" || this.props.part !== "none") ? "none" : this.props.signing === "slow" && this.props.upload !== "failed" && this.props.upload !== "recrop-failed" && this.props.upload !== "refused" && (this.props.fault === "none" && this.props.part !== "content-refused") ? "none" : "flex", tagThirdShown: this.props.tag === "several" ? "inline-flex" : "none", footSlowShown: (this.props.last === "settling" || this.props.opened === "elsewhere" || this.props.part !== "none") ? "none" : this.props.signing === "slow" && this.props.upload !== "failed" && this.props.upload !== "recrop-failed" && this.props.upload !== "refused" && (this.props.fault === "none" && this.props.part !== "content-refused") ? "flex" : "none", signRestShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : this.props.signing !== "slow" && this.props.upload !== "failed" && this.props.upload !== "recrop-failed" && this.props.upload !== "refused" && (this.props.fault === "none" && this.props.part !== "content-refused") ? "block" : "none", signBusyShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : this.props.signing === "slow" && this.props.upload !== "failed" && this.props.upload !== "recrop-failed" && this.props.upload !== "refused" && (this.props.fault === "none" && this.props.part !== "content-refused") ? "block" : "none", signFailedShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : ((this.props.upload === "failed" || this.props.upload === "limited") || this.props.upload === "recrop-failed") && (this.props.fault === "none" && this.props.part !== "content-refused") ? "block" : "none", rowRefusedShown: this.props.upload === "refused" ? "block" : "none", gateRefusedShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : this.props.upload === "refused" && (this.props.fault === "none" && this.props.part !== "content-refused") ? "block" : "none", signRefusedShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : this.props.upload === "refused" && (this.props.fault === "none" && this.props.part !== "content-refused") ? "block" : "none", faultUnsentShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : this.props.fault === "unsent" ? "flex" : "none", faultRefusedShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : (this.props.fault === "refused" || this.props.part === "content-refused") ? "flex" : "none", faultNoWordBackShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : this.props.fault === "no-word-back" ? "flex" : "none", faultBugShown: (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : this.props.fault === "bug" ? "flex" : "none", tagRing: this.props.tag !== "landed" || this.props.part === "content-landed" || this.props.part === "both-refused" ? "1px solid var(--error)" : "none", tagRefusedShown: this.props.part === "content-landed" || this.props.part === "both-refused" ? "block" : (this.props.last === "settling" || this.props.opened === "elsewhere") ? "none" : this.props.tag === "refused" ? "block" : "none", tagSeveralShown: (this.props.last === "settling" || this.props.opened === "elsewhere") || this.props.part !== "none" || this.props.tag !== "several" ? "none" : "block", withdrawnShown: this.props.part !== "none" ? "none" : "block", footBothShown: (this.props.last === "settling" || this.props.opened === "elsewhere") || this.props.part !== "both-refused" ? "none" : "flex", footPartShown: (this.props.last === "settling" || this.props.opened === "elsewhere") || this.props.part === "none" || this.props.part === "both-refused" ? "none" : "flex", settlingShown: this.props.last === "settling" && this.props.opened !== "elsewhere" ? "flex" : "none", elsewhereShown: this.props.opened === "elsewhere" ? "flex" : "none", signSettlingShown: this.props.last === "settling" && this.props.opened !== "elsewhere" ? "block" : "none", signElsewhereShown: this.props.opened === "elsewhere" ? "block" : "none", editGateFaultMessage: this.props.upload === "limited" ? "Limit reached for now." : "One picture didn't upload.", editRowFaultMessage: this.props.upload === "limited" ? "Limit reached for now." : "One picture didn't upload."`;

export function Screen() {
  return <EditComposeBody holes />;
}
