/* THE STREAM, ITS ⋮ OPEN (jakob 2026-11-13, M2: "as rec we add the dots").
   The rail's ⋮ raises the clip's post menu over the stream — the card's own
   sheet, row for row: the reader's post menu (`readerPostMenu`, the Hide row
   naming the clip's author) or, on the reader's own clip, the own post menu
   (`OWN_POST_MENU`). The stream adds no row and takes none away: it is a way
   of reading the list, and a post's menu is one menu wherever it is opened.

   WHAT DIFFERS IS BENEATH. The sheet rises over `Reel`'s playing stream, the
   clip, its rail and caption standing under the sheet's wash — as the
   comments sheet rises over the clip. A row that leaves the stream (Cite,
   Edit, Remove's dialog, the readings, the license, Report) answers as it
   answers on any host; closing the sheet leaves the stream as it was.

   THE `whose` CHIP DRAWS THE TWO MENUS. `reader` is @mira's clip and the
   reader's post menu; `own` is the same clip as the reader's own, @sol's —
   the rail's author and the caption's handle with it — and the own post
   menu, no Hide and no Report (the own menus' rule).

   THE CLIP PAUSES UNDER THE SHEET (jakob 2026-11-17, as under the opinion
   pad), and resumes where it stood when the sheet closes without leaving the
   stream. A paused clip shows no mark of its own, so the drawing beneath is
   the stream as it stood.

   AFTER `Hide @mira` (jakob 2026-11-17) her clips leave the stream at once,
   from whatever list it was opened from, the one on screen too, and the
   reader lands on the next clip — the stream's ordinary next clip, so no
   board of its own — with the hide's snackbar and its `Undo` (jakob
   2026-11-30, 29.4). `Undo` puts her clips back in their places in the list
   and the screen stays on the clip it shows. Where the hidden clip was the
   list's last, the clip before it takes the screen with `That's the last
   clip here.` (`Reel`'s `end`).

   `emptied` IS THE STREAM AFTER THAT HIDE WHEN EVERY CLIP WAS HERS — a
   stream opened from @mira's own profile (jakob 2026-11-30, 29.4: "the
   nothing here variant"). The stream stays: the sheet is gone, no clip is
   left, so the rail, the caption, the sound disc and the seek line go with
   the clips, and the stage reads the house empty state `Nothing here yet.`
   centred on the black. The hide's snackbar keeps its `Undo`; the back disc,
   naming the profile, is the way out, and the stream never closes by
   itself. Drawn here beside `own-removed`, the other moment after a row of
   this menu has landed.

   `own-removed` IS YOUR OWN CLIP AFTER `Remove` LANDS (jakob 2026-11-17:
   "the removal mark appears on screen. it is the confirmation for the user
   that his removal worked"). The stream does not move on: the sheet is gone,
   the clip with it, and the removal mark stands on the stage in the clip's
   place — `RedactedContent`, the author's mark at `now`, the words every
   removal mark has. It stands centred on the stage's black, kept clear of the
   rail as the veil's face is (`ReelSensitive`'s 76px gutter). What a removed
   post keeps stands around it as on a card: the rail whole, the caption's
   handle; the title and the words go with the payload, and the sound disc and
   the seek line go with the clip. A removal or a redaction by someone else,
   learned while the stream holds the clip, shows the same mark on the stage
   at once, in this anatomy (jakob 2026-11-30, 29.5).

   `own-removing` AND `own-remove-failed` ARE YOUR OWN CLIP'S REMOVAL AFTER
   ITS DIALOG WAS CLOSED (round 83, part g; jakob 2026-12-04, question 18):
   the sheet and the dialog are gone. While the removal is out the stream
   shows no wait word, the clip standing as it was (`own-removing`; jakob
   2026-12-09: the outcome is always said); taken, the mark stands
   (`own-removed`); failed, the error snackbar says `That didn't go
   through.` with `Retry` (`own-remove-failed`, `Reel`'s error snackbar),
   never a row on `Didn't sign`. The `device` chip draws its close control
   where there is no swipe, the web on a desktop, as on `Reel`.

   REGISTERED under `reel`, as every state board of the stream joins its
   prefix (round 26, seam 250): the sheet is `menuSheet`, one name per row,
   the rows' own names — the menus' law, whatever host raises them. The
   stream beneath is named as `Reel` names it, each chip copy keyed by its
   value. */
export const NODE = "reel";
export const PROPS = {
  whose: { editor: "enum", options: ["reader", "own", "own-removed", "emptied", "own-removing", "own-remove-failed"], default: "reader" },
  device: { editor: "enum", options: ["phone", "desktop"], default: "phone" },
};
export const VALS = `readerShown: this.props.whose === "reader" ? "contents" : "none", ownShown: this.props.whose === "own" ? "contents" : "none", sheetShown: this.props.whose === "reader" || this.props.whose === "own" ? "contents" : "none", removingShown: this.props.whose === "own-removing" ? "contents" : "none", removeFailedShown: this.props.whose === "own-remove-failed" ? "contents" : "none", removedShown: this.props.whose === "own-removed" ? "contents" : "none", emptiedShown: this.props.whose === "emptied" ? "contents" : "none", clipShown: this.props.whose === "own-removed" || this.props.whose === "emptied" ? "none" : "contents", backLabel: this.props.whose === "emptied" ? "Back to the profile" : "Back to feed", closeShown: this.props.device === "desktop" ? "inline-grid" : "none"`;

const OWN_CLIP_POST = { ...MIRA_CLIP_POST, author: SOL };

/* THE TWO READING ROWS CARRY THEIR COUNTS (round 88; jakob 2026-12-16, point
   5e). A square or vertical clip's post has no page of its own, so the
   page's two count lines live here: each row reads its count in the page's
   own words (`PostCard`'s detail lines), `6 opinions on this post` and
   `Cited by 4`. At zero the row stands as it stood, `Opinions on this` or
   `Cited by`, the door to the empty sheet (`ReelMenu.md`); what it reads
   there is open, for jakob. @mira's clip holds six opinions and nothing
   cites it, so the board draws one of each. */
const withCounts = (items, post) =>
  items.map((item) =>
    item.node === "opinions" && post.opinions > 0
      ? { ...item, label: post.opinions === 1 ? "1 opinion on this post" : `${post.opinions} opinions on this post` }
      : item.node === "citedBy" && post.citedBy > 0
        ? { ...item, label: `Cited by ${post.citedBy}` }
        : item,
  );
const whoseCopy = (value) => ({ "data-node-chip": "whose", "data-node-key": value });

function StreamChrome({ post, avatar, removed = false }) {
  return (
    <>
      <ReelRail
        node="rail"
        author={{ handle: post.author.handle, displayName: post.author.displayName, src: avatar }}
        score={post.score}
        comments={post.comments}
        bottom={REEL_RAIL_FOOT}
      />
      <ReelCaption node="caption" handle={post.author.handle} title={removed ? undefined : post.title} description={removed ? undefined : post.description} topics={removed ? undefined : post.topics} references={removed ? 0 : post.references} bottom={REEL_CAPTION_FOOT} />
    </>
  );
}

export function Screen() {
  return (
    <>
      <ReelFrame bar={<BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />}>
        <div style={{ position: "absolute", inset: 0 }} data-node="stage">
          <div style={{ display: "{{clipShown}}" }}>
            <img
              src="clip-lakeside.jpg"
              alt="A man standing at the edge of a lake as the light drops."
              style={REEL_CLIP_FILL}
            />
          </div>
          <div style={{ display: "{{removedShown}}" }} {...whoseCopy("own-removed")}>
            <div style={{ position: "absolute", left: 16, right: 76, top: "50%", transform: "translateY(-50%)" }}>
              <RedactedContent reason="author" when="now" node="removalMark" />
            </div>
          </div>
          {/* `emptied`: no clip left, the house empty state centred on the
              black (jakob 2026-11-30, 29.4). */}
          <div style={{ display: "{{emptiedShown}}" }} {...whoseCopy("emptied")}>
            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <EmptyState title="Nothing here yet." node="empty" />
            </div>
          </div>
        </div>
        <div
          aria-hidden="true"
          style={{ position: "absolute", left: 0, right: 0, top: 0, height: 140, background: "linear-gradient(to bottom, rgba(0,0,0,0.45), rgba(0,0,0,0))" }}
          data-node="washTop"
        />
        <div aria-hidden="true" style={REEL_WASH_BOTTOM} data-node="washBottom" />

        <MediaDisc label="{{backLabel}}" glyph="arrow_back" corner="top-left" onClick={() => {}} node="backDisc" />
        <span style={{ display: "{{clipShown}}" }}>
          <MediaDisc label="Turn sound on" glyph="volume_off" corner="top-right" pressed={false} onClick={() => {}} node="soundDisc" />
        </span>

        <div style={{ display: "{{readerShown}}" }} {...whoseCopy("reader")}>
          <StreamChrome post={MIRA_CLIP_POST} avatar="inviter.jpg" />
        </div>
        <div style={{ display: "{{ownShown}}" }} {...whoseCopy("own")}>
          <StreamChrome post={OWN_CLIP_POST} />
        </div>
        <div style={{ display: "{{removedShown}}" }} {...whoseCopy("own-removed")}>
          <StreamChrome post={OWN_CLIP_POST} removed />
        </div>
        <div style={{ display: "{{removingShown}}" }} {...whoseCopy("own-removing")}>
          <StreamChrome post={OWN_CLIP_POST} />
        </div>
        <div style={{ display: "{{removeFailedShown}}" }} {...whoseCopy("own-remove-failed")}>
          <StreamChrome post={OWN_CLIP_POST} />
        </div>

        <div style={{ display: "{{clipShown}}" }}>
          <div style={{ position: "absolute", left: 0, right: 0, bottom: REEL_SEEK_FOOT, zIndex: 3 }}>
            <SeekLine progress={0.34} elapsed="0:14" duration="0:41" node="seekLine" />
          </div>
        </div>

        <div style={{ display: "{{emptiedShown}}" }} {...whoseCopy("emptied")}>
          <Snackbar message="@mira is hidden." action="Undo" offset={80} node="snackbar" />
        </div>
        <div style={{ display: "{{removeFailedShown}}" }} {...whoseCopy("own-remove-failed")}>
          <Snackbar tone="error" message="That didn't go through." action="Retry" closable="{{closeShown}}" offset={80} node="snackbar" />
        </div>
      </ReelFrame>

      <div style={{ display: "{{sheetShown}}" }}>
      <BottomSheet open ariaLabel="Post actions" node="menuSheet">
        <div style={{ display: "{{readerShown}}", flexDirection: "column" }} {...whoseCopy("reader")}>
          {withCounts(readerPostMenu("mira"), MIRA_CLIP_POST).map((item) => (
            <SheetItem key={item.label} label={item.label} node={item.node} />
          ))}
        </div>
        <div style={{ display: "{{ownShown}}", flexDirection: "column" }} {...whoseCopy("own")}>
          {withCounts(OWN_POST_MENU, OWN_CLIP_POST).map((item) => (
            <SheetItem key={item.label} label={item.label} node={item.node} />
          ))}
        </div>
      </BottomSheet>
      </div>
    </>
  );
}
