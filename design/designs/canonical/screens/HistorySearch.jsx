/* HISTORY · a search that reaches people, tags and things — the matches
   SECTIONED (jakob 2026-10-16: the stamped search law, seam 220, and the
   search-section ruling (a); round 14; the tags section, round 17).
   `Saved`'s sibling search, over the seen-list alone, reading the one law
   every search surface reads: plain `m` matches a name or title by the
   start of any word, so the people the reader has seen, the tags and the
   things whose words start with it all answer — the people first, then the
   tags, then the content. No full name is needed.

   PEOPLE FIRST, CAPPED AT THREE (one law for every sectioned surface;
   jakob 2026-11-11). The people take a section under the house's quiet caption
   (`SectionLabel`, `Profiles`), at most three — the most recently first seen
   among the matches — and `See all profiles` closes it when more match.
   What stands decides, as on Explore (jakob 2026-12-16, point f): the
   caption, the cap and the door stand only where another kind stands
   beside the section; a kind standing alone has none and holds every match.
   History HAS a kind filter, so its door opens the narrowing that already
   exists: the history's filter at Profiles alone, the trigger reading
   `Profiles`, the query kept (law rule 4).

   THE TAGS FOLLOW, THE PEOPLE SECTION'S EXACT MIRROR (jakob 2026-10-16,
   round 17: "all as rec"). Under the same quiet caption (`Tags`), at most
   three, the most recently first seen among the matches, closed by
   `See all tags`, whose narrowing is the filter at Tags alone, the trigger
   reading `Tags`, the query kept. The cards are History's own `TagFeedCard`.
   The tag names are the board's own to picture the section with.

   NO DAY DIVIDERS ARE DRAWN HERE, AND THAT IS FLAGGED. History's dividers
   mark the first-seen day down one chronological column; sections break
   that column in two, and whether the dividers stand in the content section
   only, in both, or not at all under a query is not ruled. The board leaves
   them off rather than answer it.

   EVERY CARD IS HISTORY'S OWN, which is the feed's own: `ProfileFeedCard`
   for a person, `PostCard` for a post, fully live. The content after the
   section takes no caption — the door is the people section's end.

   REGISTERED under the `history` prefix (design ⇄ impl seam 062/063), every
   node named as `History` names it; the caption is `profilesLabel` and the
   door `profilesDoor`, as `ExplorePerson` names them; the tags' are `tagsLabel`
   and `tagsDoor`.

   THE `leftOut` CHIP (jakob 2026-12-16, point 6; backlog 402): `card` stands
   `#millpond`, a tag whose every tagged thing was removed, in `#mudflats`'
   place, its glimpse reading `2 removed things aren't shown.` (`TagFeedCard`'s
   `leftOut`, the feed's `FeedTagShapes` card), so the section keeps its
   three and its door. Both cards stay drawn, one shown at a time, each keyed
   by its own tag's id, so the line registers as `tagCard.leftOut`. The tag
   is named with an m-word, as the search for `m` would find it (jakob
   2026-12-16, point d); its id, the registered key, is the one the feed's
   `#oldpier` card carries, kept as registered. */
export const NODE = "history";
export const FRAME = { width: 390, height: 1740 };
export const PROPS = { leftOut: { editor: "enum", options: ["none", "card"], default: "none" } };
export const VALS = `mudflatsShown: this.props.leftOut === "card" ? "none" : "contents", millpondShown: this.props.leftOut === "card" ? "contents" : "none"`;

export function Screen() {
  return (
    <>
      <PageHeader title="History" backHref="#" backLabel="Back to your profile" action={<HistoryHelp />} node="header" />
      <div style={{ flex: "none" }}>
        <SearchBar query="m" ariaLabel="Search your history" node="searchField" />
        <div style={{ display: "flex", alignItems: "center", padding: "0 16px 8px 16px" }}>
          <FilterTrigger reading="Everything" ariaLabel="What your history shows" node="filterTrigger" />
        </div>
      </div>
      <SectionLabel node="profilesLabel">Profiles</SectionLabel>
      <FeedList>
        <ProfileFeedCard person={MATEO} bio="Boat repairs, mostly. Sometimes the boats are mine." score="5.10" node="profileCard" />
        <ProfileFeedCard
          person={MIRA}
          src="inviter.jpg"
          bio="Runs the stand by the sea wall. Honey from the headland hives."
          score="11.70"
          node="profileCard"
        />
        <ProfileFeedCard person={MAREN} bio="Charts the tide pools north of the harbour, one notebook a season." score="8.20" node="profileCard" />
        <div style={{ display: "flex", padding: "0 8px" }}>
          <Button variant="text" size="sm" node="profilesDoor">
            See all profiles
          </Button>
        </div>
        <SectionLabel node="tagsLabel">Tags</SectionLabel>
        <TagFeedCard id="a8805dc4-c9d2-42fd-857d-e327f62371cf" name="#moorings" through={["ada", "tobias"]} tagged={SALTMAPS_TAGGED} score="7.40" node="tagCard" />
        {/* The `leftOut` chip's `card` stands #millpond, a tag whose every
            tagged thing was removed, in #mudflats' place: the all-removed
            tag's face, `2 removed things aren't shown.` as `leftOut`. */}
        <div style={{ display: "{{mudflatsShown}}" }}>
          <TagFeedCard id="04853246-a072-47ad-b106-9899a119a09b" name="#mudflats" through={["mira"]} tagged={[SALTMAPS_TAGGED[0]]} score="5.20" node="tagCard" />
        </div>
        <div style={{ display: "{{millpondShown}}" }}>
          <TagFeedCard id="87d8a8c2-81b0-42ec-b9cc-ff0ab4df86dd" name="#millpond" through={["tobias", "sol"]} tagged={[]} leftOut={2} score="1.40" node="tagCard" />
        </div>
        {/* #midsummer is a tag nothing carries right now (seam 248): the card
            keeps its why-line, and `Nothing carries this tag right now.` stands
            in the glimpse's place as `nothing` — the empty tag's face. */}
        <TagFeedCard id="bb6770d8-ed5c-406c-a974-b80a1013a85a" name="#midsummer" through={["sol", "ada"]} tagged={[]} score="3.60" node="tagCard" />
        <div style={{ display: "flex", padding: "0 8px" }}>
          <Button variant="text" size="sm" node="tagsDoor">
            See all tags
          </Button>
        </div>
        <PostCard {...MIRA_WORDS_POST} bundle={mkBundle(0.3, 0.1)} node="card" />
      </FeedList>
      <BottomNav active="profile" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
