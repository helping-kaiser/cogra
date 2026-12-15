Use `TransportError` for a read or write that never reached the server, and `SigningPending` when a signing pass did not complete.

```jsx
{fault === "refresh" && (
  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
    <TransportError message="Can't reach the server — the feed can't load right now." />
    <Button variant="outline" size="sm" onClick={retry}>Retry</Button>
  </div>
)}
```

`SigningPending row` is the line a target's row carries when a press-and-hold did not sign — the gesture has no surface of its own to re-raise, so the fault stands on the target's card, in its one row-line slot under the action row, the face level with the other actions (`PostCard`, `CommentCard`; jakob 2026-12-04, questions 4 and 19 (a), and 2026-12-07, point 5 (a)): `That didn't sign.` in `label-small` failure ink, `Retry` as the bare word ending the line. While the hold is still signing no line stands: the closed ring around the face is its sign, and `Signing…` is spoken from a visually hidden status (round 51). The write rule's refusal is a notice, not a fault: pass `quiet` and `message="Signing limit reached for now."` — the line goes to `--text-secondary`, is announced as a status, and carries no Retry.

Always pair a fault with a `Retry` control, and pass the noun form as `message` — `Can't reach the server — {what} can't load right now.` — because the default long line ends in "try again", which beside a Retry says it twice (copy-voice, *Faults by code*). Put the fault **where the fetch was requested**: a failed refresh above the content, a failed page fetch in place of `Load more`. Content already on screen stays readable underneath. These are the only two places in the product where `error` colour appears alongside body copy.
