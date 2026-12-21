/* The did-not-land notice (Q38) — a calm card in the member's shell.

   THE `reader` CHIP'S `applicant` (jakob 2026-11-13, N1): `Open the draft`'s only
   destination is the composer, an act, so an applicant meets it at the
   disabled opacity, still tappable, answering `You can post once you're in.`
   in the feed's snackbar (copy-voice, *The applicant lock, one rule*).

   REGISTERED under `Feed`'s prefix and body names (round 83, part c; seam
   564, 7), as the feed's other head cards are: the notice `didntLand`, the
   head card `DidntSign`'s door is named after (`didntSign`), and its
   `dismiss` and `openDraft`; the feed's `snackbar`. The band, the post and
   the nav are wired on `Feed`.

   THE `kind` CHIP draws the card each family's notice wears (round 88, D5;
   jakob 2026-12-11, backlog 398; the three titles jakob 2026-12-16): an act
   that is not a post, a `Didn't sign` row of its kind once it expires
   included, gets the same card titled for its family, its body naming what
   the act was about and then `couldn't finish settling. Nothing was signed.`
   (`ComposeExpired.md`), with `Dismiss` alone, no draft being promised. The
   bodies are copy-voice's (*A post that didn't land*); the walk-back's and
   the kept picks' (and the picks' singular, `Your kept pick couldn't …`)
   jakob 2026-12-16. One card, its words swapped
   through holes, so the paths stay the post's; `Open the draft` stands on the
   post's card only.

   KEYED BY POSITION (round 88, seam 688): two or more cards stand at once,
   newest first (`ComposeExpired.md`), and two can share a kind (two comments
   that expired), so `didntLand` is keyed by its place among them, counted
   from 1, as `DidntSign`'s rows are; the board draws the newest, `1`. */
export const NODE = "feed";
export const PROPS = {
  reader: { editor: "enum", options: ["member", "applicant"], default: "member" },
  kind: { editor: "enum", options: ["post", "comment", "edit", "opinion", "vouch", "walk-back", "picks", "profile"], default: "post" },
};
export const VALS = `expiredPlainShown: this.props.kind === "opinion" || this.props.kind === "vouch" ? "none" : "inline", expiredOpinionShown: this.props.kind === "opinion" ? "inline" : "none", expiredVouchShown: this.props.kind === "vouch" ? "inline" : "none", lockOpacity: this.props.reader === "applicant" ? "var(--state-disabled)" : "1", lockedLine: this.props.reader === "applicant" && this.props.kind === "post" ? "block" : "none", openDraftShown: this.props.kind === "post" ? "contents" : "none", expiredTitle: this.props.kind === "comment" ? "Your comment didn't land" : this.props.kind === "edit" ? "Your edit didn't land" : this.props.kind === "opinion" ? "Your opinion didn't land" : this.props.kind === "vouch" ? "Your vouch didn't land" : this.props.kind === "walk-back" ? "Your walk-back didn't land" : this.props.kind === "picks" ? "Your picks didn't land" : this.props.kind === "profile" ? "Your profile change didn't land" : "Your post didn't land", expiredBody: this.props.kind === "comment" ? "Your comment on \\"The long way home\\" couldn't finish settling. Nothing was signed." : this.props.kind === "edit" ? "Your edit of \\"Salt maps of the coast road\\" couldn't finish settling. Nothing was signed." : this.props.kind === "walk-back" ? "Your walk-back on \\"The long way home\\" couldn't finish settling. Nothing was signed." : this.props.kind === "picks" ? "Your 4 kept picks couldn't finish settling. Nothing was signed." : this.props.kind === "profile" ? "Your profile change couldn't finish settling. Nothing was signed." : "\\"Salt maps of the coast road\\" couldn't finish settling. Nothing was signed — your draft is saved."`;
export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter node="filterTrigger" />} node="band" />
      <FeedList>
        {/* A kind whose body names a person draws it once per state, so the
            card sees the handle and keeps it one unit (the long-names law,
            case 3); the others keep the hole. */}
        <TaskCard
          title="{{expiredTitle}}"
          body={
            <>
              <span style={{ display: "{{expiredPlainShown}}" }}>{"{{expiredBody}}"}</span>
              <span style={{ display: "{{expiredOpinionShown}}" }}><NameInText text="Your opinion of @ada couldn't finish settling. Nothing was signed." /></span>
              <span style={{ display: "{{expiredVouchShown}}" }}><NameInText text="Your vouch for @rafa couldn't finish settling. Nothing was signed." /></span>
            </>
          }
          node="didntLand"
          nodeKey="1"
        >
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button variant="text" size="sm" node="dismiss">
              Dismiss
            </Button>
            <div style={{ display: "{{openDraftShown}}" }}>
              <Button size="sm" style={{ opacity: "{{lockOpacity}}" }} node="openDraft">Open the draft</Button>
            </div>
          </div>
        </TaskCard>
        <PostCard {...ADA_POST} bundle={mkBundle(0.1, 0.1)} node="card" />
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
      <div style={{ display: "{{lockedLine}}" }}>
        <Snackbar message="You can post once you're in." node="snackbar" />
      </div>
    </>
  );
}
