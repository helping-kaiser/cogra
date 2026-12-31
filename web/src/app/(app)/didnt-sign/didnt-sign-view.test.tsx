// DidntSign.md and DidntSign.jsx, compiled against the page: every state the
// board's `rows` chip draws, by its registered paths, and the Retry the law
// allows — the same signing asked again (`signAgain`, nothing else), one
// Retry at a time, the signed-in account's rows alone, and a fresh signing
// only past the guard (seam 650 point 2).

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { registerDidntSignFeeder, registerDidntSignKind, resetDidntSignRetryForTests } from "@/lib/didnt-sign/retry";
import { addDidntSignRow, listDidntSignRows, type NewDidntSignRow } from "@/lib/didnt-sign/rows";
import { createTokenStore, tokenStore, type TokenStore } from "@/lib/session/token-store";
import { postRestHref, postRestRow, readPostRest, replyRestRow } from "@/lib/compose/post-rest";
import { emptyReply } from "@/lib/compose/reply-wizard";
import { emptyWizard } from "@/lib/compose/wizard";
import { newReferenceDraft } from "@/lib/references/draft";
import { newTagDraft } from "@/lib/topics/draft";
import { keptBatchPayload, keptBatchSigning } from "@/lib/stance/kept-batch";
import { keptBatchKindHooks } from "@/lib/stance/kept-batch-row";
import { keepPick, listKeptPicks } from "@/lib/stance/kept-picks";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { byNode } from "@/test/data-node";
import { settleFetches } from "@/test/fetch";
import { gqlLink, startMswServer } from "@/test/msw";
import { refreshOvertaken, refreshUnanswered, tabWithoutToken } from "@/test/no-token-tab";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";

import { CITATION_REFUSED_ROW, DIDNT_SIGN_EMPTY, DidntSignView, kindLine, NO_WORD_BACK_ROW, PICTURE_REFUSED_ROW } from "./didnt-sign-view";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

/** Pending staged writes the server answers, and how often it was asked. */
let pendingWrites: { id: string; state: string }[] = [];
let pendingAsked = 0;
/** The state the server answers for a single write's fate. */
let fateState = "AWAITING_APPROVAL";
/** How often a single write's fate was asked. */
let fateAsked = 0;
const server = startMswServer(
  gqlLink.query("ViewerStagedWritesPage", () => {
    pendingAsked += 1;
    return HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "acct-1",
          stagedWrites: {
            __typename: "StagedWriteConnection",
            edges: pendingWrites.map((write) => ({
              __typename: "StagedWriteEdge",
              node: {
                __typename: "StagedWrite",
                id: write.id,
                state: write.state,
                carried: false,
                family: "PUBLISH",
                canonicalProposal: "AA==",
                verifiedAct: null,
                record: null,
              },
            })),
            pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
          },
        },
      },
    });
  }),
  // One write's fate, read after a Retry that ended with no answer (DidntSign.md:61);
  // `UNREACHABLE` stands for a lookup that cannot reach the server.
  gqlLink.query("StagedWrite", ({ variables }) =>
    (fateAsked += 1) > 0 && fateState === "UNREACHABLE"
      ? HttpResponse.error()
      : HttpResponse.json({
          data: {
            stagedWrite: {
              __typename: "StagedWrite",
              id: variables.id,
              state: fateState,
              carried: false,
              family: "PUBLISH",
              canonicalProposal: "AA==",
              verifiedAct: null,
              record: null,
            },
          },
        }),
  ),
);

const lawOf = (board: string) =>
  readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "behavior", `${board}.md`), "utf8");
const boardOf = (board: string) =>
  readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "screens", `${board}.jsx`), "utf8");

const EXPECTATION: Expectation = { kind: "expectation", writes: [], netting: [] };
const MINUTE = 60_000;

function signedIn(accountId = "acct-1") {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId });
  return store;
}

const staged = (ids: string[] = ["w-1"]) => ({ kind: "staged" as const, writeIds: ids, expectation: EXPECTATION });

/** The board's `several` rows (DidntSign.jsx `DIDNT_SIGN_ROWS`), oldest written first. */
function boardRows(now: number): NewDidntSignRow[] {
  return [
    { kind: "keptBatch", name: "4 kept picks", mark: { kind: "keptBatch" }, pressedAt: now - 3 * 60 * MINUTE, retry: staged(["k-1"]) },
    { kind: "profileChange", name: "Sol Ortega", mark: { kind: "person", handle: "sol", avatarUrl: null }, pressedAt: now - 35 * MINUTE, retry: staged(["w-5"]) },
    { kind: "opinion", name: "Ada Lindqvist", mark: { kind: "person", handle: "ada", avatarUrl: null }, pressedAt: now - 12 * MINUTE, retry: staged(["w-4"]), approvalNeverLeft: true },
    { kind: "edit", name: "Tide pools after the storm", mark: { kind: "cover", url: null }, pressedAt: now - 5 * MINUTE, retry: staged(["w-3"]) },
    { kind: "comment", name: "I have a print from 2019 that almost catches it.", mark: { kind: "comment" }, pressedAt: now - 2 * MINUTE, retry: staged(["w-2"]) },
    { kind: "post", name: "Salt maps of the coast road", mark: { kind: "cover", url: "post-photo.jpg" }, pressedAt: now, retry: staged(["w-1"]) },
  ];
}

const POST_ROW: NewDidntSignRow = {
  kind: "post",
  name: "Salt maps of the coast road",
  mark: { kind: "cover", url: null },
  pressedAt: Date.now(),
  retry: staged(["w-1", "w-2"]),
};

function mount(options: { writeSigner?: WriteSigner; account?: string } = {}) {
  const writeSigner = options.writeSigner ?? fakeWriteSigner({ signAgain: vi.fn(async (ids: readonly string[]) => ids.map(done)) });
  renderWithProviders(
    <>
      <DidntSignView />
      <CarriedSnackbar />
    </>,
    { store: signedIn(options.account), writeSigner },
  );
  return writeSigner;
}

const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });
const row = (key: string) => screen.getByTestId(byNode("didntSign.unsigned", key));

/** The word this page opened with (`approval-marks.ts`); the setup clears the storage before each test. */
const START_WORD = localStorage.getItem("cogra.approvalWord");

beforeEach(() => {
  if (START_WORD !== null) localStorage.setItem("cogra.approvalWord", START_WORD);
  router.push.mockClear();
  pendingWrites = [];
  fateState = "AWAITING_APPROVAL";
  fateAsked = 0;
  pendingAsked = 0;
});
afterEach(() => resetDidntSignRetryForTests());

describe("the page and its registry (DidntSign.jsx, nodes.json DidntSign)", () => {
  it("the sidecar's words are the page's", () => {
    const law = lawOf("DidntSign");
    expect(law).toContain(`WHEN the last row leaves -> didntSign.empty reads ${DIDNT_SIGN_EMPTY} AND`);
    expect(law).toContain(`the profile change's row reads ${PICTURE_REFUSED_ROW} in didntSign.unsigned.state and carries no didntSign.unsigned.retry`);
    expect(law).toContain(`didntSign.unsigned.state reads ${NO_WORD_BACK_ROW} GIVEN the act's approval got no word back`);
    expect(law).toContain("didntSign.unsigned.state reads Signing… in the pending marker's quiet register");
    expect(law).toContain("didntSign.unsigned.state reads That didn't sign. in the failure voice");
    expect(boardOf("DidntSign")).toContain('<PageHeader title="Didn\'t sign" backHref="#" backLabel="Back" node="header" />');
  });

  it("wears every registered path the board names, and no other", async () => {
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    const registered = Object.keys(registry.screens.DidntSign!.nodes).sort();
    const now = Date.now();
    for (const r of boardRows(now)) await addDidntSignRow("acct-1", r);
    // A stated row and an empty page between them wear the rest.
    await addDidntSignRow("acct-1", { ...POST_ROW, pressedAt: now + 1, state: "noWordBack" });
    mount();
    await screen.findByText(NO_WORD_BACK_ROW);
    const worn = new Set(
      [...document.querySelectorAll("[data-testid]")]
        .map((element) => element.getAttribute("data-testid")!)
        .filter((id) => id.startsWith("didntSign")),
    );
    expect(registered.filter((path) => !path.startsWith("didntSign.empty")).every((path) => worn.has(path))).toBe(true);
    expect([...worn].every((path) => registered.includes(path))).toBe(true);
  });
});

describe("the rows (DidntSign.md:3-17; the `several` and `one` chips)", () => {
  it("lists the board's rows newest first, keyed by place from 1, each with its name, kind and age", async () => {
    const now = Date.now();
    for (const r of boardRows(now)) await addDidntSignRow("acct-1", r);
    mount();
    await screen.findByText("Salt maps of the coast road");
    expect(screen.getAllByTestId("didntSign.unsigned").map((element) => element.getAttribute("data-testid-key"))).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
    ]);
    const kinds = screen.getAllByTestId("didntSign.unsigned.kind").map((element) => element.textContent);
    expect(kinds).toEqual(["Post · now", "Comment · 2m", "Edit · 5m", "Opinion · 12m", "Profile change · 35m", "3h"]);
    expect(within(row("6")).getByTestId("didntSign.unsigned.name")).toHaveTextContent("4 kept picks");
    // The plain failed rows say nothing more: no state line (the `several` chip).
    expect(screen.queryAllByTestId("didntSign.unsigned.state")).toHaveLength(0);
    // Each row's own Retry in the trailing slot.
    expect(screen.getAllByTestId("didntSign.unsigned.retry").map((element) => element.textContent)).toEqual(
      Array(6).fill("Retry"),
    );
    // The page's header: the title, its back arrow to the feed (DidntSign.md:71, :73).
    expect(screen.getByTestId("didntSign.header.title")).toHaveTextContent("Didn't sign");
    expect(screen.getByTestId("didntSign.header.back")).toHaveAttribute("href", "/feed");
    expect(screen.getByTestId("didntSign.header.back")).toHaveAccessibleName("Back");
  });

  it("draws each row's mark: a post's cover, a comment's glyph, a person's circle, the kept batch's tile", async () => {
    const now = Date.now();
    for (const r of boardRows(now)) await addDidntSignRow("acct-1", r);
    mount();
    await screen.findByText("Salt maps of the coast road");
    expect(within(row("1")).getByTestId("didntSign.unsigned.mark").querySelector("img")).toHaveAttribute(
      "src",
      "post-photo.jpg",
    );
    expect(within(row("3")).getByTestId("didntSign.unsigned.mark")).toHaveTextContent("T");
    expect(within(row("6")).getByTestId("didntSign.unsigned.mark")).toHaveAttribute("aria-hidden", "true");
    for (const key of ["1", "2", "3", "4", "5", "6"]) {
      expect(within(row(key)).getAllByTestId("didntSign.unsigned.mark")).toHaveLength(1);
    }
  });

  it("the age is the house's ladder: a date past 30 days", () => {
    const now = Date.parse("2026-12-11T12:00:00Z");
    expect(kindLine({ kind: "vouch", pressedAt: now }, now)).toBe("Vouch · now");
    expect(kindLine({ kind: "post", pressedAt: now - 2 * 60 * MINUTE }, now)).toBe("Post · 2h");
    expect(kindLine({ kind: "post", pressedAt: now - 3 * 24 * 60 * MINUTE }, now)).toBe("Post · 3d");
    expect(kindLine({ kind: "post", pressedAt: Date.parse("2026-10-01T12:00:00Z") }, now)).toBe("Post · 01.10.2026");
  });

  // DidntSign.md:7, :15 (jakob 2026-12-11, C1): a walk-back is a row of its own
  // kind, Walk-back, as Walk-back · 5m; the kept batch reads its age alone (:13).
  it("`walk-back`: its own kind, Walk-back · 5m, and the kept batch its age alone", async () => {
    const now = Date.parse("2026-12-11T12:00:00Z");
    expect(kindLine({ kind: "walkBack", pressedAt: now - 5 * MINUTE }, now)).toBe("Walk-back · 5m");
    expect(kindLine({ kind: "keptBatch", pressedAt: now - 3 * 60 * MINUTE }, now)).toBe("3h");
    await addDidntSignRow("acct-1", { ...POST_ROW, kind: "walkBack", pressedAt: Date.now() - 5 * MINUTE });
    mount();
    expect(await screen.findByTestId("didntSign.unsigned.kind")).toHaveTextContent(/^Walk-back · 5m$/);
    expect(screen.getByTestId("didntSign.unsigned.retry")).toHaveTextContent("Retry");
  });

  // DidntSign.md:45, :47 (jakob 2026-12-11, A3): a post refused for a staged
  // citation or tag after its seal closed reads the line in the failure voice,
  // carries no Retry, and its body opens the post's draft at its seal.
  it("`citation-or-tag`: A citation or tag was refused. Open it to see., no Retry, the body opens the draft", async () => {
    const off = registerDidntSignKind("post", { snackbar: "Posted.", opens: () => "/compose?seal" });
    try {
      await addDidntSignRow("acct-1", { ...POST_ROW, state: "citationRefused", retry: { kind: "none" } });
      mount();
      const state = await screen.findByTestId("didntSign.unsigned.state");
      expect(state).toHaveTextContent(/^A citation or tag was refused\. Open it to see\.$/);
      expect(state.className).toContain("text-error");
      expect(screen.queryByTestId("didntSign.unsigned.retry")).toBeNull();
      fireEvent.click(within(row("1")).getByRole("button"));
      expect(router.push).toHaveBeenCalledWith("/compose?seal");
    } finally {
      off();
    }
  });

  it("the `empty` chip: Nothing here yet. under the header, the back arrow the way out", async () => {
    mount();
    const empty = await screen.findByTestId("didntSign.empty");
    expect(within(empty).getByTestId("didntSign.empty.title")).toHaveTextContent("Nothing here yet.");
    expect(screen.queryByTestId("didntSign.unsigned")).toBeNull();
    expect(screen.getByTestId("didntSign.header.back")).toHaveAttribute("href", "/feed");
  });

  it("shows the signed-in account's rows alone: another account's row is never shown", async () => {
    await addDidntSignRow("acct-2", { ...POST_ROW, name: "Someone else's post" });
    mount({ account: "acct-1" });
    await screen.findByTestId("didntSign.empty");
    expect(screen.queryByText("Someone else's post")).toBeNull();
  });
});

describe("the row's states (DidntSign.md:39, :53, :61)", () => {
  it("`no-word-back`: the sentence in the failure voice, Retry beside it", async () => {
    await addDidntSignRow("acct-1", { ...POST_ROW, state: "noWordBack" });
    mount();
    const state = await screen.findByTestId("didntSign.unsigned.state");
    expect(state).toHaveTextContent("Can't reach the server — this may or may not have gone through.");
    expect(state).toHaveAttribute("role", "alert");
    expect(state.className).toContain("text-error");
    expect(screen.getByTestId("didntSign.unsigned.retry")).toHaveTextContent("Retry");
  });

  it("`failed-again`: That didn't sign. as an alert, Retry standing again", async () => {
    await addDidntSignRow("acct-1", { ...POST_ROW, state: "failedAgain" });
    mount();
    const state = await screen.findByTestId("didntSign.unsigned.state");
    expect(state).toHaveTextContent("That didn't sign.");
    expect(state).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("didntSign.unsigned.retry")).toBeInTheDocument();
  });

  it("`picture`: One picture didn't upload., no Retry, and the body opens Edit profile", async () => {
    await addDidntSignRow("acct-1", {
      kind: "profileChange",
      name: "Sol Ortega",
      mark: { kind: "person", handle: "sol", avatarUrl: null },
      pressedAt: Date.now(),
      state: "pictureRefused",
      retry: { kind: "none" },
    });
    mount();
    const state = await screen.findByTestId("didntSign.unsigned.state");
    expect(state).toHaveTextContent("One picture didn't upload.");
    expect(screen.queryByTestId("didntSign.unsigned.retry")).toBeNull();
    // The body is a button that adds no name of its own: its parts name it.
    const door = within(row("1")).getByRole("button");
    expect(door).not.toHaveAttribute("aria-label");
    fireEvent.click(door);
    expect(router.push).toHaveBeenCalledWith("/profile/edit");
  });

  // DidntSign.md:77 (the `upload-limited` chip; jakob 2026-12-17): the limit
  // after the seal closed reads `Limit reached for now.` in the failure voice
  // WITH Retry, in the refused picture's place.
  it("didntsign_md_77_upload_limited_reads_the_limit_with_retry", async () => {
    await addDidntSignRow("acct-1", { ...POST_ROW, state: "uploadLimited" });
    mount();
    const state = await screen.findByTestId("didntSign.unsigned.state");
    expect(state).toHaveTextContent("Limit reached for now.");
    expect(state).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("didntSign.unsigned.retry")).toBeInTheDocument();
    expect(screen.queryByText(PICTURE_REFUSED_ROW)).toBeNull();
  });

  it("a reply's or an edit's row opens nothing (DidntSign.md:49)", async () => {
    await addDidntSignRow("acct-1", { ...POST_ROW, kind: "comment", mark: { kind: "comment" } });
    mount();
    await screen.findByTestId("didntSign.unsigned");
    expect(within(row("1")).getAllByRole("button")).toEqual([screen.getByTestId("didntSign.unsigned.retry")]);
  });
});

describe("Retry on a staged act (DidntSign.md:33-39, :63)", () => {
  it("calls signAgain with the row's stored ids and expectation and nothing else", async () => {
    await addDidntSignRow("acct-1", POST_ROW);
    const signer = mount();
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    expect(signer.signAgain).toHaveBeenCalledWith(["w-1", "w-2"], EXPECTATION);
    expect(signer.sign).not.toHaveBeenCalled();
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(signer.resume).not.toHaveBeenCalled();
    expect(pendingAsked).toBe(0);
  });

  // DidntSign.md:13, KeptPicksSeal.md:33, :67: the kept batch's row asks the
  // whole staged batch again, each target's ring stands while it signs, and
  // its landing counts the batch and drops its picks.
  it("the kept batch's row: the whole batch asked again under the rings, its landing counting the batch", async () => {
    const off = registerDidntSignKind("keptBatch", keptBatchKindHooks);
    // The rings read the tab's account.
    tokenStore.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
    try {
      const entries = [
        { target: { kind: "post" as const, id: "post-ada" }, pick: { pDirected: 0.1, pInterest: 0.1 } },
        { target: { kind: "post" as const, id: "post-sol" }, pick: { pDirected: 0.2, pInterest: 0.3 } },
      ];
      for (const { target, pick } of entries) await keepPick("acct-1", target, pick);
      await addDidntSignRow("acct-1", {
        kind: "keptBatch",
        name: "2 kept picks",
        mark: { kind: "keptBatch" },
        pressedAt: Date.now(),
        retry: { kind: "staged", writeIds: ["w-1", "w-2"], expectation: EXPECTATION, payload: keptBatchPayload(entries) },
      });
      let ringed = false;
      const signer = mount({
        writeSigner: fakeWriteSigner({
          signAgain: vi.fn(async (ids: readonly string[]) => {
            ringed = keptBatchSigning(entries[0]!.target) && keptBatchSigning(entries[1]!.target);
            return ids.map(done);
          }),
        }),
      });
      expect(await screen.findByTestId("didntSign.unsigned.kind")).toHaveTextContent(/^now$/);
      fireEvent.click(screen.getByTestId("didntSign.unsigned.retry"));
      await screen.findByTestId("didntSign.empty");
      expect(signer.signAgain).toHaveBeenCalledWith(["w-1", "w-2"], EXPECTATION);
      expect(ringed).toBe(true);
      expect(keptBatchSigning(entries[0]!.target)).toBe(false);
      expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("Signed 2 things, still settling.");
      await waitFor(async () => expect(await listKeptPicks("acct-1")).toEqual([]));
    } finally {
      off();
      tokenStore.clear();
    }
  });

  it("taken: the row leaves, the kind's own landing snackbar shows, and the last row leaves the empty page", async () => {
    const landed = vi.fn();
    registerDidntSignKind("post", { snackbar: "Signed — it's in the thread now, still settling.", landed });
    await addDidntSignRow("acct-1", POST_ROW);
    mount();
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    await screen.findByTestId("didntSign.empty");
    expect(await listDidntSignRows("acct-1")).toEqual([]);
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("Signed — it's in the thread now, still settling.");
    expect(landed).toHaveBeenCalledTimes(1);
    // Under the account the Retry was pressed as.
    expect(landed.mock.calls[0][1]).toBe("acct-1");
  });

  it("a row a newer act of its kind superseded (jakob 2026-12-15): Retry signs nothing, and the row leaves with no snackbar", async () => {
    const superseded = vi.fn(() => true);
    registerDidntSignKind("profileChange", { snackbar: "Signed — your profile shows it now, still settling.", superseded });
    await addDidntSignRow("acct-1", { ...boardRows(Date.now())[1] });
    const signer = mount();
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    await screen.findByTestId("didntSign.empty");
    expect(superseded).toHaveBeenCalledWith("acct-1", expect.objectContaining({ kind: "profileChange" }));
    expect(signer.signAgain).not.toHaveBeenCalled();
    expect(signer.sign).not.toHaveBeenCalled();
    expect(pendingAsked).toBe(0);
    expect(await listDidntSignRows("acct-1")).toEqual([]);
    expect(screen.queryByTestId("carried-snackbar")?.textContent ?? "").toBe("");
  });

  it("taken with no landing registered for its kind: no snackbar of the page's own", async () => {
    await addDidntSignRow("acct-1", POST_ROW);
    mount();
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    await screen.findByTestId("didntSign.empty");
    expect(screen.queryByTestId("carried-snackbar")?.textContent ?? "").toBe("");
  });

  it("not through again: That didn't sign., Retry stands again, the row stays, no snackbar", async () => {
    await addDidntSignRow("acct-1", POST_ROW);
    mount({
      writeSigner: fakeWriteSigner({
        signAgain: vi.fn(async (ids: readonly string[]) =>
          ids.map((id): WriteResult => ({ kind: "failed", id, cause: new Error("offline") })),
        ),
      }),
    });
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    expect(await screen.findByText("That didn't sign.")).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("didntSign.unsigned.retry")).toBeInTheDocument();
    expect((await listDidntSignRows("acct-1"))[0]!.state).toBe("failedAgain");
    expect(screen.queryByTestId("carried-snackbar")?.textContent ?? "").toBe("");
  });

  // DidntSign.md:61 (seam 671): a Retry whose approval went out again and got
  // no word back reads :57's sentence with its Retry, never :39's.
  it("its approval sent again and unanswered: Can't reach the server …, Retry standing, the row staying", async () => {
    fateState = "APPROVAL_UNCONFIRMED";
    await addDidntSignRow("acct-1", POST_ROW);
    mount({
      writeSigner: fakeWriteSigner({
        signAgain: vi.fn(async (ids: readonly string[]) =>
          ids.map((id): WriteResult => ({ kind: "failed", id, cause: new Error("offline") })),
        ),
      }),
    });
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    expect(await screen.findByText(NO_WORD_BACK_ROW)).toHaveAttribute("role", "alert");
    expect(screen.queryByText("That didn't sign.")).toBeNull();
    expect(screen.getByTestId("didntSign.unsigned.retry")).toBeInTheDocument();
    expect((await listDidntSignRows("acct-1"))[0]!.state).toBe("noWordBack");
    expect(screen.queryByTestId("carried-snackbar")?.textContent ?? "").toBe("");
  });

  // DidntSign.md:41: the row stays and never reads That didn't sign.
  it("its approval answered as unknown: Can't reach the server …, never That didn't sign.", async () => {
    await addDidntSignRow("acct-1", POST_ROW);
    mount({
      writeSigner: fakeWriteSigner({
        signAgain: vi.fn(async (ids: readonly string[]) =>
          ids.map((id): WriteResult => ({
            kind: "refused",
            id,
            errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN", message: "", field: null }],
          })),
        ),
      }),
    });
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    expect(await screen.findByText(NO_WORD_BACK_ROW)).toHaveAttribute("role", "alert");
    expect(screen.queryByText("That didn't sign.")).toBeNull();
    expect(screen.getByTestId("didntSign.unsigned.retry")).toBeInTheDocument();
    expect((await listDidntSignRows("acct-1"))[0]!.state).toBe("noWordBack");
  });

  // Seam 673: a row already reading no word back whose Retry and lookup both
  // meet no server keeps :57's sentence; a failed lookup changes nothing known.
  it("a no-word-back row whose Retry and lookup both meet no server keeps Can't reach the server …", async () => {
    fateState = "UNREACHABLE";
    await addDidntSignRow("acct-1", { ...POST_ROW, state: "noWordBack" });
    mount({
      writeSigner: fakeWriteSigner({
        signAgain: vi.fn(async (ids: readonly string[]) =>
          ids.map((id): WriteResult => ({ kind: "failed", id, cause: new Error("offline") })),
        ),
      }),
    });
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    // The Retry ran to its end: both writes were asked after, and the row's
    // Retry stands again (it is gone while the row signs).
    await waitFor(() => expect(fateAsked).toBe(2));
    await screen.findByTestId("didntSign.unsigned.retry");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect((await listDidntSignRows("acct-1"))[0]!.state).toBe("noWordBack");
    expect(screen.getByText(NO_WORD_BACK_ROW)).toBeInTheDocument();
    expect(screen.queryByText("That didn't sign.")).toBeNull();
  });

  it("a plain row whose Retry and lookup both meet no server: That didn't sign., the leg unknowable", async () => {
    fateState = "UNREACHABLE";
    await addDidntSignRow("acct-1", POST_ROW);
    mount({
      writeSigner: fakeWriteSigner({
        signAgain: vi.fn(async (ids: readonly string[]) =>
          ids.map((id): WriteResult => ({ kind: "failed", id, cause: new Error("offline") })),
        ),
      }),
    });
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    expect(await screen.findByText("That didn't sign.")).toBeInTheDocument();
    expect((await listDidntSignRows("acct-1"))[0]!.state).toBe("failedAgain");
  });

  it("past 200ms with no answer reads Signing… quietly and Retry goes until it answers", async () => {
    let answer: (results: WriteResult[]) => void = () => {};
    await addDidntSignRow("acct-1", { ...POST_ROW, state: "failedAgain" });
    mount({
      writeSigner: fakeWriteSigner({ signAgain: vi.fn(() => new Promise<WriteResult[]>((resolve) => (answer = resolve))) }),
    });
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    // Within 200ms nothing changes on the row.
    expect(screen.getByTestId("didntSign.unsigned.state")).toHaveTextContent("That didn't sign.");
    const waiting = await screen.findByText("Signing…");
    expect(waiting).toHaveAttribute("role", "status");
    expect(waiting.className).toContain("text-on-surface-variant");
    expect(screen.queryByTestId("didntSign.unsigned.retry")).toBeNull();
    await act(async () => answer([{ kind: "failed", id: "w-1", cause: null }, { kind: "failed", id: "w-2", cause: null }]));
    expect(await screen.findByTestId("didntSign.unsigned.retry")).toBeInTheDocument();
    expect(screen.getByTestId("didntSign.unsigned.state")).toHaveTextContent("That didn't sign.");
  });

  it("refuses a second press while one Retry runs, on this row and on any other", async () => {
    let answer: (results: WriteResult[]) => void = () => {};
    const signAgain = vi.fn(() => new Promise<WriteResult[]>((resolve) => (answer = resolve)));
    await addDidntSignRow("acct-1", { ...POST_ROW, pressedAt: Date.now() - MINUTE, name: "Older" });
    await addDidntSignRow("acct-1", POST_ROW);
    mount({ writeSigner: fakeWriteSigner({ signAgain }) });
    await screen.findByText("Older");
    const [first, second] = screen.getAllByTestId("didntSign.unsigned.retry");
    fireEvent.click(first!);
    fireEvent.click(first!);
    fireEvent.click(second!);
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(signAgain).toHaveBeenCalledTimes(1);
    await act(async () => answer([done("w-1"), done("w-2")]));
    await waitFor(() => expect(screen.getAllByTestId("didntSign.unsigned")).toHaveLength(1));
    // Once it answered, the other row's Retry presses again.
    fireEvent.click(screen.getByTestId("didntSign.unsigned.retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(2));
  });

  it("a no-word-back row is asked again the same way: the signer reads first, the row leaves as taken", async () => {
    await addDidntSignRow("acct-1", { ...POST_ROW, state: "noWordBack" });
    const signer = mount();
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    await screen.findByTestId("didntSign.empty");
    expect(signer.signAgain).toHaveBeenCalledWith(["w-1", "w-2"], EXPECTATION);
  });
});

// A Retry is the row's account's, from the press to its last word: what another
// account, or nobody, is answered says nothing of the row and changes nothing.
describe("a Retry whose account is not the one that would be asked", () => {
  const lost = () =>
    vi.fn(async (ids: readonly string[]) =>
      ids.map((id): WriteResult => ({ kind: "failed", id, cause: new Error("offline") })),
    );
  function mountAs(store: TokenStore, signAgain: WriteSigner["signAgain"]) {
    renderWithProviders(<DidntSignView />, { store, writeSigner: fakeWriteSigner({ signAgain }) });
  }
  const settled = () =>
    act(async () => {
      await settleFetches();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

  it("a no-word-back row keeps its sentence where the tab has no token to ask with", async () => {
    server.use(
      gqlLink.query("StagedWrite", () => HttpResponse.json({ data: { stagedWrite: null } })),
      refreshUnanswered(),
    );
    await addDidntSignRow("acct-1", { ...POST_ROW, state: "noWordBack" });
    const signAgain = lost();
    mountAs(tabWithoutToken(), signAgain);
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    await settled();
    expect((await listDidntSignRows("acct-1"))[0]!.state).toBe("noWordBack");
  });

  it("signs nothing, and leaves the row as it was, where another account signs in before the signer is asked", async () => {
    await addDidntSignRow("acct-1", POST_ROW);
    const store = tabWithoutToken();
    server.use(refreshOvertaken(store));
    const signAgain = lost();
    mountAs(store, signAgain);
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    await waitFor(() => expect(store.activeAccountId()).toBe("acct-2"));
    await settled();
    expect(signAgain).not.toHaveBeenCalled();
    expect((await listDidntSignRows("acct-1"))[0]!.state).toBe("failed");
  });

  it("marks nothing on the row where the refusal came to another account", async () => {
    await addDidntSignRow("acct-1", POST_ROW);
    const store = signedIn();
    mountAs(
      store,
      vi.fn(async (ids: readonly string[]) => {
        store.save({ accessToken: "b", refreshToken: "rb", accountId: "acct-2" });
        return ids.map(
          (id): WriteResult => ({ kind: "refused", id, errors: [{ code: "NOT_FOUND", message: "gone", field: null }] }),
        );
      }),
    );
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    await waitFor(() => expect(store.activeAccountId()).toBe("acct-2"));
    await settled();
    expect((await listDidntSignRows("acct-1"))[0]!.state).toBe("failed");
  });
});

describe("Retry on a row with nothing staged: the fresh-signing guard (seam 650 point 2)", () => {
  const UNSTAGED: NewDidntSignRow = {
    kind: "comment",
    name: "I have a print from 2019 that almost catches it.",
    mark: { kind: "comment" },
    pressedAt: Date.now(),
    retry: { kind: "unstaged", payload: { feeder: "fake-reply", version: 1, data: { words: "I have a print" } } },
  };

  function feeder(rebuild?: () => Expectation | null) {
    const signAfresh = vi.fn(async (_row: unknown, context: { staged: (ids: readonly string[], e: Expectation) => Promise<void> }) => {
      await context.staged(["fresh-1"], EXPECTATION);
      return "failedAgain" as const;
    });
    registerDidntSignFeeder({
      feeder: "fake-reply",
      version: 1,
      firstTry: (write) => write.id.startsWith("first-"),
      rebuild,
      signAfresh,
    });
    return signAfresh;
  }

  it("without its feeder the row carries no Retry", async () => {
    await addDidntSignRow("acct-1", UNSTAGED);
    mount();
    await screen.findByTestId("didntSign.unsigned");
    expect(screen.queryByTestId("didntSign.unsigned.retry")).toBeNull();
  });

  it("a first try alive that cannot be continued: nothing is signed, the row stands as it was, no failure line", async () => {
    const signAfresh = feeder();
    pendingWrites = [{ id: "first-1", state: "AWAITING_PRE_SIGN" }];
    await addDidntSignRow("acct-1", UNSTAGED);
    const signer = mount();
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    await waitFor(() => expect(pendingAsked).toBe(1));
    // The Retry answers and stands again; the row reads as before.
    await waitFor(() => expect(screen.getByTestId("didntSign.unsigned.retry")).not.toHaveAttribute("aria-busy"));
    expect(screen.queryByTestId("didntSign.unsigned.state")).toBeNull();
    const [stored] = await listDidntSignRows("acct-1");
    expect(stored!.state).toBe("failed");
    expect(stored!.retry).toEqual(UNSTAGED.retry);
    expect(signAfresh).not.toHaveBeenCalled();
    expect(signer.signAgain).not.toHaveBeenCalled();
  });

  it("a first try found landed: the row leaves as taken, nothing signed", async () => {
    const signAfresh = feeder();
    pendingWrites = [{ id: "first-1", state: "LANDED" }];
    await addDidntSignRow("acct-1", UNSTAGED);
    const signer = mount();
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    await screen.findByTestId("didntSign.empty");
    expect(signAfresh).not.toHaveBeenCalled();
    expect(signer.signAgain).not.toHaveBeenCalled();
  });

  it("a first try alive whose expectation the feeder rebuilds: the row adopts it and asks it again", async () => {
    const signAfresh = feeder(() => EXPECTATION);
    pendingWrites = [{ id: "first-1", state: "AWAITING_APPROVAL" }];
    await addDidntSignRow("acct-1", UNSTAGED);
    const signer = mount({
      writeSigner: fakeWriteSigner({
        signAgain: vi.fn(async (ids: readonly string[]) =>
          ids.map((id): WriteResult => ({ kind: "failed", id, cause: new Error("offline") })),
        ),
      }),
    });
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    expect(await screen.findByText("That didn't sign.")).toBeInTheDocument();
    expect(signer.signAgain).toHaveBeenCalledWith(["first-1"], EXPECTATION);
    const [stored] = await listDidntSignRows("acct-1");
    expect(stored!.retry).toEqual({ kind: "staged", writeIds: ["first-1"], expectation: EXPECTATION });
    expect(signAfresh).not.toHaveBeenCalled();
  });

  it("nothing of the first try alive: the feeder signs afresh, and its staged writes become the row's Retry", async () => {
    const signAfresh = feeder();
    pendingWrites = [{ id: "first-1", state: "EXPIRED" }];
    await addDidntSignRow("acct-1", UNSTAGED);
    const signer = mount();
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    expect(await screen.findByText("That didn't sign.")).toBeInTheDocument();
    expect(signAfresh).toHaveBeenCalledTimes(1);
    const [stored] = await listDidntSignRows("acct-1");
    expect(stored!.retry).toEqual({ kind: "staged", writeIds: ["fresh-1"], expectation: EXPECTATION });
    // The next Retry asks that same signing again, never a second fresh one.
    fireEvent.click(screen.getByTestId("didntSign.unsigned.retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledWith(["fresh-1"], EXPECTATION));
    expect(signAfresh).toHaveBeenCalledTimes(1);
  });
});

// DidntSign.md:45, :47: the rest of a part-landed post, its Retry refused for a
// staged tag or citation. The seal says which; the row leads there.
describe("Retry refused for a staged citation or tag", () => {
  const IDS = ["w-post", "w-tag", "w-cite"];
  const refusedFor = (field: string[] | null, code: "BAD_INPUT" | "NOT_FOUND" | "FORBIDDEN" | "RATE_LIMITED" = "BAD_INPUT") => (id: string) =>
    ({ kind: "refused", id, errors: [{ code, message: "no", field }] }) as WriteResult;
  const tag = newTagDraft("saltmaps");
  const cited = newReferenceDraft("p-1", { kind: "Post", label: "The long way home", href: "/p/p-1" });
  const keepPost = async () =>
    addDidntSignRow(
      "acct-1",
      await postRestRow({
        state: {
          ...emptyWizard(),
          step: "seal",
          mode: "words",
          words: "Low tide.",
          tags: [tag],
          references: [cited],
          attempt: { node: "post-1", writes: IDS, intent: "{}" },
        },
        landed: { tags: [false], references: [false] },
        expectation: EXPECTATION,
        pressedAt: Date.now(),
        unheard: false,
      }),
    );
  const retryAnswering = async (answers: Partial<Record<string, (id: string) => WriteResult>>) => {
    const writeSigner = mount({
      writeSigner: fakeWriteSigner({
        signAgain: vi.fn(async (ids: readonly string[]) => ids.map((id) => (answers[id] ?? done)(id))),
      }),
    });
    fireEvent.click(await screen.findByTestId("didntSign.unsigned.retry"));
    const state = await screen.findByTestId("didntSign.unsigned.state");
    return { writeSigner, state };
  };
  beforeEach(() => {
    registerDidntSignKind("post", { snackbar: "Posted.", opens: postRestHref });
    registerDidntSignKind("comment", { snackbar: "Posted." });
  });

  it.each([
    ["a tag", { "w-tag": refusedFor(["tags", "0", "name"]) }, { kind: "bug", place: 1 }],
    ["a citation", { "w-cite": refusedFor(["references", "0", "target"], "NOT_FOUND") }, { kind: "row", targetId: "p-1", place: 2 }],
  ])("%s: the row says so with no Retry, keeps which, and opens the seal", async (_name, answers, refusal) => {
    const id = await keepPost();
    const { writeSigner } = await retryAnswering(answers);
    await waitFor(() => expect(screen.getByTestId("didntSign.unsigned.state")).toHaveTextContent(CITATION_REFUSED_ROW));
    // One act at a time: another row's Retry is taken only once this one has ended.
    await addDidntSignRow("acct-1", { ...POST_ROW, pressedAt: Date.now() + 1000 });
    await waitFor(() => {
      // Taken, that row leaves with its Retry.
      const retry = within(row("1")).queryByTestId("didntSign.unsigned.retry");
      if (retry !== null) fireEvent.click(retry);
      expect(writeSigner.signAgain).toHaveBeenLastCalledWith(["w-1", "w-2"], expect.anything());
    });
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toHaveLength(1));
    await waitFor(() => expect(screen.getAllByTestId("didntSign.unsigned.state")).toHaveLength(1));
    expect(screen.queryByTestId("didntSign.unsigned.retry")).toBeNull();
    const [kept] = await listDidntSignRows("acct-1");
    expect(kept).toMatchObject({ id, state: "citationRefused", retry: { kind: "staged", writeIds: IDS } });
    expect(readPostRest(kept!)?.refusals).toEqual([refusal]);
    fireEvent.click(within(row("1")).getByRole("button"));
    expect(router.push).toHaveBeenCalledWith(`/compose?rest=${id}`);
  });

  // :39 for the limit too (NetworkError.md:91): it is no word about the tag.
  it.each(["FORBIDDEN", "RATE_LIMITED"] as const)(
    "%s is a refusal of the whole act and none of a tag's: That didn't sign., with Retry",
    async (code) => {
      const id = await keepPost();
      await retryAnswering({ "w-tag": refusedFor(null, code) });
      await waitFor(() => expect(screen.getByTestId("didntSign.unsigned.state")).toHaveTextContent("That didn't sign."));
      await waitFor(() => expect(screen.getByTestId("didntSign.unsigned.retry")).toBeInTheDocument());
      const [kept] = await listDidntSignRows("acct-1");
      expect(kept).toMatchObject({ id, state: "failedAgain" });
      expect(readPostRest(kept!)?.refusals).toEqual([]);
    },
  );

  it("a reply's row keeps its Retry, its one way back (:49)", async () => {
    await addDidntSignRow(
      "acct-1",
      replyRestRow({
        state: {
          ...emptyReply({ id: "p1", kind: "post", label: "One", authorHandle: "ada", authorName: "Ada", avatarUrl: null, snippet: "One." }),
          words: "Still here.",
          tags: [tag],
        },
        writes: ["w-reply", "w-tag"],
        expectation: EXPECTATION,
        pressedAt: Date.now(),
        unheard: false,
      }),
    );
    await retryAnswering({ "w-tag": refusedFor(["tags", "0", "name"]) });
    await waitFor(() => expect(screen.getByTestId("didntSign.unsigned.state")).toHaveTextContent("That didn't sign."));
    await waitFor(() => expect(screen.getByTestId("didntSign.unsigned.retry")).toBeInTheDocument());
  });
});
