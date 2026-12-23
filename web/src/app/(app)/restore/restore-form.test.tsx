import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DeviceLockEngine } from "@/lib/identity/device-lock";
import { restoreActor, type RestoreResult } from "@/lib/identity/restorer";
import { createTokenStore } from "@/lib/session/token-store";
import { keepPick, listKeptPicks } from "@/lib/stance/kept-picks";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { fakeIdentityStore } from "@/test/identity";
import { renderWithProviders } from "@/test/providers";
import { fakeFlow } from "@/test/registration";
import { RestoreForm } from "./restore-form";

const { replace, restoreResult, search } = vi.hoisted(() => ({
  replace: vi.fn(),
  restoreResult: { value: { kind: "restored" } as RestoreResult },
  search: { value: "" },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(search.value),
  usePathname: () => null,
}));
// The crypto path is covered by the node-environment restorer suite;
// here the form logic is under test.
vi.mock("@/lib/identity/restorer", () => ({
  restoreActor: vi.fn(() => Promise.resolve(restoreResult.value)),
}));

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

/**
 * A device lock that holds at once, so the ticked restore asks no server. The
 * engine itself is covered by `device-lock.test.ts`.
 */
function fakeLock(): DeviceLockEngine {
  const unused = () => Promise.reject(new Error("not part of the restore"));
  return {
    signIn: unused,
    ensureHeld: vi.fn(async () => "held" as const),
    hold: unused,
    discard: unused,
    lock: unused,
    endLocalSession: unused,
    unlock: unused,
    recover: unused,
  };
}

function submit(code = "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE") {
  fireEvent.change(screen.getByTestId("restore_code"), { target: { value: code } });
  fireEvent.click(screen.getByTestId("restore_submit"));
}

describe("RestoreForm", () => {
  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
    restoreResult.value = { kind: "restored" };
    search.value = "";
  });

  // WHERE THE RESTORE BEGAN (Restore.md:39, :43; KeptPicksSeal.md:61): a restore
  // begun on the backup settings returns there, and the review it opens leaves
  // for there too — never the feed (jakob's hand test 2026-12-10, 1.14.1).
  it("returns where the restore began", async () => {
    search.value = "from=%2Fsettings%2Fbackup";
    renderWithProviders(<RestoreForm />, { store: signedInStore(), flow: fakeFlow().flow });
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings/backup"));
  });

  it("hands the kept picks' review the restore's own origin", async () => {
    await keepPick("acct-1", { kind: "post", id: "post-1" }, { pDirected: 0.1, pInterest: 0.1 });
    search.value = "from=%2Fsettings%2Fbackup";
    renderWithProviders(<RestoreForm />, { store: signedInStore(), flow: fakeFlow().flow });
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/kept-picks?from=%2Fsettings%2Fbackup"));
  });

  it("never returns to the restore itself", async () => {
    search.value = "from=%2Frestore%3Ffrom%3D%252Fsettings";
    renderWithProviders(<RestoreForm />, { store: signedInStore(), flow: fakeFlow().flow });
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  });

  it("never follows an origin outside the app", async () => {
    search.value = "from=%2F%2Fevil.example";
    renderWithProviders(<RestoreForm />, { store: signedInStore(), flow: fakeFlow().flow });
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  });

  it("restores, pokes the loop, and goes home", async () => {
    const { flow } = fakeFlow();
    renderWithProviders(<RestoreForm />, { store: signedInStore(), flow });
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(flow.ensureAdvancing).toHaveBeenCalled();
  });

  it("opens the kept picks' review under the restore's snackbar when picks wait, signing none", async () => {
    // Restore.md:41 — KeptPicksReview opens under the same snackbar; never a pick signs on its own.
    await keepPick("acct-1", { kind: "post", id: "post-1" }, { pDirected: 0.1, pInterest: 0.1 });
    renderWithProviders(
      <>
        <RestoreForm />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), flow: fakeFlow().flow },
    );
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/kept-picks?from=%2F"));
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("Your key is on this browser now.");
    expect(await listKeptPicks("acct-1")).toHaveLength(1);
  });

  it("goes home as ever when only a kept approval waits", async () => {
    await keepPick("acct-1", { kind: "profile", id: "u-9" }, { pDirected: 0.1, pInterest: 0.1 }, "approval");
    renderWithProviders(<RestoreForm />, { store: signedInStore(), flow: fakeFlow().flow });
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  });

  it("flags the account ephemeral when don't-remember is checked", async () => {
    const identity = fakeIdentityStore();
    const setEphemeral = vi.spyOn(identity, "setEphemeral");
    renderWithProviders(<RestoreForm store={identity} deviceLock={fakeLock()} />, {
      store: signedInStore(),
      flow: fakeFlow().flow,
    });
    // The checkbox is reachable by its label (web.md § Accessibility).
    fireEvent.click(screen.getByLabelText(/don't remember this account/i));
    submit();
    await waitFor(() => expect(setEphemeral).toHaveBeenCalledWith(true));
    // The lock and the navigation follow the flag; waited for, as below.
    await waitFor(() => expect(replace).toHaveBeenCalled());
  });

  it("clears any earlier ephemeral flag on a default restore", async () => {
    const identity = fakeIdentityStore({ ephemeral: true });
    const setEphemeral = vi.spyOn(identity, "setEphemeral");
    renderWithProviders(<RestoreForm store={identity} />, { store: signedInStore(), flow: fakeFlow().flow });
    submit();
    await waitFor(() => expect(setEphemeral).toHaveBeenCalledWith(false));
    // The restore runs on to its navigation; waited for, so it never lands in the next test.
    await waitFor(() => expect(replace).toHaveBeenCalled());
  });

  it("records no choice when the restore fails", async () => {
    restoreResult.value = { kind: "wrongCode" };
    const identity = fakeIdentityStore();
    const setEphemeral = vi.spyOn(identity, "setEphemeral");
    renderWithProviders(<RestoreForm store={identity} />, { store: signedInStore() });
    fireEvent.click(screen.getByLabelText(/don't remember this account/i));
    submit();
    await screen.findByTestId("restore_error");
    expect(setEphemeral).not.toHaveBeenCalled();
  });

  it.each([
    ["malformedCode", /26 letters and digits/],
    ["wrongCode", /doesn't open your backup/],
    ["noBackup", /no key backup/],
  ] as const)("surfaces %s", async (kind, message) => {
    restoreResult.value = { kind } as RestoreResult;
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    submit();
    expect(await screen.findByTestId("restore_error")).toHaveTextContent(message);
    expect(replace).not.toHaveBeenCalled();
  });

  it("surfaces a transport failure", async () => {
    restoreResult.value = { kind: "failed", cause: new Error("net") };
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    submit();
    expect(await screen.findByTestId("restore_error")).toHaveTextContent(/reach the server/);
  });

  it("renders a rate-limited restore as a backoff, not a connectivity failure", async () => {
    restoreResult.value = { kind: "rateLimited" };
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    submit();
    expect(await screen.findByTestId("restore_error")).toHaveTextContent(
      "Too many attempts — wait a moment and try again.",
    );
  });

  // Restore.md: "ALWAYS Restore the key stands disabled with no line above it
  // and its spoken description reads Waiting for your recovery code GIVEN
  // Recovery code is empty" and "WHEN the first character is typed in Recovery
  // code -> Restore the key wakes AND its spoken description Waiting for your
  // recovery code goes".
  it("restore_the_key_waits_for_the_code_and_only_says_so_aloud", () => {
    const waits = "Waiting for your recovery code";
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    const commit = screen.getByRole("button", { name: "Restore the key" });
    expect(commit).toBe(screen.getByTestId("restore_submit"));
    expect(commit).toBeDisabled();
    expect(commit).toHaveAccessibleDescription(waits);
    expect(screen.getByText(waits)).toHaveClass("sr-only");
    fireEvent.change(screen.getByTestId("restore_code"), { target: { value: "A" } });
    expect(commit).toBeEnabled();
    expect(commit).not.toHaveAccessibleDescription();
    expect(screen.queryByText(waits)).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("restore_code"), { target: { value: "" } });
    expect(commit).toBeDisabled();
    expect(commit).toHaveAccessibleDescription(waits);
  });

  // Restore.md: "WHEN press Restore the key -> Restore the key refuses a second
  // press until the restore answers AND NEVER Restore the key dims" and "WHEN
  // the restore has not answered 200ms after the press -> Restore the key reads
  // Restoring the key… AND NEVER a spinner appears".
  it("restore_the_key_refuses_a_second_press_undimmed_and_reads_restoring_the_key", async () => {
    let answer: (result: RestoreResult) => void = () => {};
    const asked = vi.mocked(restoreActor);
    asked.mockClear();
    asked.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    submit();
    const commit = screen.getByTestId("restore_submit");
    expect(commit).toHaveTextContent(/^Restore the key$/);
    expect(commit).not.toBeDisabled();
    expect(commit).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(commit);
    fireEvent.submit(commit.closest("form") as HTMLFormElement);
    expect(asked).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(commit).toHaveTextContent(/^Restoring the key…$/));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    answer({ kind: "wrongCode" });
    expect(await screen.findByTestId("restore_error")).toBeInTheDocument();
    expect(commit).toHaveTextContent(/^Restore the key$/);
  });

  it("draws no line between the title and the field (Restore)", () => {
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Restore your key");
    expect(screen.queryByText(/bring your signing key/)).not.toBeInTheDocument();
  });
});
