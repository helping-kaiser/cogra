`ReelCaption` puts the post's words along the bottom of a clip in the stream.

```jsx
<ReelCaption handle="mira" title={post.title} description={post.description} bottom={BAND_HEIGHT + 22} />
```

What holds:

- **The card's budget, not more**: handle and title each on one line, cut at the end with "…", the description clamped to two lines, and the same `More` opener a card uses, standing where the title or the description is cut. A stream that spends more than that on words is a feed with a video behind it.
- **`More` unfolds the words upward, in the caption's own column** (`unfolded`): the title stands whole in its place and the description unclamps (round 88, jakob 2026-12-16); the column keeps its insets and grows from its foot, at most half the stage tall, the title and the description scrolling together inside past that, the handle above them and the opener and the tags line below them in view (round 88, jakob 2026-12-16, point 13); a drag that reaches the text's end does nothing more, the text staying at its end and the stream not paging, the stream paging by a swipe on the clip outside the caption (point 13); the clip plays on, and the opener reads `Less`, the card's own fold word, which folds the words back, as a swipe to another clip does.
- **The tags line closes it** (`topics`, `references`; round 88, jakob 2026-12-16): the card's own tags-and-references line under the words and their opener, the detail's one control opening the post's sheet over the stream, the clip pausing under it; nowhere when the post carries no tag and no reference, and readable on a veiled caption, as the title is.
- **A kept pick says so above the title** (`pending`; round 88, jakob 2026-12-16): `Waiting for your key` or `Waiting for your review`, the line a card carries under its action row, on its own line directly above the title in the marker's quiet type and the caption's white.
- **The words are the description.** A clip post's body is its media, so what rides beside it is the caption, never a second body (post.md's words XOR media).
- **A text shadow, never a plate.** A panel behind the words would cover the frame they sit on — the same reason the rail's glyphs take a shadow instead of discs.
- **It clears the rail and the bar**: inset from the right so it never runs under the rail, and lifted by `bottom` so it sits above the bottom bar and the seek line.
- **The author's face is not here.** It is the rail's first item, because acting on a person begins there.
