# YourTopics · `spec:design:behavior-your-topics`

ALWAYS Your tags lists every topic the reader holds and nothing else

ALWAYS a topic is held GIVEN the reader's netted Affinity toward it is not (0, 0)

WHEN a walk-back nets a topic's Affinity to (0, 0) and lands -> the topic leaves Your tags

ALWAYS a topic held against stands in Your tags as any other yourTags.heldTag does, with no mark of its own

ALWAYS yourTags.heldTag carries yourTags.heldTag.mark, yourTags.heldTag.name and yourTags.heldTag.value, the Affinity pair the reader signed

ALWAYS the rows stand strongest first, by association, down past nothing into the topics held against

ALWAYS yourTags.heldTag offers no removal of its own

ALWAYS Your tags carries no bottom bar

ALWAYS yourTags.header.back reads Back to Explore, Explore's door being the one way into Your tags (jakob 2026-12-16)

WHEN tap yourTags.header.back -> Explore comes back, in the state it was left

ALWAYS yourTags.header.back leads to Explore GIVEN the page was entered with no history behind it

ALWAYS the word follow appears nowhere on Your tags

ALWAYS yourTags.empty alone reads No tags yet GIVEN the reader holds no topic

ALWAYS a topic the reader holds whose name was removed stands as yourTags.redactedTag in its place in the order, keeping its mark and its Affinity pair, yourTags.redactedTag.name reading Removed under the platform's rules in the system's voice

WHEN tap yourTags.redactedTag -> NEVER anything opens

ALWAYS yourTags.redactedTag counts toward the held count on Explore's door, as every yourTags.heldTag does

ALWAYS Your tags lists the topics the reader holds, never the ones the borrowed view's account holds, GIVEN the feed borrows a view

WHEN the next page of Your tags does not arrive -> the rows on screen stay AND yourTags.moreFault, Couldn't load more with yourTags.moreFault.retry, Retry, ends the list in the quiet register AND NEVER the line takes the error colour (jakob 2026-12-28, answers 142, X7)

WHEN tap yourTags.moreFault.retry -> the next page is asked for again
