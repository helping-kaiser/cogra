// The app-wide sync lends the profile change its fate read (DidntSign.md:61):
// mounted, a closed change that ends with no answer asks the server once and
// an approval that left unanswered reads no word back; unmounted, nothing is
// asked and the change is the plain row.

import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { listDidntSignRows } from "@/lib/didnt-sign/rows";
import {
  closeProfileChangeSeal,
  profileChangeRowsSettledForTests,
  resetProfileChangeForTests,
  signProfileChange,
  type ProfileChangeOutcome,
} from "@/lib/profile/profile-change";
import { tokenStore } from "@/lib/session/token-store";
import type { Expectation } from "@/lib/signing/intent";
import { resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { DidntSignSync, resetDidntSignSyncForTests } from "./didnt-sign-sync";

const EXPECTED: Expectation = { kind: "expectation", writes: [], netting: [] };

const asked: string[] = [];
const server = startMswServer(
  gqlLink.query("StagedWrite", ({ variables }) => {
    asked.push(String(variables.id));
    return HttpResponse.json({
      data: {
        stagedWrite: {
          __typename: "StagedWrite",
          id: variables.id,
          state: "APPROVAL_UNCONFIRMED",
          carried: false,
          family: "PROFILE",
          canonicalProposal: "AA==",
          verifiedAct: null,
          record: null,
        },
      },
    });
  }),
);

/** A closed profile change staged as `w-1`, ending with no answer. */
async function closedOffline(): Promise<void> {
  let answer!: (outcome: ProfileChangeOutcome) => void;
  const signing = signProfileChange(
    (progress) => {
      progress.staged(["w-1"], EXPECTED);
      return new Promise((resolve) => (answer = resolve));
    },
    { row: { name: "Ada", mark: { kind: "person", handle: "ada", avatarUrl: null } } },
  );
  closeProfileChangeSeal();
  answer({ kind: "offline" });
  await signing;
  await profileChangeRowsSettledForTests();
}

beforeEach(() => {
  asked.length = 0;
  tokenStore.save({ accessToken: "access-a", refreshToken: "refresh-a", accountId: "acct-a" });
});

afterEach(() => {
  resetProfileChangeForTests();
  resetCarriedSnackbarForTests();
  resetDidntSignSyncForTests();
  server.resetHandlers();
  tokenStore.clear();
});

describe("DidntSignSync's fate read for the profile change", () => {
  it("mounted: the closed change asks once, and an unanswered approval reads no word back", async () => {
    renderWithProviders(<DidntSignSync />);
    await closedOffline();
    expect(asked).toEqual(["w-1"]);
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("noWordBack");
  });

  it("unmounted: nothing is asked, the plain row stands", async () => {
    const { unmount } = renderWithProviders(<DidntSignSync />);
    unmount();
    await closedOffline();
    expect(asked).toEqual([]);
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("failed");
  });
});
