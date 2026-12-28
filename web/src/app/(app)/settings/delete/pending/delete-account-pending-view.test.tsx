import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import type { IdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import { dateline } from "@/lib/ui/timestamp";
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
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { DeleteAccountPendingView } from "./delete-account-pending-view";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => "/settings/delete/pending",
}));

const server = startMswServer();

const DEADLINE = new Date(Date.now() + 6 * 86_400_000).toISOString();

function standing(accountDeletion: unknown) {
  return gqlLink.query("AccountDeletion", () =>
    HttpResponse.json({ data: { me: { __typename: "User", id: "u1", accountFreeze: null, deletionPath: "BY_LINK", accountDeletion } } }),
  );
}

const GRACE = { __typename: "AccountDeletion", scheduledFor: DEADLINE, includesContent: false };

function cancelAnswers() {
  return gqlLink.mutation("CancelAccountDeletion", () =>
    HttpResponse.json({
      data: { cancelAccountDeletion: { __typename: "AccountDeletionPayload", accountDeletion: null, userErrors: [] } },
    }),
  );
}

function renderScreen({
  seed = null,
  keyOnDevice = false,
  backup = fakeReveals(),
  identity = fakeIdentityStore({ keyOnDevice, seed }),
}: {
  seed?: Uint8Array | null;
  keyOnDevice?: boolean;
  backup?: ReturnType<typeof fakeReveals>;
  identity?: IdentityStore;
} = {}) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return renderWithProviders(
    <AccountDeletionProvider>
      <DeleteAccountPendingView store={identity} backup={backup} />
    </AccountDeletionProvider>,
    { store },
  );
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
  replace.mockReset();
  server.use(standing(GRACE));
});

afterEach(() => setClipboard(undefined));

const follows = (first: Element, second: Element) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("DeleteAccountPending, the key step", () => {
  // DeleteAccountPending.md:19
  it("stands between the deadline and Cancel, both encodings under the lead", async () => {
    renderScreen({ keyOnDevice: true, seed: TEST_SEED });
    const step = await screen.findByTestId("deleteAccount.export");
    expect(screen.getByTestId("deleteAccount.export.lead")).toHaveTextContent(
      /^Your key is yours to keep\. Copy it before you go\.$/,
    );
    expect(screen.getByTestId("deleteAccount.export.pem.value").textContent).toBe(TEST_PEM);
    expect(screen.getByTestId("deleteAccount.export.hex.value").textContent).toBe(TEST_HEX);
    expect(follows(screen.getByTestId("deleteAccount.body"), step)).toBe(true);
    expect(follows(step, screen.getByTestId("deleteAccount.cancel"))).toBe(true);
    expect(screen.queryByTestId("deleteAccount.export.unkept")).not.toBeInTheDocument();
  });

  it("a device without the key draws no step", async () => {
    renderScreen();
    await screen.findByTestId("deleteAccount.cancel");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByTestId("deleteAccount.export")).not.toBeInTheDocument();
  });

  // DeleteAccountPending.md:21
  it.each([
    ["the key shown and never copied", { keyOnDevice: true, seed: TEST_SEED }],
    ["the key sealed and never opened", { keyOnDevice: true }],
  ])("holds neither Cancel nor the back arrow: %s", async (_case, custody) => {
    server.use(cancelAnswers());
    renderScreen(custody);
    await screen.findByTestId("deleteAccount.export");
    expect(screen.getByTestId("deleteAccount.header.back")).toHaveAttribute("href", "/settings");
    fireEvent.click(screen.getByTestId("deleteAccount.cancel"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=deletionCanceled"));
    expect(keyInDocument()).toBe(false);
  });

  // DeleteAccountPending.md:25
  it("a sealed seed asks for the recovery code, a wrong one showing nothing", async () => {
    const revealFromBackup = vi
      .fn<ReturnType<typeof fakeReveals>["revealFromBackup"]>()
      .mockResolvedValueOnce({ kind: "wrongCode" })
      .mockImplementation(() => fakeReveals().revealRetained());
    renderScreen({ keyOnDevice: true, backup: fakeReveals({ revealFromBackup }) });
    expect(await screen.findByTestId("deleteAccount.export.sealed")).toHaveTextContent(
      /^On this browser your key is sealed inside its backup\.$/,
    );
    expect(keyInDocument()).toBe(false);
    fireEvent.change(screen.getByTestId("deleteAccount.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("deleteAccount.export.show.action"));
    expect(await screen.findByText("That code doesn't check out.")).toBeInTheDocument();
    expect(keyInDocument()).toBe(false);
    fireEvent.click(screen.getByTestId("deleteAccount.export.show.action"));
    expect(await screen.findByTestId("deleteAccount.export.hex.value")).toHaveTextContent(TEST_HEX);
  });

  // nodes.json `DeleteAccountPending`: the step's paths in its web states, the
  // key shown, the seed sealed and the kept key's read failed.
  it("wears every path the board registers for the step", async () => {
    const shown = renderScreen({ keyOnDevice: true, seed: TEST_SEED });
    await screen.findByTestId("deleteAccount.export.pem.value");
    const worn = wornStepPaths("deleteAccount.export");
    shown.unmount();
    const sealed = renderScreen({ keyOnDevice: true, backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as const)) }) });
    fireEvent.change(await screen.findByTestId("deleteAccount.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("deleteAccount.export.show.action"));
    await screen.findByTestId("deleteAccount.export.fault");
    worn.push(...wornStepPaths("deleteAccount.export"));
    sealed.unmount();
    renderScreen({ keyOnDevice: true, seed: TEST_SEED, backup: fakeReveals({ revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" } as const)) }) });
    await screen.findByTestId("deleteAccount.export.fault");
    worn.push(...wornStepPaths("deleteAccount.export"));
    expect([...new Set(worn)].sort()).toEqual(registeredStepPaths("DeleteAccountPending", "deleteAccount.export"));
  });

  // DeleteAccountPending.md:37
  it("a browser whose storage cannot be read draws no step, and Cancel never waits", async () => {
    server.use(cancelAnswers());
    renderScreen({ identity: unreadableStorage() });
    const cancel = await screen.findByTestId("deleteAccount.cancel");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByTestId("deleteAccount.export")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(cancel);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=deletionCanceled"));
  });

  // DeleteAccountPending.md:39, YourKeyGate.md:45
  it("a gate with no backup to open says so above Show my key, and Cancel never waits", async () => {
    renderScreen({ keyOnDevice: true, backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as const)) }) });
    fireEvent.change(await screen.findByTestId("deleteAccount.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("deleteAccount.export.show.action"));
    const line = await screen.findByTestId("deleteAccount.export.fault");
    expect(line).toHaveTextContent(/^There's no backup on the server to open\.$/);
    expect(line.previousElementSibling).toBe(screen.getByTestId("deleteAccount.export.current"));
    expect(line.nextElementSibling).toBe(screen.getByTestId("deleteAccount.export.show"));
    expect(screen.getAllByRole("alert")).toEqual([line]);
    expect(keyInDocument()).toBe(false);
    expect(screen.getByTestId("deleteAccount.cancel")).toBeEnabled();
  });

  // DeleteAccountPending.md:39
  it("a kept key that cannot be read says so under the lead, and Cancel never waits", async () => {
    server.use(cancelAnswers());
    renderScreen({
      keyOnDevice: true,
      seed: TEST_SEED,
      backup: fakeReveals({ revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" } as const)) }),
    });
    const line = await screen.findByTestId("deleteAccount.export.fault");
    expect(line).toHaveTextContent(/^This browser no longer holds your key\.$/);
    expect(line.previousElementSibling).toBe(screen.getByTestId("deleteAccount.export.lead"));
    expect(keyInDocument()).toBe(false);
    fireEvent.click(screen.getByTestId("deleteAccount.cancel"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=deletionCanceled"));
  });

  // DeleteAccountPending.md:29
  it("a copy lands and answers Copied, and the deletion still stands", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard(writeText);
    renderScreen({ keyOnDevice: true, seed: TEST_SEED });
    fireEvent.click(await screen.findByRole("button", { name: "Copy the raw hex" }));
    expect(writeText).toHaveBeenLastCalledWith(TEST_HEX);
    expect(await screen.findByText("Copied")).toBeInTheDocument();
    expect(screen.getByTestId("deleteAccount.cancel")).toHaveTextContent("Cancel");
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("DeleteAccountPending", () => {
  it("states_the_deadline_in_days_and_its_date_with_cancel_as_the_one_commitment", async () => {
    renderScreen();
    expect(await screen.findByTestId("deleteAccount.body")).toHaveTextContent(
      `Your account is deleted in 6 days, on ${dateline(DEADLINE)}. Until then nothing changes, and you can cancel from any device.`,
    );
    expect(screen.getByTestId("deleteAccount.title")).toHaveTextContent("Delete account");
    expect(screen.getByTestId("deleteAccount.cancel")).toHaveTextContent("Cancel");
  });

  it("the_band_steps_aside_on_this_page", async () => {
    renderScreen();
    await screen.findByTestId("deleteAccount.cancel");
    expect(screen.queryByTestId("deletion-band")).not.toBeInTheDocument();
  });

  it("cancel_returns_to_settings_with_the_canceled_snackbar_and_no_dialog", async () => {
    server.use(cancelAnswers());
    renderScreen();
    fireEvent.click(await screen.findByTestId("deleteAccount.cancel"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=deletionCanceled"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("canceling_reads_late_after_200ms", async () => {
    server.use(
      gqlLink.mutation("CancelAccountDeletion", async () => {
        await delay(600);
        return HttpResponse.json({
          data: { cancelAccountDeletion: { __typename: "AccountDeletionPayload", accountDeletion: null, userErrors: [] } },
        });
      }),
    );
    renderScreen();
    const cancel = await screen.findByTestId("deleteAccount.cancel");
    fireEvent.click(cancel);
    await waitFor(() => expect(cancel).toHaveTextContent("Canceling…"), { timeout: 500 });
  });

  it("cancel_offline_says_the_network_error_and_the_deletion_stands", async () => {
    server.use(gqlLink.mutation("CancelAccountDeletion", () => HttpResponse.error()));
    renderScreen();
    fireEvent.click(await screen.findByTestId("deleteAccount.cancel"));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByTestId("deleteAccount.body")).toHaveTextContent("Your account is deleted in 6 days");
    expect(push).not.toHaveBeenCalled();
  });

  // NetworkError.md:3, :5: the words follow the answer. The server answered,
  // so the no-answer line of DeleteAccountPending.md:15 is not its line.
  it.each(["INTERNAL", "FORBIDDEN"])("cancel_answered_%s_reads_the_not_through_line_and_the_deletion_stands", async (code) => {
    server.use(
      gqlLink.mutation("CancelAccountDeletion", () =>
        HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code } }] }),
      ),
    );
    renderScreen();
    fireEvent.click(await screen.findByTestId("deleteAccount.cancel"));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(/^That didn't go through\. Try again\.$/);
    expect(screen.getByTestId("deleteAccount.body")).toHaveTextContent("Your account is deleted in 6 days");
    expect(screen.getByTestId("deleteAccount.cancel")).toHaveTextContent("Cancel");
    expect(push).not.toHaveBeenCalled();
  });

  it("back_returns_to_settings_under_the_band", async () => {
    renderScreen();
    expect(await screen.findByTestId("deleteAccount.header.back")).toHaveAttribute("href", "/settings");
  });

  it("with_nothing_standing_settings_says_where_it_is", async () => {
    server.use(standing(null));
    renderScreen();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
  });
});
