import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DeviceLockEngine, HoldAnswer, HoldFault } from "@/lib/identity/device-lock";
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
 * A device lock that holds at once unless a test says otherwise, so the ticked
 * restore asks no server. The engine itself is covered by `device-lock.test.ts`.
 */
function fakeLock(hold: () => Promise<HoldAnswer> = async () => ({ kind: "held" })) {
  const unused = () => Promise.reject(new Error("not part of the restore"));
  return {
    signIn: unused,
    ensureHeld: unused,
    hold: vi.fn(hold),
    discard: vi.fn(async () => {}),
    lock: unused,
    endLocalSession: unused,
    unlock: unused,
    recover: unused,
  } satisfies DeviceLockEngine;
}

const CODE = "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE";
const LENGTH = "A recovery code is 26 characters.";
const WRONG = "That code doesn't check out.";

const field = () => screen.getByTestId("restore_code") as HTMLInputElement;
const typeCode = (value: string) => fireEvent.change(field(), { target: { value } });

/** The field wears `line` in its error state, and it is the only line on the page. */
function expectFieldLine(line: string) {
  expect(screen.getByRole("alert")).toHaveTextContent(line);
  expect(field()).toHaveAttribute("aria-invalid", "true");
  expect(field()).toHaveAccessibleDescription(line);
  expect(screen.getByText("Recovery code")).toHaveClass("text-error");
}

/** `line` stands above the button, the field unmarked, the button there to press again. */
function expectLineAboveTheButton(line: string | RegExp) {
  const said = screen.getByRole("alert");
  const commit = screen.getByTestId("restore_submit");
  expect(said).toHaveTextContent(line);
  expect(field().compareDocumentPosition(said)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(said.compareDocumentPosition(commit)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(field()).not.toHaveAttribute("aria-invalid");
  expect(commit).toBeEnabled();
  expect(commit).toHaveTextContent(/^Restore the key$/);
}

function submit(code = CODE) {
  typeCode(code);
  fireEvent.click(screen.getByTestId("restore_submit"));
}

describe("RestoreForm", () => {
  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
    vi.mocked(restoreActor).mockClear();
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

  // Restore.md:39: "the snackbar reads Your key is on this browser now. on the web".
  it("a_restore_with_nothing_waiting_says_so_where_the_reader_lands", async () => {
    renderWithProviders(
      <>
        <RestoreForm />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), flow: fakeFlow().flow },
    );
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("Your key is on this browser now.");
    expect(screen.queryByText("Your key is back on this browser.")).not.toBeInTheDocument();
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
    const lock = fakeLock();
    renderWithProviders(<RestoreForm store={identity} deviceLock={lock} />, { store: signedInStore() });
    fireEvent.click(screen.getByLabelText(/don't remember this account/i));
    submit();
    await screen.findByRole("alert");
    expect(setEphemeral).not.toHaveBeenCalled();
    // The lock stays for the next press: the account may have been flagged at its sign-in.
    expect(lock.discard).not.toHaveBeenCalled();
  });

  // Restore.md:37 (jakob 2026-12-23): the lock comes before the restore, and
  // every answer that holds none reads the refused lock's line.
  describe("a ticked restore's device lock", () => {
    const LIMIT = "Limit reached for now. Try again in a little while.";
    // Restore.md:35: the device's own fault while taking the lock, not the lock's answer.
    const OWN = "That didn't go through. Try again.";

    function renderTicked(lock: ReturnType<typeof fakeLock>, store = signedInStore()) {
      const identity = fakeIdentityStore();
      const setEphemeral = vi.spyOn(identity, "setEphemeral");
      renderWithProviders(<RestoreForm store={identity} deviceLock={lock} />, { store, flow: fakeFlow().flow });
      fireEvent.click(screen.getByLabelText(/don't remember this account/i));
      return { store, setEphemeral };
    }

    it("is_held_before_the_key_is_restored", async () => {
      const order: string[] = [];
      vi.mocked(restoreActor).mockImplementationOnce(async () => {
        order.push("restore");
        return { kind: "restored" } as RestoreResult;
      });
      const lock = fakeLock(async () => {
        order.push("hold");
        return { kind: "held" };
      });
      renderTicked(lock);
      submit();
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
      expect(order).toEqual(["hold", "restore"]);
      expect(lock.hold).toHaveBeenCalledWith("acct-1", "access-1");
      expect(lock.discard).not.toHaveBeenCalled();
    });

    const notHeld = (fault: HoldFault) => async (): Promise<HoldAnswer> => ({ kind: "notHeld", fault });
    it.each([
      ["is limited", LIMIT, notHeld("limited")],
      ["is refused", LIMIT, notHeld("refused")],
      ["gets no answer", LIMIT, notHeld("noAnswer")],
      ["throws", OWN, () => Promise.reject(new TypeError("storage blocked"))],
    ] as const)("restores nothing when it %s, and says above the button: %s", async (_what, line, hold) => {
      const lock = fakeLock(hold);
      const { setEphemeral } = renderTicked(lock);
      submit();
      await screen.findByRole("alert");
      expectLineAboveTheButton(line);
      expect(restoreActor).not.toHaveBeenCalled();
      expect(setEphemeral).not.toHaveBeenCalled();
      expect(replace).not.toHaveBeenCalled();
      expect(field().value === CODE).toBe(true);
      expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
      // It stands until the next press (:45), which asks again.
      typeCode("FFFFF-BBBBB-CCCCC-DDDDD-EEEEEE");
      expectLineAboveTheButton(line);
      lock.hold.mockResolvedValueOnce({ kind: "held" });
      fireEvent.click(screen.getByTestId("restore_submit"));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
      expect(lock.hold).toHaveBeenCalledTimes(2);
    });

    it("restores nothing with no account to hold it for", async () => {
      const lock = fakeLock();
      renderTicked(lock, createTokenStore());
      submit();
      await screen.findByRole("alert");
      expectLineAboveTheButton(OWN);
      expect(field().value === CODE).toBe(true);
      expect(lock.hold).not.toHaveBeenCalled();
      expect(restoreActor).not.toHaveBeenCalled();
    });

    it("restores nothing when another account became the active one meanwhile", async () => {
      const store = signedInStore();
      const lock = fakeLock(async () => {
        store.save({ accessToken: "access-2", refreshToken: "refresh-2", accountId: "acct-2" });
        return { kind: "held" };
      });
      renderTicked(lock, store);
      submit();
      await screen.findByRole("alert");
      expectLineAboveTheButton(OWN);
      expect(field().value === CODE).toBe(true);
      expect(lock.hold).toHaveBeenCalledWith("acct-1", "access-1");
      expect(restoreActor).not.toHaveBeenCalled();
    });

    // Restore.md:27: a typing slip spends no lock.
    it("is not asked for when the code has the wrong length", async () => {
      const lock = fakeLock();
      renderTicked(lock);
      submit("AAAAA-BBBBB");
      await screen.findByRole("alert");
      expectFieldLine(LENGTH);
      expect(lock.hold).not.toHaveBeenCalled();
      expect(restoreActor).not.toHaveBeenCalled();
    });

    it("is_never_asked_for_unticked", async () => {
      const lock = fakeLock();
      renderWithProviders(<RestoreForm store={fakeIdentityStore()} deviceLock={lock} />, {
        store: signedInStore(),
        flow: fakeFlow().flow,
      });
      submit();
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
      expect(lock.hold).not.toHaveBeenCalled();
      expect(lock.discard).toHaveBeenCalledWith("acct-1");
    });
  });

  // NetworkError.md:7: a refusal this device makes itself, and the button wakes.
  it("a tick that cannot be stored says so above the button, and the next press finishes", async () => {
    const identity = fakeIdentityStore();
    vi.spyOn(identity, "setEphemeral").mockRejectedValueOnce(new TypeError("storage blocked"));
    renderWithProviders(<RestoreForm store={identity} deviceLock={fakeLock()} />, {
      store: signedInStore(),
      flow: fakeFlow().flow,
    });
    fireEvent.click(screen.getByLabelText(/don't remember this account/i));
    submit();
    await screen.findByRole("alert");
    expectLineAboveTheButton("That didn't go through. Try again.");
    expect(field().value === CODE).toBe(true);
    expect(replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("restore_submit"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await identity.isEphemeral()).toBe(true);
  });

  it("a restore that breaks off wakes the button with the same line", async () => {
    vi.mocked(restoreActor).mockRejectedValueOnce(new TypeError("broke off"));
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    submit();
    await screen.findByRole("alert");
    expectLineAboveTheButton("That didn't go through. Try again.");
  });

  // Restore.md:27, :29, :31; RestoreError.md:3; RestoreLength.md:3.
  it.each([
    ["a code of the wrong length", "malformedCode", LENGTH],
    ["a code that does not open the backup", "wrongCode", WRONG],
  ] as const)("%s reads on the field, which keeps what was typed", async (_what, kind, line) => {
    restoreResult.value = { kind };
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    submit();
    await screen.findByRole("alert");
    expectFieldLine(line);
    // Compared as a boolean, so a failure never prints a code.
    expect(field().value === CODE).toBe(true);
    expect(replace).not.toHaveBeenCalled();
  });

  // Restore.md:15.
  it("typing_brings_no_line_before_the_press", () => {
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    for (const typed of ["A", "AAAAA-BBB", `${CODE}AAA`]) {
      typeCode(typed);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(field()).not.toHaveAttribute("aria-invalid");
    }
  });

  // RestoreLength.md:7, :9: the length is counted once the dashes and spaces are out.
  it("the_length_line_rechecks_as_the_reader_types_and_goes_at_26", async () => {
    restoreResult.value = { kind: "malformedCode" };
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    submit("AAAAA-BBBBB");
    await screen.findByRole("alert");
    typeCode("aaaaa bbbbb-ccccc ddddd-eeeee");
    expectFieldLine(LENGTH);
    typeCode("aaaaa bbbbb-ccccc ddddd-eeeeee");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(field()).not.toHaveAttribute("aria-invalid");
  });

  // Restore.md:45; RestoreError.md:7.
  it("the_wrong_code_line_stands_while_typing_and_goes_at_the_next_press", async () => {
    restoreResult.value = { kind: "wrongCode" };
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    submit();
    await screen.findByRole("alert");
    typeCode("FFFFF-BBBBB-CCCCC-DDDDD-EEEEEE");
    expectFieldLine(WRONG);
    vi.mocked(restoreActor).mockImplementationOnce(() => new Promise(() => {}));
    fireEvent.click(screen.getByTestId("restore_submit"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // Restore.md:33, :35; NetworkError.md:5 (an answered refusal, and one this
  // device makes itself, are the not-through line).
  it.each([
    ["no answer reaches the device", new TypeError("fetch failed"), "That didn't send. Try again."],
    [
      "the server answers INTERNAL",
      new CombinedGraphQLErrors({ errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      "That didn't go through. Try again.",
    ],
    ["the server refuses the read", new Error("keyBackup read was refused"), "That didn't go through. Try again."],
  ])("when %s the line stands above Restore the key, the retry", async (_when, cause, line) => {
    restoreResult.value = { kind: "failed", cause };
    renderWithProviders(<RestoreForm />, { store: signedInStore(), flow: fakeFlow().flow });
    submit();
    await screen.findByRole("alert");
    expectLineAboveTheButton(line);
    expect(field().value === CODE).toBe(true);
    // The server's answer stands until the next press (:45), typing or not.
    typeCode("FFFFF-BBBBB-CCCCC-DDDDD-EEEEEE");
    expectLineAboveTheButton(line);
    restoreResult.value = { kind: "restored" };
    fireEvent.click(screen.getByTestId("restore_submit"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  });

  // Restore.md:59, :61
  it.each([
    ["noBackup", /^There's no backup on the server to open\.$/],
    ["rateLimited", /^Too many tries\. Wait a little, then try again\.$/],
  ] as const)("says %s above Restore the key, keeps the field and restores nothing", async (kind, line) => {
    restoreResult.value = { kind };
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    submit();
    await screen.findByRole("alert");
    expectLineAboveTheButton(line);
    expect(field().value === CODE).toBe(true);
    expect(replace).not.toHaveBeenCalled();
  });

  // Restore.md:7, :49: held from the press itself, not from 200ms after it.
  it("the_arrow_reads_back_links_home_and_refuses_a_press_undimmed_until_the_answer", async () => {
    let answer: (result: RestoreResult) => void = () => {};
    vi.mocked(restoreActor).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    search.value = "from=%2Fsettings%2Fbackup";
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    const back = screen.getByRole("link", { name: "Back" });
    expect(back).toHaveAttribute("href", "/");
    expect(back).not.toHaveAttribute("aria-disabled");
    const face = back.className;
    submit();
    expect(back).toHaveAttribute("aria-disabled", "true");
    expect(fireEvent.click(back)).toBe(false);
    expect(back.className).toBe(face);
    answer({ kind: "wrongCode" });
    await screen.findByRole("alert");
    expect(back).not.toHaveAttribute("aria-disabled");
  });

  // Restore.jsx: the code's shape in the field, the box unticked, the closing words last.
  it("draws_the_placeholder_the_box_and_the_closing_words_as_the_board_does", () => {
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    expect(field()).toHaveAttribute("placeholder", "XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX");
    expect(field()).toHaveAttribute("enterkeyhint", "go");
    // The browser is told to keep no copy of a code typed here.
    expect(field()).toHaveAttribute("autocomplete", "off");
    expect(field()).not.toHaveAttribute("aria-describedby");
    expect(screen.getByLabelText("Don't remember this account on this device")).not.toBeChecked();
    const closing = screen.getByText(
      "This is the only way to restore your key. If the code is gone too, the key can't be brought back — your sign-in still works.",
    );
    expect(screen.getByTestId("restore_submit").compareDocumentPosition(closing)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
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
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(commit).toHaveTextContent(/^Restore the key$/);
  });

  it("draws no line between the title and the field (Restore)", () => {
    renderWithProviders(<RestoreForm />, { store: signedInStore() });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Restore your key");
    expect(screen.queryByText(/bring your signing key/)).not.toBeInTheDocument();
  });
});
