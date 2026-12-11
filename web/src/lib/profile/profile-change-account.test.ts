// THE CHANGE IS THE PRESSING ACCOUNT'S (auth.md "Multi-account device
// custody": every piece of material is bound "to the account it belongs to,
// never to a device-global slot"). A closed change's wait stands under that
// account's head only, and its row on `Didn't sign` under that account alone
// — "hidden under another account and there again when it returns"
// (SignOutConfirm.md:41). An answer arriving after a switch writes the
// owner's row and lays nothing for the account now active.

import { afterEach, describe, expect, it } from "vitest";

import { listDidntSignRows } from "@/lib/didnt-sign/rows";
import { tokenStore } from "@/lib/session/token-store";
import { resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";
import {
  closeProfileChangeSeal,
  profileChangeRowsSettledForTests,
  readProfileChange,
  resetProfileChangeForTests,
  signProfileChange,
  type ProfileChangeOutcome,
  type ProfileChangeRowSeed,
} from "./profile-change";
import { readSignedProfile, resetSignedProfileForTests } from "./signed-profile";

function signInAs(account: string): void {
  tokenStore.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });
}

const SIGNED = { profileId: "profile-a", fields: { displayName: "A's new name" } };
const ROW: ProfileChangeRowSeed = { name: "Ada", mark: { kind: "person", handle: "ada", avatarUrl: null } };

afterEach(() => {
  resetProfileChangeForTests();
  resetSignedProfileForTests();
  resetCarriedSnackbarForTests();
  tokenStore.clear();
});

/** A's change, pressed and closed while it signs; answer it later. */
function closedUnderA() {
  signInAs("acct-a");
  let answer!: (outcome: ProfileChangeOutcome) => void;
  const signing = signProfileChange(() => new Promise((resolve) => (answer = resolve)), {
    signed: SIGNED,
    row: ROW,
  });
  closeProfileChangeSeal();
  return { signing, answer: (outcome: ProfileChangeOutcome) => answer(outcome) };
}

describe("a closed profile change keeps its account", () => {
  it("its wait stands under A's head only", () => {
    closedUnderA();
    expect(readProfileChange()).toEqual({ kind: "signing" });
    signInAs("acct-b");
    expect(readProfileChange()).toBeNull();
    signInAs("acct-a");
    expect(readProfileChange()).toEqual({ kind: "signing" });
  });

  it("answering not done after the switch, it is A's row: nothing under B, no line on any head", async () => {
    const { signing, answer } = closedUnderA();
    signInAs("acct-b");
    answer({ kind: "offline" });
    await signing;
    await profileChangeRowsSettledForTests();

    expect(readProfileChange()).toBeNull();
    expect(await listDidntSignRows("acct-b")).toEqual([]);
    const rows = await listDidntSignRows("acct-a");
    expect(rows.map((row) => [row.kind, row.name, row.state])).toEqual([["profileChange", "Ada", "failed"]]);
    signInAs("acct-a");
    expect(readProfileChange()).toBeNull();
  });

  it("taken after the switch, it lays nothing for B and leaves no row and no line", async () => {
    const { signing, answer } = closedUnderA();
    signInAs("acct-b");
    answer({ kind: "taken" });
    await signing;
    await profileChangeRowsSettledForTests();

    expect(readProfileChange()).toBeNull();
    expect(readSignedProfile("profile-a")).toBeNull();
    expect(await listDidntSignRows("acct-a")).toEqual([]);
    expect(await listDidntSignRows("acct-b")).toEqual([]);
    signInAs("acct-a");
    expect(readProfileChange()).toBeNull();
  });
});
