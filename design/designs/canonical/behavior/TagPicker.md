# TagPicker · `spec:design:behavior-tag-picker`

ALWAYS the picker is the only place a tag's name is typed: every composer's and every edit's + Add a tag opens it, and no composer carries a typed tag field of its own

ALWAYS the results' first row is the canonicalized typed name GIVEN the typed name is a legal tag name

ALWAYS the picker offers no name to add and shows no refusal, tagPicker.rule standing under tagPicker.nameField as at rest, GIVEN tagPicker.nameField is empty or holds only the one leading # its canonical form strips, since a tag has no empty name

WHEN press the keyboard's action key GIVEN tagPicker.nameField is empty or holds only the one leading # -> NEVER a tag is staged AND NEVER a refusal appears

ALWAYS a staged tag stands only in the staged section, the first rows of the one scrolling list, above the results

ALWAYS the staged section shows at most three staged tags, the three newest, newest on top

ALWAYS tagPicker.staged.door reads Show all under the three GIVEN more than three tags are staged

WHEN tap tagPicker.staged.door -> the sheet that holds every staged tag rises over the picker, the one the seals open AND NEVER the staged section unfolds in place

ALWAYS the three staged rows stay above the results while a name is typed, and their × un-stages

WHEN press the keyboard's action key GIVEN the typed name is a legal tag name -> the first row's name is staged in the composer's tags AND the first row moves to the top of the staged section AND the status message announces the stage, Added — in the staged list. AND NEVER the picker closes

WHEN press the keyboard's action key GIVEN tagPicker.nameField refuses the typed name -> NEVER a tag is staged AND the refusal stays under tagPicker.nameField

WHEN tap a row in the list -> the row's name is staged in the composer's tags AND the row moves to the top of the staged section AND the status message announces the stage, Added — in the staged list. AND NEVER the picker closes

WHEN tap the remove control of a staged row -> the row's name is unstaged from the composer's tags AND the row leaves the staged section AND the status message announces the unstage, Removed from the staged list. AND NEVER the picker closes

WHEN tap Done -> the picker closes to the composer it was opened from AND NEVER a staged tag is unstaged

WHEN press the header back -> the picker closes to the composer it was opened from AND NEVER a staged tag is unstaged

WHEN tap a row in the list GIVEN the row's name is withdrawn in the edit the picker was opened from -> the name's withdrawal is unstaged AND NEVER a second record is staged for the name

WHEN press the keyboard's action key GIVEN the typed name is withdrawn in the edit the picker was opened from -> the name's withdrawal is unstaged AND NEVER a second record is staged for the name

ALWAYS the back arrow reads Back to the post from a post's composer or its edit, and Back to the comment from a reply's composer or a comment's edit

WHEN the picker opens -> tagPicker.nameField takes focus AND the keyboard rises

WHEN the keyboard is up -> the picker's pinned button rides directly above the keyboard AND the list scrolls in what is left AND NEVER the button rides where it would leave the focused field fewer than three of its lines

ALWAYS tagPicker.cap reads Up to 10 tags per post. in the fixed head under tagPicker.rule GIVEN the composer holds ten tags and was opened from a post's composer or its edit

ALWAYS tagPicker.cap reads Up to 10 tags per comment. in the fixed head under tagPicker.rule GIVEN the composer holds ten tags and was opened from a reply's composer or a comment's edit

ALWAYS every result row, the typed name's included, is dimmed and takes no tap GIVEN the composer holds ten tags

WHEN press the keyboard's action key GIVEN the composer holds ten tags -> NEVER a tag is staged

WHEN tap the remove control of a staged row GIVEN the composer holds ten tags -> the row's name is unstaged AND tagPicker.cap leaves AND the list takes taps again

WHEN the candidates' read gets no answer -> the typed name's row still stands first AND tagPicker.fault reads Can't reach the server — tags can't load right now. over tagPicker.fault.retry, outlined, where the candidates were AND NEVER the line says try again

WHEN tap tagPicker.fault.retry -> the candidates are read again for the typed name AND the typed name's row stays first

ALWAYS no line stands where the candidates are GIVEN the candidates' read is in flight or found nothing
