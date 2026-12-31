// A COMMENT OR A REPLY PRESSED WHILE NOBODY KNOWS THE READER (ReplyEntry.md:25:
// "NEVER a comment stages"). The session's account read failed, or is still out,
// so the thread's doors stood open; an applicant's words must not be staged from
// behind them all the same.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ReplyTarget } from "@/lib/compose/reply-wizard";
import { readerState, settleReaderState, type ReaderAccountState } from "@/lib/session/reader-state";
import { createTokenStore } from "@/lib/session/token-store";
import { NO_ANSWER_LINE, NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { accountRead } from "@/test/account-read";
import { switchInAnotherTab } from "@/test/another-tab";
import { settleFetches } from "@/test/fetch";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { ReplyWizard } from "./reply-wizard-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const A = "acct-a";
const B = "acct-b";
const WORDS = "The third headland light is real.";

let prepared = 0;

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
  gqlLink.mutation("PrepareComment", () => {
    prepared += 1;
    return HttpResponse.json({
      data: {
        prepareComment: {
          __typename: "PrepareContentPayload",
          node: "comment-9",
          writes: [
            { __typename: "PreparedWrite", id: "w1", family: "REVIEW", canonicalProposal: "AA==", gcAfterEpochs: 3 },
          ],
          userErrors: [],
        },
      },
    });
  }),
);

beforeEach(async () => {
  prepared = 0;
  // An open wizard rides history entries, and jsdom's history outlives a test.
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});

const ON_THE_POST: ReplyTarget = {
  id: "p1",
  kind: "post",
  label: "The long way home",
  authorHandle: "ada",
  authorName: "Ada Okonkwo",
  avatarUrl: null,
  snippet: "The light does something at the third headland…",
};
const ON_A_COMMENT: ReplyTarget = {
  id: "c1",
  kind: "comment",
  label: "Tobias Lindqvist",
  authorHandle: "tobias",
  authorName: "Tobias Lindqvist",
  avatarUrl: null,
  snippet: "That stretch after the second bend…",
};

type AccountRead = ReturnType<typeof accountRead>;

/** The seal of written words, `reader` being what the session's one account read came to. */
async function atTheSeal(me: AccountRead, target: ReplyTarget, reader: ReaderAccountState | null) {
  server.use(me.handler);
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const sign = vi.fn(async () => [{ kind: "done" as const, id: "w1", state: "RELAYING" as const }]);
  const onSigned = vi.fn();
  const onLeave = vi.fn();
  renderWithProviders(
    <ReplyWizard
      target={target}
      store={fakeIdentityStore({ keyOnDevice: true })}
      onLeave={onLeave}
      onSigned={onSigned}
    />,
    { store, writeSigner: fakeWriteSigner({ sign }), reader },
  );
  fireEvent.change(screen.getByTestId("reply-words"), { target: { value: WORDS } });
  fireEvent.click(screen.getByTestId("reply-next"));
  await screen.findByTestId("reply-seal");
  // The composer's own read of the account, for the key's sake, is over: what
  // is asked from here on is the press's.
  await waitFor(() => expect(me.asked).toHaveLength(1));
  await act(() => settleFetches());
  me.asked.length = 0;
  return { sign, onSigned, onLeave };
}
const press = (testId = "reply-sign") => fireEvent.click(screen.getByTestId(testId));

describe.each([
  ["a comment on the post", ON_THE_POST],
  ["a reply to a comment", ON_A_COMMENT],
])("%s, the account read unanswered", (_what, target) => {
  // NetworkError.md:13: what the server's FORBIDDEN at the prepare reads.
  it("stages nothing for an applicant, who reads it didn't go through with Retry, and the words stay", async () => {
    const me = accountRead(() => "APPLICANT");
    const { sign, onSigned, onLeave } = await atTheSeal(me, target, null);
    press();
    await waitFor(() => expect(readerState()).toEqual({ settled: true, accountState: "APPLICANT", account: A }));
    await act(() => settleFetches());
    expect(screen.getByTestId("reply-transport-error")).toHaveTextContent(NOT_THROUGH_LINE);
    expect(screen.queryByTestId("reply-sign")).toBeNull();
    press("reply-retry");
    // The press takes the line down, so the one found is its own answer.
    expect(screen.queryByTestId("reply-transport-error")).toBeNull();
    expect(await screen.findByTestId("reply-transport-error")).toHaveTextContent(NOT_THROUGH_LINE);
    expect(screen.getByTestId("reply-retry")).toBeInTheDocument();
    // Known by now, so the Retry asks nothing more of the account.
    expect(me.asked).toEqual([A]);
    expect(prepared).toBe(0);
    expect(sign).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
    // A reply keeps no draft, so the composer never goes with what was written.
    expect(onLeave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("reply-back"));
    expect(await screen.findByTestId("reply-words")).toHaveValue(WORDS);
  });

  it("stages nothing while the answer is out, nor once it says applicant", async () => {
    const me = accountRead(() => "APPLICANT");
    const { sign } = await atTheSeal(me, target, null);
    me.hold();
    press();
    await waitFor(() => expect(me.asked).toEqual([A]));
    expect(prepared).toBe(0);
    await act(async () => me.answer());
    await waitFor(() => expect(readerState().accountState).toBe("APPLICANT"));
    await act(() => settleFetches());
    expect(prepared).toBe(0);
    expect(sign).not.toHaveBeenCalled();
  });

  it("says the no-answer line where the server does not say who reads, stages nothing, and Retry asks again", async () => {
    let state: ReaderAccountState | null = null;
    const me = accountRead(() => state);
    const { onSigned } = await atTheSeal(me, target, null);
    press();
    expect(await screen.findByTestId("reply-transport-error")).toHaveTextContent(NO_ANSWER_LINE);
    expect(prepared).toBe(0);
    state = "MEMBER";
    press("reply-retry");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(prepared).toBe(1);
    expect(me.asked).toEqual([A, A]);
  });

  it("never lays the first account's answer on the one that came meanwhile", async () => {
    const me = accountRead((account) => (account === A ? "APPLICANT" : "MEMBER"));
    const { sign } = await atTheSeal(me, target, null);
    me.hold();
    press();
    await waitFor(() => expect(me.asked).toEqual([A]));
    switchInAnotherTab(B);
    // The root layout's read, begun for the account that came.
    act(() => settleReaderState(null, B));
    await act(async () => me.answer());
    await act(() => settleFetches());
    expect(readerState()).toEqual({ settled: true, accountState: null, account: B });
    expect(prepared).toBe(0);
    expect(sign).not.toHaveBeenCalled();
  });

  it("CONTROL: a member already read is asked nothing, and signs once", async () => {
    const me = accountRead(() => "MEMBER");
    const { onSigned } = await atTheSeal(me, target, "MEMBER");
    press();
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(me.asked).toEqual([]);
    expect(prepared).toBe(1);
  });
});
