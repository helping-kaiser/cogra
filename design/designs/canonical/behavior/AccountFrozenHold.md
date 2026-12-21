# AccountFrozenHold · `spec:design:behavior-account-frozen-hold`

WHEN the right password signs in GIVEN the account is under a legal hold -> the legal-hold screen opens alone AND NEVER the feed, a bottom bar, a tab or a header stands (jakob 2026-12-07, Zk1 and "Yes, take C")

WHEN a signed-in device makes its next request GIVEN the account was put under a legal hold meanwhile -> the app falls straight to the legal-hold screen AND NEVER the session ends (jakob 2026-12-07, Zk2)

ALWAYS frozen.line reads This account is frozen. Write to contact@cogra.me. as on the ordinary frozen screen, and never a reason stands (jakob 2026-12-08, Zk6; jakob 2026-12-21, point 1)

ALWAYS the address in frozen.line never breaks across lines, its full stop kept with it

ALWAYS no key step stands and nothing on the screen speaks of the key (jakob 2026-12-07, "Yes, take C"; jakob 2026-12-08, Zk6)

WHEN tap frozen.leave -> the session ends AND the sign-in screen opens AND the key, the draft, any picks kept pending, the rows on DidntSign, the did-not-land cards and the recent searches stay on this device AND NEVER a dialog asks AND NEVER anything is cleared, whatever the don't-remember switch says (jakob 2026-12-08, Zk7 and Zk9)

WHEN the sign-out has not answered 200ms after the press of frozen.leave -> frozen.leave reads Signing out… in its own place AND NEVER a spinner appears

ALWAYS signing in still reaches the legal-hold screen while the hold stands, the server issuing a fresh device lock, and a device lock made before the hold stays shut until the hold ends (jakob 2026-12-08, Zk10)

ALWAYS no Delete account stands on the legal-hold screen, and the account is never deleted from it (jakob 2026-12-07, Zk4)

WHEN the hold becomes an ordinary freeze GIVEN the legal-hold screen stands -> AccountFrozen stands in its place AND NEVER the session ends AND NEVER a snackbar or a dialog answers (jakob 2026-12-21, point 17)

WHEN the freeze ends GIVEN the legal-hold screen stands -> the app opens as it opens for an account that is not frozen AND NEVER the session ends AND NEVER a snackbar answers (jakob 2026-12-21, point 17)

ALWAYS others see no change and no mark on an account under a legal hold, its profile or its content (jakob 2026-12-04, Z2)

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach
