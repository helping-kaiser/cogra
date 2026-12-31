# ReplySealUploading · `spec:design:behavior-reply-seal-uploading`

ALWAYS the line Uploading N of M — signing waits for the pictures., or Uploading N of M — signing waits for the picture. where M is 1, stands above Sign comment GIVEN the reply's pictures are uploading (jakob 2026-10-05)

ALWAYS the line Uploading N of M — signing waits for the video. stands above Sign comment GIVEN the reply's clip is uploading

ALWAYS Sign comment is enabled GIVEN an upload is running

WHEN press Sign comment GIVEN an upload is running -> Sign comment refuses a second press AND NEVER anything is signed before the last upload lands AND NEVER Sign comment dims

WHEN the signing has not answered 200ms after the press GIVEN Sign comment was pressed while the uploads ran -> Sign comment reads Signing comment… in its own place AND NEVER a spinner appears

WHEN the signing has not answered 5s after the press GIVEN Sign comment was pressed while the uploads ran -> the subline under the total reads Still signing — the network is slow right now. AND NEVER a progress indicator appears

ALWAYS an upload has landed only once the server reports its file ready, so a clip the server re-encodes after its bytes arrive reads as still uploading until then, the gate line counting it among the uploads still running and signing waiting on it

ALWAYS a clip whose re-encode failed reads as a file the server refused, That video didn't upload. with Remove it alone where its row or stage stands and The video didn't upload. on a seal's gate, and never Retry

WHEN the last upload lands GIVEN Sign comment was pressed while the uploads ran -> signing proceeds AND NEVER a second press is asked

WHEN an upload fails GIVEN Sign comment was pressed while the uploads ran -> the held press drops AND the gate line takes its fault reading AND Sign comment reads Sign comment again AND Back reads Back again AND NEVER anything is signed

WHEN press Retry GIVEN the held press dropped -> the gate runs again AND NEVER signing proceeds until Sign comment is pressed again

WHEN the last upload lands GIVEN Sign comment was not pressed -> the upload line goes AND Sign comment stays as it was

WHEN press Sign comment GIVEN an upload is running -> Back reads Close in its place from the press itself AND the header X is named Close

WHEN press Close, the header back arrow, the header X or the system's Back GIVEN Sign comment was pressed while the uploads ran -> the seal closes AND the uploads finish AND the signing proceeds once the last upload lands AND its wait and its answer stand on the parent it answers, where the new reply settles as SigningAfterClose draws them AND NEVER the reply is cancelled

WHEN an upload fails GIVEN the seal was closed after Sign comment was pressed -> nothing is signed AND the wait on the parent it answers goes AND the reply stands as a row on DidntSign AND the feed's head carries its door card

WHEN press the browser's back on the web GIVEN Sign comment was pressed while the uploads ran and still waits for them -> the browser's own history decides where the reader stands AND the waiting press is let go AND the uploads go on AND NEVER anything is signed until Sign comment is pressed again (jakob 2026-12-30, answers 149, 9)
