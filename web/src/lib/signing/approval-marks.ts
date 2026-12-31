// The browser's word on its approval marks (write-signer.ts). Not built yet:
// nothing imports this file, and nothing here touches the storage.

/** The prefix of an approval's mark; the staged-write id follows it. */
export const MARK = "cogra.approvalStarted.";

export function startWordStands(): boolean {
  return false;
}

export function replaceWord(storage: Storage): void {
  void storage;
}

export function takeWordAway(): void {}

export function forgetApprovalMarks(): void {}
