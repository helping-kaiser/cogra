/* WHO HOLDS AN OPINION ON THIS POST (backlog item 55; jakob's rulings
   2026-09-11). The profile's "Opinions received", mirrored onto content — and
   UNGATED: everyone can check every post, the way everyone can read a profile's
   counts. No author sees more of this list than a stranger does.

   IT IS THE TAGS-AND-REFERENCES SHEET'S PATTERN, which is what jakob's ruling
   names: a quiet count row on the detail opens a bottom sheet holding the whole
   set. THE COUNT IS THE LIST'S LENGTH, `RefsSheet`'s discipline exactly — the
   card says nine and nine rows stand here, because this sheet is the only
   place that number can be checked.

   THE ROWS ARE `StanceRow`, the master the profile's own opinions page uses, so
   a reader meets one row shape for one kind of fact wherever they meet it: the
   person, and the public opinion the row is about, its face leading and its pair
   riding the reading mode. Tapping one opens their profile, which is where
   acting on an opinion lives.

   THE ORDER MIRRORS `ProfileStances`: strongest first, by the for-or-against
   value — descending through the warm faces and down past nothing into the
   against ones. The precedent is read off that board rather than written down
   anywhere, and mirroring it is the point: a second surface sorting the same
   rows a different way would teach a reader the order means nothing.

   THE SHEET SITS OVER THE POST DETAIL, drawn whole beneath it, because that is
   the surface the reader asked from.

   REGISTERED under the `postDetail` prefix (seam 248): the sheet is
   `opinionsSheet`, each row an `opinion` keyed by its holder's id — a
   person is content, so the row keys by who, never by position.

   A DELETED HOLDER'S ROW (round 29, seam 254 item 12; `ProfileStances`'
   round-27 row, mirrored) stands in the list as any other, where its value
   puts it — `StanceRow`'s `redacted`: the reserved disc, `Deleted account`, no
   handle line, the opinion read as any row's, the row a door to the deleted
   account's page, since an account that existed and was removed is shown, not
   hidden. It is its own node, `redactedOpinion`, keyed by the deleted
   holder's id, the lowercase UUID the wire carries (`redactedRow`'s
   precedent, itself `redactedAccount`'s). */
/* THE `list` CHIP DRAWS THE SHEET EMPTY AT POST SCALE (seam 248). The count
   line drops away at zero, but the post's ⋮ menu carries `Opinions on this`
   at any count (jakob 2026-11-13, M1), so a reader meets this sheet empty
   from that row on a post nobody holds an opinion on — or past a count line
   gone stale — and it says so in the comment sheet's words
   (`CommentOpinionsEmpty`): `No opinions yet`, the line alone, as `empty`.

   THE `load` CHIP IS `RefsSheet`'s (jakob 2026-12-28, answers 142, X10): the
   rows not yet in, `Loading…`, or not coming, `Can't reach the server —
   opinions can't load right now.` over an outlined `Retry`, in the rows' place,
   the sheet at its final height. From every door, a comment's sheet too.
   Named `loading`, `fault` and its `retry`.

   THE `height` CHIP IS THE DOOR THAT KNEW NO NUMBER (jakob 2026-12-29, answers
   147, point 4): `full` is the sheet at its full height at once, whatever
   arrives (`SheetFill`). `list` = `few` is a short answer, two rows, to see
   the empty rest under it; with `load` = `loading` the wait stands there. */
export const NODE = "postDetail";
export const PROPS = { list: { editor: "enum", options: ["rows", "few", "empty"], default: "rows" }, ...REFS_LOAD_CHIP, ...SHEET_HEIGHT_CHIP };
export const VALS = `${REFS_LOAD_VALS}, ${SHEET_HEIGHT_VALS}, laterRowsShown: this.props.list === "few" ? "none" : "block", rowsShown: this.props.list === "empty" ? "none" : "flex", emptyShown: this.props.list === "empty" ? "block" : "none"`;
export function Screen() {
  return (
    <>
      <DetailHeader items={READER_POST_MENU} node="header" />
      <DetailColumn>
        <PostCard {...MIRA_GALLERY_POST} variant="detail" opinions={9} onOpenOpinions={() => {}} node="card" />
      </DetailColumn>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />

      <BottomSheet open ariaLabel="Opinions on this post" maxHeight="88%" node="opinionsSheet">
        <SheetTitle node="title">Opinions on this post</SheetTitle>
        <div style={{ display: "{{rowsShown}}", flexDirection: "column", overflow: "hidden" }}>
          <RefsSheetRows noun="opinions">
            {POST_OPINION_HOLDERS.map(({ actorId, ...holder }, index) => {
              const row = holder.redacted ? (
                <StanceRow key={actorId} {...holder} onOpen={() => {}} node="redactedOpinion" nodeKey={actorId} />
              ) : (
                <StanceRow key={holder.handle} {...holder} onOpen={() => {}} node="opinion" nodeKey={holder.id} />
              );
              return index < 2 ? row : <div key={row.key} style={{ display: "{{laterRowsShown}}" }}>{row}</div>;
            })}
          </RefsSheetRows>
        </div>
        <div style={{ display: "{{emptyShown}}", padding: "0 24px 8px" }} data-node-chip="list" data-node-key="empty">
          <EmptyState title="No opinions yet" node="empty" />
        </div>
        <SheetFill />
      </BottomSheet>
    </>
  );
}
