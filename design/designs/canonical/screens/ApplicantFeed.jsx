/* Applicant days, first steps — the application rides the feed as cards.

   THE VERIFY CARD PRINTS THE ADDRESS (jakob 2026-10-01, audit K3.2). A reader
   who mistyped their email at Join finds out here, and only if the card names
   it — `DeleteAccountMail`'s rule, from `ChangeEmail`. `Wrong address?` is the
   way out the two-sided change cannot give an unverified account: the old
   address's code would go to an address that never receives it, so the
   applicant changes it with the new address alone (auth.md, *Email change*,
   the unverified carve-out) on `ApplicantEmail`.

   THE CONSEQUENCE IS SAID ONCE, HERE (jakob 2026-10-01, audit K3.3). An
   account nobody verifies is reaped after seven days (jakob 2026-10-02: a day
   is short enough for a mail outage on our side to cost accounts), and the
   loss is silent and total — so the card says it, in one line, as a
   consequence and not a clock: no figure ticks down, and no other surface
   repeats it. `VerifyExpired` keeps its reassurance to what is true.

   BOTH CARDS WEAR THE OLIVE (jakob 2026-10-02, the olive split): each is a
   step the applicant still owes, so each stands on the account-notice
   register (`TaskCard`'s `tone="notice"`), and the key's filled action is
   `inverse`.

   THE KEY CARD NAMES ITS PLATFORM (jakob 2026-10-05; the `wording` chip):
   `…needs a key on this browser…` on the web, `…needs a key in this app…`
   in the app. `Resend the link` answers with the sent-shape snackbar
   naming the address, the line `Wrong address?` already speaks.

   REGISTERED under the feed's own prefix (round 7), the shell named as
   `ApplicantRejected` names it. The two cards are `verifyCard` and `keyCard`,
   the vouch-back card's shape of name: the verify card's address line is
   `address`, `Wrong address?` is `wrongAddress`, the seven-day line `note` and
   `Resend the link` `resend`, as on `VerifyExpired`; the key card's button is
   `create`.

   A KEY THAT EXISTS AND IS NOT ATTACHED (round 66; jakob 2026-11-23, "Attach
   i guess and body is fine"; backlog 303) is the `keyCard` chip's `attach`:
   the applicant's own key, on this device, failed to reach the application.
   The key card stands in its place, titled `Attach your key`, its body naming
   the platform as the `wording` chip does — `Your key is on this browser. It
   hasn't reached your application yet.` on the web, `…is in this app…` in
   the app — and `Create my key` gives way to the house line `That didn't go
   through.` with `Retry` at its end, a card's line for an act on it
   (`SigningPending row`, `NetworkError.md`), named `attachFault`. On
   the olive the line and its `Retry` read in the card's own ink, never the
   error colour (`TaskCard`'s `NOTICE_INKS`).
   `create` is the card for a key not yet made.

   THE `didntSign` CHIP: an applicant's acts can fail after Close too, so the
   door to `DidntSign` stands here as on `Feed` — the last of the head cards,
   under the applicant's own, on the feed card's ground (jakob 2026-11-30, 16b
   + 22). The registration's own handshake keeps its landing card
   (`ApplicantLanding`) and is never a row there.

   THE APPLICATION'S OWN READ (jakob 2026-11-30, 16d: "why should we create
   extra words for the applicant?"; the feed-moments proposal's section 4).
   Checking says nothing of its own — the feed's own wait is the screen's one
   wait — and offline says nothing of its own either: the feed's fault line
   says it once. A server fault on the read is the `application` chip's
   `failed`: the quiet row `That didn't go through.` with `Retry` ending it,
   in the cards' place, the profile tab fault's shape (never the error
   colour), named `applicationFault` and its `retry`.

   THE `verify` CHIP (jakob 2026-12-11; jakob 2026-12-16, point 18, R1):
   `failed` draws `Resend the link` that did not go through, the house line
   `That didn't go through.` with `Retry` at its end in the button's place,
   in the card's own ink, as the key card's `attachFault` stands; `retrying`
   draws that `Retry` running: the line's place reads `Resending the link…`
   in the quiet voice (`SigningPending`'s `quiet` row) and `Retry` is gone,
   as a `Didn't sign` row's `Retry` waits. Both lines are `resendLine`, keyed
   by the chip's value; the failed one's `Retry` is `resendLine.retry`.

   THE `load` CHIP is the feed's own first page, `Feed`'s (`FeedFirstPage`),
   under the applicant's cards; the empty feed reads `Nothing here yet.`,
   since an applicant cannot post. */
export const NODE = "feed";
export const PROPS = {
  wording: { editor: "enum", options: ["browser", "app"], default: "browser" },
  keyCard: { editor: "enum", options: ["create", "attach"], default: "create" },
  didntSign: { editor: "enum", options: ["none", "one", "two"], default: "none" },
  application: { editor: "enum", options: ["read", "failed"], default: "read" },
  verify: { editor: "enum", options: ["rest", "failed", "retrying"], default: "rest" },
  ...FEED_LOAD_CHIP,
};
export const VALS = `keyCardTitle: this.props.keyCard === "attach" ? "Attach your key" : "Create your key", keyBodyAttachAppShown: this.props.keyCard === "attach" && this.props.wording === "app" ? "inline" : "none", keyBodyAttachWebShown: this.props.keyCard === "attach" && this.props.wording !== "app" ? "inline" : "none", keyBodyCreateAppShown: this.props.keyCard !== "attach" && this.props.wording === "app" ? "inline" : "none", keyBodyCreateWebShown: this.props.keyCard !== "attach" && this.props.wording !== "app" ? "inline" : "none",keyCreateShown: this.props.keyCard === "attach" ? "none" : "contents", keyFaultShown: this.props.keyCard === "attach" ? "block" : "none", applicationCardsShown: this.props.application === "failed" ? "none" : "contents", applicationFaultShown: this.props.application === "failed" ? "block" : "none", verifyResendShown: this.props.verify === "rest" ? "contents" : "none", verifyFailedShown: this.props.verify === "failed" ? "block" : "none", verifyRetryingShown: this.props.verify === "retrying" ? "block" : "none", ${DIDNT_SIGN_CARD_VALS}, ${FEED_LOAD_VALS}`;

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
        <div style={{ display: "{{applicationCardsShown}}" }}>
        <TaskCard tone="notice" title="Verify your email" node="verifyCard">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <span
              style={{
                minWidth: 0,
                overflowWrap: "anywhere",
                fontSize: "var(--text-body-medium)",
                fontWeight: "var(--text-body-medium--font-weight)",
                lineHeight: "var(--text-body-medium--line-height)",
                letterSpacing: "var(--text-body-medium--letter-spacing)",
              }}
              data-node="address"
            >
              Sent to noor@fieldmail.org
            </span>
            <InlineAction size="sm" onClick={() => {}} node="wrongAddress">
              Wrong address?
            </InlineAction>
          </div>
          <p
            style={{
              margin: 0,
              fontSize: "var(--text-body-small)",
              fontWeight: "var(--text-body-small--font-weight)",
              lineHeight: "var(--text-body-small--line-height)",
              letterSpacing: "var(--text-body-small--letter-spacing)",
              color: "var(--text-secondary)",
            }}
            data-node="note"
          >
            An account left unverified for seven days is removed — joining again then starts over.
          </p>
          <div style={{ display: "{{verifyResendShown}}" }}>
            <Button variant="outline" selfStart node="resend">
              Resend the link
            </Button>
          </div>
          <div style={{ display: "{{verifyFailedShown}}" }} data-node-chip="verify" data-node-key="failed">
            <div data-node="resendLine">
              <SigningPending row message="That didn't go through." onRetry={() => {}} retryNode="retry" />
            </div>
          </div>
          <div style={{ display: "{{verifyRetryingShown}}" }} data-node-chip="verify" data-node-key="retrying">
            <div data-node="resendLine">
              <SigningPending row quiet message="Resending the link…" />
            </div>
          </div>
        </TaskCard>
        {/* The body, drawn once per state so the card sees the inviter's
            handle and keeps it one unit (the long-names law, case 3). */}
        <TaskCard
          tone="notice"
          title="{{keyCardTitle}}"
          body={
            <>
              <span style={{ display: "{{keyBodyAttachAppShown}}" }}>Your key is in this app. It hasn&apos;t reached your application yet.</span>
              <span style={{ display: "{{keyBodyAttachWebShown}}" }}>Your key is on this browser. It hasn&apos;t reached your application yet.</span>
              <span style={{ display: "{{keyBodyCreateAppShown}}" }}><NameInText text="Your application needs a key in this app before @mira can approve it." /></span>
              <span style={{ display: "{{keyBodyCreateWebShown}}" }}><NameInText text="Your application needs a key on this browser before @mira can approve it." /></span>
            </>
          }
          node="keyCard"
        >
          <div style={{ display: "{{keyCreateShown}}" }}>
            <Button variant="inverse" selfStart node="create">
              Create my key
            </Button>
          </div>
          <div style={{ display: "{{keyFaultShown}}" }} data-node-chip="keyCard" data-node-key="attach">
            <div data-node="attachFault">
              <SigningPending row message="That didn't go through." onRetry={() => {}} />
            </div>
          </div>
        </TaskCard>
        </div>
        {/* The application's read answered with a fault: the quiet row in
            the cards' place, `Retry` ending the line (the profile tab's
            fault shape, never the error colour). */}
        <div style={{ display: "{{applicationFaultShown}}", padding: "0 12px" }} data-node-chip="application" data-node-key="failed">
          <p style={{ ...PROFILE_TAB_FAULT, padding: "0 4px" }} data-node="applicationFault">
            That didn&apos;t go through. <InlineAction size="sm" node="retry">Retry</InlineAction>
          </p>
        </div>
        <DidntSignCard />
        <FeedFirstPage empty="Nothing here yet." />
        <div style={{ display: "{{feedPostsShown}}" }}>
          <PostCard {...ADA_POST} signedIn={false} stanceOpacity="var(--state-disabled)" node="card" />
        </div>
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline composeOpacity="var(--state-disabled)" node="bottomBar" />
    </>
  );
}
