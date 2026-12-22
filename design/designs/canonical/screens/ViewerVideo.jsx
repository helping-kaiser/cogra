/* THE FULLSCREEN VIEWER, over a clip (readme §13, the reel round). The same
   black surface the picture opens into — ending below the system status bar,
   whose strip shows that black ground with light icons and no paint of the
   viewer's own (seam 169; jakob 2026-12-17) — with the clip's own transport on it:
   the big centred play/pause flanked by the skips, and the bar along the
   bottom — elapsed, the timeline, total — held clear of the screen's edge,
   because Android's gesture zone lives there and a control in it is a swipe
   that closes the app.

   PORTRAIT HERE IS THE CLIP WHOLE — the 9:16 frame the card centre-cropped to
   4:5, restored, filling the width. ROTATING THE DEVICE gives it the screen's
   whole height (Viewer · rotated). Rotation is the device's own gesture, so
   nothing here draws a rotate control, and the bar carries no fullscreen toggle
   because this already is it.

   The ways out are a picture's: the X, a swipe down and Android's Back,
   everywhere, and a tap on the backdrop where one is visible — a wide screen.
   A tap on the clip is not one of them. */
/* THE `clip` CHIP (round 53, round 50's law drawn by the reel's twin, `Reel`'s
   `state` = `unloaded`): `playing` as the board stood; `unloaded`, the clip
   itself cannot load, so its cover stands whole at its 4:5, centred on the
   black, nothing cropped, with the read fault's outlined `Retry` alone on it —
   no sentence, and no transport, as the reel's seek line goes. The X stays. */
export const PROPS = {
  clip: { editor: "enum", options: ["playing", "unloaded"], default: "playing" },
};
export const VALS = `clipShown: this.props.clip === "unloaded" ? "none" : "block", coverShown: this.props.clip === "unloaded" ? "flex" : "none", transportShown: this.props.clip === "unloaded" ? "none" : "contents"`;

export function Screen() {
  const { media } = MIRA_CLIP_POST;
  return (
    <MediaViewer
      items={media}
      index={0}
      onClose={() => {}}
      elapsed="0:14"
      duration="0:41"
      progress={0.34}
      unloadedHoles={{ src: "clip-lakeside.jpg", clip: "{{clipShown}}", cover: "{{coverShown}}", transport: "{{transportShown}}" }}
      onRetry={() => {}}
    />
  );
}
