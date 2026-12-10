Use `CommentCard` for every comment and reply. It renders an `<li>` and recurses through `replies`, so a thread is one call. Comments live in the **comments sheet** (readme §13, 2026-08-28) — a near-full-height `BottomSheet` with a pinned entry row — never in the post's detail view.

```jsx
<ul style={{ display: "flex", flexDirection: "column", gap: 12, margin: 0, padding: 0 }}>
  {comments.map((c) => (
    <CommentCard key={c.id} {...c} onReply={() => reply(c.id)} own={c.author.handle === me}>
      {replyingTo === c.id && <ReplyComposer />}
    </CommentCard>
  ))}
</ul>
```

The thread is **two levels deep on screen**: a comment, and its replies indented 12px once. A reply to a reply flattens into the same level and opens with the @handle it answers — the mention is the structure, rendered in `primary`. Replies arrive **collapsed**: pass `replyCount` for the "View n replies" line, `replies` once expanded — **in the thread only**. A comment card in a list (the feed, History, Saved, a profile's Comments tab, a tag page, search) is about the comment itself and passes neither: a tap on the card lands on its post with the thread sheet open and scrolled to that comment, and the replies' line lives there (jakob 2026-11-13). `Reply` is a text button and appears only for a signed-in reader. Your own comment's `Edit` is a row in its ⋮ menu, as your own post's is — never a button on the card (jakob 2026-11-11). An open composer goes in `children` so it sits between the comment and its replies, where the reader expects it. **An applicant's `Reply` is locked, not gone** (auth.md's locked look, the comment foot's twin): pass `replyOpacity="var(--state-disabled)"` and the button stands visibly inactive yet still tappable, its tap answering `You can comment once you're in.`; the replies carry it down.

The stance control, `Reply`, and anything passed as `actions` share **one affordance row** — the same row `PostCard` uses, in the same order, so a comment and a post read the same way. Where the comment is **ranked** — a feed card — pass `score` and it rides second, after the opinion, as the post card's figure does, spoken `Feed score`. A thread passes none.

**The row keeps one line; its line stands under it** (jakob 2026-12-07, point 5 (a)): the card has `PostCard`'s one row-line slot, inside the card under the action row. A kept pick's `Waiting for your key` / `Waiting for your review` stands first in it, the stance's own row line (`stanceSigning`) and the host's (`rowLine`, a removal's after its dialog closed) under that, both standing one under the other at 4px when both are given, each with its own Retry (jakob 2026-12-08), and the face never leaves the action row's line.

**In the feed the comment is a slice of its thread** (`targetShape="thread"`): the post as a head row — its own door, to the post — and the comment hung under it on a connector rule. The words are the card's own door (`onOpen`: the thread, scrolled to this comment); the reply is the comment glyph (`replyGlyph`: the thread at this comment, the composer aimed at it), and share closes the row (`onShare`). **Replies never appear in the feed**: pass no `replyCount` there — a comment's replies live in its thread.

**A comment is words first and its pictures join them** (readme §13): pass `media` and the pictures render below the words, INSET at the card's medium rung — an attachment, not the body, so no full-bleed. Comment pictures never crop on the way up (2026-08-31) — the bytes are the author's own — but they **display-crop** to the pager's square frame — a square at the column's width, no cap on its height (jakob 2026-11-18) — centred, because nothing in this product letterboxes (2026-09-03); the whole frame is one tap away in the viewer. Multiples ride the same `MediaGallery` pager as a post's. The authoring-side cap is **four pictures, or one video with its cover** — the post's own grammar at comment scale (2026-09-02). A clip's **cover display-crops exactly as the clip does** (2026-09-10): it is the same clip's face, so the two share one frame and neither is letterboxed. Whether a comment's video autoplays in the thread the way a post's does is not ruled yet.

**`sensitive` veils the whole body as one comment-scale block** — words and pictures together, replaced rather than covered, since a comment is too short to wash in place twice over. The author, timestamp, topics and stance control stay readable: that frame is the comment's answer to a post's title staying outside the veil. The block names its `source` — `"author"` for the author's own warning, `"platform"` for a verdict — with `reason` after it.

**`redacted` draws a removed comment's skeleton** — the words, the pictures, the topics line and the license go at once, and `RedactedContent` stands in their place, while the author, the timestamp and the thread position stay. A comment removed by its author keeps its spot in the thread and its replies under it (comment.md §5): pass `{ reason: "author", when, note }` with the comment's own second line as `note`, and no `menuItems`, so the ⋮ goes with the payload as it does on a removed post.

**A row flag can fuse with the card.** `attach` squares the top-left corner so `TaggedRow`'s claim flag (the tag page) and the card paint as one folder-tab silhouette; every other surface leaves it off.
