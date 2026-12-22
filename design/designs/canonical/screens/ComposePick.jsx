/* THE PICK STEP ON THE PHONE (round 89; jakob 2026-12-04, 2026-12-21): the
   web's step on Android — two pictures already picked in the tray, and under
   it one region whose button, `Choose from your gallery`, opens the
   platform's own photo picker. Nothing opens by itself: the step waits here,
   and a person who leaves the picker with nothing comes back to it as it was.
   Pictures and video share the one door.

   ABOVE THE TRAY'S HAIRLINE IT IS ITS THREE SIBLINGS TO THE PIXEL, which is
   what `PickTray` exists to guarantee: `ComposePickWeb`, `ComposePickVideo`
   and `ComposePickedErrors` draw the same header, the same prompt and the same
   band, and this board now asks for them the same way. "Show all" comes with
   the tray as a REAL BUTTON (jakob, ruling D) — it was the last inert span on
   the canvas, and the band does not move for it.

   THE REGION IS `PickRegion` (`_shared.jsx`), shared with
   `ComposePickedErrors`, which keeps it live under its refusals, and with the
   clip boards and the draft, which dim it. The tray sets the order of the
   post; the picker's own order is not the post's. */

export function Screen() {
  return (
    <>
      <WizardHeader title="New post" backLabel="Back" />
      <PickPrompt escapeLabel="Write words instead" />
      <PickTray count={2} onShowAll={() => {}}>
        <MediaThumb src="post-photo.jpg" cover onRemove={() => {}} />
        <MediaThumb src="inviter.jpg" onRemove={() => {}} />
      </PickTray>

      <PickRegion />

      <WizardFooter />
    </>
  );
}
