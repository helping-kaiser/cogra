/* The reply composer with pictures attached (media slice): words first, the
   pictures join them as the squares their author framed in the comment's
   crop (`ReplyCrop`, round 52) — square tiles in MediaThumb, one still
   uploading (the upload starts at the crop's Next). Four is the cap.
   Comments have no pick stage: "+ Add" opens the platform's own picker
   (Android's photo-picker sheet here; the browser's file dialog on the
   ReplyPicturesWeb board), and what it brings back passes the crop first —
   the new pictures only; the ones in the tray keep their framing.

   A PICTURE THAT DIDN'T UPLOAD FAILS THE COMPOSE WAY (jakob 2026-10-05, the
   collected brief's P17 — the 136 round's ruling 2, mirrored onto the reply).
   The tile wears `MediaThumb`'s failed badge, and `One picture didn't
   upload.` stands under the row with `Retry · Remove it`: the file was fine
   and the network wasn't, so the fault offers Retry, as `ReplyVideoFailed`
   does for a clip. `Next` is disabled while the picture is failed — the seal
   can only wait on an upload that is running (`ReplyVideoFailed`'s ruling,
   audit K6.2) — and the line above it is the reason and the two ways on;
   "they upload while you write" goes with the upload it described. The
   `upload` chip draws it at `failed`; `uploading` is the drawing as it
   stands, the second tile's ring running.

   A PICTURE THE SERVER REFUSES KEEPS THE WORDS AND LOSES RETRY (round 52,
   jakob 2026-11-17, decision 8): the `upload` chip's `refused` draws the
   same tile and line, `One picture didn't upload.`, with `Remove it` alone —
   retrying cannot change an answer.

   A PICTURE OVER ITS CAP IS REFUSED AT ITS UPLOAD WITH ITS REASON (jakob
   2026-12-09, drawn as built): a picture is weighed as CoGra encodes it, so
   the `upload` chip's `too-big` draws the same tile with the line saying the
   reason itself, `That picture is too big — a picture can be up to 10 MB.`,
   and `Remove it` alone. */
export const PROPS = { upload: { editor: "enum", options: ["uploading", "failed", "refused", "too-big"], default: "uploading" } };
export const VALS = `runningShown: this.props.upload === "uploading" ? "flex" : "none", failedShown: this.props.upload === "uploading" ? "none" : "flex", errorShown: this.props.upload === "failed" ? "block" : "none", refusedShown: this.props.upload === "refused" ? "block" : "none", tooBigShown: this.props.upload === "too-big" ? "block" : "none", noteShown: this.props.upload === "uploading" ? "block" : "none", nextShown: this.props.upload === "uploading" ? "block" : "none", nextFailedShown: this.props.upload === "uploading" ? "none" : "block"`;

export function Screen() {
  return (
    <>
      <WizardHeader title="Reply" leaveLabel="Leave — the reply is discarded" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16, padding: "8px 24px 24px", overflow: "hidden" }}>
        <QuotedRow
          title="The long way home — @ada"
          snippet="The light does something at the third headland that I have never managed…"
          name="Ada Okonkwo"
          src="comment-camera.jpg"
        />

        <WordsBody rows={REPLY_WORDS_ROWS} cap={REPLY_WORDS_CAP} paragraphs={["The glovebox camera earns its keep. This is the print from 2019 that almost catches it."]} />

        <div style={{ display: "{{runningShown}}", gap: 8, alignItems: "flex-start" }}>
          <MediaThumb src="comment-camera.jpg" alt="A person holding a film camera" size={88} onRemove={() => {}} />
          <MediaThumb src="gallery-market.jpg" alt="" size={88} progress={0.65} />
        </div>
        <div style={{ display: "{{failedShown}}", gap: 8, alignItems: "flex-start" }}>
          <MediaThumb src="comment-camera.jpg" alt="A person holding a film camera" size={88} onRemove={() => {}} />
          <MediaThumb src="gallery-market.jpg" alt="" size={88} failed />
        </div>
        <div style={{ display: "{{errorShown}}" }}>
          <UploadErrorLine onRetry={() => {}} onRemove={() => {}} />
        </div>
        <div style={{ display: "{{refusedShown}}" }}>
          <UploadErrorLine onRemove={() => {}} />
        </div>
        <div style={{ display: "{{tooBigShown}}" }}>
          <UploadErrorLine message="That picture is too big — a picture can be up to 10 MB." onRemove={() => {}} />
        </div>

        <DescribeCounter described={0} total={2} onDescribe={() => {}} />

        <InlineAction size="sm" selfStart>+ Add pictures · 2 of 4</InlineAction>

        <div style={{ flex: 1 }} />

        <div style={{ display: "{{noteShown}}" }}>
          <QuietNote>Words first — pictures can join them, and they upload while you write.</QuietNote>
        </div>
        <div style={{ display: "{{nextShown}}" }}>
          <Button style={{ width: "100%" }}>Next</Button>
        </div>
        <div style={{ display: "{{nextFailedShown}}" }}>
          <Button style={{ width: "100%" }} disabled>
            Next
          </Button>
        </div>
      </div>
    </>
  );
}