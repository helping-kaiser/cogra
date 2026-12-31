// The start word: what tells an open page that approval marks are missing.
//
// A write with no mark reads as "no approval of this ever left this browser"
// (write-signer.ts, `noApprovalMarked`). A mark can also be missing because it
// was removed, or never written. So one random word lies beside the marks: a
// page takes it as it opens and trusts a missing mark only while the word is
// still that one. Whoever removes a mark, or cannot write one, changes the word
// or takes it away FIRST; clearing the storage takes it too. A reader looks for
// the MARK first and at the WORD after, so it cannot miss a mark just removed
// and still find the old word.
//
// The word names no account and no write. `localStorage` itself, never
// `safe-storage.ts`: a word kept in this page's memory would say nothing of
// the other tabs.

/**
 * The mark that an approval call was started in this browser: this prefix and
 * the staged-write id, holding the time it was written. The stored material is
 * every tab's to resume, so a page's own memory is not enough, and
 * `localStorage` is the one store all tabs read without waiting. A key per
 * write, because it has no lock: two tabs rewriting one list would lose marks
 * (HTML, "Web storage").
 */
export const MARK = "cogra.approvalStarted.";

const WORD = "cogra.approvalWord";

/** Null where there is none (server rendering). Its getter throws where the browser refuses it. */
function browserStorage(): Storage | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

/** The word there is, or a new one where there is none. Null where neither can be had. */
function openingWord(): string | null {
  try {
    const storage = browserStorage();
    if (storage === null) return null;
    const stored = storage.getItem(WORD);
    if (stored !== null) return stored;
    const word = crypto.randomUUID();
    storage.setItem(WORD, word);
    return word;
  } catch {
    return null;
  }
}

/** This page's own, taken once as the page loads and never again. Without one it claims nothing. */
const startWord = openingWord();

/** Whether the browser's word is still the one this page opened with. Never throws. */
export function startWordStands(): boolean {
  try {
    return startWord !== null && browserStorage()?.getItem(WORD) === startWord;
  } catch {
    return false;
  }
}

/** Puts a new word in place of the old, before marks go. THROWS where it cannot: no mark may go then. */
export function replaceWord(storage: Storage): void {
  storage.setItem(WORD, crypto.randomUUID());
}

/** Takes the word away, where a mark could not be written. Best effort; never throws. */
export function takeWordAway(): void {
  try {
    browserStorage()?.removeItem(WORD);
  } catch {
    // The page that failed to write its mark knows it by itself (`markFailed`).
  }
}

/**
 * Removes the word and then every mark, whoever's: they name no account. The
 * marks are listed BEFORE the word goes: one written after that stays, because
 * a page that has opened since, with a word of its own, may need it. Never throws.
 */
export function forgetApprovalMarks(): void {
  try {
    const storage = browserStorage();
    if (storage === null) return;
    const marks: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key !== null && key.startsWith(MARK)) marks.push(key);
    }
    storage.removeItem(WORD);
    for (const key of marks) storage.removeItem(key);
  } catch {
    // Marks whose word would not go stay with it.
  }
}
