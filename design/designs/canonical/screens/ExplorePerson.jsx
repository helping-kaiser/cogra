/* Explore, searching — a query that reaches people (jakob 2026-10-07,
   ruling 23; the search packet's SG-4), drawn SECTIONED (jakob 2026-10-16,
   the search-section ruling (a); round 14). Profiles is one of the four
   kinds the search serves, and this is the board that draws the row a
   person's result takes.

   IT IS THE PICKER'S OWN PERSON ROW. `ReferencePicker` already draws a person
   — and search is the same bar, the same trigger and the same rows. So the
   row is `ReferenceRow`'s `person` kind: the avatar as its leading mark
   (people are circles everywhere in this system), the display name as its
   name, the `@handle` under it as its second line, and the viewer-relative
   rank on its right edge beside the score's glyph, where every other ranked
   row keeps its own. Only the edge differs from the picker's, whose add mark
   yields to the rank here.

   THE PEOPLE STAND FIRST, CAPPED AT THREE (the stamped search law, seam
   220/223). A person cue lists the matching profiles before the content, and
   a query that many handles or names answer would otherwise become a list of
   people before any content at all — jakob's own find. So the people take a
   section of their own, at most three of them (the first three by the
   search's order), and `See all profiles` closes the section when more match.
   The door opens the narrowing that already exists: the search filter at
   Profiles alone (ExploreFilter's kinds, law rule 4) — every matched person,
   the trigger reading `Profiles`. No new state is drawn for it.

   THE CAPTION IS THE HOUSE'S QUIET ONE. `SectionLabel` — label-small,
   secondary, the caption Explore's own `Recent` already wears — reads
   `Profiles`; the door is the text button on its own line (`Button`'s rule:
   an action that owns its line). The content after the section keeps the
   search's own order, its full matches first and its seam where ranked.

   A PLAIN WORD, MATCHED BY WORD PREFIX (the law's rule 3, with jakob's
   2026-10-16 extension to handles, seam 226). `sal` reaches Sal Torres and
   Salome Ward by their first word and Ines Salas by her second — a person
   matches when any word of their display name or handle starts with what
   is typed, a post when any word of its title or of its author's display
   name does, with no `@`; `las` would reach none of them. A handle match
   brings the person alone, what they made following only the `@`, the
   deliberate person cue; a comment is never found by plain text. The tags
   stand by their names, `Salt maps of the coast road` by its title, and Sal
   Torres's `Two hives moved inland` by its author's display name
   alone — no word of its title starts with `sal`.

   REGISTERED under the `explore` prefix (design ⇄ impl seam 062/063), named
   as `ExploreSearch` names its rows: each is a `result`, keyed by its position
   in the results, the content counting on after the people. The caption is
   `profilesLabel`, as Explore's recents' is `recentLabel`; the door is
   `profilesDoor`, and the tags' door `tagsDoor`, as `HistorySearch` names
   its own.

   THE TAGS CAP AT THREE TOO, AND `See all tags` CLOSES THEM (jakob
   2026-12-16, 3c; drawn here, point 2), the people's twin: `saltmaps`,
   `saltmarsh` and, past the tags' seam, `saltcrust`, then the door, whose
   narrowing is the search filter at Tags alone, every matched tag, the
   trigger reading `Tags`. The board stands taller than the phone for it,
   as `HistorySearch` does. THE `tags` CHIP: `more` (the default) is that
   answer, more than three tags matching; `two` is the answer two tags
   match, `saltmaps` and `saltcrust` with no door, the board as it stood
   before the door was drawn. Each answer's results are a chip copy keyed by
   its value, every row keeping its position as its key; the door stands
   outside the copies, at `two` hidden, so `tagsDoor` is named as
   `profilesDoor` is.

   THE CAP, THE DOOR AND THE CAPTIONS FOLLOW WHAT STANDS (jakob 2026-12-16,
   points 3 and 27): a caption stands where more than one kind stands in the
   answer, Posts and Comments counting as two; the cap of three and its door
   stand only where another section stands beside the capped one. Here all
   three sections stand, so every caption, both caps and both doors do.

   EVERY SECTION STANDS ITS OWN RANKED HEAD, THEN ITS OWN REST (seam 248;
   api-spec, *Search*, Order). The answer is people, then topics, then
   content, and under Ranked each section that has an unscored rest closes
   its head with its own seam, keyed by the section: Salome Ward stands past
   the people's seam, unranked and bare-edged, before the door; `saltcrust`
   past the topics'; Sal Torres's 2024 post past the content's, wearing its
   date.

   EVERY SECTION HERE IS CAPTIONED (jakob 2026-11-11, Q2): `Profiles`, `Tags`,
   `Posts and comments`, each the people's own `SectionLabel`, so the last
   tag and the first post no longer run together. The captions are
   `tagsLabel` and `contentLabel` beside `profilesLabel`; the people's and
   the tags' doors are the section ends the reader acts on. */
export const NODE = "explore";
export const FRAME = { width: 390, height: 853 };
export const PROPS = { tags: { editor: "enum", options: ["more", "two"], default: "more" } };
export const VALS = `tagsMoreShown: this.props.tags === "two" ? "none" : "flex", tagsTwoShown: this.props.tags === "two" ? "flex" : "none", tagsDoorShown: this.props.tags === "two" ? "none" : "flex"`;
export function Screen() {
  return (
    <>
      <div style={{ flex: "none", paddingTop: 12 }}>
        <SearchBar query="sal" onClear={() => {}} node="searchField" />
        <SearchTriggerRow reading="Everything" />
      </div>
      <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <SectionLabel node="profilesLabel">Profiles</SectionLabel>
        <ReferenceRow kind="person" name="Sal Torres" sub="@saltorres" rank="4.20" onOpen={() => {}} node="result" nodeKey="1" />
        <ReferenceRow kind="person" name="Ines Salas" sub="@inesalas" rank="3.10" onOpen={() => {}} node="result" nodeKey="2" />
        <Seam node="seam" nodeKey="people" />
        <ReferenceRow kind="person" name="Salome Ward" sub="@salome" onOpen={() => {}} node="result" nodeKey="3" />
        <div style={{ display: "flex", padding: "0 8px 8px" }}>
          <Button variant="text" size="sm" node="profilesDoor">
            See all profiles
          </Button>
        </div>
        <SectionLabel node="tagsLabel">Tags</SectionLabel>
        <div style={{ display: "{{tagsMoreShown}}", flexDirection: "column" }} data-node-chip="tags" data-node-key="more">
          <ReferenceRow kind="topic" name="saltmaps" rank="3.40" onOpen={() => {}} node="result" nodeKey="4" />
          <ReferenceRow kind="topic" name="saltmarsh" rank="2.60" onOpen={() => {}} node="result" nodeKey="5" />
          <Seam node="seam" nodeKey="tags" />
          <ReferenceRow kind="topic" name="saltcrust" onOpen={() => {}} node="result" nodeKey="6" />
        </div>
        <div style={{ display: "{{tagsTwoShown}}", flexDirection: "column" }} data-node-chip="tags" data-node-key="two">
          <ReferenceRow kind="topic" name="saltmaps" rank="3.40" onOpen={() => {}} node="result" nodeKey="4" />
          <Seam node="seam" nodeKey="tags" />
          <ReferenceRow kind="topic" name="saltcrust" onOpen={() => {}} node="result" nodeKey="5" />
        </div>
        <div style={{ display: "{{tagsDoorShown}}", padding: "0 8px 8px" }}>
          <Button variant="text" size="sm" node="tagsDoor">
            See all tags
          </Button>
        </div>
        <SectionLabel node="contentLabel">Posts and comments</SectionLabel>
        <div style={{ display: "{{tagsMoreShown}}", flexDirection: "column" }} data-node-chip="tags" data-node-key="more">
          <ReferenceRow kind="post" name="Salt maps of the coast road" src="post-photo.jpg" rank="9.10" onOpen={() => {}} node="result" nodeKey="7" />
          <Seam node="seam" nodeKey="content" />
          <ReferenceRow kind="post" name="Two hives moved inland" value="06.09.2024" onOpen={() => {}} node="result" nodeKey="8" />
        </div>
        <div style={{ display: "{{tagsTwoShown}}", flexDirection: "column" }} data-node-chip="tags" data-node-key="two">
          <ReferenceRow kind="post" name="Salt maps of the coast road" src="post-photo.jpg" rank="9.10" onOpen={() => {}} node="result" nodeKey="6" />
          <Seam node="seam" nodeKey="content" />
          <ReferenceRow kind="post" name="Two hives moved inland" value="06.09.2024" onOpen={() => {}} node="result" nodeKey="7" />
        </div>
      </div>
      <BottomNav active="search" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
