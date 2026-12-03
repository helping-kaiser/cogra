/* AN ACT SENT AND CLOSED ON: ITS WAIT WHERE IT LANDS, ITS FAILURE ON ONE PAGE
   (jakob 2026-11-11: "b) sounds best please go for this option first" —
   Close on every signing surface; jakob 2026-11-30, 16b + 22: one page for
   everything that did not sign, a card at the feed's head its door).
   A reference plate, like `RowSigning`: wired nowhere, the shells' controls
   are `Feed`'s and `ReplySettled`'s.

   ONCE A COMMIT IS PRESSED THE ACT IS DONE, AND CLOSE ONLY LEAVES. The seal,
   the reply's seal and the edits read `Close` from the press; the surface
   goes and the act goes on. So the reader must still be told how it ends —
   never on the snackbar, which carries confirmations only.

   THE PATTERN, IN TWO PARTS:
   · THE WAIT stands where the act will show, in the pending marker's quiet
     register (`PadFailed`'s `closed`). Signed
     acts wait for their signature, so nothing is drawn as landed before it
     is taken: a post or a reply that has no card yet is named by its own
     commit's in-flight label, `Signing and publishing…` or `Signing
     comment…`; an edit's card is already there, so its line is the row's
     bare `Signing…`. Taken, the line goes, the card stands wearing `Still
     settling`, and the snackbar confirms, as each seal's landing does.
   · THE FAILURE goes to `DidntSign`: the wait ends, the place stands as it
     was, the act is a row there with its own `Retry`, which asks the same
     signing again, and the feed's head carries the door card, `1 thing
     didn't sign.` with `Review`, as long as a row is on the page. `failed`
     draws that for every act: the feed, the door card at its head — and for
     an edit, the edited card standing as it was beneath it.

   `act` picks the act and `moment` its two ends before the answer:
   · post — the feed's head, above the first card, where the post's settling
     card will stand. Its draft stays on the device until the signature is
     taken, so after a failure New post leads with the draft card, and
     Continue resumes it (`ComposeDraft`).
   · reply — the thread, on the parent it answers, in the slot `ReplySettled`
     draws the new card in; the branch opens as the landing opens it.
   · edit — the edited card itself, the reader's own post in the feed,
     unchanged until the edit is taken.
   · profile — a profile or picture change (`ProfileEditSeal`, `AvatarSeal`;
     round 41, jakob 2026-11-11, S3 (a)): the profile's own head, which stands
     as it was until the change is taken, the line under it in the edit's
     word, `Signing…`.

   REPLIES AND EDITS KEEP NO DRAFT (jakob 2026-11-11, S2: "fine"): after a
   failure, the `Retry` on their row is the way back; only a post's draft
   stays on the device. */
export const FRAME = { width: 390, height: 844 };
export const PROPS = {
  act: { editor: "enum", options: ["post", "reply", "edit", "profile"], default: "post" },
  moment: { editor: "enum", options: ["signing", "failed"], default: "signing" },
};
export const VALS = `feedShown: this.props.moment === "failed" || this.props.act === "post" || this.props.act === "edit" ? "block" : "none", profileShown: this.props.act === "profile" && this.props.moment === "signing" ? "block" : "none", threadShown: this.props.act === "reply" && this.props.moment === "signing" ? "block" : "none", postSigningShown: this.props.act === "post" && this.props.moment === "signing" ? "block" : "none", failedShown: this.props.moment === "failed" ? "block" : "none", editShown: this.props.act === "edit" ? "block" : "none", editSigningShown: this.props.act === "edit" && this.props.moment === "signing" ? "block" : "none"`;

/* The line stands at a card's inset, under the card it belongs to (or, for a
   post, where its card will stand), one line by the row rule. */
const LINE = { padding: "var(--space-2) var(--space-4) var(--space-3)" };

export function Screen() {
  return (
    <>
      <div style={{ display: "{{feedShown}}" }}>
        <CograBand trailing={<FeedFilter />} />
        <FeedList>
          <DidntSignCard shown="{{failedShown}}" />
          <div style={{ display: "{{postSigningShown}}", ...LINE }}>
            <PendingMarker label="Signing and publishing…" />
          </div>
          <div style={{ display: "{{editShown}}" }}>
            <PostCard {...SOL_POST} menuItems={OWN_POST_MENU.filter((row) => row !== LICENSE_ROW)} />
            <div style={{ display: "{{editSigningShown}}", ...LINE }}>
              <PendingMarker label="Signing…" />
            </div>
          </div>
          <PostCard {...TOBIAS_POST} bundle={mkBundle(0.1, 0.1)} />
          <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} />
        </FeedList>
        <BottomNav active="feed" slots={ALL_SLOTS} inline />
      </div>
      <div style={{ display: "{{threadShown}}" }}>
        <div>
          <ThreadDetail />
          <CommentsThreadSheet afterClose="signing" scrolledBy={12} />
        </div>
      </div>
      <div style={{ display: "{{profileShown}}" }}>
        <ProfileOwnBody
          headLine={
            <>
              <div style={LINE}>
                <PendingMarker label="Signing…" />
              </div>
            </>
          }
        />
      </div>
    </>
  );
}
