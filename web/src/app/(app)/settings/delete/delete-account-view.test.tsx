import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";

import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import type { IdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import { byNode } from "@/test/data-node";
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
import { deviceThings, plantDeviceThings } from "@/test/device-things";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { DeleteAccountView, mailRoute } from "./delete-account-view";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => "/settings/delete",
}));

const server = startMswServer();

function standing(deletionPath: string, accountDeletion: unknown = null) {
  return gqlLink.query("AccountDeletion", () =>
    HttpResponse.json({ data: { me: { __typename: "User", id: "u1", accountFreeze: null, deletionPath, accountDeletion } } }),
  );
}

function requestAnswers(accountDeletion: unknown = null) {
  return gqlLink.mutation("RequestAccountDeletion", () =>
    HttpResponse.json({
      data: { requestAccountDeletion: { __typename: "AccountDeletionPayload", accountDeletion, userErrors: [] } },
    }),
  );
}

/** The account's own read: whether it has a recovery code. */
function accountRead(keyBackupCreatedAt: string | null) {
  return gqlLink.query("SettingsAccount", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "u1",
          handle: "sol",
          email: "sol@solferreira.art",
          emailVerified: true,
          accountState: "MEMBER",
          actorPubkey: "pk",
          passwordChangedAt: null,
          keyBackupCreatedAt,
          pendingEmailChange: null,
          preferences: null,
          sessions: [],
        },
      },
    }),
  );
}

type Custody = { seed?: Uint8Array | null; keyOnDevice?: boolean; ephemeral?: boolean };

function renderScreen({
  seed = null,
  keyOnDevice = false,
  ephemeral = false,
  backup = fakeReveals(),
  identity = fakeIdentityStore({ keyOnDevice, seed, ephemeral }),
}: Custody & { backup?: ReturnType<typeof fakeReveals>; identity?: IdentityStore } = {}) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return renderWithProviders(
    <AccountDeletionProvider>
      <DeleteAccountView store={identity} backup={backup} />
    </AccountDeletionProvider>,
    { store },
  );
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
  replace.mockReset();
  server.use(accountRead(null));
});

afterEach(() => setClipboard(undefined));

const follows = (first: Element, second: Element) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

function applicantDeletes() {
  return gqlLink.mutation("DeleteApplicantAccount", () =>
    HttpResponse.json({
      data: { deleteApplicantAccount: { __typename: "DeleteApplicantAccountPayload", ok: true, userErrors: [] } },
    }),
  );
}

describe("DeleteAccount, the key step", () => {
  const PATHS = [
    ["BY_LINK", "member"],
    ["IMMEDIATE", "applicant"],
  ] as const;

  // DeleteAccount.md:51
  it.each(PATHS)("%s: the key stands above the commitment, both encodings under the lead", async (path, reader) => {
    server.use(standing(path));
    renderScreen({ keyOnDevice: true, seed: TEST_SEED });
    const step = await screen.findByTestId("deleteAccount.export");
    expect(screen.getByTestId("deleteAccount.export.lead")).toHaveTextContent(
      /^Your key is yours to keep\. Copy it before you go\.$/,
    );
    expect(screen.getByTestId("deleteAccount.export.pem.value").textContent).toBe(TEST_PEM);
    expect(screen.getByTestId("deleteAccount.export.hex.value").textContent).toBe(TEST_HEX);
    expect(follows(step, screen.getByTestId(byNode("deleteAccount.commit", reader)))).toBe(true);
    if (path === "BY_LINK") expect(follows(screen.getByTestId("deleteAccount.sweepHint"), step)).toBe(true);
  });

  it.each(PATHS)("%s: a device without the key draws no step", async (path, reader) => {
    server.use(standing(path));
    renderScreen();
    await screen.findByTestId(byNode("deleteAccount.commit", reader));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByTestId("deleteAccount.export")).not.toBeInTheDocument();
  });

  // DeleteAccount.md:53, :57
  it.each([
    ["the key shown and never copied", { keyOnDevice: true, seed: TEST_SEED }],
    ["the key sealed and never opened", { keyOnDevice: true }],
  ])("the mailed path never waits on it: %s", async (_case, custody) => {
    server.use(standing("BY_LINK"), requestAnswers());
    renderScreen(custody);
    await screen.findByTestId("deleteAccount.export");
    const commit = screen.getByTestId(byNode("deleteAccount.commit", "member"));
    expect(commit).toBeEnabled();
    fireEvent.click(commit);
    await waitFor(() => expect(push).toHaveBeenCalledWith(mailRoute(false)));
  });

  it.each([
    ["the key shown and never copied", { keyOnDevice: true, seed: TEST_SEED }],
    ["the key sealed and never opened", { keyOnDevice: true }],
  ])("the immediate path never waits on it: %s", async (_case, custody) => {
    server.use(standing("IMMEDIATE"), applicantDeletes());
    const { store } = renderScreen(custody);
    await screen.findByTestId("deleteAccount.export");
    fireEvent.click(screen.getByTestId(byNode("deleteAccount.commit", "applicant")));
    await waitFor(() => expect(store.hasSession()).toBe(false));
    // The key leaves the screen with the session.
    await waitFor(() => expect(keyInDocument()).toBe(false));
  });

  // DeleteAccount.md:57
  it("a sealed seed asks for the recovery code, a wrong one showing nothing", async () => {
    server.use(standing("BY_LINK"));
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
    expect(push).not.toHaveBeenCalled();
  });

  // nodes.json `DeleteAccount`: the step's paths in its web states, the key
  // shown, the seed sealed and the kept key's read failed, are the registered ones and no others.
  it("wears every path the board registers for the step", async () => {
    server.use(standing("IMMEDIATE"));
    const shown = renderScreen({ keyOnDevice: true, seed: TEST_SEED, ephemeral: true });
    await screen.findByTestId("deleteAccount.export.pem.value");
    await screen.findByTestId("deleteAccount.export.unkept");
    const worn = wornStepPaths("deleteAccount.export");
    shown.unmount();
    const sealed = renderScreen({ keyOnDevice: true, ephemeral: true, backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as const)) }) });
    fireEvent.change(await screen.findByTestId("deleteAccount.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("deleteAccount.export.show.action"));
    await screen.findByTestId("deleteAccount.export.fault");
    worn.push(...wornStepPaths("deleteAccount.export"));
    sealed.unmount();
    renderScreen({ keyOnDevice: true, seed: TEST_SEED, ephemeral: true, backup: fakeReveals({ revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" } as const)) }) });
    await screen.findByTestId("deleteAccount.export.fault");
    worn.push(...wornStepPaths("deleteAccount.export"));
    expect([...new Set(worn)].sort()).toEqual(registeredStepPaths("DeleteAccount", "deleteAccount.export"));
  });

  // DeleteAccount.md:73
  it.each(PATHS)("%s: a browser whose storage cannot be read draws no step and never waits", async (path, reader) => {
    server.use(standing(path));
    renderScreen({ identity: unreadableStorage() });
    const commit = await screen.findByTestId(byNode("deleteAccount.commit", reader));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByTestId("deleteAccount.export")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(commit).toBeEnabled();
  });

  // DeleteAccount.md:75
  it.each(PATHS)("%s: a kept key that cannot be read says so under the lead and never waits", async (path, reader) => {
    server.use(standing(path), requestAnswers(), applicantDeletes());
    const { store } = renderScreen({
      keyOnDevice: true,
      seed: TEST_SEED,
      backup: fakeReveals({ revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" } as const)) }),
    });
    const line = await screen.findByTestId("deleteAccount.export.fault");
    expect(line).toHaveTextContent(/^This browser no longer holds your key\.$/);
    expect(line.previousElementSibling).toBe(screen.getByTestId("deleteAccount.export.lead"));
    expect(keyInDocument()).toBe(false);
    fireEvent.click(screen.getByTestId(byNode("deleteAccount.commit", reader)));
    if (path === "BY_LINK") await waitFor(() => expect(push).toHaveBeenCalledWith(mailRoute(false)));
    else await waitFor(() => expect(store.hasSession()).toBe(false));
  });

  // DeleteAccount.md:75, YourKeyGate.md:45
  it.each(PATHS)("%s: a gate with no backup to open says so above Show my key and never waits", async (path, reader) => {
    server.use(standing(path));
    renderScreen({ keyOnDevice: true, backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as const)) }) });
    fireEvent.change(await screen.findByTestId("deleteAccount.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("deleteAccount.export.show.action"));
    const line = await screen.findByTestId("deleteAccount.export.fault");
    expect(line).toHaveTextContent(/^There's no backup on the server to open\.$/);
    expect(line.previousElementSibling).toBe(screen.getByTestId("deleteAccount.export.current"));
    expect(line.nextElementSibling).toBe(screen.getByTestId("deleteAccount.export.show"));
    expect(screen.getAllByRole("alert")).toEqual([line]);
    expect(keyInDocument()).toBe(false);
    expect(screen.getByTestId(byNode("deleteAccount.commit", reader))).toBeEnabled();
  });

  // DeleteAccount.md:61
  it("a copy lands and answers Copied, and nothing is sent or deleted", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard(writeText);
    let sent = false;
    server.use(
      standing("BY_LINK"),
      gqlLink.mutation("RequestAccountDeletion", () => {
        sent = true;
        return HttpResponse.json({ data: null });
      }),
    );
    renderScreen({ keyOnDevice: true, seed: TEST_SEED });
    fireEvent.click(await screen.findByRole("button", { name: "Copy the PEM block" }));
    expect(writeText).toHaveBeenLastCalledWith(TEST_PEM);
    expect(await screen.findByText("Copied")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy the raw hex" }));
    expect(writeText).toHaveBeenLastCalledWith(TEST_HEX);
    expect(sent).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  // DeleteAccount.md:63
  it("says the device won't keep it on the immediate path with the switch on", async () => {
    server.use(standing("IMMEDIATE"));
    renderScreen({ keyOnDevice: true, seed: TEST_SEED, ephemeral: true });
    expect(await screen.findByTestId("deleteAccount.export.unkept")).toHaveTextContent(/^This device won't keep it\.$/);
  });

  it.each([
    ["IMMEDIATE", false],
    ["BY_LINK", true],
    ["BY_LINK", false],
  ] as const)("%s with the switch %s never says it", async (path, ephemeral) => {
    server.use(standing(path));
    renderScreen({ keyOnDevice: true, seed: TEST_SEED, ephemeral });
    await screen.findByTestId("deleteAccount.export");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByTestId("deleteAccount.export.unkept")).not.toBeInTheDocument();
  });
});

describe("DeleteAccount, the note's recovery code", () => {
  const LINK_NOTE =
    "Nothing is deleted until you open that link. After that it runs in seven days, and you can cancel from any device until it does.";

  // DeleteAccount.md:69
  it("ends with the code's sentence where the account has one", async () => {
    server.use(standing("BY_LINK"), accountRead("2026-08-12T10:00:00Z"));
    renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId("deleteAccount.note").textContent).toBe(
        `${LINK_NOTE} Your recovery code stops working once the account is gone.`,
      ),
    );
  });

  // DeleteAccount.md:71, and an account not read is claimed nothing of.
  it.each([
    ["has none", () => accountRead(null)],
    ["could not be read", () => gqlLink.query("SettingsAccount", () => HttpResponse.error())],
  ])("never carries it where the account %s", async (_case, handler) => {
    server.use(standing("BY_LINK"), handler());
    renderScreen();
    await screen.findByTestId("deleteAccount.note");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByTestId("deleteAccount.note").textContent).toBe(LINK_NOTE);
  });
});

describe("DeleteAccount, the member's case (BY_LINK)", () => {
  beforeEach(() => server.use(standing("BY_LINK")));

  it("says_what_goes_and_what_stays_with_the_sweep_unticked_and_one_commitment", async () => {
    renderScreen();
    expect(await screen.findByTestId("deleteAccount.body")).toHaveTextContent(/^This takes your name off CoGra\./);
    expect(screen.getByTestId("deleteAccount.title")).toHaveTextContent("Delete account");
    expect(screen.getByTestId("deleteAccount.goes.label")).toHaveTextContent("What goes");
    expect(screen.getByTestId("deleteAccount.stays.label")).toHaveTextContent("What stays");
    // DeleteAccount.md:9: the notifications go too.
    expect(screen.getByTestId("deleteAccount.goes")).toHaveTextContent(
      "saved items, hidden accounts, what you have read, your notifications.",
    );
    expect(screen.getByTestId("deleteAccount.sweepHint")).toHaveTextContent(
      /^The words and pictures go out of your posts and comments, each leaving its mark\.$/,
    );
    expect(screen.getByRole("checkbox", { name: "Also remove what I posted" })).not.toBeChecked();
    expect(screen.getByTestId(byNode("deleteAccount.commit", "member"))).toHaveTextContent("Send the confirmation link");
    expect(screen.queryByText("Delete my account")).not.toBeInTheDocument();
    expect(screen.getByTestId("deleteAccount.note")).toHaveTextContent(
      "Nothing is deleted until you open that link. After that it runs in seven days, and you can cancel from any device until it does.",
    );
    // No typed confirmation, no password (DeleteAccount.md:13).
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByTestId("deleteAccount.header.back")).toHaveAttribute("href", "/settings");
  });

  it("ticking_the_sweep_schedules_nothing", async () => {
    let requested = false;
    server.use(
      gqlLink.mutation("RequestAccountDeletion", () => {
        requested = true;
        return HttpResponse.json({ data: null });
      }),
    );
    renderScreen();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Also remove what I posted" }));
    expect(screen.getByRole("checkbox", { name: "Also remove what I posted" })).toBeChecked();
    expect(requested).toBe(false);
  });

  it("send_records_the_sweep_choice_and_opens_the_mail_screen", async () => {
    let input: unknown = null;
    server.use(
      gqlLink.mutation("RequestAccountDeletion", ({ variables }) => {
        input = variables.input;
        return HttpResponse.json({
          data: { requestAccountDeletion: { __typename: "AccountDeletionPayload", accountDeletion: null, userErrors: [] } },
        });
      }),
    );
    renderScreen();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Also remove what I posted" }));
    fireEvent.click(screen.getByTestId(byNode("deleteAccount.commit", "member")));
    await waitFor(() => expect(push).toHaveBeenCalledWith(mailRoute(true)));
    expect(input).toEqual({ includeContent: true });
  });

  it("send_with_no_answer_keeps_the_choice_and_says_so_above_the_commit", async () => {
    server.use(gqlLink.mutation("RequestAccountDeletion", () => HttpResponse.error()));
    renderScreen();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Also remove what I posted" }));
    fireEvent.click(screen.getByTestId(byNode("deleteAccount.commit", "member")));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByRole("checkbox", { name: "Also remove what I posted" })).toBeChecked();
    expect(screen.getByTestId(byNode("deleteAccount.commit", "member"))).toHaveTextContent("Send the confirmation link");
    expect(push).not.toHaveBeenCalled();
  });

  // DeleteAccount.md:23 — the server answers INTERNAL (it rides the errors array).
  it("send_answered_internal_keeps_the_choice_and_says_the_not_through_line", async () => {
    server.use(
      gqlLink.mutation("RequestAccountDeletion", () =>
        HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      ),
    );
    renderScreen();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Also remove what I posted" }));
    fireEvent.click(screen.getByTestId(byNode("deleteAccount.commit", "member")));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.getByRole("checkbox", { name: "Also remove what I posted" })).toBeChecked();
    expect(screen.getByTestId(byNode("deleteAccount.commit", "member"))).toHaveTextContent("Send the confirmation link");
    expect(push).not.toHaveBeenCalled();
  });

  it("a_spent_mail_rate_limit_says_the_not_a_retry_line_above_the_commit_and_mails_nothing", async () => {
    server.use(
      gqlLink.mutation("RequestAccountDeletion", () =>
        HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "RATE_LIMITED" } }] }),
      ),
    );
    renderScreen();
    fireEvent.click(await screen.findByTestId(byNode("deleteAccount.commit", "member")));
    // DeleteAccount.md:23 — the line above, the commitment staying.
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(
      NOT_A_RETRY_LIMIT_LINE,
    );
    expect(screen.getByTestId(byNode("deleteAccount.commit", "member"))).toHaveTextContent("Send the confirmation link");
    expect(push).not.toHaveBeenCalled();
  });

  it("sending_reads_late_after_200ms_and_never_spins", async () => {
    server.use(
      gqlLink.mutation("RequestAccountDeletion", async () => {
        await delay(600);
        return HttpResponse.json({
          data: { requestAccountDeletion: { __typename: "AccountDeletionPayload", accountDeletion: null, userErrors: [] } },
        });
      }),
    );
    renderScreen();
    const commit = await screen.findByTestId(byNode("deleteAccount.commit", "member"));
    fireEvent.click(commit);
    expect(commit).toHaveTextContent("Send the confirmation link");
    await waitFor(() => expect(commit).toHaveTextContent("Sending the confirmation link…"), { timeout: 500 });
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("a_request_raced_into_a_confirmed_grace_opens_the_grace_page", async () => {
    server.use(
      requestAnswers({ __typename: "AccountDeletion", scheduledFor: "2030-01-01T00:00:00Z", includesContent: false }),
    );
    renderScreen();
    fireEvent.click(await screen.findByTestId(byNode("deleteAccount.commit", "member")));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings/delete/pending"));
    expect(push).not.toHaveBeenCalled();
  });
});

describe("DeleteAccount, the applicant's case (IMMEDIATE)", () => {
  beforeEach(() => server.use(standing("IMMEDIATE")));

  it("draws_one_sentence_and_delete_my_account_alone", async () => {
    renderScreen();
    expect(await screen.findByTestId("deleteAccount.body")).toHaveTextContent(
      "Nothing has landed yet — deleting removes your application and your account right away.",
    );
    expect(screen.getByTestId(byNode("deleteAccount.commit", "applicant"))).toHaveTextContent("Delete my account");
    expect(screen.queryByText("Send the confirmation link")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByTestId("deleteAccount.goes")).not.toBeInTheDocument();
  });

  // DeleteAccount.md:33, :37 — the press hands over the account it was drawn under.
  it.each([
    ["leave_this_browser_with_the_switch_on", true],
    ["stay_in_this_browser_with_the_switch_off", false],
  ])("the_accounts_things_%s", async (_name, forget) => {
    server.use(applicantDeletes());
    await plantDeviceThings("acct-1", { forget });
    const before = await deviceThings("acct-1");
    const { store } = renderScreen();
    fireEvent.click(await screen.findByTestId(byNode("deleteAccount.commit", "applicant")));
    await waitFor(() => expect(store.hasSession()).toBe(false));
    if (forget) await waitFor(async () => expect(await deviceThings("acct-1")).toEqual([]));
    else {
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(await deviceThings("acct-1")).toEqual(before);
    }
  });

  it("a_deletion_that_did_not_go_through_removes_nothing", async () => {
    server.use(gqlLink.mutation("DeleteApplicantAccount", () => HttpResponse.error()));
    await plantDeviceThings("acct-1", { forget: true });
    const before = await deviceThings("acct-1");
    renderScreen();
    fireEvent.click(await screen.findByTestId(byNode("deleteAccount.commit", "applicant")));
    await screen.findByTestId("commit-fault");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await deviceThings("acct-1")).toEqual(before);
  });

  it("delete_my_account_signs_out_onto_the_bare_view_with_its_snackbar", async () => {
    server.use(
      gqlLink.mutation("DeleteApplicantAccount", () =>
        HttpResponse.json({
          data: { deleteApplicantAccount: { __typename: "DeleteApplicantAccountPayload", ok: true, userErrors: [] } },
        }),
      ),
    );
    const { store } = renderScreen();
    fireEvent.click(await screen.findByTestId(byNode("deleteAccount.commit", "applicant")));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/feed"));
    expect(store.hasSession()).toBe(false);
    expect(screen.getByTestId("deletion-snackbar")).toHaveTextContent("Your account is deleted.");
    expect(push).not.toHaveBeenCalledWith(expect.stringContaining("/settings/delete/mail"));
  });

  it("deleting_reads_late_after_200ms_and_never_spins", async () => {
    server.use(
      gqlLink.mutation("DeleteApplicantAccount", async () => {
        await delay(600);
        return HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "FORBIDDEN" } }] });
      }),
    );
    renderScreen();
    const commit = await screen.findByTestId(byNode("deleteAccount.commit", "applicant"));
    fireEvent.click(commit);
    expect(commit).toHaveTextContent("Delete my account");
    // DeleteAccount.md:49 — the applicant's own present participle, in its place.
    await waitFor(() => expect(commit).toHaveTextContent("Deleting my account…"), { timeout: 500 });
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("delete_with_no_answer_says_so_and_deletes_nothing", async () => {
    server.use(gqlLink.mutation("DeleteApplicantAccount", () => HttpResponse.error()));
    const { store } = renderScreen();
    fireEvent.click(await screen.findByTestId(byNode("deleteAccount.commit", "applicant")));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't send. Try again.");
    expect(store.hasSession()).toBe(true);
    expect(screen.getByTestId(byNode("deleteAccount.commit", "applicant"))).toHaveTextContent("Delete my account");
  });

  // DeleteAccount.md:39 — the server answers INTERNAL.
  it("delete_answered_internal_says_the_not_through_line_and_deletes_nothing", async () => {
    server.use(
      gqlLink.mutation("DeleteApplicantAccount", () =>
        HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      ),
    );
    const { store } = renderScreen();
    fireEvent.click(await screen.findByTestId(byNode("deleteAccount.commit", "applicant")));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent("That didn't go through. Try again.");
    expect(store.hasSession()).toBe(true);
    expect(screen.getByTestId(byNode("deleteAccount.commit", "applicant"))).toHaveTextContent("Delete my account");
  });
});

describe("DeleteAccount, where it does not belong", () => {
  it("a_locked_account_has_no_request_screen", async () => {
    server.use(standing("LOCKED"));
    renderScreen();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
    expect(screen.queryByTestId("deleteAccount.body")).not.toBeInTheDocument();
  });

  it("a_deletion_in_its_grace_opens_its_own_page", async () => {
    server.use(
      standing("BY_LINK", { __typename: "AccountDeletion", scheduledFor: "2030-01-01T00:00:00Z", includesContent: false }),
    );
    renderScreen();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings/delete/pending"));
  });
});
