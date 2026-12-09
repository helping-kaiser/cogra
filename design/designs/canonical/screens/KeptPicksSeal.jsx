/* THE KEPT PICKS' SEAL (backlog item 113; jakob's ruling B1, 2026-10-01) —
   the standard seal, reached from `KeptPicksReview`'s `Sign them`, with the
   kept picks as its what-you-sign list.

   THE STANDARD SEAL, UNTOUCHED. `WizardHeader` with `What you sign`, the
   header's "?" opening the Signed-actions text, the acts
   card, and `SealFooter`'s pair — the anatomy `ProfileEditSeal` and
   `AvatarSeal` draw. Nothing on it is removable: dropping a pick is the
   review's, one stage back, and the seal only reads back what will be
   signed.

   ONE BATCH, ALL OR NOTHING (jakob, 2026-09-30: the kept picks sign
   together, in one batch the reader reviews first). Each pick is one
   opinion and one act, so the acts card reads each back on its own row —
   what it is on, and its pair as `StanceReadout` reads it — counts them in
   things, `4 things, signed together`, and carries the multi-act subline
   every seal of more than one act carries: `They land together, or none
   does.`

   THE COMMIT NAMES WHAT IT SIGNS (`SealFooter`'s rule): `Sign the
   picks`. Signed, the batch leaves the seal for where the review was
   opened from, with the usual settled snackbar in its batch form, `Signed 4
   things, still settling.`, and each target's anchor wears `Still settling`
   until its record is ordered. The X leaves with every pick still kept, as
   leaving the review does.

   THE WRITE RULE AT THIS SCALE MIRRORS THE REPLY'S (jakob 2026-10-02, kept
   picks 5). `WriteRuleFailed` is the master: the fact ends `your picks are
   still kept.`, and the way out under the panel reads `Not now`, back to the
   review with every pick still in it.

   NO SEVERANCE STEP. A pick that nets its bundle to nothing said so on its
   review row, and `Sign the picks` is its confirmation (kept picks 3);
   the seal raises no `SeveranceConfirm`. Mira's row here reads its pair and
   nothing more.

   A REMOVED TARGET READS BY ITS MARK HERE TOO (jakob 2026-10-02, the fix-fix
   round's 21). The review's removed row wears the removal mark where the name
   stood, and the seal reads it back the same way — `Removed by its author` in
   the system's voice, `text-secondary` at the body's weight — over the pair it
   still signs. THE `target` CHIP draws who removed it: `removed` the
   author's mark; `moderated` the platform's, `Removed under the platform's
   rules`, which wraps to a second line and grows the row, never cut (jakob
   2026-12-03, question 74 (a)).

   THE BUG NOTICE'S WAY OUT IS `Not now` (jakob 2026-10-05, the collected
   brief's D8): `SealFaultBug` at this scale keeps `Try again` and `Report a
   problem`, and its third way out returns to the review with every pick still
   kept — nothing here is a draft to discard.

   A KEPT APPROVAL IS NAMED HERE TOO (jakob 2026-10-05, the B round's 7,
   amended): the review's line, `KeptApprovalLine`, under the acts card, with
   the door to Invites — the seal signs the picks and nothing else. The
   `approval` chip draws it. The wording is jakob's own, blessed (jakob
   2026-10-05).

   REGISTERED under its own `keptPicksSeal` prefix (seam 248): `header`, the
   card `acts` with one `actRow` per pick, the `approval` line with its
   `open`, and the foot `foot` with `sign` and `back`. 
   THE `state` CHIP'S `signing` IS THE SEAL CLOSED ON (round 37, jakob
   2026-11-11: Close on every seal). From the press on `Sign the picks` the
   batch is done: past 200ms it reads `Signing the picks…` over Back, which
   reads `Close` from the press itself; it, the arrow and the X leave for
   where the review was opened from, and the batch goes on as a whole. Its
   wait is the closed ring around each target's face, `Signing…` spoken only,
   no line (jakob 2026-11-30, 22.2: one vehicle); landed, the snackbar counts
   it and each anchor wears `Still settling`. Its failure is all-or-nothing:
   every pick stays kept and the batch is one row on `DidntSign`, `4 kept
   picks`, whose `Retry` signs the whole batch again.
   The signing foot is drawn beside the rest one and carries no
   names, so the foot's paths stay one each. */
export const NODE = "keptPicksSeal";
export const PROPS = {
  approval: { editor: "enum", options: ["none", "waiting"], default: "none" },
  state: { editor: "enum", options: ["rest", "signing"], default: "rest" },
  target: { editor: "enum", options: ["removed", "moderated"], default: "removed" },
};
export const VALS = `approvalShown: this.props.approval === "waiting" ? "block" : "none", authorMarkShown: this.props.target === "moderated" ? "none" : "block", platformMarkShown: this.props.target === "moderated" ? "block" : "none",footRestShown: this.props.state === "signing" ? "none" : "flex", footBusyShown: this.props.state === "signing" ? "flex" : "none"`;

export function Screen() {
  return (
    <>
      <WizardHeader title="What you sign" leaveLabel="Leave — your picks are kept" help="How signing works" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16, padding: "8px 24px 24px", overflow: "hidden" }}>
        <ActsCard
          node="acts"
          rows={KEPT_PICKS.map((pick) => ({
            ...keptPickFamily(pick),
            value: (
              <span style={{ display: "flex", flexDirection: "column", padding: "6px 0", minWidth: 0 }}>
                {pick.removed ? (
                  /* The mark is never cut (question 74 (a)): the `target`
                     chip's author mark, or the platform's, which wraps to a
                     second line and grows the row. */
                  <>
                    <span style={{ display: "{{authorMarkShown}}", whiteSpace: "normal", fontWeight: 400, color: "var(--text-secondary)" }}>{pick.removed}</span>
                    <span style={{ display: "{{platformMarkShown}}", whiteSpace: "normal", fontWeight: 400, color: "var(--text-secondary)" }}>Removed under the platform&apos;s rules</span>
                  </>
                ) : (
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {pick.kind === "topic" ? `#${pick.name}` : pick.name}
                  </span>
                )}
                <StanceReadout pair={pick.pair} names={pick.kind === "topic" ? AFFINITY_AXES : undefined} />
              </span>
            ),
            count: "1",
          }))}
          total={`${KEPT_PICKS.length} things, signed together`}
        />

        <KeptApprovalLine shown="{{approvalShown}}" node="approval" />

        <div style={{ flex: 1 }} />

        {/* `Sign the picks`: the batch can hold a feeling beside the
            opinions (seam 248), and a pick is the review's own word for each
            of its rows (copy-voice, the kept picks' review). */}
        <div style={{ display: "{{footRestShown}}", flexDirection: "column" }}>
          <SealFooter signLabel="Sign the picks" busyLabel="Signing the picks…" node="foot" />
        </div>
        <div style={{ display: "{{footBusyShown}}", flexDirection: "column" }}>
          <SealFooter signLabel="Sign the picks" busy busyLabel="Signing the picks…" />
        </div>
      </div>
    </>
  );
}
