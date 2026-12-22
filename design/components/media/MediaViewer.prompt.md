**Proposed, not shipped.** `MediaViewer` is the full-media view — the one place media is shown at whatever size the screen allows.

```jsx
{viewing !== null && (
  <MediaViewer items={post.media} index={viewing} onClose={() => setViewing(null)} />
)}
```

Reach for it from a post's **detail** view, where tapping media opens it. Never from the feed: there, a tap on media opens the post, because a reader scrolling a feed is choosing between posts, not looking at one picture.

What holds:

- **The status bar is hidden while the viewer stands**, in the phone app and in the installed web app's fullscreen (jakob 2026-12-22), and comes back on every way out. Where the web has no fullscreen (a browser tab, iOS, fullscreen refused) the frame stops at the status bar instead: that strip is transparent and shows the viewer's black ground with light icons, and the viewer adds no paint of its own to it (jakob 2026-12-17).
- **The frame is never cropped here.** `contain`, centred, as large as the viewport allows. The 4:5 clamp, a gallery crop, and a portrait clip's centre-crop are all card-layout devices; this view exists so none of them loses anything.
- **It is dismissed, not navigated away from.** The X, a swipe **down** and Android's Back — Escape on a keyboard — close it everywhere, and the route never changes: the reader lands back exactly where they were. **Where a backdrop is visible** — a wide screen — **a tap on it closes the viewer too** (jakob 2026-10-02); a tap on the frame never does, and on a phone neither does one on the ground beside it. The X rather than a back arrow: this is a layer being closed, not a step of a journey being walked.
- **The gestures are the platform photo viewer's** (readme §4, *Sheets*). Double tap toggles zoom, capped at about 4×; while zoomed, a pan wins over paging and dismissal; zoom resets on paging. The swipe down drags the frame with the black fading, closes past about **20 %** of the screen's height or on a fling, and otherwise snaps back; under reduced motion the close is plain. (A sheet's threshold is its own, 25 % — two numbers, stated apart.)
- **A picture pinch-zooms**, and the gallery's swipe carries over — the set is paged here exactly as it is in the card, **dots and all**: dots only, never arrows. Arrows would be a second vocabulary for a gesture the reader already has; the count rides the dots' accessible name, never the frame.
- **The dot row is windowed at seven** (`PagerDots`, the same row the card draws). Up to seven pictures the row is the set. Past that it is a window onto it: the window slides centred on where the reader is, clamped to the set's two ends, and **the edge dot on a side with more beyond it is drawn smaller** — that shrunk dot is the whole of how the row admits what it is not showing. The active dot is never the shrunk one, and every slot keeps its pitch so nothing reflows under a swipe.
- A **video takes the full transport** (`VideoTransport`) — a feed card has only sound, because there it plays by being on screen. In the viewer the reader is deliberately watching. **Rotating the device fills the screen** with the clip; rotation is the device's own gesture, so there is no rotate control.
- **No acts, and no description.** No opinion, no comments, no share: acting on a post happens where the post is. Alt text is read to people who cannot see the frame — printed under it, it becomes a caption the author never wrote.
