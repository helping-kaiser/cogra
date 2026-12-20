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

   THE `removal` CHIP DRAWS WHO STRUCK THE SECOND REMOVED CARD (jakob
   2026-12-04, R1): `proposal` — `A passed proposal removed it. The decision
   is public.`; `rules` — `CoGra removed it for breaking the rules.`; `law` —
   `CoGra removed it on legal grounds.`, each under the platform's one first
   line, `Removed under the platform's rules`. */
export const PROPS = { source: { editor: "enum", options: ["author", "platform", "both"], default: "author" }, removal: { editor: "enum", options: ["proposal", "rules", "law"], default: "proposal" } };
export const VALS = `authorShown: this.props.source === "author" ? "contents" : "none", platformShown: this.props.source === "platform" ? "contents" : "none", bothShown: this.props.source === "both" ? "contents" : "none", proposalShown: this.props.removal === "proposal" ? "contents" : "none", rulesShown: this.props.removal === "rules" ? "contents" : "none", lawShown: this.props.removal === "law" ? "contents" : "none"`;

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
        {/* A redacted record keeps the reader's whole card menu (jakob
            2026-11-12, the re-ask's eleventh, and his word on the license):
            the record can still be saved and cited — it never left the graph —
            Hide acts on its author, who still exists, License terms stays as
            its terms still bind every use made, and Report stays, for a comment
            section or a removal the operators should look at.
            `FeedRemovedMenu` draws it open. */}
        {/* Each mark carries its removal's date under its sentence, the
            platform's as the author's (jakob 2026-12-03, question 75 (a)). */}
        <PostCard author={ADA} timestamp="7d" redacted={{ reason: "author", when: "2d" }} score="15.20" comments={3} menuItems={readerCardMenu("ada")} />
        {[["proposalShown", "illegal"], ["rulesShown", "operatorRules"], ["lawShown", "operatorLaw"]].map(([hole, reason]) => (
          <div key={reason} style={{ display: `{{${hole}}}` }}>
            <PostCard author={TOBIAS} timestamp="14d" redacted={{ reason, when: "3d" }} score="4.70" comments={1} menuItems={readerCardMenu("tobias")} />
          </div>
        ))}
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline />
    </>
  );
}
