# PageNotFound · `spec:design:behavior-page-not-found`

WHEN an address of the web app is opened GIVEN it names no page -> pageNotFound.absence reads This page doesn't exist. AND pageNotFound.header carries its back arrow with no title and no menu (jakob 2026-12-28, F)

ALWAYS this screen is the web's alone, the phone app having no address a reader can open wrongly

ALWAYS an address of a post, a comment or a profile that resolves to nothing never reaches this screen: PostNotFound, CommentNotFound and ProfileNotFound answer it

ALWAYS the screen is the answer no, never the failure voice and never a fault line, and nothing on it retries

ALWAYS pageNotFound.header.back is named Back to CoGra and is the screen's one way on, no bottom bar standing under it

WHEN press pageNotFound.header.back -> the app's root opens, the landing signed out and the feed signed in (jakob 2026-12-28, F)
