/* THE POST, ON ITS OWN (readme §13, the reel round). The surface a search
   result, a chronicle row and a picture's tap have all been opening since the
   canvas was wired, drawn at last: the detail view with nothing over it. The
   comments sheet's board (Comments · the thread) is this screen with the sheet
   raised, which is why the anatomy here is exactly that one's.

   The header owns the one overflow; the card's own dot yields to it. The
   affordance row gains SHARE, after the stance, the score and the count — a
   glyph, no number, one tap to the platform's own sheet.

   Tapping the media here opens the FULLSCREEN VIEWER: on a card the same tap
   opens the post, because a reader scrolling is choosing between posts, but the
   reader who is already here came to look.

   THE OPINIONS ROW IS THE DETAIL'S OWN (backlog item 55, the score-and-opinions
   round): a quiet count under the tags line, opening the sheet that lists who
   holds one. It is drawn from the post's own count, so every board that draws
   this surface draws it too.

   AND `Cited by 4` UNDER IT (the topic round, 2026-09-14) — the inbound mirror,
   in the same register and for the same reason. The tags line above says what
   this post points AT; this says what points BACK. Two lists, two counts,
   neither folded into the other: the references count is the tags-and-
   references sheet's length and stays exactly that.

   THE DETAIL HOLDS WHAT WAS OPENED (jakob 2026-10-09, seam 120; the
   `read` chip's `changed`, 2026-10-12). When a fresh read finds the post — or
   its tags or citations — changed since the detail opened, one line stands
   between the header and the post, `Edited since you opened it`, a
   line that is its own door, and the tap swaps the newest in place. A redaction never
   waits behind it.

   A CALIBRATION SCREEN (design ⇄ impl seam 002): `NODE` registers the board,
   so its named elements carry `postDetail.…` data-node paths into the built
   board and `nodes.json`. The line is `newerVersion`.

   THE `pick` CHIP DRAWS A KEPT PICK on the post (round 27, seam 252;
   `PickCopies`): `key` and `review` add the stance control's `pending` line
   to `card` as the feed's `PadPending` and `PadPendingReview` draw it.

   THE TWO PICK STATES ARE DRAWN SCROLLED (round 29, jakob's review: the line
   stood below the frame, under the bar). The page is carried up 160px, the
   way `FeedScrolled` carries its list and `CommentsSheet`'s `scrolledBy` its
   thread — a zero-height spacer at the column's head pulling everything under
   it up, so the post is entered mid-way and its affordance row, the `pending`
   line under the stance, and the card's foot stand above the bar. `none`
   stays the page at rest.

   THE `read` CHIP'S `refresh-failed` (round 83, part g; jakob 2026-12-04,
   question 9): a refresh that did not come with the post on screen says the
   feed's refresh shape (`Feed`'s `load` = `refresh-failed`) with the post's
   noun, `Can't reach the server — this post can't load right now.` with
   `Retry`, directly above the post, which stays readable and live under it.
   Named `refreshFault` and its `retry`, the feed's names, keyed by the
   chip's value.

   TWO TRUE LINES BOTH STAND (jakob 2026-12-09, question 5): the `read`
   chip's `changed-refresh-failed` draws a failed refresh while `Edited since
   you opened it` waits, in the order header, the edited line, the failed
   refresh's line, the post. The refresh line is drawn a second time, keyed
   by this value, as a chip copy of the same nodes. The two lines stand
   close (jakob 2026-12-10: "we dont need that big of a gap between them"):
   the refresh line's box 4px under the edited line's 48px row, the house's
   gap for two stacked notice lines (`RowSigning`'s `two-acts`). On a video post both lines
   stand under the header, above the clip (question 7; the law's, not drawn
   on `PostDetailVideo`).

   THE `counts` CHIP (jakob 2026-12-29, answers 147, point 5): a count that
   cannot be read leaves its line without the number, `Opinions on this` and
   `Cited by`, each still the door to its sheet. `unread` is both,
   `opinions-unread` the first alone, the other keeping its number. Both
   are drawn scrolled, as the pick states are, the lines standing below the
   frame at rest. */
const PICK_SCROLL = 160;
/* A GUEST'S PAGE (the `reader` chip): the post's anchor speaks the borrowed
   view's name, its hollow face the same for both readers. */
export const NODE = "postDetail";
export const PROPS = { read: { editor: "enum", options: ["as-opened", "changed", "refresh-failed", "changed-refresh-failed"], default: "as-opened" }, counts: { editor: "enum", options: ["read", "unread", "opinions-unread"], default: "read" }, ...PICK_CHIP, ...READER_CHIP };
export const VALS = `newerVersion: this.props.read === "changed" || this.props.read === "changed-refresh-failed" ? "block" : "none", refreshFailedShown: this.props.read === "refresh-failed" ? "block" : "none", bothShown: this.props.read === "changed-refresh-failed" ? "block" : "none", pickScrolled: this.props.pick === "none" && this.props.counts === "read" ? "none" : "block", opinionsLine: this.props.counts === "read" ? "9 opinions on this post" : "Opinions on this", citedByLine: this.props.counts === "unread" ? "Cited by" : "Cited by ${CITING_ARTIFACTS.length}", ${PICK_VALS}, ${READER_VALS}, ${readerNames([["readerPostName", "this post", undefined, undefined]])}`;
export function Screen() {
  return (
    <>
      <DetailHeader items={READER_POST_MENU} node="header" />
      <DetailColumn>
        {/* The column's gap rides under the spacer, so it is pulled back too. */}
        <div aria-hidden="true" style={{ display: "{{pickScrolled}}", flex: "none", height: 0, marginTop: -(PICK_SCROLL + 12) }} />
        <EditedSinceLine node="newerVersion" display="{{newerVersion}}" />
        <div style={{ display: "{{refreshFailedShown}}", padding: "8px 16px 0" }} data-node-chip="read" data-node-key="refresh-failed">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }} data-node="refreshFault">
            <TransportError message="Can't reach the server — this post can't load right now." />
            <Button variant="outline" size="sm" node="retry">
              Retry
            </Button>
          </div>
        </div>
        {/* Under the edited line at the stacked lines' 4px (`RowSigning`'s
            `two-acts`), the column's 12px taken back. */}
        <div style={{ display: "{{bothShown}}", padding: "0 16px", marginTop: "calc(var(--space-1) - 12px)" }} data-node-chip="read" data-node-key="changed-refresh-failed">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }} data-node="refreshFault">
            <TransportError message="Can't reach the server — this post can't load right now." />
            <Button variant="outline" size="sm" node="retry">
              Retry
            </Button>
          </div>
        </div>
        <PickCopies
          draw={(pick) => (
            <PostCard
              {...MIRA_GALLERY_POST}
              variant="detail"
              opinions="{{opinionsLine}}"
              onOpenOpinions={() => {}}
              citedBy="{{citedByLine}}"
              onOpenCitedBy={() => {}}
              {...pick}
              stanceVantageHoles={pick.stancePendingPick ? undefined : { label: "{{readerPostName}}" }}
              node="card"
            />
          )}
        />
      </DetailColumn>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
