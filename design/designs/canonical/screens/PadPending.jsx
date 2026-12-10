/* A PICK KEPT PENDING — the anatomy of what `PadKeyAbsent`'s "Keep it
   pending, restore later" leaves behind (the key-loss round). A reference
   plate: it draws one state of `KeyElsewhere`'s feed so the anchor can be
   read, and it is wired nowhere — the shell's controls are `KeyElsewhere`'s.

   THE ANCHOR WEARS THE PICK, NOT THE BUNDLE. Nothing was signed, so the
   bundle behind the post is what it was; but the reader chose a face and kept
   it, and an anchor still showing the resting face would say the pick was
   lost. So the face is the kept pick's, and `PendingMarker`'s quiet line
   under it says what it waits on — `Waiting for your key`, never `Still
   settling`, which means signed and not yet ordered. Tapping the face opens
   `PadKeyAbsent` again, holding the kept pick.

   ONCE THE KEY IS BACK THE LINE FOLLOWS IT (jakob 2026-10-02, kept picks 1).
   A review left unsigned leaves the pick waiting on the reader: the line
   reads `Waiting for your review` (`StanceControl`'s `pendingReview`), and
   the face's tap opens `KeptPicksReview`, never the old key notice — the
   twin plate `PadPendingReview` draws it. If the key goes again, the plate
   drawn here owns the anchor once more.

   THE LIFECYCLE OF A KEPT PICK (`PadKeyAbsent` carries it in full): it lives
   on this device only, survives a restart, and waits beside any other kept
   picks until the key is restored — then they sign together, in one batch
   the reader reviews first (`KeptPicksReview`, then `KeptPicksSeal`).

   THE LINE STANDS IN THE CARD'S ROW-LINE SLOT (jakob 2026-12-07, point 2
   (a): "breaking the alignement of the ation row always looks janky"):
   under the action row, the face level with the score, the comments and the
   share (`PostCard`, `StanceControl`'s `lineBelow`).

   REGISTERED under the `feed` prefix (seam 248), named as `KeyElsewhere`;
   the anchor's line is `card.actionRow.stance.pending`. */
export const NODE = "feed";
export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter node="filterTrigger" />} node="band" />
      <FeedList>
        <TaskCard
          tone="notice"
          title="Your key isn't on this browser"
          body="Restore it with your recovery code to post, vouch, and act. Until then, anything you sign waits as pending."
          node="keyCard"
        >
          <div style={{ display: "flex" }}>
            <Button variant="inverse" size="sm" node="restore">Restore the key</Button>
          </div>
        </TaskCard>
        <PostCard {...ADA_POST} stancePendingPick={{ pDirected: 0.1, pInterest: 0.1 }} node="card" />
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
