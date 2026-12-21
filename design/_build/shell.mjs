// The artboard chrome every generated board shares: token CSS, theming logic,
// and the flow badges. Extracted from render-screens.mjs so the flow-map
// generator (gen-maps.mjs) builds boards from the same shell instead of
// carrying a diverging copy.
//
// Token CSS is inlined from styles.css's imports; fonts.css is skipped (its
// @font-face points at a repo-local TTF the artifact cannot serve — the shell
// carries the Google Fonts link instead and defines the font tokens itself).

import { readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

const tokenFiles = [...readFileSync(join(root, "styles.css"), "utf8").matchAll(/@import "\.\/(tokens\/[^"]+)";/g)]
  .map(([, file]) => file)
  .filter((file) => file !== "tokens/fonts.css");
const tokenCss = tokenFiles.map((file) => readFileSync(join(root, file), "utf8")).join("\n");
// Semantic aliases (`--surface-card: var(--surface-container-highest)`) resolve
// at :root and inherit RESOLVED, so a mid-tree `data-theme="dark"` alone cannot
// re-theme them. Re-scoping the whole token sheet under the dark selector makes
// every alias recompute where the dark base tokens apply; the sheet's own dark
// blocks repeat after their light values, so the cascade stays correct.
const darkCss = tokenCss.replace(/:root/g, '[data-theme="dark"]');
const fontTokens = `:root { --font-figtree: "Figtree"; --font-sans: var(--font-figtree), "Segoe UI", system-ui, sans-serif; --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }`;

// Flow badges (backlog item 22): any element carrying data-flow="n" shows a
// small orange number — the same number graph.json's edges reference as `via`
// and the generated maps print on their arrows. Replaced elements (<input>)
// cannot host ::after; a field's badge goes on its wrapper instead.
//
// THE BADGE SITS INSIDE THE CORNER, not outside it (review round 2). Hanging it
// past the edge read better on a control with room around it and vanished
// everywhere else: an element that hides its own overflow clips its own
// ::after, an ancestor that hides overflow clips it too, and an element flush
// with the artboard's edge has it cut by the frame. Every nav slot on every
// board was drawing an invisible badge, and the media tiles and the viewers were
// drawing half of one — the state jakob saw as "the corner of a number in an
// orange circle". A badge nobody can see annotates nothing, and check-flows
// cannot catch it because it verifies the attribute, not the paint.
//
// A VISUALLY HIDDEN CONTROL KEEPS ITS OWN POSITION (jakob 2026-10-05, the dot
// under `RefPairEdit`'s title). `[data-flow]` ties `.cg-sr-focusable` on
// specificity and comes later, so it turned the hidden control relative;
// `clip` only applies to an absolutely positioned box, and the 1px button
// painted the browser's own button fill — a dot, lost on the light surface and
// plain on the dark one. The hidden control's badge was never visible either.
//
// THE BADGE KEEPS ITS CORNER ON A PRESSABLE CONTROL. `.cg-state::after` — the
// state layer — is the same pseudo-element, and its `inset: 0` left the badge
// pinned on all four sides, stretched across the control as an orange bar.
// `left` and `bottom` are released so the badge is the corner number it says.
//
// A DISABLED CONTROL KEEPS ITS BADGE (2026-10-05, the forms' waiting commits).
// `states.css` hides the state layer on a disabled pressable, and that rule
// outranks the badge's own opacity, so every disabled commit on the canvas
// carried a number nobody could see. The badge is restored there; it reads at
// the control's own 38%.
//
// A SNACKBAR'S ACTION WEARS ITS BADGE IN THE BAR'S PADDING (jakob 2026-12-21,
// F2): the action has no padding of its own, so the corner badge sat on the
// last letters of `Undo` or `Retry`. `.cg-snackbar-action` moves it 16px out,
// into the bar's right padding (or the gap before `Close`), clear of the word.
//
// A TEXT BUTTON THAT ENDS A ROW DOES THE SAME (jakob 2026-12-21, long-text
// audit): `.cg-row-action` starts its badge 2px past the word's end, in the
// row's own right padding, so a two-digit number (Sessions' `Revoke`, 10)
// clears the word as a one-digit one does. Opt-in per placement, never on
// `InlineAction` as a whole: where a row has no padding past its button (a
// sheet's list, the edit's facts) the badge would be cut or land on the next
// control, so it stays on the word.
export const flowBadgeCss = `[data-flow]:not(.cg-sr-focusable) { position: relative; }
[data-flow]::after { content: attr(data-flow); opacity: 1; position: absolute; top: 1px; right: 1px; left: auto; bottom: auto; min-width: 15px; height: 15px; padding: 0 3px; border-radius: 999px; background: #e8590c; color: #fff; font-family: var(--font-sans); font-size: 10px; font-weight: 700; line-height: 15px; text-align: center; z-index: 40; pointer-events: none; box-sizing: border-box; }
[data-flow].cg-state:disabled::after, [data-flow].cg-state[aria-disabled="true"]::after { opacity: 1; }
.cg-snackbar-action[data-flow]::after { right: -16px; }
.cg-row-action[data-flow]::after { right: auto; left: calc(100% + 2px); }`;

// GEEK MODE, the second chip (readme §13, backlog item 53): the exact values of
// the signal numbers — stance, tag and citation pairs, the Feed score, the
// viewer-relative rank — are off by default and the glyph carries the reading.
// Every board draws BOTH; only this rule decides which one is painted, so the
// markup a flow pin anchors on never moves with the mode.
//
// The hide is scoped `:not([data-geek="on"])` rather than written as a pair of
// show/hide rules, because the marked spans carry their own display (several are
// `inline-flex`). A rule that had to un-hide them would have to name a display
// to restore, and would name the wrong one; with nothing matching in geek mode
// each span simply keeps the display it was drawn with.
export const exactCss = `.screen:not([data-geek="on"]) .cg-exact { display: none !important; }`;

// A screen may export PROPS (extra data-props descriptors) and VALS (extra
// `renderVals` entries, one code string like `keyTitle: this.props.wording ===
// "app" ? "…" : "…"`); its markup then carries `{{name}}` holes the canvas
// substitutes live — how a generated board keeps a tweak chip beyond the theme.
const THEME_PROP = { theme: { editor: "enum", options: ["auto", "light", "dark"], default: "auto" } };
const GEEK_PROP = { geek: { editor: "enum", options: ["off", "on"], default: "off" } };
const logicFor = (extraProps, extraVals) => `<script data-dc-script data-props='${JSON.stringify({ ...THEME_PROP, ...GEEK_PROP, ...(extraProps ?? {}) })}'>
class Component extends DCLogic {
  componentDidMount() {
    this.media = window.matchMedia("(prefers-color-scheme: dark)");
    this.onScheme = () => this.forceUpdate();
    this.media.addEventListener("change", this.onScheme);
    this.onMsg = (event) => {
      const d = event.data;
      if (d && (d.cograTheme === "light" || d.cograTheme === "dark" || d.cograTheme === "auto")) {
        if (!this.state || this.state.remote !== d.cograTheme) this.setState({ remote: d.cograTheme });
      } else if (d && d.cograThemeQuery && this.state && this.state.remote && event.source) {
        try { event.source.postMessage({ cograTheme: this.state.remote }, "*"); } catch (e) {}
      }
      if (d && (d.cograGeek === "off" || d.cograGeek === "on")) {
        if (!this.state || this.state.remoteGeek !== d.cograGeek) this.setState({ remoteGeek: d.cograGeek });
      } else if (d && d.cograGeekQuery && this.state && this.state.remoteGeek && event.source) {
        try { event.source.postMessage({ cograGeek: this.state.remoteGeek }, "*"); } catch (e) {}
      }
    };
    window.addEventListener("message", this.onMsg);
    this.tell = (payload) => {
      try {
        const walk = (w, depth) => {
          if (depth > 5) return;
          let n = 0;
          try { n = w.length; } catch (e) { n = 0; }
          for (let i = 0; i < n; i++) {
            let c = null;
            try { c = w[i]; } catch (e) { c = null; }
            if (c) {
              try { c.postMessage(payload, "*"); } catch (e) {}
              walk(c, depth + 1);
            }
          }
        };
        walk(window.top, 0);
      } catch (e) {}
    };
    this.tell({ cograThemeQuery: true });
    this.tell({ cograGeekQuery: true });
  }
  componentDidUpdate(prevProps) {
    if (prevProps.theme !== this.props.theme && this.state && this.state.remote) {
      this.setState({ remote: null });
    }
    if (prevProps.geek !== this.props.geek) {
      if (this.state && this.state.remoteGeek) this.setState({ remoteGeek: null });
      if (this.tell) this.tell({ cograGeek: this.props.geek === "on" ? "on" : "off" });
    }
  }
  componentWillUnmount() {
    if (this.media) this.media.removeEventListener("change", this.onScheme);
    window.removeEventListener("message", this.onMsg);
  }
  renderVals() {
    const remote = this.state ? this.state.remote : null;
    const mode = remote ?? this.props.theme ?? "auto";
    const dark = mode === "auto"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : mode === "dark";
    const remoteGeek = this.state ? this.state.remoteGeek : null;
    const geek = remoteGeek ?? this.props.geek ?? "off";
    return { theme: dark ? "dark" : "light", geek${extraVals ? `, ${extraVals}` : ""} };
  }
}
</${"script"}>`;

// THE POSTER, WHERE THE CANVAS CAN SEE IT. A board's clip is a `<video>` whose
// `poster` is the still the board means to show: the clip files never travel
// with a canvas, so the poster is the whole picture there. The canvas editor
// carries a board's pictures inline and resolves them by rewriting `src="…"`
// and `url(…)` to data URLs — and nothing else, so a `poster="…"` reaches no
// file and the frame draws its empty plate. So the shell lays the same still
// under the clip as an `<img>`, the one reference the editor resolves, and
// makes the clip positioned so it still paints over it wherever it renders.
// Board-only: the components keep the platform's own `poster`, and a browser
// that loads the poster draws the same picture twice, one over the other.
const POSTER_FILE = /^[A-Za-z0-9._-]+\.(?:jpe?g|png|webp|gif|avif)$/i;
export const posterLayer = (markup) =>
  markup.replace(/<video\b([^>]*)>/g, (tag, attrs) => {
    const poster = /\sposter="([^"]+)"/.exec(attrs)?.[1];
    if (!poster || !POSTER_FILE.test(poster)) return tag;
    const fit = /object-fit:\s*(contain|cover)/.exec(attrs)?.[1] ?? "cover";
    const under = `<img src="${poster}" alt="" aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;object-fit:${fit}">`;
    const placed = /style="[^"]*\bposition:/.test(attrs) ? tag : tag.replace(/\sstyle="/, ' style="position:relative;');
    return under + placed;
  });

// frame: { width, height, style } — the phone screen by default; the map
// boards pass their own computed size and a scrolling-free flex column.
export const shell = (rawMarkup, extraProps, extraVals, frame = {}) => {
  const markup = posterLayer(rawMarkup);
  const width = frame.width ?? 390;
  const height = frame.height ?? 844;
  const style = frame.style ?? "display: flex; flex-direction: column; overflow: hidden;";
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <script src="./support.js"></${"script"}>
</head>
<body>
<x-dc>
<helmet>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@300..900&amp;display=swap">
  <style>
    body { margin: 0; }
${fontTokens}
${tokenCss}
${darkCss}
${flowBadgeCss}
${exactCss}
  </style>
</helmet>
<div class="screen" data-theme="{{theme}}" data-geek="{{geek}}" style="width: ${width}px; height: ${height}px; background: var(--surface); color: var(--on-surface); font-family: var(--font-sans); box-sizing: border-box; position: relative; ${style}">
${markup}
</div>
</x-dc>
${logicFor(extraProps, extraVals)}
</body>
</html>
`;
};
