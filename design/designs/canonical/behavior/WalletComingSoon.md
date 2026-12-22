# WalletComingSoon · `spec:design:behavior-wallet-coming-soon`

WHEN tap wallet.bottomBar.walletSlot -> the Wallet tab's root opens, wallet.comingSoonCard reading Wallet — coming soon and nothing more AND wallet.bottomBar.walletSlot stands selected AND NEVER the tap does nothing

ALWAYS the wallet's coming-soon page serves every reader state with one face: a member, a member whose key is elsewhere, an applicant, a turned-down applicant and a guest

ALWAYS the wallet's coming-soon page offers no action and names no date

ALWAYS the wallet's coming-soon page wears wallet.bottomBar with all five slots and no back arrow

ALWAYS wallet.band carries wallet.band.chats and wallet.band.bell GIVEN the reader is signed in

ALWAYS wallet.band and wallet.bottomBar are the bare view's, wallet.band carrying no bell, GIVEN the reader is a guest

WHEN tap wallet.band.chats, wallet.bottomBar.composeSlot or wallet.bottomBar.profileSlot GIVEN the reader is a guest -> the guest gate opens AND NEVER the surface behind it opens

WHEN tap wallet.bottomBar.feedSlot GIVEN the reader is a guest -> the bare view opens

WHEN tap wallet.bottomBar.walletSlot GIVEN the page is scrolled -> the page returns to its top

WHEN tap wallet.bottomBar.walletSlot GIVEN the page is at its top -> NEVER anything changes

WHEN press Android's system Back on the wallet's coming-soon page -> Feed's root opens for the reader's state AND NEVER the app leaves from the Wallet tab

WHEN press the browser's back on the wallet's coming-soon page -> the browser's own history decides where it goes

ALWAYS wallet.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press wallet.legal.imprint, wallet.legal.privacy or wallet.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no wallet.legal stands GIVEN the reader is signed in
