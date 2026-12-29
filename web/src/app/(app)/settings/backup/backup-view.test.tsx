import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { describe, expect, it, vi } from "vitest";

import type { BackupManager, PreparedBackup } from "@/lib/identity/backup";
import { createTokenStore } from "@/lib/session/token-store";
import { fakeIdentityStore } from "@/test/identity";
import { forgetTheLostLock, KEY_GONE_LAW, loseTheLock, NO_BACKUP_LAW, settingsAccountOf } from "@/test/key-gone";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { BackupView } from "./backup-view";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

// Whether the account has a backup, which every screen here reads: it has one unless a test says otherwise.
const accountWith = (backup: "none" | "one") =>
  gqlLink.query("SettingsAccount", () => HttpResponse.json(settingsAccountOf(backup, "acct-1")));
const server = startMswServer(accountWith("one"));

const CODE = "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE";

function preparedBackup(upload: PreparedBackup["upload"] = vi.fn(() => Promise.resolve({ kind: "uploaded" as const }))) {
  return { kind: "prepared" as const, backup: { code: CODE, upload } };
}

function fakeBackup(overrides: Partial<BackupManager> = {}): BackupManager {
  return {
    enable: vi.fn(() => Promise.resolve(preparedBackup())),
    rekey: vi.fn(() => Promise.resolve(preparedBackup())),
    revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" as const })),
    revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noSeed" as const })),
    ...overrides,
  };
}

function renderBackup({
  seed = null as Uint8Array | null,
  keyOnDevice = false,
  backup = fakeBackup(),
} = {}) {
  const identity = fakeIdentityStore({ keyOnDevice, seed });
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  renderWithProviders(<BackupView store={identity} backup={backup} />, { store });
  return { backup };
}

// SettingsBackupNone, SettingsBackup(+Error), SettingsBackupKeyAbsent and the
// code screen they open.
describe("the recovery-code screens", () => {
  it("offers one-step creation while the seed is retained", async () => {
    const { backup } = renderBackup({ seed: new Uint8Array(32), keyOnDevice: true });
    fireEvent.click(await screen.findByTestId("settings_backup_create"));
    expect(await screen.findByTestId("recoveryCode.code.value")).toHaveTextContent(CODE);
    expect(backup.enable).toHaveBeenCalled();
    expect(screen.getByTestId("recoveryCode.code.done")).toBeDisabled();
    fireEvent.change(screen.getByTestId("recoveryCode.code.confirm.input"), {
      target: { value: CODE },
    });
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    await waitFor(() =>
      expect(screen.queryByTestId("recoveryCode.code.value")).not.toBeInTheDocument(),
    );
    // SettingsBackupNone.md: settings returns with the backed-up snackbar.
    expect(push).toHaveBeenCalledWith("/settings?done=backup");
  });

  // SettingsBackup.md:31-35, RecoveryCode.md:35: the backup uploads at the
  // typed-back press, not when the code is made — leaving before it changes
  // nothing.
  it("uploads only at the typed-back press", async () => {
    const upload = vi.fn(() => Promise.resolve({ kind: "uploaded" as const }));
    renderBackup({
      keyOnDevice: true,
      backup: fakeBackup({ rekey: vi.fn(() => Promise.resolve(preparedBackup(upload))) }),
    });
    fireEvent.change(await screen.findByTestId("settings_rekey_code"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("settings_backup_rekey"));
    await screen.findByTestId("recoveryCode.code.value");
    expect(upload).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("recoveryCode.code.confirm.input"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings?done=backup"));
    expect(upload).toHaveBeenCalledOnce();
  });

  // RecoveryCode.md:39, :41: the code stays on screen with the retry, under
  // the line its answer reads as.
  it.each([
    ["no answer", { kind: "failed" as const, cause: new Error("net") }, "That didn't send. Try again."],
    [
      "CHALLENGE_EXPIRED",
      { kind: "refused" as const, errors: [{ message: "no", code: "CHALLENGE_EXPIRED" as const, field: null }] },
      "That didn't go through. Try again.",
    ],
    [
      "SIGNATURE_INVALID",
      { kind: "refused" as const, errors: [{ message: "no", code: "SIGNATURE_INVALID" as const, field: null }] },
      "That didn't go through. Try again.",
    ],
  ])("keeps the code and the retry after %s at the press", async (_, answer, line) => {
    push.mockClear();
    const upload = vi.fn(() => Promise.resolve(answer));
    renderBackup({
      seed: new Uint8Array(32),
      keyOnDevice: true,
      backup: fakeBackup({ enable: vi.fn(() => Promise.resolve(preparedBackup(upload))) }),
    });
    fireEvent.click(await screen.findByTestId("settings_backup_create"));
    fireEvent.change(await screen.findByTestId("recoveryCode.code.confirm.input"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    expect(await screen.findByTestId("settings_backup_code_fault")).toHaveTextContent(line);
    expect(screen.getByTestId("recoveryCode.code.value")).toHaveTextContent(CODE);
    expect(push).not.toHaveBeenCalled();
  });

  // RecoveryCode.md:67, RecoveryCodeMismatch.md:49, SettingsBackup.md:47 (round
  // 88 lane E, jakob 2026-12-16, point 28): the server refuses the backup with
  // RATE_LIMITED, the account's replacements for the hour spent -> the code
  // stays, the not-a-retry limit line stands above I've written it down, the
  // button stays, and never the not-through line.
  it("recovery_code_md_67_a_rate_limited_backup_reads_the_limit_line_above_the_button", async () => {
    push.mockClear();
    const limited = {
      kind: "refused" as const,
      errors: [{ message: "too many attempts, wait before retrying", code: "RATE_LIMITED" as const, field: null }],
    };
    const upload = vi.fn(() => Promise.resolve(limited));
    renderBackup({
      keyOnDevice: true,
      backup: fakeBackup({ rekey: vi.fn(() => Promise.resolve(preparedBackup(upload))) }),
    });
    fireEvent.change(await screen.findByTestId("settings_rekey_code"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("settings_backup_rekey"));
    fireEvent.change(await screen.findByTestId("recoveryCode.code.confirm.input"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    const line = await screen.findByTestId("settings_backup_code_fault");
    expect(line).toHaveTextContent(/^Limit reached for now\. Try again in a little while\.$/);
    expect(line).not.toHaveTextContent("That didn't go through");
    const done = screen.getByTestId("recoveryCode.code.done");
    expect(line.compareDocumentPosition(done) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("recoveryCode.code.value")).toHaveTextContent(CODE);
    expect(push).not.toHaveBeenCalled();
  });

  it("asks for the current code once the seed is wiped", async () => {
    const { backup } = renderBackup({ keyOnDevice: true });
    const input = await screen.findByTestId("settings_rekey_code");
    fireEvent.change(input, { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("settings_backup_rekey"));
    expect(await screen.findByTestId("recoveryCode.code.value")).toHaveTextContent(CODE);
    expect(backup.rekey).toHaveBeenCalledWith(CODE);
  });

  it.each([
    ["malformedCode" as const, "A recovery code is 26 characters."],
    ["wrongCode" as const, "That code doesn't check out."],
    ["noBackup" as const, "There's no backup on the server to replace."],
  ])("maps a %s re-key result", async (kind, expected) => {
    renderBackup({
      keyOnDevice: true,
      backup: fakeBackup({ rekey: vi.fn(() => Promise.resolve({ kind })) }),
    });
    fireEvent.change(await screen.findByTestId("settings_rekey_code"), {
      target: { value: CODE },
    });
    fireEvent.click(screen.getByTestId("settings_backup_rekey"));
    expect(await screen.findByRole("alert")).toHaveTextContent(expected);
  });

  // A leg that breaks is a failed one: it says that one's line and frees the press.
  it("a create that throws says its line and can be pressed again", async () => {
    const enable = vi.fn<BackupManager["enable"]>(() => Promise.reject(new Error("broken")));
    renderBackup({ seed: new Uint8Array(32), keyOnDevice: true, backup: fakeBackup({ enable }) });
    const commit = await screen.findByTestId("settings_backup_create");
    fireEvent.click(commit);
    expect(await screen.findByRole("alert")).toHaveTextContent(/^That didn't send\. Try again\.$/);
    expect(commit).not.toHaveAttribute("aria-busy");
    fireEvent.click(commit);
    expect(enable).toHaveBeenCalledTimes(2);
  });

  it("a replace that throws says its line, keeps the code typed and can be pressed again", async () => {
    const rekey = vi.fn<BackupManager["rekey"]>(() => Promise.reject(new Error("broken")));
    renderBackup({ keyOnDevice: true, backup: fakeBackup({ rekey }) });
    fireEvent.change(await screen.findByTestId("settings_rekey_code"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("settings_backup_rekey"));
    expect(await screen.findByTestId("commit-fault")).toHaveTextContent(/^That didn't send\. Try again\.$/);
    expect(screen.getByTestId("settings_rekey_code")).toHaveValue(CODE);
    fireEvent.click(screen.getByTestId("settings_backup_rekey"));
    expect(rekey).toHaveBeenCalledTimes(2);
  });

  // SettingsBackup.md:31 WHEN press Create a new recovery code in a browser
  // GIVEN the server answers INTERNAL -> the field keeps what was typed AND the
  // line That didn't go through. Try again. stands above Create a new recovery
  // code AND Create a new recovery code stays, the retry AND NEVER the old
  // backup changes. :29 the same press GIVEN no answer reaches the device reads
  // That didn't send. Try again.; the rate limit's line is as it was.
  it.each([
    [
      "INTERNAL as a top-level error",
      {
        kind: "failed" as const,
        cause: new CombinedGraphQLErrors({ errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      },
      "That didn't go through. Try again.",
    ],
    [
      "INTERNAL as a refusal",
      { kind: "refused" as const, errors: [{ message: "x", code: "INTERNAL" as const, field: null }] },
      "That didn't go through. Try again.",
    ],
    ["no answer", { kind: "failed" as const, cause: new TypeError("net") }, "That didn't send. Try again."],
    [
      "RATE_LIMITED",
      { kind: "refused" as const, errors: [{ message: "x", code: "RATE_LIMITED" as const, field: null }] },
      "Limit reached for now. Try again in a little while.",
    ],
  ])("a replace answered %s says its line above the commit and keeps the code typed", async (_answer, result, words) => {
    renderBackup({ keyOnDevice: true, backup: fakeBackup({ rekey: vi.fn(() => Promise.resolve(result)) }) });
    fireEvent.change(await screen.findByTestId("settings_rekey_code"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("settings_backup_rekey"));
    const line = await screen.findByTestId("commit-fault");
    expect(line.textContent).toBe(words);
    const commit = screen.getByTestId("settings_backup_rekey");
    expect(line.compareDocumentPosition(commit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(commit).toHaveTextContent(/^Create a new recovery code$/);
    expect(commit).toBeEnabled();
    expect(screen.getByTestId("settings_rekey_code")).toHaveValue(CODE);
    expect(screen.queryByTestId("recoveryCode.code.value")).not.toBeInTheDocument();
  });

  // NetworkError.md:13 with copy-voice's form placement: a FORBIDDEN answer
  // reads the not-through line above the submit, which stays the retry.
  it("reads a FORBIDDEN create as That didn't go through.", async () => {
    renderBackup({
      seed: new Uint8Array(32),
      keyOnDevice: true,
      backup: fakeBackup({
        enable: vi.fn(() =>
          Promise.resolve({
            kind: "refused" as const,
            errors: [{ code: "FORBIDDEN" as const, message: "no actor key", field: null }],
          }),
        ),
      }),
    });
    fireEvent.click(await screen.findByTestId("settings_backup_create"));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.getByTestId("settings_backup_create")).toBeInTheDocument();
  });

  it("points a keyless browser at restore", async () => {
    renderBackup();
    expect(await screen.findByTestId("settings_backup_no_actor")).toBeInTheDocument();
    expect(screen.getByTestId("settings_backup_restore")).toHaveAttribute("href", "/restore?from=%2Fsettings%2Fbackup");
  });

  // SettingsBackupNone.jsx / .md
  it("the_make_a_code_screen_carries_no_code_field_and_says_the_code_is_shown_once", async () => {
    renderBackup({ seed: new Uint8Array(32), keyOnDevice: true });
    expect(await screen.findByRole("heading", { level: 1, name: "Make a recovery code" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Without a recovery code, losing this device means losing your key. Your sign-in survives, but no one — including CoGra — can bring the key back.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings_backup_create")).toHaveTextContent("Create my recovery code");
    expect(
      screen.getByText("The code is shown once and never stored. Have somewhere to write it down before you go on."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to settings" })).toHaveAttribute("href", "/settings");
  });

  // SettingsBackup.jsx / .md
  it("the_replace_screen_waits_for_the_current_code_and_says_the_old_one_keeps_working", async () => {
    renderBackup({ keyOnDevice: true });
    expect(await screen.findByRole("heading", { level: 1, name: "A new recovery code" })).toBeInTheDocument();
    expect(screen.getByText("Waiting for your current recovery code")).toBeInTheDocument();
    expect(screen.getByTestId("settings_backup_rekey")).toBeDisabled();
    expect(screen.getByLabelText("Current recovery code")).toHaveAttribute("placeholder", "XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX");
    expect(
      screen.getByText(
        "Lost it? This browser can't make a new code without the current one. If the Android app holds your key, make the new code there.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The new code is shown once and never stored. Have somewhere to write it down before you go on — the old code keeps working until the new one is confirmed.",
      ),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("settings_rekey_code"), { target: { value: "a" } });
    expect(screen.getByTestId("settings_backup_rekey")).toBeEnabled();
  });

  it("a_short_code_answers_on_the_press_never_makes_a_code_and_re_checks_live", async () => {
    const { backup } = renderBackup({ keyOnDevice: true });
    fireEvent.change(await screen.findByTestId("settings_rekey_code"), { target: { value: "AAAAA" } });
    expect(screen.queryByText("A recovery code is 26 characters.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings_backup_rekey"));
    expect(await screen.findByText("A recovery code is 26 characters.")).toBeInTheDocument();
    expect(backup.rekey).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("settings_rekey_code"), { target: { value: CODE } });
    expect(screen.queryByText("A recovery code is 26 characters.")).not.toBeInTheDocument();
  });

  // SettingsBackupError.md: the refused code's line stands while typing.
  it("a_refused_code_stands_on_the_field_until_the_next_press", async () => {
    renderBackup({
      keyOnDevice: true,
      backup: fakeBackup({ rekey: vi.fn(() => Promise.resolve({ kind: "wrongCode" as const })) }),
    });
    fireEvent.change(await screen.findByTestId("settings_rekey_code"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("settings_backup_rekey"));
    expect(await screen.findByText("That code doesn't check out.")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("settings_rekey_code"), { target: { value: `${CODE}x` } });
    expect(screen.getByText("That code doesn't check out.")).toBeInTheDocument();
    expect(screen.getByTestId("settings_rekey_code")).toHaveAttribute("aria-invalid", "true");
  });

  // SettingsBackupKeyAbsent.jsx / .md
  it("with_the_key_elsewhere_the_notice_leads_and_no_field_or_commit_stands", async () => {
    renderBackup();
    const notice = await screen.findByTestId("settings_backup_no_actor");
    expect(notice).toHaveTextContent("Your key isn't on this browser");
    expect(notice).toHaveTextContent("Making a new code needs the key itself. Your current recovery code keeps working.");
    expect(screen.getByRole("button", { name: "Your key" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "A new recovery code" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByText("Create a new recovery code")).not.toBeInTheDocument();
  });

  // KeyElsewhereNoBackup.md:17: no code keeps working where none was made.
  it("says there is no backup, with no restore and no word of a current code", async () => {
    server.use(accountWith("none"));
    renderBackup();
    await waitFor(() => expect(screen.getByTestId("settings_backup_no_actor")).toHaveTextContent(NO_BACKUP_LAW));
    expect(screen.queryByText(/keeps working/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings_backup_restore")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Your key" })).toBeInTheDocument();
  });

  // SettingsBackupKeyAbsent.md:25
  it("says the account can't sign anymore, with no help and no restore", async () => {
    loseTheLock("acct-1");
    try {
      server.use(accountWith("none"));
      renderBackup();
      await waitFor(() => expect(screen.getByTestId("settings_backup_no_actor").textContent).toBe(KEY_GONE_LAW));
      expect(screen.queryByTestId("settings_backup_restore")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Your key" })).not.toBeInTheDocument();
    } finally {
      forgetTheLostLock("acct-1");
    }
  });
});
