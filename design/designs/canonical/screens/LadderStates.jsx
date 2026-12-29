/* The post ladder — the marked states: veiled, and the two removals.

   THE `source` CHIP DRAWS WHOSE MARK THE VEIL NAMES (Q47; round 27, seam 252,
   item 7): `author` — `The author's warning — One rubbing includes a dead
   seabird.`; `platform` — `The platform's verdict`, the verdict's reason after
   an em dash where it carries one; `both` — the two independent states
   standing at once (moderation.md, *Two independent states*), the author's
   line first and the verdict in the edit's blessed words after it: `The
   author's warning — One rubbing includes a dead seabird. Also veiled by the
   platform's verdict`. The server names the case (`sensitiveSource`, the
   contract ask); until it does, a client reads the author's line alone.
   `operator` — a mark CoGra set, which is the platform's verdict with CoGra's
   line in the reason's place: `The platform's verdict — Marked sensitive by
   CoGra.` (jakob 2026-12-04, S1; 2026-12-21, O-S1 (a)).

   THE `remover` CHIP'S `unknown` IS A REMOVAL THE APP CANNOT NAME THE HAND OF
   (jakob 2026-12-28, answers 142, B): the first removed card reads `Removed`
   with the removal's date and no second line; the card is otherwise the
   removed post's. The comment's twin is `ProfileComments`' `comments` =
   `unknown`. */
export const PROPS = { source: { editor: "enum", options: ["author", "platform", "both", "operator"], default: "author" }, remover: { editor: "enum", options: ["known", "unknown"], default: "known" } };
export const VALS = `authorShown: this.props.source === "author" ? "contents" : "none", platformShown: this.props.source === "platform" ? "contents" : "none", bothShown: this.props.source === "both" ? "contents" : "none", operatorShown: this.props.source === "operator" ? "contents" : "none", knownShown: this.props.remover === "unknown" ? "none" : "contents", unknownShown: this.props.remover === "unknown" ? "contents" : "none"`;

const REASON = "One rubbing includes a dead seabird.";
const VEILED = (sensitive) => (
  <PostCard
    author={SOL}
    title="Salt maps of the coast road"
    description="Rubbings from three weekends at low tide. Paper against the salt crust."
    timestamp="3d"
    media={[{ src: "post-photo.jpg", ratio: "wide", fit: "cover" }]}
    sensitive={sensitive}
    score="9.10"
    comments={2}
    bundle={null}
    license={{ attribution: 0.5, provenance: 0.5 }}
    menuItems={readerCardMenu("sol")}
  />
);

export function Screen() {
  return (
    <>
      <CograBand />
      <FeedList>
        <div style={{ display: "{{authorShown}}" }}>{VEILED({ reason: REASON })}</div>
        <div style={{ display: "{{platformShown}}" }}>{VEILED({ source: "platform" })}</div>
        <div style={{ display: "{{bothShown}}" }}>{VEILED({ reason: REASON, source: "both" })}</div>
        <div style={{ display: "{{operatorShown}}" }}>{VEILED({ reason: COGRA_SENSITIVE_REASON, source: "platform" })}</div>
        {/* A redacted record keeps the reader's whole card menu (jakob
            2026-11-12, the re-ask's eleventh, and his word on the license):
            the record can still be saved and cited — it never left the graph —
            Hide acts on its author, who still exists, License terms stays as
            its terms still bind every use made, and Report stays, for a comment
            section or a removal the operators should look at.
            `FeedRemovedMenu` draws it open. */}
        {/* Each mark carries its removal's date under its sentence, the
            platform's as the author's (jakob 2026-12-03, question 75 (a)). */}
        <div style={{ display: "{{knownShown}}" }}>
          <PostCard author={ADA} timestamp="7d" redacted={{ reason: "author", when: "2d" }} score="15.20" comments={3} menuItems={readerCardMenu("ada")} />
        </div>
        <div style={{ display: "{{unknownShown}}" }}>
          <PostCard author={ADA} timestamp="7d" redacted={{ reason: "unknown", when: "2d" }} score="15.20" comments={3} menuItems={readerCardMenu("ada")} />
        </div>
        <PostCard author={TOBIAS} timestamp="14d" redacted={{ reason: "illegal", when: "3d" }} score="4.70" comments={1} menuItems={readerCardMenu("tobias")} />
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline />
    </>
  );
}
