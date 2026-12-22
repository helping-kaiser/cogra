/* Explore, nothing found — the designed empty state (design.md: empty states
   for every list surface, designed, not blank), with the operators offered as
   the way forward.

   REGISTERED under the `explore` prefix (design ⇄ impl seam 062/063), named
   as `ExploreSearch` names the field; the line is `empty`. */
/* THE LEGAL DOORS (jakob 2026-12-22): a guest's page (the `reader` chip) ends
   with `LegalDoors`, above the bottom bar. */
export const NODE = "explore";
export const PROPS = READER_CHIP;
export const VALS = READER_DOORS_VALS;
export function Screen() {
  return (
    <>
      <div style={{ flex: "none", paddingTop: 12 }}>
        <SearchBar query="brackish cartography" onClear={() => {}} node="searchField" />
        <SearchTriggerRow reading="Everything" />
      </div>
      <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", padding: "8px 24px" }}>
        <EmptyState title="Nothing carries that name." node="empty" />
        <LegalDoors shown="{{doorsShown}}" />
      </div>
      <BottomNav active="search" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
