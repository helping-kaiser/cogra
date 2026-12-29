/* The profile's COMMENTS view (profile round, item 23): the second tab — the
   person's comments as the real comment cards, each in reach of its thread.
   Same header block; only the list changes. Drawn on @ada's profile — the
   master instance every profile's comments tab follows. The ⋮ rides the
   actions row and holds the whole profile menu, exactly as the profile's own
   board draws it (the band law): a tab of a page is not a smaller page.

   A MEMBER'S EMPTY CHRONICLE (seam 245, ask 11; the `comments` chip at
   `none`). A tab with nothing in it reads `Nothing here yet.` at
   `EmptyState`, the line alone: a member knows why their own is empty, and
   another's needs no reason — only the applicant's says what fills it and
   when (`ProfileApplicant`), because that is new. It is drawn here because
   this is where a member meets it: `Everything` always holds the member's
   own registration, while `Comments` is empty for anyone who never
   commented — and the figures, which count no comments, stay true over it.
   Merged under the autonomy order of 2026-10-28; blessed (jakob
   2026-11-10).

   REGISTERED under the `profile` prefix (round 27, seam 252), as
   `ProfilePosts` is: a tab of the profile page takes the page's prefix. The
   list is `comments`, each `commentCard` in it keyed by the comment's id
   as every comment card is, and `empty` in the
   cards' place. A card's pointer to what it answers is its `target`.

   A COMMENT CARD IN A LIST IS ABOUT THE COMMENT ITSELF (jakob 2026-11-13): no
   `View n replies` under it. The card is the door to its thread — a tap lands
   on the post with the thread sheet open, scrolled to that comment — and the
   replies' line lives there (`CommentCard`).

   A REMOVED COMMENT IN THE LIST (round 30, jakob 2026-11-11, Q13) is the
   `comments` chip's `removed`: the second comment, removed by its author,
   drawn as the thread draws a removed comment (`CommentRemoved`,
   `CommentsThreadSheet`'s `redacted`) — `RedactedContent` in the words'
   place over the thread's own note, the author, the age, the reply and the
   pointer to what it answered kept, and its menu: the reader's comment menu
   whole, as a removed post keeps the reader's (jakob 2026-11-13, point C;
   `ProfileCommentsRemovedMenu` draws it open). Its mark registers as `removalMark` under the card
   (round 28's promise, seam 259), the card keyed by its id in both copies.
   The mark carries its removal's date under it (jakob 2026-11-12, the
   re-ask's seventeenth: "knowing when something was removed is good info"),
   `removalMark.when`, as the feed's card, the post and the thread's comment
   draw it — `2h`, the removal's own moment, never the comment's `4d`.
   `moderated` is the same comment removed under the platform's rules, the
   platform's mark with the same date under it (jakob 2026-12-03, question
   75 (a)), its second line the passed proposal's; `operator` is the
   same comment removed by CoGra itself, the same first line over `CoGra
   removed it.`, whatever the cause (jakob 2026-12-04, R1; 2026-12-23,
   answers 139 and 140); `unknown` is the same comment where the app cannot
   tell who removed it, `Removed` with the date and no second line (jakob
   2026-12-28, answers 142, B).

   A COMMENT STILL SETTLING IN THE LIST (round 61; jakob 2026-11-19, B2 (a):
   "the profile should not lag behind just because sth is still settling")
   is the `comments` chip's `settling`: the second comment, signed and not
   yet landed, at the head of the list (round 62; jakob 2026-11-23, B1 "in
   signing order"), wearing `Still settling` as the thread's landed reply
   does (`ReplySettled`), its age `now` — the card keyed by its id in every
   copy, as `ProfilePosts`' `settling` is. `settling-two` draws two, the
   newer signed first (`now`, then `3m`).

   WHAT THE POINTER CALLS A REMOVED OR DELETED POST (round 59; the proposal
   to jakob 2026-11-18, C3: "for sure not the actual title") — the `target`
   chip, on the second comment's pointer to @sol's post: `live` `On “Salt
   maps of the coast road” — @sol`; `removed` `On @sol's removed post`, the
   feed card's own naming; `deleted` the post kept by a deleted account, `On
   “Salt maps of the coast road” — Deleted account`; `swept` `On a deleted
   account's removed post`. The title is never said once the post is
   removed (`commentTarget`).

   THE FIRST PAGE'S OTHER MOMENTS (round 45) are the `load` chip,
   `ProfileTabFirstPage`'s, as on `ProfilePosts`. Its `more` is the next
   page that did not come while the cards stand (round 68),
   `ProfileTabNextPage`'s row below the last card, `Notifications`' `more`.
   Its `refresh-failed` is the pull that did not come, with cards on screen or none,
   `ProfileTabRefreshFault`'s line above the first card, or above
   `Nothing here yet.` over an empty tab (jakob 2026-12-08) (round 83 part h).

   AN APPLICANT'S REPLY (the `reader` chip; jakob 2026-11-13, seam 320-2, 3b —
   this tab is the ruling's model): every card's `Reply` wears the locked
   look and answers on the card, `You can comment once you're in.`, drawn as
   the snackbar it raises (`snackbar`, the profile's own) — as on `FeedKinds`,
   `History` and the thread (`ReplyEntry`). */
export const NODE = "profile";
const ADA_COMMENT_ID = "5e8a1c3d-2b4f-4c6a-9d7e-3f1a2b3c4d5e";
const ADA_SECOND_COMMENT_ID = "c4d2e6f8-1a3b-4d5c-8e9f-6a7b8c9d0e1f";
export const PROPS = {
  comments: { editor: "enum", options: ["some", "none", "removed", "moderated", "operator", "unknown", "settling", "settling-two", "pictures", "clip"], default: "some" },
  load: { editor: "enum", options: ["loaded", "loading", "failed", "more", "refresh-failed"], default: "loaded" },
  reader: { editor: "enum", options: ["member", "applicant"], default: "member" },
  target: { editor: "enum", options: ["live", "removed", "deleted", "swept"], default: "live" },
};
export const VALS = `refreshFailedShown: this.props.load === "refresh-failed" ? "block" : "none", someShown: (this.props.load === "loaded" || this.props.load === "more" || this.props.load === "refresh-failed") && this.props.comments !== "none" ? "flex" : "none", noneShown: (this.props.load === "loaded" || this.props.load === "refresh-failed") && this.props.comments === "none" ? "flex" : "none", loadingShown: this.props.load === "loading" ? "block" : "none", failedShown: this.props.load === "failed" ? "block" : "none", moreShown: this.props.load === "more" ? "block" : "none", secondLive: this.props.comments === "removed" || this.props.comments === "moderated" || this.props.comments === "operator" || this.props.comments === "unknown" || this.props.comments === "settling" || this.props.comments === "settling-two" || this.props.comments === "pictures" || this.props.comments === "clip" ? "none" : "contents", secondPictures: this.props.comments === "pictures" ? "contents" : "none", secondClip: this.props.comments === "clip" ? "contents" : "none", secondRemoved: this.props.comments === "removed" ? "contents" : "none", secondModerated: this.props.comments === "moderated" ? "contents" : "none", secondUnknown: this.props.comments === "unknown" ? "contents" : "none", secondOperator: this.props.comments === "operator" ? "contents" : "none", secondSettling: this.props.comments === "settling" || this.props.comments === "settling-two" ? "contents" : "none", firstLive: this.props.comments === "settling-two" ? "none" : "contents", firstSettling: this.props.comments === "settling-two" ? "contents" : "none", lockOpacity: this.props.reader === "applicant" ? "var(--state-disabled)" : "1", lockedLine: this.props.reader === "applicant" ? "block" : "none", targetLine: this.props.target === "removed" ? "@sol's removed post" : this.props.target === "deleted" ? "“Salt maps of the coast road” — Deleted account" : this.props.target === "swept" ? "a deleted account's removed post" : "“Salt maps of the coast road” — @sol"`;

export function Screen() {
  return (
    <>
      <PageHeader title="@ada" backHref="#" backLabel="Back to feed" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "0 16px" }}>
          <ProfileHeader
            node="identity"
            handle="ada"
            displayName="Ada Okonkwo"
            avatarSrc="comment-camera.jpg"
            bio="A dozen tries at the third headland light and counting."
            posts={12}
            stancesOn={6}
            stancesTaken={6}
            onCounts={() => {}}
            onCommit={() => {}}
            onMessage={() => {}}
            menu={otherProfileMenu()}
            showHandle={false}
          />
        </div>
        <TabBar ariaLabel={CHRONICLE_TABS_LABEL} value="comments" tabs={CHRONICLE_TABS} node="tabRow" />
        <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }} data-node="comments">
        <ProfileTabRefreshFault pad="8px 16px 0" />
        <div style={{ flex: 1, overflow: "hidden", display: "{{someShown}}", flexDirection: "column", gap: 8, padding: "8px 0 0" }}>
          {/* The second comment still settling, at the head of the list: the
              thread's landed reply (`ReplySettled`, `CommentsThreadSheet`'s
              `landed`), `Still settling` worn under the words, its age `now`,
              the newest signed. */}
          <div style={{ display: "{{secondSettling}}" }} data-node-chip="comments" data-node-key="settling">
            <CommentCard
              author={ADA}
              content="Low tide is kinder to the rubbings than noon ever was."
              timestamp="now"
              pending
              license={{ attribution: 0, provenance: 0 }}
              onReply={() => {}}
              onOpen={() => {}}
              replyOpacity="{{lockOpacity}}"
              target="{{targetLine}}"
              onOpenTarget={() => {}}
              {...TAGGED_COMMENT_LINE}
              menuItems={readerCommentCardMenu("ada")}
              node="commentCard"
              id={ADA_SECOND_COMMENT_ID}
            />
          </div>
          <div style={{ display: "{{firstLive}}" }} data-node-chip="comments" data-node-key="some">
            <CommentCard
              author={ADA}
              content="The glovebox camera earns its keep. This is the print from 2019 that almost catches it."
              timestamp="1d"
              license={{ attribution: 0, provenance: 0 }}
              bundle={mkBundle(0.1, 0.1)}
              onReply={() => {}}
              onOpen={() => {}}
              replyOpacity="{{lockOpacity}}"
              target="“The long way home” — @ada"
              onOpenTarget={() => {}}
              menuItems={readerCommentCardMenu("ada")}
              node="commentCard"
              id={ADA_COMMENT_ID}
            />
          </div>
          {/* Two comments still settling (`settling-two`): the first comment
              too, signed before the second, so it stands under it, its age
              `3m`. */}
          <div style={{ display: "{{firstSettling}}" }} data-node-chip="comments" data-node-key="settling-two">
            <CommentCard
              author={ADA}
              content="The glovebox camera earns its keep. This is the print from 2019 that almost catches it."
              timestamp="3m"
              pending
              license={{ attribution: 0, provenance: 0 }}
              onReply={() => {}}
              onOpen={() => {}}
              replyOpacity="{{lockOpacity}}"
              target="“The long way home” — @ada"
              onOpenTarget={() => {}}
              menuItems={readerCommentCardMenu("ada")}
              node="commentCard"
              id={ADA_COMMENT_ID}
            />
          </div>
          <div style={{ display: "{{secondLive}}" }} data-node-chip="comments" data-node-key="some">
            <CommentCard
              author={ADA}
              content="Low tide is kinder to the rubbings than noon ever was."
              timestamp="4d"
              license={{ attribution: 0, provenance: 0 }}
              onReply={() => {}}
              onOpen={() => {}}
              replyOpacity="{{lockOpacity}}"

              target="{{targetLine}}"
              onOpenTarget={() => {}}
              {...TAGGED_COMMENT_LINE}
              menuItems={readerCommentCardMenu("ada")}
              node="commentCard"
              id={ADA_SECOND_COMMENT_ID}
            />
          </div>
          {/* The same comment with the thread's two pictures and with its clip
              (round 64, seam 424; `TagPage`'s `comment` = `pictures` / `clip`,
              `REPLY_MEDIA_*`): the one comment card draws its media on every
              host, so `commentCard.media` and its parts register here too. */}
          {[["pictures", "secondPictures", REPLY_MEDIA_PICTURES], ["clip", "secondClip", REPLY_MEDIA_CLIP]].map(([value, hole, media]) => (
            <div key={value} style={{ display: `{{${hole}}}` }} data-node-chip="comments" data-node-key={value}>
              <CommentCard
                author={ADA}
                content="Low tide is kinder to the rubbings than noon ever was."
                timestamp="4d"
                media={media}
                license={{ attribution: 0, provenance: 0 }}
                onReply={() => {}}
                onOpen={() => {}}
                replyOpacity="{{lockOpacity}}"
                target="{{targetLine}}"
                onOpenTarget={() => {}}
                {...TAGGED_COMMENT_LINE}
                menuItems={readerCommentCardMenu("ada")}
                node="commentCard"
                id={ADA_SECOND_COMMENT_ID}
              />
            </div>
          ))}
          {/* The same comment removed by its author: the thread's removed
              comment (`CommentRemoved`), the mark in the words' place, author,
              age, reply and pointer kept, the license gone with the payload. */}
          {[["removed", "secondRemoved", "author"], ["moderated", "secondModerated", "illegal"], ["operator", "secondOperator", "operator"], ["unknown", "secondUnknown", "unknown"]].map(([value, hole, reason]) => (
            <div key={value} style={{ display: `{{${hole}}}` }} data-node-chip="comments" data-node-key={value}>
              <CommentCard
                author={ADA}
                timestamp="4d"
                redacted={{ reason, when: "2h" }}
                menuItems={readerCommentCardMenu("ada")}
                onReply={() => {}}
                replyOpacity="{{lockOpacity}}"
                target="{{targetLine}}"
                onOpenTarget={() => {}}
                node="commentCard"
                id={ADA_SECOND_COMMENT_ID}
              />
            </div>
          ))}
          <ProfileTabNextPage />
        </div>
        <div style={{ flex: 1, overflow: "hidden", display: "{{noneShown}}", flexDirection: "column", padding: "8px 16px 0" }}>
          <EmptyState title="Nothing here yet." node="empty" />
        </div>
        <ProfileTabFirstPage kind="comments" />
        </div>
      </div>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
      <div style={{ display: "{{lockedLine}}" }}>
        <Snackbar message="You can comment once you're in." node="snackbar" />
      </div>
    </>
  );
}
