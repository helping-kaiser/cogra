/* THE SENSITIVE VARIANT OF THE VIDEO POST'S DETAIL VIEW (jakob 2026-09-24,
   the detail clip's veil face). Reached as `PostDetailVideo` is, for a clip
   wider than tall only (round 88; jakob 2026-12-16, point 5h), and drawn on
   the same landscape post, but the post itself is sensitive and unrevealed.

   THE VEIL COVERS THE BODY AS ONE. Title and topics stay readable — that is
   `SensitiveVeil`'s own law, not something this board re-decides — while the
   clip and the card's own body sit behind their veil faces. The clip veils in
   its own place at the head of the column, scrolling with the page as it does
   unveiled.

   ONE `SensitiveScope` spans the clip and the card: the reveal is per post, so
   the one tap that answers for the card's own body is meant to answer for the
   clip above it too. The unveil tap asks first (`ShowSensitiveConfirm`, jakob
   2026-12-04, V1), and the window's answer reveals the clip and the card together,
   and the screen becomes `PostDetailVideo`.

   THE AUTHOR'S REASON FITS THE CLIP IT VEILS (round 88; jakob 2026-12-16,
   point 16, "any line is fine"): @tobias's canoe crossing on open water,
   so his warning names what a viewer may not want to watch on it. */

const SENSITIVE_CANOE_CLIP = { reason: "A near capsize halfway across." };

const CANOE_DETAIL_POST = { ...TOBIAS_CANOE_POST, media: [CLIP_CANOE], opinions: MIRA_CLIP_POST.opinions };

export function Screen() {
  const { media, ...post } = CANOE_DETAIL_POST;
  return (
    <SensitiveScope>
      <DetailHeader items={READER_POST_MENU} />
      <DetailColumn>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <DetailClip item={media[0]} elapsed="0:26" duration="1:12" progress={0.36} sensitive={SENSITIVE_CANOE_CLIP} />
          <PostCard {...post} variant="detail" sensitive={SENSITIVE_CANOE_CLIP} onOpenOpinions={() => {}} />
        </div>
      </DetailColumn>
      <BottomNav active="feed" slots={ALL_SLOTS} inline />
    </SensitiveScope>
  );
}
