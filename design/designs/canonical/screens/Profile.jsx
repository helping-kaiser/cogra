/* Your own profile — the tab (profile round, item 23). The compact shape:
   avatar left with its change badge (a standalone signed act → the crop-and-seal
   flow), name/handle/figures beside it, bio, then Edit profile + Invites sharing
   the row. The gear and the overflow hang off the band per design.md §6 — never
   down in the header — and the ⋮ opens the sheet holding Saved, History and
   Share your profile. The icon tab row reads Posts, Comments, Everything, and
   THE PROFILE LANDS ON POSTS (jakob 2026-11-13, the android hand test: "land
   on posts as the default (learned behavior from other socials)"): the `tab`
   chip draws `posts`, the landing, and `everything`, the chronicle the tab
   opens (`ProfileTabs`). YOUR REMOVED POST ON EVERYTHING (round 58; jakob
   2026-11-18, C1 "as rec") is the `chronicle` chip's `removed`: the salt
   maps' act, removed as `ProfilePostsOwn`'s `removed` draws the post, its
   second line `Removed by its author` where the words were, the card still
   the door to the post's detail (`ChronicleAct`). YOUR POST STILL SETTLING
   (round 61; jakob 2026-11-19, B2 (a); the tab shows a still-settling post
   or comment, every other act once landed, 2026-11-23, point 6 (a)) is the
   same chip's `settling`: the
   salt maps' act signed and not yet landed, at the head, its age `now` and
   `Still settling` under it, as `ProfilePostsOwn`'s `settling` draws the
   post. AN ACT WHOSE TARGET WAS REMOVED (round 61; the pointer rule
   blessed 2026-11-19) is the `act` chip, on the third act: `opinion-removed`
   `Gave an opinion` `on a post`, `tag-removed` `Tagged a post` `#saltmaps`,
   `citation-removed` `Cited a post`, each its second line `Removed by its
   author` where the post's title would stand (`ChronicleTargetActs`); the
   tag's and the citation's card is the door to the post (round 62; jakob
   2026-11-23, B2 (a)), the opinion's inert. Sol has no
   picture: the monogram is the designed fallback, and the badge on it reads as
   "add one".

   THE PAGE IS `ProfileOwnBody`, in `_shared.jsx`: the band's menu draws this
   same page under its sheet, and the chronicle's page-failure state draws it
   with one row added. Three boards, one drawing.

   THE `change` CHIP DRAWS A PROFILE OR PICTURE CHANGE AFTER CLOSE (round 41;
   jakob 2026-11-11, S3 (a)). `ProfileEditSeal` and `AvatarSeal` read `Close`
   from the press and the change goes on; the head stands as it was until the
   change is taken, and the line under it carries the wait — the row's bare
   `Signing…`, the edit form of `SigningAfterClose`. Taken, the line goes, the
   head shows the change and the snackbar confirms, as each seal's landing
   does; not signed, the line goes, the head stands as it was, and the change
   is a row on `DidntSign` (jakob 2026-11-30, 16b + 22). The state is a drawn
   copy; it carries no name (the Handle row's precedent, `Settings`).

   THE `load` CHIP IS THE EVERYTHING TAB'S FIRST PAGE (jakob 2026-11-30, 10;
   `ChronicleRows`), read like the Posts and Comments tabs': `loading` the
   chronicle's `Loading…` in the list's place, `failed` the quiet row `Can't
   reach the server — this activity can't load right now.` with `Retry`. Its
   values other than `loaded` show the Everything tab.

   THE `from` CHIP DRAWS YOUR OWN PROFILE FROM THE STREAM (jakob 2026-12-03,
   question 49 (a); `Reel.md`): `tab` is the page as the tab's root, the
   band with its gear, chats and bell; `stream` is the page opened from your
   own face on the stream's rail, in the stream's stack, wearing another
   person's profile's header — `Back to the stream` and `@sol` — the band
   gone, your own row kept, the stack's bar with Feed lit, on Posts
   (`ProfileOwnBody`); titled @sol, the head repeats no handle, as every
   drill-in titled @handle (`ProfileHeader`'s showHandle, jakob 2026-09-01). `ProfileOther`'s `from` chip draws another person's
   profile from the stream.

   REGISTERED under the `profile` prefix (design ⇄ impl seam 059/061), the
   surface every profile board shares: the body names its parts, and `NODE`
   carries them onto the built board and into `nodes.json`. */
export const NODE = "profile";
export const PROPS = {
  change: { editor: "enum", options: ["none", "signing"], default: "none" },
  ...TAB_CHIP,
  ...CHRONICLE_CHIP,
  ...ACT_CHIP,
  ...CHRONICLE_LOAD_CHIP,
  from: { editor: "enum", options: ["tab", "stream"], default: "tab" },
};
export const VALS = `changeSigningShown: this.props.change === "signing" ? "block" : "none", bandShown: this.props.from === "stream" ? "none" : "contents", streamHeaderShown: this.props.from === "stream" ? "contents" : "none", ownHandleShown: this.props.from === "stream" ? "none" : "block", ${TAB_LOAD_VALS}, ${CHRONICLE_VALS}, ${ACT_VALS}, ${CHRONICLE_LOAD_VALS}`;
const HEAD_LINE = { padding: "var(--space-2) var(--space-4) var(--space-3)" };
export function Screen() {
  return (
    <ProfileOwnBody
      tab="chip"
      chronicle={CHRONICLE_OWN_FIRST}
      act
      load
      from
      headLine={
        <>
          <div style={{ display: "{{changeSigningShown}}", ...HEAD_LINE }}>
            <PendingMarker label="Signing…" />
          </div>
        </>
      }
    />
  );
}
