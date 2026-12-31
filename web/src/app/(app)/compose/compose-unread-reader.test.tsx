// A POST PRESSED WHILE NOBODY KNOWS THE READER (ApplicantFeed.md:77). The
// session's account read failed, or is still out, so the composer stands; an
// applicant's post must not be staged by it all the same. The whole page stands
// here: the real wizard in its route, which is what answers a known applicant.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { composeDraftStore } from "@/lib/compose/draft-store";
import { emptyWizard } from "@/lib/compose/wizard";
import { readerState, settleReaderState, type ReaderAccountState } from "@/lib/session/reader-state";
import { createTokenStore } from "@/lib/session/token-store";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { NO_ANSWER_LINE } from "@/lib/ui/error-messages";
import { accountRead } from "@/test/account-read";
import { switchInAnotherTab } from "@/test/another-tab";
import { byAnyTestId, byNode } from "@/test/data-node";
import { settleFetches } from "@/test/fetch";
import { fakeIdentityStore } from "@/test/identity";
import { echoedMedia } from "@/test/media-echo";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { ComposeRoute } from "./compose-route";

const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => {
  const router = { push, replace, prefetch: vi.fn(), back: vi.fn() };
  const params = new URLSearchParams();
  return { useRouter: () => router, useSearchParams: () => params, usePathname: () => "/compose" };
});
vi.mock("@/lib/api/media-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/media-api")>()),
  uploadDigestOf: async () => "ee".repeat(32),
}));

const A = "acct-a";
const B = "acct-b";
const LOCKED = "You can post once you're in.";

let prepared = 0;
let uploaded = 0;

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
  gqlLink.mutation("PreparePost", () => {
    prepared += 1;
    return HttpResponse.json({
      data: {
        preparePost: {
          __typename: "PrepareContentPayload",
          node: "post-1",
          writes: [
            { __typename: "PreparedWrite", id: "w1", family: "PUBLISH", canonicalProposal: "AA==", gcAfterEpochs: 3 },
          ],
          userErrors: [],
        },
      },
    });
  }),
  gqlLink.mutation("UploadMedia", () => {
    uploaded += 1;
    return HttpResponse.json({
      data: { uploadMedia: { __typename: "UploadMediaPayload", media: echoedMedia("m1"), userErrors: [] } },
    });
  }),
);

/** jsdom has no canvas and no WebP encoder, so the encode is stubbed whole. */
function installEncoder() {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1200, height: 1500, close: () => {} })),
  );
  class Canvas {
    constructor(
      public width: number,
      public height: number,
    ) {}
    getContext() {
      return { drawImage: () => {} };
    }
    async convertToBlob({ type }: { type: string }) {
      return new Blob([new Uint8Array(8) as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
}

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  installEncoder();
  prepared = 0;
  uploaded = 0;
  push.mockClear();
  replace.mockClear();
  // An open wizard rides history entries, and jsdom's history outlives a test.
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  return store;
}

/** The composer at its address; `reader` is what the session's one account read came to. */
function draw(reader: ReaderAccountState | null, store = signedIn()) {
  const sign = vi.fn(async () => [{ kind: "done" as const, id: "w1", state: "RELAYING" as const }]);
  renderWithProviders(
    <>
      <ComposeRoute store={fakeIdentityStore({ keyOnDevice: true })} />
      <CarriedSnackbar />
    </>,
    { store, writeSigner: fakeWriteSigner({ sign }), reader },
  );
  return sign;
}

type AccountRead = ReturnType<typeof accountRead>;

/** The composer's own read of the account, for the key's sake, is over: what is asked from here on is the press's. */
async function keyRead(me: AccountRead) {
  await waitFor(() => expect(me.asked).toHaveLength(1));
  await act(() => settleFetches());
  me.asked.length = 0;
}

/** The composer on a words post's seal, taken up from its draft. */
async function atTheSeal(me: AccountRead, reader: ReaderAccountState | null) {
  server.use(me.handler);
  // A draft is kept for the active account alone, so the session comes first.
  const store = signedIn();
  await composeDraftStore.save(
    { ...emptyWizard(), mode: "words", words: "Three weekends.", title: "Low tide", step: "seal" },
    A,
  );
  const sign = draw(reader, store);
  fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
  await screen.findByTestId("wizard-seal-acts");
  await keyRead(me);
  return sign;
}
const press = (testId = "wizard-sign") => fireEvent.click(screen.getByTestId(testId));

/** Where a known applicant at this address is taken, and what they are told. */
async function leftAsAnApplicant() {
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  expect(screen.getByTestId("carried-snackbar")).toHaveTextContent(LOCKED);
  expect(screen.queryByTestId("wizard-sign")).toBeNull();
}

describe("Sign and publish, the account read unanswered", () => {
  it("stages nothing for an applicant, who is answered as a known one is, the draft kept", async () => {
    const me = accountRead(() => "APPLICANT");
    const sign = await atTheSeal(me, null);
    press();
    await leftAsAnApplicant();
    await act(() => settleFetches());
    expect(prepared).toBe(0);
    expect(sign).not.toHaveBeenCalled();
    expect(me.asked).toEqual([A]);
    expect((await composeDraftStore.load(A))?.words).toBe("Three weekends.");
  });

  it("stages nothing while the answer is out, nor once it says applicant", async () => {
    const me = accountRead(() => "APPLICANT");
    const sign = await atTheSeal(me, null);
    me.hold();
    press();
    await waitFor(() => expect(me.asked).toEqual([A]));
    expect(prepared).toBe(0);
    await act(async () => me.answer());
    await leftAsAnApplicant();
    await act(() => settleFetches());
    expect(prepared).toBe(0);
    expect(sign).not.toHaveBeenCalled();
  });

  it("says the no-answer line where the server does not say who reads, stages nothing, and Retry asks again", async () => {
    let state: ReaderAccountState | null = null;
    const me = accountRead(() => state);
    const sign = await atTheSeal(me, null);
    press();
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(NO_ANSWER_LINE);
    expect(prepared).toBe(0);
    press("wizard-retry");
    await waitFor(() => expect(me.asked).toEqual([A, A]));
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(NO_ANSWER_LINE);
    expect(prepared).toBe(0);
    expect(replace).not.toHaveBeenCalled();
    state = "MEMBER";
    press("wizard-retry");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(prepared).toBe(1);
    expect(sign).toHaveBeenCalledOnce();
  });

  it("never lays the first account's answer on the one that came meanwhile", async () => {
    const me = accountRead((account) => (account === A ? "APPLICANT" : "MEMBER"));
    const sign = await atTheSeal(me, null);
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
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
  });
});

describe("CONTROL: Sign and publish by a member already read", () => {
  it("asks nothing of the account and publishes once", async () => {
    const me = accountRead(() => "MEMBER");
    await atTheSeal(me, "MEMBER");
    press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(me.asked).toEqual([]);
    expect(prepared).toBe(1);
  });
});

/** A picture picked and framed, up to the details, where its bytes go up. */
async function toTheDetails(me: AccountRead) {
  const input = await screen.findByTestId("wizard-file-input");
  await keyRead(me);
  const file = new File([new Uint8Array([1, 2, 3]) as BlobPart], "one.jpg", { type: "image/jpeg" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);
  const next = byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next");
  await waitFor(() => expect(screen.getByTestId(next)).toBeEnabled());
  fireEvent.click(screen.getByTestId(next));
  await act(async () => {});
  fireEvent.click(await screen.findByTestId(next));
}

describe("a picture's upload, the account read unanswered", () => {
  it("sends nothing for an applicant, who is answered as a known one is", async () => {
    const me = accountRead(() => "APPLICANT");
    server.use(me.handler);
    draw(null);
    await toTheDetails(me);
    await leftAsAnApplicant();
    await act(() => settleFetches());
    expect(uploaded).toBe(0);
  });

  it("reads as an upload that got no answer, and its Retry asks again", async () => {
    let state: ReaderAccountState | null = null;
    const me = accountRead(() => state);
    server.use(me.handler);
    draw(null);
    await toTheDetails(me);
    expect(await screen.findByTestId("wizard-upload-error")).toHaveTextContent("One picture didn't upload.");
    expect(uploaded).toBe(0);
    state = "MEMBER";
    press("wizard-upload-error-retry");
    await waitFor(() => expect(uploaded).toBe(1));
    await waitFor(() => expect(screen.queryByTestId("wizard-upload-error")).toBeNull());
    expect(me.asked).toEqual([A, A]);
  });

  it("CONTROL: a member already read is asked nothing, and the bytes go up", async () => {
    const me = accountRead(() => "MEMBER");
    server.use(me.handler);
    draw("MEMBER");
    await toTheDetails(me);
    expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
    await waitFor(() => expect(uploaded).toBe(1));
    expect(me.asked).toEqual([]);
  });
});
