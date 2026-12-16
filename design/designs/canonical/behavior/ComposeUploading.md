# ComposeUploading · `spec:design:behavior-compose-uploading`

ALWAYS each picture still uploading wears its progress as a ring on its thumbnail

ALWAYS the picked row carries no crop or edit shortcut of its own

ALWAYS the picked row's first picture wears the Cover badge

WHEN a picture's upload fails -> its thumbnail is marked AND the line One picture didn't upload. stands under the row with Retry and Remove it

WHEN the server refuses a picture at its upload -> the line One picture didn't upload. stands under the row with Remove it alone AND NEVER Retry stands, retrying being unable to change the answer

WHEN more than one picture's upload fails -> each failed thumbnail is marked AND the line N pictures didn't upload., as 2 pictures didn't upload., stands under the row with Retry and Remove them

WHEN press Remove them -> every failed picture leaves the batch

WHEN press Retry -> the failed upload tries again

WHEN press Remove it -> the failed picture leaves the batch

WHEN tap Describe the pictures GIVEN an upload is running -> the describe sheet opens AND NEVER describing waits on the upload

WHEN typing in the title or the description GIVEN an upload is running -> NEVER the writing waits on the upload

ALWAYS an upload has landed only once the server reports its file ready, so a file the server re-encodes after its bytes arrive reads as still uploading until then, its thumbnail keeping its ring

ALWAYS a clip whose re-encode failed reads as a file the server refused, That video didn't upload. with Remove it alone where its row or stage stands and The video didn't upload. on a seal's gate, and never Retry

WHEN press Next GIVEN an upload is still running -> the seal opens gated on the uploads

WHEN press Next GIVEN every upload has landed -> the seal opens ungated

WHEN press the header back arrow -> the crop comes back, one stage behind

WHEN press the header X -> the whole flow is left for where the composer was opened from AND the draft is kept AND the uploads finish quietly AND NEVER a dialog asks

ALWAYS the line under the row reads Limit reached for now. Try again in a little while. in the place of One picture didn't upload. or N pictures didn't upload., its Retry and Remove it or Remove them staying, GIVEN the server refused the upload with RATE_LIMITED past the client's bounded re-sends, waiting helping where an immediate retry does not (jakob 2026-12-16, point 25)
