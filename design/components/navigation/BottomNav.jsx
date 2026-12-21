import React from "react";
import { Icon } from "./Icon.jsx";

/* The app's frame (readme §7.1). Five slots left to right — feed, search, create
   post, wallet, profile — and V1.0 carries all five (readme §13, *The V1.0
   scope cut*, jakob 2026-09-25). A slot whose absence would deform the shell
   keeps its place even while its surface is drawn after V1.0, and opens a
   coming-soon door instead: the wallet slot opens `WalletComingSoon`
   (`ComingSoonCard`). A thinner bar reads wrong, and re-adding a slot later
   costs every reader the muscle memory twice. A door belongs to a slot, never
   to a list — a kind list follows the staging rule. Boards pass
   `slots={ALL_SLOTS}`; the three-slot default is the bar before V1.0.

   The centre slot is the compose ACTION, not a destination — a deliberate
   deviation from M3's destinations-only navigation-bar guidance, accepted for the
   reach of the one gesture the product lives on. It wears `primaryContainer`, the
   one loud surface per screen.

   Every viewer gets the same shell: the bar shows for signed-in, applicant, and
   anonymous viewers alike, and a slot that needs an account asks on an anonymous
   tap rather than yanking the read away.

   THE SLOTS ARE RE-ENTRY POINTS, NOT LINKS — one tap, four rungs (readme §13).
   Another tab returns IN THE STATE IT WAS LEFT, whole stack and scroll; never
   opened, it arrives at its root, fresh. The active tab pops to its own root
   from anywhere deep in it, scrolls to the top once it is at that root, and at
   the top does the one thing left — the feed refreshes, and Explore, Wallet and
   Profile do nothing. A screen belongs to the stack it was opened FROM, whatever
   its subject, so one screen may sit in two tabs at two positions. All of it is
   session-only, and a transient — a sheet, a dialog — is never part of what
   comes back. The centre slot has no ladder: it is an action, and the kept-draft
   rules govern its re-entry.

   64px short navigation bar on `surfaceContainer`, hairline `outlineVariant` top
   border, safe-area padding at the bottom. THE LIT SLOT STANDS IN THE COGRA
   COLOUR AND A BOLD WORD (jakob 2026-12-16): its icon and word move from
   `onSurfaceVariant` to `primary`, its word from the label's 500 to 700, and
   the profile slot takes the filled icon cut — never an indicator pill, and
   the bar keeps its height. A change of ink alone reads too faint (`onSurface`
   against `onSurfaceVariant` is 1.83:1 light, 1.32:1 dark), and the weight
   carries the state where a hue does not. The unlit slots stay
   `onSurfaceVariant` at 500, and the `+` stays the one loud surface.

   AN APPLICANT'S NEW POST IS LOCKED, NOT GONE (PR-103, round 16; auth.md's
   locked look, the comment foot's twin): the centre slot stands at the
   disabled opacity and stays tappable, the tap answering `You can post once
   you're in.` The value is the opacity itself — `var(--state-disabled)` — as
   `CommentCard`'s `replyOpacity` and `ProfileHeader`'s `invitesOpacity`. */

const DEFAULT_SLOTS = ["feed", "compose", "profile"];
/** The V1.0 bar: all five slots — the wallet's opens its coming-soon door. */
export const ALL_SLOTS = ["feed", "search", "compose", "wallet", "profile"];

/* The bar's labels. The discovery slot is keyed `search` (its route, its glyph)
   but READS "Explore": every other tab is named for what the reader does there,
   and "Explore" says the same about this one — discovery through the people
   they're connected to, rather than a global index. */
const LABELS = { feed: "Feed", search: "Explore", compose: "New post", wallet: "Wallet", profile: "Profile" };
const GLYPHS = { feed: "dynamic_feed", search: "search", wallet: "wallet" };

export function BottomNav({ active = "feed", slots = DEFAULT_SLOTS, onSelect, inline = false, glyphs, composeOpacity, node }) {
  const item = {
    display: "flex",
    flex: 1,
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--space-1)",
    padding: "8px 2px",
    background: "none",
    border: 0,
    borderRadius: "var(--radius-medium)",
    minWidth: 0,
    cursor: "pointer",
    fontFamily: "var(--font-sans)",
    fontSize: "var(--text-label-medium)",
    lineHeight: "var(--text-label-medium--line-height)",
    letterSpacing: "var(--text-label-medium--letter-spacing)",
    fontWeight: "var(--text-label-medium--font-weight)",
    textDecoration: "none",
    // THE WORDS DROP ABOVE 1.3× (readme §4 *Type*; jakob 2026-11-23, (c)):
    // text scale is never capped, and where the reader's size passes 1.3×
    // the word under each icon is not drawn — the icons stand alone, the
    // bar keeps its 64px, and a word never wraps and is never cut. Each
    // slot keeps its word as its accessible name (`aria-label`), so what a
    // screen reader hears is the same at every size. At 1×, as drawn, every
    // word stands on one line.
    whiteSpace: "nowrap",
    textAlign: "center",
  };
  const tone = (selected) => (selected ? "var(--primary)" : "var(--text-secondary)");
  return (
    <nav
      aria-label="Main"
      style={{
        position: inline ? "relative" : "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 10,
        display: "flex",
        minHeight: "var(--bottom-bar-height)",
        borderTop: "1px solid var(--border-hairline)",
        background: "var(--surface-bar)",
        paddingBottom: inline ? 0 : "env(safe-area-inset-bottom)",
      }}
      data-node={node}
    >
      {slots.map((slot) => {
        const selected = active === slot;
        const slotNode = node && `${slot}Slot`;
        if (slot === "compose") {
          return (
            <button
              key={slot}
              type="button"
              aria-label={LABELS.compose}
              onClick={() => onSelect && onSelect(slot)}
              className="cg-state cg-focus"
              style={composeOpacity !== undefined ? { ...item, opacity: composeOpacity } : item}
              data-node={slotNode}
            >
              <span
                aria-hidden="true"
                style={{
                  display: "flex",
                  height: "40px",
                  width: "40px",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: "var(--radius-full)",
                  background: "var(--surface-loud)",
                  color: "var(--on-surface-loud)",
                }}
              >
                <Icon name="add" />
              </span>
            </button>
          );
        }
        const resolved = { ...GLYPHS, ...glyphs };
        const glyph =
          slot === "profile" && resolved.profile === undefined
            ? selected
              ? "person"
              : "person_outline"
            : resolved[slot] ?? "person_outline";
        return (
          <button
            key={slot}
            type="button"
            aria-current={selected ? "page" : undefined}
            aria-label={LABELS[slot]}
            onClick={() => onSelect && onSelect(slot)}
            className="cg-state cg-focus"
            style={{ ...item, color: tone(selected) }}
            data-node={slotNode}
          >
            <Icon name={glyph} />
            {/* The word, the part a client drops above 1.3×; the lit slot's in bold. */}
            <span aria-hidden="true" style={selected ? { fontWeight: 700 } : undefined}>
              {LABELS[slot]}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
