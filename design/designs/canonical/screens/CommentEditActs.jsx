/* Edit comment · the acts (comment-media round, 2026-08-31): the footer's
   "You're signing 5 things" opened — an M3 modal bottom sheet, the EditActs
   pattern at comment scale, rendered with ActsCard (the sheet title carries
   the count and the `?` — `How signing works`, as on `EditActs` — so the
   card carries the rows alone; jakob 2026-11-12, question 12). The sheet
   is the peek-from-a-composer pattern; ceremony screens keep the inline
   ActsCard — two patterns, one component.

   THE EDIT BENEATH IS THE EDIT — `CommentEditBody`, the same body
   `CommentEdit` draws. What a sheet covers is inert, not shortened.

   THE KINDS ARE THE COMPLETE SET, COUNTED IN RECORDS (backlog 126, jakob
   2026-10-02: the post edit's package "same semantics at comment scale").
   `EditActs` names the set — `Edit`, `Tags added`, `Tags withdrawn`, `Tags
   revised`, `Citations added`, `Citations revised`, `Citations withdrawn` —
   a row per kind in the batch; a video edit's new face rides the `Edit` row
   (seam 248), as does a picture added, removed or re-framed in the
   comment's square crop (round 53). A tag withdrawal is one
   record; a citation's withdrawal is `ReferenceClaim.withdrawalCost`
   records, and the one withdrawn here was revised past 1, so its row reads
   `2`, heard as `2 things`. The title, the footer and the rows add up to the
   same five, and Sign is the confirmation: no dialog asks again. */

/* REGISTERED under the `commentEdit` prefix (round 48, seam 323-6; backlog 220),
   the edit's own names beneath, the sheet `actsSheet` as the edit's other
   sheets are named (`pairSheet`, `pickedSheet`): its `title`, the `help`, the
   card `acts` (`ActsCard`'s `actRow` keyed by place, as `keptPicksSeal.acts`),
   and `done`. Names only: not a pixel moves. */
/* THE `part` CHIP (jakob 2026-12-28, G): `landed` is the sheet after part of
   the edit landed and the tag picked in it was refused. Each landed row reads
   `Landed` in its count's slot, as on the seal's card (`NetworkError`), and
   the title counts only the rest. A drawn copy, carrying no name. */
export const NODE = "commentEdit";
export const PROPS = { part: { editor: "enum", options: ["none", "landed"], default: "none" } };
export const VALS = `wholeShown: this.props.part === "landed" ? "none" : "flex", partShown: this.props.part === "landed" ? "flex" : "none", tagRing: this.props.part === "landed" ? "1px solid var(--error)" : "none", tagRefusedShown: this.props.part === "landed" ? "block" : "none", withdrawnShown: this.props.part === "landed" ? "none" : "block", tagSecondShown: this.props.part === "landed" ? "inline-flex" : "none", sheetTitle: this.props.part === "landed" ? "1 thing, signed" : "5 things, signed together"`;
export function Screen() {
  return (
    <>
      <CommentEditBody tagHoles />

      <BottomSheet open ariaLabel="What the edit signs" node="actsSheet">
        <SheetTitle trailing={<HelpDot ariaLabel="How signing works" onOpen={() => {}} node="help" />} node="title">{"{{sheetTitle}}"}</SheetTitle>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "0 24px 16px" }}>
          <div style={{ display: "{{wholeShown}}", flexDirection: "column" }}>
            <ActsCard
              node="acts"
              rows={[
                { label: "Edit", value: "The glovebox camera earns its keep. This is the print…", count: "1", countNoun: "edit" },
                { label: "Tags added", value: "#glovebox", count: "1", countNoun: "tag" },
                { label: "Tags withdrawn", value: "#coastroad", count: "1", countNoun: "tag" },
                { label: "Citations withdrawn", value: "Tide tables and the third headland — @juno", count: "2", countNoun: "thing" },
              ]}
            />
          </div>
          <div style={{ display: "{{partShown}}", flexDirection: "column" }}>
            <ActsCard
              rows={[
                { label: "Edit", value: "The glovebox camera earns its keep. This is the print…", ...LANDED },
                { label: "Tags added", value: "#saltmaps", count: "1", countNoun: "tag" },
                { label: "Tags withdrawn", value: "#coastroad", ...LANDED },
                { label: "Citations withdrawn", value: "Tide tables and the third headland — @juno", ...LANDED },
              ]}
            />
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button variant="text" node="done">Done</Button>
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
