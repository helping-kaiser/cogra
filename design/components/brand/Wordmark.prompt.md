Use `Wordmark` wherever the lowercase `cogra` stands as a picture of the name: the landing's head and the entry screens' heads. The tab roots' band keeps its own mark-and-word identity (`CograBand`).

```jsx
<Wordmark size={32} label="cogra" node="wordmark" />
```

- **One size, 32** (jakob 2026-12-21, L12). `size` exists so the card and a later ruling can set another; do not invent a second size per screen.
- **The mark is never redrawn.** It is `Icon name="mark"`, verbatim from `assets/cogra-mark.svg`, placed at the real g's advance and sidebearing so the word keeps Figtree's own spacing. Never set the wordmark in another family, never capitalise it; the product name in prose is "CoGra".
- **`label`** speaks it as an image of that name where it names the page; leave it out where it only dresses a head, and it is hidden from assistive technology.
- **Never a link by itself.** On the page it names it would lead nowhere new, and the house carries no dead control.
