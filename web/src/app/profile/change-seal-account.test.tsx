// THE CHANGE IS THE ACCOUNT'S THAT MADE IT (auth.md "Multi-account device
// custody"): a seal still open, or closed, when the active account changes
// reads no other account's answer as its change's, and shows it to nobody else.

import { describe, it } from "vitest";

describe("the account changes while a profile change's seal signs", () => {
  it.todo("a closed seal never reads another account's answer as this change's fate");
});
