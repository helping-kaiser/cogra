# PostOpinions · `spec:design:behavior-post-opinions`

ALWAYS postDetail.opinionsSheet opens over the post detail, the post still open beneath it, GIVEN it was opened from the detail's count line or the detail's menu

ALWAYS postDetail.opinionsSheet opens over the host, the list still open beneath it, GIVEN it was opened from Opinions on this in a card's menu — the feed, History, Saved, a profile or a tag page

ALWAYS postDetail.opinionsSheet lists everyone holding an opinion on the post, the same for every reader, the author included

ALWAYS postDetail.opinionsSheet's rows stand strongest first, by the for-or-against value, down past nothing into the ones held against

ALWAYS postDetail.opinionsSheet holds as many rows, postDetail.opinionsSheet.opinion and postDetail.opinionsSheet.redactedOpinion together, as postDetail.card.opinions counts

ALWAYS postDetail.opinionsSheet.redactedOpinion stands for a holder whose account was deleted, where its value puts it, postDetail.opinionsSheet.redactedOpinion.name reading Deleted account in the system's voice, with the reserved disc and no handle line

ALWAYS postDetail.opinionsSheet.redactedOpinion keeps the opinion it holds, read as any row's

WHEN tap postDetail.opinionsSheet.redactedOpinion -> the deleted account's page opens AND its back arrow reads Back to the post

ALWAYS postDetail.opinionsSheet.opinion carries the person, postDetail.opinionsSheet.opinion.avatar, postDetail.opinionsSheet.opinion.name and postDetail.opinionsSheet.opinion.handle, and their public opinion, postDetail.opinionsSheet.opinion.value, its face leading and its pair in the reader's reading mode

ALWAYS postDetail.opinionsSheet.opinion.value.face is 🤔, spoken as the state, never a table face, GIVEN the row's opinion has exactly one number at zero

WHEN tap the scrim, swipe the sheet down, press system Back or press Escape -> the sheet closes AND the post stands open beneath it as it was

ALWAYS postDetail.opinionsSheet.empty alone reads No opinions yet GIVEN the sheet's read finds no opinion, as when Opinions on this is tapped on a post nobody holds an opinion on, or the count it was opened from has gone stale

WHEN the rows do not arrive -> postDetail.opinionsSheet.fault stands in the rows' place under the title, reading Can't reach the server — opinions can't load right now. over postDetail.opinionsSheet.fault.retry, outlined, from every door that opens the sheet, a comment's too, AND NEVER the sheet changes height (jakob 2026-12-28, answers 142, X10)

WHEN tap postDetail.opinionsSheet.fault.retry -> the rows are read again AND postDetail.opinionsSheet.loading, Loading…, stands in the fault's place once the read is 200ms late

WHEN the rows have not arrived 200ms after the sheet opened -> postDetail.opinionsSheet.loading, Loading…, stands in the rows' place, on the first read as after postDetail.opinionsSheet.fault.retry AND NEVER a skeleton row or a spinner appears (round 90, by the form of RefsSheet.md)

ALWAYS postDetail.opinionsSheet opens at its full height at once, 88% of the screen, and keeps it whatever arrives, its rows, No opinions yet, Loading… or the fault, GIVEN the door it was opened from carries no number: a card's menu, the post page's menu or its line where the count was not read, and the stream's menu where the count cannot be read (jakob 2026-12-29, answers 147, point 4, for now)
