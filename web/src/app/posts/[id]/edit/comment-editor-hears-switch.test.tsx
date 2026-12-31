// A PRESS REFUSED FOR ANOTHER ACCOUNT'S TOKEN MAKES THE TAB HEAR THE SWITCH
// (SignOutConfirm.md:79). The comment's edit is A's and the token in hand is
// B's; the `storage` event that would drop it never comes in these tests. The
// refused press sends nothing, in any order, and the next one goes out as A.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CommentView } from "@/lib/api/content-api";
import type { IdentityStore } from "@/lib/identity/store";
import { tokenStore } from "@/lib/session/token-store";
import { switchInAnotherTab } from "@/test/another-tab";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore, holdKeyRead } from "@/test/identity";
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
import { CommentEditor } from "./comment-editor";

const PLAIN = "That didn't send. Try again.";
const SETTLING = "Your last change is still settling.";

/** Refuses the next prepare's token, running what happens elsewhere by then. */
let refusesNext: (() => void) | undefined;

const server = startMswServer(
  refreshes,
  gqlLink.query("CommentSelfMark", ({ variables }) =>
    HttpResponse.json({
      data: { comment: { __typename: "Comment", id: variables.id, sensitiveSelfMark: false, sensitiveReason: null } },
    }),
  ),
  gqlLink.mutation("PrepareTag", ({ variables }) => {
    const refused = refusesNext;
    refusesNext = undefined;
    refused?.();
    if (refused !== undefined) {
      return HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }] });
    }
    const { name } = variables.input as { name: string };
    return HttpResponse.json({
      data: {
        prepareTag: {
          __typename: "PreparePayload",
          writes: [
            {
              __typename: "PreparedWrite",
              id: `w-${name}`,
              family: "TAG",
              canonicalProposal: "cHJvcG9zYWw=",
              gcAfterEpochs: 8,
            },
          ],
          userErrors: [],
        },
      },
    });
  }),
);

let sent: string[];
let stopRecording: () => void;
beforeEach(() => {
  refusesNext = undefined;
  ({ sent, stop: stopRecording } = recordSent(server));
});
afterEach(() => {
  stopRecording();
  vi.restoreAllMocks();
  act(() => tokenStore.clear());
});

function comment(over: Record<string, unknown> = {}): CommentView {
  return {
    __typename: "Comment",
    id: "c1",
    content: { __typename: "ModeratedText", value: "The headland.", status: "NORMAL" },
    attachments: [],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    topics: [],
    referenceCount: 0,
    landing: { __typename: "Landing", state: "LANDED" },
    license: { __typename: "License", attribution: 0, provenance: 0 },
    ...over,
  } as unknown as CommentView;
}

/** The edit as A opens it. */
function openEdit({
  target = comment(),
  identity = fakeIdentityStore({ keyOnDevice: true }),
}: { target?: CommentView; identity?: IdentityStore } = {}) {
  signIn(A);
  const onSigned = vi.fn();
  const signer = fakeWriteSigner();
  renderWithProviders(
    <CommentEditor
      store={identity}
      comment={target}
      parentId={null}
      postId="p1"
      targetLabel="The long way home"
      onLeave={vi.fn()}
      onSigned={onSigned}
      onRemoved={vi.fn()}
      settlingPollMs={20}
    />,
    { store: tokenStore, writeSigner: signer },
  );
  return { onSigned, signer };
}

const commit = () => screen.getByTestId("commentEdit.sign");

async function addTag(name: string) {
  fireEvent.click(await screen.findByTestId("commentEdit.tags.add"));
  fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), { target: { value: name } });
  fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", name)));
  fireEvent.click(screen.getByTestId(byNode("tagPicker.done")));
}

/** A's edit with `tags` added, ready to be signed, and nothing of it sent yet. */
async function anEdit({ tags = ["tidepools"], identity }: { tags?: string[]; identity?: IdentityStore } = {}) {
  const edit = openEdit({ identity });
  for (const tag of tags) await addTag(tag);
  await waitFor(() => expect(commit()).toBeEnabled());
  await settle();
  sent.length = 0;
  return edit;
}

const retry = async () => fireEvent.click(await screen.findByTestId("commentEdit.fault.retry"));

describe("a press of the edit's account, with another account's token in hand", () => {
  it("is refused once where its own session is stored, and the next one goes out as it", async () => {
    const { signer, onSigned } = await anEdit();
    await holdBs(A);
    fireEvent.click(commit());
    expect(await screen.findByText(PLAIN)).toBeInTheDocument();
    await settle();
    expect(sent).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
    await retry();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent).toEqual([`RefreshSession of ${A}`, `ContentGraphIds as ${A}`, `PrepareTag as ${A}`]);
    expect(signer.sign).toHaveBeenCalledTimes(1);
  });

  it("sends no later request of the press that token stopped on a replay, and the next one goes out whole", async () => {
    const { signer, onSigned } = await anEdit({ tags: ["tidepools", "headlands"] });
    refusesNext = bsTokenOnTheReplay;
    fireEvent.click(commit());
    expect(await screen.findByText(PLAIN)).toBeInTheDocument();
    await settle();
    const first = [`ContentGraphIds as ${A}`, `PrepareTag as ${A}`, `RefreshSession of ${B}`];
    expect(sent).toEqual(first);
    expect(signer.sign).not.toHaveBeenCalled();
    await retry();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent).toEqual([
      ...first,
      `RefreshSession of ${A}`,
      `ContentGraphIds as ${A}`,
      `PrepareTag as ${A}`,
      `PrepareTag as ${A}`,
    ]);
  });

  it("is never sent where that account's session is stored: the tab is told, and the edit waits for its own", async () => {
    const { signer, onSigned } = await anEdit();
    await holdBs(A);
    storeUnheard(B);
    const told = wordsTold();
    fireEvent.click(commit());
    await settle();
    expect(told).toEqual([B]);
    // Its own token stays: it is the stored account's.
    expect(tokenInHand()).toBe(B);
    fireEvent.click(commit());
    await settle();
    expect(sent).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
    expect(screen.queryByText(PLAIN)).toBeNull();
    expect(commit()).toHaveTextContent("Sign the edit");
    // Nothing chosen is lost: its own account back, the edit goes on.
    switchInAnotherTab(A);
    fireEvent.click(commit());
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent).toEqual([`RefreshSession of ${A}`, `ContentGraphIds as ${A}`, `PrepareTag as ${A}`]);
  });

  it("is never sent where that session comes to be stored while the press reads the key, and the tab is told", async () => {
    const identity = fakeIdentityStore({ keyOnDevice: true });
    const { signer } = await anEdit({ identity });
    await holdBs(A);
    const key = holdKeyRead(identity);
    fireEvent.click(commit());
    await waitFor(() => expect(key.asked()).toBe(1));
    storeUnheard(B);
    const told = wordsTold();
    await act(() => key.answer());
    await settle();
    expect(told).toEqual([B]);
    expect(sent).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
  });

  it("is refused where nobody is stored, and no later press leaves with that token", async () => {
    const { signer } = await anEdit();
    await holdBs(null);
    fireEvent.click(commit());
    await settle();
    expect(sent).toEqual([]);
    expect(tokenInHand()).toBeNull();
    fireEvent.click(commit());
    await settle();
    expect(sent).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
  });
});

describe("controls: what tells the tab nothing", () => {
  it("control: a press with its own token", async () => {
    const { onSigned } = await anEdit();
    const hears = vi.spyOn(tokenStore, "hearSwitch");
    fireEvent.click(commit());
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent).toEqual([`ContentGraphIds as ${A}`, `PrepareTag as ${A}`]);
    expect(hears).not.toHaveBeenCalled();
  });

  it("control: a press with no token in hand", async () => {
    const { onSigned } = await anEdit();
    dropToken();
    expect(tokenInHand()).toBeNull();
    const hears = vi.spyOn(tokenStore, "hearSwitch");
    fireEvent.click(commit());
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent).toEqual([`RefreshSession of ${A}`, `ContentGraphIds as ${A}`, `PrepareTag as ${A}`]);
    expect(hears).not.toHaveBeenCalled();
  });

  it("control: a press whose refresh of an expired token of the other account's brings none", async () => {
    server.use(refreshRefused);
    await anEdit();
    await holdBs(A, { expired: true });
    const hears = vi.spyOn(tokenStore, "hearSwitch");
    fireEvent.click(commit());
    expect(await screen.findByText(PLAIN)).toBeInTheDocument();
    await settle();
    expect(sent).toEqual([`RefreshSession of ${A}`]);
    expect(hears).not.toHaveBeenCalled();
  });

  it("control: the reads of an edit that settles, asked again and again with that token in hand", async () => {
    server.use(
      gqlLink.query("CommentEditStanding", () =>
        HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: "c1",
              landing: { __typename: "Landing", state: "PENDING" },
              removal: null,
            },
          },
        }),
      ),
    );
    openEdit({ target: comment({ landing: { __typename: "Landing", state: "PENDING" } }) });
    await waitFor(() => expect(sent).toContain(`CommentEditStanding as ${A}`));
    await holdBs(A);
    sent.length = 0;
    const hears = vi.spyOn(tokenStore, "hearSwitch");
    await settle(200);
    expect(screen.getByText(SETTLING)).toBeInTheDocument();
    expect(sent).toEqual([]);
    expect(hears).not.toHaveBeenCalled();
    expect(tokenInHand()).toBe(B);
  });
});
