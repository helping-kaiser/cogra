// @vitest-environment node
//
// THE SIGNER'S OWN READS, FROM A TAB THAT HOLDS NO TOKEN. `write-signer.ts`
// asks after a staged write in two places, both through `fetchStagedWrite`: as
// it takes an earlier signing up again, and while it waits for the host's
// seal. A null there says the write is gone and spends the device's material
// for it. The server answers a visitor null, so what the gate refuses to send
// has to reach the signer as no answer: nothing signed, the material kept.
//
// Driven through the signer's public surface, over the real chain and guard.

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { ApolloClient, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import type { StagedWriteView } from "@/lib/api/writes-api";
import { authorizedLink } from "@/lib/apollo-link";
import { toBase64 } from "@/lib/crypto/bytes";
import { Proposal, StructuralBody } from "@/lib/crypto/handshake";
import { ActId, AddrId } from "@/lib/crypto/identifiers";
import { encodeProposal } from "@/lib/crypto/wire";
import { createIdentityStore, type IdentityStore } from "@/lib/identity/store";
import { createCarriedExpectationStore } from "@/lib/signing/carried";
import { expectation, REGISTRATION_EXEMPTION } from "@/lib/signing/intent";
import { createWriteSigner } from "@/lib/signing/write-signer";
import { gqlLink, startMswServer } from "@/test/msw";
import { createGuard, type AuthGuard, type SessionGate } from "./guard";
import type { TokenStore } from "./token-store";

const ID = "w-1";
const SEED = Uint8Array.from({ length: 32 }, (_, at) => at + 1);

const ME = {
  __typename: "User",
  id: "acct-1",
  handle: "ada",
  displayName: { __typename: "ModeratedText", value: "Ada" },
  accountState: "MEMBER",
  hasReciprocated: true,
  vouchBackDismissed: false,
  invitedBy: null,
};

/** What left for the server, beside the reads this file answers. */
let sent: string[] = [];
let actorPubkey = "";
const server = startMswServer();

/** `acct-1`'s session, its access token in hand or not; its refresh gets no answer. */
function session() {
  let token: string | null = "access-1";
  const store: TokenStore = {
    refreshToken: () => "refresh-1",
    accessToken: () => token,
    accessReceivedAt: () => 0,
    activeAccountId: () => "acct-1",
    hasSession: () => true,
    save: () => {},
    clear: () => {},
    dropEndedSession: () => {},
    hearSwitch: () => {},
    subscribe: () => () => {},
  };
  return { store, dropToken: () => void (token = null) };
}

async function signerOver(store: TokenStore, identity: IdentityStore, sleep: () => Promise<void>) {
  let guard: (AuthGuard & SessionGate) | null = null;
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    link: authorizedLink(store, "http://localhost/graphql", (...asked) => guard!.ready(...asked)),
  });
  guard = createGuard(store, { refresh: async () => false });
  return createWriteSigner({
    client,
    guard,
    store: identity,
    carried: createCarriedExpectationStore({ activeAccountId: () => "acct-1" }),
    sleep,
  });
}

describe("the signer's reads from a tab that holds no token", () => {
  let identity: IdentityStore;
  let staged: StagedWriteView;

  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    identity = createIdentityStore({ activeAccountId: () => "acct-1" });
    const key = await identity.saveActor(SEED.slice(), true);
    actorPubkey = toBase64(key.publicKeyBytes());
    const proposal = new Proposal(
      new StructuralBody({
        author: await key.address(),
        seq: 1n,
        family: "registration",
        middle: null,
        target: new AddrId("bb".repeat(20)),
        pD: 1,
        pI: 0,
        settlementRef: null,
        license: null,
        assertedParents: [],
      }),
      new Uint8Array(),
      [new ActId("cc".repeat(20), 3n, "opinion")],
    );
    // The first press left its material behind, its approval not yet sent.
    await identity.saveHandshake(ID, await key.preSign(proposal));
    staged = {
      id: ID,
      state: "SEALING",
      family: "REGISTRATION",
      canonicalProposal: toBase64(encodeProposal(proposal)),
      verifiedAct: null,
    };
    sent = [];
    server.use(
      gqlLink.operation(({ operationName }) => {
        sent.push(operationName ?? "");
        if (operationName === "Me") {
          return HttpResponse.json({ data: { me: { ...ME, actorPubkey } } });
        }
        // What the server answers a visitor.
        return HttpResponse.json({ data: { stagedWrite: null } });
      }),
    );
  });

  it("asked again: no answer, not a write that is gone, and its material stays", async () => {
    const { store, dropToken } = session();
    dropToken();
    const signer = await signerOver(store, identity, async () => {});
    const results = await signer.signAgain!([ID], expectation([]));
    expect(results.map((result) => result.kind)).toEqual(["failed"]);
    expect(await identity.handshake(ID)).not.toBeNull();
    expect(sent).toEqual([]);
  });

  it("waiting for the seal: no answer, and its material stays", async () => {
    const { store, dropToken } = session();
    const signer = await signerOver(store, identity, async () => dropToken());
    const result = await signer.signStaged(staged, REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("failed");
    // The reader's line follows the cause: no answer came, none was refused.
    expect(result.kind === "failed" && (result.cause as Error).name).toBe("AbortError");
    expect(await identity.handshake(ID)).not.toBeNull();
    expect(sent).toEqual(["Me"]);
  });
});
