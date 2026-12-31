// A server's staged tags and citations as a seal's press reads and prepares
// them, with proposals that decode: two writes of one act are told apart by
// their sequence value alone. And a browser's Web Locks, which jsdom has not.

import { HttpResponse } from "msw/http";
import { onTestFinished } from "vitest";

import type { StagedWriteState } from "@/__generated__/graphql";
import { success } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { toBase64 } from "@/lib/crypto/bytes";
import { Proposal, StructuralBody } from "@/lib/crypto/handshake";
import { NodeId, type Family } from "@/lib/crypto/identifiers";
import { encodeProposal } from "@/lib/crypto/wire";
import type { WriteResult } from "@/lib/signing/write-signer";

import { gqlLink } from "./gql-link";

type Write = StagedWriteView & { readonly act: string };

/** One act's proposal: `act` names what it reaches, `pD` one of its values. */
export function proposalOf(act: string, seq: number, family: Family, pD = 0.1): string {
  return toBase64(
    encodeProposal(
      new Proposal(
        new StructuralBody({
          author: "me-addr",
          seq: BigInt(seq),
          family,
          middle: null,
          target: NodeId.parse(`name:${act}`),
          pD,
          pI: 1,
          settlementRef: null,
          license: null,
          assertedParents: [],
        }),
        new Uint8Array(0),
        [],
      ),
    ),
  );
}

export class StagedActs {
  readonly writes: Write[] = [];
  /** Each act prepared by itself, in order. */
  readonly prepared: string[] = [];
  /** Acts whose approval gets no answer, before it left. */
  lost: ReadonlySet<string> = new Set();
  /** Ids the server knows no more. */
  readonly gone = new Set<string>();
  /** While set, a prepare by itself answers so. */
  refusal: { code: string; message: string; field: null } | null = null;
  /** While false, the list of the account's writes gets no answer. */
  lists = true;

  stage(id: string, act: string, state: StagedWriteState = "AWAITING_PRE_SIGN"): Write {
    const family: Family = act === "post" ? "publish" : act.startsWith("tag") ? "tag" : "reference";
    const write: Write = {
      id,
      act,
      state,
      family: family === "tag" ? "TAG" : family === "publish" ? "PUBLISH" : "REFERENCE",
      canonicalProposal: proposalOf(act, this.writes.length + 1, family),
      verifiedAct: null,
    };
    this.writes.push(write);
    return write;
  }

  /** Stages `act` by itself, as `prepareTag` and `prepareReference` do. */
  prepare(act: string): Write {
    this.prepared.push(act);
    return this.stage(`${act}-afresh-${this.prepared.filter((other) => other === act).length}`, act);
  }

  of(id: string): Write | undefined {
    return this.gone.has(id) ? undefined : this.writes.find((write) => write.id === id);
  }

  set(state: StagedWriteState, ...ids: string[]) {
    for (const id of ids) this.of(id)!.state = state;
  }

  /** The writes of `act` that are out. */
  out(act: string): string[] {
    return this.writes.filter((write) => write.act === act && write.state === "RELAYING").map(({ id }) => id);
  }

  readonly read = async (id: string) => success<StagedWriteView | null>(this.of(id) ?? null);

  /** The signer's answer for one write, taken by the server unless its approval is lost. */
  readonly sign = (id: string): WriteResult => {
    const write = this.of(id);
    const refused = (code: "NOT_FOUND" | "STAGED_WRITE_EXPIRED"): WriteResult => ({
      kind: "refused",
      id,
      errors: [{ code, message: "no", field: null }],
    });
    if (write === undefined) return refused("NOT_FOUND");
    if (write.state === "EXPIRED") return refused("STAGED_WRITE_EXPIRED");
    if (write.state !== "RELAYING" && write.state !== "LANDED") {
      if (this.lost.has(write.act)) {
        return { kind: "failed", id, cause: new TypeError("Failed to fetch"), approvalNeverLeft: true };
      }
      write.state = "RELAYING";
    }
    return { kind: "done", id, state: write.state };
  };

  /** The API's side of it. */
  handlers() {
    const node = ({ id, state, family, canonicalProposal }: Write) => ({
      __typename: "StagedWrite" as const,
      id,
      state,
      carried: false,
      family,
      canonicalProposal,
      verifiedAct: null,
      record: null,
      withdrawnAt: null,
    });
    const payload = (act: string) => {
      const errors = this.refusal === null ? [] : [{ __typename: "UserError", ...this.refusal }];
      const write = errors.length > 0 ? null : this.prepare(act);
      return {
        writes: write === null ? null : [
          {
            __typename: "PreparedWrite",
            id: write.id,
            family: write.family,
            canonicalProposal: write.canonicalProposal,
            gcAfterEpochs: 3,
          },
        ],
        userErrors: errors,
      };
    };
    return [
      gqlLink.query("StagedWrite", ({ variables }) => {
        const write = this.of(String(variables.id));
        return HttpResponse.json({ data: { stagedWrite: write === undefined ? null : node(write) } });
      }),
      gqlLink.query("ViewerStagedWritesPage", () =>
        this.lists
          ? HttpResponse.json({
              data: {
                me: {
                  __typename: "User",
                  id: "acct-1",
                  stagedWrites: {
                    __typename: "StagedWriteConnection",
                    edges: [...this.writes].reverse().map((write) => ({ __typename: "StagedWriteEdge", node: node(write) })),
                    pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
                  },
                },
              },
            })
          : HttpResponse.error(),
      ),
      gqlLink.mutation("PrepareTag", ({ variables }) =>
        HttpResponse.json({
          data: { prepareTag: { __typename: "PreparePayload", ...payload(`tag-${variables.input.name}`) } },
        }),
      ),
      gqlLink.mutation("PrepareReference", ({ variables }) =>
        HttpResponse.json({
          data: { prepareReference: { __typename: "PreparePayload", ...payload(`cite-${variables.input.target}`) } },
        }),
      ),
    ];
  }
}

/** Web Locks for the rest of the test, as a browser grants them under `ifAvailable`; answers the names held now. */
export function webLocks(): Set<string> {
  const held = new Set<string>();
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: async (name: string, ...rest: unknown[]) => {
        const body = rest.at(-1) as (lock: { name: string } | null) => unknown;
        if (held.has(name)) return body(null);
        held.add(name);
        try {
          return await body({ name });
        } finally {
          held.delete(name);
        }
      },
      query: async () => ({ held: [], pending: [] }),
    },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, "locks");
  });
  return held;
}
