Use `WalkDrawing` for CoGra's own picture: the walk out of one orange dot, "Your feed follows your own steps" drawn as dotted footpaths. It stands on the landing (`Landing`, `LandingWide`) and heads the entry screens; it is never a card's illustration or a filler.

```jsx
<WalkDrawing steps={WALK_LANDING} view={{ x: -172, y: 130, w: 1364, h: 710 }} width={390} height={203} dotScale={2.04} node="walk" />
```

- **The composition is data.** `steps` pins every dot; the trails follow from the dots by one rule, so a placer never draws a trail by hand and never generates a position. A new head that needs a different arrangement passes its own placement set, named and pinned where it is used.
- **The view is the placer's.** Pick a `view` whose aspect matches the box, and one where every lit dot (the pick, the near dots, the second and third steps) stands wholly inside it. The field runs on past the edges; a field dot the edge would cut is dropped by the master.
- **`pick={false}`** draws the walks out of an empty place, for a head where something else stands at the pick's point: Join's walk grows out of the inviter's picture (jakob 2026-12-21, N7). The screen places the picture over the pick's point.
- **Decoration.** It is hidden from assistive technology and takes no focus (jakob 2026-12-21, L4). Never put words or a control inside it, and never name its dots.
- **It does not move on a board.** On the landing a pointed near dot draws its reach in: the motion table's one named exception (readme §6, *Motion*), still under reduced motion. Everywhere else, and in every board, it stands still as drawn.
- Colours are roles, light and dark (the second step takes `inverse-primary` in dark). The dotted trails are drawing, not borders: the 1px hairline law does not apply to them.
