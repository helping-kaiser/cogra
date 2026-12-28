// The sign-out dialog's fault states, stood up on their own: each fault's
// line in the surface's `line` slot and the answer's word (NetworkError.md:67,
// :69; copy-voice *Faults by code*, `RATE_LIMITED`: "The submit stays").

import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";

import type { IdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import { buttonClassName } from "@/lib/ui/button";
import { fakeIdentityStore } from "@/test/identity";
import {
  fakeReveals,
  keyInDocument,
  registeredStepPaths,
  setClipboard,
  TEST_CODE,
  TEST_HEX,
  TEST_PEM,
  TEST_SEED,
  unreadableStorage,
  wornStepPaths,
} from "@/test/key-reveal";
import { renderWithProviders } from "@/test/providers";
import { SignOutConfirm } from "./sign-out-confirm";
import type { LockFault } from "./sign-out-locked";

function renderDialog(fault: LockFault | null) {
  return renderWithProviders(
    <SignOutConfirm onMakeCode={vi.fn()} onLock={vi.fn()} onErase={vi.fn()} onDismiss={vi.fn()} fault={fault} />,
  );
}

/** The dialog over an account whose key this browser holds: retained by default, sealed with `sealed`. */
function renderWithKey({
  sealed = false,
  backup = fakeReveals(),
  identity = fakeIdentityStore({ keyOnDevice: true, seed: sealed ? null : TEST_SEED }),
  ...props
}: {
  sealed?: boolean;
  backup?: ReturnType<typeof fakeReveals>;
  identity?: IdentityStore;
  pressed?: "lock";
  slow?: boolean;
  fault?: LockFault;
} = {}) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  const answers = { onMakeCode: vi.fn(), onLock: vi.fn(), onErase: vi.fn(), onDismiss: vi.fn() };
  const { unmount } = renderWithProviders(
    <SignOutConfirm
      {...answers}
      {...props}
      store={identity}
      backup={backup}
    />,
    { store },
  );
  return { ...answers, backup, unmount };
}

const follows = (first: Element, second: Element) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("the sign-out dialog's key step", () => {
  afterEach(() => setClipboard(undefined));

  // SignOutConfirm.md:47
  it("stands between the body and the three answers, the key in both encodings under its lead", async () => {
    renderWithKey({ fault: "noAnswer" });
    const step = await screen.findByTestId("settings.dialog.export");
    expect(screen.getByTestId("settings.dialog.export.lead")).toHaveTextContent(
      /^Your key is yours to keep\. Copy it before you go\.$/,
    );
    expect(screen.getByTestId("settings.dialog.export.pem.value").textContent).toBe(TEST_PEM);
    expect(screen.getByTestId("settings.dialog.export.hex.value").textContent).toBe(TEST_HEX);
    expect(follows(screen.getByTestId("settings.dialog.body"), step)).toBe(true);
    expect(follows(step, screen.getByTestId("settings.dialog.line"))).toBe(true);
    expect(follows(step, screen.getByTestId("settings.dialog.recovery"))).toBe(true);
    // The step wears its dialog's state, as every part of it does (nodes.json).
    expect(step).toHaveAttribute("data-testid-key", "failed");
    expect(screen.queryByTestId("settings.dialog.export.unkept")).not.toBeInTheDocument();
  });

  // SignOutConfirm.md:13
  it("leaves the focus on the title when the key arrives", async () => {
    renderWithKey();
    await screen.findByTestId("settings.dialog.export.pem.value");
    expect(screen.getByTestId("settings.dialog.title")).toHaveFocus();
  });

  // SignOutConfirm.md:49: every answer acts as it reads, whether or not the key was copied.
  it.each([
    ["retained, never copied", false],
    ["sealed, never shown", true],
  ])("holds no answer: %s", async (_case, sealed) => {
    setClipboard(vi.fn(() => Promise.resolve()));
    const { onMakeCode, onLock, onErase } = renderWithKey({ sealed });
    await screen.findByTestId("settings.dialog.export");
    for (const [answer, act] of [
      ["recovery", onMakeCode],
      ["lock", onLock],
      ["erase", onErase],
    ] as const) {
      const button = screen.getByTestId(`settings.dialog.${answer}`);
      expect(button).toBeEnabled();
      expect(button).not.toHaveAttribute("aria-disabled");
      fireEvent.click(button);
      expect(act).toHaveBeenCalledTimes(1);
    }
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
    // Make a recovery code still leads, the filled answer.
    expect(screen.getByTestId("settings.dialog.recovery").className).toBe(buttonClassName({ variant: "primary" }));
  });

  // SignOutConfirm.md:55
  it("a copy lands and answers inside the dialog, which stays up", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard(writeText);
    const answers = renderWithKey();
    fireEvent.click(await screen.findByRole("button", { name: "Copy the PEM block" }));
    expect(writeText).toHaveBeenLastCalledWith(TEST_PEM);
    fireEvent.click(screen.getByRole("button", { name: "Copy the raw hex" }));
    expect(writeText).toHaveBeenLastCalledWith(TEST_HEX);
    // Outside the open modal the answer would be inert and hidden beneath it.
    expect(screen.getByTestId("settings.dialog")).toContainElement(await screen.findByText("Copied"));
    for (const answer of [answers.onMakeCode, answers.onLock, answers.onErase, answers.onDismiss]) {
      expect(answer).not.toHaveBeenCalled();
    }
  });

  it("asks for the recovery code where the seed is sealed, a wrong one showing nothing", async () => {
    const revealFromBackup = vi
      .fn<ReturnType<typeof fakeReveals>["revealFromBackup"]>()
      .mockResolvedValueOnce({ kind: "wrongCode" })
      .mockImplementation(() => fakeReveals().revealRetained());
    renderWithKey({ sealed: true, backup: fakeReveals({ revealFromBackup }) });
    expect(await screen.findByTestId("settings.dialog.export.sealed")).toHaveTextContent(
      /^On this browser your key is sealed inside its backup\.$/,
    );
    expect(keyInDocument()).toBe(false);
    fireEvent.change(screen.getByTestId("settings.dialog.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("settings.dialog.export.show.action"));
    expect(await screen.findByText("That code doesn't check out.")).toBeInTheDocument();
    expect(keyInDocument()).toBe(false);
    fireEvent.click(screen.getByTestId("settings.dialog.export.show.action"));
    expect(await screen.findByTestId("settings.dialog.export.hex.value")).toHaveTextContent(TEST_HEX);
  });

  /** Every answer is live and acts at its press. */
  function pressEach({ onMakeCode, onLock, onErase }: Pick<ReturnType<typeof renderWithKey>, "onMakeCode" | "onLock" | "onErase">) {
    for (const [answer, act] of [
      ["recovery", onMakeCode],
      ["lock", onLock],
      ["erase", onErase],
    ] as const) {
      fireEvent.click(screen.getByTestId(`settings.dialog.${answer}`));
      expect(act).toHaveBeenCalledTimes(1);
    }
  }

  // SignOutConfirm.md:65
  it("draws nothing where the browser's storage cannot be read, and holds no answer", async () => {
    const answers = renderWithKey({ identity: unreadableStorage() });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByTestId("settings.dialog.export")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    pressEach(answers);
  });

  // SignOutConfirm.md:67
  it("says under the lead that a kept key could not be read, and holds no answer", async () => {
    const answers = renderWithKey({
      backup: fakeReveals({ revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" } as const)) }),
    });
    const line = await screen.findByTestId("settings.dialog.export.fault");
    expect(line).toHaveTextContent(/^This browser no longer holds your key\.$/);
    expect(line.previousElementSibling).toBe(screen.getByTestId("settings.dialog.export.lead"));
    expect(screen.getByTestId("settings.dialog")).toContainElement(line);
    expect(keyInDocument()).toBe(false);
    pressEach(answers);
  });

  // SignOutConfirm.md:67, YourKeyGate.md:45
  it("says above Show my key that the gate has no backup to open, and holds no answer", async () => {
    const answers = renderWithKey({
      sealed: true,
      backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as const)) }),
    });
    fireEvent.change(await screen.findByTestId("settings.dialog.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("settings.dialog.export.show.action"));
    const line = await screen.findByTestId("settings.dialog.export.fault");
    expect(line).toHaveTextContent(/^There's no backup on the server to open\.$/);
    expect(line.previousElementSibling).toBe(screen.getByTestId("settings.dialog.export.current"));
    expect(line.nextElementSibling).toBe(screen.getByTestId("settings.dialog.export.show"));
    expect(screen.getAllByRole("alert")).toEqual([line]);
    expect(keyInDocument()).toBe(false);
    expect(screen.getByTestId("settings.dialog")).toContainElement(line);
    pressEach(answers);
  });

  const REST =
    "Signing out leaves your key, your draft and any opinions you kept pending here, locked until you sign in again. Erase them instead, and no one — including CoGra — can bring them back.";
  const WHOLE = `This browser holds the only copy of your key. ${REST}`;
  const body = () => screen.getByTestId("settings.dialog.body").textContent;

  // SignOutConfirm.md:69
  it("claims no copy while the kept key's failed read stands", async () => {
    renderWithKey({
      backup: fakeReveals({ revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" } as const)) }),
    });
    await screen.findByTestId("settings.dialog.export.fault");
    expect(body()).toBe(REST);
  });

  // SignOutConfirm.md:69 speaks of :67's line, the kept key's failed read. The
  // gate's refusals say nothing of the copy this browser holds: the claim stays.
  it.each([
    ["no backup to open", { kind: "noBackup" } as const, "There's no backup on the server to open."],
    ["no answer", { kind: "failed", cause: new Error("offline") } as const, "That didn't send. Try again."],
  ])("keeps the claim while the gate's refusal stands: %s", async (_name, refusal, line) => {
    renderWithKey({ sealed: true, backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve(refusal)) }) });
    fireEvent.change(await screen.findByTestId("settings.dialog.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("settings.dialog.export.show.action"));
    expect((await screen.findByTestId("settings.dialog.export.fault")).textContent).toBe(line);
    expect(body()).toBe(WHOLE);
  });

  // SignOutConfirm.md:65, :69: no fault stands there, so the body reads whole.
  it("reads its whole body over a shown key and over storage that cannot be read", async () => {
    const shown = renderWithKey();
    await screen.findByTestId("settings.dialog.export.hex.value");
    expect(body()).toBe(WHOLE);
    shown.unmount();
    renderWithKey({ identity: unreadableStorage() });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(body()).toBe(WHOLE);
  });

  // nodes.json `SignOutConfirm`: the step's paths with the key shown and with
  // the kept key's read failed. The board draws no sealed state.
  it("wears every path the board registers for the step", async () => {
    const shown = renderWithKey();
    await screen.findByTestId("settings.dialog.export.pem.value");
    const worn = wornStepPaths("settings.dialog.export");
    shown.unmount();
    renderWithKey({ backup: fakeReveals({ revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" } as const)) }) });
    await screen.findByTestId("settings.dialog.export.fault");
    worn.push(...wornStepPaths("settings.dialog.export"));
    expect([...new Set(worn)].sort()).toEqual(registeredStepPaths("SignOutConfirm", "settings.dialog.export"));
  });

  // JoinPrompt.jsx `DialogSurface`: a dialog with a step scrolls inside its
  // inset, and three answers stand one per row.
  it("scrolls inside the inset and stands its answers one per row", async () => {
    renderWithKey();
    await screen.findByTestId("settings.dialog.export");
    const dialog = screen.getByTestId("settings.dialog");
    expect(dialog.className).toContain("overflow-y-auto");
    expect(dialog.className).toContain("max-h-[calc(100dvh_-_4rem)]");
    // Held by its fill, the entrance would become the snackbar's containing block.
    expect(dialog.style.animationFillMode).toBe("backwards");
    expect(screen.getByTestId("settings.dialog.recovery").parentElement?.className).toContain("flex-col");
  });
});

describe("the sign-out dialog's lock fault", () => {
  it.each([
    ["noAnswer", "That didn't send. Try again.", "Retry"],
    ["refused", "That didn't go through. Try again.", "Retry"],
    ["limited", NOT_A_RETRY_LIMIT_LINE, "Sign out, keep them locked"],
  ] as const)("%s: the line %s in the dialog, the answer reading %s", (fault, line, word) => {
    renderDialog(fault);
    const faultLine = screen.getByTestId("settings.dialog.line");
    expect(faultLine).toHaveTextContent(line);
    expect(faultLine).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("settings.dialog.lock")).toHaveTextContent(word);
    // The pair stays as drawn.
    expect(screen.getByTestId("settings.dialog.recovery")).toHaveTextContent("Make a recovery code");
    expect(screen.getByTestId("settings.dialog.erase")).toHaveTextContent("Erase them and sign out");
  });

  it("no fault, no line, the answer in its own word", () => {
    renderDialog(null);
    expect(screen.queryByTestId("settings.dialog.line")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings.dialog.lock")).toHaveTextContent("Sign out, keep them locked");
  });

  // nodes.json SignOutConfirm: the dialog and its parts wear the `answer`
  // chip's value — the fault's, and `signing` while the pressed answer waits.
  it.each([
    ["noAnswer", "failed"],
    ["refused", "refused"],
    ["limited", "limited"],
  ] as const)("%s keys the dialog and its parts %s", (fault, key) => {
    renderDialog(fault);
    for (const path of ["", ".title", ".body", ".line", ".recovery", ".lock", ".erase"]) {
      expect(screen.getByTestId(`settings.dialog${path}`)).toHaveAttribute("data-testid-key", key);
    }
  });

  it("unpressed and unfaulted, the dialog wears no key", () => {
    renderDialog(null);
    expect(screen.getByTestId("settings.dialog")).not.toHaveAttribute("data-testid-key");
  });

  // SignOutConfirm.md (question 12): the pressed answer, and only it, reads
  // Signing out… once slow; the dialog and its parts keyed `signing`, no line.
  it.each(["lock", "erase"] as const)("a slow %s reads Signing out… in its own place", (pressed) => {
    renderWithProviders(
      <SignOutConfirm
        onMakeCode={vi.fn()}
        onLock={vi.fn()}
        onErase={vi.fn()}
        onDismiss={vi.fn()}
        pressed={pressed}
        slow
        fault="noAnswer"
      />,
    );
    const other = pressed === "lock" ? "erase" : "lock";
    expect(screen.getByTestId(`settings.dialog.${pressed}`)).toHaveTextContent(/^Signing out…$/);
    expect(screen.getByTestId(`settings.dialog.${other}`)).not.toHaveTextContent("Signing out…");
    expect(screen.queryByTestId("settings.dialog.line")).not.toBeInTheDocument();
    for (const path of ["", ".title", ".body", ".recovery", ".lock", ".erase"]) {
      expect(screen.getByTestId(`settings.dialog${path}`)).toHaveAttribute("data-testid-key", "signing");
    }
  });

  it("a press not yet slow keeps the answer's word", () => {
    renderWithProviders(
      <SignOutConfirm onMakeCode={vi.fn()} onLock={vi.fn()} onErase={vi.fn()} onDismiss={vi.fn()} pressed="lock" />,
    );
    expect(screen.getByTestId("settings.dialog.lock")).toHaveTextContent("Sign out, keep them locked");
    expect(screen.getByTestId("settings.dialog")).not.toHaveAttribute("data-testid-key");
  });

  it("the line stands between the body and the answers", () => {
    renderDialog("noAnswer");
    const body = screen.getByTestId("settings.dialog.body");
    const line = screen.getByTestId("settings.dialog.line");
    const answer = screen.getByTestId("settings.dialog.recovery");
    expect(body.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
