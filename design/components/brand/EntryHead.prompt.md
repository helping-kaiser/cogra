Use `EntryHead` at the top of the entrance, so the doors in read as CoGra and not as a bare form (jakob 2026-12-21, N6, N7). `strength="full"` on `Sign in` and `Enter your invite` and their states; `strength="quiet"` on `Join` and its errors. Nowhere else: the inner entry steps (reset, verify, restore, the key) stay quiet tasks.

```jsx
<EntryHead strength="full" />
<div style={{ position: "relative" }}>
  <PageHeader backHref="#" backLabel="Back" node="header" />
</div>
<div style={ENTRY_SHEET}>…the screen's body, unchanged…</div>

<div style={{ position: "relative", isolation: "isolate", paddingTop: ENTRY_QUIET.pick, display: "flex", flexDirection: "column", alignItems: "center" }}>
  <EntryHead strength="quiet" />
  <MonogramAvatar name="Mira Voss" size={64} node="avatar" />
  …
</div>
```

- **Full** is the screen's upper 300px on the brand wash, the walk still on it and the wordmark at its left. It stands behind the header, which the placer lifts over it as a positioned box; the body follows as `ENTRY_SHEET`, on `surface` with the extra-large top corners, its rounded edge standing on the wash's foot. It is the screen's one wash, a region and never a card fill (readme §13, *The entrance wears the wash*).
- **Quiet** is the wordmark at the head's top left and the walk growing out of the inviter's picture, on the plain ground. It stands behind its placer, a positioned box that isolates, padded `ENTRY_QUIET.pick` at its top so the picture lands on the pick's point; the picture keeps its size and its own path.
- **Decoration** (jakob 2026-12-21, L4): hidden from assistive technology, no control, no words a reader needs; the wordmark in it is no link. It carries no `data-node` and never wraps a named element, so a screen that wears it keeps every registered path, flow number, word and order.
- **One wordmark size, 32** (L12). The form keeps its own spacing under the head: the fields 32px under the title (L13).
- **The stills are pinned data** (`ENTRY_WALK_FULL`, `ENTRY_WALK_QUIET`), never generated; every lit dot stands inside the head down to a 360 phone, and nothing on it moves.
- A page the head lowers past the phone's height scrolls (the entry screens' own rule); a board draws it whole in a taller frame.
