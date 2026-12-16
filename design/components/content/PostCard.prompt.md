Use `PostCard` for a post anywhere it appears — the feed, the post page, a profile chronicle. Do not re-compose it out of `Card` + `ActorChip` + `StanceControl` per surface; that is how the three copies in the product drifted.

```jsx
<PostCard {...post} onOpen={() => open(post.id)} />           {/* feed */}
<PostCard {...post} variant="detail" />                        {/* post page */}
```

**Every card carries the overflow menu.** Genesis content always declares a license, so there is always at least one item in it, and a trigger that appears on some cards and not others is worse than one that is always in the same place.

**The license is not on the card.** It is a term over downstream reuse, read once in a hundred readings, so it lives behind the card's overflow menu (`License terms`), and the row opens it in a sheet over the surface the reader asked from. Pass extra rare interactions — report, open a proposal, copy a link — as `menuItems`.

**The Feed score is a prop, not something each surface passes in.** Every post in a ranked listing has one, so `score` renders it in the affordance row after the stance control, as Material's `graph_3` glyph plus the number. Uncapped, negative allowed, never coloured. The number is drawn in both reading modes (readme §13): geek mode governs the number pairs, and a score has no glyph that could carry its magnitude. Its spoken name is `Feed score`.

Everything a post grows beyond its content goes in the **affordance row**: **one line, never wrapping, spread across the card's full width**, in a fixed order — **opinion, Feed score, comments (or another kind's own `act`), share, then `actions`** — the unified row every feed card wears — with every control on a 48px target. A second row reads as a second kind of thing, and it costs height the post does not have. That constraint is why every affordance here is glyph-plus-number rather than words. Nothing in that row may take `primaryContainer` — the pad's knob already spends it.

**`redacted` renders the skeleton, not a field.** Redaction is record-granular — an illegal verdict removes the payload, so title, description, body, media, and the license go at once. Never veil or blank them individually. What survives is the point: author, timestamp, thread position, and the opinion a reader can still give, because no record leaves the graph and no removal is silent. Pass `{reason: "author"}` for a self-erasure, which must read differently from a verdict. Off the detail the mark is the card's door, as the words are on a live card: the removed post's page opens, its mark standing there (jakob 2026-12-09, hand test H1).

**Comments have their own affordance** (`comments` count + `onOpenComments`). "Read the replies" is a different intent from "read the post", so it does not hide behind the card tap — it opens the **comments sheet** (readme §13, 2026-08-28), from the feed and the detail view alike; the detail view is just about the post. `chat_bubble` plus the count, the same glyph-plus-number shape as the score beside it; the count is spoken by the accessible name, and zero shows the glyph alone. On `detail` the card cedes its overflow dot to the page header, which owns the one menu.

**`sensitive` veils the body and the description while the title stays readable**, and the veil names whose mark it is — `source: "author"` for the author's own warning, `"platform"` for a verdict — with `reason` after it. One reveal answers for the whole card. This is per-post honesty, not redaction — nothing is removed.

**Tapping the card opens the post.** Anything in it that has its own meaning — the author chip, the overflow trigger, the affordance row — keeps it; everything else routes to the detail view, or, for a clip at least as tall as it is wide, which has no detail view, to the stream opened on that clip: its list's stream where the card stands in a list the stream walks, else the stream holding that one clip (`Reel.md`; round 88, jakob 2026-12-16, point 9).

**A post's body is `content` XOR `media` — words or a picture, never both.** Words that belong beside a picture are the `description`, so a media post carries no `content` at all; a text post's body is `content`. Both kinds draw in one order: **title · body · description**. Hand the card both and it renders the media reading and drops `content` — the manifest is the body, and an impossible post never gets an invented layout.

`summary` clamps the title to one line, the description to two and the text body to 18 — 360px of words, the scale of the crops a media post puts in the same place, so a feed of both kinds keeps one rhythm — and makes the text region the link; `More` opens what is folded. `detail` sets the body at `body-large`, clamps nothing, and puts the title at `headline-small`. In both, the **author leads** — people first, so the chip is above the content, never a byline under it. The stance control sits outside the link region because it acts rather than navigates. Media is full-bleed via `media` (`MediaGallery`) and stands at its true shape, full width, clamped only to 4:5.

**Other feed kinds ride this shell** (`lead`, `main`, `menuLabel`, `stanceAxes`, all additive). A profile or a tag in the feed is `PostCard`, mounted: its lead stands where the author chip stands, its body inside the same door, and its ⋮ and opinion say what they act on — `More about @mira`, and a tag's Affinity with its own four ends. Given none of them, the card is the post card.

**An applicant's anchor is locked, not gone.** The applicant shells pass `stanceOpacity="var(--state-disabled)"`, forwarded to `StanceControl`'s `anchorOpacity` (auth.md's locked look): visibly inactive, still tappable.

**A row flag can fuse with the card.** `attach` squares the top-left corner so `TaggedRow`'s claim flag (the tag page) and the card paint as one folder-tab silhouette; every other surface leaves it off.
