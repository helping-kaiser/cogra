// The walk-back's dialog over the real stance seam and a server that keeps the
// standing rule (`@/test/stance-host`): what a Retry signs once the opinion
// moved from another surface showing the same target.

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { success } from "@/lib/api/outcome";
import type { AuthGuard } from "@/lib/session/guard";
import { createTokenStore } from "@/lib/session/token-store";
import { createApolloStanceData } from "@/lib/stance/apollo-stance-data";
import { writeStanceTaught } from "@/lib/stance/stance-coach";
import type { StanceData } from "@/lib/stance/stance-data";
import { createStubStanceData } from "@/lib/stance/stub-stance-data";
import { startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { createStanceHost } from "@/test/stance-host";
import { StanceControl } from "./stance-control";

const server = startMswServer();

const PREFIX = "stance-post-1";
const POST = { id: "post-1", kind: "post" } as const;
const POST_GRAPH_ID = "mint:act:b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0:3:publish";
const PICK = { pDirected: 0.2, pInterest: 0.1 };

const guard: AuthGuard = { run: (block) => block(), prime: async () => {}, refresh: async () => false };

beforeEach(() => {
  window.localStorage.clear();
  writeStanceTaught();
});

/** The dialog, open over raw +1.50 / +0.60. */
async function openedDialog() {
  const host = createStanceHost(POST_GRAPH_ID, [
    { pDirected: 1, pInterest: 0.4 },
    { pDirected: 0.5, pInterest: 0.2 },
  ]);
  server.use(...host.handlers);
  const seam = createApolloStanceData({
    client: new ApolloClient({ cache: new InMemoryCache(), link: new HttpLink({ uri: "http://localhost/graphql" }) }),
    guard,
    signer: host.signer,
    store: { clearHandshake: host.clearHandshake },
    accounts: { activeAccountId: () => "u1", subscribe: () => () => {} },
  });
  const sever = vi.fn<StanceData["sever"]>((...args) => seam.sever(...args));
  const data: StanceData = {
    ...createStubStanceData(),
    bundle: async () => success(host.bundle()),
    sever,
  };
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" });
  renderWithProviders(<StanceControl target={{ ...POST, label: "this post" }} testIdPrefix={PREFIX} />, {
    store,
    stanceData: data,
  });
  const control = await screen.findByTestId(PREFIX);
  await waitFor(() => expect(control).toHaveAccessibleName(/\+1\.00/));
  fireEvent.pointerDown(control, { pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerUp(control, { pointerId: 1 });
  fireEvent.click(control);
  fireEvent.click(await screen.findByTestId(`${PREFIX}-sever`));
  expect(screen.getByTestId("severance-raw")).toHaveTextContent("+1.50 / +0.60");

  let asked = 0;
  /** One press that asks the seam, until its fault stands on the dialog. */
  const pressToAFault = async () => {
    asked += 1;
    fireEvent.click(screen.getByTestId("severance-proceed"));
    await waitFor(() => expect(sever).toHaveBeenCalledTimes(asked));
    await sever.mock.results[asked - 1].value;
    await waitFor(() => expect(screen.getByTestId("severance-proceed")).toHaveTextContent("Retry"));
  };
  return { host, seam, sever, pressToAFault };
}

describe("a walk-back's Retry on its dialog", () => {
  it("SeveranceConfirm_md_17_restates_the_opinion_another_surface_moved_and_stages_no_third_batch", async () => {
    const { host, seam, sever, pressToAFault } = await openedDialog();
    host.faults.set("s-1", "submitLost").set("s-2", "submitLost");
    await pressToAFault();
    host.faults.clear();
    expect((await seam.commit(POST, PICK)).kind).toBe("success");

    // The first Retry still asks over the old total: nothing of it is signed.
    await pressToAFault();
    expect(host.log.preSigned).toEqual(["p-1"]);

    // The second states what stands now, and signs nothing.
    fireEvent.click(screen.getByTestId("severance-proceed"));
    await waitFor(() => expect(screen.getByTestId("severance-raw")).toHaveTextContent("+1.70 / +0.70"));
    expect(sever).toHaveBeenCalledTimes(2);
    expect(host.log.walkBacks.length).toBeLessThanOrEqual(2);
    expect(host.log.preSigned).toEqual(["p-1"]);

    // The press on that statement signs it.
    fireEvent.click(screen.getByTestId("severance-proceed"));
    await waitFor(() => expect(screen.queryByTestId("severance-proceed")).toBeNull());
    expect(host.settle()).toEqual({ pDirected: 0, pInterest: 0 });
  });

  it("SeveranceConfirm_md_33_an_unmoved_one_the_server_already_counts_is_finished_at_the_first_retry", async () => {
    const { host, sever, pressToAFault } = await openedDialog();
    host.faults.set("s-1", "approvalLost").set("s-2", "approvalLost");
    await pressToAFault();
    host.faults.clear();

    fireEvent.click(screen.getByTestId("severance-proceed"));
    await waitFor(() => expect(screen.queryByTestId("severance-proceed")).toBeNull());
    expect(sever).toHaveBeenCalledTimes(2);
    expect(host.log.walkBacks).toHaveLength(1);
    expect(host.log.approved).toEqual(["s-1", "s-2"]);
    expect(host.settle()).toEqual({ pDirected: 0, pInterest: 0 });
  });
});
