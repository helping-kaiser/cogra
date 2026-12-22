/* Sign in — the returning-member path off Main's borrowed view, Join, and
   every guest gate's "Sign in or join" (readme §13, entry). The link stack
   below the primary action stays flush with the screen's own gutter — plain
   text rows, not a second row of pill buttons.

   SIGN-IN LANDS WHEREVER APP-OPEN LANDS FOR THAT ACCOUNT (jakob 2026-10-01,
   audit K3.7). One rule, not a list to keep true: an account can be in
   any of the states the shells draw — a member with or without the key
   here, landed and not yet vouched back, in its deletion grace; an applicant
   with tasks left, waiting, turned down, or with the key made
   elsewhere — and signing in is just the app opening for it, so each state
   opens where an app-open in that state does. A pending security notice
   (`LogInPayload.reuseDetectedAt`) rides along to that landing as a card.
   A tripped login backoff answers here, as `SignInLimited`.

   REGISTERED under the `signIn` prefix (round 28, seam 254 A1), with
   `SignInError`, `SignInExpired` and `SignInLimited`, named as the credential
   family names its screens (`ChangePassword`): `title`, `body`, the fields
   `email` and `password`, the commit `commit`. The remember
   box is `forget`, as Settings names the same words' row; the four ways round
   it are `forgot`, `invite`, `browse` and `apk`. */
/* THE `lock` CHIP'S `refused` IS A DEVICE LOCK THE SERVER WOULD NOT ISSUE
   (jakob 2026-12-03, question 38): only `Don't remember this account on this
   device`, ticked, asks for a lock, so the box is ticked, the fields keep
   what was typed, and `Limit reached for now. Try again in a little while.` stands
   above `Sign in` in `SignInLimited`'s slot and voice, no `Retry`: trying
   again cannot help within the hour. The form is drawn unnamed beside the
   named one, so no path moves. */
/* THE ENTRANCE WEARS THE WASH (jakob 2026-12-21, N6): the full entry head
   (`EntryHead`) stands behind the header, the upper part of the screen on the
   brand wash with the walk still on it and the wordmark, and the body is laid
   on `surface` as a sheet over the wash's foot (`ENTRY_SHEET`). The head is
   decoration (L4): it names nothing and wraps no named element, so every
   path, number, word and order stays, and the fields keep their 32px under
   the title (L13). Its states, `SignInError`, `SignInExpired` and
   `SignInLimited`, wear the same look (L6). */
/* THE LEGAL DOORS (jakob 2026-12-22): `LegalDoors` ends the page, at the
   screen's bottom. */
export const NODE = "signIn";
/* THE WHOLE PAGE IS DRAWN (round 89): the entry head (jakob 2026-12-21, N6)
   lowers the form, so the board is drawn tall enough to show the scroll whole
   down to its last row, `Join`'s way. */
export const FRAME = { width: 390, height: 972 };
export const PROPS = { lock: { editor: "enum", options: ["issued", "refused"], default: "issued" } };
export const VALS = `issuedShown: this.props.lock === "refused" ? "none" : "flex", refusedShown: this.props.lock === "refused" ? "flex" : "none"`;
export function Screen() {
  return (
    <>
      <EntryHead strength="full" />
      <div style={{ position: "relative" }}>
        <PageHeader backHref="#" backLabel="Back" node="header" />
      </div>
      <div style={ENTRY_SHEET}>
        <h1
          style={{
            margin: 0,
            fontSize: "var(--text-headline-small)",
            letterSpacing: "var(--text-headline-small--letter-spacing)",
            lineHeight: "var(--text-headline-small--line-height)",
            fontWeight: "var(--text-headline-small--font-weight)",
          }}
          data-node="title"
        >
          Sign in to CoGra
        </h1>
        <div style={{ marginTop: 32, display: "{{issuedShown}}", flexDirection: "column", gap: 16 }}>
          <TextField id="signin-email" label="Email" type="email" autoComplete="username" value="" node="email" />
          <PasswordField id="signin-password" label="Password" autoComplete="current-password" value="" node="password" />
          <Checkbox label="Don't remember this account on this device" node="forget" />
          <WaitingCommit id="signin" label="Sign in" reason="Waiting for your email and password" node="commit" />
        </div>
        <div style={{ marginTop: 32, display: "{{refusedShown}}", flexDirection: "column", gap: 16 }}>
          <TextField id="signin-email-lock" label="Email" type="email" autoComplete="username" value="sol@solferreira.art" />
          <PasswordField id="signin-password-lock" label="Password" autoComplete="current-password" value="saltmarsh-tide" />
          <Checkbox label="Don't remember this account on this device" checked />
          <p role="alert" style={{ margin: 0, fontSize: "var(--text-body-medium)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)", letterSpacing: "var(--text-body-medium--letter-spacing)", color: "var(--error)" }}>
            Limit reached for now. Try again in a little while.
          </p>
          <WaitingCommit id="signin-lock" label="Sign in" waiting={false} />
        </div>

        <div style={{ marginTop: 24, display: "flex", flexDirection: "column" }}>
          <Button variant="text" style={{ width: "100%", justifyContent: "flex-start", padding: 0 }} node="forgot">
            Forgot password?
          </Button>
          <Button variant="text" style={{ width: "100%", justifyContent: "flex-start", padding: 0 }} node="invite">
            New here? Enter your invite
          </Button>
          <Button variant="text" style={{ width: "100%", justifyContent: "flex-start", padding: 0 }} node="browse">
            Just looking? Browse the feed →
          </Button>
          <Button variant="text" style={{ width: "100%", justifyContent: "flex-start", padding: 0 }} node="apk">
            On Android? Download the app (APK)
          </Button>
        </div>
        <LegalDoors />
      </div>
    </>
  );
}
