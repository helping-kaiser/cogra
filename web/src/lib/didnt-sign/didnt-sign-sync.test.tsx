// The app-wide sync lends the profile change its fate read (DidntSign.md:61):
// mounted, a closed change that ends with no answer asks the server once and
// an approval that left unanswered reads no word back; unmounted, nothing is
// asked and the change is the plain row.

import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { postRestHref } from "@/lib/compose/post-rest";
import { didntSignKindHooks, feederOf, hasRetry } from "@/lib/didnt-sign/retry";
import { readExpiredCards } from "@/lib/didnt-sign/expired-cards";
import {
  listDidntSignRows,
  markDidntSignInFlight,
  reloadDidntSignForTests,
  type DidntSignRow,
} from "@/lib/didnt-sign/rows";
import {
  closeProfileChangeSeal,
  PROFILE_EDIT_FEEDER,
  PROFILE_EDIT_KEPT_VERSION,
  profileChangeRowsSettledForTests,
  resetProfileChangeForTests,
  signProfileChange,
  type ProfileChangeOutcome,
} from "@/lib/profile/profile-change";
import { tokenStore } from "@/lib/session/token-store";
import type { Expectation } from "@/lib/signing/intent";
import { resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";
import { gqlLink, startMswServer } from "@/test/msw";
import { refreshOvertaken, refreshUnanswered } from "@/test/no-token-tab";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";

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

/** `acct-a`'s session as a fresh load finds it: stored, and no token in hand. */
function withoutToken(): void {
  tokenStore.clear();
  window.localStorage.setItem("cogra.activeAccount", "acct-a");
  window.localStorage.setItem("cogra.refreshToken", "refresh-a");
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
    renderWithProviders(<DidntSignSync />, { store: tokenStore });
    await closedOffline();
    expect(asked).toEqual(["w-1"]);
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("noWordBack");
  });

  it("unmounted: nothing is asked, the plain row stands", async () => {
    const { unmount } = renderWithProviders(<DidntSignSync />, { store: tokenStore });
    unmount();
    await closedOffline();
    expect(asked).toEqual([]);
    const [row] = await listDidntSignRows("acct-a");
    expect(row.state).toBe("failed");
  });
});

// THE GATED EDIT'S FEEDER (`profileEdit`, ProfileEditSeal.md:21; DidntSign.md
// :33): registered beside the picture's, its Retry prepares the fields as
// pressed WITH the kept picture, through the edit's own preparation.
describe("DidntSignSync registers the gated edit's feeder", () => {
  const FIELDS = { displayName: "CoGra", bio: "Curious.", websiteUrl: null };
  const row: DidntSignRow = {
    id: "row-1",
    kind: "profileChange",
    name: "Ada",
    mark: { kind: "person", handle: "ada", avatarUrl: null },
    pressedAt: Date.now(),
    state: "failed",
    retry: {
      kind: "unstaged",
      payload: {
        feeder: PROFILE_EDIT_FEEDER,
        version: PROFILE_EDIT_KEPT_VERSION,
        data: {
          profileNode: "u1",
          fields: FIELDS,
          bytes: new Uint8Array([1, 2, 3]).buffer,
          mime: "image/webp",
          uploadDigest: "bb",
          asset: { mediaId: "m-9", url: "https://media.test/m-9.webp", digest: "aa", mime: "image/webp" },
        },
      },
    },
  };

  it("mounted, the edit's row has its Retry, which prepares the fields with the picture; unmounted, none", async () => {
    const seen: Record<string, unknown>[] = [];
    server.use(
      gqlLink.mutation("PrepareProfileUpdate", ({ variables }) => {
        seen.push((variables as { input: Record<string, unknown> }).input);
        return HttpResponse.json({
          data: {
            prepareProfileUpdate: {
              __typename: "PreparePayload",
              writes: null,
              userErrors: [{ __typename: "UserError", code: "DISPLAY_NAME_RESERVED", message: "no", field: ["displayName"] }],
            },
          },
        });
      }),
    );
    const { unmount } = renderWithProviders(<DidntSignSync />, { store: tokenStore });
    expect(hasRetry(row)).toBe(true);
    const answer = await feederOf(row)!.signAfresh(row, { account: "acct-a", staged: async () => {} });
    // Refused for its input: nothing signed, the row's Retry stays (option (i)).
    expect(answer).toBe("failedAgain");
    expect(seen).toEqual([{ ...FIELDS, avatarMediaId: "m-9" }]);
    unmount();
    expect(hasRetry(row)).toBe(false);
  });

  // The feeder reads the account before it prepares; the session can still
  // change under the refresh its first request waits on.
  it.each([
    ["another account signs in", "acct-b"],
    ["the refresh gets no answer", "acct-a"],
  ])("prepares and sends nothing where %s before the request leaves", async (_, stands) => {
    const sent: string[] = [];
    server.use(
      stands === "acct-a" ? refreshUnanswered() : refreshOvertaken(tokenStore, stands),
      gqlLink.mutation("PrepareProfileUpdate", () => {
        sent.push("prepare");
        return HttpResponse.json({ data: { prepareProfileUpdate: { __typename: "PreparePayload", writes: null, userErrors: [] } } });
      }),
      gqlLink.mutation("UploadMedia", () => {
        sent.push("upload");
        return HttpResponse.json({ data: { uploadMedia: { __typename: "UploadMediaPayload", media: null, userErrors: [] } } });
      }),
    );
    withoutToken();
    renderWithProviders(<DidntSignSync />, { store: tokenStore });
    const { payload } = row.retry as Extract<DidntSignRow["retry"], { kind: "unstaged" }>;
    const notUp: DidntSignRow = {
      ...row,
      retry: { kind: "unstaged", payload: { ...payload, data: { ...(payload.data as object), asset: null } } },
    };
    for (const asked of [row, notUp]) {
      withoutToken();
      expect(await feederOf(asked)!.signAfresh(asked, { account: "acct-a", staged: async () => {} })).toBe("failedAgain");
    }
    expect(tokenStore.activeAccountId()).toBe(stands);
    expect(sent).toEqual([]);
  });

  // The signer reads the tab's session anew, so what was prepared as one
  // account would be signed with the other's key.
  it("signs nothing where another account signs in between the prepare and the signature", async () => {
    server.use(
      refreshOvertaken(tokenStore, "acct-b"),
      gqlLink.mutation("PrepareProfileUpdate", () =>
        HttpResponse.json({
          data: {
            prepareProfileUpdate: {
              __typename: "PreparePayload",
              writes: [
                { __typename: "PreparedWrite", id: "w-1", family: "REGISTRATION", canonicalProposal: "AA==", gcAfterEpochs: 1200 },
              ],
              userErrors: [],
            },
          },
        }),
      ),
    );
    const writeSigner = fakeWriteSigner();
    renderWithProviders(<DidntSignSync />, { store: tokenStore, writeSigner });
    const staged = vi.fn(async () => withoutToken());
    await feederOf(row)!.signAfresh(row, { account: "acct-a", staged });
    expect(staged).toHaveBeenCalledTimes(1);
    expect(tokenStore.activeAccountId()).toBe("acct-b");
    expect(writeSigner.sign).not.toHaveBeenCalled();
  });
});

// The one ask of a load after an act an earlier load left in flight, from a
// tab whose refresh got no answer: a visitor's null is no word of the act.
describe("DidntSignSync registers what a part-landed post's and reply's rows do", () => {
  it("a Retry that is taken confirms in the act's own landing words, and a reply's row opens nothing", async () => {
    const { unmount } = renderWithProviders(<DidntSignSync />);
    const line = "Signed — it's in the thread now, still settling.";
    expect(didntSignKindHooks("post")).toMatchObject({ snackbar: line, opens: postRestHref });
    expect(didntSignKindHooks("comment")).toEqual({ snackbar: line });
    unmount();
    expect(didntSignKindHooks("post")).toBeUndefined();
    expect(didntSignKindHooks("comment")).toBeUndefined();
  });
});

describe("an act left in flight, asked after from a tab with no token", () => {
  it("stands as a row, and raises no card", async () => {
    await markDidntSignInFlight("acct-a", {
      kind: "post",
      name: "Tide pools",
      mark: { kind: "cover", url: null },
      pressedAt: Date.now(),
      retry: { kind: "staged", writeIds: ["w-1"], expectation: EXPECTED },
    });
    reloadDidntSignForTests();
    withoutToken();
    server.use(
      refreshUnanswered(),
      gqlLink.query("StagedWrite", () => HttpResponse.json({ data: { stagedWrite: null } })),
    );
    renderWithProviders(<DidntSignSync />, { store: tokenStore });
    await vi.waitFor(async () => expect(await listDidntSignRows("acct-a")).toHaveLength(1));
    expect(await readExpiredCards("acct-a")).toEqual([]);
  });
});
