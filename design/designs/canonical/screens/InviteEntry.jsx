/* Enter your invite — the door itself (readme §13, entry). CoGra is
   invite-only, so a stranger's first screen is a field for the link and the
   three ways out of it: sign in, browse as a guest, or go back. The link
   stack below Continue keeps SignIn's idiom — plain text rows flush with the
   screen's own gutter, not a second row of pills.

   REGISTERED under the `inviteEntry` prefix (round 28, seam 254 A1), with
   `InviteEntryError` and `JoinInvalid` — the entry step in its three states:
   `title`, `body`, the field `link`, the commit `commit`, and
   the ways out `signInDoor` and `browse`, `Join`'s and `SignIn`'s names for the
   same rows. */
/* THE ENTRANCE WEARS THE WASH (jakob 2026-12-21, N6): the full entry head
   (`EntryHead`) stands behind the header, the upper part of the screen on the
   brand wash with the walk still on it and the wordmark, and the body is laid
   on `surface` as a sheet over the wash's foot (`ENTRY_SHEET`). The head is
   decoration (L4): it names nothing and wraps no named element, so every
   path, number, word and order stays, and the fields keep their 32px under
   the title (L13). Its states, `InviteEntryError` and `JoinInvalid`, wear
   the same look (L6). */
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
          <TextField id="invite-link" label="Invite link" kind="url" enterKeyHint="go" value="" node="link" />
        </div>

        <div style={{ marginTop: 24 }}>
          <WaitingCommit id="invite-link" label="Continue" reason="Waiting for your invite link" node="commit" />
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
