/* EVERYTHING THAT DID NOT SIGN, IN ONE PLACE (jakob 2026-11-30, 16b + 22:
   "probably one place for all of them no? everything else would be a big load
   of work and not fit for a soon-ish mvp release", confirmed with the final
   read-back: one page, a card at the feed's head as its door, no
   notification in the MVP).

   A SIGNED ACT WHOSE SURFACE WAS CLOSED WHILE IT SIGNED, AND THAT DID NOT GO
   THROUGH, IS A ROW HERE — and nowhere else. Its wait stays where the act
   lands (`SigningAfterClose`: the feed head's `Signing and publishing…`, the
   parent's `Signing comment…`, `Signing…` under an edited card or the
   profile's head, the closed ring around a face); when it fails, the wait
   ends, the place stands as it was, and the act stands on this page, the
   feed's head carrying the door card (`Feed`'s `didntSign`) as long as a row
   is here. A failure while its surface is still open keeps its own line on
   that surface; a press-and-hold keeps its row line (`RowSigning`), the row
   being where the finger is, save a hold on the stream that got no word
   back, which is a row here (jakob 2026-12-04, question 4); a signed act
   that expired keeps its did-not-land card (`ComposeExpired`).

   THE TWIN IS `KeptPicksReview`: its header, its row's anatomy and its
   spacing. A row is the staged row's shape (`StagedReference`): the mark of
   what the act was about (a post's cover, a person's circle, a comment's
   glyph), what it was about on the first line, its kind and its age on the
   second, in the house's ladder (copy-voice, *Ages*), and its own `Retry` in
   the trailing slot, where the review's × stands — the Settings row's
   failed form (`Settings`' Handle row). `Retry` asks the SAME signing again,
   and a fresh one only when nothing of the first try is alive on the server
   (jakob 2026-12-11). The kinds are the retired lines' own nouns: a post, a
   comment, an edit, an opinion, a walk-back, a vouch, a profile change, and
   the kept picks, whose row reads its age alone, its name saying what it is.
   The age counts from the press of the act, so a Retry that fails again
   never moves it (jakob 2026-12-11, C1). A
   removal signs nothing, so it is no row here: its failure after `Close`
   is its card's own line (round 74; blessed, jakob 2026-12-03, question
   20). Nor does closing an application: its failure is the line under its
   row on Invites (`RejectConfirm`'s `closedFailed`; question 25).

   A POST'S ROW OPENS ITS DRAFT, which stays on the device as it always did:
   the row's body is the door, `StagedReference`'s pressable form, and
   `Retry` stays its own control. A reply and an edit keep no draft, so
   `Retry` is their way back, or `Edit` where `Retry` cannot help.

   A POST REFUSED FOR A CITATION OR TAG AFTER ITS SEAL WAS CLOSED (jakob
   2026-12-11, A3, "as rec"): its row reads `A citation or tag was refused.
   Open it to see.` and has no `Retry`, which could not change the answer;
   its body opens the draft at its seal, where the refusal stands as the
   seal draws it (`SealFaultRow`'s line for a citation, `SealFaultBug`'s
   notice for anything else).

   THE KEPT PICKS' FAILED BATCH IS ONE ROW, `4 kept picks`, its `Retry`
   signing the whole batch again; Settings keeps only the resting `4 kept
   picks waiting` row, which is gone while the batch signs.

   A PICTURE THE SERVER REFUSED AFTER ITS SEAL WAS CLOSED (23): the profile
   change's row reads `One picture didn't upload.` and has no `Retry`, which
   could not change the answer. AN UPLOAD THE SERVER STOPPED WITH ITS LIMIT
   AFTER ITS SEAL WAS CLOSED (jakob 2026-12-17, point f, "all as rec"): a
   limit passes, so its row reads `Limit reached for now.` in that place and
   keeps its `Retry`, a post's row as any other act's.

   A PICK THAT DID NOT SIGN BECAUSE ITS DIALOG WAS NEVER ASKED (26): its row
   is an opinion's row like any other, and its `Retry` opens the pad at the
   pick with the dialog over it, where that thing lives: the post's page,
   the profile, the tag's page, the comment in its thread, the doors the
   profile's activity uses (jakob 2026-12-11).

   AN EDIT OR A REPLY THAT `Retry` CANNOT HELP (jakob 2026-12-28, M: "the line
   schould have a button "edit" to let you open it instead of the "retry"
   that just lets you try to resend"): a picture the server refused, a refused
   tag or citation, a count that is no longer the count pressed on. The row
   reads what the open screen would have said, and `Edit` stands in `Retry`'s
   place and shape; it opens the edit or the reply again with its changes kept
   and the refusal standing. The row's body opens nothing.

   AN OPINION, A WALK-BACK OR A VOUCH THAT IS HALF SIGNED CARRIES `Drop it`
   (jakob 2026-12-28, answers 143: "we dont silently drop it but we ask the
   user if they want to retry or drop it"): signed once on this device, its
   approval never sent. `Drop it` stands beside `Retry`, `Retry` keeping the
   row's end; the row leaves and nothing is said. An act whose approval got
   no word back carries `Retry` alone, since it may be taken. `drop-it` draws
   the three rows together; `vouch`, `walk-back` and the opinion row of
   `several` carry the button too.

   THE `rows` CHIP DRAWS THE PAGE'S STATES: `several` kinds at once, newest
   first, the kept picks' batch its oldest row (round 82: it takes the sixth
   place the closed application left, so the sixth row's registered key
   stays drawn); `one` row; the `kept` batch; the refused `picture`; a post
   refused for a `citation-or-tag` (round 87); a row's
   `Retry` waiting (`retrying`, the row's own `Signing…`); a row's `Retry`
   that fails again (`failed-again`, `That didn't sign.` with `Retry`); an
   act closed on with `no-word-back`, its `Retry` asking the server first; a
   `stream-hold`, a hold on the stream that got no word back, its error
   snackbar left unanswered, an opinion's row on the clip's post in the same
   words, its `Retry` asking first; a
   `vouch` left behind a taken approval, its kind `Vouch`; a `walk-back`
   that did not sign, its kind `Walk-back` (round 87); a post whose upload
   the server stopped with its limit after `Close`, `upload-limited` (round
   88); the rows no `Retry` can help, `edit` (round 90); the
   opinion, walk-back and vouch rows whose approval never left, `drop-it`
   (round 90); and
   `empty`, the page once its last row left, `Nothing here yet.` with the back
   arrow its way out.

   REGISTERED under its own `didntSign` prefix: `header`, one `unsigned` row
   per act keyed by its place on the page, newest first, its `mark`, `name`,
   `kind`, `state`, `retry`, `edit` and `drop`, and `empty`. A row's body that opens
   something is a button that adds no name, `StagedReference`'s pressable
   form, so the row's parts keep one path in every state. */
export const NODE = "didntSign";
export const PROPS = {
  rows: { editor: "enum", options: ["several", "one", "kept", "picture", "citation-or-tag", "retrying", "failed-again", "no-word-back", "stream-hold", "vouch", "walk-back", "upload-limited", "edit", "drop-it", "empty"], default: "several" },
};
export const VALS = `severalShown: this.props.rows === "several" ? "flex" : "none", oneShown: this.props.rows === "one" ? "flex" : "none", keptShown: this.props.rows === "kept" ? "flex" : "none", pictureShown: this.props.rows === "picture" ? "flex" : "none", citationOrTagShown: this.props.rows === "citation-or-tag" ? "flex" : "none",retryingShown: this.props.rows === "retrying" ? "flex" : "none", failedAgainShown: this.props.rows === "failed-again" ? "flex" : "none", noWordBackShown: this.props.rows === "no-word-back" ? "flex" : "none", streamHoldShown: this.props.rows === "stream-hold" ? "flex" : "none", vouchShown: this.props.rows === "vouch" ? "flex" : "none", walkBackShown: this.props.rows === "walk-back" ? "flex" : "none", uploadLimitedShown: this.props.rows === "upload-limited" ? "flex" : "none", editShown: this.props.rows === "edit" ? "flex" : "none", dropItShown: this.props.rows === "drop-it" ? "flex" : "none", emptyShown: this.props.rows === "empty" ? "flex" : "none"`;

const DIDNT_SIGN_POST = { kind: "post", name: "Salt maps of the coast road", sub: "Post · now", src: "post-photo.jpg", opens: true };
const DIDNT_SIGN_PROFILE = { kind: "person", name: SOL.displayName, sub: "Profile change · 35m" };
const DIDNT_SIGN_KEPT = { kind: "opinions", name: "4 kept picks", sub: "3h" };
/* A VOUCH BEHIND A TAKEN APPROVAL (jakob 2026-12-03, question 14, "as rec";
   `ApprovePad.md`): the approval was taken, its vouch did not sign, and the
   pad was left, so the vouch stands here, the applicant's handle and
   monogram as their application's row wears them, its `Retry` signing that
   vouch at the approved pick. Its kind is its own, `Vouch` (blessed, jakob
   2026-12-04, question 1 (b): "it is a bit more important (especially for
   the friend you are trying to vouch in)"). */
const DIDNT_SIGN_VOUCH = { kind: "person", name: "@rafa", markName: "rafa", sub: "Vouch · now", dropIt: true };
/* A HOLD ON THE STREAM THAT GOT NO WORD BACK (jakob 2026-12-04, question
   4: "the field in the middle of the stream looks janky anyway so these
   could move into the Didn't sign box"; jakob 2026-12-09: the stream says it
   first in its error snackbar, and the hold stands here once that snackbar
   leaves unanswered): the hold is an opinion on the clip's post, so its row
   is an opinion's, the post's cover and title as a post's row wears them,
   the no-word-back sentence under its kind, its `Retry` asking the server
   first. */
const DIDNT_SIGN_STREAM_HOLD = { kind: "post", name: MIRA_CLIP_POST.title, sub: "Opinion · now", src: "clip-lakeside.jpg", state: { tone: "failure", text: "Can't reach the server — this may or may not have gone through." } };
/* A WALK-BACK THAT DID NOT SIGN (jakob 2026-12-11, C1, "fine"): a row of
   its own kind, `Walk-back`, since its `Retry` signs a walk-back and not an
   opinion. Its mark and name are the target of the opinion it walks back,
   here `SeveranceConfirm`'s post, as an opinion's row wears a post. */
const DIDNT_SIGN_WALK_BACK = { kind: "post", name: ADA_POST.title, sub: "Walk-back · 5m", src: ADA_POST.media[0].src, dropIt: true };
/* THE ROWS NO `Retry` CAN HELP (jakob 2026-12-28, M), one per cause, newest
   first: a reply whose picture the server refused, a post's edit whose count
   changed, and a comment's edit whose tag never landed, named by the edit's
   own first words. Each line is the open screen's own. */
const DIDNT_SIGN_EDIT = [
  { kind: "comment", name: "I have a print from 2019 that almost catches it.", sub: "Comment · 2m", state: { tone: "failure", text: "One picture didn't upload." } },
  { kind: "post", name: "Tide pools after the storm", sub: "Edit · 5m", state: { tone: "failure", text: "The count changed while you were editing — check it, then sign again." } },
  { kind: "comment", name: "The glovebox camera earns its keep. This is the print from 2019 that almost catches it.", sub: "Edit · 12m", state: { tone: "failure", text: "This tag didn't land." } },
].map((row) => ({ ...row, retry: false, edit: true }));
/* THE THREE HALF-SIGNED ROWS (jakob 2026-12-28, answers 143), newest first. */
const DIDNT_SIGN_DROP = [
  DIDNT_SIGN_VOUCH,
  DIDNT_SIGN_WALK_BACK,
  { kind: "person", name: ADA.displayName, sub: "Opinion · 12m", dropIt: true },
];
const DIDNT_SIGN_ROWS = [
  DIDNT_SIGN_POST,
  { kind: "comment", name: "I have a print from 2019 that almost catches it.", sub: "Comment · 2m" },
  { kind: "post", name: "Tide pools after the storm", sub: "Edit · 5m" },
  { kind: "person", name: ADA.displayName, sub: "Opinion · 12m", dropIt: true },
  DIDNT_SIGN_PROFILE,
  DIDNT_SIGN_KEPT,
];

const ROW_TEXT = (role) => ({
  fontSize: `var(--text-${role})`,
  letterSpacing: `var(--text-${role}--letter-spacing)`,
  fontWeight: `var(--text-${role}--font-weight)`,
  lineHeight: `var(--text-${role}--line-height)`,
});

/* The row's state line, under its kind: the row's own wait, `Signing…`, in
   the pending marker's quiet register; or its failure, in the failure voice,
   announced as an alert. */
function DidntSignState({ state }) {
  if (!state) return null;
  const quiet = state.tone === "quiet";
  return (
    <span role={quiet ? "status" : "alert"} style={{ ...ROW_TEXT("body-small"), color: quiet ? "var(--text-secondary)" : "var(--text-failure)" }} data-node="state">
      {state.text}
    </span>
  );
}

function DidntSignRow({ kind, name, markName, sub, src, opens = false, state, retry = true, edit = false, dropIt = false, nodeKey }) {
  const mark =
    kind === "opinions" ? (
      <span
        aria-hidden="true"
        style={{ height: 32, width: 32, flex: "none", display: "grid", placeItems: "center", borderRadius: "var(--radius-small)", background: "var(--surface-container-high)", color: "var(--text-secondary)" }}
        data-node="mark"
      >
        <Icon name="sentiment_neutral" size={18} />
      </span>
    ) : (
      <NodeMark kind={kind} name={markName ?? name} src={src} onCard node="mark" />
    );
  const body = (
    <>
      {mark}
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <span style={{ ...ROW_TEXT("body-medium"), whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} data-node="name">
          {name}
        </span>
        <span style={{ ...ROW_TEXT("body-small"), color: "var(--text-secondary)" }} data-node="kind">
          {sub}
        </span>
        <DidntSignState state={state} />
      </span>
    </>
  );
  return (
    <div
      style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 48, padding: "8px 12px", borderRadius: "var(--radius-small)", background: "var(--surface-container-highest)", boxSizing: "border-box" }}
      data-node="unsigned"
      data-node-key={nodeKey}
    >
      {opens ? (
        <button
          type="button"
          onClick={() => {}}
          className="cg-state cg-focus cg-hit"
          style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, border: 0, background: "none", padding: 0, borderRadius: "var(--radius-small)", color: "inherit", font: "inherit", letterSpacing: "inherit", textAlign: "left", cursor: "pointer" }}
        >
          {body}
        </button>
      ) : (
        body
      )}
      {dropIt && (
        <InlineAction size="sm" onClick={() => {}} node="drop">
          Drop it
        </InlineAction>
      )}
      {retry && (
        <InlineAction size="sm" onClick={() => {}} node="retry">
          Retry
        </InlineAction>
      )}
      {edit && (
        <InlineAction size="sm" onClick={() => {}} node="edit">
          Edit
        </InlineAction>
      )}
    </div>
  );
}

/* One copy of the list per `rows` value, each shown alone; the rows keep
   their keys across the copies (the chip copy of a keyed instance). */
function DidntSignList({ value, hole, rows }) {
  return (
    <div style={{ display: `{{${hole}}}`, flexDirection: "column", gap: 8 }} data-node-chip="rows" data-node-key={value}>
      {rows.map((row, index) => (
        <DidntSignRow key={index} {...row} nodeKey={String(index + 1)} />
      ))}
    </div>
  );
}

export function Screen() {
  return (
    <>
      <PageHeader title="Didn't sign" backHref="#" backLabel="Back" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16, padding: "8px 24px 24px", overflow: "hidden" }}>
        <DidntSignList value="several" hole="severalShown" rows={DIDNT_SIGN_ROWS} />
        <DidntSignList value="one" hole="oneShown" rows={[DIDNT_SIGN_POST]} />
        <DidntSignList value="kept" hole="keptShown" rows={[DIDNT_SIGN_KEPT]} />
        <DidntSignList value="picture" hole="pictureShown" rows={[{ ...DIDNT_SIGN_PROFILE, opens: true, retry: false, state: { tone: "failure", text: "One picture didn't upload." } }]} />
        <DidntSignList value="citation-or-tag" hole="citationOrTagShown" rows={[{ ...DIDNT_SIGN_POST, retry: false, state: { tone: "failure", text: "A citation or tag was refused. Open it to see." } }]} />
        <DidntSignList value="retrying" hole="retryingShown" rows={[{ ...DIDNT_SIGN_POST, retry: false, state: { tone: "quiet", text: "Signing…" } }]} />
        <DidntSignList value="failed-again" hole="failedAgainShown" rows={[{ ...DIDNT_SIGN_POST, state: { tone: "failure", text: "That didn't sign." } }]} />
        <DidntSignList value="no-word-back" hole="noWordBackShown" rows={[{ ...DIDNT_SIGN_POST, state: { tone: "failure", text: "Can't reach the server — this may or may not have gone through." } }]} />
        <DidntSignList value="stream-hold" hole="streamHoldShown" rows={[DIDNT_SIGN_STREAM_HOLD]} />
        <DidntSignList value="vouch" hole="vouchShown" rows={[DIDNT_SIGN_VOUCH]} />
        <DidntSignList value="walk-back" hole="walkBackShown" rows={[DIDNT_SIGN_WALK_BACK]} />
        <DidntSignList value="upload-limited" hole="uploadLimitedShown" rows={[{ ...DIDNT_SIGN_POST, state: { tone: "failure", text: "Limit reached for now." } }]} />
        <DidntSignList value="edit" hole="editShown" rows={DIDNT_SIGN_EDIT} />
        <DidntSignList value="drop-it" hole="dropItShown" rows={DIDNT_SIGN_DROP} />
        <div style={{ display: "{{emptyShown}}", flexDirection: "column" }} data-node-chip="rows" data-node-key="empty">
          <EmptyState title="Nothing here yet." node="empty" />
        </div>
      </div>
    </>
  );
}
