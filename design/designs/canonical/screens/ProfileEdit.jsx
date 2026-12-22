/* Edit profile — the task flow off one's own header (profile round, item 23).
   Back arrow, no bar (a task flow, Q37). The picture keeps its own row here —
   the same crop-and-seal flow the header badge reaches (jakob 2026-09-01: the
   avatar is the frequent standalone change; the rare name/bio/website edits
   live here). Save sits at the bottom (the wizard ruling) and leads to the
   change's seal: every profile change is a signed act. The handle is
   deliberately absent — it is L2 account state and changes in Settings.
   It reads as a wizard stage, not a task page (jakob 2026-10-01): it leads
   to a seal, so `Save` keeps its pinned foot under the two-placement law. */
/* REGISTERED under the `profileEdit` prefix (round 48, seam 323-11 and 323-6), the credential forms' grammar: `header`, the picture's door `picture`, the fields `name`, `bio` and `website` (one-word names, so the sidecar's quoted strings never spell a node), and the commit `save`. Names only: not a pixel moves. */
/* THE `state` CHIP (round 50, jakob 2026-11-17, his 8, 9, 12 and 13). Each
   value is one moment of the same edit; the registered nodes stand once and
   only their look follows the chip, so no path changes its key.
   - `rest`, THE DEFAULT, is the edit as it opens: nothing is staged yet, so
     Save stays visible and inert and `Nothing to sign yet` stands on it —
     `EditComposeUnchanged`'s guard, the staged change and never a byte
     comparison. Sol has no picture, so the row is the monogram and
     `Change picture` alone.
   - `picture` is the same opening for a reader whose picture stands: the
     two buttons stand side by side, never one above the other (jakob
     2026-11-17). `Change picture` and `Remove picture` measure 133 + 8 + 135
     against the 262 the row leaves beside the 64px picture, so wherever two
     stand both take the short forms, `Change` · `Remove`, their spoken
     names still `Change picture` / `Remove picture`; a lone button keeps
     `Change picture`.
   - `changed` is the edit with a change staged: the line goes and Save
     answers.
   - `removed` is `Remove picture` pressed: the removal is staged, the
     monogram returns at once, and Save signs it with the rest under the one
     seal. Nothing is signed before the seal. `Undo` stands where `Remove`
     stood, in its style, and unstages the removal (jakob 2026-11-17, C2).
   - `upload-failed` is a new picture back from the crop whose upload failed
     (`Remove picture` hidden while a new picture is staged, C3). With a new
     picture staged the row reads `Change` · `Undo`, and `Undo`, spoken
     `Undo`, brings back what stood before the pick (jakob 2026-12-21, point
     42); the three upload states draw it so.
     `One picture didn't upload.` with `Retry` under the picture's row
     (`ComposeUploading`'s line without its `Remove it`: `Undo` in the row
     is the one way back, jakob 2026-12-21, F4), and Save still answers —
     the seal is where signing waits for it (`ReplySealUploadFailed`).
   - `picked` is a new picture back from the crop whose upload runs or has
     landed: the row reads `Change` · `Undo`, no line under it, and Save
     answers (jakob 2026-12-21, F4).
   - `upload-refused` is that upload answered no by the server (round 51,
     jakob 2026-11-17, impl 348-3): a refusal, not a fault, so the line keeps
     the line alone — `One picture didn't upload.`, never `Retry`, `Undo` in
     the row the one way back (F4) — and Save still answers, as at
     `upload-failed`. The line is a drawn copy beside the named one and
     carries no name, so no path moves.
   - `refused` is the write rule refusing the change's preparation at Save
     (Save asks the server, jakob 2026-12-10): the line
     `Signing limit reached for now.` (jakob 2026-12-11) stands on Save in the
     row's quiet register
     (`RowWriteRule`), its "?" opening `Why signing waits`, and Save dims —
     nobody is sent to the seal.
   - `name-reserved` is the change refused because the display name typed is
     one of CoGra's reserved names (round 66; jakob 2026-11-23, the list and
     the line blessed; copy-voice, *Reserved names*): Sol typed `CoGra`, and
     the Display name field reads `That name isn't available.` in M3's error
     state, the house field refusal as Join draws `That handle is taken.`
     (`JoinErrors`). The refusal comes at Save, and Save dims and does not
     answer until the field is edited, any edit (jakob 2026-12-10,
     2026-12-11); the name stays
     typed. The errored field is a
     drawn copy beside the named one and carries no name, as `upload-refused`'s
     line is, so no path moves.
   - `name-empty` is Save pressed with the Display name field empty (jakob
     2026-12-22: a display name is required, and the field carries no
     corner): the field reads `A display name can't be empty.` in M3's error
     state, nothing is signed and the seal never opens. Save does not dim,
     and the line goes at the next edit of the field. The errored field is
     a drawn copy beside the named one and carries no name, as
     `name-reserved`'s is, so no path moves.
   - `settling` is the edit opened while the last profile or picture change
     has not landed (jakob 2026-11-30, 21: one change in flight at a time):
     Save stays visible and inert and `Your last change is still settling.`
     stands in the place `Nothing to sign yet` and `Signing limit reached
     for now.` take, in the same quiet register, announced as a status — never
     the bug notice. Named `settling` and its `line`.

   THE `state` CHIP'S `upload-limited` (jakob 2026-12-16, point 25, in its short form): the
   new picture's upload refused by the rate limit, past the client's bounded
   re-sends, reads `Limit reached for now.` in
   the fault's place, `Retry` staying, as at
   `upload-failed`: waiting helps where an immediate retry does not. */
export const NODE = "profileEdit";
export const PROPS = { state: { editor: "enum", options: ["rest", "picture", "changed", "removed", "picked", "upload-failed", "upload-limited", "upload-refused", "refused", "name-reserved", "name-empty", "settling"], default: "rest" } };
export const VALS = `nameShown: this.props.state === "name-reserved" || this.props.state === "name-empty" ? "none" : "contents", nameReservedShown: this.props.state === "name-reserved" ? "contents" : "none", nameEmptyShown: this.props.state === "name-empty" ? "contents" : "none", monoShown: this.props.state === "picture" || this.props.state === "picked" || (this.props.state === "upload-failed" || this.props.state === "upload-limited") || this.props.state === "upload-refused" ? "none" : "flex", photoShown: this.props.state === "picture" || this.props.state === "picked" || (this.props.state === "upload-failed" || this.props.state === "upload-limited") || this.props.state === "upload-refused" ? "flex" : "none", uploadRefusedShown: this.props.state === "upload-refused" ? "block" : "none", removeShown: this.props.state === "picture" ? "inline-flex" : "none", undoShown: this.props.state === "removed" || this.props.state === "picked" || this.props.state === "upload-failed" || this.props.state === "upload-limited" || this.props.state === "upload-refused" ? "inline-flex" : "none", undoName: this.props.state === "removed" ? "Undo removing the picture" : "Undo", changeLabel: this.props.state === "picture" || this.props.state === "removed" || this.props.state === "picked" || this.props.state === "upload-failed" || this.props.state === "upload-limited" || this.props.state === "upload-refused" ? "Change" : "Change picture", uploadFailedShown: (this.props.state === "upload-failed" || this.props.state === "upload-limited") ? "block" : "none", nothingShown: this.props.state === "rest" || this.props.state === "picture" ? "flex" : "none", refusedShown: this.props.state === "refused" ? "flex" : "none", settlingShown: this.props.state === "settling" ? "flex" : "none", saveOpacity: this.props.state === "rest" || this.props.state === "picture" || this.props.state === "refused" || this.props.state === "name-reserved" || this.props.state === "settling" ? "var(--state-disabled)" : "1", saveCursor: this.props.state === "rest" || this.props.state === "picture" || this.props.state === "refused" || this.props.state === "name-reserved" || this.props.state === "settling" ? "default" : "pointer", uploadFaultMessage: this.props.state === "upload-limited" ? "Limit reached for now." : "One picture didn't upload."`;

const QUIET_LINE = {
  margin: 0,
  fontSize: "var(--text-label-small)",
  lineHeight: "var(--text-label-small--line-height)",
  fontWeight: "var(--text-label-small--font-weight)",
  letterSpacing: "var(--text-label-small--letter-spacing)",
  color: "var(--text-secondary)",
};

export function Screen() {
  return (
    <>
      <PageHeader title="Edit profile" backHref="#" backLabel="Back" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16, padding: "8px 24px 24px", overflow: "hidden" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <span style={{ display: "{{monoShown}}", flex: "none" }}>
              <MonogramAvatar name="Sol Ferreira" size={64} />
            </span>
            <span style={{ display: "{{photoShown}}", flex: "none" }}>
              <MonogramAvatar name="Sol Ferreira" size={64} src="comment-camera.jpg" />
            </span>
            <div style={{ display: "flex", flexWrap: "nowrap", gap: 8 }}>
              <Button variant="outline" size="sm" ariaLabel="Change picture" node="picture">{"{{changeLabel}}"}</Button>
              <Button variant="outline" size="sm" ariaLabel="Remove picture" style={{ display: "{{removeShown}}" }} node="remove">Remove</Button>
              <Button variant="outline" size="sm" ariaLabel="{{undoName}}" style={{ display: "{{undoShown}}" }} node="undo">Undo</Button>
            </div>
          </div>
          <div style={{ display: "{{uploadFailedShown}}" }}>
            <UploadErrorLine message="{{uploadFaultMessage}}" onRetry={() => {}} removable={false} node="uploadError" />
          </div>
          <div style={{ display: "{{uploadRefusedShown}}" }}>
            <UploadErrorLine removable={false} />
          </div>
        </div>
        <div style={{ display: "{{nameShown}}" }}>
          <TextField node="name" label="Display name" kind="name" cap={50} value="Sol Ferreira" />
        </div>
        <div style={{ display: "{{nameReservedShown}}" }}>
          <TextField id="name-reserved" label="Display name" kind="name" cap={50} value="CoGra" error={"That name isn't available."} />
        </div>
        <div style={{ display: "{{nameEmptyShown}}" }}>
          <TextField id="name-empty" label="Display name" kind="name" cap={50} value="" error={"A display name can't be empty."} />
        </div>
        <TextField node="bio" label="Bio" corner="Optional" rows={3} cap={500} value="Field notes from the flats. Salt, paper, and whatever the wind allows." />
        <TextField node="website" label="Website" corner="Optional" kind="url" autoComplete="url" enterKeyHint="go" cap={2048} value="solferreira.art" />
        <div style={{ flex: 1 }} />
        <div style={{ display: "{{nothingShown}}", flexDirection: "column" }}>
          <ActsFooter count={0} node="acts" />
        </div>
        <div role="status" style={{ display: "{{refusedShown}}", alignItems: "center", justifyContent: "center", gap: 4 }} data-node="refused">
          <p style={QUIET_LINE} data-node="line">Signing limit reached for now.</p>
          <HelpDot ariaLabel="Why signing waits" onOpen={() => {}} node="help" />
        </div>
        <div role="status" style={{ display: "{{settlingShown}}", alignItems: "center", justifyContent: "center" }} data-node="settling">
          <p style={QUIET_LINE} data-node="line">Your last change is still settling.</p>
        </div>
        <Button style={{ width: "100%", opacity: "{{saveOpacity}}", cursor: "{{saveCursor}}" }} node="save">Save</Button>
      </div>
    </>
  );
}
