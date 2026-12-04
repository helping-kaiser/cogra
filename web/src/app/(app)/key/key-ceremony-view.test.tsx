import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CeremonyAnswer, DeclineAnswer } from "@/lib/identity/key-ceremony";
import { createTokenStore } from "@/lib/session/token-store";
import { CarriedSnackbar, resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";
import { renderWithProviders } from "@/test/providers";
import { fakeCeremony, fakeFlow } from "@/test/registration";
import { KeyCeremonyView } from "./key-ceremony-view";

const CODE = "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE";

/** The ceremony up to its code screen, the code typed back and pressed. */
async function pressWith(answer: CeremonyAnswer, from: string | null = null) {
  const { flow } = fakeFlow();
  const confirm = vi.fn(() => Promise.resolve(answer));
  renderWithProviders(
    <>
      <KeyCeremonyView from={from} />
      <CarriedSnackbar />
    </>,
    {
      store: signedInStore(),
      ceremony: fakeCeremony({ prepareBackedKey: vi.fn(() => Promise.resolve({ code: CODE, confirm })) }),
      flow,
    },
  );
  fireEvent.click(screen.getByTestId("backup_accept"));
  fireEvent.click(screen.getByTestId("key_confirm_show"));
  fireEvent.change(await screen.findByTestId("recoveryCode.code.confirm.input"), { target: { value: CODE } });
  fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
  return { flow };
}

describe("KeyCeremonyView's press answers", () => {
  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
    resetCarriedSnackbarForTests();
  });

  // RecoveryCode.md:33: back where the ceremony began, under the snackbar.
  it.each([
    [null, "/"],
    ["settings", "/settings"],
  ])("from %s, a backed-up key returns to %s with Key made and backed up.", async (from, home) => {
    const { flow } = await pressWith({ kind: "backedUp" }, from);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(home));
    expect(flow.ensureAdvancing).toHaveBeenCalled();
    expect(await screen.findByTestId("carried-snackbar")).toHaveTextContent("Key made and backed up.");
  });

  // RecoveryCode.md:37, KeyCeremony.md:33: the feed opens; no line, no Retry.
  it("an attach refused for an approval meanwhile ends into the feed, saying nothing", async () => {
    const { flow } = await pressWith({ kind: "approvedMeanwhile" });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(flow.ensureAdvancing).toHaveBeenCalled();
    expect(screen.queryByTestId("backup_code_fault")).not.toBeInTheDocument();
    expect(screen.queryByText("Key made and backed up.")).not.toBeInTheDocument();
  });

  // RecoveryCode.md:41: the server answered, so the not-through line.
  it.each(["INTERNAL", "CHALLENGE_EXPIRED", "SIGNATURE_INVALID"] as const)(
    "an answered %s stands That didn't go through. Try again. and the code stays",
    async (code) => {
      await pressWith({ kind: "refused", errors: [{ message: "no", code, field: null }] });
      expect(await screen.findByTestId("backup_code_fault")).toHaveTextContent("That didn't go through. Try again.");
      expect(screen.getByTestId("recoveryCode.code.value")).toHaveTextContent(CODE);
      expect(replace).not.toHaveBeenCalled();
    },
  );
});

// KeyConfirm.md: the ask before the code.
describe("KeyCeremonyView's Ready to record your code?", () => {
  beforeEach(() => replace.mockClear());

  it("opens on Create my recovery code and shows no code before it is answered", () => {
    const ceremony = fakeCeremony();
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
    fireEvent.click(screen.getByTestId("backup_accept"));
    expect(screen.getByText("Ready to record your code?")).toBeInTheDocument();
    expect(screen.queryByTestId("recoveryCode.code.value")).not.toBeInTheDocument();
    expect(ceremony.prepareBackedKey).not.toHaveBeenCalled();
  });

  it("Cancel closes it onto the ceremony with nothing made", () => {
    const ceremony = fakeCeremony();
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
    fireEvent.click(screen.getByTestId("backup_accept"));
    fireEvent.click(screen.getByTestId("key_confirm_cancel"));
    expect(screen.queryByText("Ready to record your code?")).not.toBeInTheDocument();
    expect(screen.getByTestId("backup_accept")).toBeInTheDocument();
    expect(ceremony.prepareBackedKey).not.toHaveBeenCalled();
    expect(ceremony.createActorKey).not.toHaveBeenCalled();
  });

  it("Show my code opens the code screen of the board", async () => {
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony: fakeCeremony() });
    fireEvent.click(screen.getByTestId("backup_accept"));
    fireEvent.click(screen.getByTestId("key_confirm_show"));
    expect(await screen.findByTestId("recoveryCode.title")).toHaveTextContent("Your recovery code");
    expect(screen.getByTestId("recoveryCode.header")).toBeInTheDocument();
    expect(screen.getByTestId("recoveryCode.code")).toBeInTheDocument();
    expect(screen.getByTestId("recoveryCode.code.explainer")).toHaveTextContent(
      "This is the only way to restore your key.",
    );
  });
});

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
}));

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

describe("KeyCeremonyView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
  });

  it("accept prepares the key in memory and shows the code once", async () => {
    const ceremony = fakeCeremony();
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
    fireEvent.click(screen.getByTestId("backup_accept"));
    fireEvent.click(screen.getByTestId("key_confirm_show"));
    expect(await screen.findByTestId("recoveryCode.code.value")).toHaveTextContent(
      "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE",
    );
    expect(ceremony.prepareBackedKey).toHaveBeenCalledOnce();
    expect(replace).not.toHaveBeenCalled();
  });

  // facts-63 road 3: nothing this screen makes exists before the code is typed
  // back (KeyCeremony.md:17, RecoveryCode.md:33, :41) — so a tab closed while
  // the code shows leaves the account exactly as it stood.
  it("keeps, attaches and uploads nothing while the code is on screen", async () => {
    const ceremony = fakeCeremony();
    const { unmount } = renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
    fireEvent.click(screen.getByTestId("backup_accept"));
    fireEvent.click(screen.getByTestId("key_confirm_show"));
    await screen.findByTestId("recoveryCode.code.value");
    unmount();
    expect(ceremony.createActorKey).not.toHaveBeenCalled();
    expect(ceremony.attachActorKey).not.toHaveBeenCalled();
  });

  // RecoveryCode.md:39: a press that does not go through keeps the code and
  // the retry; the reader does not leave.
  it("keeps the code and the retry when the press does not go through", async () => {
    const confirm = vi.fn(() => Promise.resolve({ kind: "failed" as const, cause: new Error("net") }));
    const ceremony = fakeCeremony({
      prepareBackedKey: vi.fn(() => Promise.resolve({ code: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE", confirm })),
    });
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
    fireEvent.click(screen.getByTestId("backup_accept"));
    fireEvent.click(screen.getByTestId("key_confirm_show"));
    fireEvent.change(await screen.findByTestId("recoveryCode.code.confirm.input"), {
      target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" },
    });
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    expect(await screen.findByTestId("backup_code_fault")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByTestId("recoveryCode.code.value")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("the typed-back press confirms, pokes the loop and goes home", async () => {
    const { flow } = fakeFlow();
    const confirm = vi.fn(() => Promise.resolve({ kind: "backedUp" as const }));
    renderWithProviders(<KeyCeremonyView />, {
      store: signedInStore(),
      ceremony: fakeCeremony({
        prepareBackedKey: vi.fn(() => Promise.resolve({ code: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE", confirm })),
      }),
      flow,
    });
    fireEvent.click(screen.getByTestId("backup_accept"));
    fireEvent.click(screen.getByTestId("key_confirm_show"));

    // Nothing is dismissed until the code has left the screen.
    expect(await screen.findByTestId("recoveryCode.code.done")).toBeDisabled();
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    expect(confirm).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("recoveryCode.code.confirm.input"), {
      target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" },
    });
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(confirm).toHaveBeenCalledOnce();
    expect(flow.ensureAdvancing).toHaveBeenCalled();
  });

  it("traps the code screen: Back is absorbed, and leaving asks first", async () => {
    const pushState = vi.spyOn(window.history, "pushState");
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony: fakeCeremony() });

    // The offer screen is an ordinary surface; nothing is held.
    const early = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(early);
    expect(early.defaultPrevented).toBe(false);

    fireEvent.click(screen.getByTestId("backup_accept"));
    fireEvent.click(screen.getByTestId("key_confirm_show"));
    await screen.findByTestId("recoveryCode.code.value");

    // One entry the Back press can land on, and another put back for the next.
    // The trap is a passive effect, flushed by React's scheduler after the
    // code is already on screen — in Node that task races the setTimeout
    // findBy settles with, so wait for the effect itself, not the paint.
    await waitFor(() => expect(pushState).toHaveBeenCalledOnce());
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(pushState).toHaveBeenCalledTimes(2);

    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);

    pushState.mockRestore();
  });

  function decline() {
    fireEvent.click(screen.getByTestId("backup_decline"));
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
  }

  /** A declined key whose attach answers `answers` in turn, the last one repeating. */
  function declinedKey(...answers: DeclineAnswer[]) {
    let n = 0;
    const attach = vi.fn(() => Promise.resolve(answers[Math.min(n++, answers.length - 1)]!));
    return { publicKeyBase64: "cHVi", realizationAddress: "aa".repeat(20), attach };
  }

  const LOST: DeclineAnswer = { kind: "failed", cause: new Error("net") };

  // W-DECLINE-RETRY-REMINTS: the attach may have landed with its answer lost,
  // and an approval may have bound it since; a fresh mint would replace the
  // only copy of the bound key. The retry is the SAME key's attach.
  it("a failed attach on the declined offer surfaces, and the retry attaches the same key, never a new one", async () => {
    const key = declinedKey(LOST, { kind: "attached" });
    const ceremony = fakeCeremony({
      createActorKey: vi.fn(() => Promise.resolve(key)),
      attachActorKey: vi.fn(() => Promise.resolve(LOST as { kind: "failed"; cause: unknown })),
    });
    const { flow } = fakeFlow();
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony, flow });
    decline();
    expect(await screen.findByTestId("ceremony_attach_error")).toBeInTheDocument();
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(ceremony.createActorKey).toHaveBeenCalledOnce();
    expect(key.attach).toHaveBeenCalledTimes(2);
    expect(flow.ensureAdvancing).toHaveBeenCalled();
  });

  // KeyCeremony.md:33: approved meanwhile, the ceremony ends into the feed —
  // no fault line, no Retry.
  it("the declined offer's attach refused for an approval meanwhile ends into the feed, saying nothing", async () => {
    const ceremony = fakeCeremony({
      createActorKey: vi.fn(() => Promise.resolve(declinedKey({ kind: "approvedMeanwhile" }))),
    });
    const { flow } = fakeFlow();
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony, flow });
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(flow.ensureAdvancing).toHaveBeenCalled();
    expect(screen.queryByTestId("ceremony_attach_error")).not.toBeInTheDocument();
  });

  it("a key bound to another account gets its own explanation", async () => {
    const ceremony = fakeCeremony({
      createActorKey: vi.fn(() =>
        Promise.resolve(
          declinedKey({
            kind: "refused" as const,
            errors: [
              {
                message: "the key already belongs to another account",
                code: "ACTOR_KEY_IN_USE" as const,
                field: ["actorPubkey"],
              },
            ],
          }),
        ),
      ),
    });
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
    decline();
    expect(await screen.findByTestId("ceremony_key_in_use")).toBeInTheDocument();
    expect(screen.queryByTestId("ceremony_attach_error")).not.toBeInTheDocument();
  });

  it("decline asks for confirmation, then still mints and attaches", async () => {
    const key = declinedKey({ kind: "attached" });
    const ceremony = fakeCeremony({ createActorKey: vi.fn(() => Promise.resolve(key)) });
    const { flow } = fakeFlow();
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony, flow });
    fireEvent.click(screen.getByTestId("backup_decline"));
    expect(screen.getByTestId("backup_decline_consequence")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(ceremony.createActorKey).toHaveBeenCalledOnce();
    expect(key.attach).toHaveBeenCalledOnce();
    expect(ceremony.prepareBackedKey).not.toHaveBeenCalled();
    expect(flow.ensureAdvancing).toHaveBeenCalled();
  });

  it("cancelling the decline returns to the offer", () => {
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony: fakeCeremony() });
    fireEvent.click(screen.getByTestId("backup_decline"));
    fireEvent.click(screen.getByTestId("backup_decline_cancel"));
    expect(screen.queryByTestId("backup_decline_consequence")).not.toBeInTheDocument();
    expect(screen.getByTestId("backup_accept")).toBeInTheDocument();
  });

  it("bounces home when the key is already attached", () => {
    const { flow } = fakeFlow({
      kind: "awaitingApproval",
      emailVerified: true,
      keyAttached: true,
      keyOnDevice: true,
    });
    renderWithProviders(<KeyCeremonyView />, {
      store: signedInStore(),
      ceremony: fakeCeremony(),
      flow,
    });
    expect(replace).toHaveBeenCalledWith("/");
  });
});
