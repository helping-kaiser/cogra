Use `OrderSection` as the ordering section of ANY filter sheet — the feed's and search's, which are ruled identical. Never redraw the swap or the seen toggle by hand in a sheet.

```jsx
<OrderSection order={order} onOrder={setOrder} seen={seen} onSeen={setSeen} />
```

- **Order does not combine.** Ranked or Newest, a two-option `SegmentedFilter` — never chips.
- **The seen toggle rides in the same section**, a `Checkbox` reading "Show what you've already seen", default off — what you've seen stays out until you ask for it back. Seen means the content was fully in the viewport, or a post's own page opened, the first time only, never the page that opens after the reader creates or edits the post, never the card of the reader's own post just signed with its seal closed at the feed's head, and never a comment read in a post's thread — the seen-list is the reader's History — the reader's own record, application state and never a graph record. The feed's cut happens on the reader's device; the list leaves the device only if the reader picks an outside ranker, which the device then hands it to. Showing seen is the deviation; the trigger says "showing seen" only then.
- **`FilterSection` is the one sheet-section chrome.** Any other section a filter sheet draws (kinds, forms, also-show) uses it too, so the feed's sheet and search's sheet stay one anatomy.
