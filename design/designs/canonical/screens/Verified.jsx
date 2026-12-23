/* Email verified — the board the verification mail opens (readme §13, entry).
   It is a landing, not a step: the application already moved, and the one
   thing left to say is that the app knows. So the mark is the whole picture,
   the line is centered under it, and the way on is a text button — nothing
   here is a commitment to make.

   SIGNED OUT, THE WAY ON IS SIGN-IN (jakob 2026-10-01, audit K3.20). The
   mail may be opened on a device or a browser with no CoGra session; the
   verification has landed all the same, because the link is the proof, and
   `Back to CoGra` then opens `SignIn`, which lands wherever app-open lands
   for that account.

   REGISTERED under the `verify` prefix (round 28, seam 254 A1), the
   verification family's surface `VerifyExpired` named: the brand mark `mark`
   (`ChangeEmailLinked`'s), `title`, `body`, and the way on `onward`. */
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
   holds no session, ends the page with `LegalDoors`; the words
   and the way on never change. */
export const NODE = "verify";
export const PROPS = { link: { editor: "enum", options: ["verified", "limited", "fault"], default: "verified" }, ...SESSION_CHIP };
export const VALS = `verifiedShown: this.props.link === "verified" ? "flex" : "none", limitedShown: this.props.link === "limited" ? "block" : "none", faultShown: this.props.link === "fault" ? "block" : "none", checkShown: this.props.link === "verified" ? "none" : "flex", ${SESSION_DOORS_VALS}`;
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
      <p
        style={{
          margin: "8px 0 0",
          maxWidth: 300,
          fontSize: "var(--text-body-medium)",
          fontWeight: "var(--text-body-medium--font-weight)",
          lineHeight: "var(--text-body-medium--line-height)",
          letterSpacing: "var(--text-body-medium--letter-spacing)",
          color: "var(--text-secondary)",
          textAlign: "center",
        }}
        data-node="body"
      >
        You can go back to the app — it already knows.
      </p>
      <div style={{ marginTop: 24 }}>
        <Button variant="text" node="onward">Back to CoGra</Button>
      </div>
    </div>
    <LegalDoors shown="{{doorsShown}}" style={{ padding: "0 24px 32px" }} />
    </>
  );
}
