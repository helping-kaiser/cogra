Use `Snackbar` to confirm a completed action — a signed write, a saved edit. Fire it once per event; never for progress, and never for errors, which sit on the surface they happened on, save on a surface with no calm place of its own for a line: today the stream alone, where a failure rides the error snackbar (`tone="error"`).

```jsx
<Snackbar message={signed} onDismiss={() => setSigned(null)} />
<Snackbar message="@ada is hidden." action="Undo" onAction={unhide} />
<Snackbar tone="error" message="That didn't sign." action="Retry" onAction={retry} onDismiss={toRow} />
```

**One action at most, and only where a way back is worth offering.** `action` draws a word — never a pill — on the message's own line, in `--action-on-snackbar`. Hiding someone takes `Undo`; a confirmation of something cheap to repeat takes none, and so does an act whose undo would be worse than living with it (the canceled deletion).

It rides `inverseSurface`/`inverseOnSurface` — tonal elevation, never a drop shadow — at the 4px radius rung, and a confirmation clears itself after 4s. It sits 80px off the bottom to clear the bar on a read surface — pass `offset={16}` on a task flow, which has no bar. Copy says what happened, in the past tense: `Signed, still settling. Current opinion 🙂 (+0.55 / +0.20)`.

**The error snackbar** is the same bar with the `error` glyph before the message, in `--error-on-snackbar`, and the message in the bar's own ink; it is announced as an alert. Material 3 advises against icons in a snackbar: this is the house's named departure, because an error must look different from a confirmation. With `Retry` it stays until answered or dismissed; without an action it leaves after 10s; either can always be swiped away sooner. Where there is no swipe — the web on a desktop — pass `closable`: a close control at the bar's end, and Escape closes it. The web on a phone and the app show none.

**Over the stream the bar is the light one in both themes** (jakob 2026-12-11): every snackbar the stream raises takes the dark theme's ground, ink, action colour and error glyph. Mount it inside the stream's dark scope (`data-theme="dark"`), where the bar's aliases resolve to the dark theme's roles; nothing on the bar is set by hand.
