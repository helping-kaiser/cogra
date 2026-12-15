`SeveranceConfirm` is the only gate in the stance flow, and it **confirms rather than refuses**. It opens both when the reader deliberately severs and when an ordinary pick happens to net their opinion to (0, 0). With nothing standing — never signed, or already walked back — a pick landing (0, 0) has nothing to walk back and asks `EmptySignConfirm` instead, never this dialog.

```jsx
<SeveranceConfirm
  pick={pick} targetLabel="@ada" bundle={bundle} records={3}
  onConfirm={sever} onCancel={close}
/>
```

Keep the fixed order: title, the pick line (only when reached by a pick), the consequences, **the raw total** ("everything you've said adds up to …"), the cap as an aside *only when the sum exceeded it*, the cost in things, then `Walk it back` / `Keep it`. The total leads and the cap is derived from it — stated the other way round it reads as broken arithmetic. Never `error` colouring — severance is a legitimate choice, not a failure. Never block the corner of the field to prevent it.

**The signing waits, and says so.** `busy` (past 200ms) swaps the confirm to the family's present participle — `Walking it back…`, `Disconnecting…` — and makes it inert, never dimmed. Once `Walk it back` is pressed the walk-back is done and nothing cancels it: from the press itself `Keep it` reads `Close`, live (the act's own label alone waits the 200ms), and it — the scrim, Escape and Back too — closes the dialog and the pad beneath, the whole batch going on, its wait on the target's row as the pad's is. `failed` keeps the dialog up with `That didn't send. Try again.` above the pair, and the confirm's slot reads `Retry`: a failed signed act re-raises its own surface. `writeRule` is the write rule's no, a notice rather than a fault: `Signing limit reached for now. Nothing was signed or spent.` stands where the fault line would, in the notice's olive band (`NoticeBand`: `tertiary-container`, `on-tertiary-container`, no title, no "?"; jakob 2026-12-15), announced politely, the confirm dims and no Retry is offered — asking again at once meets the same answer — and `Keep it` returns to the pick on the pad. `noWordBack` is the approval with no word back: the dialog stays locked as while it signs, `Keep it` reading `Close`, `Can't reach the server — this may or may not have gone through.` where the fault line would, in the failure voice, and the confirm's slot reads `Retry`, which asks the server what became of the attempt first.

**The destructive-dialog rule** (a divergence from the source, applied to every destructive dialog from here on): the **safe** action is the filled one and keeps the right-hand slot; the destructive action is a text button on the left. Two equal-weight text buttons are a coin flip when one of them is irreversible.
