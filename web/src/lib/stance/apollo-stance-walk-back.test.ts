// A walk-back asked for again after an earlier one that did not answer, against
// a server that keeps the standing rule (`@/test/stance-host`): what the server
// counts of the earlier one stands in the total the dialog states and carries
// every write staged after it, so it is finished, never dropped. Each test says
// what was pre-signed and approved, and where the opinion ends.

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { describe, expect, it } from "vitest";

import type { AuthGuard } from "@/lib/session/guard";
import { startMswServer } from "@/test/msw";
import { createStanceHost } from "@/test/stance-host";
import { createApolloStanceData } from "./apollo-stance-data";
import type { StancePair } from "./model";
import type { StanceTarget } from "./stance-data";

const server = startMswServer();

const POST: StanceTarget = { id: "post-1", kind: "post" };
const POST_GRAPH_ID = "mint:act:b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0:3:publish";
const ZERO: StancePair = { pDirected: 0, pInterest: 0 };
const PICK: StancePair = { pDirected: 0.2, pInterest: 0.1 };
/** Raw (1.5, 0.6): a walk-back of (-1, -0.6) and (-0.5, 0). */
const ORDERED: readonly StancePair[] = [
  { pDirected: 1, pInterest: 0.4 },
  { pDirected: 0.5, pInterest: 0.2 },
];

const guard: AuthGuard = { run: (block) => block(), prime: async () => {}, refresh: async () => false };

function start(ordered: readonly StancePair[] = ORDERED) {
  const host = createStanceHost(POST_GRAPH_ID, ordered);
  server.use(...host.handlers);
  const data = createApolloStanceData({
    client: new ApolloClient({ cache: new InMemoryCache(), link: new HttpLink({ uri: "http://localhost/graphql" }) }),
    guard,
    signer: host.signer,
    store: { clearHandshake: host.clearHandshake },
    accounts: { activeAccountId: () => "acct-a", subscribe: () => () => {} },
  });
  return { host, data };
}

describe("a walk-back stated over an earlier one the server counts", () => {
  it("finishes_the_counted_write_and_signs_only_the_rest", async () => {
    const { host, data } = start();
    host.faults.set("s-1", "approvalLost").set("s-2", "submitLost");
    expect((await data.sever(POST, host.bundle())).kind).toBe("failed");
    host.faults.clear();

    // The standing the dialog states now has the first write in it.
    const shown = host.bundle();
    expect(shown.rawSum).toEqual({ pDirected: 0.5, pInterest: 0 });
    expect((await data.sever(POST, shown)).kind).toBe("success");

    expect(host.log.retired).toEqual(["s-2"]);
    expect(host.log.walkBacks).toEqual([["s-1", "s-2"], ["s-3"]]);
    expect(host.log.preSigned).toEqual(["s-1", "s-3"]);
    expect(host.log.approved).toEqual(["s-1", "s-3"]);
    expect(host.settle()).toEqual(ZERO);
  });

  it("finishes_it_after_a_pick_in_between_too", async () => {
    const { host, data } = start();
    host.faults.set("s-1", "approvalLost").set("s-2", "submitLost");
    await data.sever(POST, host.bundle());
    host.faults.clear();
    expect((await data.commit(POST, PICK)).kind).toBe("success");

    const shown = host.bundle();
    expect(shown.rawSum).toEqual({ pDirected: 0.7, pInterest: 0.1 });
    expect((await data.sever(POST, shown)).kind).toBe("success");

    expect(host.log.walkBacks).toEqual([["s-1", "s-2"], ["s-3"]]);
    expect(host.log.approved).toEqual(["p-1", "s-1", "s-3"]);
    expect(host.settle()).toEqual(ZERO);
  });

  it("finishes_every_write_of_one_pre_signed_whole", async () => {
    const { host, data } = start();
    host.faults.set("s-1", "approvalLost").set("s-2", "approvalLost");
    await data.sever(POST, host.bundle());
    host.faults.clear();
    await data.commit(POST, PICK);

    expect(host.bundle().rawSum).toEqual(PICK);
    expect((await data.sever(POST, host.bundle())).kind).toBe("success");

    expect(host.log.retired).toEqual([]);
    expect(host.log.approved).toEqual(["p-1", "s-1", "s-2", "s-3"]);
    expect(host.settle()).toEqual(ZERO);
  });

  it("retires_and_replaces_one_never_pre_signed", async () => {
    const { host, data } = start();
    host.faults.set("s-1", "submitLost").set("s-2", "submitLost");
    await data.sever(POST, host.bundle());
    host.faults.clear();
    await data.commit(POST, PICK);

    const shown = host.bundle();
    expect(shown.rawSum).toEqual({ pDirected: 1.7, pInterest: 0.7 });
    expect((await data.sever(POST, shown)).kind).toBe("success");

    expect(host.log.retired).toEqual(["s-1", "s-2"]);
    expect(host.log.approved).toEqual(["p-1", "s-3", "s-4"]);
    expect(host.settle()).toEqual(ZERO);
  });

  it("prepares_nothing_while_the_counted_write_has_no_material_here", async () => {
    const { host, data } = start();
    host.faults.set("s-1", "approvalLost").set("s-2", "submitLost");
    await data.sever(POST, host.bundle());
    host.faults.clear();
    host.loseMaterial("s-1");

    expect((await data.sever(POST, host.bundle())).kind).not.toBe("success");
    expect((await data.sever(POST, host.bundle())).kind).not.toBe("success");

    expect(host.log.walkBacks).toEqual([["s-1", "s-2"]]);
    expect(host.log.approved).toEqual([]);
    expect(host.settle()).toEqual({ pDirected: 1.5, pInterest: 0.6 });
  });

  it("prepares_nothing_while_its_approval_does_not_go_through_and_finishes_it_later", async () => {
    const { host, data } = start();
    host.faults.set("s-1", "approvalLost").set("s-2", "submitLost");
    await data.sever(POST, host.bundle());

    const shown = host.bundle();
    expect((await data.sever(POST, shown)).kind).toBe("failed");
    expect(host.log.walkBacks).toHaveLength(1);
    expect(host.log.approved).toEqual([]);

    host.faults.clear();
    expect((await data.sever(POST, shown)).kind).toBe("success");
    expect(host.log.approved).toEqual(["s-1", "s-3"]);
    expect(host.settle()).toEqual(ZERO);
  });

  it("prepares_nothing_while_its_approval_is_unconfirmed", async () => {
    const { host, data } = start();
    host.faults.set("s-1", "approvalUnconfirmed").set("s-2", "submitLost");
    await data.sever(POST, host.bundle());
    host.faults.clear();

    expect((await data.sever(POST, host.bundle())).kind).toBe("failed");
    expect(host.log.walkBacks).toHaveLength(1);
    expect(host.log.approved).toEqual([]);
  });
});

describe("a walk-back stated over a standing that is gone", () => {
  it("approves_and_stages_nothing_while_the_total_stated_is_not_the_servers", async () => {
    const { host, data } = start();
    const before = host.bundle();
    host.faults.set("s-1", "approvalLost").set("s-2", "submitLost");
    await data.sever(POST, before);
    host.faults.clear();
    await data.commit(POST, PICK);

    expect((await data.sever(POST, before)).kind).toBe("failed");
    expect((await data.sever(POST, before)).kind).toBe("failed");
    expect(host.log.walkBacks).toHaveLength(1);
    expect(host.log.approved).toEqual(["p-1"]);

    expect((await data.sever(POST, host.bundle())).kind).toBe("success");
    expect(host.settle()).toEqual(ZERO);
  });

  it("stages_no_batch_after_one_the_device_refused_until_the_total_is_the_servers", async () => {
    const { host, data } = start();
    const before = host.bundle();
    await data.commit(POST, PICK);

    for (let press = 0; press < 3; press += 1) expect((await data.sever(POST, before)).kind).toBe("failed");
    expect(host.log.walkBacks).toHaveLength(1);
    expect(host.log.preSigned).toEqual(["p-1"]);

    expect((await data.sever(POST, host.bundle())).kind).toBe("success");
    expect(host.log.walkBacks).toHaveLength(2);
    expect(host.settle()).toEqual(ZERO);
  });
});

describe("an unmoved walk-back's Retry", () => {
  it("SigningAfterClose_md_27_finishes_its_own_batch_though_the_server_already_counts_it", async () => {
    const { host, data } = start();
    const shown = host.bundle();
    host.faults.set("s-1", "approvalLost").set("s-2", "approvalLost");
    expect((await data.sever(POST, shown)).kind).toBe("failed");
    expect(host.bundle().rawSum).toEqual(ZERO);
    host.faults.clear();

    expect((await data.sever(POST, shown)).kind).toBe("success");
    expect(host.log.walkBacks).toHaveLength(1);
    expect(host.log.approved).toEqual(["s-1", "s-2"]);
    expect(host.settle()).toEqual(ZERO);
  });
});
