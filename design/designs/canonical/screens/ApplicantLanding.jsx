/* APPROVED, AND THE REGISTRATION STILL LANDING (jakob 2026-10-01, the
   applicant's life round). Between @mira's approval and the record landing,
   the reader's device runs the registration's signing handshake on its next
   open, and the record then takes its moment to confirm (auth.md, *Approval
   and landing*; web.md's loop calls the state "landing awaited"). The copy
   existed with no board: `Your registration is landing`.

   IT IS `ApplicantWaiting`'S BOARD WITH THE CARD FLIPPED, the way
   `ApplicantRejected` is — the same band, the same borrowed feed, the same
   bar, numbered to the number. The card names something a machine is doing,
   so it carries NO CONTROL: nothing the reader taps changes it, and a button
   would claim otherwise. The moment the record lands the card flips live to
   `VouchBack`'s vouch card, where the reader is standing — no reload, no tap.

   THE KEY-ABSENT VARIANT (the `keyAt` chip). The handshake needs the key, so
   with the key on another device the landing waits for that device's next
   open — indefinitely, if the reader never opens it. The card says so, once,
   instead of promising a moment that will not come here.

   AND IT OFFERS THE RESTORE, QUIETLY (jakob 2026-10-02). Restoring the key
   here genuinely lets the registration land here, so the variant carries
   `Restore the key` in `TaskCard`'s secondary dress — outlined, left-aligned,
   the way `Got it` sits on the waiting card — opening `Restore`. The card with
   the key here keeps no control: there the machine needs nothing.

   REGISTERED under the feed's own prefix (round 7), named as
   `ApplicantRejected` names the same shell: the card is `application`; the
   key-absent variant's door is `restore`, and its `body`, elements the
   `keyAt` chip shows or hides: the card with the key here is its title alone.

   THIS DEVICE REFUSED TO SIGN WHAT THE SERVER SENT (jakob 2026-11-30, 16d;
   the feed-moments proposal's section 4b) is the `signing` chip's
   `refused`: a refusal the device's own signer makes reads as an answered
   refusal, and a card says it last on the card — `That didn't go through.`
   with `Retry` at its end, a card's line for an act on it (`SigningPending row`, as
   `ApplicantFeed`'s `attachFault`), in the ink the card's register scopes
   (`TaskCard`, round 70). The title stays. Named `fault`. */
export const NODE = "feed";
export const PROPS = { keyAt: { editor: "enum", options: ["here", "elsewhere"], default: "here" }, signing: { editor: "enum", options: ["landing", "refused"], default: "landing" } };
export const VALS = `refusedShown: this.props.signing === "refused" ? "block" : "none", landingBody: this.props.keyAt === "elsewhere" ? "Your key was made on another device — open CoGra there, or restore the key to land here." : "", bodyShown: this.props.keyAt === "elsewhere" ? "block" : "none", restoreDoor: this.props.keyAt === "elsewhere" ? "inline-flex" : "none"`;

export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter node="filterTrigger" />} node="band">
        <BorrowedViewBand
          handle="mira"
          displayName="Mira Voss"
          avatarSrc="inviter.jpg"
          line="Browsing from @mira's view."
          node="borrowedViewBand"
        />
      </CograBand>
      <FeedList>
        <TaskCard title="Approved — your registration is landing" body="{{landingBody}}" bodyDisplay="{{bodyShown}}" node="application">
          <Button variant="outline" selfStart style={{ display: "{{restoreDoor}}" }} node="restore">
            Restore the key
          </Button>
          <div style={{ display: "{{refusedShown}}" }} data-node-chip="signing" data-node-key="refused">
            <div data-node="fault">
              <SigningPending row message="That didn't go through." onRetry={() => {}} />
            </div>
          </div>
        </TaskCard>
        <PostCard {...ADA_POST} signedIn={false} stanceOpacity="var(--state-disabled)" node="card" />
        <PostCard {...TOBIAS_POST} signedIn={false} stanceOpacity="var(--state-disabled)" node="card" />
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline composeOpacity="var(--state-disabled)" node="bottomBar" />
    </>
  );
}
