/* EDIT A POST · THE ACTIONS (legacy conversion, lane C): the footer's "This
   signing 5 things" opened. An M3 modal bottom sheet, the count in its
   title and the acts themselves in `ActsCard` — the same pattern
   `CommentEditActs` draws at comment scale, from the same two components.

   THE EDIT BENEATH IS THE EDIT — `EditComposeBody`, the same body
   `EditCompose` draws. What a sheet covers is inert, not shortened.

   THE KINDS ARE THE COMPLETE SET (jakob's ruling, the night batch 2026-10-01
   — audit K5.3). An edit stages more than its words and tags, and every kind
   it stages is a row here, counted in the records it signs:
   · `Edit` — the post's new content state, one record. The author's
     backing pick rides it (jakob 2026-10-16, PR-101): every edit's record
     carries one number, 0.00 until the backing row's pad moves it, so the
     pick is no row and no count of its own.
   · `Tags added` · `Tags withdrawn` · `Tags revised` — one record per tag:
     a tag is newest-wins, so its new pair is one record, and a tag
     withdrawal is ONE record — one fresh 0,0 layer, newest-wins; the drawing
     counts 1 act (jakob 2026-10-02, pads 6).
   · `Citations added` · `Citations revised` — one record per citation: a
     revision is the one additive record `RefPairEdit` stages.
   · `Citations withdrawn` — `ReferenceClaim.withdrawalCost` records per
     citation, possibly more than one.
   A video edit's new face is no row: it rides the `Edit` record (the
   contract's `coverMediaId`; seam 248), staging it when nothing else has
   and adding nothing when it is already staged. A picture added, removed or
   re-framed in the post's crop (round 53) is the same: the post's new
   content state, the `Edit` record, no row of its own. A row is drawn only when its kind is in the batch; this edit's batch holds
   four of them.

   A ROW'S COUNT IS THE RECORDS IT SIGNS, NEVER "1 PER REMOVAL" (jakob,
   verbatim in the audit record: a bundled connection with a magnitude over 1
   on any dimension needs MULTIPLE counter-acts, and the seal's act count
   reflects the real counter-record count). The citation withdrawn here was
   revised upward past 1, so its one name reads `2` and is heard as `2 things`;
   the title, the footer and the rows all add up to the same five.

   THE TITLE CARRIES THE `?` (jakob 2026-11-12, question 12: "signing in
   itself is a new concept for them"): `How signing works`, the seals' dialog,
   trailing the sheet title as `ComposeLicense`'s `?` trails its own. The
   all-or-nothing lives in that dialog, so the card carries no line of it.

   SIGN IS THE CONFIRMATION. Withdrawing is an act like adding — nothing is
   deleted, a later layer says the tag or citation no longer stands — which is
   why the card counts it, and the count said here and on the foot is the
   confirmation api-spec asks for before a multi-record withdrawal is prepared:
   no dialog asks again. */
/* REGISTERED under the `postEdit` prefix (round 48, seam 323-6; backlog 220),
   the edit's own names beneath, the sheet `actsSheet` as the edit's other
   sheets are named (`pairSheet`, `pickedSheet`): its `title`, the `help`, the
   card `acts` (`ActsCard`'s `actRow` keyed by place, as `keptPicksSeal.acts`),
   and `done`. Names only: not a pixel moves. */
/* THE `part` CHIP (jakob 2026-12-28, G): `landed` is the sheet after part of
   the edit landed and the tag picked in it was refused. Each landed row reads
   `Landed` in its count's slot, as on the seal's card (`NetworkError`), and
   the title counts only the rest. A drawn copy, carrying no name. */
export const NODE = "postEdit";
export const PROPS = { part: { editor: "enum", options: ["none", "landed"], default: "none" } };
export const VALS = `wholeShown: this.props.part === "landed" ? "none" : "flex", partShown: this.props.part === "landed" ? "flex" : "none", tagRing: this.props.part === "landed" ? "1px solid var(--error)" : "none", tagRefusedShown: this.props.part === "landed" ? "block" : "none", withdrawnShown: this.props.part === "landed" ? "none" : "block", sheetTitle: this.props.part === "landed" ? "1 thing, signed" : "5 things, signed together"`;
export function Screen() {
  return (
    <>
      <EditComposeBody tagHoles />

      <BottomSheet open ariaLabel="What the edit signs" node="actsSheet">
        <SheetTitle trailing={<HelpDot ariaLabel="How signing works" onOpen={() => {}} node="help" />} node="title">{"{{sheetTitle}}"}</SheetTitle>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "0 24px 16px" }}>
          <div style={{ display: "{{wholeShown}}", flexDirection: "column" }}>
            <ActsCard
              node="acts"
              rows={[
                { label: "Edit", value: "Salt maps of the coast road", count: "1", countNoun: "edit" },
                { label: "Tags added", value: "#saltmaps", count: "1", countNoun: "tag" },
                { label: "Tags withdrawn", value: "#coastroad", count: "1", countNoun: "tag" },
                { label: "Citations withdrawn", value: "Tide tables and the third headland — @juno", count: "2", countNoun: "thing" },
              ]}
            />
          </div>
          <div style={{ display: "{{partShown}}", flexDirection: "column" }}>
            <ActsCard
              rows={[
                { label: "Edit", value: "Salt maps of the coast road", ...LANDED },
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
