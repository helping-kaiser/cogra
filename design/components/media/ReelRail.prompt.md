`ReelRail` is the stream's action column — the post card's action row turned on its side and laid over the clip.

```jsx
<ReelRail
  author={{ handle: "mira", displayName: "Mira Voss", src: "inviter.jpg" }}
  score="7.40"
  comments={2}
  bottom={BAND_HEIGHT + 96}
/>
```

What holds:

- **The order is ruled**: author · opinion · comments · share · score · ⋮. People lead — the author is the one item that is not an act — then the acts in the card's own order, then the score, the door to the trace (`Why this reached you`), and the **⋮ lowest**: the dots end every such list (jakob 2026-11-17).
- **The ⋮ is the post's menu** (jakob 2026-11-13, M2), named `More on this post` as the card's is: the reader's post menu, or the own one on the reader's own clip, rising over the stream, the clip paused under it (`ReelMenu`).
- **What is deliberately absent**: tags and the reference count. They close the caption (`ReelCaption`, round 88); a rail that carried everything would be a card drawn sideways.
- **It reads over any frame.** White glyphs at 28px with a soft shadow, counts beneath. Nothing takes a token colour — on photography "quiet" and "invisible" are the same thing — and nothing takes a plate, because five plates down a frame is a wall of chrome.
- **Every item presses 48, none is drawn taller.** The author (44), share and the ⋮ (40 high) carry `.cg-hit`, the unseen 48 target centred on the drawn item; the opinion anchor, drawn 56 by 44, does the same through its button class (jakob 2026-12-21, point 41).
- **The opinion control is the real one** (`StanceControl overMedia`), not a picture of one: the same tap, the same press-and-hold, the same pad over the paused clip, the same seal. Its unset state is a line face at the rail's weight; an opinion already given shows its own face.
- **`bottom` clears whatever the surface puts below it** — the bottom bar and the caption on the stream.
- **The score door has three faces and is always a door.** The figure the card wears, what the latest fetch of the post found — the reader's own last feed fetch, or the trace's since; `—` where that fetch found none; and, still settling, the bare glyph with `Still settling` under it (`settling`). The bare slot is settling's alone and zero is severance's — neither stands in for the other.
- **No line stands beside the face.** A hold that did not sign, the write rule's refusal and a hold that got no word back are said in the stream's error snackbar (`Snackbar`'s `tone="error"`, jakob 2026-12-09), not on the rail.
- **`ReelPlate` is the stream's one ground for words**: the wash's black at 60 % behind a line the stream owes the reader. It stands until answered and never fades.
