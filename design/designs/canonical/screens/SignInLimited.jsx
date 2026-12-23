/* SIGN IN · TOO MANY TRIES — the login backoff, said (jakob 2026-10-01,
   audit K3.7; auth.md, *Rate limiting*).

   THE BACKOFF IS THE ONE LIMIT THAT REFUSES VISIBLY. Consecutive failures arm
   an exponential backoff, and the server says so rather than going silent —
   so the form needs a line for it. It is `SignInError`'s anatomy exactly: the
   same form-level fault line above the submit, in `NetworkError`'s voice, the
   fields kept as typed.

   IT NAMES NO FIGURE. The backoff grows with each failure and the client is
   not told by how much, so the line says what to do and not how long — a
   number here would be a countdown the product does not have, and a guess.
   And it accuses no field and no account: the backoff arms identically for
   an email that has no account behind it, which is what keeps the line from
   telling a stranger that one exists.

   REGISTERED under the `signIn` prefix (round 28): `SignInError`'s names, the
   backoff's line its `fault`. */
/* THE PARENT'S LOOK (jakob 2026-12-21, L6): `SignIn`'s full entry head, as there. */
/* THE LEGAL DOORS (jakob 2026-12-22): `LegalDoors` ends the page, at the
   screen's bottom. */
export const NODE = "signIn";
/* THE WHOLE PAGE IS DRAWN (round 89): the entry head (jakob 2026-12-21, N6)
   lowers the form, so the board is drawn tall enough to show the scroll whole
   down to its last row, `Join`'s way. */
export const FRAME = { width: 390, height: 992 };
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
        <div style={{ marginTop: 32, display: "flex", flexDirection: "column", gap: 16 }}>
          <TextField id="signin-email" label="Email" type="email" autoComplete="username" value="sol@solferreira.art" node="email" />
          <PasswordField id="signin-password" label="Password" autoComplete="current-password" value="saltmarsh-tide" node="password" />
          <Checkbox label="Don't remember this account on this device" node="forget" />
          <p role="alert" style={{ margin: 0, fontSize: "var(--text-body-medium)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)", letterSpacing: "var(--text-body-medium--letter-spacing)", color: "var(--error)" }} data-node="fault">
            Too many tries in a row. Wait a moment, then try again.
          </p>
          <WaitingCommit id="signin" label="Sign in" waiting={false} node="commit" />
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
