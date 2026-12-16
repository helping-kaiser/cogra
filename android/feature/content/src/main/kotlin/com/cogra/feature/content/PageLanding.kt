// THE LANDING AFTER CREATING A POST, AND AFTER EDITING ONE, COUNTS FOR NOTHING
// (jakob 2026-12-16, seam 669 point 2): the post's page reached by the reader's
// own act is no seeing — the post neither joins the seen record the feed's New /
// `Already seen` split is cut from nor History, which is the same record, until
// it is met again. web's twin is the post page's `publishLanding`.
//
// The landings on this client:
// - the wizard's `ComposeLanded`, a fresh page opened with `published`;
// - a taken edit opened from a card, a fresh page opened with `edited`;
// - a taken edit opened from the post's own page, which returns to that page
//   (its back-stack signal, `refreshSignal`).
// The landing lasts while the reader stays on the page: leaving it for another
// page ends it, so Back to it, or any later visit, counts as before. A
// configuration change is no leaving.

package com.cogra.feature.content

/** Where a post's page stands toward its landing. */
enum class PageLanding {
    /** The page has not opened its post yet. */
    NOT_OPENED,

    /** The page is the reader's landing after their own create or edit: it reports nothing seen. */
    LANDING,

    /** An ordinary visit: the page counts as a seeing. */
    MET,
}

/**
 * Whether the page counts for nothing in this frame. [opensAsLanding] is the
 * route's own word (`published` or `edited`), read before the view model has
 * opened the post; [ownEditReturned] is the back stack's signal that the
 * reader's own edit was just taken and returned here, read before the page
 * consumes it — so the first frame of either landing already reports nothing.
 */
internal fun pageCountsForNothing(state: PageLanding, opensAsLanding: Boolean, ownEditReturned: Boolean): Boolean =
    ownEditReturned ||
        when (state) {
            PageLanding.NOT_OPENED -> opensAsLanding
            PageLanding.LANDING -> true
            PageLanding.MET -> false
        }
