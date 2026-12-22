# HistoryRemovedMenuOwn · `spec:design:behavior-history-removed-menu-own`

WHEN tap history.card.menu GIVEN the card is the reader's own removed post -> history.menuSheet rises over History AND History stands unchanged beneath its wash

ALWAYS history.menuSheet reads Save or Unsave, then Cite in a new post, then history.menuSheet.citedBy, then Opinions on this, then License terms, your own post's menu less Edit, Mark as sensitive and Remove

ALWAYS the rows read the same whichever removed the post, its author, a passed proposal or CoGra

WHEN tap history.menuSheet.license -> the menu closes AND the terms the post was published under come up over History, as any post's do

WHEN tap history.menuSheet.save -> the removed post is kept as any post is kept AND the sheet closes

WHEN tap history.menuSheet.cite -> the post wizard opens as New post opens it, fresh at its first stage or, with a draft kept on this device, under the draft card, whose Continue takes what rides along into the draft AND the removed post rides along unseen until the details stage

WHEN tap the scrim, swipe the sheet down, press system Back or press Escape -> the sheet closes AND nothing changes
