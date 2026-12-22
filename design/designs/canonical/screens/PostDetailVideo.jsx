/* A VIDEO POST'S DETAIL VIEW (readme §13, the reel round), for a clip WIDER
   THAN TALL only (round 88; jakob 2026-12-16, point 5h): a square or vertical
   clip's post has no page of its own, every door to it opening the stream on
   the clip. Reached by the ordinary tap on a landscape clip from any card, and
   by every other door to such a post. The board draws @tobias's canoe
   crossing, the tree's landscape clip at 16:9 (`TOBIAS_CANOE_POST`, the clip
   `FeedShapes` and the rotated viewer carry), with the opinions @mira's clip
   held, so the page's opinions line stands to be drawn.

   THE CLIP STANDS ABOVE THE CARD, not inside it — which is why the author chip
   leads the card rather than the screen. On every other surface the chip sits
   above the content; here the content the reader is already watching sits
   above everything, and the card beneath it is the post as it always reads.

   THE CLIP SCROLLS WITH THE PAGE (readme §13, the clip detail rulings). It is
   the head of the detail's column, flush on the card, and the board draws the
   page at its top. Opening the detail started it — the open is the gate, so it
   is drawn playing — and scrolled out of view it plays on.

   THE TRANSPORT IS REAL HERE: play/pause and a timeline that takes a tap
   anywhere or a drag along it, uniform for every clip. The chrome auto-hides and
   a tap on the video reveals it — drawn revealed, because a board of the hidden
   state is a board of a video.

   TAPPING THE CLIP opens the fullscreen viewer, as the transport's own toggle
   does, and turning the phone to landscape does it too. */
const CANOE_DETAIL_POST = { ...TOBIAS_CANOE_POST, media: [CLIP_CANOE], opinions: MIRA_CLIP_POST.opinions };

/* THE LEGAL DOORS (jakob 2026-12-22): a guest's page (the `reader` chip) ends
   with `LegalDoors`, above the bottom bar. */
export const PROPS = READER_CHIP;
export const VALS = READER_DOORS_VALS;
export function Screen() {
  const { media, ...post } = CANOE_DETAIL_POST;
  return (
    <>
      <DetailHeader items={READER_POST_MENU} />
      <DetailColumn>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <DetailClip item={media[0]} elapsed="0:26" duration="1:12" progress={0.36} />
          <PostCard {...post} variant="detail" onOpenOpinions={() => {}} />
        </div>
        <LegalDoors shown="{{doorsShown}}" />
      </DetailColumn>
      <BottomNav active="feed" slots={ALL_SLOTS} inline />
    </>
  );
}
