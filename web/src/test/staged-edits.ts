// Staged edits as the server lists them: a canonical proposal that decodes,
// so a test can say whose edit of which node a write is, and the reads that
// serve it (`stagedWrite(id)`, `me.stagedWrites`).

import { HttpResponse } from "msw/http";

import type { StagedWriteState } from "@/__generated__/graphql";
import { toBase64 } from "@/lib/crypto/bytes";
import { Proposal, StructuralBody } from "@/lib/crypto/handshake";
import { ActId, NodeId } from "@/lib/crypto/identifiers";
import { encodeProposal } from "@/lib/crypto/wire";
import { gqlLink } from "./gql-link";

const AUTHOR = "c0ffee00".repeat(5);

/** One edit of the content its author minted at `of`: chained behind that chain's head. */
export function stagedEdit({
  id,
  state,
  seq,
  of = 2,
  family = "publish",
}: {
  id: string;
  state: StagedWriteState;
  seq: number;
  of?: number;
  family?: "publish" | "review";
}) {
  const first = new ActId(AUTHOR, BigInt(of), family);
  const body = new StructuralBody({
    author: AUTHOR,
    seq: BigInt(seq),
    family,
    middle: family === "review" ? NodeId.parse(`mint:act:${AUTHOR}:1:publish`) : null,
    target: NodeId.parse(`mint:${first.toString()}`),
    pD: 0,
    pI: 1,
    settlementRef: null,
    license: null,
    assertedParents: [first],
  });
  return {
    __typename: "StagedWrite",
    id,
    state,
    carried: false,
    family: family === "publish" ? "PUBLISH" : "REVIEW",
    canonicalProposal: toBase64(encodeProposal(new Proposal(body, new Uint8Array(), []))),
    verifiedAct: null,
    record: null,
  };
}

/** The viewer's staged writes, newest first, on one page. */
export function viewerStagedWrites(writes: readonly ReturnType<typeof stagedEdit>[] = []) {
  return gqlLink.query("ViewerStagedWritesPage", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "u1",
          stagedWrites: {
            __typename: "StagedWriteConnection",
            edges: writes.map((node) => ({ __typename: "StagedWriteEdge", node })),
            pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
          },
        },
      },
    }),
  );
}

/** What the server says of each staged write asked about, by its own id. */
export function fateById(states: Readonly<Record<string, StagedWriteState>>) {
  return gqlLink.query("StagedWrite", ({ variables }) => {
    const id = variables.id as string;
    const state = states[id];
    if (state === undefined) return HttpResponse.error();
    return HttpResponse.json({ data: { stagedWrite: stagedEdit({ id, state, seq: 4 }) } });
  });
}

/** What the server says of every staged write asked about by id. */
export function stagedWriteState(state: StagedWriteState) {
  return gqlLink.query("StagedWrite", ({ variables }) =>
    HttpResponse.json({ data: { stagedWrite: stagedEdit({ id: variables.id as string, state, seq: 4 }) } }),
  );
}

/**
 * The graph-id reads where the nodes `gone` names never landed: neither content
 * nor a person answers for them (api-spec.md, `nodes(ids)`: null for an id
 * nothing resolves). Asked again on every read, so it may change between two.
 */
export function graphIdsWithout(gone: () => readonly string[]) {
  return [
    gqlLink.query("ContentGraphIds", ({ variables }) =>
      HttpResponse.json({
        data: {
          nodes: (variables.ids as string[]).map((id) =>
            gone().includes(id) ? null : { __typename: "Post", id, graphId: `mint:test:${id}` },
          ),
        },
      }),
    ),
    gqlLink.query("UserGraphId", () => HttpResponse.json({ data: { user: null } })),
  ];
}

/** The citation picker's one candidate, a post or a comment by carol. */
export function citable(id: string, kind: "Post" | "Comment" = "Post") {
  return gqlLink.query("ReferenceCandidates", () =>
    HttpResponse.json({
      data: {
        referenceCandidates: [
          {
            __typename: "ReferenceCandidate",
            targetId: id,
            target: {
              __typename: kind,
              id,
              ...(kind === "Post"
                ? { title: { __typename: "ModeratedText", value: "On folding" }, attachmentsStatus: "NORMAL", attachments: [] }
                : { post: { __typename: "Post", id: "p-over" } }),
              content: { __typename: "ModeratedText", value: "body" },
              author: { __typename: "User", handle: "carol" },
              createdAt: "2026-10-25T10:00:00Z",
            },
          },
        ],
      },
    }),
  );
}
