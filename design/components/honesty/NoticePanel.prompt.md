Use `NoticePanel` where the one act a surface exists for cannot happen right now and **nothing failed** — nothing staged, nothing signed, nothing spent. It stands in the place of the act it replaces (a seal's commit, a pad's Set), in `tertiary-container`, never `error`.

```jsx
<NoticePanel title="You've reached the signing limit">
  <NoticeLine>Only so much can be signed in a short time. Nothing was signed or spent — your draft is kept.</NoticeLine>
</NoticePanel>

<NoticePanel title="Your key isn't on this browser" helpLabel="Your key">
  <Button variant="inverse" style={{ width: "100%" }}>Restore the key</Button>
</NoticePanel>
```

- **Title first, then at most one "?"** — `HelpDot`'s `inverse`, beside the title, only when the panel has something a dialog would add.
- **The sentence is `NoticeLine`**, the panel's own ink.
- **What the reader can do goes last, in `Button variant="inverse"`** — never a `primary` fill inside a tonal panel. When there is nothing to do yet, the panel carries no button, and the surface's way out stands under it.
- **`corner="medium"` beside the seal's acts card, `corner="large"` where the panel leads a page.**
- **`NoticeBand` is the panel in small** (jakob 2026-12-15): one notice line inside another surface's order, same ground and ink, the `medium` corner, 12 by 16 of padding, the words at the size of the text around them. No title, no "?", no glyph, no act; `role="status"`, never an alert. The walk-back's and the empty sign's dialogs wear it for the write rule's line: `<NoticeBand>Signing limit reached for now. Nothing was signed or spent.</NoticeBand>`.
- A fault is `TransportError`, not this: a notice says what is true, a fault says what went wrong.
- **The olive is the account-notice register, and it reaches the feed** (the olive split, jakob 2026-10-02). A feed card that needs the reader's action — verify the email, restore or bring the key, the security notice, the vouch-back, a closed application's way back in — wears the same `tertiary-container` ground and `inverse` fill (`TaskCard`'s `tone="notice"`). A card that only says how things stand (waiting, approved and landing, a post that didn't land with its draft kept) keeps the feed card's ground, so the olive keeps its force.
