/* YOUR KEY — the key export, revealed (readme §13, the settings round). Both
   apps have shipped this screen since slice 1 and no board had ever drawn it.

   THE BOARD DRAWS THE REVEALED STATE, because the thing no other surface shows
   is what a key export looks like: two encodings of one secret, each named
   exactly. What precedes it is a gate, and the gate is the platform's — the
   phone's own unlock on Android, and on the web either nothing (the seed is
   still in this browser, so a prompt would prove nothing) or the current
   recovery code (the seed sits behind the backup blob).

   THE FORMATS ARE NAMED IN FULL, and that is §3's stated exception to keeping
   implementation vocabulary off the screen: PEM, PKCS#8, hex, Ed25519. An
   export nobody can feed to another tool is not an export. Plain language
   frames the block; the precise label sits on it.

   THE WARNING IS THE BODY, not a banner. "Anyone who has a copy can act as
   you" is a fact about what the reader is looking at, said calmly and once —
   the honesty register, not an alarm, and no `error` colour anywhere near it.

   EACH BLOCK'S COPY NAMES WHAT IT COPIES. Two controls reading "Copy" a
   thumb's width apart tell a listener the verb and not the object, the same
   reason the share control is "Share this post".

   A COPY IS A SECRET ON THE CLIPBOARD, AND IS TREATED AS ONE (the key-loss
   round). On Android both copies are flagged `EXTRA_IS_SENSITIVE`, as the
   recovery code's copy already is, so the system's clip confirmation masks
   the key instead of showing it; the snackbar answers every copy with
   `Copied`. This window keeps `FLAG_SECURE` (auth.md): it shows the key
   itself, which is the deliberate difference from the recovery-code screen,
   where jakob ruled screenshots stay possible.

   THE GATE IN FRONT OF IT on a browser whose seed is sealed is
   `YourKeyGate`.

   THE PLATFORM NOUN IS THE `wording` CHIP (jakob 2026-10-05, E13), as on
   `KeyElsewhere` and `Restore`: the key lives `only in this browser` or `only in this app`, and is read from either. The app renderings are blessed
   (jakob 2026-10-05; copy-voice, *The collected rulings' entry lines*).

   REGISTERED under the `yourKey` prefix (round 28, seam 254 A1), with
   `YourKeyAbsent` and `YourKeyGate`: the key paragraph `body`, the card
   `exportCard` (a name that does not bar the sidecar's `actor key`) with its
   `title` and its two blocks `pem` and `hex` — each its
   `label`, `copy` and `value` — and the quiet note `note`.

   A KEY THAT COULD NOT BE READ is the `read` chip's `failed` (jakob
   2026-12-23, M14; `YourKey.md:41`): the paragraph, and under it
   `This browser no longer holds your key.` in the failure voice, registered
   `fault`. The card and the note, which speaks of a key shown, are not
   drawn. */

function SecretBlock({ label, value, copyLabel, node }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }} data-node={node}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span
          style={{
            flex: 1,
            fontSize: "var(--text-label-large)",
            lineHeight: "var(--text-label-large--line-height)",
            fontWeight: "var(--text-label-large--font-weight)",
            letterSpacing: "var(--text-label-large--letter-spacing)",
          }}
          data-node={node && "label"}
        >
          {label}
        </span>
        <InlineAction ariaLabel={copyLabel} onClick={() => {}} node={node && "copy"}>
          Copy
        </InlineAction>
      </div>
      <p
        data-node={node && "value"}
        style={{
          margin: 0,
          padding: "12px",
          border: "1px solid var(--border-field)",
          borderRadius: "var(--radius-extra-small)",
          fontFamily: "var(--font-mono)",
          fontSize: "var(--text-body-small)",
          letterSpacing: "var(--text-body-small--letter-spacing)",
          fontWeight: "var(--text-body-small--font-weight)",
          lineHeight: "var(--text-body-small--line-height)",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          color: "var(--text-body)",
        }}
      >
        {value}
      </p>
    </div>
  );
}

export const PROPS = { wording: { editor: "enum", options: ["browser", "app"], default: "browser" }, read: { editor: "enum", options: ["shown", "failed"], default: "shown" } };
export const VALS = `keyLives: this.props.wording === "app" ? "This key signs everything you publish, and it lives only in this app. Store a copy somewhere safe and you keep it whatever happens to CoGra. Anyone who has a copy can act as you." : "This key signs everything you publish, and it lives only in this browser. Store a copy somewhere safe and you keep it whatever happens to CoGra. Anyone who has a copy can act as you.", keyRead: this.props.wording === "app" ? "Nothing here is sent anywhere — the key is read from this app and shown." : "Nothing here is sent anywhere — the key is read from this browser and shown.", readShown: this.props.read === "failed" ? "none" : "contents", failedShown: this.props.read === "failed" ? "block" : "none"`;

export const NODE = "yourKey";
export function Screen() {
  return (
    <>
      <PageHeader title="Your key" backHref="/settings" backLabel="Back to settings" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16, padding: "8px 24px 32px", overflow: "hidden" }}>
        <p
          style={{
            margin: 0,
            fontSize: "var(--text-body-medium)",
            fontWeight: "var(--text-body-medium--font-weight)",
            lineHeight: "var(--text-body-medium--line-height)",
            letterSpacing: "var(--text-body-medium--letter-spacing)",
            color: "var(--text-secondary)",
          }}
          data-node="body"
        >
          {"{{keyLives}}"}
        </p>

        <div style={{ display: "{{failedShown}}" }} data-node="fault">
          <TransportError message="This browser no longer holds your key." />
        </div>

        <div style={{ display: "{{readShown}}" }}>
          <Card ariaLabel="Your actor key" node="exportCard">
            <h2
              style={{
                margin: 0,
                fontSize: "var(--text-title-medium)",
                letterSpacing: "var(--text-title-medium--letter-spacing)",
                lineHeight: "var(--text-title-medium--line-height)",
                fontWeight: "var(--text-title-medium--font-weight)",
              }}
              data-node="title"
            >
              Your actor key
            </h2>
            <SecretBlock
              label="PEM (PKCS#8)"
              copyLabel="Copy the PEM block"
              value={"-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIHq2ZP9c1sVe0mQ4bT8xLp3RkA6yNfW5jChD7uXsG2vB\n-----END PRIVATE KEY-----"}
              node="pem"
            />
            <SecretBlock
              label="Raw hex — Ed25519 private key"
              copyLabel="Copy the raw hex"
              value="7ab664ff5cd6c55ed264386d3f312e9dd1900eb235f5b98c2843eee5ec1b6bc1"
              node="hex"
            />
          </Card>

          <QuietNote node="note">{"{{keyRead}}"}</QuietNote>
        </div>
      </div>
    </>
  );
}
