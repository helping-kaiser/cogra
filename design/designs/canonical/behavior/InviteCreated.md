# InviteCreated · `spec:design:behavior-invite-created`

ALWAYS invites.linkSheet is titled Your invite link and serves the link and nothing else

ALWAYS invites.linkSheet.link holds the link whole, in mono, never truncated, labelled with its use and its state and captioned with when it expires

ALWAYS the word token appears nowhere on the sheet

ALWAYS invites.linkSheet.share, Share link, stands as the sheet's primary, at the column's full width

ALWAYS the invites list stays beneath the sheet, and nothing beneath the scrim takes a tap

WHEN tap invites.linkSheet.link.copy -> the link lands on the clipboard AND the snackbar reads Link copied, save on Android 13 and later, where the system's own confirmation answers alone

WHEN tap invites.linkSheet.share -> the platform's own share sheet opens with the link

WHEN tap invites.linkSheet.share GIVEN the platform has no share sheet -> the link lands on the clipboard AND the snackbar reads Link copied, save on Android 13 and later, where the system's own confirmation answers alone

WHEN tap the scrim, swipe the sheet down, press Back or press Escape -> the sheet closes onto Invites AND the new link stands under Live links
