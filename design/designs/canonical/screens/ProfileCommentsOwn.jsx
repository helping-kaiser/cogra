/* YOUR OWN PROFILE'S COMMENTS VIEW (round 41; jakob 2026-11-11, M2 "as rec",
   backlog 160). The Comments tab of the reader's own profile, a board of its
   own beside `ProfileComments` (@ada's) rather than a setting on it: a chip
   copy would re-key that board's registered paths. The head is `Profile`'s,
   with the Comments tab lit; the card is the reader's own comment as
   `ProfileCommentsMenuOwn` draws it, its ⋮ the own comment menu (Save, Cite,
   Edit, Remove, Cited by, Opinions on this, the license closing it; no
   Report).

   AN EMPTY TAB (the `comments` chip's `none`) reads `Nothing here yet.`, the
   line alone, an applicant's own as a member's (jakob 2026-11-12, the
   re-ask's sixteenth): only `Everything` carries the applicant's sentence.
   The `load` chip draws the first page's wait and failure,
   `ProfileTabFirstPage`'s, as on `ProfileComments`, and its `more` the next
   page that did not come, `ProfileTabNextPage`'s (round 68), and its
   `refresh-failed` the pull that did not come, with cards on screen or none,
   `ProfileTabRefreshFault`'s line above the first card, or above
   `Nothing here yet.` over an empty tab (jakob 2026-12-08) (round 83 part h).

   YOUR REMOVED COMMENT KEEPS ITS PLACE (round 57; jakob 2026-11-18,
   profiles (a), no toggle) — the `comments` chip's `removed`: @sol's comment
   as its mark, drawn as `ProfileCommentsRemovedMenuOwn` draws it, its ⋮ your
   own removed comment's rows; the card keyed by its id in both copies, as on
   `ProfileComments`. `moderated` is the same comment removed under the
   platform's rules: the platform's mark with its date under it, its ⋮ your
   own removed comment's rows all the same (jakob 2026-12-03, question 75
   (a)).

   YOUR COMMENT STILL SETTLING STANDS IN THE LIST (round 61; jakob
   2026-11-19, B2 (a)) — the `comments` chip's `settling`, `ProfileComments`'
   twin: @sol's comment signed and not yet landed, wearing `Still settling`
   as the thread's landed reply does (`ReplySettled`), its age `now`, its ⋮
   your own comment's menu, the card keyed by its id in every copy. A
   STILL-SETTLING THING STANDS AT THE HEAD (round 62; jakob 2026-11-23, B1
   "in signing order"): `settling-two` draws two, the newer signed first
   (`now`, then `3m`).

   REGISTERED under the `profile` prefix, told apart by board as
   `ProfileCommentsMenuOwn`. */
export const NODE = "profile";
export const PROPS = {
  comments: { editor: "enum", options: ["some", "none", "removed", "moderated", "settling", "settling-two"], default: "some" },
  load: { editor: "enum", options: ["loaded", "loading", "failed", "more", "refresh-failed"], default: "loaded" },
};
export const VALS = `refreshFailedShown: this.props.load === "refresh-failed" ? "block" : "none", someShown: (this.props.load === "loaded" || this.props.load === "more" || this.props.load === "refresh-failed") && this.props.comments !== "none" ? "contents" : "none", noneShown: (this.props.load === "loaded" || this.props.load === "refresh-failed") && this.props.comments === "none" ? "block" : "none", liveShown: this.props.comments === "removed" || this.props.comments === "moderated" || this.props.comments === "settling" || this.props.comments === "settling-two" ? "none" : "contents", removedShown: this.props.comments === "removed" ? "contents" : "none", moderatedShown: this.props.comments === "moderated" ? "contents" : "none", settlingShown: this.props.comments === "settling" || this.props.comments === "settling-two" ? "contents" : "none", secondSettlingShown: this.props.comments === "settling-two" ? "contents" : "none", loadingShown: this.props.load === "loading" ? "block" : "none", failedShown: this.props.load === "failed" ? "block" : "none", moreShown: this.props.load === "more" ? "block" : "none"`;
export function Screen() {
  return (
    <ProfileTabTop own tab="comments">
      <ProfileTabRefreshFault />
      <div style={{ display: "{{someShown}}" }}>
      <div style={{ display: "{{liveShown}}" }} data-node-chip="comments" data-node-key="some">
      <CommentCard
        author={SOL}
        content={SOL_OWN_COMMENT.content}
        timestamp={SOL_OWN_COMMENT.timestamp}
        license={{ attribution: 0, provenance: 0 }}
        onReply={() => {}}
        target={`“${MIRA_GALLERY_POST.title}” — @mira`}
        onOpenTarget={() => {}}
        menuItems={OWN_COMMENT_CARD_MENU}
        node="commentCard"
        id={SOL_OWN_COMMENT.id}
      />
      </div>
      <div style={{ display: "{{settlingShown}}" }} data-node-chip="comments" data-node-key="settling">
      <CommentCard
        author={SOL}
        content={SOL_OWN_COMMENT.content}
        timestamp="now"
        pending
        license={{ attribution: 0, provenance: 0 }}
        onReply={() => {}}
        target={`“${MIRA_GALLERY_POST.title}” — @mira`}
        onOpenTarget={() => {}}
        menuItems={OWN_COMMENT_CARD_MENU}
        node="commentCard"
        id={SOL_OWN_COMMENT.id}
      />
      </div>
      {/* The second comment still settling (`settling-two`): @sol's comment
          on @ada's post, the thread's (`SOL_THREAD_COMMENT`), signed before
          the first, its age `3m`. */}
      <div style={{ display: "{{secondSettlingShown}}" }} data-node-chip="comments" data-node-key="settling-two">
      <CommentCard
        author={SOL}
        content={SOL_THREAD_COMMENT.content}
        timestamp="3m"
        pending
        license={{ attribution: 0, provenance: 0 }}
        onReply={() => {}}
        target={`“${ADA_POST.title}” — @ada`}
        onOpenTarget={() => {}}
        menuItems={OWN_COMMENT_CARD_MENU}
        node="commentCard"
        id={SOL_THREAD_COMMENT.id}
      />
      </div>
      <div style={{ display: "{{removedShown}}" }} data-node-chip="comments" data-node-key="removed">
        <CommentCard
          author={SOL}
          timestamp={SOL_OWN_COMMENT.timestamp}
          redacted={{ reason: "author", when: "now" }}
          onReply={() => {}}
          target={`“${MIRA_GALLERY_POST.title}” — @mira`}
          onOpenTarget={() => {}}
          menuItems={OWN_REMOVED_COMMENT_CARD_MENU}
          node="commentCard"
          id={SOL_OWN_COMMENT.id}
        />
      </div>
      <div style={{ display: "{{moderatedShown}}" }} data-node-chip="comments" data-node-key="moderated">
        <CommentCard
          author={SOL}
          timestamp={SOL_OWN_COMMENT.timestamp}
          redacted={{ reason: "illegal", when: "2h" }}
          onReply={() => {}}
          target={`“${MIRA_GALLERY_POST.title}” — @mira`}
          onOpenTarget={() => {}}
          menuItems={OWN_REMOVED_COMMENT_CARD_MENU}
          node="commentCard"
          id={SOL_OWN_COMMENT.id}
        />
      </div>
      <ProfileTabNextPage />
      </div>
      <div style={{ display: "{{noneShown}}", padding: "0 16px" }}>
        <EmptyState title="Nothing here yet." node="empty" />
      </div>
      <ProfileTabFirstPage top={0} kind="comments" />
    </ProfileTabTop>
  );
}
