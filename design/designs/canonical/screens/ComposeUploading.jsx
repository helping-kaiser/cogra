/* The details step mid-upload (media slice): rings on the thumbnails, one
   failure with its words and ways out, the describe counter — and no Crop or
   Edit links anywhere: the row IS the affordance and opens Show all; the crop
   step is one Back away (jakob 2026-08-31, "none").

   THE `upload` CHIP'S `too-big` (jakob 2026-12-09, drawn as built): a
   picture is weighed as CoGra encodes it, so the picture over its cap is
   refused at its upload. Its thumbnail is marked as a failed one is, and the
   line under the row says the reason itself, `That picture is too big — a
   picture can be up to 10 MB.`, with `Remove it` alone: retrying cannot
   change the answer. `failed` is the drawing as it stands. */
export const PROPS = { upload: { editor: "enum", options: ["failed", "too-big"], default: "failed" } };
export const VALS = `failedShown: this.props.upload === "failed" ? "block" : "none", tooBigShown: this.props.upload === "too-big" ? "block" : "none"`;

export function Screen() {
  return (
    <>
      <WizardHeader title="Details" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 14, padding: "12px 24px 16px", overflow: "hidden" }}>
        <PickedRow
          items={[
            { src: "post-photo.jpg" },
            { src: "gallery-market.jpg", progress: 0.65 },
            { src: "gallery-honey.jpg", failed: true },
          ]}
          caption="3 pictures — the body"
          onManage={() => {}}
        />
        <div style={{ display: "{{failedShown}}" }}>
          <UploadErrorLine onRetry={() => {}} onRemove={() => {}} />
        </div>
        <div style={{ display: "{{tooBigShown}}" }}>
          <UploadErrorLine message="That picture is too big — a picture can be up to 10 MB." onRemove={() => {}} />
        </div>
        <DescribeCounter described={1} total={3} onDescribe={() => {}} />

        <TextField label="Title" corner="Optional" cap={100} value="Sunday at the tide market" />
        <TextField label="Description" corner="Optional" rows={2} cap={500} value="Everything the flats give up in one morning." />

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <FieldLabel>Tags</FieldLabel>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <TopicRemovable topic="tidemarket" onEdit={() => {}} />
          </div>
          <InlineAction size="sm" selfStart>+ Add a tag</InlineAction>
        </div>

        <div style={{ flex: 1 }} />

        <Button style={{ width: "100%" }}>Next</Button>
      </div>
    </>
  );
}
