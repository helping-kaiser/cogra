// A PRESS REFUSED FOR ANOTHER ACCOUNT'S TOKEN MAKES THE TAB HEAR THE SWITCH
// (SignOutConfirm.md:79). The reply is A's and the token in hand is B's; the
// `storage` event that would drop it never comes in these tests. The refused
// press sends nothing, in any order, and the next one goes out as A.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReplyTarget } from "@/lib/compose/reply-wizard";
import { tokenStore } from "@/lib/session/token-store";
import { switchInAnotherTab } from "@/test/another-tab";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import {
  A,
  B,
  bsTokenOnTheReplay,
  dropToken,
  holdBs,
  recordSent,
  refreshes,
  refreshRefused,
  settle,
  signIn,
  storeUnheard,
  tokenInHand,
  wordsTold,
} from "@/test/unheard-switch";
import { ReplyWizard } from "./reply-wizard-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const PLAIN = "That didn't send. Try again.";

/** Refuses the next prepare's token, running what happens elsewhere by then. */
let refusesNext: (() => void) | undefined;

const server = startMswServer(
  refreshes,
  gqlLink.mutation("PrepareComment", () => {
    const refused = refusesNext;
    refusesNext = undefined;
    refused?.();
    if (refused !== undefined) {
      return HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }] });
    }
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

let sent: string[];
let stopRecording: () => void;
beforeEach(async () => {
  refusesNext = undefined;
  ({ sent, stop: stopRecording } = recordSent(server));
  // The wizard rides history entries, and jsdom's history outlives a test.
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});
afterEach(() => {
  stopRecording();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  act(() => tokenStore.clear());
});

const TARGET: ReplyTarget = {
  id: "p1",
  kind: "post",
  label: "The long way home",
  authorHandle: "ada",
  authorName: "Ada",
  avatarUrl: null,
  snippet: "The light.",
};

/** The reply as A opens it. */
function openReply() {
  signIn(A);
  const onSigned = vi.fn();
  const signer = fakeWriteSigner();
  renderWithProviders(
    <ReplyWizard
      target={TARGET}
      store={fakeIdentityStore({ keyOnDevice: true })}
      onLeave={vi.fn()}
      onSigned={onSigned}
    />,
    { store: tokenStore, writeSigner: signer },
  );
  return { onSigned, signer };
}

const press = (id: string) => fireEvent.click(screen.getByTestId(id));

/** A's reply at its seal, ready to be signed, and nothing of it sent yet. */
async function aReply() {
  const reply = openReply();
  fireEvent.change(screen.getByTestId("reply-words"), { target: { value: "Words of the first account." } });
  press("reply-next");
  await screen.findByTestId("reply-seal");
  await settle();
  sent.length = 0;
  return reply;
}

const didNotSend = async () => expect(await screen.findByTestId("reply-transport-error")).toHaveTextContent(PLAIN);

describe("a press of the reply's account, with another account's token in hand", () => {
  it("is refused once where its own session is stored, and the next one goes out as it", async () => {
    const { signer, onSigned } = await aReply();
    await holdBs(A);
    press("reply-sign");
    await didNotSend();
    await settle();
    expect(sent).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
    press("reply-retry");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(sent).toEqual([`RefreshSession of ${A}`, `ContentGraphIds as ${A}`, `PrepareComment as ${A}`]);
    expect(signer.sign).toHaveBeenCalledTimes(1);
  });

  it("sends no later request of the press that token stopped on a replay, and the next one goes out as it", async () => {
    const { signer, onSigned } = await aReply();
    refusesNext = bsTokenOnTheReplay;
    press("reply-sign");
    await didNotSend();
    await settle();
    const first = [`ContentGraphIds as ${A}`, `PrepareComment as ${A}`, `RefreshSession of ${B}`];
    expect(sent).toEqual(first);
    expect(signer.sign).not.toHaveBeenCalled();
    press("reply-retry");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(sent).toEqual([
      ...first,
      `RefreshSession of ${A}`,
      `ContentGraphIds as ${A}`,
      `PrepareComment as ${A}`,
    ]);
  });

  it("is never sent where that account's session is stored: the tab is told, and the reply waits for its own", async () => {
    const { signer, onSigned } = await aReply();
    await holdBs(A);
    storeUnheard(B);
    const told = wordsTold();
    press("reply-sign");
    await settle();
    expect(told).toEqual([B]);
    // Its own token stays: it is the stored account's.
    expect(tokenInHand()).toBe(B);
    press("reply-sign");
    await settle();
    expect(sent).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
    expect(screen.queryByTestId("reply-transport-error")).toBeNull();
    expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
    // Nothing written is lost: its own account back, the reply goes on.
    switchInAnotherTab(A);
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(sent).toEqual([`RefreshSession of ${A}`, `ContentGraphIds as ${A}`, `PrepareComment as ${A}`]);
  });

  it("is refused where nobody is stored, and no later press leaves with that token", async () => {
    const { signer } = await aReply();
    await holdBs(null);
    press("reply-sign");
    await didNotSend();
    await settle();
    expect(sent).toEqual([]);
    expect(tokenInHand()).toBeNull();
    press("reply-retry");
    await didNotSend();
    await settle();
    expect(sent).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
  });
});

describe("controls: what tells the tab nothing", () => {
  it("control: a press with its own token", async () => {
    const { onSigned } = await aReply();
    const hears = vi.spyOn(tokenStore, "hearSwitch");
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(sent).toEqual([`ContentGraphIds as ${A}`, `PrepareComment as ${A}`]);
    expect(hears).not.toHaveBeenCalled();
  });

  it("control: a press with no token in hand", async () => {
    const { onSigned } = await aReply();
    dropToken();
    expect(tokenInHand()).toBeNull();
    const hears = vi.spyOn(tokenStore, "hearSwitch");
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(sent).toEqual([`RefreshSession of ${A}`, `ContentGraphIds as ${A}`, `PrepareComment as ${A}`]);
    expect(hears).not.toHaveBeenCalled();
  });

  it("control: a press whose refresh of an expired token of the other account's brings none", async () => {
    server.use(refreshRefused);
    await aReply();
    await holdBs(A, { expired: true });
    const hears = vi.spyOn(tokenStore, "hearSwitch");
    press("reply-sign");
    await didNotSend();
    await settle();
    expect(sent).toEqual([`RefreshSession of ${A}`]);
    expect(hears).not.toHaveBeenCalled();
  });

  it("control: a picture that goes up by itself with that token in hand", async () => {
    // jsdom has no canvas and no WebP encoder, so the encode is stubbed whole.
    const encoded = vi.fn(async () => new Blob([new Uint8Array(8)], { type: "image/webp" }));
    vi.stubGlobal("createImageBitmap", async () => ({ width: 1200, height: 1500, close: () => {} }));
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext() {
          return { drawImage: () => {} };
        }
        convertToBlob = encoded;
      },
    );
    Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
    openReply();
    await settle();
    await holdBs(A);
    sent.length = 0;
    const hears = vi.spyOn(tokenStore, "hearSwitch");
    const input = await screen.findByTestId("reply-media-input");
    const file = new File([new Uint8Array([1, 2, 3])], "a.jpg", { type: "image/jpeg" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    fireEvent.change(input);
    await waitFor(() => expect(encoded).toHaveBeenCalled());
    await settle(200);
    expect(sent).toEqual([]);
    expect(hears).not.toHaveBeenCalled();
    expect(tokenInHand()).toBe(B);
  });
});
