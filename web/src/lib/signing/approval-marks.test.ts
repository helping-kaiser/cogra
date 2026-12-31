// @vitest-environment node

// The browser's start word, over a stand-in for the one storage every tab
// shares. Each `page()` is a page of that browser: the module loaded afresh.

import { afterEach, beforeEach, expect, it, vi } from "vitest";

const WORD = "cogra.approvalWord";
const mark = (id: string) => `cogra.approvalStarted.${id}`;

/** A browser's storage that notes every change asked of it, and can refuse them. */
class SharedStorage {
  readonly kept = new Map<string, string>();
  readonly changes: string[] = [];
  refuses: (change: string) => boolean = () => false;
  /** What the browser's other tabs do right after a removal, before the next call. */
  meanwhile: (removed: string) => void = () => {};
  private change(change: string) {
    this.changes.push(change);
    if (this.refuses(change)) throw new DOMException("refused", "QuotaExceededError");
  }
  get length() {
    return this.kept.size;
  }
  key(index: number) {
    return [...this.kept.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.kept.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.change(`set ${key}`);
    this.kept.set(key, value);
  }
  removeItem(key: string) {
    this.change(`remove ${key}`);
    this.kept.delete(key);
    this.meanwhile(key);
  }
}

let storage: SharedStorage;
const shared = () => storage as unknown as Storage;

function page() {
  vi.resetModules();
  return import("./approval-marks");
}

beforeEach(() => {
  storage = new SharedStorage();
  vi.stubGlobal("localStorage", storage);
});
afterEach(() => vi.unstubAllGlobals());

it("the first page writes a random word, and every page after it takes the same one", async () => {
  const first = await page();
  expect([...storage.kept]).toEqual([[WORD, expect.stringMatching(/^[0-9a-f-]{36}$/)]]);
  const second = await page();
  expect(storage.changes).toEqual([`set ${WORD}`]);
  expect([first.startWordStands(), second.startWordStands()]).toEqual([true, true]);
});

it("two browsers do not share a word", async () => {
  await page();
  const word = storage.kept.get(WORD);
  expect(word).toBeDefined();
  storage.kept.clear();
  await page();
  expect(storage.kept.get(WORD)).not.toBe(word);
});

it("a replaced word is another one: no open page's stands, a later page's does", async () => {
  const open = await page();
  const word = storage.kept.get(WORD);
  open.replaceWord(shared());
  expect(storage.kept.get(WORD)).toMatch(/^[0-9a-f-]{36}$/);
  expect(storage.kept.get(WORD)).not.toBe(word);
  expect(open.startWordStands()).toBe(false);
  expect((await page()).startWordStands()).toBe(true);
});

it("a word that cannot be replaced says so to its caller, and stands", async () => {
  const open = await page();
  storage.refuses = () => true;
  expect(() => open.replaceWord(shared())).toThrow("refused");
  expect(open.startWordStands()).toBe(true);
});

it("a word taken away stands for no open page, also after a later page wrote its own", async () => {
  const open = await page();
  open.takeWordAway();
  expect(storage.kept.has(WORD)).toBe(false);
  expect(open.startWordStands()).toBe(false);
  expect((await page()).startWordStands()).toBe(true);
  expect(open.startWordStands()).toBe(false);
});

it("the removal takes the word first and then every mark, and nothing else", async () => {
  const open = await page();
  storage.kept.set(mark("a"), "1800000000000");
  storage.kept.set("cogra.theme", "dark");
  storage.kept.set(mark("b"), "");
  storage.kept.set("someone.else", "1");
  storage.changes.length = 0;
  open.forgetApprovalMarks();
  expect(storage.changes).toEqual([`remove ${WORD}`, `remove ${mark("a")}`, `remove ${mark("b")}`]);
  expect([...storage.kept.keys()]).toEqual(["cogra.theme", "someone.else"]);
  expect(open.startWordStands()).toBe(false);
});

it("a mark written after the word went stays: the page that opened in between has a word that stands", async () => {
  const leaving = await page();
  storage.kept.set(mark("before"), "1800000000000");
  storage.meanwhile = (removed) => {
    if (removed !== WORD) return;
    // A new page opens and writes a word of its own; another tab then marks an
    // approval of a write that page has read already.
    storage.kept.set(WORD, "the new page's word");
    storage.kept.set(mark("between"), "1800000000001");
  };
  leaving.forgetApprovalMarks();
  expect((await page()).startWordStands()).toBe(true);
  expect([...storage.kept.keys()].sort()).toEqual([mark("between"), WORD]);
});

it("a removal that cannot take the word leaves the marks, and throws nothing", async () => {
  const open = await page();
  storage.kept.set(mark("a"), "1800000000000");
  storage.refuses = () => true;
  open.forgetApprovalMarks();
  open.takeWordAway();
  expect([...storage.kept.keys()]).toEqual([WORD, mark("a")]);
});

it.each<[string, () => void]>([
  ["is missing", () => vi.stubGlobal("localStorage", undefined)],
  [
    "refuses to be opened",
    () =>
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        get() {
          throw new DOMException("The operation is insecure.", "SecurityError");
        },
      }),
  ],
  ["takes no word", () => void (storage.refuses = () => true)],
])("a storage that %s: the page has no start word, then or later, and nothing throws", async (_how, breaks) => {
  breaks();
  const open = await page();
  expect(open.startWordStands()).toBe(false);
  open.takeWordAway();
  open.forgetApprovalMarks();
  storage.refuses = () => false;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: storage });
  expect(open.startWordStands()).toBe(false);
  await page();
  expect(open.startWordStands()).toBe(false);
});
