// @vitest-environment node

// W-HUSK-COMPARE-ATTACHED on the pads: every pad asks "key here?" through its
// stance data, and every stance data answers with the signer's `hasKey` — the
// feed's and profile's pads (`createApolloStanceData`, PadKeyAbsent.md), the
// approval pad and the ask link's pad (`createApprovalStanceData`,
// `createAskStanceData`; ApprovePad / VouchAskPad), and the kept-picks review
// (KeptPicksReview.md:39, which reads the app's stance data). Driven here with
// the REAL write signer over a real slot: a slot key the account has not
// attached reads as not here on each.

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import { ActorKey } from "@/lib/crypto/actor-key";
import { randomBytes, toBase64 } from "@/lib/crypto/bytes";
import { createIdentityStore } from "@/lib/identity/store";
import { createApprovalStanceData, createAskStanceData } from "@/lib/invites/approval-stance-data";
import type { AuthGuard } from "@/lib/session/guard";
import { createCarriedExpectationStore } from "@/lib/signing/carried";
import { createWriteSigner, type WriteSigner } from "@/lib/signing/write-signer";
import type { ApplicationView } from "@/lib/api/invites-api";
import { gqlLink, startMswServer } from "@/test/msw";
import { createApolloStanceData } from "./apollo-stance-data";
import type { StanceData } from "./stance-data";

const server = startMswServer();

const passthroughGuard: AuthGuard = { run: (block) => block(), prime: async () => {}, refresh: async () => false };

function client() {
  return new ApolloClient({ cache: new InMemoryCache(), link: new HttpLink({ uri: "http://localhost/graphql" }) });
}

/** The account, answering with the key it has attached. */
function meAnswering(actorPubkey: string | null) {
  return gqlLink.query("Me", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "acct-1",
          handle: "ada",
          displayName: { __typename: "ModeratedText", value: null },
          actorPubkey,
          accountState: "MEMBER",
          hasReciprocated: true,
          vouchBackDismissed: false,
          invitedBy: null,
        },
      },
    }),
  );
}

describe("every pad's key-here answer compares the slot's key with the attached one", () => {
  let signer: WriteSigner;
  let slotKey: string;

  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    const store = createIdentityStore({ activeAccountId: () => "acct-1" });
    slotKey = toBase64((await store.saveActor(randomBytes(32), true)).publicKeyBytes());
    signer = createWriteSigner({
      client: client(),
      guard: passthroughGuard,
      store,
      carried: createCarriedExpectationStore({ activeAccountId: () => "acct-1" }),
      sleep: () => Promise.resolve(),
    });
  });

  const pads: [string, () => StanceData][] = [
    ["the feed's and profile's pads (and the kept-picks review)", () =>
      createApolloStanceData({ client: client(), guard: passthroughGuard, signer })],
    ["the approval pad", () =>
      createApprovalStanceData(
        { client: client(), guard: passthroughGuard, signer, base: { keyBackedUp: async () => true } },
        { id: "app-1" } as ApplicationView,
      )],
    ["the ask link's pad", () =>
      createAskStanceData(
        { client: client(), guard: passthroughGuard, signer, base: { keyBackedUp: async () => true } },
        "ask-link",
      )],
  ];

  it.each(pads)("%s: a slot key the account has not attached is not here", async (_, data) => {
    const other = await ActorKey.generate();
    server.use(meAnswering(toBase64(other.publicKeyBytes())));
    expect(await data().keyOnDevice()).toBe(false);
  });

  it.each(pads)("%s: the attached key is here", async (_, data) => {
    server.use(meAnswering(slotKey));
    expect(await data().keyOnDevice()).toBe(true);
  });
});
