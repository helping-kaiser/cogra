# DiscardConfirm · `spec:design:behavior-discard-confirm`

WHEN the reader leaves the reply composer by its X or its back arrow GIVEN something is written -> the dialog Discard this reply? opens over the composer with Nothing is kept.

WHEN the reader leaves the reply composer by its X or its back arrow GIVEN nothing is written -> the composer leaves at once AND NEVER the dialog opens

WHEN the reader leaves the comment edit by its X or its back arrow GIVEN the comment changed since the edit opened and nothing of the edit landed -> the dialog Discard the changes? opens over the edit with Nothing is kept.

WHEN the reader leaves the comment edit by its X or its back arrow GIVEN nothing changed since the edit opened -> the edit leaves at once AND NEVER the dialog opens

WHEN the reader leaves the post edit by its X or its back arrow GIVEN its batch holds an act and nothing of the edit landed -> the dialog Discard the changes? opens over the edit with Nothing is kept.

WHEN the reader leaves the post edit by its X or its back arrow GIVEN its batch is empty -> the edit leaves at once AND NEVER the dialog opens

ALWAYS Keep writing is the filled answer and Discard the quiet one

WHEN tap Keep writing -> the dialog closes onto the composer as it was

WHEN tap Discard GIVEN the dialog was opened from the reply composer -> the reply is discarded AND the thread returns AND NEVER a draft is kept

WHEN tap Discard GIVEN the dialog was opened from the comment edit -> the changes are discarded AND the thread returns with the comment as it was AND NEVER a draft is kept

WHEN tap Discard GIVEN the dialog was opened from the post edit -> the changes are discarded AND the edit is left toward where it began with the post as it was AND NEVER a draft is kept

WHEN the reader leaves the comment edit or the post edit by its X or its back arrow GIVEN part of the edit landed and the rest did not -> the dialog Discard the rest? opens over the edit with What landed stays. The rest isn't kept. (jakob 2026-12-29, answers 147, point 9)

WHEN tap Discard in the dialog Discard the rest? -> what did not land is discarded AND the edit is left as the dialog Discard the changes? leaves it, what landed standing AND NEVER a draft or a row on DidntSign keeps the rest (jakob 2026-12-29, answers 147, point 9)
