/* The search filter sheet — what the worded trigger opens: the kinds that
   combine, and the one Order section shared with the feed's filter (item 19:
   `OrderSection`, ruled identical on both). The kind list is `FEED_KINDS` —
   one list, "Profiles" everywhere; here nothing is narrowed, so no chip is
   selected and the search reads everything.

   FOUR KINDS, THE FEED'S FOUR (readme §13, the V1.0 scope cut, 2026-09-25):
   Posts, Comments, Profiles, Tags. The list is one, so the two filters trim
   together. The results beneath the sheet are `ExploreSearch`'s first two
   rows, the post and the tag — search returns no item, offer or message rows
   in V1.0.

   IT STAGES, AND `Done` COMMITS (the sheet law, readme §4, *Sheets*). The
   results beneath are visual only and do not move until Done, when the search
   re-queries once; the scrim, a swipe down, system Back and Escape discard.
   The foot is the feed filter's own `FilterFoot` — `Reset` in the corner,
   `Done` at the end; every filter sheet's foot is the same row. The sheet is
   short enough that its content sizes it, so the foot ends the content rather
   than being pinned under a scroll.

   `Reset` STAGES THE SEARCH'S DEFAULT: no kind narrowed, and the shared axis
   — the order — at the reader's default, what the trigger reads as
   `Everything`. ONE DEFAULT OBJECT EVERYWHERE (jakob 2026-10-02, the fix-fix
   round's ruling 12): the default the reader sets in Settings reaches
   search's order, the axis the two sheets share; the kinds stay search's
   own, since search's kind semantics are not the feed's. This reader never
   set one, so the sheet is drawn at the app's.

   SEARCH NEVER LOOKS AT THE SEEN LIST (jakob 2026-11-11, seam 296: "search
   should not care about seen or unseen at all.. you are literally searching
   all nodes"). The Order section stands without its seen toggle
   (`OrderSection`'s `seenToggle={false}`), and nothing seen is held back —
   people and tags included.

   THE TRIGGER SPEAKS DEVIATIONS FROM THAT DEFAULT (ruling 10), a deviation
   back toward the app's included, and the "?" — the feed's own dialog —
   says what `Reset` does: `Reset brings back your defaults, to change them
   go to settings.` (ruling 11).

   REGISTERED under the `explore` prefix (design ⇄ impl seam 062/063): the
   results named as `ExploreSearch` names them, and the sheet named as
   `HistoryFilter` names its own — `filterSheet`, its `help`, `title`, the
   `kinds` with each chip as `<value>Chip`, then the `order` and the `foot`.

   THE `reader` CHIP DRAWS A GUEST'S SHEET (seam 248). A guest's search has
   one order — newest, no viewer to rank for — so the order section is left
   out whole: the sheet
   holds the kinds and the foot. Beneath the wash a guest's results stand
   newest first, the topics section first, a tag bare-edged and a post with
   its age (`ExploreSearch`'s guest law). Beneath the wash the sections wear
   `ExploreSearch`'s captions, `Tags` and `Posts and comments`. */
/* THE LEGAL DOORS (jakob 2026-12-23, D): on a page whose list never ends,
   the line stands last in the collapsing top, under the trigger row, for a
   guest; the sheet's scrim covers it as it covers the results. */
export const NODE = "explore";
export const PROPS = { reader: { editor: "enum", options: ["member", "guest"], default: "member" } };
export const VALS = `memberShown: this.props.reader === "guest" ? "none" : "flex", guestShown: this.props.reader === "guest" ? "flex" : "none", orderShown: this.props.reader === "guest" ? "none" : "block", ${READER_DOORS_VALS}`;
export function Screen() {
  return (
    <>
      <div style={{ flex: "none", paddingTop: 12 }}>
        <SearchBar query="@sol salt" onClear={() => {}} node="searchField" />
        <SearchTriggerRow reading="Everything" />
        <LegalDoors place="top" shown="{{doorsShown}}" />
      </div>
      <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "{{memberShown}}", flexDirection: "column" }} data-node-chip="reader" data-node-key="member">
          <SectionLabel node="tagsLabel">Tags</SectionLabel>
          <ReferenceRow kind="topic" name="saltmaps" sub="tagged by @sol" rank="3.40" onOpen={() => {}} node="result" nodeKey="1" />
          <SectionLabel node="contentLabel">Posts and comments</SectionLabel>
          <ReferenceRow kind="post" name="Salt maps of the coast road" src="post-photo.jpg" rank="9.10" onOpen={() => {}} node="result" nodeKey="2" />
        </div>
        <div style={{ display: "{{guestShown}}", flexDirection: "column" }} data-node-chip="reader" data-node-key="guest">
          <SectionLabel node="tagsLabel">Tags</SectionLabel>
          <ReferenceRow kind="topic" name="saltmaps" sub="tagged by @sol" onOpen={() => {}} node="result" nodeKey="1" />
          <SectionLabel node="contentLabel">Posts and comments</SectionLabel>
          <ReferenceRow kind="post" name="Salt maps of the coast road" src="post-photo.jpg" value="3d" onOpen={() => {}} node="result" nodeKey="2" />
        </div>
      </div>
      <BottomNav active="search" slots={ALL_SLOTS} inline node="bottomBar" />

      <BottomSheet open ariaLabel="What the search shows" foot={<FilterFoot node="foot" />} node="filterSheet">
        <div style={{ position: "absolute", top: "var(--space-1)", right: "var(--space-2)" }}>
          <HelpDot ariaLabel="How the filter works" node="help" />
        </div>
        <SheetTitle node="title">What the search shows</SheetTitle>
        <FilterSection label="Kinds" node="kinds">
          {FEED_KINDS.map((kind) => (
            <Chip key={kind.value} label={kind.label} selected={false} node={`${kind.value}Chip`} />
          ))}
        </FilterSection>
        <div style={{ display: "{{orderShown}}" }} data-node-chip="reader" data-node-key="member">
          <OrderSection order="ranked" seenToggle={false} node="order" />
        </div>
      </BottomSheet>
    </>
  );
}
