/* Enter your invite · that isn't a link — the malformed-input state (readme
   §13, the audit states; jakob 2026-09-09, item 19).

   THE FAILURE BEFORE THE FAILURE. `JoinInvalid` answers a link the product
   read and refused; this answers something the product could not read as a
   link at all. Two different facts, so two different boards: one says the
   invite is spent, the other says nothing was pasted that could be one.
   Both apps invented an answer here and the two disagree word for word.

   IT IS `InviteEntry`, ERRORED, and nothing else moves. The input-error
   round's rules apply as written: M3's own error state on the field, the
   message in the supporting slot, the heading and the intro untouched
   because neither of them is what was wrong. The three ways out stay,
   because the way forward is another paste into the same box.

   THE LINE TAKES THE REGISTER'S EXISTING SHAPE. `That doesn't look like an
   email address.` is already the wording for a local format failure on an
   entry field, and this is the same failure on the next field along. It
   names the link because the field asks for a link — the web app's added
   "or its code" describes a field this design does not draw.

   REGISTERED under the `inviteEntry` prefix (round 28): `InviteEntry`'s names.
   The live commit is `WaitingCommit` with nothing to wait for, so it keeps
   `InviteEntry`'s `commit.action`. */
/* THE PARENT'S LOOK (jakob 2026-12-21, L6): `InviteEntry`'s full entry head, as there. */
/* THE LEGAL DOORS (jakob 2026-12-22): `LegalDoors` ends the page, at the
   screen's bottom. */
export const NODE = "inviteEntry";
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
          Enter your invite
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
          CoGra is invite-only.
        </p>

        <div style={{ marginTop: 32 }}>
          <TextField id="invite-link" label="Invite link" kind="url" enterKeyHint="go" value="cogra" error="That doesn't look like an invite link." node="link" />
        </div>

        <div style={{ marginTop: 24 }}>
          <WaitingCommit id="invite-link" label="Continue" waiting={false} node="commit" />
        </div>

        <div style={{ marginTop: 24, display: "flex", flexDirection: "column" }}>
          <Button variant="text" style={{ width: "100%", justifyContent: "flex-start", padding: 0 }} node="signInDoor">
            Already have an account? Sign in
          </Button>
          <Button variant="text" style={{ width: "100%", justifyContent: "flex-start", padding: 0 }} node="browse">
            Just looking? Browse the feed →
          </Button>
        </div>
        <LegalDoors />
      </div>
    </>
  );
}
