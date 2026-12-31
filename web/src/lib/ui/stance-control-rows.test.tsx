// An opinion, a walk-back or a vouch whose pad or dialog was closed while it
// signed, and that did not go through, is a row on Didn't sign and never a
// line under the face (DidntSign.md:3, :7, :15; RowSigning.md:9;
// PadFailed.md:47, :63; ApprovePad.md:37), under the account that pressed it.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Outcome, UserError } from "@/lib/api/outcome";
import { expiredCardsOf } from "@/lib/didnt-sign/expired-cards";
import { addDidntSignRow, listDidntSignRows, type DidntSignRow, type WriteFate } from "@/lib/didnt-sign/rows";
import { createTokenStore } from "@/lib/session/token-store";
import { expectation, stanceRecord } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";
import type { StancePair } from "@/lib/stance/model";
import { spentFromRow } from "@/lib/stance/stance-attempts";
import { writeStanceTaught } from "@/lib/stance/stance-coach";
import type { StanceActProgress, StanceCommit, StanceCommitOptions, StanceTargetRef } from "@/lib/stance/stance-data";
import {
  registerStanceFateReader,
  stanceActsLanded,
  stanceRowsSettledForTests,
  type StanceRowAct,
  type StanceSubject,
} from "@/lib/stance/stance-row";
import { stanceKindHooks } from "@/lib/stance/stance-row-sync";
import { createStubStanceData, type StubStanceOptions } from "@/lib/stance/stub-stance-data";
import { renderWithProviders } from "@/test/providers";

import { LONG_PRESS_MS, StanceControl, type PadVariant } from "./stance-control";

const PREFIX = "stance-post-1";
const POST: StanceTargetRef = { id: "post-1", kind: "post", label: "this post" };
const APPLICANT: StanceTargetRef = { id: "app-1", kind: "profile", label: "@rafa" };
const POST_SUBJECT: StanceSubject = {
  name: "Salt maps of the coast road",
  mark: { kind: "cover", url: "https://media.test/salt.webp" },
};
const APPLICANT_SUBJECT: StanceSubject = { name: "@rafa", mark: { kind: "person", handle: "rafa", avatarUrl: null } };
const NODE = "mint:act:b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0:3:publish";
const EXPECTED = expectation([stanceRecord(NODE, 0.1, 0.1)]);
const STANDING: StubStanceOptions = { seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } };

const failedWrite = (id: string, approvalNeverLeft?: boolean): WriteResult => ({
  kind: "failed",
  id,
  cause: new TypeError("Failed to fetch"),
  ...(approvalNeverLeft === undefined ? {} : { approvalNeverLeft }),
});
const LOST: Outcome<StanceCommit> = { kind: "failed", cause: new TypeError("Failed to fetch") };
const TAKEN: Outcome<StanceCommit> = { kind: "success", value: { records: 1 } };
const refusedWith = (code: UserError["code"]): Outcome<StanceCommit> => ({
  kind: "refused",
  errors: [{ code, message: "refused", field: null }],
});

type Answer = { readonly outcome: Outcome<StanceCommit>; readonly results?: readonly WriteResult[] };

function storeOf(accountId: string) {
  const store = createTokenStore();
  store.save({ accessToken: `access-${accountId}`, refreshToken: `refresh-${accountId}`, accountId });
  return store;
}

/**
 * The control over a seam whose signing the test answers: it names the act's
 * node, stages `writes` (none where null) and then waits.
 */
function mount({
  writes = ["w-1"],
  options = {},
  target = POST,
  subject = POST_SUBJECT,
  vouches = false,
  variant,
}: {
  writes?: readonly string[] | null;
  options?: StubStanceOptions;
  target?: StanceTargetRef;
  subject?: StanceSubject | null;
  vouches?: boolean;
  variant?: PadVariant;
} = {}) {
  const data = createStubStanceData(options);
  const answers: ((answer: Answer) => void)[] = [];
  const signing = async (progress: StanceActProgress | undefined): Promise<Outcome<StanceCommit>> => {
    if (vouches) progress?.named(NODE, "app-1");
    else progress?.named(NODE);
    if (writes !== null) await progress?.staged(writes, EXPECTED);
    const answer = await new Promise<Answer>((resolve) => answers.push(resolve));
    if (answer.results !== undefined) progress?.answered(answer.results);
    return answer.outcome;
  };
  data.commit = (_target, _pick, given?: StanceCommitOptions) => signing(given?.progress);
  data.sever = (_target, _shown, given?: StanceCommitOptions) => signing(given?.progress);
  const store = storeOf("u1");
  const view = renderWithProviders(
    <StanceControl
      target={target}
      testIdPrefix={PREFIX}
      subject={subject ?? undefined}
      vouchesIn={vouches}
      variant={variant}
    />,
    { store, stanceData: data },
  );
  const answer = async (given: Answer) => {
    await waitFor(() => expect(answers.length).toBeGreaterThan(0));
    await act(async () => {
      answers.shift()!(given);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => stanceRowsSettledForTests());
  };
  return { store, answer, view, pressed: () => answers.length };
}

const click = async (testId: string) => {
  const element = await screen.findByTestId(testId);
  await act(async () => {
    fireEvent.click(element);
  });
};

async function openPad() {
  const anchor = await screen.findByTestId(PREFIX);
  await act(async () => {
    fireEvent.pointerDown(anchor, { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerUp(anchor, { pointerId: 1 });
    fireEvent.click(anchor);
  });
  await screen.findByTestId(`${PREFIX}-pad`);
}

async function pressSet() {
  await openPad();
  await click(`${PREFIX}-set`);
}

async function pressSetAndClose() {
  await pressSet();
  await click(`${PREFIX}-cancel`);
}

async function pressWalkBack() {
  await screen.findByText("+0.50 / +0.50");
  await openPad();
  await click(`${PREFIX}-sever`);
  await click("severance-proceed");
}

/** Waits for the account's rows to be these many, then answers them. */
async function rowsOf(account: string, count: number): Promise<DidntSignRow[]> {
  await waitFor(async () => expect(await listDidntSignRows(account)).toHaveLength(count));
  return listDidntSignRows(account);
}

const line = () => screen.queryByTestId(`${PREFIX}-row-line`);

/** What the server says of every write a closed act asks after: still waiting, unless a test says otherwise. */
let fate: WriteFate = "open";

beforeEach(() => {
  window.localStorage.clear();
  writeStanceTaught();
  fate = "open";
  registerStanceFateReader(async () => fate);
});

const ROW = { name: POST_SUBJECT.name, mark: POST_SUBJECT.mark, pressedAt: 1 };
const DEFAULT_PICK = { pDirected: 0.1, pInterest: 0.1 };
const OTHER_PICK = { pDirected: 0.3, pInterest: 0.1 };
const payloadOf = (kept: StanceRowAct, target: StanceTargetRef = POST) => ({
  feeder: "stance",
  version: 1,
  data: { target: { id: target.id, kind: target.kind }, label: target.label, node: NODE, act: kept },
});
const pickOf = (pick: StancePair): StanceRowAct => ({ act: "pick", pick, asked: "none" });
const unstagedRow = (kept: StanceRowAct, kind: "opinion" | "walkBack" | "vouch" = "opinion") => ({
  ...ROW,
  kind,
  retry: { kind: "unstaged" as const, payload: payloadOf(kept) },
});
const stagedRow = (kept: StanceRowAct, id: string, kind: "opinion" | "walkBack" | "vouch" = "opinion") => ({
  ...ROW,
  kind,
  retry: { kind: "staged" as const, writeIds: [id], expectation: EXPECTED, payload: payloadOf(kept) },
});
const settledRows = async (account = "u1") => {
  await act(async () => stanceRowsSettledForTests());
  return listDidntSignRows(account);
};

describe("an opinion whose pad was closed while it signed", () => {
  it("that did not go through stands as an Opinion row with the target's name and mark, and no line under the face", async () => {
    const { answer } = mount();
    const before = Date.now();
    await pressSetAndClose();
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    const [row] = await rowsOf("u1", 1);
    expect(row).toMatchObject({
      kind: "opinion",
      name: "Salt maps of the coast road",
      mark: { kind: "cover", url: "https://media.test/salt.webp" },
      state: "failed",
      retry: { kind: "staged", writeIds: ["w-1"], expectation: EXPECTED },
    });
    expect(row.pressedAt).toBeGreaterThanOrEqual(before);
    expect(line()).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
  });

  it("that landed leaves no row", async () => {
    const { answer } = mount();
    await pressSetAndClose();
    await answer({ outcome: TAKEN, results: [{ kind: "done", id: "w-1", state: "RELAYING" }] });
    expect(await screen.findByText(/Signed, still settling\. Current opinion /)).toBeInTheDocument();
    expect(await listDidntSignRows("u1")).toEqual([]);
  });

  it("with nothing staged keeps its target and its pick for a fresh signing", async () => {
    const { answer } = mount({ writes: null });
    await pressSetAndClose();
    await answer({ outcome: LOST });
    const [row] = await rowsOf("u1", 1);
    expect(row.retry).toEqual({
      kind: "unstaged",
      payload: {
        feeder: "stance",
        version: 1,
        data: {
          target: { id: "post-1", kind: "post" },
          label: "this post",
          node: NODE,
          act: { act: "pick", pick: { pDirected: 0.1, pInterest: 0.1 }, asked: "none" },
        },
      },
    });
  });

  it("is the presser's row where another account is active when its answer comes", async () => {
    const { store, answer } = mount();
    await pressSet();
    act(() => store.save({ accessToken: "access-u2", refreshToken: "refresh-u2", accountId: "u2" }));
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    await rowsOf("u1", 1);
    expect(await listDidntSignRows("u2")).toEqual([]);
    expect(line()).toBeNull();
  });

  it("is written down where the control leaves the page while it signs", async () => {
    const { answer, view } = mount();
    await pressSet();
    view.unmount();
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    await rowsOf("u1", 1);
  });

  it("whose approval got no word back reads so on its row", async () => {
    const { answer } = mount();
    await pressSetAndClose();
    await answer({ outcome: refusedWith("APPROVAL_OUTCOME_UNKNOWN") });
    const [row] = await rowsOf("u1", 1);
    expect(row.state).toBe("noWordBack");
  });

  it("that expired is a did-not-land card and no row", async () => {
    const { answer } = mount();
    await pressSetAndClose();
    await answer({ outcome: refusedWith("STAGED_WRITE_EXPIRED") });
    await waitFor(() =>
      expect(expiredCardsOf("u1")).toMatchObject([{ kind: "opinion", name: "Salt maps of the coast road" }]),
    );
    expect(await listDidntSignRows("u1")).toEqual([]);
  });

  it("with no answer is asked after once: an approval on its way without a word is no word back", async () => {
    const read = vi.fn(async () => "unconfirmed" as const);
    const off = registerStanceFateReader(read);
    const { answer } = mount();
    await pressSetAndClose();
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    const [row] = await rowsOf("u1", 1);
    expect(row.state).toBe("noWordBack");
    expect(read.mock.calls).toEqual([["w-1", "u1"]]);
    off();
  });
});

describe("the fact that no approval of the act ever left this browser", () => {
  it("is on the row where every write says so", async () => {
    const { answer } = mount({ writes: ["w-1", "w-2"] });
    await pressSetAndClose();
    await answer({ outcome: LOST, results: [failedWrite("w-1", true), failedWrite("w-2", true)] });
    const [row] = await rowsOf("u1", 1);
    expect(row.approvalNeverLeft).toBe(true);
  });

  it("is not on it where one write does not say so", async () => {
    const { answer } = mount({ writes: ["w-1", "w-2"] });
    await pressSetAndClose();
    await answer({ outcome: LOST, results: [failedWrite("w-1", true), failedWrite("w-2")] });
    const [row] = await rowsOf("u1", 1);
    expect(row.approvalNeverLeft).toBeUndefined();
  });

  it("is not on it where a write has no answer of its own", async () => {
    const { answer } = mount({ writes: ["w-1", "w-2"] });
    await pressSetAndClose();
    await answer({ outcome: LOST, results: [failedWrite("w-1", true)] });
    const [row] = await rowsOf("u1", 1);
    expect(row.approvalNeverLeft).toBeUndefined();
  });
});

describe("a walk-back whose dialog was closed while it signed", () => {
  it("that did not go through stands as a Walk-back row named for its target", async () => {
    const { answer } = mount({ options: STANDING });
    await pressWalkBack();
    await click("severance-cancel");
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    const [row] = await rowsOf("u1", 1);
    expect(row).toMatchObject({
      kind: "walkBack",
      name: "Salt maps of the coast road",
      mark: { kind: "cover", url: "https://media.test/salt.webp" },
      state: "failed",
      retry: { kind: "staged", writeIds: ["w-1"] },
    });
    expect(line()).toBeNull();
  });

  it("with nothing staged keeps the standing the reader confirmed", async () => {
    const { answer } = mount({ options: STANDING, writes: null });
    await pressWalkBack();
    await click("severance-cancel");
    await answer({ outcome: LOST });
    const [row] = await rowsOf("u1", 1);
    expect(row.retry).toMatchObject({
      kind: "unstaged",
      payload: { data: { act: { act: "walkBack", rawSum: { pDirected: 0.5, pInterest: 0.5 }, cost: 1 } } },
    });
  });

  it("made by a pick is a Walk-back too, and keeps the pick", async () => {
    const { answer } = mount({
      options: { seed: { "post-1": { records: [{ pDirected: -0.1, pInterest: -0.1 }] } } },
      writes: null,
    });
    await screen.findByText("−0.10 / −0.10");
    await pressSet();
    await click("severance-proceed");
    await click("severance-cancel");
    await answer({ outcome: LOST });
    const [row] = await rowsOf("u1", 1);
    expect(row).toMatchObject({
      kind: "walkBack",
      retry: {
        payload: { data: { act: { act: "pick", pick: { pDirected: 0.1, pInterest: 0.1 }, asked: "walkBack" } } },
      },
    });
  });

  it("that landed leaves no row", async () => {
    const { answer } = mount({ options: STANDING });
    await pressWalkBack();
    await click("severance-cancel");
    await answer({ outcome: TAKEN });
    expect(await screen.findByText(/You've walked this post back to nothing\./)).toBeInTheDocument();
    expect(await listDidntSignRows("u1")).toEqual([]);
  });
});

describe("a vouch whose pad was closed", () => {
  const vouch = (writes: readonly string[] | null = ["v-1"]) =>
    mount({
      writes,
      target: APPLICANT,
      subject: APPLICANT_SUBJECT,
      vouches: true,
      variant: { help: [], note: "note", onTaken: () => {} },
    });

  it("while it signed stands as a Vouch row naming the applicant, and keeps its application", async () => {
    const { answer } = vouch();
    await pressSetAndClose();
    await answer({ outcome: LOST, results: [failedWrite("v-1")] });
    const [row] = await rowsOf("u1", 1);
    expect(row).toMatchObject({
      kind: "vouch",
      name: "@rafa",
      mark: { kind: "person", handle: "rafa", avatarUrl: null },
      state: "failed",
      retry: {
        kind: "staged",
        writeIds: ["v-1"],
        payload: { data: { node: NODE, act: { act: "vouch", applicationId: "app-1" } } },
      },
    });
  });

  it("after its signing failed on the open pad stands as a row where the approval was taken", async () => {
    const { answer } = vouch();
    await pressSet();
    await answer({ outcome: LOST, results: [failedWrite("v-1", true)] });
    expect(await screen.findByTestId(`${PREFIX}-pad-failed`)).toBeInTheDocument();
    expect(await listDidntSignRows("u1")).toEqual([]);
    await click(`${PREFIX}-cancel`);
    const [row] = await rowsOf("u1", 1);
    expect(row).toMatchObject({ kind: "vouch", state: "failed", approvalNeverLeft: true });
  });

  it("where the server refused the approval itself leaves no row, since a Retry would send it again", async () => {
    const { answer } = vouch(null);
    await pressSetAndClose();
    await answer({ outcome: refusedWith("BAD_INPUT") });
    expect(await listDidntSignRows("u1")).toEqual([]);
  });

  it("that landed leaves no row", async () => {
    const { answer } = vouch();
    await pressSetAndClose();
    await answer({ outcome: TAKEN });
    expect(await listDidntSignRows("u1")).toEqual([]);
  });
});

describe("a pad closed after its failure was said on it", () => {
  it("leaves a row where the approval got no word back", async () => {
    const { answer } = mount();
    await pressSet();
    await answer({ outcome: refusedWith("APPROVAL_OUTCOME_UNKNOWN") });
    await screen.findByTestId(`${PREFIX}-pad-failed`);
    await click(`${PREFIX}-cancel`);
    const [row] = await rowsOf("u1", 1);
    expect(row).toMatchObject({ kind: "opinion", state: "noWordBack" });
  });

  it("leaves none where the act did not go through: the reader saw it fail and let it go", async () => {
    const { answer } = mount();
    await pressSet();
    await answer({ outcome: LOST, results: [failedWrite("w-1", true)] });
    await click(`${PREFIX}-cancel`);
    await act(async () => stanceRowsSettledForTests());
    expect(await listDidntSignRows("u1")).toEqual([]);
  });
});

describe("what stays as it was", () => {
  it("an open pad says its own failure, with its Retry, and no row stands", async () => {
    const { answer } = mount();
    await pressSet();
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    expect(await screen.findByTestId(`${PREFIX}-pad-failed`)).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-set`)).toHaveTextContent("Retry");
    expect(await listDidntSignRows("u1")).toEqual([]);
  });

  it("a hold that did not sign keeps its line on the target's row", async () => {
    const { answer } = mount();
    const anchor = await screen.findByTestId(PREFIX);
    fireEvent.pointerDown(anchor, { pointerId: 1, clientX: 0, clientY: 0 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, LONG_PRESS_MS + 50));
    });
    await act(async () => {
      fireEvent.pointerUp(anchor, { pointerId: 1 });
      fireEvent.click(anchor);
    });
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    await waitFor(() => expect(line()).toHaveTextContent("That didn't sign."));
    expect(await listDidntSignRows("u1")).toEqual([]);
  });

  it("a target the page cannot name keeps its line", async () => {
    const { answer } = mount({ subject: null });
    await pressSetAndClose();
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    await waitFor(() => expect(line()).toHaveTextContent("That didn't sign."));
    expect(await listDidntSignRows("u1")).toEqual([]);
  });
});

describe("a standing row whose own signing lands from the pad", () => {
  it("leaves, and another act's row toward the target stays", async () => {
    const row = {
      kind: "opinion" as const,
      name: POST_SUBJECT.name,
      mark: POST_SUBJECT.mark,
      pressedAt: 1,
    };
    await addDidntSignRow("u1", { ...row, retry: { kind: "staged", writeIds: ["w-1"], expectation: EXPECTED } });
    await addDidntSignRow("u1", { ...row, retry: { kind: "staged", writeIds: ["w-9"], expectation: EXPECTED } });
    const { answer } = mount();
    await pressSet();
    await answer({ outcome: TAKEN, results: [{ kind: "done", id: "w-1", state: "RELAYING" }] });
    const [left] = await rowsOf("u1", 1);
    expect(left.retry).toMatchObject({ writeIds: ["w-9"] });
  });
});

describe("F1: one act is one row (SigningAfterClose.md:27; DidntSign.md:33)", () => {
  it("the pad's Set lands: every older row of the same pick leaves, staged or not; another pick's and another account's stay", async () => {
    await addDidntSignRow("u1", unstagedRow(pickOf(DEFAULT_PICK)));
    await addDidntSignRow("u1", stagedRow(pickOf(DEFAULT_PICK), "w-before-reload"));
    await addDidntSignRow("u1", unstagedRow(pickOf(OTHER_PICK)));
    await addDidntSignRow("u2", unstagedRow(pickOf(DEFAULT_PICK)));
    const { answer } = mount();
    await pressSet();
    await answer({ outcome: TAKEN, results: [{ kind: "done", id: "w-1", state: "RELAYING" }] });
    const left = await settledRows();
    expect(left).toHaveLength(1);
    expect(left[0].retry).toMatchObject({ payload: { data: { act: { pick: OTHER_PICK } } } });
    expect(await listDidntSignRows("u2")).toHaveLength(1);
  });

  it("a walk-back lands: an older walk-back's row leaves whatever it netted, an opinion's stays", async () => {
    await addDidntSignRow(
      "u1",
      unstagedRow({ act: "walkBack", rawSum: { pDirected: 0.9, pInterest: 0.2 }, cost: 2 }, "walkBack"),
    );
    await addDidntSignRow("u1", unstagedRow(pickOf(OTHER_PICK)));
    const { answer } = mount({ options: STANDING });
    await pressWalkBack();
    await answer({ outcome: TAKEN });
    expect(await settledRows()).toMatchObject([{ kind: "opinion" }]);
  });

  it("a hold lands: the row of the same pick leaves", async () => {
    await addDidntSignRow("u1", unstagedRow(pickOf(DEFAULT_PICK)));
    const { answer } = mount();
    const anchor = await screen.findByTestId(PREFIX);
    fireEvent.pointerDown(anchor, { pointerId: 1, clientX: 0, clientY: 0 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, LONG_PRESS_MS + 50));
    });
    await act(async () => {
      fireEvent.pointerUp(anchor, { pointerId: 1 });
      fireEvent.click(anchor);
    });
    await answer({ outcome: TAKEN });
    expect(await settledRows()).toEqual([]);
  });

  it("an earlier pick lands in this one's place: its rows leave, and the pick that was not signed keeps its own", async () => {
    await addDidntSignRow("u1", unstagedRow(pickOf(DEFAULT_PICK)));
    await addDidntSignRow("u1", unstagedRow(pickOf(OTHER_PICK)));
    const { answer } = mount();
    await pressSet();
    await answer({
      outcome: { kind: "success", value: { records: 1, landed: [{ target: POST, pick: OTHER_PICK }] } },
    });
    const left = await settledRows();
    expect(left).toHaveLength(1);
    expect(left[0].retry).toMatchObject({ payload: { data: { act: { pick: DEFAULT_PICK } } } });
  });

  it("an earlier pick whose approval got no word back keeps its row: nothing says it was taken", async () => {
    await addDidntSignRow("u1", stagedRow(pickOf(OTHER_PICK), "w-unconfirmed"));
    const { answer } = mount();
    await pressSet();
    await answer({
      outcome: {
        kind: "success",
        value: { records: 1, landed: [{ target: POST, pick: OTHER_PICK }], unconfirmed: true },
      },
    });
    expect(await settledRows()).toHaveLength(1);
  });

  it("two presses of the same act that staged nothing leave one row", async () => {
    const { answer } = mount({ writes: null });
    await pressSetAndClose();
    await answer({ outcome: LOST });
    await pressSetAndClose();
    await answer({ outcome: LOST });
    expect(await settledRows()).toHaveLength(1);
  });

  it("the row that knows more stays: an older staged one over a new one with nothing staged", async () => {
    await addDidntSignRow("u1", stagedRow(pickOf(DEFAULT_PICK), "w-older"));
    await addDidntSignRow("u1", unstagedRow(pickOf(OTHER_PICK)));
    const { answer } = mount({ writes: null });
    await pressSetAndClose();
    await answer({ outcome: LOST });
    const left = await settledRows();
    expect(left).toHaveLength(2);
    expect(left.filter((row) => row.retry.kind === "staged")).toMatchObject([{ retry: { writeIds: ["w-older"] } }]);
  });

  it("while the row's own Retry signs the act, the pad's Set of it signs nothing beside it", async () => {
    const id = await addDidntSignRow("u1", unstagedRow(pickOf(DEFAULT_PICK)));
    const [row] = await listDidntSignRows("u1");
    expect(row.id).toBe(id);
    const hooks = stanceKindHooks({ activeAccount: () => "u1", data: createStubStanceData() });
    const release = hooks.signing?.(row, "u1");
    const { pressed } = mount();
    await pressSet();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(pressed()).toBe(0);
    release?.();
    await click(`${PREFIX}-set`);
    await waitFor(() => expect(pressed()).toBe(1));
  });
});

describe("F3: writes the server says were taken are never asked for the reader's next act", () => {
  it("a closed act without an answer, found taken: its writes are spent, and its older rows leave", async () => {
    await addDidntSignRow("u1", unstagedRow(pickOf(DEFAULT_PICK)));
    fate = "taken";
    const { answer } = mount({ writes: ["w-found-taken"] });
    await pressSetAndClose();
    await answer({ outcome: LOST, results: [failedWrite("w-found-taken")] });
    expect(await settledRows()).toEqual([]);
    expect(spentFromRow({ node: NODE, writes: ["w-found-taken"], intent: "" })).toBe(true);
  });

  it("the same where the failure was said on the pad and the pad closed after", async () => {
    fate = "taken";
    const { answer } = mount({ writes: ["w-taken-late"] });
    await pressSet();
    await answer({ outcome: LOST, results: [failedWrite("w-taken-late")] });
    await click(`${PREFIX}-cancel`);
    expect(await settledRows()).toEqual([]);
    expect(spentFromRow({ node: NODE, writes: ["w-taken-late"], intent: "" })).toBe(true);
  });
});

describe("F4: the fact is never stored from an answer older than the row", () => {
  it("a vouch's failed pad closed late keeps no fact the server cannot confirm", async () => {
    fate = "unknown";
    const { answer } = mount({
      writes: ["v-late"],
      target: APPLICANT,
      subject: APPLICANT_SUBJECT,
      vouches: true,
      variant: { help: [], note: "note", onTaken: () => {} },
    });
    await pressSet();
    await answer({ outcome: LOST, results: [failedWrite("v-late", true)] });
    await click(`${PREFIX}-cancel`);
    const [row] = await rowsOf("u1", 1);
    expect(row).toMatchObject({ kind: "vouch", state: "failed" });
    expect(row.approvalNeverLeft).toBeUndefined();
  });
});

describe("F2: an approval that may have left reads so (PadFailed.md:63; DidntSign.md:61)", () => {
  it("closed before its answer, offline: no word back", async () => {
    fate = "unknown";
    const { answer } = mount();
    await pressSetAndClose();
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    expect(await rowsOf("u1", 1)).toMatchObject([{ state: "noWordBack" }]);
  });

  it("closed after its failure was said on the pad, offline: the same row", async () => {
    fate = "unknown";
    const { answer } = mount();
    await pressSet();
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    await click(`${PREFIX}-cancel`);
    expect(await rowsOf("u1", 1)).toMatchObject([{ kind: "opinion", state: "noWordBack" }]);
  });

  it("an approval that never left stays a plain failure, offline too", async () => {
    fate = "unknown";
    const { answer } = mount();
    await pressSetAndClose();
    await answer({ outcome: LOST, results: [failedWrite("w-1", true)] });
    expect(await rowsOf("u1", 1)).toMatchObject([{ state: "failed", approvalNeverLeft: true }]);
  });

  const lostApproval = () =>
    mount({
      writes: null,
      target: APPLICANT,
      subject: APPLICANT_SUBJECT,
      vouches: true,
      variant: { help: [], note: "note", onTaken: () => {} },
    });

  it("a vouch whose approval request got no answer leaves its row when its pad is closed", async () => {
    const { answer } = lostApproval();
    await pressSet();
    await answer({ outcome: LOST });
    await click(`${PREFIX}-cancel`);
    expect(await rowsOf("u1", 1)).toMatchObject([
      {
        kind: "vouch",
        state: "failed",
        retry: { kind: "unstaged", payload: { data: { node: NODE, act: { act: "vouch", applicationId: "app-1" } } } },
      },
    ]);
  });

  it("and still does where the next press is told the application is approved already", async () => {
    const { answer } = lostApproval();
    await pressSet();
    await answer({ outcome: LOST });
    await click(`${PREFIX}-set`);
    await click(`${PREFIX}-cancel`);
    await answer({ outcome: refusedWith("BAD_INPUT") });
    expect(await rowsOf("u1", 1)).toMatchObject([{ kind: "vouch", retry: { kind: "unstaged" } }]);
  });

  it("an act that landed from elsewhere meanwhile leaves no row when its pad is closed", async () => {
    fate = "unknown";
    const { answer } = mount();
    await pressSet();
    await answer({ outcome: LOST, results: [failedWrite("w-1")] });
    await act(async () => {
      await stanceActsLanded("u1", [{ target: POST, act: pickOf(DEFAULT_PICK) }]);
    });
    await click(`${PREFIX}-cancel`);
    expect(await settledRows()).toEqual([]);
  });

  it("a vouch whose approval was refused leaves none when its pad is closed", async () => {
    const { answer } = lostApproval();
    await pressSet();
    await answer({ outcome: refusedWith("RATE_LIMITED") });
    await click(`${PREFIX}-cancel`);
    expect(await settledRows()).toEqual([]);
  });

  it("F5b: one closed while it signed and refused for a passing reason stands with its Retry", async () => {
    const { answer } = lostApproval();
    await pressSetAndClose();
    await answer({ outcome: refusedWith("RATE_LIMITED") });
    expect(await rowsOf("u1", 1)).toMatchObject([{ kind: "vouch", retry: { kind: "unstaged" } }]);
  });
});
