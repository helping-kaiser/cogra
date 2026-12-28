// The shared key step on its own: YourKey.md's copies, YourKeyGate.md's gate
// and the step's own lines (SignOutConfirm.md:47-61, DeleteAccount.md:51-63,
// DeleteAccountPending.md:19-27). Each host's suite covers its own acts.

import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BackupManager, RevealResult } from "@/lib/identity/backup";
import type { IdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import { fakeIdentityStore } from "@/test/identity";
import {
  fakeReveals,
  keyInDocument,
  seedGoneAtTheRead,
  setClipboard,
  TEST_CODE,
  TEST_HEX,
  TEST_PEM,
  TEST_PEM_BODY,
  TEST_SEED,
  unreadableStorage,
} from "@/test/key-reveal";
import { startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { KeyStep } from "./key-step";

startMswServer();

const NODE = { path: "deleteAccount.export" };
const at = (tail: string) => `${NODE.path}.${tail}`;

function renderStep({
  seed = null as Uint8Array | null,
  keyOnDevice = true,
  identity = undefined as IdentityStore | undefined,
  backup = undefined as BackupManager | undefined,
  unkept = false,
  absent = undefined as ReactNode,
  tokens = createTokenStore(),
} = {}) {
  tokens.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  const custody = identity ?? fakeIdentityStore({ keyOnDevice, seed });
  // Handed over only when a test names one: a host without the slot passes nothing.
  const slot: { absent?: ReactNode } = absent === undefined ? {} : { absent };
  const rendered = renderWithProviders(
    <KeyStep node={NODE} store={custody} backup={backup} unkept={unkept} {...slot} />,
    { store: tokens },
  );
  return { ...rendered, tokens };
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));

async function typeCode(value = TEST_CODE) {
  fireEvent.change(await screen.findByTestId(at("current.input")), { target: { value } });
}
const press = () => fireEvent.click(screen.getByTestId(at("show.action")));
/** A read that finds the seed gone. */
const noSeed = () => vi.fn(() => Promise.resolve({ kind: "noSeed" } as const));

afterEach(() => {
  vi.restoreAllMocks();
  setClipboard(undefined);
});

describe("a browser that still keeps the seed", () => {
  it("shows the key under the lead, asking nothing, in both encodings with their names", async () => {
    renderStep({ seed: TEST_SEED });
    expect(await screen.findByTestId(at("pem.value"))).toHaveTextContent(TEST_PEM_BODY);
    expect(screen.getByTestId(at("pem.value")).textContent).toBe(TEST_PEM);
    expect(screen.getByTestId(at("hex.value")).textContent).toBe(TEST_HEX);
    expect(screen.getByTestId(at("lead"))).toHaveTextContent(/^Your key is yours to keep\. Copy it before you go\.$/);
    expect(screen.getByTestId(at("pem.label"))).toHaveTextContent(/^PEM \(PKCS#8\)$/);
    expect(screen.getByTestId(at("hex.label"))).toHaveTextContent(/^Raw hex — Ed25519 private key$/);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByTestId(at("show"))).not.toBeInTheDocument();
    expect(screen.queryByTestId(at("unkept"))).not.toBeInTheDocument();
    for (const value of ["pem.value", "hex.value"]) {
      expect(screen.getByTestId(at(value)).className).toContain("cg-selectable");
    }
  });

  it("says This device won't keep it. under the lead when told so", async () => {
    renderStep({ seed: TEST_SEED, unkept: true });
    const line = await screen.findByTestId(at("unkept"));
    expect(line).toHaveTextContent(/^This device won't keep it\.$/);
    expect(line.previousElementSibling).toBe(screen.getByTestId(at("lead")));
  });

  it("each copy puts its own encoding on the clipboard and answers Copied", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard(writeText);
    renderStep({ seed: TEST_SEED });
    fireEvent.click(await screen.findByRole("button", { name: "Copy the PEM block" }));
    expect(writeText).toHaveBeenLastCalledWith(TEST_PEM);
    expect(await screen.findByTestId("key-step-snackbar")).toHaveTextContent(/^Copied$/);
    fireEvent.click(screen.getByRole("button", { name: "Copy the raw hex" }));
    expect(writeText).toHaveBeenLastCalledWith(TEST_HEX);
    expect(writeText).toHaveBeenCalledTimes(2);
    await settle();
  });

  it.each([
    ["refuses the write", () => Promise.reject(new Error("denied"))],
    ["has no clipboard", undefined],
  ])("a browser that %s says nothing and keeps the key on screen", async (_case, writeText) => {
    setClipboard(writeText);
    renderStep({ seed: TEST_SEED });
    fireEvent.click(await screen.findByTestId(at("pem.copy")));
    fireEvent.click(screen.getByTestId(at("hex.copy")));
    await settle();
    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByTestId(at("pem.value"))).toBeInTheDocument();
  });
});

describe("a browser whose seed is sealed behind its backup", () => {
  it("draws the gate under the lead, with nothing of the key in the document", async () => {
    renderStep({ backup: fakeReveals() });
    expect(await screen.findByTestId(at("sealed"))).toHaveTextContent(
      /^On this browser your key is sealed inside its backup\.$/,
    );
    expect(screen.getByTestId(at("lead"))).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Current recovery code" })).toHaveValue("");
    expect(screen.getByTestId(at("show.action"))).toHaveTextContent(/^Show my key$/);
    expect(screen.getByTestId(at("show.action"))).toBeDisabled();
    expect(screen.getByTestId(at("show.action"))).toHaveAccessibleDescription("Waiting for your recovery code");
    expect(screen.queryByTestId(at("pem"))).not.toBeInTheDocument();
    expect(keyInDocument()).toBe(false);
    await typeCode();
    expect(screen.getByTestId(at("show.action"))).toBeEnabled();
    expect(screen.getByTestId(at("show.action"))).not.toHaveAccessibleDescription();
    expect(keyInDocument()).toBe(false);
  });

  it("shows the key once the code opens the backup, and the code is gone", async () => {
    const backup = fakeReveals();
    const { container } = renderStep({ backup });
    await typeCode();
    press();
    expect(await screen.findByTestId(at("hex.value"))).toHaveTextContent(TEST_HEX);
    expect(backup.revealFromBackup).toHaveBeenCalledWith(TEST_CODE);
    expect(screen.queryByTestId(at("current"))).not.toBeInTheDocument();
    expect(container.innerHTML).not.toContain(TEST_CODE);
  });

  it("a code that does not open it says so on the field, keeps what was typed and shows nothing", async () => {
    renderStep({ backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "wrongCode" } as const)) }) });
    await typeCode();
    press();
    expect(await screen.findByTestId(at("current.support"))).toHaveTextContent(/^That code doesn't check out\.$/);
    const field = screen.getByTestId(at("current.input"));
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveValue(TEST_CODE);
    expect(keyInDocument()).toBe(false);
    // A line the backup answered stands until the next press.
    await typeCode("AAAAA-BBBBB-CCCCC-DDDDD-EEEEEF");
    expect(screen.getByTestId(at("current.support"))).toBeInTheDocument();
  });

  it("a code of the wrong length never reaches the backup, and its line re-checks as the text changes", async () => {
    const backup = fakeReveals();
    renderStep({ backup });
    await typeCode("AAAAA");
    press();
    expect(await screen.findByTestId(at("current.support"))).toHaveTextContent(/^A recovery code is 26 characters\.$/);
    expect(backup.revealFromBackup).not.toHaveBeenCalled();
    await typeCode();
    expect(screen.queryByTestId(at("current.support"))).not.toBeInTheDocument();
  });

  it.each([
    ["no answer", { kind: "failed", cause: new Error("net") }, "That didn't send. Try again."],
    [
      "an INTERNAL",
      {
        kind: "failed",
        cause: new CombinedGraphQLErrors({ errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      },
      "That didn't go through. Try again.",
    ],
  ])("%s: the line stands above Show my key, the retry", async (_case, result, line) => {
    renderStep({ backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve(result as RevealResult)) }) });
    await typeCode();
    press();
    expect(await screen.findByRole("alert")).toHaveTextContent(line);
    expect(screen.getByTestId(at("current.input"))).toHaveValue(TEST_CODE);
    expect(screen.getByTestId(at("show.action"))).toHaveTextContent(/^Show my key$/);
    expect(keyInDocument()).toBe(false);
  });

  it("a slow backup reads Showing my key… and takes no second press", async () => {
    let answer: (result: RevealResult) => void = () => {};
    const revealFromBackup = vi.fn(() => new Promise<RevealResult>((resolve) => (answer = resolve)));
    renderStep({ backup: fakeReveals({ revealFromBackup }) });
    await typeCode();
    press();
    press();
    expect(screen.getByTestId(at("show.action"))).toHaveTextContent(/^Show my key$/);
    await waitFor(() => expect(screen.getByTestId(at("show.action"))).toHaveTextContent(/^Showing my key…$/));
    expect(screen.getByTestId(at("show.action"))).toBeEnabled();
    expect(revealFromBackup).toHaveBeenCalledTimes(1);
    await act(async () => answer({ kind: "wrongCode" }));
  });

  // YourKeyGate.md:45
  it("no backup on the server: the line stands above Show my key and the field keeps what was typed", async () => {
    renderStep({ backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as const)) }) });
    await typeCode();
    press();
    const line = await screen.findByTestId(at("fault"));
    expect(line).toHaveTextContent(/^There's no backup on the server to open\.$/);
    expect(line).toHaveAttribute("role", "alert");
    // Where the gate has it on Your key: between the field and the press.
    expect(line.previousElementSibling).toBe(screen.getByTestId(at("current")));
    expect(line.nextElementSibling).toBe(screen.getByTestId(at("show")));
    expect(screen.queryByTestId("commit-fault")).not.toBeInTheDocument();
    expect(screen.getByTestId(at("current.input"))).toHaveValue(TEST_CODE);
    expect(screen.getByTestId(at("show.action"))).toHaveTextContent(/^Show my key$/);
    expect(keyInDocument()).toBe(false);
  });

  it("a backup that breaks while opening frees Show my key and says the press did not land", async () => {
    renderStep({ backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.reject(new Error("broke"))) }) });
    await typeCode();
    press();
    expect(await screen.findByTestId(at("fault"))).toHaveTextContent(/^That didn't send\. Try again\.$/);
    expect(screen.getByTestId(at("show.action"))).not.toHaveAttribute("aria-busy");
  });
});

describe("where there is nothing to show", () => {
  it("a browser with no key draws no step", async () => {
    renderStep({ keyOnDevice: false });
    await settle();
    expect(screen.queryByTestId(NODE.path)).not.toBeInTheDocument();
  });

  it("a browser whose storage cannot be read draws no step", async () => {
    renderStep({ identity: unreadableStorage() });
    await settle();
    expect(screen.queryByTestId(NODE.path)).not.toBeInTheDocument();
  });
});

// AccountFrozen.md:49: what a host puts in the step's place where this device
// holds no key.
describe("the host's slot for a browser with no key", () => {
  const absent = <p data-testid="slot">No key here</p>;

  it("is drawn where custody was read and holds no key, in the step's place", async () => {
    renderStep({ keyOnDevice: false, absent });
    expect(await screen.findByTestId("slot")).toBeInTheDocument();
    expect(screen.queryByTestId(NODE.path)).not.toBeInTheDocument();
  });

  it("is not drawn where the storage cannot be read", async () => {
    renderStep({ identity: unreadableStorage(), absent });
    await settle();
    expect(screen.queryByTestId("slot")).not.toBeInTheDocument();
  });

  it("is not drawn over a sealed key", async () => {
    renderStep({ backup: fakeReveals(), absent });
    await screen.findByTestId(at("sealed"));
    expect(screen.queryByTestId("slot")).not.toBeInTheDocument();
  });

  it("is not drawn beside a retained key", async () => {
    renderStep({ seed: TEST_SEED, absent });
    await screen.findByTestId(at("pem.value"));
    expect(screen.queryByTestId("slot")).not.toBeInTheDocument();
  });

  it("is not drawn where the step has a line of its own to show", async () => {
    renderStep({ identity: seedGoneAtTheRead("none"), absent });
    await screen.findByTestId(at("fault"));
    await settle();
    expect(screen.queryByTestId("slot")).not.toBeInTheDocument();
  });

  it("a host that passes none draws nothing at all", async () => {
    const { container } = renderStep({ keyOnDevice: false });
    await settle();
    expect(container).toBeEmptyDOMElement();
  });
});

// DeleteAccount.md:75, DeleteAccountPending.md:39, SignOutConfirm.md:67: the
// line Your key reads for the same failure, under the lead.
describe("a kept key whose read fails", () => {
  const FAULT = at("fault");

  it("a seed gone at the read, no key left: the line alone under the lead", async () => {
    renderStep({ identity: seedGoneAtTheRead("none") });
    expect(await screen.findByTestId(FAULT)).toHaveTextContent(/^This browser no longer holds your key\.$/);
    await settle();
    expect(screen.getByTestId(FAULT).previousElementSibling).toBe(screen.getByTestId(at("lead")));
    expect(screen.getByRole("alert")).toBe(screen.getByTestId(FAULT));
    expect(screen.queryByTestId(at("sealed"))).not.toBeInTheDocument();
    expect(keyInDocument()).toBe(false);
  });

  it("a seed gone into its backup: the line, and the gate that still opens the key", async () => {
    renderStep({ identity: seedGoneAtTheRead("sealed"), backup: fakeReveals({ revealRetained: noSeed() }) });
    expect(await screen.findByTestId(at("sealed"))).toBeInTheDocument();
    expect(screen.getByTestId(FAULT)).toHaveTextContent(/^This browser no longer holds your key\.$/);
    expect(keyInDocument()).toBe(false);
    // The read's line is not the gate's: typing brings no second one, and a press ends it.
    await typeCode();
    expect(screen.getAllByRole("alert")).toEqual([screen.getByTestId(FAULT)]);
    press();
    expect(await screen.findByTestId(at("hex.value"))).toHaveTextContent(TEST_HEX);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // Both lines wear the step's one `fault` path, so they never stand together.
  it("a gate's refusal takes the read's place, never beside it", async () => {
    let answer: (result: RevealResult) => void = () => {};
    const revealFromBackup = vi.fn(() => new Promise<RevealResult>((resolve) => (answer = resolve)));
    renderStep({
      identity: seedGoneAtTheRead("sealed"),
      backup: fakeReveals({ revealRetained: noSeed(), revealFromBackup }),
    });
    await typeCode();
    expect(screen.getAllByTestId(FAULT)).toHaveLength(1);
    expect(screen.getByTestId(FAULT)).toHaveTextContent(/^This browser no longer holds your key\.$/);
    press();
    // While the press is out neither line stands.
    expect(screen.queryByTestId(FAULT)).not.toBeInTheDocument();
    await act(async () => answer({ kind: "noBackup" }));
    expect(screen.getAllByRole("alert")).toEqual([screen.getByTestId(FAULT)]);
    expect(screen.getByTestId(FAULT)).toHaveTextContent(/^There's no backup on the server to open\.$/);
  });

  it.each([
    ["the storage fails at the read", { identity: () => seedGoneAtTheRead("unreadable") }],
    ["the read breaks", { backup: fakeReveals({ revealRetained: vi.fn(() => Promise.reject(new Error("broke"))) }) }],
  ])("%s: the page's own line, and no gate", async (_case, { identity, backup }: { identity?: () => IdentityStore; backup?: BackupManager }) => {
    renderStep({ seed: TEST_SEED, identity: identity?.(), backup });
    expect(await screen.findByTestId(FAULT)).toHaveTextContent(/^That didn't send\. Try again\.$/);
    expect(screen.getByTestId(at("lead"))).toBeInTheDocument();
    expect(screen.queryByTestId(at("show"))).not.toBeInTheDocument();
    expect(keyInDocument()).toBe(false);
  });

  it("a seed gone and the storage with it still reads the line", async () => {
    renderStep({ identity: seedGoneAtTheRead("unreadable"), backup: fakeReveals({ revealRetained: noSeed() }) });
    expect(await screen.findByTestId(FAULT)).toHaveTextContent(/^This browser no longer holds your key\.$/);
    await settle();
    expect(screen.getByTestId(FAULT)).toBeInTheDocument();
  });

  it("stands under This device won't keep it. where that line stands", async () => {
    renderStep({ identity: seedGoneAtTheRead("none"), unkept: true });
    expect((await screen.findByTestId(FAULT)).previousElementSibling).toBe(screen.getByTestId(at("unkept")));
  });
});

describe("where the key may go", () => {
  /** A custody that answers for the active account alone, as the real store does. */
  function perAccount(tokens: ReturnType<typeof createTokenStore>, seed: Uint8Array | null): IdentityStore {
    const held = fakeIdentityStore({ keyOnDevice: true, seed });
    const mine = () => tokens.activeAccountId() === "acct-1";
    return {
      ...held,
      actorSeed: () => (mine() ? held.actorSeed() : Promise.resolve(null)),
      actorKey: () => (mine() ? held.actorKey() : Promise.resolve(null)),
    };
  }
  const switchAccount = (tokens: ReturnType<typeof createTokenStore>) =>
    act(async () => tokens.save({ accessToken: "access-2", refreshToken: "refresh-2", accountId: "acct-2" }));

  it("goes with the account it belongs to", async () => {
    const tokens = createTokenStore();
    renderStep({ tokens, identity: perAccount(tokens, TEST_SEED) });
    await screen.findByTestId(at("pem.value"));
    await switchAccount(tokens);
    await settle();
    expect(screen.queryByTestId(NODE.path)).not.toBeInTheDocument();
    expect(keyInDocument()).toBe(false);
  });

  it("a backup that answers after the account changed shows nothing", async () => {
    const tokens = createTokenStore();
    let answer: (result: RevealResult) => void = () => {};
    const backup = fakeReveals({
      revealFromBackup: vi.fn(() => new Promise<RevealResult>((resolve) => (answer = resolve))),
    });
    const revealed = await fakeReveals().revealRetained();
    renderStep({ tokens, identity: perAccount(tokens, null), backup });
    await typeCode();
    press();
    await switchAccount(tokens);
    await act(async () => answer(revealed));
    await settle();
    expect(screen.queryByTestId(NODE.path)).not.toBeInTheDocument();
    expect(keyInDocument()).toBe(false);
  });

  it("goes with the surface", async () => {
    const { unmount } = renderStep({ seed: TEST_SEED });
    await screen.findByTestId(at("pem.value"));
    unmount();
    expect(keyInDocument()).toBe(false);
  });

  it("is written to no storage, address, cookie, console or attribute, and neither is the code", async () => {
    setClipboard(vi.fn(() => Promise.resolve()));
    const said: unknown[][] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void said.push(args));
    }
    const stored = vi.spyOn(Storage.prototype, "setItem");
    const { client } = renderStep({ backup: fakeReveals() });
    await typeCode();
    press();
    fireEvent.click(await screen.findByTestId(at("pem.copy")));
    fireEvent.click(screen.getByTestId(at("hex.copy")));
    await screen.findByText("Copied");
    const attributes = [...document.querySelectorAll("*")].flatMap((element) =>
      [...element.attributes].map((attribute) => attribute.value),
    );
    const written = [
      ...said.flat().map(String),
      ...stored.mock.calls.flat(),
      ...attributes,
      window.location.href,
      document.cookie,
      JSON.stringify(client.cache.extract()),
      JSON.stringify(window.history.state),
    ].join("\n");
    for (const secret of [TEST_HEX, TEST_PEM_BODY, TEST_CODE]) expect(written.includes(secret)).toBe(false);
  });
});
