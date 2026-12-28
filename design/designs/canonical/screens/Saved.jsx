/* SAVED — everything you kept, as a feed (jakob 2026-10-14, the Saved
   redesign: "a normal feed looking page that is just composed of my saved
   contents... just like history is a normal feed composed of my view
   history"). The sibling of `History`, reached from the same ⋮ on your own
   profile.

   ONE MIXED LIST, NEVER A TAB PER KIND (jakob 2026-09-11, standing). A reader
   looking for the thing they kept on Tuesday is looking for a moment, not a
   category, so the kinds share one column and nothing on this page narrows it
   by kind.

   EVERY SAVED KIND, IN ITS NORMAL FEED FORM. The saveable kinds are posts,
   comments and people — the three a ⋮ offers `Save` on — and each stands as
   its kind's own feed master: `PostCard`, `CommentFeedCard`,
   `ProfileFeedCard`. Unchanged and fully live: the opinion, the score, the
   kind's own act and the share answer here exactly as on the feed, and every
   door lands where the feed's does. No card anatomy is this page's own. A tag
   is never saved (a Type carries no ⋮), so `TagFeedCard` never stands here.
   The chat message is the one saveable kind not drawn: chats have no boards
   yet, so its card lands with the chat round and joins this same list rather
   than starting a second one.

   NEWEST FIRST, BY WHEN YOU SAVED IT — never by when it was written or when it
   was seen. The list is a record of your own act. So the ages the cards wear
   are their own and need not run in order here — the post written 2h ago
   leads the comment written 1h ago because it was kept later — and the
   scores do not order it either.

   THE UNSAVE IS THE CARD'S OWN SAVE (jakob 2026-10-14). A card's Save control
   is its ⋮'s first row — `Save` while a thing is not kept, `Unsave` while it
   is — and on this page every card is kept, so that row stands as `Unsave` on
   every one of them. Tapping it unsaves: the sheet closes, the card leaves,
   the cards behind it move up, and `Removed from Saved.` with `Undo` answers
   (`SavedUndo`). There is no per-card control of the page's own, and no card
   carries a saved mark anywhere, here or on the feed (the menu laws).

   SEARCH ON TOP (jakob 2026-10-14: "we are using the same search just over a
   different set of nodes"). The field is the system's one search bar, its
   placeholder naming the list it searches, and it matches by the one search
   rule Explore uses (readme §4, *Search*) — over the saved list alone, newest
   first by when each thing was saved. It rides the collapsing top with the
   header. A search that finds nothing is `SavedNone`. History's kinds trigger
   has no counterpart here: a kind filter on this list is not ruled.

   WHAT THE STANDING LAWS SAY HERE. A thing removed after it was saved keeps
   its place and wears its removal mark; a deleted account's card is the
   redacted profile card; sensitive content keeps its veil, as on the feed;
   and a hidden account's things and profile STAY — the hidden list is the
   feed's, not this one's.

   IT IS DRAWN WHOLE, for `History`'s reason: a mix cut off at 844px is one
   kind and a fragment.

   REGISTERED under the `saved` prefix (design ⇄ impl seam 059/061, the Saved
   packet), with `SavedEmpty`, `SavedUndo` and `SavedNone`. Every card keeps
   the name and key its kind has on the feed — `card` and `commentCard` by
   their author, `profileCard` by the person — because each is the feed's own
   card; the list holding them is the feed's, unnamed there and here. The
   field is `searchField`.

   THE `pick` CHIP DRAWS A KEPT PICK on the first post card and the comment
   card (round 27, seam 252; `PickCopies`): `key` and `review` add the stance
   control's `pending` line to `card` and `commentCard` as the feed's
   `PadPending` and `PadPendingReview` draw it.

   THE `comment` CHIP DRAWS A COMMENT'S MEDIA (round 65, seam 424;
   `CommentMediaCopies`), as on `History`: `pictures` and `clip` stand @ada's
   tag-page comment in the comment card's place and register
   `commentCard.media` and its parts.

   THE "?" (jakob 2026-12-16, point 6): `header.help` at the header's
   trailing edge opens `Searching`, how the search reads. The `help` chip's
   `open` draws it open over the page (`SavedHelp`, `HELP_OPEN_CHIP`).

   THE `load` CHIP'S `more` IS THE NEXT PAGE, NOT COMING (jakob 2026-12-28,
   answers 142, X7): the cards stay and the feed's quiet row, `Couldn't load
   more — Retry`, ends the list, never `--error`. The board draws the list's
   foot, the top standing: the first card hidden, the later ones standing over
   the row, as `ProfilePosts`' `more` hides its first post. Named `moreFault`
   and its `retry` under the chip's value. */
export const NODE = "saved";
export const FRAME = { width: 390, height: 1370 };
export const PROPS = { ...PICK_CHIP, ...COMMENT_MEDIA_CHIP, ...HELP_OPEN_CHIP, load: { editor: "enum", options: ["loaded", "more"], default: "loaded" } };
export const VALS = `${PICK_VALS}, ${COMMENT_MEDIA_VALS}, ${HELP_OPEN_VALS}, moreShown: this.props.load === "more" ? "block" : "none", earlierShown: this.props.load === "more" ? "none" : "contents"`;

export function Screen() {
  return (
    <>
      <PageHeader title="Saved" backHref="#" backLabel="Back to your profile" action={<SavedHelp />} node="header" />
      <div style={{ flex: "none" }}>
        <SearchBar placeholder="Search what you saved" ariaLabel="Search what you saved" node="searchField" />
      </div>
      <FeedList>
        <div style={{ display: "{{earlierShown}}" }}>
          <PickCopies draw={(pick) => <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} {...pick} node="card" />} />
        </div>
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
        <ProfileFeedCard
          person={MIRA}
          src="inviter.jpg"
          bio="Runs the stand by the sea wall. Honey from the headland hives."
          score="11.70"
          node="profileCard"
        />
        <PostCard {...TOBIAS_POST} bundle={mkBundle(0.1, 0.1)} node="card" />
        <ProfileTabNextPage />
      </FeedList>
      <BottomNav active="profile" slots={ALL_SLOTS} inline node="bottomBar" />
      <HelpOpen title={SAVED_HELP_TITLE} body={SAVED_HELP} />
    </>
  );
}
