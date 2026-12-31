// The reads that walk a connection to its last page. Each answers a WHOLE set:
// the opinions page's figure and the cited-by count are the rows listed
// (open-questions.md Q35; CitedBy.md:9), the feed's hard exclusions run on this
// device over every hidden account (feed-ranking.md §9.1), and nothing is
// staged only where every staged write was read. So a walk that stops before
// the last page answers failed, never the part it read.

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { describe, expect, it } from "vitest";

import { citingRecord, opinionGiven, opinionRecord } from "@/test/inbound";
import { gqlLink, startMswServer } from "@/test/msw";
import { fetchHiddenActors } from "./hidden-api";
import { fetchHeldOpinions, fetchProfileOpinions } from "./opinions-api";
import type { Outcome } from "./outcome";
import { fetchCitingArtifacts } from "./references-api";
import { fetchViewerStagedWrites, fetchViewerStagedWritesBackTo } from "./writes-api";

const server = startMswServer();

function client() {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: new HttpLink({ uri: "http://localhost/graphql" }),
  });
}

type Walk = {
  readonly name: string;
  readonly operation: string;
  /** How many pages the read takes before it gives up. */
  readonly pages: number;
  readonly read: (client: ApolloClient) => Promise<Outcome<readonly unknown[]>>;
  /** The page's one row, by its place in the walk. */
  readonly row: (index: number) => object;
  readonly data: (connection: object) => object;
};

const node = (field: string) => (connection: object) => ({
  node: { __typename: "Post", id: "p-1", [field]: { __typename: "RecordConnection", ...connection } },
});
const user = (field: string) => (connection: object) => ({
  user: { __typename: "User", id: "u-1", [field]: { __typename: "RecordConnection", ...connection } },
});
const viewer = (field: string, typename: string) => (connection: object) => ({
  me: { __typename: "User", id: "me", [field]: { __typename: typename, totalCount: 9_999, ...connection } },
});

const WALKS: readonly Walk[] = [
  {
    name: "the hidden accounts",
    operation: "HiddenActorsPage",
    pages: 50,
    read: fetchHiddenActors,
    row: (index) => ({
      __typename: "HiddenActorEdge",
      cursor: `c-${index}`,
      hiddenAt: "2026-10-13T12:00:00Z",
      node: {
        __typename: "User",
        id: `u-${index}`,
        handle: `h${index}`,
        displayName: { __typename: "ModeratedText", value: null, status: "NORMAL" },
        avatar: null,
      },
    }),
    data: viewer("hiddenActors", "HiddenActorConnection"),
  },
  {
    name: "a node's opinions",
    operation: "NodeOpinions",
    pages: 50,
    read: (apollo) => fetchHeldOpinions(apollo, "p-1"),
    row: (index) => ({ __typename: "RecordEdge", node: opinionRecord(`h${index}`, 0.5, 0.5) }),
    data: node("incomingRecords"),
  },
  {
    name: "the opinions a person received",
    operation: "UserOpinionsOn",
    pages: 50,
    read: (apollo) => fetchProfileOpinions(apollo, "u-1", "on"),
    row: (index) => ({ __typename: "RecordEdge", node: opinionRecord(`h${index}`, 0.5, 0.5) }),
    data: user("incomingRecords"),
  },
  {
    name: "the opinions a person gave",
    operation: "UserOpinionsBy",
    pages: 50,
    read: (apollo) => fetchProfileOpinions(apollo, "u-1", "by"),
    row: (index) => ({ __typename: "RecordEdge", node: opinionGiven(`h${index}`, 0.5, 0.5) }),
    data: user("outgoingRecords"),
  },
  {
    name: "what cites a node",
    operation: "CitingRecords",
    pages: 50,
    read: (apollo) => fetchCitingArtifacts(apollo, "p-1"),
    row: (index) => ({
      __typename: "RecordEdge",
      node: citingRecord("ada", { kind: "post", id: `p-${index}`, title: "Low tide" }, 0.5, 0.5),
    }),
    data: (connection) => ({ records: { __typename: "RecordConnection", ...connection } }),
  },
  {
    name: "the viewer's staged writes",
    operation: "ViewerStagedWritesPage",
    pages: 20,
    read: fetchViewerStagedWrites,
    row: (index) => ({
      __typename: "StagedWriteEdge",
      node: {
        __typename: "StagedWrite",
        id: `sw-${index}`,
        state: "SEALING",
        carried: false,
        family: "PUBLISH",
        canonicalProposal: "AA==",
        verifiedAct: null,
        record: null,
      },
    }),
    data: viewer("stagedWrites", "StagedWriteConnection"),
  },
];

/** Serves the walk one row a page; `more` says what stands behind page `index`. */
function serve(walk: Walk, more: (index: number) => { hasNextPage: boolean; endCursor: string | null }) {
  const asked: (string | null)[] = [];
  server.use(
    gqlLink.query(walk.operation, ({ variables }) => {
      const index = asked.length;
      asked.push((variables.after as string | null | undefined) ?? null);
      return HttpResponse.json({
        data: walk.data({ edges: [walk.row(index)], pageInfo: { __typename: "PageInfo", ...more(index) } }),
      });
    }),
  );
  return asked;
}

describe.each(WALKS)("$name", (walk) => {
  it("are read to the last page, each page after the one before", async () => {
    const asked = serve(walk, (index) =>
      index < 2 ? { hasNextPage: true, endCursor: `c${index}` } : { hasNextPage: false, endCursor: "end" },
    );
    const outcome = await walk.read(client());
    expect(outcome.kind).toBe("success");
    if (outcome.kind === "success") expect(outcome.value).toHaveLength(3);
    expect(asked).toEqual([null, "c0", "c1"]);
  });

  it("answer failed when the read gives up with pages still unread", async () => {
    const asked = serve(walk, (index) => ({ hasNextPage: true, endCursor: `c${index}` }));
    expect((await walk.read(client())).kind).toBe("failed");
    expect(asked).toHaveLength(walk.pages);
  });

  it("answer failed when a page says more follow and names no cursor to them", async () => {
    serve(walk, () => ({ hasNextPage: true, endCursor: null }));
    expect((await walk.read(client())).kind).toBe("failed");
  });
});

it("the viewer's staged writes back to one of them end at its page, and without it at the last page", async () => {
  const staged = WALKS.find((walk) => walk.operation === "ViewerStagedWritesPage")!;
  const asked = serve(staged, (index) => ({ hasNextPage: true, endCursor: `c${index}` }));
  const outcome = await fetchViewerStagedWritesBackTo(client(), "sw-1");
  expect(outcome.kind === "success" && outcome.value.map(({ id }) => id)).toEqual(["sw-0", "sw-1"]);
  expect(asked).toEqual([null, "c0"]);
  serve(staged, (index) => ({ hasNextPage: index < 2, endCursor: `c${index}` }));
  const whole = await fetchViewerStagedWritesBackTo(client(), "sw-9");
  expect(whole.kind === "success" && whole.value).toHaveLength(3);
});
