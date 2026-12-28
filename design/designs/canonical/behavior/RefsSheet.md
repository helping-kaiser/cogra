# RefsSheet · `spec:design:behavior-refs-sheet`

ALWAYS every signed tag and reference on the node stands as one row, its mark, its name and its signed pair

ALWAYS the References section's rows are as many as the card's reference count, whatever kind each row points at

ALWAYS a tag's pair reads its confidence unsigned and a reference's pair reads both values signed

ALWAYS Still settling stands at the edge of a row's pair GIVEN that act has not landed

ALWAYS a reference row reads Removed by its author in the name's place, its mark's tile empty, and stays a door GIVEN its author removed the post or comment it points at, one swept with an account its own person deleted included

ALWAYS a reference row reads Removed under the platform's rules in the name's place in place of Removed by its author, the row otherwise as a removed one stands, GIVEN a passed proposal or CoGra removed the post or comment it points at, one swept with an account CoGra ended included

ALWAYS a reference row keeps the post's or comment's title or words GIVEN it is a deleted account's and still there

ALWAYS a person's reference row reads Deleted account in the name's place, the reserved disc in the avatar's place, and never a handle GIVEN the account is deleted

WHEN tap a person's reference row GIVEN the account is deleted -> the deleted account's page opens

WHEN tap a tag row GIVEN the sheet was not opened from that tag's own page -> the tag's page opens

WHEN tap a tag row GIVEN the sheet was opened from that tag's own page -> NEVER anything changes

WHEN tap a person's reference row -> their profile opens

WHEN tap a post's reference row -> the cited post opens

WHEN tap a comment's reference row -> the comment opens in its thread

WHEN tap a post's reference row GIVEN the post was removed -> the removed post's page opens, its mark standing there (jakob 2026-12-09, hand test H1)

WHEN tap a comment's reference row GIVEN the comment was removed -> its thread opens landed at the removed comment's place, the comment standing there as its mark (jakob 2026-12-09, hand test H1b)

WHEN tap the scrim, swipe the sheet down, press system Back or press Escape -> the sheet closes AND nothing changes

WHEN the sheet opens -> postDetail.refsSheet stands at its final height at once, its rows' place as tall as the card's tag and reference counts AND NEVER the sheet grows when the rows arrive

WHEN the rows have not arrived 200ms after the sheet opened -> postDetail.refsSheet.loading stands in the rows' place, reading Loading… AND NEVER a skeleton row or a spinner appears

WHEN the rows do not arrive -> postDetail.refsSheet.fault stands in the rows' place under the title, reading Can't reach the server — references can't load right now. over postDetail.refsSheet.fault.retry, outlined AND NEVER the sheet changes height

WHEN tap postDetail.refsSheet.fault.retry -> the rows are read again AND Loading… stands in the fault's place once the read is 200ms late

ALWAYS the rows scroll inside the sheet GIVEN they outgrow its ceiling
