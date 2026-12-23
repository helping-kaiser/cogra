/* SHOW SENSITIVE CONTENT? — the window a veiled post's first action raises
   (jakob 2026-12-04, "lets make it two clicks", V1; 2026-12-08, V2 (b), V5,
   V6; 2026-12-21, O-V1 to O-V3).

   TWO ACTIONS, NEVER ONE. A member whose `Always unveil sensitive content`
   is off taps a veil's `Show`, or a media veil's face, and this window opens
   over the screen; nothing unveils before an answer. The words are his:
   `Show sensitive content?` over `Cancel` · `Show` · `Always show`, in that
   order, and no `?` beside it (V5). `Show` is the filled answer (O-V1): it is
   the act the reader asked for. The window is the same wherever the veil
   stands, the feed's card, the video detail or the stream's black: one
   dialog, the house's, in the app's theme. The three answers do not fit one
   row at the house width (329 px against 272 at 390 and 248 at 360), so
   they stand one per row, end-aligned, in their order, the shell's form for
   every three-answer dialog (jakob 2026-12-21, V-a).

   WHAT EACH ANSWER DOES. `Show` unveils this post as one tap did before:
   every veil in it, for the rest of the session. `Always show` unveils it
   too AND turns the account's switch on, the same state as Settings'
   `Always unveil sensitive content`, so no window comes again (V2 (b)); the
   two verbs stay as they are in their places (C5). `Cancel`, the scrim and
   system Back close it, the post still veiled. Raised from a comment's
   veil, `Show` unveils that comment only (jakob 2026-12-23, M2).

   A GUEST NEVER MEETS IT. A guest's tap on a veil opens the usual join ask,
   `GuestGate`, unchanged (V3; O-V2 (a)).

   THE `answer` CHIP draws the one fault (O-V3): `Always show` whose switch
   write does not go through. The post opens all the same, the switch stays
   off, and the error snackbar says `That didn't go through.` with `Retry`,
   which asks the switch's write again. `asking`, the default, is the window.

   THE PAGE BENEATH is the feed as `FeedWordsSensitive` draws it, its second
   card a words-only post its author marked; in `failed` that card stands
   unveiled, as `Feed` draws it. It is inactive under the scrim and wired on
   its own board.

   REGISTERED under the `feed` prefix (the hosting-surface rule), as
   `FeedRemoveConfirm` is: the window is `dialog`, its answers `cancel`,
   `show` and `always`; the snackbar is `snackbar`. The feed beneath stays
   unnamed, as on its own board. */
export const NODE = "feed";
export const PROPS = { answer: { editor: "enum", options: ["asking", "failed"], default: "asking" } };
export const VALS = `askingShown: this.props.answer === "asking" ? "contents" : "none", failedShown: this.props.answer === "failed" ? "contents" : "none"`;
function ShowSensitiveDialog() {
  return (
    <DialogSurface
      node="dialog"
      onScrimPress={() => {}}
      title="Show sensitive content?"
      actions={
        <>
          <Button variant="text" node="cancel">Cancel</Button>
          <Button node="show">Show</Button>
          <Button variant="text" node="always">Always show</Button>
        </>
      }
    />
  );
}
export function Screen() {
  return (
    <>
      <div style={{ display: "{{askingShown}}" }}>
        <CograBand trailing={<FeedFilter />} />
        <FeedList>
          <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} />
          <PostCard {...TOBIAS_POST} sensitive={{ source: "author" }} bundle={mkBundle(0.1, 0.1)} />
        </FeedList>
        <BottomNav active="feed" slots={ALL_SLOTS} inline />
        <ShowSensitiveDialog />
      </div>
      <div style={{ display: "{{failedShown}}" }}>
        <CograBand trailing={<FeedFilter />} />
        <FeedList>
          <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} />
          <PostCard {...TOBIAS_POST} bundle={mkBundle(0.1, 0.1)} />
        </FeedList>
        <Snackbar tone="error" message="That didn't go through." action="Retry" offset={80} node="snackbar" />
        <BottomNav active="feed" slots={ALL_SLOTS} inline />
      </div>
    </>
  );
}
