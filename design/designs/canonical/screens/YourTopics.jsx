/* YOUR TOPICS (the topic round, 2026-09-14) — every topic the reader holds, in
   one place. The list jakob's ruling names, and the ONLY name it has: the word
   "follow" is not on this screen or any other (copy-voice's ban, extended to
   topics the same day). What a reader has done here is take a position, so the
   page says what they hold, not who they follow.

   HELD IS THE PREDICATE, AND IT IS THE ONLY ONE. A topic is held when the
   viewer's netted Affinity is not (0, 0) — records alone are not enough, and a
   bundle walked back to nothing leaves the list the moment it lands. Nothing
   else qualifies a row: this page is the whole held set.

   SO A NEGATIVE ASSOCIATION STANDS HERE TOO (`#wellness`, below). It is a
   signed public record like any other and the reader made it deliberately; a
   list that quietly dropped it would be the one place their own act stopped
   being visible to them. It wears no mark of its own.

   IT IS A SUBPAGE OF EXPLORE, Explore's door the one way in, so its back arrow
   returns to Explore as it was left and reads `Back to Explore`, a cold entry
   landing there too; and there is NO BOTTOM BAR — `TagPage`'s arrangement, and
   for the same settings-round rule: a surface a reader arrives at, reads, and
   leaves is not a tab.

   THE ROWS ARE `ReferenceRow`, kind `topic`: the `#` tile, the name, and the
   pair the reader signed — the shape every topic in this system already wears
   in the tags-and-references sheet and in search results. One row shape for one
   kind of fact, wherever it is met.

   THE PAIR IS AN AFFINITY'S, NOT A TAG'S, which is the one thing the row could
   not have known from its kind (`pairFamily`, added this round). A tag row's
   two numbers are relevance and confidence and read through the thirteen
   objects; these two are association and attraction, both signed, and read
   through the twenty faces — because following a topic IS the stance gesture
   and there is one face table for it.

   NO PER-ROW REMOVAL, and that is the point of the row. Walking a topic back is
   priced severance through the same ceremony every other stance walks, and a ×
   at the end of a list row is the affordance of a thing that costs nothing. The
   row opens the topic's page, where the one control stands; the act happens
   where the act is explained.

   THE ORDER IS STRONGEST FIRST, by association (blessed, jakob 2026-10-02) —
   `ProfileStances`' order and `PostOpinions`' after it, descending through the
   warm faces and past nothing into the ones held against. Alphabetical is a
   shelf's order and this is not a shelf: it is a set of positions, and the
   strongest is the one the reader is most likely to be looking for.

   THE COUNT ON EXPLORE'S DOOR IS THIS LIST'S LENGTH, five here and five rows
   below: the subpage is the only place that number can be checked.

   REGISTERED under its own `yourTags` prefix (seam 248), a subpage as the
   tag page is: `header`, and one `heldTag` per row, keyed by its name.

   THE `list` CHIP DRAWS TWO MORE STATES (seam 248). `empty` is a reader who
   holds nothing: the line alone, `No tags yet` (copy-voice, *The empty list*, blessed), as `empty`, and
   Explore's door reads `0 held`. `redacted` is a held topic whose NAME
   moderation took away — never erased silently: the reader's own record
   still stands, so the row keeps its place in the order, its `#` tile and its
   pair, and its name's place reads `Removed under the platform's rules` in
   the system's voice (`ReferenceRow`'s `removed`, the kept-picks rows'
   grammar); it opens nothing, because the name was the page's address. It
   counts toward the door like any held topic (six here). It is
   `redactedTag`, keyed by the tag's id, the name being gone.

   THE `load` CHIP'S `more` IS THE NEXT PAGE, NOT COMING (jakob 2026-12-28,
   answers 142, X7): the rows stay and the feed's quiet row, `Couldn't load
   more — Retry`, ends the list, never `--error`. Named `moreFault` and its
   `retry` under the chip's value. */
export const NODE = "yourTags";
export const PROPS = { list: { editor: "enum", options: ["held", "redacted", "empty"], default: "held" }, load: { editor: "enum", options: ["loaded", "more"], default: "loaded" } };
export const VALS = `rowsShown: this.props.list === "empty" ? "none" : "flex", redactedShown: this.props.list === "redacted" ? "flex" : "none", emptyShown: this.props.list === "empty" ? "block" : "none", moreShown: this.props.load === "more" ? "block" : "none"`;
const REDACTED_TOPIC_ID = "b51c7e20-8d94-4f3a-9e06-2a7d13c58f41";
const heldRow = (topic) => (
  <ReferenceRow
    key={topic.name}
    kind="topic"
    pairFamily="stance"
    name={topic.name}
    pair={topic.pair}
    pending={topic.pending}
    onOpen={() => {}}
    node="heldTag"
    nodeKey={topic.name.replace(/^#/, "")}
  />
);
export function Screen() {
  return (
    <>
      <PageHeader title="Your tags" backHref="#" backLabel="Back to Explore" node="header" />
      <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", padding: "4px 0 0" }}>
        <div style={{ display: "{{rowsShown}}", flexDirection: "column" }}>
          {HELD_TOPICS.slice(0, 4).map(heldRow)}
          {/* The removed name stands where its pair orders it, above the one
              held against. */}
          <div style={{ display: "{{redactedShown}}", flexDirection: "column" }} data-node-chip="list" data-node-key="redacted">
            <ReferenceRow
              kind="topic"
              pairFamily="stance"
              removed="Removed under the platform's rules"
              pair={{ pDirected: 0.1, pInterest: 0.2 }}
              node="redactedTag"
              nodeKey={REDACTED_TOPIC_ID}
            />
          </div>
          {HELD_TOPICS.slice(4).map(heldRow)}
          <ProfileTabNextPage />
        </div>
        <div style={{ display: "{{emptyShown}}", padding: "8px 24px" }} data-node-chip="list" data-node-key="empty">
          <EmptyState title="No tags yet" node="empty" />
        </div>
      </div>
    </>
  );
}
