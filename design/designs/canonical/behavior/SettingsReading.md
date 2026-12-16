# SettingsReading · `spec:design:behavior-settings-reading`

WHEN tap What your feed shows -> the filter sheet opens over settings, titled What your feed shows AND settings stays beneath the scrim, inert

ALWAYS the sheet is the feed's own filter sheet, its sections and hints the feed's

ALWAYS the sheet stands as tall as its content, never taller than 88% of the screen's height, its foot pinned and its sections scrolling above it where they outrun that height (jakob 2026-11-17, C5)

ALWAYS the sheet's foot holds Reset in its corner and Done at its end, and carries no reading of the staged filter

ALWAYS the sheet's "?" stands on the title's row and is named How the filter works

WHEN the sheet opens -> it shows the reader's own default, or CoGra's where the reader has set none AND focus moves to its title

WHEN tap a kind, form or also-show chip -> the chip's change is staged AND NEVER the default changes before Done

WHEN tap Ranked or Newest -> that order is staged as the default AND NEVER the default changes before Done

WHEN tap settings.feedSheet.people.everyone or settings.feedSheet.people.yourPeople -> that choice is staged as the default AND NEVER the default changes before Done

ALWAYS settings.feedSheet.people holds the rows settings.feedSheet.people.everyone and settings.feedSheet.people.yourPeople, one on and never both

ALWAYS settings.feedSheet.people.sign stands under settings.feedSheet.people.yourPeople as one line of three words, settings.feedSheet.people.sign.for, settings.feedSheet.people.sign.against and settings.feedSheet.people.sign.either, the chosen word in primary ink GIVEN settings.feedSheet.people.yourPeople is on

WHEN tap settings.feedSheet.people.sign.for, settings.feedSheet.people.sign.against or settings.feedSheet.people.sign.either -> that word is staged as the default AND NEVER the default changes before Done

WHEN tap the already-seen toggle -> the toggle flips, staged AND NEVER the default changes before Done

WHEN tap Reset -> CoGra's own default is staged AND NEVER the reader's own default is staged AND NEVER the default changes before Done

WHEN press Done -> the sheet closes AND the staged filter is saved as the reader's own default AND the What your feed shows row reads it back in the filter pill's words AND focus returns to the row

ALWAYS a feed opens with the reader's saved default GIVEN no filter committed inside that feed stands on this device

WHEN press Done GIVEN a filter committed inside a feed stands on this device -> that feed keeps opening with the committed filter AND NEVER the newly saved default replaces it

ALWAYS search's order follows the reader's saved default, search's kinds stay search's own, and the already-seen toggle reaches the feed alone

ALWAYS the reader's saved default stays on this device

WHEN tap the scrim -> the sheet closes AND the default is what it was AND NEVER anything staged applies

WHEN swipe the sheet down, press system Back or press Escape -> the sheet closes AND the default is what it was AND NEVER anything staged applies

ALWAYS CoGra's own default order reads Newest GIVEN the ranker has not shipped
