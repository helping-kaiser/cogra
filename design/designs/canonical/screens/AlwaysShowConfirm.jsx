/* ALWAYS SHOW SENSITIVE CONTENT? — the window the switch raises before it
   turns on (jakob 2026-12-04, "same for the setting", V1; V4).

   TWO ACTIONS FOR THE SWITCH TOO. A tap on `Always unveil sensitive content`
   while it is off opens this window over Settings; nothing turns on before
   an answer. The words are his: `Always show sensitive content?` over
   `Cancel` · `Turn on`. `Turn on` is the filled answer, the act asked for,
   as on every two-answer window of the house (`SignOutClear`). Turning the
   switch off asks nothing: one tap (V4). The switch keeps its own label;
   `Always show` is the window's verb (C5).

   WHAT EACH ANSWER DOES. `Turn on` turns the switch on as one tap did
   before, sensitive content then standing unveiled wherever the account
   reads; a write that does not go through ends as the switch's own failure
   on its row (`Settings`' `unveil` = `failed`). `Cancel`, the scrim and
   system Back close it, the switch still off.

   THE PAGE BENEATH is `SettingsBody`, scrolled to the row that was pressed
   under a pinned header, `SettingsInstallHelp`'s construction. It is
   inactive under the scrim and wired on `Settings`.

   REGISTERED under the `settings` prefix, as `SignOutClear` is: the window
   is `dialog`, its answers `cancel` and `unveil`, the switch's own name
   (`settings.sensitive.unveil`) for the answer that turns it on. */
export const NODE = "settings";

export function Screen() {
  return (
    <>
      <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: -780, display: "flex", flexDirection: "column" }}>
          <SettingsBody />
        </div>
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, background: "var(--surface)" }}>
          <PageHeader title="Settings" backHref="/profile" backLabel="Back to your profile" />
        </div>
      </div>
      <DialogSurface
        node="dialog"
        onScrimPress={() => {}}
        title="Always show sensitive content?"
        actions={
          <>
            <Button variant="text" node="cancel">Cancel</Button>
            <Button node="unveil">Turn on</Button>
          </>
        }
      />
    </>
  );
}
