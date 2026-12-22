import React from "react";
import { Icon } from "../navigation/Icon.jsx";

/* THE WORDMARK: lowercase `cogra` in Figtree 700, `primary`, with the mark
   standing in for the g (guidelines/brand-wordmark.html). The mark takes the
   real glyph's own metrics — advance 0.601em, left sidebearing, x-height and
   descender — so "co" and "ra" keep the font's spacing and the bowl tops out
   level with the o and the r. The mark is `Icon name="mark"`, its geometry
   copied verbatim from assets/cogra-mark.svg and never redrawn (readme §6):
   the letter takes `primary`, the pick `primary-container`.

   ONE SIZE IN USE, 32px (jakob 2026-12-21, L12): the landing's head and the
   entry screens' heads wear it alike. `size` is the font size in px.

   NEVER A LINK BY ITSELF. Where it names the page it is spoken through
   `label` (an image named by its word); where it only dresses a head it
   passes none and is hidden from assistive technology. */
export function Wordmark({ size = 32, label, node, style }) {
  const spoken = label ? { role: "img", "aria-label": label } : { "aria-hidden": "true" };
  return (
    <span
      {...spoken}
      style={{
        display: "inline-block",
        fontFamily: "var(--font-sans)",
        fontSize: `${size}px`,
        fontWeight: 700,
        lineHeight: 1,
        letterSpacing: "-0.01em",
        color: "var(--primary)",
        whiteSpace: "nowrap",
        ...style,
      }}
      data-node={node}
    >
      co
      <span style={{ position: "relative", display: "inline-block", width: "0.601em", height: "1px", verticalAlign: "baseline" }}>
        <Icon
          name="mark"
          size={Math.round(size * 0.863 * 100) / 100}
          pickColor="var(--primary-container)"
          style={{ position: "absolute", left: "-0.140em", bottom: "-0.282em", overflow: "visible" }}
        />
      </span>
      ra
    </span>
  );
}
