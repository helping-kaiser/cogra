/* Sign in · signed out mid-session — where `UNAUTHENTICATED` and
   `REFRESH_TOKEN_INVALID` put a reader whose session ended while they were
   using the app (the failure pack's transport faults, copy-voice *Faults by
   code*; jakob 2026-10-01, backlog item 117).

   THE VEHICLE IS THE SURFACE: THE SIGN-IN SCREEN ITSELF. Nothing the reader
   did failed, and nothing short of signing in again lets them carry on, so
   the whole screen is the answer — `SignIn`, unchanged in every control, with
   the one sentence that says why it is here standing under the heading:
   `You've been signed out.` Calm, in the secondary ink, never the failure voice: being signed
   out is a fact about the session, not a fault of the reader's.

   NOTHING IS LOST. The draft and any picks stay kept on the device
   through the sign-in (copy-voice, *Faults by code*): signing in carries on,
   it does not start over.

   EVERY CONTROL IS `SignIn`'s, and so is every outcome: the fields, the
   remember switch, `Sign in` and the four ways round it.

   REGISTERED under the `signIn` prefix (round 28): `SignIn`'s names, the
   signed-out sentence its `body`, standing where the welcome line stood. */
/* THE PARENT'S LOOK (jakob 2026-12-21, L6): `SignIn`'s full entry head, as there. */
/* THE LEGAL DOORS (jakob 2026-12-22): `LegalDoors` ends the page, at the
   screen's bottom. */
export const NODE = "signIn";
/* THE WHOLE PAGE IS DRAWN (round 89): the entry head (jakob 2026-12-21, N6)
   lowers the form, so the board is drawn tall enough to show the scroll whole
   down to its last row, `Join`'s way. */
export const FRAME = { width: 390, height: 964 };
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
        <p
          style={{
            margin: "8px 0 0",
            fontSize: "var(--text-body-medium)",
            fontWeight: "var(--text-body-medium--font-weight)",
            lineHeight: "var(--text-body-medium--line-height)",
            letterSpacing: "var(--text-body-medium--letter-spacing)",
            color: "var(--text-secondary)",
          }}
          data-node="body"
        >
          You&apos;ve been signed out.
        </p>

        <div style={{ marginTop: 32, display: "flex", flexDirection: "column", gap: 16 }}>
          <TextField id="signin-email" label="Email" type="email" autoComplete="username" value="" node="email" />
          <PasswordField id="signin-password" label="Password" autoComplete="current-password" value="" node="password" />
          <Checkbox label="Don't remember this account on this device" node="forget" />
          <WaitingCommit id="signin" label="Sign in" reason="Waiting for your email and password" node="commit" />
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
