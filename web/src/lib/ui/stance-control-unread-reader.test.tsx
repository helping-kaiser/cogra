// A STANCE PRESSED WHILE NOBODY KNOWS THE READER (ApplicantFeed.md:73, :75). The
// session's account read failed, or is still out, so the face looks a member's;
// an applicant's act must not be staged by it all the same. Every commit asks
// first who reads, and an applicant is told what a known one is.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import { readerState, settleReaderState, type ReaderAccountState } from "@/lib/session/reader-state";
import { createTokenStore } from "@/lib/session/token-store";
import { AccountPreferencesSync } from "@/lib/settings/account-preferences-sync";
import { TAP_DEFAULT } from "@/lib/stance/model";
import { writeStanceTaught } from "@/lib/stance/stance-coach";
import type { StanceTargetRef } from "@/lib/stance/stance-data";
import { createStubStanceData, type StubStanceOptions } from "@/lib/stance/stub-stance-data";
import { accountRead } from "@/test/account-read";
import { switchInAnotherTab } from "@/test/another-tab";
import { settleFetches } from "@/test/fetch";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { CarriedSnackbar } from "./carried-snackbar";
import { StanceControl } from "./stance-control";

const TARGET: StanceTargetRef = { id: "post-1", kind: "post", label: "this post" };
const PREFIX = "stance-post-1";
const A = "acct-a";
const B = "acct-b";
const LOCKED = "You can give your opinion once you're in.";

const server = startMswServer(
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: `fresh-${id}`,
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id },
          },
          userErrors: [],
        },
      },
    });
  }),
);

beforeEach(() => {
  writeStanceTaught();
});

const control = () => screen.getByTestId(PREFIX);
const pad = () => screen.queryByTestId(`${PREFIX}-pad`);
const rowLine = () => screen.queryByTestId(`${PREFIX}-row-line`);
const carried = () => screen.queryByTestId("carried-snackbar");
const press = (testId: string) => act(async () => void fireEvent.click(screen.getByTestId(testId)));

type AccountRead = ReturnType<typeof accountRead>;

/** The face, `reader` being what the session's one account read came to, and `me` what the server says of it now. */
async function draw(
  me: AccountRead,
  {
    reader = null,
    vouchesIn = false,
    options = {},
    synced = false,
  }: {
    reader?: ReaderAccountState | "UNSETTLED" | null;
    vouchesIn?: boolean;
    options?: StubStanceOptions;
    /** The root layout's own read stands beside the face, as it does on every page. */
    synced?: boolean;
  } = {},
) {
  server.use(me.handler);
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const data = createStubStanceData(options);
  renderWithProviders(
    <>
      {synced && <AccountPreferencesSync />}
      <StanceControl target={TARGET} testIdPrefix={PREFIX} vouchesIn={vouchesIn} />
      <CarriedSnackbar />
    </>,
    { store, stanceData: data, reader },
  );
  await act(async () => {});
  return data;
}

async function openPad() {
  await act(async () => {
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerUp(control(), { pointerId: 1 });
    fireEvent.click(control());
  });
  await waitFor(() => expect(pad()).toBeInTheDocument());
}

/** Holds the face until `reached`: the hold signs under the finger, before the lift. */
async function holdUntil(reached: () => void) {
  fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
  await waitFor(reached, { timeout: 3000 });
  await act(async () => {
    fireEvent.pointerUp(control(), { pointerId: 1 });
    fireEvent.click(control());
  });
}

/** What the face answers a known applicant with, and nothing staged. */
async function toldAsAnApplicant(data: Awaited<ReturnType<typeof draw>>) {
  await waitFor(() => expect(carried()).toHaveTextContent(LOCKED));
  await act(() => settleFetches());
  expect(data.sent).toEqual([]);
  expect(data.severed).toEqual([]);
  expect(pad()).toBeNull();
  expect(rowLine()).toBeNull();
  expect(control().className).toContain("opacity-[var(--state-disabled)]");
}

describe("an open pad's Set, the account read unanswered", () => {
  it("stages nothing for an applicant, who is told as a known one is", async () => {
    const me = accountRead(() => "APPLICANT");
    const data = await draw(me);
    // The tap opens the pad and stages nothing, so it asks nothing.
    await openPad();
    expect(me.asked).toEqual([]);
    await press(`${PREFIX}-set`);
    await toldAsAnApplicant(data);
    expect(me.asked).toEqual([A]);
  });

  it("stages nothing while the answer is out, nor once it says applicant", async () => {
    const me = accountRead(() => "APPLICANT");
    const data = await draw(me);
    await openPad();
    me.hold();
    await press(`${PREFIX}-set`);
    await waitFor(() => expect(me.asked).toEqual([A]));
    expect(data.sent).toEqual([]);
    await act(async () => me.answer());
    await toldAsAnApplicant(data);
  });

  it("keeps the pad under the no-answer line where the server does not say, and Retry asks again", async () => {
    let state: ReaderAccountState | null = null;
    const me = accountRead(() => state);
    const data = await draw(me);
    await openPad();
    await press(`${PREFIX}-set`);
    expect(await screen.findByTestId(`${PREFIX}-pad-failed`)).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByTestId(`${PREFIX}-set`)).toHaveTextContent("Retry");
    expect(data.sent).toEqual([]);
    state = "MEMBER";
    await press(`${PREFIX}-set`);
    await waitFor(() => expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]));
    expect(me.asked).toEqual([A, A]);
  });

  it("never lays the first account's answer on the one that came meanwhile", async () => {
    const me = accountRead((account) => (account === A ? "APPLICANT" : "MEMBER"));
    const data = await draw(me);
    await openPad();
    me.hold();
    await press(`${PREFIX}-set`);
    await waitFor(() => expect(me.asked).toEqual([A]));
    switchInAnotherTab(B);
    // The root layout's read, begun for the account that came.
    act(() => settleReaderState(null, B));
    await act(async () => me.answer());
    await act(() => settleFetches());
    expect(readerState()).toEqual({ settled: true, accountState: null, account: B });
    expect(data.sent).toEqual([]);
    expect(carried()).toBeNull();
    expect(control().className).not.toContain("opacity-[var(--state-disabled)]");
  });
});

describe("an open pad's Set, the session's own read still out", () => {
  it("stages nothing before the read answers, nor once it says applicant", async () => {
    const me = accountRead(() => "APPLICANT");
    me.hold();
    const data = await draw(me, { reader: "UNSETTLED", synced: true });
    await openPad();
    await press(`${PREFIX}-set`);
    await waitFor(() => expect(me.asked.length).toBeGreaterThan(0));
    expect(readerState().settled).toBe(false);
    expect(data.sent).toEqual([]);
    await act(async () => me.answer());
    await toldAsAnApplicant(data);
  });

  it("goes on by itself once the read says member", async () => {
    const me = accountRead(() => "MEMBER");
    me.hold();
    const data = await draw(me, { reader: "UNSETTLED", synced: true });
    await openPad();
    await press(`${PREFIX}-set`);
    await waitFor(() => expect(me.asked.length).toBeGreaterThan(0));
    expect(data.sent).toEqual([]);
    await act(async () => me.answer());
    await waitFor(() => expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]));
    expect(carried()).toBeNull();
  });
});

describe("a hold on the face, the account read unanswered", () => {
  it("signs nothing for an applicant, who is told as a known one is", async () => {
    const me = accountRead(() => "APPLICANT");
    const data = await draw(me);
    await holdUntil(() => expect(me.asked).toEqual([A]));
    await toldAsAnApplicant(data);
  });

  it("says on the row that it didn't sign where the server does not say, and Retry asks again", async () => {
    let state: ReaderAccountState | null = null;
    const me = accountRead(() => state);
    const data = await draw(me);
    await holdUntil(() => expect(me.asked).toEqual([A]));
    await waitFor(() => expect(rowLine()).toHaveTextContent("That didn't sign."));
    expect(data.sent).toEqual([]);
    state = "APPLICANT";
    await press(`${PREFIX}-row-line-retry`);
    await toldAsAnApplicant(data);
    expect(me.asked).toEqual([A, A]);
  });
});

describe("a walk-back confirmed, the account read unanswered", () => {
  const STOOD = { seed: { "post-1": { records: [{ pDirected: 0.55, pInterest: 0.2 }] } } };

  async function asked(me: AccountRead) {
    const data = await draw(me, { options: STOOD });
    await openPad();
    await press(`${PREFIX}-sever`);
    expect(screen.getByTestId("severance-confirm")).toBeInTheDocument();
    return data;
  }

  it("stages nothing for an applicant, the dialog and the pad gone with it", async () => {
    const me = accountRead(() => "APPLICANT");
    const data = await asked(me);
    await press("severance-proceed");
    await toldAsAnApplicant(data);
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
  });

  it("keeps the dialog under the no-answer line where the server does not say", async () => {
    const me = accountRead(() => null);
    const data = await asked(me);
    await press("severance-proceed");
    await waitFor(() => expect(screen.getByTestId("severance-confirm")).toHaveTextContent("That didn't send. Try again."));
    expect(data.severed).toEqual([]);
  });
});

describe("the dialog Set's tap raised, closed while the account read is out", () => {
  // The default over this standing lands at zero, so Set's tap raises the
  // walk-back's dialog from the pad's own line and reads the landing behind it.
  const TO_ZERO = { seed: { "post-1": { records: [{ pDirected: -0.1, pInterest: -0.1 }] } } };

  it("reads the landing again at the row's Retry, and signs nothing where it moved", async () => {
    let state: ReaderAccountState | null = null;
    const me = accountRead(() => state);
    const data = await draw(me, { options: TO_ZERO });
    await openPad();
    await waitFor(() => expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent("This takes you back to zero."));
    await press(`${PREFIX}-set`);
    expect(screen.getByTestId("severance-confirm")).toBeInTheDocument();
    me.hold();
    await press("severance-proceed");
    await waitFor(() => expect(me.asked).toEqual([A]));
    await press("severance-cancel");
    await act(async () => me.answer());
    await waitFor(() => expect(rowLine()).toHaveTextContent("That didn't sign."));
    // The standing moves before the Retry.
    const project = data.project;
    let reads = 0;
    data.project = (target, _pick, options) => {
      reads += 1;
      return project(target, { pDirected: 1, pInterest: 1 }, options);
    };
    state = "MEMBER";
    await press(`${PREFIX}-row-line-retry`);
    await waitFor(() => expect(me.asked).toEqual([A, A]));
    await act(() => settleFetches());
    expect(data.sent).toEqual([]);
    expect(reads).toBe(1);
  });
});

describe("CONTROL: who is asked nothing", () => {
  it("a member already read signs at once, by Set and by the hold", async () => {
    const me = accountRead(() => "MEMBER");
    const data = await draw(me, { reader: "MEMBER" });
    await openPad();
    await press(`${PREFIX}-set`);
    await waitFor(() => expect(data.sent).toHaveLength(1));
    expect(me.asked).toEqual([]);
    expect(carried()).toBeNull();
  });

  // PR-103's carve-out: the vouch flow stays live (VouchAsk, ApprovePad).
  it("a face that vouches a newcomer in stays live for an applicant", async () => {
    const me = accountRead(() => "APPLICANT");
    const data = await draw(me, { vouchesIn: true });
    await openPad();
    await press(`${PREFIX}-set`);
    await waitFor(() => expect(data.sent).toHaveLength(1));
    expect(me.asked).toEqual([]);
  });
});
