Two states, two different takes: sensitive covers the body and gives it back on a tap; redaction takes the whole record for good. Get that wrong and the design misrepresents the data model.

**`SensitiveVeil` — the whole body, as one.**

```jsx
<h3>{post.title}</h3>          {/* title and topics stay readable */}
<SensitiveVeil reason={post.sensitiveReason} radius="0px">
  <MediaAttachment src={…} />
  <p>{post.content}</p>
  <p>{post.description}</p>
</SensitiveVeil>
```

- **One veil covers the body**: media, text and description together. The title and topics sit outside it and stay readable, so a reader can decide from the frame without touching the content.
- **One answer reveals everything** — the reader decided once, and asking again per item turns one decision into five.
- **The reveal asks first.** A member's tap on the veil opens the window `Show sensitive content?` (`Cancel` · `Show` · `Always show`, `Show` filled); the reveal is its answer, never the tap alone. A guest's tap opens the join ask. The window is drawn on `ShowSensitiveConfirm`, not by this master (jakob 2026-12-04, V1; 2026-12-08, V2 (b); 2026-12-21, O-V1).
- **A reveal lasts the session.** It survives every move inside the app — unveil a post in the feed, walk to a profile, come back, and it is still unveiled — and returns on a full app close or another hard reset of the media. The decision belongs to the reader who made it, not to the screen they made it on; nothing about it is stored, so it never outlives the session or follows them to another device.
- **The veil names its source.** "The author's warning" or "The platform's verdict" on the second line, always — the two marks read back as the same veil, so an unnamed one reads as the other. A reason, where there is one, follows on that same line after an em dash. A words-only post has no media face, so its `text` veil passes `named` and carries the line itself, under the blurred words and their `Show` (`FeedWordsSensitive`); a caption under a veiled picture or clip leaves it off.
- **A mark CoGra set is the platform's verdict.** Pass `source="platform"` with `reason={COGRA_SENSITIVE_REASON}`: the line reads `The platform's verdict — Marked sensitive by CoGra.` (jakob 2026-12-04, S1; 2026-12-21, O-S1 (a)). The edit's Sensitive row binds only the author's own mark, so the author cannot take CoGra's off (S2).
- **The content stays mounted and keeps its space**, so revealing moves nothing. Text is blurred in place rather than replaced: the reader can see there *is* a sentence.
- **No `error` colouring, no warning glyph, no red.** A neutral wash of the standard scrim and a plain chip.
- **`radius` is authoritative and forwarded to the child**, so pass it once. A veiled tile in a flush gallery must not end up rounded beside a square neighbour — media meets the card's straight sides, never its corners.
- **A comment veils COMPACT** (`kind="compact"`): its whole body — words and pictures as one — is *replaced* by a short block wearing the same wash, the same glyph, the same words and the same source line. A comment is two lines tall; covering it in place would put a wash over the words and a second one over the pictures. What stays readable is the frame — author, timestamp, topics, the opinion still open — the comment's answer to a post's title staying outside the veil. Its type is the theme's, not the media face's fixed white: that white is legible because the wash lies over a picture.
- **Do not read the reader's severity level.** The setting is one show-sensitive threshold: a veil either exists or does not, decided before this renders. The gradient across the 0–10 range — where someone accepts one category and refuses another — comes after MVP.

**`RedactedContent` — the whole record, never a field.**

```jsx
<RedactedContent reason="illegal" when="4d" />
```

- An illegal verdict removes the **payload**, so **every authored field goes at once**: no title, no body, no description, no media. Granularity is the record — the content commitment forbids partial rewrite. There is no redacted title beside a surviving body, and no redaction inside a sentence. `PostCard`'s `redacted` prop does this for you.
- **What remains is the skeleton, and that is the point:** author, timestamp, thread position, the opinion, the opinion a reader can still give. No record leaves the graph and no removal is silent — a reader must never wonder whether something was quietly deleted.
- **`reason` matters.** "illegal" is removed for cause by proposal; "operator" is removed for cause by CoGra itself (the platform's first line, the second naming CoGra and never the cause); "author" is removed by choice; "unknown" is a removal the app cannot name the hand of, `Removed` with its date and no second line. They must read differently, or a verdict can hide behind an author's decision.
- A redacted node is **not feed material** — it is reached by direct link, by structure still pointing at it, or by a filter that admits it. Whoever is looking arrived on purpose, so say what happened and nothing more.
