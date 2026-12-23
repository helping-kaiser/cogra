/* The opinions page (profile round, item 23 — jakob: "kinda similar to the way
   insta handles their followers/following page"). Opened from any profile's
   figures row: two text tabs, both directions SEPARATED — never one merged
   list — and each row is a person with the public stance the row is about,
   its face and pair drawn plainly (every stance is a public record). Tapping
   the person opens their profile. A read drill-in: back arrow, bar rides.

   THE TAB ROW IS `TabBar` WITH WORDS. Two directions is a choice made in
   words, not glyphs — and a cell whose own words are its name takes no
   aria-label, which the master derives from the tab rather than a prop.

   FACES FOLLOW THE VALUE (jakob 2026-10-21, seam 242). Kel's opinion is
   `+0.00 / +0.35` — interested, no side taken — so the row wears 🤔, the
   one-zero face, and never a table face; it stands where its for-or-against
   value puts it, at nothing, between the ones held for and against.

   THREE PAGES, ONE BOARD (round 26, seam 250). The `whose` chip draws
   another's page (@ada's), the reader's own (@sol's) and a deleted account's;
   `tab` the direction; `list` the rows or the empty line.
   · THE TABS READ `Received` AND `Given` ON EVERY PAGE (jakob 2026-12-08),
     the figures' own words (`Opinions received` · `Opinions given`), no
     pronoun. The reader is no row on their own page.
   · A DELETED ACCOUNT'S PAGE IS TITLED `Opinions`: the handle is dropped,
     never replaced, as everywhere on the deleted account (`ProfileDeleted`).
   · THE EMPTY LINE IS THE FIGURE'S OWN NOUN AT ZERO, in the empty sheet's
     calm register: `No opinions received yet.` and `No opinions given yet.`
     on every page, save a deleted account's `Given`: it will give none
     again, so it says so in the past, `This account gave no opinions.`
     (jakob 2026-12-08 21:51).

   REGISTERED AS `profileStances` (the web's minted ids): `header`, `tabRow`
   (its `onTab` and `byTab`, one copy per `tab` value), `list` and in it a
   `row` per person, keyed by the id of the person it names — the path
   follows the drawing, as `notifications.list.notification` does — and
   `empty` in the list's place.

   A DELETED ACCOUNT'S ROW (round 27, seam 252) stands in the list as any
   other, where its value puts it — `StanceRow`'s `redacted`: the reserved
   disc, `Deleted account`, no handle line, the opinion read as any row's,
   the row a door to the deleted account's page. It is its own node,
   `redactedRow`, keyed by the deleted account's id, the lowercase UUID the
   wire carries (`redactedAccount`, ruling 56(c)). The
   page
   browses — the header and the tabs collapse with the scroll (readme §4,
   *Browse collapses, task pins*). */
/* THE LEGAL DOORS (jakob 2026-12-23, D): on a page whose list never ends,
   the line stands last in the collapsing top, under the tabs, for a guest
   (the `reader` chip). A guest has no page of their own, so `guest` is read
   with `whose` = `other` or `deleted`. */
export const NODE = "profileStances";
export const PROPS = {
  whose: { editor: "enum", options: ["other", "own", "deleted"], default: "other" },
  tab: { editor: "enum", options: ["on", "by"], default: "on" },
  list: { editor: "enum", options: ["rows", "empty"], default: "rows" },
  ...READER_CHIP,
};
export const VALS = `otherTitleShown: this.props.whose === "other" ? "block" : "none", ownTitleShown: this.props.whose === "own" ? "block" : "none", deletedTitleShown: this.props.whose === "deleted" ? "block" : "none", backLabel: this.props.whose === "own" ? "Back to your profile" : "Back to the profile", onShown: this.props.tab === "on" ? "block" : "none", byShown: this.props.tab === "by" ? "block" : "none", rowsShown: this.props.list === "rows" ? "flex" : "none", emptyShown: this.props.list === "empty" ? "block" : "none", solRow: this.props.whose === "own" ? "none" : "contents", emptyLine: this.props.tab === "on" ? "No opinions received yet." : this.props.whose === "deleted" ? "This account gave no opinions." : "No opinions given yet.", ${READER_DOORS_VALS}`;

const DIRECTIONS = [
  { id: "on", label: "Received" },
  { id: "by", label: "Given" },
];

export function Screen() {
  return (
    <>
      {/* The title, drawn once per `whose` value so the header sees the
          handle: a long one is the part cut and `· Opinions` keeps its room
          (the long-names law, case 2). */}
      <PageHeader
        title={
          <>
            <span style={{ display: "{{otherTitleShown}}", overflow: "hidden", textOverflow: "ellipsis" }}><NameInLine text="@ada · Opinions" /></span>
            <span style={{ display: "{{ownTitleShown}}", overflow: "hidden", textOverflow: "ellipsis" }}><NameInLine text="@sol · Opinions" /></span>
            <span style={{ display: "{{deletedTitleShown}}", overflow: "hidden", textOverflow: "ellipsis" }}>Opinions</span>
          </>
        }
        named
        backHref="#"
        backLabel="{{backLabel}}"
        node="header"
      />
      <div style={{ display: "{{onShown}}" }} data-node-chip="tab" data-node-key="on">
        <TabBar ariaLabel="Which direction" value="on" tabs={DIRECTIONS} node="tabRow" />
      </div>
      <div style={{ display: "{{byShown}}" }} data-node-chip="tab" data-node-key="by">
        <TabBar ariaLabel="Which direction" value="by" tabs={DIRECTIONS} node="tabRow" />
      </div>
      <LegalDoors place="top" shown="{{doorsShown}}" />
      <div style={{ flex: 1, overflow: "hidden", display: "{{rowsShown}}", flexDirection: "column", paddingTop: 4 }} data-node="list">
        <StanceRow name="Tobias Lindqvist" handle="tobias" pDirected={0.7} pInterest={0.4} node="row" nodeKey={TOBIAS.id} />
        <div style={{ display: "{{solRow}}" }}>
          <StanceRow name="Sol Ferreira" handle="sol" pDirected={0.6} pInterest={0.3} node="row" nodeKey={SOL.id} />
        </div>
        <StanceRow name="Mira Voss" handle="mira" src="inviter.jpg" pDirected={0.4} pInterest={0.5} node="row" nodeKey={MIRA.id} />
        <StanceRow redacted pDirected={0.2} pInterest={0.2} node="redactedRow" nodeKey="9d3f6a1b-4c2e-4b8a-a7d5-2e6f1c0b3a98" />
        <StanceRow name="Kel Moreau" handle="kel" pDirected={0} pInterest={0.35} node="row" nodeKey={KEL.id} />
        <StanceRow name="Juno Baptiste" handle="juno" pDirected={-0.2} pInterest={0.1} node="row" nodeKey={JUNO.id} />
      </div>
      <div style={{ flex: 1, display: "{{emptyShown}}", padding: "8px 24px" }}>
        <EmptyState title="{{emptyLine}}" node="empty" />
      </div>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
