import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CeremonyAnswer, DeclineAnswer } from "@/lib/identity/key-ceremony";
import { createTokenStore } from "@/lib/session/token-store";
import { createStubStanceData } from "@/lib/stance/stub-stance-data";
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
  fireEvent.click(screen.getByTestId("keyCeremony.create"));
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

  // RecoveryCode.md (jakob 2026-12-04, question 34; its place 2026-12-07,
  // ApplicantWaiting's `ending` = `void-code`): the slot held the key the
  // account already runs on, so the code just noted backs nothing — the
  // ceremony ends as for an attached key, back where it began, and says so.
  it.each([
    [null, "/"],
    ["settings", "/settings"],
  ])("from %s, a slot that already held the attached key returns to %s saying the code is void", async (from, home) => {
    await pressWith({ kind: "alreadyAttached" }, from);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(home));
    expect(screen.queryByTestId("backup_code_fault")).not.toBeInTheDocument();
    const snackbar = await screen.findByTestId("carried-snackbar");
    expect(snackbar).toHaveTextContent(
      "That code doesn't work for this account. You can make a new one in settings.",
    );
    expect(snackbar).not.toHaveTextContent("Key made and backed up.");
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
    fireEvent.click(screen.getByTestId("keyCeremony.create"));
    expect(screen.getByText("Ready to record your code?")).toBeInTheDocument();
    expect(screen.queryByTestId("recoveryCode.code.value")).not.toBeInTheDocument();
    expect(ceremony.prepareBackedKey).not.toHaveBeenCalled();
  });

  it("Cancel closes it onto the ceremony with nothing made", () => {
    const ceremony = fakeCeremony();
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
    fireEvent.click(screen.getByTestId("keyCeremony.create"));
    fireEvent.click(screen.getByTestId("key_confirm_cancel"));
    expect(screen.queryByText("Ready to record your code?")).not.toBeInTheDocument();
    expect(screen.getByTestId("keyCeremony.create")).toBeInTheDocument();
    expect(ceremony.prepareBackedKey).not.toHaveBeenCalled();
    expect(ceremony.createActorKey).not.toHaveBeenCalled();
  });

  it("Show my code opens the code screen of the board", async () => {
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony: fakeCeremony() });
    fireEvent.click(screen.getByTestId("keyCeremony.create"));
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
    resetCarriedSnackbarForTests();
  });

  it("accept prepares the key in memory and shows the code once", async () => {
    const ceremony = fakeCeremony();
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
    fireEvent.click(screen.getByTestId("keyCeremony.create"));
    fireEvent.click(screen.getByTestId("key_confirm_show"));
    expect(await screen.findByTestId("recoveryCode.code.value")).toHaveTextContent(
      "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE",
    );
    expect(ceremony.prepareBackedKey).toHaveBeenCalledOnce();
    expect(replace).not.toHaveBeenCalled();
  });

  // A making that throws shows no code, and the page's two controls answer
  // again. The throw itself leaves the press unhandled, so the test takes it.
  it("answers Not now and Create my recovery code again after the key's making throws", async () => {
    const cause = new Error("making failed");
    const ceremony = fakeCeremony();
    vi.mocked(ceremony.prepareBackedKey).mockRejectedValueOnce(cause);
    const rejections: unknown[] = [];
    const caught = (reason: unknown) => void rejections.push(reason);
    process.on("unhandledRejection", caught);
    try {
      renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
      fireEvent.click(screen.getByTestId("keyCeremony.create"));
      fireEvent.click(screen.getByTestId("key_confirm_show"));
      await waitFor(() => expect(rejections).toEqual([cause]));

      fireEvent.click(screen.getByTestId("keyCeremony.later"));
      expect(screen.getByTestId("key_decline")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("backup_decline_cancel"));

      fireEvent.click(screen.getByTestId("keyCeremony.create"));
      fireEvent.click(screen.getByTestId("key_confirm_show"));
      expect(await screen.findByTestId("recoveryCode.code.value")).toHaveTextContent(CODE);
      expect(ceremony.prepareBackedKey).toHaveBeenCalledTimes(2);
    } finally {
      process.off("unhandledRejection", caught);
    }
  });

  // facts-63 road 3: nothing this screen makes exists before the code is typed
  // back (KeyCeremony.md:17, RecoveryCode.md:33, :41) — so a tab closed while
  // the code shows leaves the account exactly as it stood.
  it("keeps, attaches and uploads nothing while the code is on screen", async () => {
    const ceremony = fakeCeremony();
    const { unmount } = renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
    fireEvent.click(screen.getByTestId("keyCeremony.create"));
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
    fireEvent.click(screen.getByTestId("keyCeremony.create"));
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
    fireEvent.click(screen.getByTestId("keyCeremony.create"));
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

    fireEvent.click(screen.getByTestId("keyCeremony.create"));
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
    fireEvent.click(screen.getByTestId("keyCeremony.later"));
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
  }

  /** A declined key whose attach answers `answers` in turn, the last one repeating. */
  function declinedKey(...answers: DeclineAnswer[]) {
    let n = 0;
    const attach = vi.fn(() => Promise.resolve(answers[Math.min(n++, answers.length - 1)]!));
    return { attach };
  }

  const LOST: DeclineAnswer = { kind: "failed", cause: new Error("net") };

  // W-DECLINE-RETRY-REMINTS: the attach may have landed with its answer lost,
  // and an approval may have bound it since; a fresh mint would replace the
  // only copy of the bound key. The retry is the SAME key's attach.
  it("a failed attach on the declined offer surfaces, and the retry attaches the same key, never a new one", async () => {
    const key = declinedKey(LOST, { kind: "attached" });
    const ceremony = fakeCeremony({ createActorKey: vi.fn(() => Promise.resolve(key)) });
    const { flow } = fakeFlow();
    renderWithProviders(<KeyCeremonyView />, {
      store: signedInStore(),
      ceremony,
      flow,
      stanceData: createStubStanceData({ noBackup: true }),
    });
    decline();
    expect(await screen.findByTestId("key_decline_line")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(ceremony.createActorKey).toHaveBeenCalledOnce();
    expect(key.attach).toHaveBeenCalledTimes(2);
    expect(flow.ensureAdvancing).toHaveBeenCalled();
  });

  // KeyCeremony.md:33, KeyDecline.md:21: approved meanwhile, the ceremony ends
  // into the feed — no fault line, no Retry, no snackbar.
  it("the declined offer's attach refused for an approval meanwhile ends into the feed, saying nothing", async () => {
    const ceremony = fakeCeremony({
      createActorKey: vi.fn(() => Promise.resolve(declinedKey({ kind: "approvedMeanwhile" }))),
    });
    const { flow } = fakeFlow();
    renderWithProviders(
      <>
        <KeyCeremonyView from="settings" />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), ceremony, flow },
    );
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(flow.ensureAdvancing).toHaveBeenCalled();
    expect(screen.queryByTestId("key_decline_line")).not.toBeInTheDocument();
    expect(screen.queryByTestId("carried-snackbar")).not.toBeInTheDocument();
  });

  it("a key bound to another account gets its own explanation in the dialog", async () => {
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
    expect(await screen.findByTestId("key_decline_line")).toHaveTextContent(
      "This device's signing key already belongs to another account.",
    );
  });

  // KeyDecline.md:5, :15: the dialog asks; the attach taken, the reader returns
  // where the ceremony began under the snackbar, the dialog never closing silently.
  it.each([
    [null, "/"],
    ["settings", "/settings"],
  ])("from %s, I accept the risk mints, attaches and returns to %s with the no-backup snackbar", async (from, home) => {
    const key = declinedKey({ kind: "attached" });
    const ceremony = fakeCeremony({ createActorKey: vi.fn(() => Promise.resolve(key)) });
    const { flow } = fakeFlow();
    renderWithProviders(
      <>
        <KeyCeremonyView from={from} />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), ceremony, flow, stanceData: createStubStanceData({ noBackup: true }) },
    );
    fireEvent.click(screen.getByTestId("keyCeremony.later"));
    expect(screen.getByText("Continue without a backup?")).toBeInTheDocument();
    expect(screen.getByTestId("key_decline")).toHaveTextContent(
      "Without a recovery code, losing this device means losing your key. Your sign-in survives, but no one — including CoGra — can bring the key back. You can still create a code later, from settings, while the key exists.",
    );
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith(home));
    expect(ceremony.createActorKey).toHaveBeenCalledOnce();
    expect(key.attach).toHaveBeenCalledOnce();
    expect(ceremony.prepareBackedKey).not.toHaveBeenCalled();
    expect(flow.ensureAdvancing).toHaveBeenCalled();
    expect(await screen.findByTestId("carried-snackbar")).toHaveTextContent(
      "Key made — no backup yet. You can make a code in settings.",
    );
  });

  // KeyDecline.md (jakob 2026-12-07, point 4 (c)): a decline over a key that
  // already has a backup reads `Key made and backed up.`, never the no-backup
  // line; a backup read that did not answer keeps the no-backup line.
  it.each([
    [false, "Key made and backed up."],
    [true, "Key made — no backup yet. You can make a code in settings."],
  ])("a decline whose account backup read says noBackup=%s ends with %s", async (noBackup, line) => {
    const ceremony = fakeCeremony({ createActorKey: vi.fn(() => Promise.resolve(declinedKey({ kind: "attached" }))) });
    renderWithProviders(
      <>
        <KeyCeremonyView />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), ceremony, stanceData: createStubStanceData({ noBackup }) },
    );
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    const snackbar = await screen.findByTestId("carried-snackbar");
    expect(snackbar).toHaveTextContent(line);
    if (!noBackup) expect(snackbar).not.toHaveTextContent("no backup yet");
  });

  it("a decline whose backup read did not answer keeps the no-backup line", async () => {
    const ceremony = fakeCeremony({ createActorKey: vi.fn(() => Promise.resolve(declinedKey({ kind: "attached" }))) });
    const stanceData = createStubStanceData();
    stanceData.keyBackedUp = () => Promise.resolve(null);
    renderWithProviders(
      <>
        <KeyCeremonyView />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), ceremony, stanceData },
    );
    decline();
    expect(await screen.findByTestId("carried-snackbar")).toHaveTextContent(
      "Key made — no backup yet. You can make a code in settings.",
    );
  });

  // KeyDecline.md:7: Go back is the filled answer, I accept the risk the quiet text button.
  it("the decline's safe answer is the filled one", () => {
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony: fakeCeremony() });
    fireEvent.click(screen.getByTestId("keyCeremony.later"));
    expect(screen.getByTestId("backup_decline_cancel")).toHaveTextContent("Go back");
    expect(screen.getByTestId("backup_decline_cancel").className).toContain("bg-primary");
    expect(screen.getByTestId("backup_decline_confirm")).toHaveTextContent("I accept the risk");
    expect(screen.getByTestId("backup_decline_confirm").className).not.toContain("bg-primary");
  });

  // KeyDecline.md:9, :11: Go back and Escape close onto the ceremony with nothing made.
  it.each([
    ["Go back", () => fireEvent.click(screen.getByTestId("backup_decline_cancel"))],
    ["Escape", () => fireEvent(screen.getByTestId("key_decline"), new Event("cancel", { cancelable: true }))],
  ])("%s closes the decline onto the offer with nothing made", (_, close) => {
    const ceremony = fakeCeremony();
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony });
    fireEvent.click(screen.getByTestId("keyCeremony.later"));
    close();
    expect(screen.queryByTestId("key_decline")).not.toBeInTheDocument();
    expect(screen.getByTestId("keyCeremony.create")).toBeInTheDocument();
    expect(ceremony.createActorKey).not.toHaveBeenCalled();
  });

  // KeyDecline.md:13: a second press is refused until the attach answers, and nothing dims.
  it("I accept the risk refuses a second press while the attach is out, and never dims", async () => {
    let answer: (a: DeclineAnswer) => void = () => {};
    const attach = vi.fn(() => new Promise<DeclineAnswer>((resolve) => (answer = resolve)));
    const ceremony = fakeCeremony({
      createActorKey: vi.fn(() => Promise.resolve({ attach })),
    });
    renderWithProviders(<KeyCeremonyView />, {
      store: signedInStore(),
      ceremony,
      stanceData: createStubStanceData({ noBackup: true }),
    });
    decline();
    await waitFor(() => expect(attach).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    fireEvent.click(screen.getByTestId("backup_decline_cancel"));
    expect(screen.getByTestId("backup_decline_confirm")).not.toBeDisabled();
    expect(screen.getByTestId("key_decline")).toBeInTheDocument();
    expect(attach).toHaveBeenCalledOnce();
    expect(ceremony.createActorKey).toHaveBeenCalledOnce();
    answer({ kind: "attached" });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  });

  // KeyDecline.md:17, :19: the dialog stays up with its line, the answer reads Retry, no snackbar.
  it.each([
    ["no answer reaches the device", LOST, "That didn't send. Try again."],
    [
      "the server answers INTERNAL",
      { kind: "refused", errors: [{ message: "no", code: "INTERNAL", field: null }] } as DeclineAnswer,
      "That didn't go through. Try again.",
    ],
    [
      "the server answers FORBIDDEN",
      { kind: "refused", errors: [{ message: "no", code: "FORBIDDEN", field: null }] } as DeclineAnswer,
      "That didn't go through. Try again.",
    ],
  ])("when %s the dialog stays up with its line and Retry", async (_, fault, line) => {
    const ceremony = fakeCeremony({ createActorKey: vi.fn(() => Promise.resolve(declinedKey(fault))) });
    renderWithProviders(
      <>
        <KeyCeremonyView />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), ceremony },
    );
    decline();
    expect(await screen.findByTestId("key_decline_line")).toHaveTextContent(line);
    expect(screen.getByTestId("key_decline")).toBeInTheDocument();
    expect(screen.getByTestId("backup_decline_confirm")).toHaveTextContent("Retry");
    expect(screen.getByTestId("backup_decline_cancel")).toHaveTextContent("Go back");
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId("carried-snackbar")).not.toBeInTheDocument();
  });

  // KeyCeremony.jsx (registered `keyCeremony`), KeyCeremony.md:23-37: the ask as drawn.
  it("draws the ask: Your key, the pledge, the note, filled create and outlined later", () => {
    renderWithProviders(<KeyCeremonyView />, { store: signedInStore(), ceremony: fakeCeremony() });
    expect(screen.getByTestId("keyCeremony.title")).toHaveTextContent(/^Your key$/);
    expect(screen.getByTestId("keyCeremony.title").tagName).toBe("H1");
    expect(screen.getByTestId("keyCeremony.body")).toHaveTextContent(
      "Everything you publish is signed with a key that is created on this browser and stays in your hands — CoGra never holds it and can never reissue it.",
    );
    expect(screen.getByTestId("keyCeremony.body").className).toContain("text-body-large");
    expect(screen.getByTestId("keyCeremony.note")).toHaveTextContent(
      "A recovery code is the one way to bring your key to another device, or back after a loss. It is shown once; you keep it somewhere safe.",
    );
    expect(screen.getByTestId("keyCeremony.note").className).toContain("text-on-surface-variant");
    expect(screen.getByTestId("keyCeremony.create")).toHaveTextContent("Create my recovery code");
    expect(screen.getByTestId("keyCeremony.create").className).toContain("bg-primary");
    expect(screen.getByTestId("keyCeremony.later")).toHaveTextContent("Not now");
    expect(screen.getByTestId("keyCeremony.later").className).toContain("border-outline");
    expect(screen.queryByText("Working…")).not.toBeInTheDocument();
  });

  // KeyCeremony.md:25-31: the header's arrow reads Back and goes where the ceremony was opened from.
  it.each([
    [null, "/"],
    ["settings", "/settings"],
  ])("from %s, the header's Back arrow links to %s", (from, home) => {
    const ceremony = fakeCeremony();
    renderWithProviders(<KeyCeremonyView from={from} />, { store: signedInStore(), ceremony });
    expect(screen.getByTestId("keyCeremony.header")).toBeInTheDocument();
    const back = screen.getByTestId("keyCeremony.header.back");
    expect(back).toHaveAttribute("href", home);
    expect(back).toHaveAccessibleName("Back");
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
