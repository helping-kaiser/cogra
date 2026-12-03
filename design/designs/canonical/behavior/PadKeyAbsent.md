# PadKeyAbsent · `spec:design:behavior-pad-key-absent`

WHEN tap a stance face GIVEN the signing key is not on this device -> the pad opens carrying the key notice AND NEVER anything is signed

WHEN press and hold a stance face GIVEN the signing key is not on this device -> the pad opens carrying the key notice, as a tap opens it AND NEVER anything is signed

ALWAYS the pad still shows its own ?, How opinions work, the standing line, the pick's readout and the field, as every pad does, GIVEN the signing key is not on this device

ALWAYS the notice Your key isn't on this browser stands where the landing line and the actions would, with Signing needs your key, which isn't in this browser — the write waits as pending. and Restore the key with your recovery code to finish. over Restore the key

ALWAYS no Set, no Cancel and no Walk it back stand on the pad GIVEN the signing key is not on this device

ALWAYS the notice wears the tertiary container, never the error colour

ALWAYS nothing is staged on the server and nothing is signed GIVEN the signing key is not on this device

WHEN drag on the pad field -> the pick moves AND its face and pair follow AND NEVER anything is signed

WHEN tap the notice's ? -> the dialog Your key opens with Your key lives where you made it or last restored it, never held by CoGra — nothing is signed in your name without it. and Your recovery code brings it here. A pick you keep waits on this browser until then, and you review every kept pick before it's signed.

ALWAYS the pad's Your key dialog says only what the notice does not, and never repeats that signing needs the key or that the recovery code restores it

WHEN the alternates open GIVEN the signing key is not on this device -> the alternates carry the pad's key notice where the landing line and the row of actions were, Your key isn't on this browser over its two lines and Restore the key, with Keep it pending, restore later under it AND NEVER Sign it, Cancel or Walk it back stands

WHEN press Keep it pending, restore later in the alternates -> the alternates close AND the pick waits on this device as the pad keeps one AND NEVER anything is staged or signed

WHEN press outside the alternates or press the system's Back GIVEN the signing key is not on this device -> the alternates close AND the pick is dropped AND NEVER the pick is kept

WHEN press Restore the key -> the key's restore opens

WHEN press Restore the key GIVEN a browser that cannot hold a key -> KeyCeremonyUnsupported opens in the restore's place AND NEVER the recovery code is typed

WHEN press feed.card.actionRow.stance.pad.keepPending -> the pad closes AND the pick waits on this device AND feed.card.actionRow.stance.anchor wears the kept pick's face with Waiting for your key under it AND NEVER anything is staged or signed

WHEN press outside the pad or press the system's Back -> the pad closes AND the pick is dropped, as a Cancel drops one AND NEVER the pick is kept

ALWAYS a pick is kept only by Keep it pending, restore later, never as the side effect of leaving

WHEN tap a kept pick's face GIVEN the key is still not on this device -> the pad opens again holding the kept pick

WHEN press feed.card.actionRow.stance.pad.keepPending GIVEN a pick is already kept on the same target -> the new pick replaces the kept one

ALWAYS a kept pick lives on this device only and survives a restart

ALWAYS several picks can wait at once, one per target

ALWAYS a remembered sign-out keeps every kept pick on the device

WHEN the reader signs out of an account set to forget this device GIVEN the key is backed up -> the kept picks are cleared with the draft

WHEN the reader signs out of an account set to forget this device GIVEN this device holds the only copy of the key -> the sign-out asks first, naming the key, the draft and the kept picks AND the kept picks stay sealed on this device unless the reader erases them

WHEN the session is ended from elsewhere -> every kept pick stays on this device, sealed and unusable until this device signs in again online with the account's current credentials AND NEVER a kept pick is destroyed

WHEN the key is restored GIVEN plain picks, opinions or feelings, are kept pending -> they sign together in one batch the reader reviews first AND NEVER a kept pick is signed silently

ALWAYS a kept vouch-back or approval never joins the kept picks' batch: it surfaces as its own card and signs through its own pad, its ceremony kept

ALWAYS the notice drops Restore the key and reads This account has no backup, so the key can't be brought here yet. Make a recovery code on the device that holds it, then restore it here. Until then, anything you sign waits as pending. GIVEN the account has no backup

ALWAYS the pad's notice reads This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., the standing card's own title and sentences, with no ?, no Restore the key and no Keep it pending, restore later, and nothing is staged or signed, GIVEN the account can never sign again

WHEN press outside the pad or press the system's Back GIVEN the account can never sign again -> the pad closes AND the pick is dropped AND NEVER the pick is kept

ALWAYS the alternates carry the same notice in their key notice's place, with no Sign it, no Restore the key and no Keep it pending, restore later, GIVEN the account can never sign again

ALWAYS the feed beneath carries FeedLockLost's standing card in the key card's place GIVEN the account can never sign again
