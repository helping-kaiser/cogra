// The reader's held topics (api-spec.md `User.heldTopics`): the pages Your
// tags draws, and the count Explore's door prints.

import type { ApolloClient } from "@apollo/client";

import { HeldTopicsCountDocument, HeldTopicsDocument } from "@/__generated__/graphql";
import { success, viewerField, type Outcome } from "./outcome";

/** One row of Your topics: the topic, the pair the reader signed, and whether an act is in flight. */
export type HeldTopic = {
  readonly id: string;
  /** The topic's name; null when moderation redacted it. */
  readonly name: string | null;
  readonly pDirected: number;
  readonly pInterest: number;
  readonly pending: boolean;
};

export type HeldTopicsPage = {
  readonly items: readonly HeldTopic[];
  readonly endCursor: string | null;
  readonly hasNextPage: boolean;
};

/**
 * One page of Your topics (YourTopics.md; api-spec.md `User.heldTopics`):
 * every held topic — the ones held against included — strongest first by
 * association, as served. Pending acts ride in (`includePending`), so a topic
 * taken up a moment ago stands with its settling mark.
 */
export async function fetchHeldTopicsPage(
  client: ApolloClient,
  after: string | null,
): Promise<Outcome<HeldTopicsPage>> {
  const read = await viewerField(
    () =>
      client.query({
        query: HeldTopicsDocument,
        variables: { after, includePending: true },
        fetchPolicy: "network-only",
      }),
    (data) => data.me?.heldTopics ?? null,
  );
  if (read.kind !== "success") return read;
  return success({
    items: read.value.edges.map((edge) => ({
      id: edge.node.id,
      name: edge.node.name.status === "REDACTED" ? null : (edge.node.name.value ?? null),
      pDirected: edge.pDirected,
      pInterest: edge.pInterest,
      pending: edge.pending,
    })),
    endCursor: read.value.pageInfo.endCursor ?? null,
    hasNextPage: read.value.pageInfo.hasNextPage,
  });
}

/**
 * Explore's door's count (Explore.md:41): the length of the list the door
 * opens — the same read, pending included, asked for its total alone.
 */
export async function fetchHeldTopicsCount(client: ApolloClient): Promise<Outcome<number>> {
  const read = await viewerField(
    () =>
      client.query({
        query: HeldTopicsCountDocument,
        variables: { includePending: true },
        fetchPolicy: "network-only",
      }),
    (data) => data.me?.heldTopics ?? null,
  );
  if (read.kind !== "success") return read;
  // A count the server cannot state is not one a line can print.
  return success(read.value.totalCount ?? 0);
}
