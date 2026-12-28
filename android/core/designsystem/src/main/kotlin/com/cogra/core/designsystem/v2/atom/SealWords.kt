// The words every seal says alike (copy-voice, *Faults by code* and *Commits
// that wait*; `_shared.jsx`). A sentence that names what one seal keeps, such
// as the write rule's fact, stays with that seal.

package com.cogra.core.designsystem.v2.atom

/** Under the count, past 5s of signing. */
const val SEAL_SLOW_LINE = "Still signing — the network is slow right now."

/** No answer reached the seal. */
const val SEAL_OFFLINE_LINE = "That didn't send. Try again."

/**
 * An answered refusal, and the device's own refusal read as one (copy-voice,
 * *One rule for a refused or failed act*).
 */
const val SEAL_NOT_THROUGH_LINE = "That didn't go through. Try again."

/** `EMAIL_NOT_VERIFIED`: what the refusal asks for before a Retry can help (NetworkError.md:43). */
const val SEAL_VERIFY_EMAIL_LINE = "Verify your email first — the link is in your inbox."

/** A refusal the picking stage should have blocked: the system telling on itself. */
const val SEAL_BUG_TITLE = "This shouldn't have happened"
const val SEAL_BUG_FACT =
    "That's a fault on our side, not yours. Nothing was signed, and telling us helps us fix it."
const val SEAL_TRY_AGAIN = "Try again"
const val SEAL_REPORT = "Report a problem"

/** The write rule's refusal. */
const val WRITE_RULE_TITLE = "You've reached the signing limit"
