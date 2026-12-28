// What the replace screen says when the server itself answers, through the real
// backup manager: the sibling suite hands the view a result, this one proves
// which result an answered fault becomes.

import { fireEvent, screen } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { expect, it, vi } from "vitest";

import { RecoveryCode } from "@/lib/crypto/key-backup";
import { createTokenStore } from "@/lib/session/token-store";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { BackupView } from "./backup-view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

const server = startMswServer(
  // The day the current code was made, which this suite does not ask about.
  gqlLink.query("SettingsAccount", () => HttpResponse.error()),
);

// SettingsBackup.md:31 GIVEN the server answers INTERNAL -> the line That
// didn't go through. Try again. stands above Create a new recovery code; :29
// GIVEN no answer reaches the device -> the line That didn't send. Try again.
it.each([
  [
    "INTERNAL",
    () => HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
    "That didn't go through. Try again.",
  ],
  ["no answer", () => HttpResponse.error(), "That didn't send. Try again."],
])("the current backup's read answered %s reads its line", async (_answer, reply, words) => {
  let asked = 0;
  server.use(
    gqlLink.query("KeyBackup", () => {
      asked += 1;
      return reply();
    }),
  );
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  renderWithProviders(<BackupView store={fakeIdentityStore({ keyOnDevice: true })} />, { store });
  const code = RecoveryCode.generate().display();
  fireEvent.change(await screen.findByTestId("settings_rekey_code"), { target: { value: code } });
  fireEvent.click(screen.getByTestId("settings_backup_rekey"));
  const line = await screen.findByTestId("commit-fault");
  expect(asked).toBe(1);
  // Compared as a flag, so a failure prints no code.
  expect((screen.getByTestId("settings_rekey_code") as HTMLInputElement).value === code).toBe(true);
  expect(line.textContent).toBe(words);
});
