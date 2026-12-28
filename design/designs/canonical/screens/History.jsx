/* HISTORY — everything you have seen, as a feed (jakob 2026-10-05, the
   History redesign: "this history should be a full feed with all the contents
   i have looked at in it (in their normal feed form). and we should make it
   searchable"). A sibling of Saved, reached from the same ⋮.

   THE HISTORY IS THE SEEN-LIST. It is the list slice-3 ranking filters the
   feed by, so that seeing a thing twice in the feed is a deliberate choice —
   and nothing else: the page surfaces exactly that list. Seen means the
   content was fully in the viewport, or a post's own page opened, the first
   time only, never the page that opens after the reader creates or edits the
   post, never the card of the reader's own post just signed with its seal closed at the feed's head, and never a comment read in a post's thread (jakob 2026-12-09,
   2026-12-16): only the FIRST seeing counts (jakob
   2026-10-05: "re-seeing must never be counted.. once a content is in the
   list it is in the list"). The seen-list is the app's own state: seeing
   never reaches the graph, where only the reader's manual gestures become
   records. There is no second definition here, and no seeing this page
   invents.

   EVERY SERVED KIND, IN ITS NORMAL FEED FORM. Posts, comments, profiles and
   tags — the four kinds `FEED_KINDS` serves — and every kind the feed serves
   later joins because this page is a feed. Each card is its kind's own feed
   master, unchanged and fully live: the opinion, the score, the kind's own act
   and the share answer here exactly as they do on the feed, and every door
   lands where the feed's does. No card anatomy is this page's own.

   NEWEST FIRST, BY FIRST SEEING. The order is the time each thing was first
   seen, newest first; a thing seen again never moves and never stands twice.
   The scores do not order this list, so the figure each card wears is its own
   and the column is not a rank.

   QUIET DAY DIVIDERS (jakob 2026-10-05, the final brief's 4). Above the first
   thing seen on a day, a divider names that day in the age wording —
   `Today`, `Yesterday`, then the date (`HistoryDayDivider`) — so "the post I
   saw three days ago" has a place to scroll to. They belong to the list, not
   to the cards. Strings blessed (jakob 2026-10-05).

   SEARCH AND FILTER ON TOP. The search field is the system's one search bar,
   its placeholder naming the list it searches, and it matches by the one
   search rule Explore uses (readme §4, *Search*) — over the seen-list alone,
   newest first by first seeing. Under it the feed's worded trigger, in search's position
   and search's kind semantics — nothing narrowed reads `Everything`, and a
   chip narrows. Its sheet is `HistoryFilter`. The bar and the trigger ride
   the collapsing top with the header (readme §4: history collapses). A search
   or a narrowing that finds nothing is `HistoryNone`.

   THE FEED'S SCROLL TOOLS (jakob 2026-10-05). The pull-down all the way at
   the top re-reads the list; deep in it, `Back to top` rides in with the
   returning top, as on the feed; and the order is frozen for each open, so
   a seeing made meanwhile joins at the next open or the next pull, never
   mid-scroll.

   WHAT THE STANDING LAWS SAY HERE. A thing removed after it was seen keeps
   its place and wears its removal mark — a removal is never erased silently.
   A hidden account's things stay out while it is hidden, as they stay out of
   the feed. Sensitive content keeps its veil, as on the feed.

   IT IS DRAWN WHOLE, for `TagPage`'s reason: what this board records is a mix
   of kinds, and a mix cut off at 844px is one kind and a fragment.

   NO CLEAR, AND NO PER-ITEM REMOVE (jakob 2026-10-05: "no need for it"). The
   list is the feed's seen filter, so taking a thing out of it would put that
   thing back into the reader's feed; History offers neither control.

   REGISTERED under the `history` prefix (design ⇄ impl seam 062/063, the
   History packet), with `HistoryEmpty`, `HistoryFilter` and `HistoryNone`.
   Every card keeps the name and key its kind has on the feed — `card` and
   `commentCard` by their author, `profileCard` by the person, `tagCard` by
   the tag — because each is the feed's own card; the list holding them is
   the feed's, unnamed there and here. A day divider is a `day`, keyed by
   its words. The field is `searchField`, the trigger `filterTrigger`.

   THE `pick` CHIP DRAWS A KEPT PICK on the first comment card and the first
   post card (round 27, seam 252; `PickCopies`): `key` and `review` add the
   stance control's `pending` line to `commentCard` and `card` as the feed's
   `PadPending` and `PadPendingReview` draw it.

   THE `comment` CHIP DRAWS A COMMENT'S MEDIA (round 65, seam 424;
   `CommentMediaCopies`): `pictures` and `clip` stand @ada's tag-page comment
   in the first comment card's place, with the thread's two pictures and with
   its clip, and register `commentCard.media` and its parts.

   THE "?" (jakob 2026-12-16, point 6): `header.help` at the header's
   trailing edge opens `History`, two paragraphs, how the search reads and
   when a thing joins History. The `help` chip's `open` draws it open over
   the page (`HistoryHelp`, `HELP_OPEN_CHIP`).

   THE `load` CHIP'S `more` IS THE NEXT PAGE, NOT COMING (jakob 2026-12-28,
   answers 142, X7): the cards stay and the feed's quiet row, `Couldn't load
   more — Retry`, ends the list, never `--error`. The board draws the list's
   foot, the top standing: the first card hidden, its day kept by the post
   under it, the later cards standing over the row, as `ProfilePosts`' `more`
   hides its first post. Named `moreFault` and its `retry` under the chip's
   value. */
export const NODE = "history";
export const FRAME = { width: 390, height: 1720 };
export const PROPS = { ...PICK_CHIP, ...COMMENT_MEDIA_CHIP, ...HELP_OPEN_CHIP, load: { editor: "enum", options: ["loaded", "more"], default: "loaded" } };
export const VALS = `${PICK_VALS}, ${COMMENT_MEDIA_VALS}, ${HELP_OPEN_VALS}, moreShown: this.props.load === "more" ? "block" : "none", earlierShown: this.props.load === "more" ? "none" : "contents"`;

export function Screen() {
  return (
    <>
      <PageHeader title="History" backHref="#" backLabel="Back to your profile" action={<HistoryHelp />} node="header" />
      <div style={{ flex: "none" }}>
        <SearchBar placeholder="Search your history" ariaLabel="Search your history" node="searchField" />
        <div style={{ display: "flex", alignItems: "center", padding: "0 16px 8px 16px" }}>
          <FilterTrigger reading="Everything" ariaLabel="What your history shows" node="filterTrigger" />
        </div>
      </div>
      <FeedList>
        <HistoryDayDivider node="day" nodeKey="today">
          Today
        </HistoryDayDivider>
        <div style={{ display: "{{earlierShown}}" }}>
          <PickCopies
            hole="commentPick"
            draw={(pick) => (
              <CommentFeedCard
                id={TOBIAS_COMMENT_ID}
                author={TOBIAS}
                content={TOBIAS_COMMENT}
                timestamp="1h"
                parent={ADA_POST}
                topics={["glovebox", "coastroad"]}
                references={1}
                score="12.40"
                {...pick}
                node="commentCard"
              />
            )}
          />
          <CommentMediaCopies score="12.40" />
        </div>
        <PickCopies draw={(pick) => <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} {...pick} node="card" />} />
        <HistoryDayDivider node="day" nodeKey="yesterday">
          Yesterday
        </HistoryDayDivider>
        <ProfileFeedCard
          person={MIRA}
          src="inviter.jpg"
          bio="Runs the stand by the sea wall. Honey from the headland hives."
          score="11.70"
          node="profileCard"
        />
        <TagFeedCard id={SALTMAPS_TAG_ID} name="#saltmaps" through={["ada", "tobias"]} tagged={SALTMAPS_TAGGED} score="10.30" node="tagCard" />
        <HistoryDayDivider node="day" nodeKey="2-october">
          2 October
        </HistoryDayDivider>
        {/* First seen three days ago, so it is at least that old: its own age
            reads 3d, never younger than the day it was seen. */}
        <PostCard {...TOBIAS_POST} timestamp="3d" bundle={mkBundle(0.1, 0.1)} node="card" />
        <ProfileTabNextPage />
      </FeedList>
      <BottomNav active="profile" slots={ALL_SLOTS} inline node="bottomBar" />
      <HelpOpen title={HISTORY_HELP_TITLE} body={HISTORY_HELP} />
    </>
  );
}
