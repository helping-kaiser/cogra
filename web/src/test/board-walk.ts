// A page walked against its board's register (design/designs/canonical/nodes.json):
// what the board names and no drawn state of the page stood.

import { registeredStepPaths } from "./key-reveal";

/**
 * The paths `board` registers under `root` that `worn` lacks. The bottom bar is
 * the shell's to draw and to name (`shell.test.tsx`), so its paths are not asked here.
 */
export function missingFrom(board: string, root: string, worn: readonly string[]): string[] {
  const stood = new Set(worn);
  return registeredStepPaths(board, root).filter(
    (path) => !stood.has(path) && !path.startsWith(`${root}.bottomBar`),
  );
}
