/* Email verified · in the app — what App Links open (readme §13, the audit
   states; jakob 2026-09-09, item 20).

   THE SAME LANDING, ONE SENTENCE DIFFERENT. `Verified` is the browser's: it
   tells a reader standing in a browser tab that the app already knows, and
   sends them back to it. When App Links hand the same URL to CoGra, that
   sentence is addressed to somebody who is not there — the reader IS in the
   app — so the board that says it cannot be the board Android shows.

   LINKS ONLY. There is no field here and there is none on the applicant's
   feed either: the link is the proof, and a surface asking the reader to
   copy the link's own secret across by hand is a surface that exists only
   because this board did not. Android ships that field today; this is what
   replaces it.

   THE WAY ON NAMES ITS DESTINATION. `Verified`'s way out is `Back to CoGra`
   because it leads out of a browser; in the app the reader is already here,
   and what is left of the application rides the feed as task cards.
   Signed out, the way on reads `Sign in` and opens `SignIn`, as
   `VerifyExpired`'s does; signed in to a different account, the link
   verifies its own and the app switches nothing — the way on lands where
   app-open lands for the signed-in account (jakob 2026-10-05).

   REGISTERED under the `verify` prefix (round 28): `Verified`'s names, one
   landing in its app reading. */
/* THE `link` CHIP IS THE LINK'S CHECK (jakob 2026-12-03, question 59 (a)),
   in `ResetNew`'s link-check shape: the line over an OUTLINED `Retry`, sized
   to its word and leading the column, no mark and no heading, the email not
   verified. `limited` is the check refused by its rate limit, `Too many tries.
   Wait a little, then try again.`; `fault` the check with no answer, the
   reset link's own `Can't reach the server — this link can't be checked
   right now.` (the words blessed by jakob 2026-12-03, backlog 366). Named `fault`
   and its `retry`, each copy keyed by the chip's value, as on `ResetNew`;
   `verified` is the landing. */
/* THE LEGAL DOORS (jakob 2026-12-22): the `session` chip's `out`, a device that
   holds no session, ends the page with `LegalDoors`; the way on
   reads `Sign in` there. */
export const NODE = "verify";
export const PROPS = { link: { editor: "enum", options: ["verified", "limited", "fault"], default: "verified" }, ...SESSION_CHIP };
export const VALS = `verifiedShown: this.props.link === "verified" ? "flex" : "none", limitedShown: this.props.link === "limited" ? "block" : "none", faultShown: this.props.link === "fault" ? "block" : "none", checkShown: this.props.link === "verified" ? "none" : "flex", ${SESSION_DOORS_VALS}, onwardLabel: this.props.session === "out" ? "Sign in" : "Go to the feed"`;
const FAULT = (message) => (
  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "var(--space-3)" }} data-node="fault">
    <TransportError message={message} />
    <Button variant="outline" size="sm" selfStart node="retry">
      Retry
    </Button>
  </div>
);
export function Screen() {
  return (
    <>
    <div style={{ flex: 1, display: "{{checkShown}}", flexDirection: "column", padding: "32px 24px", overflow: "hidden" }}>
      <div style={{ display: "{{limitedShown}}" }} data-node-chip="link" data-node-key="limited">
        {FAULT("Too many tries. Wait a little, then try again.")}
      </div>
      <div style={{ display: "{{faultShown}}" }} data-node-chip="link" data-node-key="fault">
        {FAULT("Can't reach the server — this link can't be checked right now.")}
      </div>
    </div>
    <div
      style={{
        flex: 1,
        display: "{{verifiedShown}}",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "0 24px",
        overflow: "hidden",
      }}
    >
      <span style={{ display: "inline-flex", color: "var(--primary)" }} data-node="mark">
        <Icon name="mark" size={56} />
      </span>
      <h1
        style={{
          margin: "24px 0 0",
          fontSize: "var(--text-headline-small)",
          letterSpacing: "var(--text-headline-small--letter-spacing)",
          lineHeight: "var(--text-headline-small--line-height)",
          fontWeight: "var(--text-headline-small--font-weight)",
          textAlign: "center",
        }}
        data-node="title"
      >
        Email verified
      </h1>
      <div style={{ marginTop: 24 }}>
        <Button variant="text" node="onward">{"{{onwardLabel}}"}</Button>
      </div>
    </div>
    <LegalDoors shown="{{doorsShown}}" style={{ padding: "0 24px 32px" }} />
    </>
  );
}
