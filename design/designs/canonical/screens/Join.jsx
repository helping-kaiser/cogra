/* Join — arrival through the vouching handoff (readme §13, entry): Mira's
   borrowed view hands off here once the invite link checks out. Handle,
   email, password and the date of birth collected in one pass; Create
   account starts the applicant days (ApplicantFeed). The date of birth
   closes the fields (`BirthDateFields`; jakob 2026-12-04, B1 and B2; the
   words 2026-12-21): three empty typed fields, no preset, no hint, and a
   date under the age is refused with `You can't create an account.` under
   them, naming neither the age nor a date that would pass. No back history from a deep link, so the
   arrow is a link: to the invite-entry step for a link pasted there, and to
   the borrowed view for a link the arrival already held — the band and the
   guest gate open this form with it in hand (jakob 2026-10-01, audit K3.6).

   INVITE LINKS IGNORE SIGN-IN (jakob 2026-10-02). One person may hold
   several accounts, member or applicant alike, so a live invite link opened
   while signed in opens this same form, holding the link, as a layer over
   the signed-in state. Create account makes the new account and switches
   this device to it; the other account's sessions stay valid wherever they
   are. Back closes the layer onto the signed-in state, untouched (readme §4,
   the layer law). `Already have an account? Sign in` stays there too: it is
   the account-switch door, the way onto another account the person already
   holds (jakob 2026-10-02).

   THE HEADING SAYS INVITED (jakob 2026-10-05, D1). No vouch exists yet when
   the form opens — the inviter's approval comes after the account does — so
   the heading reads `Mira Voss invited you`, the entry flow's *invited, never
   vouched*. It names the inviter by the whole display name, else by the
   handle, and wraps as running text, the name one unit that never stands on
   two lines: whole on a line, or cut at its end with "…" when longer than
   the line (`NameInText`, the long-names rule's case 3; jakob 2026-11-11).

   THE ARROW READS A BARE `Back` — the funnel exception (readme §4,
   *Navigation*): the entry funnel's screens carry no origin nouns, and the
   About page this form's "?" opens keeps the same plain `Back` on its way
   back here (jakob 2026-10-02).

   THE DOOR'S ONE EXPLANATION IS A "?", NOT A FIFTH LINE (jakob's ruling, the
   batch-rulings round: "that sounds great maybe behind a '?'. i already dislike
   it that we have four clickable texts on this screen"). `HelpDot` is the
   system's "?" — one per screen, top-right of the header, 32px of ring inside
   the 48px target — so the About page arrives on this board without the board
   growing a line of text. Its accessible name says where it goes, because a
   ring drawn round a question mark says only that something is explained.

   THE TWO LEGAL LINES ride the commit stack (jakob 2026-10-09, ruling 76):
   `JoinTermsLine` directly above `Create account`, `Terms` a door and no
   checkbox, and the Privacy Policy as its own linked notice at the foot —
   never inside the accept sentence. The reasons live on the helpers.
   Directly above the Terms line stands `Everything you put on CoGra is
   public, to everyone.` (`JoinPublicLine`; jakob 2026-12-04, J1), under
   the failure line when one stands (jakob 2026-12-21, O-J1).

   REGISTERED under the `join` prefix (round 28, seam 254 A1), with
   `JoinErrors`: the header's "?" is `help` (`postEdit.header.help`), the
   inviter's picture `avatar`, then `title`, `body`, the fields `handle`,
   `email` and `password` (the credential family's names) and the password's
   repeat `confirm` (`RecoveryCode`'s name for the field that types a thing
   back; round 38, jakob's J2: every new password is asked twice), the date
   of birth `birthDate` (its `label`, the parts `day`, `month` and `year`,
   and its `support`; round 89), the public line `public`, the legal lines
   `terms` and `privacy`, the commit `commit`, and the account
   switch `signInDoor` — a name that does not bar the sidecar's `Sign in`
   (round 23: a name never forbids its own words). */
/* THE QUIET HEAD (jakob 2026-12-21, N6 and N7): the wordmark at the head's
   top left and the walk growing out of the inviter's picture (`EntryHead
   strength="quiet"`), on the plain ground, no wash. The head stands behind
   the picture, which keeps its size, its place in the order and its own
   path; the block above the form is padded down to the walk's pick. The
   head is decoration (L4): it names nothing and wraps no named element.
   `JoinErrors` wears the same look (L6). */
/* THE LEGAL DOORS (jakob 2026-12-22): `LegalDoors` ends the page under the
   form's own notice, which keeps its door to the Privacy Policy. */
export const NODE = "join";
/* THE WHOLE FORM IS DRAWN (round 89): with the date of birth, the public
   line and the quiet head the form outgrows a 844px phone and scrolls (the
   sidecar's own rule), so the board is drawn tall enough to show the scroll
   whole, down to the privacy notice, as History draws its whole list. */
export const FRAME = { width: 390, height: 1088 };
/* THE `answer` CHIP'S `failed` IS A REGISTRATION THAT GOT NO ANSWER (round
   46; jakob 2026-11-12, 20): the fields keep what was typed, `That didn't
   send. Try again.` stands first under them, then the public line, then
   the Terms line, then `Create account`, live — the retry. The failed fields and commit are drawn
   copies; the rest ones alone carry the names.
   `refused` is a registration the server refused naming no field (INTERNAL,
   or a BAD_INPUT with no field): `That didn't go through. Try again.` in the
   same slot, the retry the same. `limited` is the registration's rate limit, per
   IP or per invite link, not a retry: `Limit reached for now. Try again in a
   little while.` in the same slot, `Create account` staying (copy-voice,
   *Faults by code*; round 78, audit B6 and B7; jakob 2026-12-11, choice 4,
   and 2026-12-15). */
export const PROPS = { answer: { editor: "enum", options: ["rest", "failed", "refused", "limited"], default: "rest" } };
export const VALS = `restShown: this.props.answer === "rest" ? "flex" : "none", failedShown: this.props.answer === "rest" ? "none" : "flex", answerLine: this.props.answer === "refused" ? "That didn't go through. Try again." : this.props.answer === "limited" ? "Limit reached for now. Try again in a little while." : "That didn't send. Try again."`;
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

        <div style={{ marginTop: 32, display: "{{restShown}}", flexDirection: "column", gap: 16 }}>
          <TextField id="handle" label="Handle" kind="handle" value="" hint="3–30 characters: a–z, 0–9, _" node="handle" />
          <TextField id="email" label="Email" type="email" autoComplete="username" value="" node="email" />
          <PasswordField id="password" label="Password" autoComplete="new-password" enterKeyHint="next" value="" hint="At least 12 characters." node="password" />
          <PasswordField id="password-repeat" label="Repeat password" autoComplete="new-password" enterKeyHint="next" value="" node="confirm" />
          <BirthDateFields id="birth" />
        </div>
        <div style={{ marginTop: 32, display: "{{failedShown}}", flexDirection: "column", gap: 16 }}>
          <TextField id="handle-failed" label="Handle" kind="handle" value="noor" hint="3–30 characters: a–z, 0–9, _" />
          <TextField id="email-failed" label="Email" type="email" autoComplete="username" value="noor@fieldmail.org" />
          <PasswordField id="password-failed" label="Password" autoComplete="new-password" enterKeyHint="next" value="fieldday-notes" hint="At least 12 characters." />
          <PasswordField id="password-repeat-failed" label="Repeat password" autoComplete="new-password" enterKeyHint="next" value="fieldday-notes" />
          <BirthDateFields id="birth-failed" values={["07", "11", "1996"]} named={false} />
        </div>

        <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 8 }}>
          {/* THE ORDER UNDER THE FIELDS (jakob 2026-11-12, 20; 2026-12-21,
              O-J1): the failure line, then `Everything you put on CoGra is
              public, to everyone.`, then the Terms line, then `Create
              account` — the fault in `SignInError`'s slot above the commit
              stack, the accept sentence still directly above the commit it
              accepts. */}
          <p role="alert" style={{ display: "{{failedShown}}", margin: 0, fontSize: "var(--text-body-medium)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)", letterSpacing: "var(--text-body-medium--letter-spacing)", color: "var(--error)" }}>
            {"{{answerLine}}"}
          </p>
          <JoinPublicLine />
          <JoinTermsLine />
          <div style={{ display: "{{restShown}}", flexDirection: "column" }}>
            <WaitingCommit id="join" label="Create account" reason="Waiting for a handle, your email, a password and your date of birth" node="commit" />
          </div>
          <div style={{ display: "{{failedShown}}" }}>
            <Button style={{ width: "100%" }}>Create account</Button>
          </div>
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
