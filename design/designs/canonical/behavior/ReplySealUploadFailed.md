# ReplySealUploadFailed · `spec:design:behavior-reply-seal-upload-failed`

WHEN one of the reply's picture uploads fails while the seal waits on it -> the gate line reads One picture didn't upload. Signing waits for it. followed by Retry AND Sign comment is disabled

WHEN the reply's clip upload fails while the seal waits on it -> the gate line reads The video didn't upload. Signing waits for it. followed by Retry AND Sign comment is disabled

WHEN the server refuses one of the reply's picture uploads while the seal waits on it -> the gate line reads One picture didn't upload. alone in the error ink AND NEVER Signing waits for it. stands beside it AND NEVER Retry stands AND Sign comment is disabled AND Back is the way out, to the composer, where Remove it stands

WHEN the server refuses the reply's clip upload while the seal waits on it -> the gate line reads The video didn't upload. alone in the error ink AND NEVER Signing waits for it. stands beside it AND NEVER Retry stands AND Sign comment is disabled AND Back is the way out, to the composer, where Remove it stands

ALWAYS the gate line's fact One picture didn't upload. wears the error ink and Signing waits for it. the quiet voice

ALWAYS Sign comment is disabled and the gate line says why GIVEN the failed reading stands

ALWAYS every row of the reply's seal reads back as it did while the upload ran GIVEN the failed reading stands

ALWAYS no Remove it stands on the reply's seal

WHEN an upload fails GIVEN Sign comment was pressed while the uploads ran -> the held press drops AND Sign comment reads Sign comment again AND Back reads Back again AND NEVER anything is signed

WHEN press Retry -> the upload starts again AND the gate line returns to its running reading AND Sign comment is enabled again AND NEVER signing proceeds until Sign comment is pressed again

WHEN press Sign comment GIVEN the failed reading stands -> NEVER anything is signed AND NEVER the press is held

WHEN the reader goes one stage back GIVEN the failed reading stands -> the failed picture's tile in the reply composer is marked AND the line One picture didn't upload. stands under the composer's media row with Retry and Remove it

WHEN press Remove it on the failed picture one stage back -> the picture leaves the reply AND the reply's seal has nothing left to wait for on it

ALWAYS the gate line reads Limit reached for now. Try again in a little while. Signing waits for it. followed by Retry, in the place of One picture didn't upload. or The video didn't upload., GIVEN the server refused the upload with RATE_LIMITED past the client's bounded re-sends, waiting helping where an immediate retry does not (jakob 2026-12-16, point 25)
