// jsdom ships no Navigation API, so a test says what this window's history
// holds: the app's own addresses, oldest first, the last one the page on
// screen. A test that says nothing runs as a browser without the API.

const ORIGIN = "http://localhost:3000";

/** Stands the history up and returns the address each traversal goes to, in order. */
export function historyHolds(...paths: readonly (string | null)[]): string[] {
  const traversed: string[] = [];
  const entries = paths.map((path, index) => ({
    index,
    key: `entry-${index}`,
    url: path === null ? null : `${ORIGIN}${path}`,
  }));
  Object.defineProperty(window, "navigation", {
    configurable: true,
    value: {
      currentEntry: entries.at(-1) ?? null,
      entries: () => entries,
      traverseTo: (key: string) => {
        traversed.push(paths[entries.findIndex((entry) => entry.key === key)] ?? "");
        // Overtaken by another navigation, as a browser may answer.
        return { committed: Promise.reject(new Error("aborted")), finished: Promise.reject(new Error("aborted")) };
      },
    },
  });
  return traversed;
}

/** The browser's history as jsdom has it: no Navigation API. */
export function historyUnknown(): void {
  Reflect.deleteProperty(window, "navigation");
}
