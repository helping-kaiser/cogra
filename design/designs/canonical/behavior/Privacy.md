# Privacy · `spec:design:behavior-privacy`

ALWAYS Privacy is a plain reading page, privacy.header with its back arrow and the title Privacy Policy, and privacy.text under it (jakob 2026-12-04, q5)

ALWAYS privacy.text is placeholder until jakob's text replaces it before release, a drawing aid and not copy

ALWAYS the header and its back arrow stay pinned while privacy.text scrolls

ALWAYS Privacy carries no "?" and no bottom bar

ALWAYS the back arrow reads Back to settings GIVEN Privacy was opened from settings

ALWAYS the back arrow reads a plain Back GIVEN Privacy was opened from the join form's Privacy Policy door

WHEN press the header back arrow GIVEN Privacy was opened from settings -> settings returns

WHEN press the header back arrow GIVEN Privacy was opened from the join form's Privacy Policy door -> the join form returns with every field as the reader left it, filled, half-filled or empty
