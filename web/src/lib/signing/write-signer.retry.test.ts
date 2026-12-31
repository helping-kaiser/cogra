// @vitest-environment node

// Retry after a parked signing, then Resume. Two halves: what the SIGNER does
// with two independent prepares of one gesture (the hazard a fresh-prepare
// Retry created, still live for stance picks and edit tags), and what the
// post and reply surfaces do now that Retry asks the same signing again
// (same-signing.ts). Audit-parked-acts 2026-11-25, Q1 (c), defect 5.
//
// The REAL write signer runs every leg with real crypto — pre-sign, a real
// host seal, the approve witness — against an MSW host whose prepare rules
// mirror the Rust ones, cited per rule below. The edit, stance and approval
// surfaces' Retry is still a fresh prepare followed by `signer.sign`
// (post-edit-route.tsx, comment-editor.tsx, apollo-stance-data.ts commit,
// approval-stance-data.ts commit); the post and reply surfaces ask
// `askAgain` first. The tests play those calls directly rather than
// mounting the surfaces.
//
// The proposals carry each kind's real family and shape — own mint, middle,
// chained parent, census-fixed parameters — with an EMPTY payload. The
// payload is checked by the intent step only, identically on both attempts,
// and nothing after it branches on family (write-signer.ts `signOne`), so the
// hazard does not depend on it.

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StagedWriteState } from "@/__generated__/graphql";
import type { UserError } from "@/lib/api/outcome";
import { fetchStagedWrite, type StagedWriteView } from "@/lib/api/writes-api";
import { askAgain, type SigningAttempt } from "@/lib/compose/same-signing";
import { ActorKey } from "@/lib/crypto/actor-key";
import { fromBase64, randomBytes, toBase64 } from "@/lib/crypto/bytes";
import { CryptoUnavailableError, Tags } from "@/lib/crypto/hashing";
import {
  CONTENT_EDITION,
  contentCommitment,
  DEPENDENCY_EDITION,
  dependencyCommitment,
  PreSignedProposal,
  Proposal,
  SealedAct,
  StructuralBody,
  VerifiedAct,
} from "@/lib/crypto/handshake";
import { ActId, NodeId, type Family } from "@/lib/crypto/identifiers";
import { decodePreCommitment, encodeProposal, encodeVerifiedAct } from "@/lib/crypto/wire";
import { createIdentityStore, type IdentityStore } from "@/lib/identity/store";
import type { AuthGuard } from "@/lib/session/guard";
import { eraseEverything } from "@/lib/settings/erase-everything";
import { gqlLink, startMswServer } from "@/test/msw";
import { carriedDigest, createCarriedExpectationStore } from "./carried";
import {
  expectation,
  node,
  stanceRecord,
  referenceClaim,
  tagClaim,
  type Expectation,
  type ExpectedWrite,
} from "./intent";
import { createWriteSigner, type WriteResult, type WriteSigner } from "./write-signer";

// A page opens with the browser's storage already there, and takes its start
// word from it as the signer loads (approval-marks.ts). Node has no storage,
// and the shared setup has loaded the signer by now; so one is put in place and
// the modules are loaded afresh for this file (Vitest docs, `vi.mock`: modules
// a setup file cached are cleared by `vi.resetModules` in `vi.hoisted`).
vi.hoisted(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  vi.resetModules();
});

/** The start word's entry, and the word this file's own page opened with. */
const WORD = "cogra.approvalWord";
const START_WORD = globalThis.localStorage.getItem(WORD);

const server = startMswServer();

const passthroughGuard: AuthGuard = {
  run: (block) => block(),
  prime: async () => {},
  refresh: async () => false,
};

const DEVICE_SEED = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const DEVICE_ADDRESS = await (await ActorKey.fromSeed(DEVICE_SEED)).address();

/** Someone else's post the reply answers, and this author's own post and comment the edits touch. */
const OTHER = "ab".repeat(20);
const PARENT_POST = `mint:act:${OTHER}:3:publish`;
const OWN_POST = `mint:act:${DEVICE_ADDRESS}:1:publish`;
const OWN_COMMENT = `mint:act:${DEVICE_ADDRESS}:2:review`;
const PERSON = `prof:${"bb".repeat(20)}`;
const APPLICANT = `prof:${"cd".repeat(20)}`;

// ---- the simulated host ------------------------------------------------------

type Row = {
  readonly id: string;
  readonly family: Family;
  /** The target the server's in-flight guards key on (staged_writes.target). */
  readonly target: string;
  readonly chained: boolean;
  readonly proposal: Proposal;
  state: StagedWriteState;
  verifiedAct: string | null;
  /** Whether a pre-commitment reached the server (staged_writes.pre_signed_at). */
  preSigned: boolean;
};

function refusal(code: UserError["code"], message: string) {
  return { __typename: "UserError" as const, code, message, field: null };
}

/** Counts across every host: a staged write's id is never given twice (staged_writes.id is a UUID). */
let nextStagedId = 1;

/**
 * The backend's half: staged rows, the submit/seal/approve legs, and the
 * prepare rules of each kind. Faults are injected per staged id, one shot.
 */
class Host {
  readonly rows = new Map<string, Row>();
  /** Every approval the device submitted that the host accepted, in order. */
  readonly approvals: string[] = [];
  /** Every prepare the device asked for, refused ones included. */
  prepares = 0;
  /** staged_writes seq: author-local, allocated per prepare (prepare.rs `allocate_seq`). */
  private seq = 10n;
  /** Ids whose next ApproveActs dies on the wire (the server never sees it). */
  readonly approveFault = new Set<string>();
  /** Ids whose next ApproveActs the server ACCEPTS, but whose answer is lost. */
  readonly approveAnswerLost = new Set<string>();
  /**
   * Ids whose next ApproveActs the server marked sent but recorded no answer
   * for: the write reads APPROVAL_UNCONFIRMED and the reply is
   * APPROVAL_OUTCOME_UNKNOWN (relay.rs `OutcomeUnknown`).
   */
  readonly approveUnconfirmed = new Set<string>();
  /** Ids whose next ApproveActs the server REFUSES with this code (the write stays unapproved). */
  readonly approveRefusal = new Map<string, UserError["code"]>();
  /** Ids whose next StagedWrite read dies on the wire. */
  readonly readFault = new Set<string>();
  /** Ids whose next SubmitProposals dies on the wire before the server sees it. */
  readonly submitFault = new Set<string>();
  /** Ids the host is slow to seal: SEALING until `releaseSeals()`. */
  readonly slowSeal = new Set<string>();
  /** Applications already marked approved (auth_applications.approved_at). */
  readonly approvedApplications = new Set<string>();

  constructor(
    private readonly hostKey: ActorKey,
    private readonly actorPub: Uint8Array,
  ) {}

  /** The seq a prepare allocates now — the act id the device will sign. */
  allocate(): bigint {
    this.seq += 1n;
    return this.seq;
  }

  stage(family: Family, target: string, body: StructuralBody, chained = false): StagedWriteView {
    const id = `sw-${nextStagedId++}`;
    const proposal = new Proposal(body, new Uint8Array(), []);
    this.rows.set(id, {
      id,
      family,
      target,
      chained,
      proposal,
      state: "AWAITING_PRE_SIGN",
      verifiedAct: null,
      preSigned: false,
    });
    return this.view(id);
  }

  view(id: string): StagedWriteView {
    const row = this.row(id);
    return {
      id,
      state: row.state,
      family: row.family.toUpperCase() as StagedWriteView["family"],
      canonicalProposal: toBase64(encodeProposal(row.proposal)),
      // An unconfirmed write is sealed too, and serves its act (types.rs `verified_act`).
      verifiedAct:
        row.state === "AWAITING_APPROVAL" || row.state === "APPROVAL_UNCONFIRMED" ? row.verifiedAct : null,
    };
  }

  private json(id: string) {
    return { __typename: "StagedWrite", ...this.view(id), carried: false, record: null };
  }

  row(id: string): Row {
    const row = this.rows.get(id);
    if (row === undefined) throw new Error(`no staged write ${id}`);
    return row;
  }

  /** The host seals what was held back: SEALING rows move to AWAITING_APPROVAL. */
  releaseSeals() {
    this.slowSeal.clear();
    for (const row of this.rows.values()) {
      if (row.state === "SEALING") row.state = "AWAITING_APPROVAL";
    }
  }

  /** Rows of `family` that reached RELAYING — acts that will land. */
  landed(family: Family): Row[] {
    return [...this.rows.values()].filter((r) => r.family === family && r.state === "RELAYING");
  }

  /**
   * The edit-serialization guard, mirrored from content.rs:1136-1143
   * (`chained_edit_target`): first `supersede_unsigned_targeting`
   * (staged.rs:672-699 — expire the actor's chained rows of the family
   * toward the target still in `awaiting_pre_sign`), then
   * `has_pending_targeting` (staged.rs:632-650 — any row of the family
   * toward the target not in ('expired', 'landed')) refuses BAD_INPUT
   * "an edit of this content is already in flight".
   */
  editGuard(family: Family, target: string): UserError | null {
    for (const row of this.rows.values()) {
      if (
        row.family === family &&
        row.target === target &&
        row.chained &&
        row.state === "AWAITING_PRE_SIGN"
      ) {
        row.state = "EXPIRED";
      }
    }
    // A LANDED row would not count either; this host relays and never lands,
    // so RELAYING (which the Rust guard does count) is the furthest state.
    const pending = [...this.rows.values()].some(
      (r) => r.family === family && r.target === target && r.state !== "EXPIRED",
    );
    return pending
      ? { code: "BAD_INPUT", message: "an edit of this content is already in flight", field: ["id"] }
      : null;
  }

  async preFrom(row: Row, signature: string): Promise<PreSignedProposal> {
    const blob = decodePreCommitment(fromBase64(signature));
    return new PreSignedProposal({
      proposal: row.proposal,
      authorPubkey: this.actorPub,
      contentNonce: blob.contentNonce,
      dependencyNonce: blob.dependencyNonce,
      preSignature: blob.preSignature,
    });
  }

  async seal(pre: PreSignedProposal): Promise<string> {
    const body = pre.proposal.body;
    const contentSalt = randomBytes(32);
    const depsSalt = randomBytes(32);
    const formed = await pre.preCommitment();
    const actId = body.actId();
    const act = new VerifiedAct({
      body,
      preCommitment: formed,
      preSignature: pre.preSignature,
      contentCommitment: await contentCommitment(actId, formed, contentSalt, await pre.contentPreDigest()),
      depsCommitment: await dependencyCommitment(actId, formed, depsSalt, pre.proposal.deps),
      contentEdition: CONTENT_EDITION,
      depsEdition: DEPENDENCY_EDITION,
    });
    const sealed = new SealedAct({
      act,
      contentSalt,
      depsSalt,
      hostSeal: await this.hostKey.signTagged(Tags.HOST_SEAL, act.sealMsg()),
    });
    return toBase64(encodeVerifiedAct(sealed));
  }

  handlers() {
    return [
      gqlLink.query("HostPublicKey", () =>
        HttpResponse.json({ data: { hostPublicKey: toBase64(this.hostKey.publicKeyBytes()) } }),
      ),
      gqlLink.mutation("SubmitProposals", async ({ variables }) => {
        const input = (variables as { input: { proposals: { stagedWriteId: string; signature: string }[] } })
          .input;
        const { stagedWriteId: id, signature } = input.proposals[0];
        if (this.submitFault.delete(id)) return HttpResponse.error();
        const row = this.row(id);
        if (row.state === "EXPIRED") {
          return HttpResponse.json({
            data: {
              submitProposals: {
                __typename: "SubmitProposalsPayload",
                stagedWrites: null,
                userErrors: [refusal("STAGED_WRITE_EXPIRED", "garbage-collected")],
              },
            },
          });
        }
        row.verifiedAct = await this.seal(await this.preFrom(row, signature));
        row.preSigned = true;
        row.state = this.slowSeal.has(id) ? "SEALING" : "AWAITING_APPROVAL";
        return HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [this.json(id)],
              userErrors: [],
            },
          },
        });
      }),
      gqlLink.query("StagedWrite", ({ variables }) => {
        const id = (variables as { id: string }).id;
        if (this.readFault.delete(id)) return HttpResponse.error();
        return HttpResponse.json({
          data: { stagedWrite: this.rows.has(id) ? this.json(id) : null },
        });
      }),
      gqlLink.mutation("ApproveActs", ({ variables }) => {
        const input = (variables as { input: { approvals: { stagedWriteId: string }[] } }).input;
        const id = input.approvals[0].stagedWriteId;
        if (this.approveFault.delete(id)) return HttpResponse.error();
        const refused = this.approveRefusal.get(id);
        if (refused !== undefined) {
          this.approveRefusal.delete(id);
          return HttpResponse.json({
            data: {
              approveActs: {
                __typename: "ApproveActsPayload",
                stagedWrites: null,
                userErrors: [refusal(refused, "refused at approve")],
              },
            },
          });
        }
        if (this.approveUnconfirmed.delete(id)) {
          this.row(id).state = "APPROVAL_UNCONFIRMED";
          return HttpResponse.json({
            data: {
              approveActs: {
                __typename: "ApproveActsPayload",
                stagedWrites: null,
                userErrors: [refusal("APPROVAL_OUTCOME_UNKNOWN", "the approval's outcome is not recorded")],
              },
            },
          });
        }
        const row = this.row(id);
        row.state = "RELAYING";
        this.approvals.push(id);
        // The server took the approval; only its answer dies on the wire.
        if (this.approveAnswerLost.delete(id)) return HttpResponse.error();
        return HttpResponse.json({
          data: {
            approveActs: {
              __typename: "ApproveActsPayload",
              stagedWrites: [this.json(id)],
              userErrors: [],
            },
          },
        });
      }),
    ];
  }
}

// ---- the act kinds: each one's prepare and its gesture's expectation --------

type Prepared =
  | { kind: "staged"; writes: StagedWriteView[]; expected: Expectation }
  | { kind: "refused"; errors: UserError[] };

function body(fields: {
  seq: bigint;
  family: Family;
  middle: string | null;
  target: string;
  pD: number;
  pI: number;
  license: string | null;
  parents?: ActId[];
}): StructuralBody {
  return new StructuralBody({
    author: DEVICE_ADDRESS,
    seq: fields.seq,
    family: fields.family,
    middle: fields.middle === null ? null : NodeId.parse(fields.middle),
    target: NodeId.parse(fields.target),
    pD: fields.pD,
    pI: fields.pI,
    settlementRef: null,
    license: fields.license,
    assertedParents: fields.parents ?? [],
  });
}

/** A write the gesture ordered, payload-free (see the header). */
function ordered(write: Omit<ExpectedWrite, "payload">): ExpectedWrite {
  return { ...write, payload: "empty" };
}

/**
 * A new post: genesis Publish (own mint, p_i census-fixed 1) plus one Tag on
 * the node it mints — content.rs:687-760 `prepare_post`. No in-flight guard:
 * every call mints a fresh node (`Uuid::new_v4()`, content.rs:713) and a
 * fresh seq.
 */
function preparePost(host: Host, pD = 0.1): Prepared {
  host.prepares += 1;
  const genesisSeq = host.allocate();
  const mint = `mint:act:${DEVICE_ADDRESS}:${genesisSeq}:publish`;
  const genesis = host.stage(
    "publish",
    mint,
    body({ seq: genesisSeq, family: "publish", middle: null, target: mint, pD, pI: 1, license: "a=0;o=0" }),
  );
  const tagSeq = host.allocate();
  const tag = host.stage(
    "tag",
    "name:rust",
    body({ seq: tagSeq, family: "tag", middle: mint, target: "name:rust", pD: 0.3, pI: 1, license: null }),
  );
  return {
    kind: "staged",
    writes: [genesis, tag],
    expected: expectation([
      ordered({
        family: "publish",
        middle: null,
        target: { kind: "ownMint" },
        pDirected: pD,
        pInterest: 1,
        license: "a=0;o=0",
        parents: "none",
      }),
      tagClaim({ kind: "mintedBy", write: 0 }, "rust", 0.3, 1),
    ]),
  };
}

/** A reply: genesis Review, A leg at the parent — content.rs:952-1040 `prepare_comment`, no guard. */
function prepareReply(host: Host): Prepared {
  host.prepares += 1;
  const seq = host.allocate();
  const mint = `mint:act:${DEVICE_ADDRESS}:${seq}:review`;
  const write = host.stage(
    "review",
    mint,
    body({ seq, family: "review", middle: PARENT_POST, target: mint, pD: 0.2, pI: 0.1, license: "a=0;o=0" }),
  );
  return {
    kind: "staged",
    writes: [write],
    expected: expectation([
      ordered({
        family: "review",
        middle: node(PARENT_POST),
        target: { kind: "ownMint" },
        pDirected: 0.2,
        pInterest: 0.1,
        license: "a=0;o=0",
        parents: "none",
      }),
    ]),
  };
}

/** A post edit: chained Publish toward the own post — content.rs:870-938, guarded by `chained_edit_target`. */
function preparePostEdit(host: Host, pD = 0): Prepared {
  host.prepares += 1;
  const refused = host.editGuard("publish", OWN_POST);
  if (refused !== null) return { kind: "refused", errors: [refused] };
  const seq = host.allocate();
  const head = new ActId(DEVICE_ADDRESS, 1n, "publish");
  const write = host.stage(
    "publish",
    OWN_POST,
    body({ seq, family: "publish", middle: null, target: OWN_POST, pD, pI: 1, license: null, parents: [head] }),
    true,
  );
  return {
    kind: "staged",
    writes: [write],
    expected: expectation([
      ordered({
        family: "publish",
        middle: null,
        target: node(OWN_POST),
        pDirected: pD,
        pInterest: 1,
        license: null,
        parents: "ownChainHead",
      }),
    ]),
  };
}

/** A comment edit: chained Review at (0,0) — content.rs:1045-1110, the same guard. */
function prepareCommentEdit(host: Host): Prepared {
  host.prepares += 1;
  const refused = host.editGuard("review", OWN_COMMENT);
  if (refused !== null) return { kind: "refused", errors: [refused] };
  const seq = host.allocate();
  const head = new ActId(DEVICE_ADDRESS, 2n, "review");
  const write = host.stage(
    "review",
    OWN_COMMENT,
    body({
      seq,
      family: "review",
      middle: PARENT_POST,
      target: OWN_COMMENT,
      pD: 0,
      pI: 0,
      license: null,
      parents: [head],
    }),
    true,
  );
  return {
    kind: "staged",
    writes: [write],
    expected: expectation([
      ordered({
        family: "review",
        middle: node(PARENT_POST),
        target: node(OWN_COMMENT),
        pDirected: 0,
        pInterest: 0,
        license: null,
        parents: "ownChainHead",
      }),
    ]),
  };
}

/**
 * A tag added inside an edit whose record is unchanged: a standalone Tag —
 * topics.rs:295-321 `prepare_tag`, no in-flight guard (only the standing
 * cap, over live names).
 */
function prepareEditTag(host: Host): Prepared {
  host.prepares += 1;
  const seq = host.allocate();
  const write = host.stage(
    "tag",
    "name:rust",
    body({ seq, family: "tag", middle: OWN_POST, target: "name:rust", pD: 0.3, pI: 1, license: null }),
  );
  return {
    kind: "staged",
    writes: [write],
    expected: expectation([tagClaim(node(OWN_POST), "rust", 0.3, 1)]),
  };
}

/**
 * A citation inside an edit: one Reference act from the own post to the
 * cited node — references.rs `prepare_reference`, no in-flight guard. Its
 * bundle is the SUM of the author's records (like a stance's), so a second
 * act doubles the citation.
 */
function prepareEditReference(host: Host): StagedWriteView {
  const seq = host.allocate();
  return host.stage(
    "reference",
    PARENT_POST,
    body({ seq, family: "reference", middle: OWN_POST, target: PARENT_POST, pD: 0.1, pI: 0.1, license: null }),
  );
}

/**
 * The post editor's whole batch as it prepares it: the edit record FIRST,
 * and only when the server takes it the tag and the citation — a refused
 * record stages nothing else (post-edit-route.tsx `recordRefused`).
 */
function prepareEditBatch(host: Host, pD = 0): Prepared {
  const record = preparePostEdit(host, pD);
  if (record.kind === "refused") return record;
  const tag = host.stage(
    "tag",
    "name:rust",
    body({ seq: host.allocate(), family: "tag", middle: OWN_POST, target: "name:rust", pD: 0.3, pI: 1, license: null }),
  );
  const citation = prepareEditReference(host);
  return {
    kind: "staged",
    writes: [...record.writes, tag, citation],
    expected: expectation([
      ...record.expected.writes,
      tagClaim(node(OWN_POST), "rust", 0.3, 1),
      referenceClaim(node(OWN_POST), PARENT_POST, 0.1, 0.1),
    ]),
  };
}

/** A stance pick: one Opinion carrying exactly the pick — stance.rs:241-275, no guard. */
function prepareStance(host: Host): Prepared {
  host.prepares += 1;
  const seq = host.allocate();
  const write = host.stage(
    "opinion",
    PERSON,
    body({ seq, family: "opinion", middle: null, target: PERSON, pD: 0.4, pI: 0.2, license: null }),
  );
  return { kind: "staged", writes: [write], expected: expectation([stanceRecord(PERSON, 0.4, 0.2)]) };
}

/**
 * The approval vouch: `approve_applicants` (onboarding.rs:434-495) refuses
 * an application already marked approved — `validate_approval` →
 * `still_waiting` (onboarding.rs:530-541, :636) answers BAD_INPUT "already
 * approved"; the mark is set at the prepare (postgres-store auth.rs:938-952)
 * and cleared only when no live vouch remains (auth.rs:1246-1258).
 */
function prepareApproval(host: Host): Prepared {
  host.prepares += 1;
  if (host.approvedApplications.has("app-1")) {
    return { kind: "refused", errors: [{ code: "BAD_INPUT", message: "already approved", field: ["application"] }] };
  }
  host.approvedApplications.add("app-1");
  const seq = host.allocate();
  const write = host.stage(
    "opinion",
    APPLICANT,
    body({ seq, family: "opinion", middle: null, target: APPLICANT, pD: 0.5, pI: 0.5, license: null }),
  );
  return { kind: "staged", writes: [write], expected: expectation([stanceRecord(APPLICANT, 0.5, 0.5)]) };
}

// ---- the browser's own storage -----------------------------------------------

/** What the tests need of a Storage (HTML, "The Storage interface"). */
class BrowserStorage {
  private readonly kept = new Map<string, string>();
  get length() {
    return this.kept.size;
  }
  key(index: number): string | null {
    return [...this.kept.keys()][index] ?? null;
  }
  getItem(key: string): string | null {
    return this.kept.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.kept.set(key, value);
  }
  removeItem(key: string) {
    this.kept.delete(key);
  }
  clear() {
    this.kept.clear();
  }
  entries() {
    return [...this.kept];
  }
}

const markKey = (id: string) => `cogra.approvalStarted.${id}`;

// ---- the sequence ------------------------------------------------------------

type Attempt = { kind: "refused"; errors: UserError[] } | { kind: "signed"; results: WriteResult[] };

describe("Retry after a parked signing, then Resume", () => {
  let store: IdentityStore;
  let signer: WriteSigner;
  let host: Host;
  let client: ApolloClient;

  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    // Node has no Web Storage of its own; the browser's is one store every tab shares.
    vi.stubGlobal("localStorage", new BrowserStorage());
    if (START_WORD !== null) localStorage.setItem(WORD, START_WORD);
    store = createIdentityStore({ activeAccountId: () => "acct-1" });
    const saved = await store.saveActor(DEVICE_SEED.slice(), true);
    host = new Host(await ActorKey.generate(), saved.publicKeyBytes());
    server.use(
      ...host.handlers(),
      gqlLink.query("Me", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "acct-1",
              handle: "ada",
              displayName: { __typename: "DisplayField", value: "Ada" },
              actorPubkey: toBase64(saved.publicKeyBytes()),
              accountState: "MEMBER",
              hasReciprocated: true,
              vouchBackDismissed: false,
              invitedBy: null,
            },
          },
        }),
      ),
    );
    client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new HttpLink({ uri: "http://localhost/graphql" }),
    });
    signer = createWriteSigner({
      client,
      guard: passthroughGuard,
      store,
      carried: createCarriedExpectationStore({ activeAccountId: () => "acct-1" }),
      sleep: () => Promise.resolve(),
    });
  });

  /** What a surface's commit (and so its Retry) does: a fresh prepare, then sign. */
  async function press(prepare: (host: Host) => Prepared): Promise<Attempt> {
    const prepared = prepare(host);
    if (prepared.kind === "refused") return prepared;
    return { kind: "signed", results: await signer.sign(prepared.writes, prepared.expected) };
  }

  /** Attempt 1 parks at AWAITING_APPROVAL: its approve dies on the wire. */
  async function parkAtApproval(prepare: (host: Host) => Prepared): Promise<string[]> {
    const before = new Set(host.rows.keys());
    const prepared = prepare(host);
    if (prepared.kind !== "staged") throw new Error("attempt 1 must stage");
    for (const w of prepared.writes) host.approveFault.add(w.id);
    const results = await signer.sign(prepared.writes, prepared.expected);
    expect(results.every((r) => r.kind === "failed")).toBe(true);
    const ids = [...host.rows.keys()].filter((id) => !before.has(id));
    for (const id of ids) expect(host.row(id).state).toBe("AWAITING_APPROVAL");
    return ids;
  }

  // ---- the fix: the creation surfaces' Retry (same-signing.ts) ----

  /**
   * A post or reply surface as built: it remembers the attempt it prepared,
   * and its press asks that attempt again before anything is prepared anew.
   * `fault` scripts the host for the batch the press prepares.
   */
  function surface(prepare: (host: Host) => Prepared) {
    let attempt: (SigningAttempt & { expected: Expectation }) | null = null;
    return {
      attempt: () => attempt,
      async press(intent: string, fault: (ids: string[]) => void = () => {}): Promise<"taken" | "fault" | "refused"> {
        if (attempt !== null) {
          const asked = await askAgain(
            {
              signer,
              read: (id) => fetchStagedWrite(client, id),
              retire: (id) => store.clearHandshake(id),
            },
            attempt,
            intent,
            attempt.expected,
          );
          if (asked.kind === "unread") return "fault";
          if (asked.kind === "landing") {
            attempt = null;
            return "taken";
          }
          if (asked.kind === "signed") {
            if (asked.results.every((r) => r.kind === "done")) {
              attempt = null;
              return "taken";
            }
            return "fault";
          }
          attempt = null;
        }
        const prepared = prepare(host);
        if (prepared.kind === "refused") return "refused";
        const ids = prepared.writes.map((w) => w.id);
        attempt = { node: ids[0], writes: ids, intent, expected: prepared.expected };
        fault(ids);
        const results = await signer.sign(prepared.writes, prepared.expected);
        if (results.every((r) => r.kind === "done")) {
          attempt = null;
          return "taken";
        }
        return "fault";
      },
    };
  }

  const approveDies = (ids: string[]) => ids.forEach((id) => host.approveFault.add(id));

  it("a retried post asks the same signing again: one post lands (parked at AWAITING_APPROVAL)", async () => {
    const post = surface(preparePost);
    expect(await post.press("words", approveDies)).toBe("fault");
    expect(await post.press("words")).toBe("taken");
    expect(host.prepares).toBe(1);
    expect(host.landed("publish")).toHaveLength(1);
    expect(host.landed("tag")).toHaveLength(1);
    // Resume after the Retry has nothing left to approve.
    expect(await signer.resume()).toEqual([]);
    expect(host.approvals).toHaveLength(2);
  });

  it("a retried post asks the same signing again: one post lands (parked at SEALING)", async () => {
    const post = surface(preparePost);
    expect(await post.press("words", (ids) => ids.forEach((id) => host.slowSeal.add(id)))).toBe("fault");
    host.releaseSeals();
    expect(await post.press("words")).toBe("taken");
    expect(host.prepares).toBe(1);
    expect(host.landed("publish")).toHaveLength(1);
    expect(await signer.resume()).toEqual([]);
  });

  it("a retried post asks the same signing again: one post lands (submit died unseen)", async () => {
    const post = surface(preparePost);
    expect(await post.press("words", (ids) => ids.forEach((id) => host.submitFault.add(id)))).toBe("fault");
    expect(await post.press("words")).toBe("taken");
    expect(host.prepares).toBe(1);
    expect(host.landed("publish")).toHaveLength(1);
    expect(await signer.resume()).toEqual([]);
  });

  it("a retried post after a lost approve answer prepares nothing: the first answer was the post", async () => {
    const post = surface(preparePost);
    expect(await post.press("words", (ids) => host.approveAnswerLost.add(ids[0]))).toBe("fault");
    expect(await post.press("words")).toBe("taken");
    expect(host.prepares).toBe(1);
    expect(host.landed("publish")).toHaveLength(1);
    // One approval per write: the genesis is never approved twice.
    expect(host.approvals).toHaveLength(2);
  });

  it("a retried reply asks the same signing again: one reply lands", async () => {
    const reply = surface(prepareReply);
    expect(await reply.press("words", approveDies)).toBe("fault");
    expect(await reply.press("words")).toBe("taken");
    expect(host.prepares).toBe(1);
    expect(host.landed("review")).toHaveLength(1);
    expect(await signer.resume()).toEqual([]);
  });

  it("a press after the post changed retires the unapproved first attempt and lands exactly one act with the new content", async () => {
    let pick = 0.1;
    const post = surface((h) => preparePost(h, pick));
    expect(await post.press("words", approveDies)).toBe("fault");
    const first = post.attempt()!.writes;
    pick = 0.2;
    expect(await post.press("other words")).toBe("taken");
    expect(host.prepares).toBe(2);
    const landed = host.landed("publish");
    expect(landed).toHaveLength(1);
    expect(landed[0].proposal.body.pD).toBe(0.2);
    // The first attempt stays unapproved and has no material left: Resume cannot land it.
    for (const id of first) expect(host.row(id).state).toBe("AWAITING_APPROVAL");
    expect(await signer.resume()).toEqual([]);
    expect(host.landed("publish")).toHaveLength(1);
  });

  it("a press after the post changed, over a first attempt already approved, prepares nothing: that post is landing", async () => {
    const post = surface(preparePost);
    expect(await post.press("words", (ids) => host.approveAnswerLost.add(ids[0]))).toBe("fault");
    expect(await post.press("other words")).toBe("taken");
    expect(host.prepares).toBe(1);
    expect(host.landed("publish")).toHaveLength(1);
  });

  it("(a) a lost approve answer on the post and a terminal refusal on its tag prepare nothing: the attempt is kept", async () => {
    const post = surface(preparePost);
    expect(await post.press("words", approveDies)).toBe("fault");
    const [genesis, tag] = post.attempt()!.writes;
    host.approveAnswerLost.add(genesis);
    host.approveRefusal.set(tag, "SIGNATURE_INVALID");
    // The genesis is taken server-side, its answer lost: undecided on the device.
    expect(await post.press("words")).toBe("fault");
    expect(host.prepares).toBe(1);
    expect(post.attempt()?.writes).toEqual([genesis, tag]);
    expect(host.row(genesis).state).toBe("RELAYING");
    // The next Retry asks the same signing again and still prepares nothing.
    await post.press("words");
    expect(host.prepares).toBe(1);
    expect(host.landed("publish")).toHaveLength(1);
  });

  it("(b) a read fault on the post and its tag gone prepare nothing: the attempt is kept", async () => {
    const post = surface(preparePost);
    expect(await post.press("words", approveDies)).toBe("fault");
    const [genesis, tag] = post.attempt()!.writes;
    host.readFault.add(genesis);
    host.rows.delete(tag);
    expect(await post.press("words")).toBe("fault");
    expect(host.prepares).toBe(1);
    expect(post.attempt()?.writes).toEqual([genesis, tag]);
    expect(await store.handshake(genesis)).not.toBeNull();
  });

  it("(c) an expired first attempt — every write ended — is retired, then exactly one fresh prepare lands one post", async () => {
    const post = surface(preparePost);
    expect(await post.press("words", approveDies)).toBe("fault");
    for (const id of post.attempt()!.writes) host.row(id).state = "EXPIRED";
    expect(await post.press("words")).toBe("taken");
    expect(host.prepares).toBe(2);
    expect(host.landed("publish")).toHaveLength(1);
    expect(await store.handshakeIds()).toEqual([]);
  });

  // ---- whether a failed write's approval left the device (`approvalNeverLeft`) ----

  /** Per result, the field as it stands: true, or undefined where it is not set. */
  const neverLeft = (results: readonly WriteResult[]) =>
    results.map((r) => ("approvalNeverLeft" in r ? r.approvalNeverLeft : undefined));

  /** A gesture's prepare, which these tests always expect to stage. */
  function staged(prepared: Prepared) {
    if (prepared.kind !== "staged") throw new Error("must stage");
    return prepared;
  }
  const idsOf = (prepared: { writes: readonly StagedWriteView[] }) => prepared.writes.map((w) => w.id);

  /** A signer over the same custody and host, with its own timer or guard. */
  const anotherSigner = (over: { sleep?: () => Promise<void>; guard?: AuthGuard }) =>
    createWriteSigner({
      client,
      guard: over.guard ?? passthroughGuard,
      store,
      carried: createCarriedExpectationStore({ activeAccountId: () => "acct-1" }),
      sleep: over.sleep ?? (() => Promise.resolve()),
    });

  it("a fault in the first step answers failed and says the approval never left", async () => {
    const prepared = staged(preparePost(host));
    idsOf(prepared).forEach((id) => host.submitFault.add(id));
    const results = await signer.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed", "failed"]);
    expect(neverLeft(results)).toEqual([true, true]);
  });

  it("a fault in the approval call answers failed and never says the approval did not leave", async () => {
    const prepared = staged(preparePost(host));
    approveDies(idsOf(prepared));
    const results = await signer.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed", "failed"]);
    expect(neverLeft(results)).toEqual([undefined, undefined]);
  });

  it("an approval the server took, its answer lost, is never said not to have left", async () => {
    const prepared = staged(preparePost(host));
    host.approveAnswerLost.add(prepared.writes[0].id);
    host.approveAnswerLost.add(prepared.writes[1].id);
    const results = await signer.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed", "failed"]);
    expect(host.approvals).toHaveLength(2);
    expect(neverLeft(results)).toEqual([undefined, undefined]);
  });

  it("each write of a batch says its own: the first one's approval left, the second failed before its own", async () => {
    const prepared = staged(preparePost(host));
    host.approveFault.add(prepared.writes[0].id);
    host.submitFault.add(prepared.writes[1].id);
    const results = await signer.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed", "failed"]);
    expect(neverLeft(results)).toEqual([undefined, true]);
  });

  it("a fault in the seal read, before any approval, says the approval never left", async () => {
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    host.slowSeal.add(id);
    host.readFault.add(id);
    const results = await signer.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([true]);
  });

  it.each(["APPROVAL_UNCONFIRMED", "RELAYING"] as const)(
    "a seal read that answers %s has seen an approval: a later fault does not say none left",
    async (state) => {
      const prepared = staged(prepareReply(host));
      const [id] = idsOf(prepared);
      host.slowSeal.add(id);
      let reads = 0;
      const watched = anotherSigner({
        // Another tab of this browser got there while this one waits.
        sleep: async () => {
          reads += 1;
          if (reads === 1) {
            host.row(id).state = state;
            host.row(id).verifiedAct = null;
          } else {
            host.readFault.add(id);
          }
        },
      });
      const results = await watched.sign(prepared.writes, prepared.expected);
      expect(results.map((r) => r.kind)).toEqual(["failed"]);
      expect(reads).toBe(2);
      expect(neverLeft(results)).toEqual([undefined]);
    },
  );

  it("a write that vanished during the seal wait is not known to be unapproved", async () => {
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    host.slowSeal.add(id);
    const watched = anotherSigner({ sleep: async () => void host.rows.delete(id) });
    const results = await watched.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
  });

  it("resume of a write the server still awaits the first signature for: a first-step fault says the approval never left", async () => {
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    host.submitFault.add(id);
    await signer.sign(prepared.writes, prepared.expected);
    host.submitFault.add(id);
    const results = await signer.resume();
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([true]);
  });

  it("resume of a write still being sealed: a fault in the seal read says the approval never left", async () => {
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    host.slowSeal.add(id);
    expect((await signer.sign(prepared.writes, prepared.expected)).map((r) => r.kind)).toEqual(["awaitingSeal"]);
    const watched = anotherSigner({ sleep: async () => void host.readFault.add(id) });
    const results = await watched.resume();
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([true]);
  });

  it("resume after an approval that left never says it did not, wherever the second pass fails", async () => {
    const [id] = await parkAtApproval(prepareReply);
    // Its own approval call dies again.
    host.approveFault.add(id);
    const again = await signer.resume();
    // The read back of the write dies.
    host.readFault.add(id);
    const unread = await signer.resume();
    // The key check dies, before the write is read at all.
    server.use(gqlLink.query("Me", () => HttpResponse.error()));
    const unchecked = await signer.resume();
    for (const results of [again, unread, unchecked]) {
      expect(results.map((r) => r.kind)).toEqual(["failed"]);
      expect(neverLeft(results)).toEqual([undefined]);
    }
  });

  it("resume of a write an earlier page left awaiting its approval: a fault before this pass's approval is not said to be before every one", async () => {
    // Sealed and unapproved as the server knows it, the material kept: an
    // earlier page may have sent an approval that never arrived. Nothing in
    // this page's memory says so.
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    host.slowSeal.add(id);
    await signer.sign(prepared.writes, prepared.expected);
    host.releaseSeals();
    server.use(gqlLink.query("HostPublicKey", () => HttpResponse.error()));
    const results = await signer.resume();
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(host.approvals).toEqual([]);
    expect(neverLeft(results)).toEqual([undefined]);
  });

  it("signAgain: a write that failed its first step twice never left, one whose approval left is not said to have stayed", async () => {
    const prepared = staged(preparePost(host));
    const ids = idsOf(prepared);
    host.approveFault.add(ids[0]);
    host.submitFault.add(ids[1]);
    await signer.sign(prepared.writes, prepared.expected);
    host.approveFault.add(ids[0]);
    host.submitFault.add(ids[1]);
    const again = await signer.signAgain!(ids, prepared.expected);
    expect(again.map((r) => r.kind)).toEqual(["failed", "failed"]);
    expect(neverLeft(again)).toEqual([undefined, true]);
    // The key check dies: each write still says what the read back proved.
    server.use(gqlLink.query("Me", () => HttpResponse.error()));
    const unchecked = await signer.signAgain!(ids, prepared.expected);
    expect(unchecked.map((r) => r.kind)).toEqual(["failed", "failed"]);
    expect(neverLeft(unchecked)).toEqual([undefined, true]);
  });

  it("signAgain over a batch not read whole: the unread write says nothing, a read one says what its state proves", async () => {
    const prepared = staged(preparePost(host));
    const ids = idsOf(prepared);
    ids.forEach((id) => host.submitFault.add(id));
    await signer.sign(prepared.writes, prepared.expected);
    host.readFault.add(ids[0]);
    const results = await signer.signAgain!(ids, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed", "failed"]);
    expect(neverLeft(results)).toEqual([undefined, true]);
  });

  it("a view signed a second time proves nothing: what happened since it was read is not in it", async () => {
    const prepared = staged(prepareReply(host));
    host.approveAnswerLost.add(prepared.writes[0].id);
    await signer.sign(prepared.writes, prepared.expected);
    expect(host.approvals).toHaveLength(1);
    // The same view still reads AWAITING_PRE_SIGN; the act is on its way.
    server.use(gqlLink.query("Me", () => HttpResponse.error()));
    const results = await signer.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
  });

  it("a view signed a second time proves nothing even where this page sent no approval", async () => {
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    host.submitFault.add(id);
    await signer.sign(prepared.writes, prepared.expected);
    // Between the two, another tab may have resumed the parked material.
    host.submitFault.add(id);
    const results = await signer.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
  });

  it("an approval a Resume sent while the first signing still waited on its own first step is seen by both", async () => {
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    host.approveAnswerLost.add(id);
    let calls = 0;
    let resumed: WriteResult[] = [];
    const overtaken = anotherSigner({
      guard: {
        ...passthroughGuard,
        run: async (block) => {
          calls += 1;
          // The first call reads the account; the second is the submit, whose
          // answer never comes. The material is saved by then, so Resume runs
          // the whole handshake past it.
          if (calls !== 2) return block();
          resumed = await signer.resume();
          return { kind: "failed", cause: new Error("no answer") };
        },
      },
    });
    const results = await overtaken.sign(prepared.writes, prepared.expected);
    expect(calls).toBe(2);
    expect(host.approvals).toEqual([id]);
    expect(neverLeft(resumed)).toEqual([undefined]);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
  });

  // ---- the field and the browser's other tabs ----

  type SignerOver = { sleep?: () => Promise<void>; guard?: AuthGuard };

  /**
   * Another page of this browser: the signer's modules evaluated afresh
   * (`vi.resetModules`, then a dynamic import), so nothing in memory is shared
   * with this file's page. Custody and the browser's storage are.
   */
  async function anotherPage() {
    vi.resetModules();
    const signerModule = await import("./write-signer");
    const storeModule = await import("@/lib/identity/store");
    const carriedModule = await import("./carried");
    const keyModule = await import("@/lib/crypto/actor-key");
    const hashingModule = await import("@/lib/crypto/hashing");
    const pageCarried = carriedModule.createCarriedExpectationStore({ activeAccountId: () => "acct-1" });
    // Its own client too: a shared cache would hand this page what the other one read.
    const pageClient = new ApolloClient({
      cache: new InMemoryCache(),
      link: new HttpLink({ uri: "http://localhost/graphql" }),
    });
    return {
      ActorKey: keyModule.ActorKey,
      CryptoUnavailableError: hashingModule.CryptoUnavailableError,
      carried: pageCarried,
      noApprovalStarted: signerModule.noApprovalStarted,
      signer: (over: SignerOver = {}) =>
        signerModule.createWriteSigner({
          client: pageClient,
          guard: over.guard ?? passthroughGuard,
          store: storeModule.createIdentityStore({ activeAccountId: () => "acct-1" }),
          carried: pageCarried,
          sleep: over.sleep ?? (() => Promise.resolve()),
        }),
    };
  }

  /** A guard whose submit gets no answer, after `meanwhile` ran. The account read before it passes. */
  function submitHangs(meanwhile: () => Promise<void>): AuthGuard {
    let calls = 0;
    return {
      ...passthroughGuard,
      run: async (block) => {
        calls += 1;
        if (calls !== 2) return block();
        await meanwhile();
        return { kind: "failed", cause: new Error("no answer") };
      },
    };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("another tab approved while this one's submit hung: this one does not say the approval never left", async () => {
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    const other = (await anotherPage()).signer();
    let resumed: WriteResult[] = [];
    const here = anotherSigner({
      guard: submitHangs(async () => {
        host.approveAnswerLost.add(id);
        resumed = await other.resume();
      }),
    });
    const results = await here.sign(prepared.writes, prepared.expected);
    expect(host.approvals).toEqual([id]);
    expect(neverLeft(resumed)).toEqual([undefined]);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
  });

  it.each(["the host's key", "the seal's check"])(
    "another tab's approval died on the wire while this one waited for the seal: a fault at %s does not say none left",
    async (step) => {
      const prepared = staged(prepareReply(host));
      const [id] = idsOf(prepared);
      host.slowSeal.add(id);
      const other = (await anotherPage()).signer();
      let resumed: WriteResult[] = [];
      const here = anotherSigner({
        sleep: async () => {
          host.releaseSeals();
          host.approveFault.add(id);
          resumed = await other.resume();
          // The server knows of no approval: this tab's next read says AWAITING_APPROVAL.
          expect(host.row(id).state).toBe("AWAITING_APPROVAL");
          if (step === "the host's key") {
            server.use(gqlLink.query("HostPublicKey", () => HttpResponse.error()));
          } else {
            vi.spyOn(ActorKey.prototype, "approve").mockRejectedValue(new CryptoUnavailableError("no Ed25519"));
          }
        },
      });
      const results = await here.sign(prepared.writes, prepared.expected);
      expect(resumed.map((r) => r.kind)).toEqual(["failed"]);
      expect(host.approvals).toEqual([]);
      expect(results.map((r) => r.kind)).toEqual(["failed"]);
      expect(neverLeft(results)).toEqual([undefined]);
    },
  );

  it("another tab starts its approval at the very moment this one's submit fails: this one does not say none left", async () => {
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    let approving = () => {};
    const otherApproves = new Promise<void>((resolve) => (approving = resolve));
    let hereDone: Promise<WriteResult[]> = Promise.resolve([]);
    let calls = 0;
    const other = (await anotherPage()).signer({
      guard: {
        ...passthroughGuard,
        run: async (block) => {
          calls += 1;
          // The account, the write, the submit, and fourth the approval: this
          // tab fails and answers between its start and its request.
          if (calls === 4) {
            approving();
            await hereDone;
          }
          return block();
        },
      },
    });
    let resumed: Promise<WriteResult[]> = Promise.resolve([]);
    const here = anotherSigner({
      guard: submitHangs(async () => {
        resumed = other.resume();
        await otherApproves;
      }),
    });
    hereDone = here.sign(prepared.writes, prepared.expected);
    const results = await hereDone;
    expect(calls).toBe(4);
    expect(host.approvals).toEqual([]);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
    expect((await resumed).map((r) => r.kind)).toEqual(["done"]);
    expect(host.approvals).toEqual([id]);
  });

  it.each(["the account's read", "the submit"])(
    "a page frozen between reading a write and signing it, while another tab approved it: a fault at %s does not say none left",
    async (step) => {
      const prepared = staged(prepareReply(host));
      const [id] = idsOf(prepared);
      // A page that is not fully active is sent nothing (HTML, "eligible for messaging").
      const messages = globalThis.BroadcastChannel;
      vi.stubGlobal(
        "BroadcastChannel",
        class {
          postMessage() {}
        },
      );
      const frozen = (await anotherPage()).signer();
      vi.stubGlobal("BroadcastChannel", messages);
      host.approveAnswerLost.add(id);
      await signer.sign(prepared.writes, prepared.expected);
      expect(host.approvals).toEqual([id]);

      if (step === "the submit") host.submitFault.add(id);
      else server.use(gqlLink.query("Me", () => HttpResponse.error()));
      const results = await frozen.sign(prepared.writes, prepared.expected);
      expect(results.map((r) => r.kind)).toEqual(["failed"]);
      expect(neverLeft(results)).toEqual([undefined]);
    },
  );

  /** The browser's storage as it stands: this test's stand-in for it. */
  const browserStorage = () => globalThis.localStorage as unknown as BrowserStorage;

  it("an approval is marked before its call, by its staged-write id and the time alone", async () => {
    const atCall: [string, string][][] = [];
    const page = (await anotherPage()).signer({
      guard: {
        ...passthroughGuard,
        run: async (block) => {
          atCall.push(browserStorage().entries());
          return block();
        },
      },
    });
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    const results = await page.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["done"]);
    const mark = [markKey(id), expect.stringMatching(/^\d{13}$/)];
    const word = [WORD, START_WORD ?? "the page's start word"];
    // The account's read, the submit, the approval.
    expect(atCall).toEqual([[word], [word], [word, mark]]);
    expect(browserStorage().entries()).toEqual([word, mark]);
  });

  it("a write that failed before its approval leaves no mark", async () => {
    const prepared = staged(prepareReply(host));
    host.submitFault.add(prepared.writes[0].id);
    expect(neverLeft(await signer.sign(prepared.writes, prepared.expected))).toEqual([true]);
    expect(browserStorage().entries()).toEqual([[WORD, START_WORD ?? "the page's start word"]]);
  });

  it.each(["", "null", "{", "someone else's"])(
    "a mark whose value (%j) is not this signer's is still a mark, and one of another write is not",
    async (value) => {
      const marked = staged(prepareReply(host));
      browserStorage().setItem(markKey(marked.writes[0].id), value);
      host.submitFault.add(marked.writes[0].id);
      expect(neverLeft(await signer.sign(marked.writes, marked.expected))).toEqual([undefined]);

      const other = staged(prepareReply(host));
      host.submitFault.add(other.writes[0].id);
      expect(neverLeft(await signer.sign(other.writes, other.expected))).toEqual([true]);
    },
  );

  // ---- the marks asked by a caller about to let go of a write ----

  it("asked now: true of a write no tab marked, false once one did, and nothing is written", async () => {
    const page = await anotherPage();
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    expect(page.noApprovalStarted(id)).toBe(true);
    expect(browserStorage().entries()).toEqual([[WORD, START_WORD]]);
    // Another tab of this browser approves it.
    expect((await signer.sign(prepared.writes, prepared.expected)).map((r) => r.kind)).toEqual(["done"]);
    const marked = browserStorage().entries();
    expect(page.noApprovalStarted(id)).toBe(false);
    expect(page.noApprovalStarted("sw-another")).toBe(true);
    expect(browserStorage().entries()).toEqual(marked);
  });

  it("asked now: false of this page's own approval, its mark cleared since", async () => {
    const page = await anotherPage();
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    expect(page.noApprovalStarted(id)).toBe(true);
    await page.signer().sign(prepared.writes, prepared.expected);
    browserStorage().removeItem(markKey(id));
    expect(page.noApprovalStarted(id)).toBe(false);
  });

  it("asked now: false where the marks cannot tell", async () => {
    const page = await anotherPage();
    expect(page.noApprovalStarted("sw-any")).toBe(true);
    vi.stubGlobal("localStorage", undefined);
    expect(page.noApprovalStarted("sw-any")).toBe(false);
  });

  it("server rendering: a signer is made with no window and no storage, and opens nothing", async () => {
    vi.stubGlobal("localStorage", undefined);
    const opened = vi.fn();
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        constructor() {
          opened();
        }
      },
    );
    expect(typeof window).toBe("undefined");
    (await anotherPage()).signer();
    expect(opened).not.toHaveBeenCalled();
  });

  // ---- a storage that takes no more writes ----

  class FullStorage extends BrowserStorage {
    override setItem() {
      throw new DOMException("full", "QuotaExceededError");
    }
  }

  it("a page whose mark could not be written signs as ever, and says of no write any more that none left", async () => {
    vi.stubGlobal("localStorage", new FullStorage());
    const page = (await anotherPage()).signer();
    const first = staged(prepareReply(host));
    expect((await page.sign(first.writes, first.expected)).map((r) => r.kind)).toEqual(["done"]);
    const next = staged(prepareReply(host));
    host.submitFault.add(next.writes[0].id);
    const results = await page.sign(next.writes, next.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
  });

  it("an approval another tab could not mark: that tab signs as ever, and this page says no more that none left", async () => {
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    const other = (await anotherPage()).signer();
    let resumed: WriteResult[] = [];
    const here = anotherSigner({
      guard: submitHangs(async () => {
        const full = vi.spyOn(browserStorage(), "setItem").mockImplementation(() => {
          throw new DOMException("full", "QuotaExceededError");
        });
        resumed = await other.resume();
        full.mockRestore();
      }),
    });
    const results = await here.sign(prepared.writes, prepared.expected);
    expect(resumed.map((r) => r.kind)).toEqual(["done"]);
    expect(host.approvals).toEqual([id]);
    expect(browserStorage().getItem(markKey(id))).toBeNull();
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
    // The next page writes a word of its own, which is not this one's.
    (await anotherPage()).signer();
    const next = staged(prepareReply(host));
    host.submitFault.add(next.writes[0].id);
    expect(neverLeft(await signer.sign(next.writes, next.expected))).toEqual([undefined]);
  });

  it("a page that opened with no storage never says it, not even once there is one", async () => {
    const storage = globalThis.localStorage;
    vi.stubGlobal("localStorage", undefined);
    const page = (await anotherPage()).signer();
    vi.stubGlobal("localStorage", storage);
    const prepared = staged(prepareReply(host));
    host.submitFault.add(prepared.writes[0].id);
    const results = await page.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
  });

  // ---- a storage emptied under an open page ----

  it.each<[string, () => Promise<void> | void]>([
    ["Erase everything", () => eraseEverything({ idb: new IDBFactory(), local: browserStorage() })],
    ["a plain clear of the storage", () => browserStorage().clear()],
  ])("another tab's mark went with %s: this page does not say its approval never left", async (_what, empties) => {
    const prepared = staged(prepareReply(host));
    const [id] = idsOf(prepared);
    const other = (await anotherPage()).signer();
    const here = anotherSigner({
      guard: submitHangs(async () => {
        host.approveAnswerLost.add(id);
        await other.resume();
        expect(browserStorage().getItem(markKey(id))).not.toBeNull();
        await empties();
        expect(browserStorage().entries()).toEqual([]);
        // A page that opens now writes a word of its own.
        (await anotherPage()).signer();
      }),
    });
    const results = await here.sign(prepared.writes, prepared.expected);
    expect(host.approvals).toEqual([id]);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
  });

  it("a page opened after the storage was emptied says it again of what fails in it", async () => {
    browserStorage().clear();
    const page = (await anotherPage()).signer();
    const prepared = staged(prepareReply(host));
    host.submitFault.add(prepared.writes[0].id);
    expect(neverLeft(await page.sign(prepared.writes, prepared.expected))).toEqual([true]);
  });

  // ---- how long a mark is kept ----

  describe("the age of a mark and of a page", () => {
    const DAY = 24 * 60 * 60 * 1000;
    const START = 1_800_000_000_000;
    const at = (time: number) => vi.spyOn(Date, "now").mockReturnValue(time);

    it("a page that opens drops the marks older than two weeks, and nothing else", async () => {
      at(START);
      const storage = browserStorage();
      storage.setItem(markKey("old"), String(START - 15 * DAY));
      storage.setItem("cogra.other", String(START - 15 * DAY));
      storage.setItem(markKey("older"), String(START - 90 * DAY));
      storage.setItem(markKey("young"), String(START - 13 * DAY));
      storage.setItem(markKey("empty"), "");
      storage.setItem(markKey("foreign"), "1");
      (await anotherPage()).signer();
      expect(storage.entries().map(([key]) => key)).toEqual([
        WORD,
        "cogra.other",
        markKey("young"),
        markKey("empty"),
        markKey("foreign"),
      ]);
    });

    it("a fresh mark a wrong clock made look old is dropped: no page that was open says none left, nor the one that dropped it", async () => {
      at(START);
      const waiting = (await anotherPage()).signer();
      const prepared = staged(prepareReply(host));
      const [id] = idsOf(prepared);
      // The clock is three weeks behind while the other tab approves.
      at(START - 21 * DAY);
      host.approveAnswerLost.add(id);
      await (await anotherPage()).signer().sign(prepared.writes, prepared.expected);
      expect(host.approvals).toEqual([id]);
      at(START + 60_000);
      const tidying = (await anotherPage()).signer();
      expect(browserStorage().getItem(markKey(id))).toBeNull();

      const other = staged(prepareReply(host));
      server.use(gqlLink.query("Me", () => HttpResponse.error()));
      const waited = await waiting.sign(prepared.writes, prepared.expected);
      const tidied = await tidying.sign(other.writes, other.expected);
      expect([...waited, ...tidied].map((r) => r.kind)).toEqual(["failed", "failed"]);
      expect(neverLeft([...waited, ...tidied])).toEqual([undefined, undefined]);
    });

    it("a page that opens and drops no mark leaves the word, and the open pages still say it", async () => {
      at(START);
      const waiting = (await anotherPage()).signer();
      browserStorage().setItem(markKey("young"), String(START - 13 * DAY));
      const word = browserStorage().getItem(WORD);
      (await anotherPage()).signer();
      expect(browserStorage().getItem(WORD)).toBe(word);
      const prepared = staged(prepareReply(host));
      host.submitFault.add(prepared.writes[0].id);
      expect(neverLeft(await waiting.sign(prepared.writes, prepared.expected))).toEqual([true]);
    });

    it("no mark is dropped where the word cannot be changed first", async () => {
      at(START);
      const storage = browserStorage();
      storage.setItem(markKey("old"), String(START - 15 * DAY));
      vi.spyOn(storage, "setItem").mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
      });
      (await anotherPage()).signer();
      expect(storage.getItem(markKey("old"))).not.toBeNull();
    });

    it("a mark dropped for its age frees no claim: the page that read the write before it is older still", async () => {
      at(START);
      const waiting = (await anotherPage()).signer();
      const prepared = staged(prepareReply(host));
      const [id] = idsOf(prepared);
      at(START + 60_000);
      await (await anotherPage()).signer().sign(prepared.writes, prepared.expected);
      expect(host.approvals).toEqual([id]);
      at(START + 15 * DAY);
      (await anotherPage()).signer();
      expect(browserStorage().getItem(markKey(id))).toBeNull();
      // The word changed with the drop. Put back, it silences nobody, so what
      // is left to keep the waiting page from its claim is its age alone.
      expect(browserStorage().getItem(WORD)).not.toBe(START_WORD);
      browserStorage().setItem(WORD, START_WORD!);

      server.use(gqlLink.query("Me", () => HttpResponse.error()));
      const results = await waiting.sign(prepared.writes, prepared.expected);
      expect(results.map((r) => r.kind)).toEqual(["failed"]);
      expect(neverLeft(results)).toEqual([undefined]);
    });

    it.each([
      ["six days after it opened", 6 * DAY, true],
      ["a week after it opened", 7 * DAY, undefined],
      ["by a clock set back before it opened", -1, undefined],
    ])("a page asked %s", async (_when, age, says) => {
      at(START);
      const page = (await anotherPage()).signer();
      at(START + age);
      const prepared = staged(prepareReply(host));
      host.submitFault.add(prepared.writes[0].id);
      expect(neverLeft(await page.sign(prepared.writes, prepared.expected))).toEqual([says]);
    });
  });

  // Where the marks cannot be read, any tab may have resumed stored material
  // unseen: nothing is known of any write.
  describe.each<[string, PropertyDescriptor]>([
    ["missing", { value: undefined }],
    [
      "refused",
      {
        get() {
          throw new DOMException("The operation is insecure.", "SecurityError");
        },
      },
    ],
    [
      "unreadable",
      {
        value: {
          get length(): number {
            throw new Error("no reads here");
          },
          getItem() {
            throw new Error("no reads here");
          },
          setItem() {},
        },
      },
    ],
  ])("a browser whose storage is %s", (_name, storage) => {
    beforeEach(() => {
      // `vi.stubGlobal` takes no getter; `unstubAllGlobals` removes this one too.
      Object.defineProperty(globalThis, "localStorage", { configurable: true, ...storage });
    });

    it("signs as ever", async () => {
      const prepared = staged(preparePost(host));
      const results = await (await anotherPage()).signer().sign(prepared.writes, prepared.expected);
      expect(results.map((r) => r.kind)).toEqual(["done", "done"]);
    });

    it("says nothing once the material is stored: the submit, the seal read, the host's key, the seal's check", async () => {
      const page = await anotherPage();
      const failing = async (fault: (id: string) => void) => {
        const prepared = staged(prepareReply(host));
        fault(prepared.writes[0].id);
        const results = await page.signer().sign(prepared.writes, prepared.expected);
        expect(results.map((r) => r.kind)).toEqual(["failed"]);
        return neverLeft(results)[0];
      };
      const submit = await failing((id) => host.submitFault.add(id));
      const sealRead = await failing((id) => {
        host.slowSeal.add(id);
        host.readFault.add(id);
      });
      server.use(gqlLink.query("HostPublicKey", () => HttpResponse.error(), { once: true }));
      const hostKey = await failing(() => {});
      vi.spyOn(page.ActorKey.prototype, "approve").mockRejectedValue(new page.CryptoUnavailableError("no Ed25519"));
      const sealCheck = await failing(() => {});
      expect({ submit, sealRead, hostKey, sealCheck }).toEqual({
        submit: undefined,
        sealRead: undefined,
        hostKey: undefined,
        sealCheck: undefined,
      });
    });

    it("says nothing of material found in the store: resume and signAgain", async () => {
      const page = await anotherPage();
      const prepared = staged(prepareReply(host));
      const ids = idsOf(prepared);
      const again = async (ask: () => Promise<WriteResult[]>) => {
        host.submitFault.add(ids[0]);
        const results = await ask();
        expect(results.map((r) => r.kind)).toEqual(["failed"]);
        return neverLeft(results)[0];
      };
      await again(() => page.signer().sign(prepared.writes, prepared.expected));
      expect(await again(() => page.signer().resume())).toBeUndefined();
      expect(await again(() => page.signer().signAgain!(ids, prepared.expected))).toBeUndefined();
    });

    it("says nothing before it has looked in the store: the account's key could not be read", async () => {
      server.use(gqlLink.query("Me", () => HttpResponse.error()));
      const prepared = staged(prepareReply(host));
      const results = await (await anotherPage()).signer().sign(prepared.writes, prepared.expected);
      expect(results.map((r) => r.kind)).toEqual(["failed"]);
      expect(neverLeft(results)).toEqual([undefined]);
    });

    // A finished approval clears the material, so finding none proves nothing.
    it("says nothing where the store held none and the first signature could not be made", async () => {
      const page = await anotherPage();
      vi.spyOn(page.ActorKey.prototype, "preSign").mockRejectedValue(new page.CryptoUnavailableError("no Ed25519"));
      const prepared = staged(prepareReply(host));
      const results = await page.signer().sign(prepared.writes, prepared.expected);
      expect(results.map((r) => r.kind)).toEqual(["failed"]);
      expect(neverLeft(results)).toEqual([undefined]);
    });

    it("says nothing of a carried write whose check could not be kept: the landing may have released it since", async () => {
      const page = await anotherPage();
      vi.spyOn(page.carried, "save").mockRejectedValue(new Error("custody is closed"));
      const prepared = staged(prepareStance(host));
      const writes = prepared.writes.map((write) => ({ ...write, state: "CARRIED" as const }));
      const results = await page.signer().sign(writes, prepared.expected);
      expect(results.map((r) => r.kind)).toEqual(["failed"]);
      expect(neverLeft(results)).toEqual([undefined]);
    });
  });

  it("a carried write another tab signed, unmarked, after its landing: a page that knows its marks fail says nothing", async () => {
    vi.stubGlobal("localStorage", new FullStorage());
    const slow = await anotherPage();
    const other = (await anotherPage()).signer();
    // This page's own mark fails first: from here on a missing one proves nothing to it.
    const earlier = staged(prepareReply(host));
    expect((await slow.signer().sign(earlier.writes, earlier.expected)).map((r) => r.kind)).toEqual(["done"]);

    const prepared = staged(prepareStance(host));
    const [id] = idsOf(prepared);
    vi.spyOn(slow.carried, "save").mockImplementation(async () => {
      // The landing released it (the host holds it as AWAITING_PRE_SIGN), and the other tab signed it.
      expect((await other.sign(prepared.writes, prepared.expected)).map((r) => r.kind)).toEqual(["done"]);
      throw new Error("custody is closed");
    });
    const seen = prepared.writes.map((write) => ({ ...write, state: "CARRIED" as const }));
    const results = await slow.signer().sign(seen, prepared.expected);
    expect(host.approvals).toContain(id);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(neverLeft(results)).toEqual([undefined]);
  });

  // ---- a batch's first result, by the time the last one is in ----

  describe.each(["this page", "another tab"])("%s approves a batch's first write while its second is still signed", (who) => {
    it.each(["sign", "signCarriedAtLanding", "signAgain", "resume"] as const)(
      "%s no longer says of the first that no approval left, and says it of the second",
      async (call) => {
        const prepared = staged(preparePost(host));
        const ids = idsOf(prepared);
        const released = createCarriedExpectationStore({ activeAccountId: () => "acct-1" });
        if (call === "signCarriedAtLanding") {
          for (const id of ids) await released.save(id, await carriedDigest(host.row(id).proposal));
        }
        if (call === "signAgain" || call === "resume") {
          ids.forEach((id) => host.submitFault.add(id));
          await signer.sign(prepared.writes, prepared.expected);
        }
        // Resume goes by the store's own order.
        const [first, second] = call === "resume" ? await store.handshakeIds() : ids;
        const by = who === "this page" ? signer : (await anotherPage()).signer();
        host.submitFault.add(first);
        host.slowSeal.add(second);
        let approvedMeanwhile = false;
        const waiting = anotherSigner({
          sleep: async () => {
            // The second write waits for its seal; the first has its result.
            await by.resume();
            approvedMeanwhile = host.approvals.includes(first);
            host.readFault.add(second);
          },
        });
        const results = await {
          sign: () => waiting.sign(prepared.writes, prepared.expected),
          signCarriedAtLanding: () => waiting.signCarriedAtLanding(prepared.writes),
          signAgain: () => waiting.signAgain!(ids, prepared.expected),
          resume: () => waiting.resume(),
        }[call]();
        expect(approvedMeanwhile).toBe(true);
        expect(results.map((r) => [r.id, r.kind])).toEqual([
          [first, "failed"],
          [second, "failed"],
        ]);
        expect(neverLeft(results)).toEqual([undefined, true]);
      },
    );
  });

  it("signAgain over a batch not read whole signs nothing and spends nothing", async () => {
    const prepared = preparePost(host);
    if (prepared.kind !== "staged") throw new Error("must stage");
    approveDies(prepared.writes.map((w) => w.id));
    await signer.sign(prepared.writes, prepared.expected);
    const ids = prepared.writes.map((w) => w.id);
    const results = await signer.signAgain!([...ids, "sw-missing"], prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed", "failed", "refused"]);
    expect(host.approvals).toHaveLength(0);
    expect((await store.handshakeIds()).sort()).toEqual([...ids].sort());
  });

  it("signAgain over an unconfirmed batch re-sends its approvals from the stored material and prepares nothing", async () => {
    const prepared = preparePost(host);
    if (prepared.kind !== "staged") throw new Error("must stage");
    const ids = prepared.writes.map((w) => w.id);
    ids.forEach((id) => host.approveUnconfirmed.add(id));
    const first = await signer.sign(prepared.writes, prepared.expected);
    expect(first.every((r) => r.kind === "refused")).toBe(true);
    for (const id of ids) expect(host.row(id).state).toBe("APPROVAL_UNCONFIRMED");
    expect((await store.handshakeIds()).sort()).toEqual([...ids].sort());

    const again = await signer.signAgain!(ids, prepared.expected);
    expect(again.map((r) => r.kind)).toEqual(ids.map(() => "done"));
    expect(host.prepares).toBe(1);
    expect(host.approvals.sort()).toEqual([...ids].sort());
    expect(host.landed("publish")).toHaveLength(1);
    expect(await store.handshakeIds()).toEqual([]);
  });

  // ---- the fix: the editors' Retry (post-edit-route.tsx, comment-editor.tsx) ----

  /** The author's citation bundle toward the cited node, as the reads sum it. */
  const citationBundle = () =>
    host
      .landed("reference")
      .reduce((acc, r) => ({ pD: acc.pD + r.proposal.body.pD, pI: acc.pI + r.proposal.body.pI }), { pD: 0, pI: 0 });

  it("a retried post edit asks the same signing again: one edit, one tag and one citation land, and nothing is refused as in flight", async () => {
    const edit = surface(prepareEditBatch);
    expect(await edit.press("v1", approveDies)).toBe("fault");
    expect(await edit.press("v1")).toBe("taken");
    expect(host.prepares).toBe(1);
    expect(host.landed("publish")).toHaveLength(1);
    expect(host.landed("tag")).toHaveLength(1);
    expect(host.landed("reference")).toHaveLength(1);
    const bundle = citationBundle();
    expect(bundle.pD).toBeCloseTo(0.1);
    expect(bundle.pI).toBeCloseTo(0.1);
    expect(await signer.resume()).toEqual([]);
  });

  it("a retried comment edit asks the same signing again: one edit lands", async () => {
    const edit = surface(prepareCommentEdit);
    expect(await edit.press("v1", approveDies)).toBe("fault");
    expect(await edit.press("v1")).toBe("taken");
    expect(host.prepares).toBe(1);
    expect(host.landed("review")).toHaveLength(1);
    expect(await signer.resume()).toEqual([]);
  });

  it("a retried post edit after a lost approve answer prepares nothing: the first answer was the edit", async () => {
    const edit = surface(prepareEditBatch);
    expect(await edit.press("v1", (ids) => {
      host.approveAnswerLost.add(ids[0]);
      approveDies(ids.slice(1));
    })).toBe("fault");
    expect(await edit.press("v1")).toBe("taken");
    expect(host.prepares).toBe(1);
    expect(host.landed("publish")).toHaveLength(1);
    expect(host.landed("reference")).toHaveLength(1);
  });

  it("a changed post edit over an unsubmitted first attempt retires it and lands exactly the new one", async () => {
    let pick = 0;
    const edit = surface((h) => prepareEditBatch(h, pick));
    expect(await edit.press("v1", (ids) => ids.forEach((id) => host.submitFault.add(id)))).toBe("fault");
    pick = -0.3;
    expect(await edit.press("v2")).toBe("taken");
    expect(host.prepares).toBe(2);
    const records = host.landed("publish");
    expect(records).toHaveLength(1);
    expect(records[0].proposal.body.pD).toBe(-0.3);
    expect(host.landed("reference")).toHaveLength(1);
    expect(await signer.resume()).toEqual([]);
  });

  // STOPPED POINT (reported): the server's edit serialization counts a
  // pre-committed edit as in flight until it lands or is collected, so a
  // changed edit over one cannot be prepared — retired on the device, the
  // first can no longer land either, and the edit waits out the collection.
  it("a changed post edit over a pre-committed first attempt retires it, and the server refuses the new one as in flight: nothing lands", async () => {
    const edit = surface((h) => prepareEditBatch(h, 0));
    expect(await edit.press("v1", approveDies)).toBe("fault");
    expect(await edit.press("v2")).toBe("refused");
    expect(host.landed("publish")).toHaveLength(0);
    // Retired: Home's Resume has nothing to land, so the old words never do.
    expect(await signer.resume()).toEqual([]);
    expect(host.landed("publish")).toHaveLength(0);
  });

  // ---- what the signer does with two independent prepares (characterisation) ----
  // ---- post ----

  it("the signer, handed a second prepare of a post beside a parked first, approves both once Resume runs: what a fresh-prepare Retry did, and what stance picks and edit tags still do", async () => {
    const first = await parkAtApproval(preparePost);
    expect(await store.handshakeIds()).toEqual(expect.arrayContaining(first));

    const retry = await press(preparePost);
    expect(retry.kind === "signed" && retry.results.every((r) => r.kind === "done")).toBe(true);
    // The retry staged a NEW batch: a second genesis, a second tag.
    expect(host.prepares).toBe(2);
    expect(await store.handshakeIds()).toEqual(expect.arrayContaining(first));

    const resumed = await signer.resume();
    expect(resumed.map((r) => r.kind)).toEqual(["done", "done"]);
    expect(resumed.map((r) => r.id).sort()).toEqual([...first].sort());

    // Four approvals for one gesture: two genesis Publishes, two Tags.
    expect(host.approvals).toHaveLength(4);
    expect(host.landed("publish")).toHaveLength(2);
    expect(host.landed("tag")).toHaveLength(2);
    expect(new Set(host.landed("publish").map((r) => r.target)).size).toBe(2);
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("a second prepare beside a post parked at SEALING: Resume approves the first too, two posts", async () => {
    const before = new Set(host.rows.keys());
    const prepared = preparePost(host);
    if (prepared.kind !== "staged") throw new Error("attempt 1 must stage");
    for (const w of prepared.writes) host.slowSeal.add(w.id);
    const results = await signer.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["awaitingSeal", "awaitingSeal"]);
    const first = [...host.rows.keys()].filter((id) => !before.has(id));

    const retry = await press(preparePost);
    expect(retry.kind === "signed" && retry.results.every((r) => r.kind === "done")).toBe(true);

    host.releaseSeals();
    const resumed = await signer.resume();
    expect(resumed.map((r) => r.kind)).toEqual(["done", "done"]);
    expect(resumed.map((r) => r.id).sort()).toEqual([...first].sort());
    expect(host.landed("publish")).toHaveLength(2);
  });

  it("a second prepare beside a post whose submit died unseen: Resume re-submits the first, two posts", async () => {
    const prepared = preparePost(host);
    if (prepared.kind !== "staged") throw new Error("attempt 1 must stage");
    // The genesis's submit dies on the wire; the material was saved first (write-signer.ts `signOne`).
    host.submitFault.add(prepared.writes[0].id);
    host.submitFault.add(prepared.writes[1].id);
    const results = await signer.sign(prepared.writes, prepared.expected);
    expect(results.map((r) => r.kind)).toEqual(["failed", "failed"]);
    expect(host.row(prepared.writes[0].id).state).toBe("AWAITING_PRE_SIGN");

    await press(preparePost);
    const resumed = await signer.resume();
    expect(resumed.map((r) => r.kind)).toEqual(["done", "done"]);
    expect(host.landed("publish")).toHaveLength(2);
  });

  it("a second prepare after a lost approve answer lands two posts with no Resume at all", async () => {
    const prepared = preparePost(host);
    if (prepared.kind !== "staged") throw new Error("attempt 1 must stage");
    host.approveAnswerLost.add(prepared.writes[0].id);
    const results = await signer.sign(prepared.writes, prepared.expected);
    // The device reads a failure — the surface offers Retry — while the
    // server already relays the genesis.
    expect(results[0].kind).toBe("failed");
    expect(host.row(prepared.writes[0].id).state).toBe("RELAYING");

    const retry = await press(preparePost);
    expect(retry.kind === "signed" && retry.results.every((r) => r.kind === "done")).toBe(true);
    expect(host.landed("publish")).toHaveLength(2);

    // Resume only tidies up: it reads RELAYING and clears the material.
    const resumed = await signer.resume();
    expect(resumed).toEqual([{ kind: "done", id: prepared.writes[0].id, state: "RELAYING" }]);
    expect(host.approvals).toHaveLength(4);
  });

  // ---- reply ----

  it("a second prepare of a reply beside a parked first: Resume approves both, two replies", async () => {
    const first = await parkAtApproval(prepareReply);
    await press(prepareReply);
    expect(host.prepares).toBe(2);
    const resumed = await signer.resume();
    expect(resumed).toEqual([{ kind: "done", id: first[0], state: "RELAYING" }]);
    expect(host.landed("review")).toHaveLength(2);
    expect(host.approvals).toHaveLength(2);
  });

  // ---- post edit and comment edit ----

  it("a second prepare of a post edit while the first is in flight is refused by the server, and Resume lands the first: one edit", async () => {
    const first = await parkAtApproval(preparePostEdit);
    const retry = await press(preparePostEdit);
    // The server's serialization refuses the second prepare; nothing new is signed.
    expect(retry).toEqual({
      kind: "refused",
      errors: [expect.objectContaining({ code: "BAD_INPUT", message: "an edit of this content is already in flight" })],
    });
    expect(host.rows.size).toBe(1);
    const resumed = await signer.resume();
    expect(resumed).toEqual([{ kind: "done", id: first[0], state: "RELAYING" }]);
    expect(host.landed("publish")).toHaveLength(1);
  });

  it("a second prepare supersedes a post edit whose submit died unseen, and Resume clears the first: one edit", async () => {
    const prepared = preparePostEdit(host);
    if (prepared.kind !== "staged") throw new Error("attempt 1 must stage");
    host.submitFault.add(prepared.writes[0].id);
    const [result] = await signer.sign(prepared.writes, prepared.expected);
    expect(result.kind).toBe("failed");
    expect(await store.handshakeIds()).toEqual([prepared.writes[0].id]);

    const retry = await press(preparePostEdit);
    expect(retry.kind === "signed" && retry.results[0].kind === "done").toBe(true);
    // supersede_unsigned_targeting expired attempt 1 at the retry's prepare.
    expect(host.row(prepared.writes[0].id).state).toBe("EXPIRED");

    const resumed = await signer.resume();
    expect(resumed).toEqual([
      expect.objectContaining({ kind: "refused", id: prepared.writes[0].id }),
    ]);
    expect(host.landed("publish")).toHaveLength(1);
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("a second prepare of a comment edit while the first is in flight is refused by the server, and Resume lands the first: one edit", async () => {
    const first = await parkAtApproval(prepareCommentEdit);
    const retry = await press(prepareCommentEdit);
    expect(retry.kind).toBe("refused");
    const resumed = await signer.resume();
    expect(resumed).toEqual([{ kind: "done", id: first[0], state: "RELAYING" }]);
    expect(host.landed("review")).toHaveLength(1);
  });

  it("a second prepare of a tag inside an edit is not serialized by the server: Resume approves both, two Tag acts", async () => {
    const first = await parkAtApproval(prepareEditTag);
    await press(prepareEditTag);
    const resumed = await signer.resume();
    expect(resumed).toEqual([{ kind: "done", id: first[0], state: "RELAYING" }]);
    expect(host.landed("tag")).toHaveLength(2);
  });

  // ---- stance ----

  it("a retried stance pick leaves its first attempt parked and Resume approves it too: the pick is summed twice", async () => {
    const first = await parkAtApproval(prepareStance);
    await press(prepareStance);
    const resumed = await signer.resume();
    expect(resumed).toEqual([{ kind: "done", id: first[0], state: "RELAYING" }]);
    const opinions = host.landed("opinion");
    expect(opinions).toHaveLength(2);
    // The bundle is the SUM of the author's records toward the target
    // (postgres-store stance.rs:82-125 `standing`): one pick, counted twice.
    const sum = opinions.reduce(
      (acc, r) => ({ pD: acc.pD + r.proposal.body.pD, pI: acc.pI + r.proposal.body.pI }),
      { pD: 0, pI: 0 },
    );
    expect(sum.pD).toBeCloseTo(0.8);
    expect(sum.pI).toBeCloseTo(0.4);
  });

  // ---- the approval vouch ----

  it("a retried approval is refused as already approved, and Resume lands the first vouch: one vouch", async () => {
    const first = await parkAtApproval(prepareApproval);
    const retry = await press(prepareApproval);
    expect(retry).toEqual({
      kind: "refused",
      errors: [expect.objectContaining({ code: "BAD_INPUT", message: "already approved" })],
    });
    const resumed = await signer.resume();
    expect(resumed).toEqual([{ kind: "done", id: first[0], state: "RELAYING" }]);
    expect(host.landed("opinion")).toHaveLength(1);
  });
});
