# Landing · `spec:design:behavior-landing`

ALWAYS Landing stands only on the web, and the app never carries it (jakob 2026-12-21, B2, B3)

WHEN the web's root is opened in a browser GIVEN the reader is signed out -> Landing opens (jakob 2026-12-21, B2)

WHEN the web's root is opened GIVEN the reader is signed in -> the app opens where app-open lands for the account AND NEVER Landing shows (jakob 2026-12-21, B5)

WHEN the web app is opened from the home screen GIVEN the reader is signed out -> SignIn opens AND NEVER Landing shows (jakob 2026-12-21, L1)

WHEN tap landing.signInDoor -> SignIn opens (jakob 2026-12-21, B6)

WHEN tap landing.invite GIVEN no invite link is held -> InviteEntry opens

WHEN tap landing.browse -> FeedBare opens

WHEN tap landing.install.android.apk -> the browser downloads the app

WHEN tap landing.foot.about -> About opens

ALWAYS landing.signInDoor is the one filled control on the page, and landing.invite stands outlined beside it (jakob 2026-12-21, N4)

ALWAYS landing.install stands under the doors on the first screen, titled Add CoGra to your home screen (jakob 2026-12-21, B1, N1)

ALWAYS landing.install.ios stands first and landing.install.android.apk follows under the steps as one quiet line, with no landing.install.android.chrome and no labels GIVEN an iPhone (jakob 2026-12-21, N2, N3)

ALWAYS landing.install.android.apk stands first as a pill on the ground colour and landing.install.android.chrome follows it, with no landing.install.ios and no labels GIVEN an Android phone (jakob 2026-12-21, N2, N4, L10)

ALWAYS every way stands under its label, landing.install.android first and landing.install.ios after it, and the iPhone steps may fall below the first screen GIVEN a phone whose kind is not known (jakob 2026-12-21, N2, L7)

ALWAYS landing.install reads landing.install.open under its title with landing.install.qr beside it, and stands landing.install.ios and landing.install.android side by side GIVEN a window 900 or wider, as LandingWide draws it (jakob 2026-12-21, N1, N2, N5; the width jakob 2026-12-21, L1-6)

ALWAYS landing.install.qr is a code of https://cogra.me and nothing else, drawn by the web build; the board marks only its place and size (jakob 2026-12-21, L3)

WHEN Landing opens -> NEVER anything about the visitor is counted, tagged or reported AND NEVER anything is loaded from another host (jakob 2026-12-21, L5; the Privacy Policy's promise)

ALWAYS landing.walk is decoration: hidden from assistive technology, its dots take no focus, and it answers a pointer and a tap only (jakob 2026-12-21, L4)

ALWAYS landing.walk stands whole and still when Landing arrives, its walk drawn out and every reach at rest, as nothing inside an arriving screen animates

WHEN a pointer or a tap reaches a near dot of landing.walk -> its reach draws in from it, as drawn (jakob 2026-12-21, B8, L8) WITHIN --duration-medium-2 AND its second step lights --duration-short-4 after AND the reach drawn before withdraws toward its dot WITHIN --duration-short-4

WHEN a pointer or a tap reaches a near dot of landing.walk GIVEN reduced motion is set -> its reach stands at once AND NEVER a trail travels or fades (jakob 2026-12-21, B8)

ALWAYS at most one reach of landing.walk stands drawn out at a time (jakob 2026-12-21, L8)

WHEN the web's root is opened GIVEN the session is not yet read -> an empty frame stands until it is read AND NEVER Landing shows first to a reader who turns out signed in (jakob 2026-12-21, L1-1)

WHEN tap landing.invite GIVEN a live invite link is held -> Join opens with the link in hand AND NEVER the invite door is shown (jakob 2026-12-21, L1-2)

WHEN tap landing.invite GIVEN the invite link held no longer works -> JoinInvalid opens (jakob 2026-12-21, L1-2)

ALWAYS landing.wordmark is no link (jakob 2026-12-21, L1-4)

WHEN Landing opens -> Landing decides the device from what the browser reports, on the server AND NEVER asks the reader (jakob 2026-12-21, L1-5)

WHEN Landing opens -> NEVER Landing carries a field, a form or a box to tick (jakob 2026-12-21, L1-10)

WHEN Landing opens -> NEVER Landing asks for anything: no consent banner, no permission, no install prompt opened by itself, no sign-up (jakob 2026-12-21, L1-10)

ALWAYS the page scrolls when its content outgrows the screen at any width or text size (jakob 2026-12-21, L1-11)

ALWAYS landing.foot.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, after landing.foot.about in the same foot (jakob 2026-12-22)

WHEN press landing.foot.legal.imprint, landing.foot.legal.privacy or landing.foot.legal.terms -> the page it names opens, its back arrow a plain Back AND that arrow returns Landing (jakob 2026-12-22)
