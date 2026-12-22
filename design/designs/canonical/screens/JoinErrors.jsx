/* Join · the errors in place — the input-error round (readme §13, entry):
   Join with four errors demonstrated at once — a composite, never one
   reachable moment (seam 316: a local refusal stops the press before the
   server can answer, and a press clears the server's lines) — the server answer on Handle,
   a local format failure on Password, the local mismatch on Repeat
   password (round 38), and a refused date of birth (round 89), each field
   checked on its own at the press. M3's
   error supporting line replaces each errored field's own helper span (the
   repeat field has none to replace); Email is untouched.

   THE DATE OF BIRTH'S TWO REFUSALS (round 89; jakob 2026-12-04, B2;
   2026-12-08, B4; the words 2026-12-21, O-B2 and O-B3), one at a time on
   the `date` chip, each the group's one line under its three fields, every
   part in the error state and keeping what was typed: `refused` is a date
   under the age, `You can't create an account.`, naming neither the age nor
   a date that would pass; `nonexistent` is a date that is no date, `That
   date doesn't exist.`. The `nonexistent` group is a drawn copy; the
   `refused` one alone carries the names (`Join`'s `answer` chip's rule).

   REGISTERED under the `join` prefix (round 28): `Join`'s names. The live
   commit is `WaitingCommit` with nothing to wait for, so it keeps `Join`'s
   `commit.action`. */
/* THE PARENT'S LOOK (jakob 2026-12-21, L6): `Join`'s quiet entry head, as there. */
/* THE LEGAL DOORS (jakob 2026-12-22): `LegalDoors` ends the page under the
   form's own notice, which keeps its door to the Privacy Policy. */
export const NODE = "join";
/* THE WHOLE FORM IS DRAWN (round 89): with the date of birth, the public
   line and the quiet head the form outgrows a 844px phone and scrolls (the
   sidecar's own rule), so the board is drawn tall enough to show the scroll
   whole, down to the privacy notice, as History draws its whole list. */
export const FRAME = { width: 390, height: 1100 };
export const PROPS = { date: { editor: "enum", options: ["refused", "nonexistent"], default: "refused" } };
export const VALS = `refusedShown: this.props.date === "refused" ? "flex" : "none", nonexistentShown: this.props.date === "nonexistent" ? "flex" : "none"`;
export function Screen() {
  return (
    <>
      <PageHeader backHref="#" backLabel="Back" action={<HelpDot ariaLabel="About CoGra" onOpen={() => {}} node="help" />} node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "8px 24px 32px", overflow: "hidden" }}>
        <div style={{ position: "relative", isolation: "isolate", paddingTop: ENTRY_QUIET.pick, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" }}>
          <EntryHead strength="quiet" />
          <MonogramAvatar name="Mira Voss" size={64} src="inviter.jpg" node="avatar" />
          <h1
            style={{
              margin: "16px 0 0",
              fontSize: "var(--text-headline-small)",
              letterSpacing: "var(--text-headline-small--letter-spacing)",
              lineHeight: "var(--text-headline-small--line-height)",
              fontWeight: "var(--text-headline-small--font-weight)",
              maxWidth: "100%",
            }}
            data-node="title"
          >
            <NameInText text="Mira Voss invited you" names={["Mira Voss"]} />
          </h1>
          <p
            style={{
              margin: "8px 0 0",
              fontSize: "var(--text-body-medium)",
              fontWeight: "var(--text-body-medium--font-weight)",
              lineHeight: "var(--text-body-medium--line-height)",
              letterSpacing: "var(--text-body-medium--letter-spacing)",
              color: "var(--text-secondary)",
              maxWidth: "100%",
            }}
            data-node="body"
          >
            <NameInText text="CoGra is invite-only — a member vouches for you, and @mira's approval brings you in." />
          </p>
        </div>

        <div style={{ marginTop: 32, display: "flex", flexDirection: "column", gap: 16 }}>
          <TextField id="handle" label="Handle" kind="handle" value="noor" error="That handle is taken." node="handle" />
          <TextField id="email" label="Email" type="email" autoComplete="username" value="noor@fieldmail.org" node="email" />
          <PasswordField
            id="password"
            label="Password"
            autoComplete="new-password"
            enterKeyHint="next"
            value="fieldday"
            error="A password is at least 12 characters."
            node="password"
          />
          <PasswordField
            id="password-repeat"
            label="Repeat password"
            autoComplete="new-password"
            enterKeyHint="next"
            value="fielday"
            error="The two passwords don't match."
            node="confirm"
          />
          <div style={{ display: "{{refusedShown}}", flexDirection: "column" }}>
            <BirthDateFields id="birth" values={["12", "05", "2012"]} error="You can't create an account." />
          </div>
          <div style={{ display: "{{nonexistentShown}}", flexDirection: "column" }}>
            <BirthDateFields id="birth-nonexistent" values={["31", "02", "1996"]} error="That date doesn't exist." named={false} />
          </div>
        </div>

        <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 8 }}>
          <JoinPublicLine />
          <JoinTermsLine />
          <WaitingCommit id="join" label="Create account" waiting={false} node="commit" />
          <Button variant="text" style={{ width: "100%" }} node="signInDoor">
            Already have an account? Sign in
          </Button>
          <JoinPrivacyNotice />
        </div>
        <LegalDoors />
      </div>
    </>
  );
}
