# ComposeSealUploading · `spec:design:behavior-compose-seal-uploading`

ALWAYS the line Uploading N of M — signing waits for the pictures., or Uploading N of M — signing waits for the picture. where M is 1, stands above Sign and publish GIVEN pictures are uploading (jakob 2026-10-05)

ALWAYS the line Uploading N of M — signing waits for the video. stands above Sign and publish GIVEN a clip is uploading

ALWAYS Sign and publish is enabled GIVEN an upload is running

WHEN press Sign and publish GIVEN an upload is running -> Sign and publish refuses a second press AND NEVER anything is signed before the last upload lands AND NEVER Sign and publish dims

WHEN the signing has not answered 200ms after the press GIVEN Sign and publish was pressed while the uploads ran -> Sign and publish reads Signing and publishing… in its own place AND NEVER a spinner appears

WHEN the signing has not answered 5s after the press GIVEN Sign and publish was pressed while the uploads ran -> the subline under the total reads Still signing — the network is slow right now. AND NEVER a progress indicator appears

ALWAYS an upload has landed only once the server reports its file ready, so a clip the server re-encodes after its bytes arrive reads as still uploading until then, the gate line counting it among the uploads still running and signing waiting on it

ALWAYS a clip whose re-encode failed reads as a file the server refused, That video didn't upload. with Remove it alone where its row or stage stands and The video didn't upload. on a seal's gate, and never Retry

WHEN the last upload lands GIVEN Sign and publish was pressed while the uploads ran -> signing proceeds AND NEVER a second press is asked

WHEN an upload fails GIVEN Sign and publish was pressed while the uploads ran -> the held press drops AND Sign and publish reads Sign and publish again AND Back reads Back again AND NEVER anything is signed

WHEN press Retry GIVEN the held press dropped -> the gate runs again AND NEVER signing proceeds until Sign and publish is pressed again

WHEN the server refuses a picture's upload while the seal waits on it -> the gate line reads One picture didn't upload. alone in the error ink AND NEVER Signing waits for it. stands beside it AND NEVER Retry stands AND Sign and publish is disabled AND Back is the way out, to the stage that holds Remove it

WHEN the server refuses the clip's upload while the seal waits on it -> the gate line reads The video didn't upload. alone in the error ink AND NEVER Signing waits for it. stands beside it AND NEVER Retry stands AND Sign and publish is disabled AND Back is the way out, to the stage that holds Remove it

WHEN the last upload lands GIVEN Sign and publish was not pressed -> the upload line goes AND Sign and publish stays as it was

ALWAYS every act the signature commits is read back in the acts card while the uploads run

WHEN press the header back arrow GIVEN Sign and publish was not pressed -> the details stage comes back with its uploads running

WHEN press Back GIVEN Sign and publish was not pressed -> the details stage comes back with its uploads running

WHEN press the header X GIVEN Sign and publish was not pressed -> the whole flow is left for where the composer was opened from AND the draft is kept AND the uploads finish quietly AND NEVER a dialog asks

WHEN press Sign and publish GIVEN an upload is running -> Back reads Close in its place from the press itself AND the header X is named Close

WHEN press Close, the header back arrow, the header X or the system's Back GIVEN Sign and publish was pressed while the uploads ran -> the seal closes AND the uploads finish AND the signing proceeds once the last upload lands AND its wait and its answer stand at the feed's head as SigningAfterClose draws them AND NEVER the post is cancelled

WHEN an upload fails GIVEN the seal was closed after Sign and publish was pressed -> nothing is signed AND the feed head's wait goes AND the draft stays on this device AND the post stands as a row on DidntSign AND the feed's head carries its door card

ALWAYS the gate line reads Limit reached for now. Signing waits for it. followed by Retry, in the place of One picture didn't upload. or The video didn't upload., GIVEN the server refused the upload with RATE_LIMITED past the client's bounded re-sends, waiting helping where an immediate retry does not (jakob 2026-12-16, point 25, in its short form)

WHEN press the browser's back on the web GIVEN Sign and publish was pressed while the uploads ran and still waits for them -> the browser's own history decides where the reader stands AND the waiting press is let go AND the uploads go on AND NEVER anything is signed until Sign and publish is pressed again (jakob 2026-12-30, answers 149, 9)
