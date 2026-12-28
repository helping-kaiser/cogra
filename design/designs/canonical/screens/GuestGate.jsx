/* Guest gate · the ask — the pattern behind every account-needing slot
   (readme §13, patterns). A guest who reaches for a stance, a post, a
   profile, or the chats gets THIS, never a bounce — and so does every other
   slot that needs an account (jakob 2026-10-01): a menu's Save, Cite,
   Mention and Hide rows (a menu closes first), `Message`, and the comment
   sheet's foot and its `Reply`, and a sensitive post's veil, its `Show` or
   its face (jakob 2026-12-04, V3; the ask unchanged, 2026-12-21, O-V2 (a)).
   Share and the license terms stay open,
   because reading needs no account. The read stays exactly
   where it was, under the wash, and the reader picks. Keep browsing closes
   the ask and gives the screen back; Sign in or join is the one committing
   action here and wears the filled button.

   The board draws the borrowed view whole beneath the ask, because the point
   of the pattern is what is NOT taken away. Everything under the scrim is
   inactive while it is open — the board is scanExempt on that account, and
   only the ask's own pair carries a number.

   THE AFFIRMATIVE KNOWS WHAT THE READER HOLDS (jakob 2026-10-01, audit
   K3.6). A visitor who arrived through a live invite link goes straight to
   `Join` with the link in hand, and one whose link no longer works to
   `JoinInvalid`; only a visitor with no link goes to `SignIn`. The words stay
   `Sign in or join` — `Join` carries its own way to sign in. Over the ask
   page (`VouchAsk`), a guest who signs in comes back to the ask (audit
   K3.8). */
/* THE LEGAL DOORS (jakob 2026-12-23): `LegalDoors` is the ask's last line,
   under its two answers, for every screen the ask opens over. The page
   beneath the scrim carries none.

   REGISTERED under the `guestGate` prefix: the line `legal` and its three
   doors. The page beneath carries no name. */
export const NODE = "guestGate";
export function Screen() {
  return (
    <>
      <CograBand bell={false} trailing={<FeedFilter />}>
        <BorrowedViewBand handle="mira" displayName="Mira Voss" avatarSrc="inviter.jpg" actionLabel="Sign in or join" />
        <ApkLine />
      </CograBand>
      <FeedList>
        <PostCard {...ADA_POST} signedIn={false} targetLabel="this post" />
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline />
      <JoinPrompt foot={<LegalDoors place="ask" />} />
    </>
  );
}
