/* YOUR OWN PROFILE'S POSTS VIEW (round 41; jakob 2026-11-11, M2 "as rec",
   backlog 160). The Posts tab of the reader's own profile, a board of its own
   beside `ProfilePosts` (@ada's) rather than a setting on it: a chip copy
   would re-key that board's registered paths. The head is `Profile`'s —
   `ProfileOwnBody`'s band and header, Edit profile and Invites in the actions
   row — with the Posts tab lit; the card is the reader's own post as
   `ProfilePostsMenuOwn` draws it, its ⋮ the own post menu (Save, Cite, Edit,
   Mark as sensitive, Remove, the license closing it; no Hide, no Report).

   AN EMPTY TAB (the `posts` chip's `none`) reads `Nothing here yet.`, the line
   alone, an applicant's own as a member's (jakob 2026-11-12, the re-ask's
   sixteenth): only `Everything` carries the applicant's sentence. Its Posts
   figure reads `0`, the list's count (readme §7). The `load`
   chip draws the first page's wait and failure, `ProfileTabFirstPage`'s, as
   on `ProfilePosts`, and its `more` the next page that did not come,
   `ProfileTabNextPage`'s (round 68): the board draws the list's foot, the
   head and the tab row standing — the gallery post hidden, the board's
   shortest sample (`SOL_SECOND_POST`, landed) standing over the row. Its
   `refresh-failed` is the pull that did not come, with cards on screen or none,
   `ProfileTabRefreshFault`'s line above the first card, or above
   `Nothing here yet.` over an empty tab (jakob 2026-12-08) (round 83 part h).

   YOUR REMOVED POST KEEPS ITS PLACE (round 57; jakob 2026-11-18, profiles
   (a), no toggle) — the `posts` chip's `removed`: @sol's salt maps as the
   feed's removed card, drawn as `FeedRemoved` and `ProfilePostsRemovedMenuOwn`
   draw it, its ⋮ your own removed post's rows. The card is keyed by its id
   in both copies, as on `ProfilePosts`. `moderated` is the same post
   removed under the platform's rules: the platform's mark with its date
   under the sentence, its ⋮ your own removed post's rows all the same
   (jakob 2026-12-03, question 75 (a)).

   YOUR POST STILL SETTLING STANDS ON YOUR OWN PROFILE (round 60; jakob
   2026-11-19, C3: "i think it should show on all profiles. the profile should
   not lag behind just because sth is still settling") — the `posts` chip's
   `settling`, `ProfilePosts`' twin: @sol's salt maps signed and not yet
   landed, wearing `Still settling` as the feed's card does (FeedSheet.md),
   its score slot bare and its age `now`, the card keyed by its id in every
   copy, its ⋮ your own post's menu. A STILL-SETTLING THING STANDS AT THE
   HEAD (round 62; jakob 2026-11-23, B1 "in signing order"): `settling-two`
   draws two, the newer signed first (`now`, then `3m`).

   A STILL-SETTLING POST REMOVED BEFORE IT LANDS WEARS BOTH MARKS (round 64;
   jakob 2026-11-23, B4 = (a); backlog 302) — the `posts` chip's
   `settling-removed`: @sol's salt maps signed `now` and removed `now`, the
   removal's mark in the content's place as on `removed`, `Still settling`
   where every settling card wears it (`PostCard`'s `pending`, over the
   action row), its score slot bare; the removal rules its ⋮ (your own removed
   post's rows). Keyed by its id, as every copy.

   REGISTERED under the `profile` prefix, told apart by board as
   `ProfilePostsMenuOwn`. */
export const NODE = "profile";
export const PROPS = {
  posts: { editor: "enum", options: ["some", "none", "settling", "settling-two", "removed", "settling-removed", "moderated"], default: "some" },
  load: { editor: "enum", options: ["loaded", "loading", "failed", "more", "refresh-failed"], default: "loaded" },
};
/* The second post still settling (`settling-two`): an existing post drawn as
   the reader's own, as `ReelMenu` draws @mira's clip as @sol's. */
const SOL_SECOND_POST = { ...MIRA_WORDS_POST, author: SOL };
export const VALS = `refreshFailedShown: this.props.load === "refresh-failed" ? "block" : "none", someShown: (this.props.load === "loaded" || this.props.load === "more" || this.props.load === "refresh-failed") && this.props.posts !== "none" ? "contents" : "none", noneShown: (this.props.load === "loaded" || this.props.load === "refresh-failed") && this.props.posts === "none" ? "block" : "none", liveShown: this.props.load === "more" || this.props.posts === "removed" || this.props.posts === "settling" || this.props.posts === "settling-two" || this.props.posts === "settling-removed" || this.props.posts === "moderated" ? "none" : "contents", settlingRemovedShown: this.props.posts === "settling-removed" ? "contents" : "none", settlingShown: this.props.posts === "settling" || this.props.posts === "settling-two" ? "contents" : "none", secondSettlingShown: this.props.posts === "settling-two" ? "contents" : "none", removedShown: this.props.posts === "removed" ? "contents" : "none", moderatedShown: this.props.posts === "moderated" ? "contents" : "none", loadingShown: this.props.load === "loading" ? "block" : "none", failedShown: this.props.load === "failed" ? "block" : "none", moreShown: this.props.load === "more" ? "block" : "none", footShown: this.props.load === "more" && this.props.posts === "some" ? "contents" : "none", postsFigure: this.props.posts === "none" ? "0" : "5"`;
export function Screen() {
  return (
    <ProfileTabTop own tab="posts" posts="{{postsFigure}}">
      <ProfileTabRefreshFault />
      <div style={{ display: "{{someShown}}" }}>
        <div style={{ display: "{{liveShown}}" }} data-node-chip="posts" data-node-key="some">
          <PostCard {...SOL_POST} menuItems={OWN_POST_MENU.filter((row) => row !== LICENSE_ROW)} bundle={mkBundle(0.1, 1)} node="card" />
        </div>
        <div style={{ display: "{{settlingShown}}" }} data-node-chip="posts" data-node-key="settling">
          <PostCard {...SOL_POST} timestamp="now" pending score={null} menuItems={OWN_POST_MENU.filter((row) => row !== LICENSE_ROW)} bundle={mkBundle(0.1, 1)} node="card" />
        </div>
        <div style={{ display: "{{secondSettlingShown}}" }} data-node-chip="posts" data-node-key="settling-two">
          <PostCard {...SOL_SECOND_POST} timestamp="3m" pending score={null} menuItems={OWN_POST_MENU.filter((row) => row !== LICENSE_ROW)} node="card" />
        </div>
        <div style={{ display: "{{removedShown}}" }} data-node-chip="posts" data-node-key="removed">
          <PostCard id={SOL_POST.id} author={SOL} timestamp="3d" redacted={{ reason: "author", when: "now" }} score="9.10" comments={2} bundle={mkBundle(0.1, 1)} menuItems={OWN_REMOVED_CARD_MENU} node="card" />
        </div>
        <div style={{ display: "{{moderatedShown}}" }} data-node-chip="posts" data-node-key="moderated">
          <PostCard id={SOL_POST.id} author={SOL} timestamp="3d" redacted={{ reason: "illegal", when: "2h" }} score="9.10" comments={2} bundle={mkBundle(0.1, 1)} menuItems={OWN_REMOVED_CARD_MENU} node="card" />
        </div>
        <div style={{ display: "{{settlingRemovedShown}}" }} data-node-chip="posts" data-node-key="settling-removed">
          <PostCard id={SOL_POST.id} author={SOL} timestamp="now" pending redacted={{ reason: "author", when: "now" }} score={null} comments={SOL_POST.comments} bundle={mkBundle(0.1, 1)} menuItems={OWN_REMOVED_CARD_MENU} node="card" />
        </div>
        {/* The list's foot at the load chip's more (round 68): the board's
            shortest sample, the second post landed, standing over the row. */}
        <div style={{ display: "{{footShown}}" }} data-node-chip="posts" data-node-key="some">
          <PostCard {...SOL_SECOND_POST} menuItems={OWN_POST_MENU.filter((row) => row !== LICENSE_ROW)} node="card" />
        </div>
        <ProfileTabNextPage />
      </div>
      <div style={{ display: "{{noneShown}}", padding: "0 16px" }}>
        <EmptyState title="Nothing here yet." node="empty" />
      </div>
      <ProfileTabFirstPage top={0} />
    </ProfileTabTop>
  );
}
