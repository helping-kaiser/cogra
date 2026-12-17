# FeedDeleting · `spec:design:behavior-feed-deleting`

ALWAYS feed.deletionBand rides every logged-in surface GIVEN the account's confirmed deletion is in its grace period

ALWAYS feed.deletionBand stands in the root's band, collapsing and returning with it, and directly under the page header on an inner surface

ALWAYS feed.deletionBand reads Your account is deleted in 6 days. with Cancel, counting the days left GIVEN the content sweep was not opted into

ALWAYS feed.deletionBand reads Your account and everything you posted are deleted in 6 days. with Cancel, counting the days left GIVEN the content sweep was opted into

ALWAYS feed.deletionBand counts the days left to the nearest whole day while 24 hours or more remain, then the hours left, rounded up

ALWAYS feed.deletionBand stands and the borrowed view's band does not GIVEN the account's confirmed deletion is in its grace period and the reader borrows a view

ALWAYS the feed under feed.deletionBand is unchanged, with the reader's own posts in it GIVEN the account's confirmed deletion is in its grace period

ALWAYS nothing is redacted and nothing is withdrawn GIVEN the account's confirmed deletion is in its grace period

WHEN tap Cancel on feed.deletionBand -> the request is abandoned AND feed.deletionBand goes AND the snackbar reads Canceled — your account stays. AND NEVER the snackbar offers Undo AND NEVER a confirmation screen opens

WHEN tap Cancel on feed.deletionBand GIVEN the reader is offline -> feed.deletionBand stays AND the deletion still stands AND feed.deletionBand.line keeps its sentence whole on its own line AND under it, on a line of its own, feed.deletionBand.fault reads That didn't go through. in the failure voice with feed.deletionBand.fault.retry at its end AND feed.deletionBand.cancel is gone while the line stands, feed.deletionBand.fault.retry taking its place AND NEVER the snackbar carries the failure (jakob 2026-12-11; jakob 2026-12-15; the layout jakob 2026-12-16, point 17)

WHEN the deletion runs at its deadline GIVEN a session is on this device -> the reader lands signed out on the bare view AND the snackbar reads Your account is deleted. AND NEVER the sign-in screen opens

WHEN tap feed.deletionBand.fault.retry -> the cancel is asked again AND it answers as a tap of feed.deletionBand.cancel does, the band going and the snackbar reading Canceled — your account stays. once it lands, the line and Retry staying when it does not go through again
