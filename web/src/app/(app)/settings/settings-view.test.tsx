import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { keepExpiredCards, raiseExpiredCard, readExpiredCards } from "@/lib/didnt-sign/expired-cards";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import type { Outcome } from "@/lib/api/outcome";
import { closeKeptBatchSeal, keptBatchRowsSettledForTests, resetKeptBatchForTests, signKeptBatch } from "@/lib/stance/kept-batch";
import { keepPick, listKeptPicks } from "@/lib/stance/kept-picks";
import { addDidntSignRow, listDidntSignRows, type NewDidntSignRow } from "@/lib/didnt-sign/rows";
import type { StanceCommit } from "@/lib/stance/stance-data";
import { RUNNING_VERSION } from "@/lib/release/running-version";
import { REPORT_ADDRESS } from "@/lib/report/report-problem";
import { createTokenStore } from "@/lib/session/token-store";
import { accountFilterLevel, setAccountFilterLevel } from "@/lib/settings/sensitive-content";
import type { HoldAnswer } from "@/lib/identity/device-lock";
import type { IdentityStore } from "@/lib/identity/store";
import { buttonClassName } from "@/lib/ui/button";
import { fakeIdentityStore } from "@/test/identity";
import { keyInDocument, TEST_HEX, TEST_SEED } from "@/test/key-reveal";
import { hiddenHandlers, hiddenLog } from "@/test/hidden";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { SettingsView } from "./settings-view";

const push = vi.fn();
const replace = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => search,
  usePathname: () => "/settings",
}));

/** The account's deletion standing, as the server reads it (OS-15). */
function deletionHandler(deletionPath: string, accountDeletion: unknown = null) {
  return gqlLink.query("AccountDeletion", () =>
    HttpResponse.json({ data: { me: { __typename: "User", id: "u1", accountFreeze: null, deletionPath, accountDeletion } } }),
  );
}

const server = startMswServer();

const DAY_MS = 86_400_000;
/** The forget switch's standing line, and the one a refused device lock puts in its place (Settings.md:183). */
const FORGET_LINE = "Your key, your draft, any kept picks and what you've seen are cleared from this browser when you sign out.";
const LIMIT_LINE = "Limit reached for now. Try again in a little while.";
/** A profile change watched and its did-not-land notice standing (`profile-change-fate.ts`). */
const PROFILE_FATE = JSON.stringify({ watching: [["w-1"]], expired: true });
/** One `Didn't sign` row, nothing staged (`didnt-sign/rows.ts`). */
const DIDNT_SIGN_ROW: NewDidntSignRow = {
  kind: "profileChange",
  name: "sol",
  mark: { kind: "person", handle: "sol", avatarUrl: null },
  pressedAt: Date.now(),
  retry: { kind: "none" },
};

type Session = {
  id: string;
  deviceLabel: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  isCurrent: boolean;
};

function ago(days: number): string {
  return new Date(Date.now() - days * DAY_MS).toISOString();
}

const SESSIONS: Session[] = [
  { id: "s2", deviceLabel: "Pixel 8", createdAt: ago(9), lastUsedAt: ago(2), isCurrent: false },
  { id: "s1", deviceLabel: "Firefox on Ubuntu", createdAt: ago(1), lastUsedAt: null, isCurrent: true },
  { id: "s3", deviceLabel: null, createdAt: ago(60), lastUsedAt: ago(45), isCurrent: false },
];

function account(overrides: Record<string, unknown> = {}) {
  return {
    __typename: "User",
    id: "u1",
    handle: "sol",
    email: "sol@solferreira.art",
    emailVerified: true,
    accountState: "MEMBER",
    actorPubkey: "pk",
    passwordChangedAt: ago(21),
    keyBackupCreatedAt: "2026-08-12T10:00:00Z",
    pendingEmailChange: null,
    preferences: { __typename: "UserPreferences", defaultLicense: null },
    sessions: SESSIONS.map((session) => ({ __typename: "Session", ...session })),
    ...overrides,
  };
}

function accountHandler(overrides: Record<string, unknown> = {}) {
  return gqlLink.query("SettingsAccount", () => HttpResponse.json({ data: { me: account(overrides) } }));
}

function okMutation(operation: string, payloadType: string, extra: Record<string, unknown> = {}) {
  return gqlLink.mutation(operation, () =>
    HttpResponse.json({
      data: {
        [operation.charAt(0).toLowerCase() + operation.slice(1)]: {
          __typename: payloadType,
          userErrors: [],
          ...extra,
        },
      },
    }),
  );
}

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

/**
 * How this browser's key check answers: at once (the default), only once the
 * test releases it (`held`), or never, because custody cannot be read
 * (`unavailable`, the IndexedDB rejection `use-key-on-device.ts` names).
 */
type KeyCheck = "settled" | "held" | "unavailable";

function renderSettings({
  keyOnDevice = true,
  seed = null as Uint8Array | null,
  ephemeral = false,
  keyCheck = "settled" as KeyCheck,
} = {}) {
  const custody = fakeIdentityStore({ keyOnDevice, seed, ephemeral });
  let releaseKeyCheck = () => {};
  const held = new Promise<void>((resolve) => {
    releaseKeyCheck = resolve;
  });
  const identity: IdentityStore =
    keyCheck === "settled"
      ? custody
      : {
          ...custody,
          actorKey: () =>
            keyCheck === "held"
              ? held.then(() => custody.actorKey())
              : Promise.reject(new Error("storage blocked")),
          actorSeed: () =>
            keyCheck === "held"
              ? held.then(() => custody.actorSeed())
              : Promise.reject(new Error("storage blocked")),
        };
  const drafts = { clear: vi.fn(async () => {}) };
  const seals = { forget: vi.fn(async () => {}) };
  const forgetSeenRecord = vi.fn<(account: string) => Promise<void>>(async () => {});
  const erase = vi.fn(async () => {});
  const leave = vi.fn();
  const tokens = signedInStore();
  // The device lock's two settings-side calls (sign-out-custody §3.4-§3.5);
  // the engine itself is covered by `device-lock.test.ts`.
  const deviceLock = {
    ensureHeld: vi.fn<(account: string) => Promise<"held" | "failed">>(async () => "held"),
    // `Sign out, keep them locked`'s hold, answering why none is held (SignOutConfirm.md:27-31).
    hold: vi.fn<(account: string) => Promise<HoldAnswer>>(async () => ({ kind: "held" })),
    discard: vi.fn(async () => {}),
    // LOCK as the engine runs it: the tokens go first (its step 2), then the
    // set is sealed — the sealing itself is `device-lock.test.ts`'s.
    lock: vi.fn<(account: string, clearTokens: () => void) => Promise<boolean>>(async (_account, clear) => {
      clear();
      return true;
    }),
  };
  const rendered = renderWithProviders(
    <AccountDeletionProvider>
      <SettingsView
        store={identity}
        drafts={drafts}
        seals={seals}
        forgetSeenRecord={forgetSeenRecord}
        erase={erase}
        leave={leave}
        deviceLock={deviceLock}
      />
    </AccountDeletionProvider>,
    { store: tokens },
  );
  /** Whether the key is still in custody, read past any held or failing check. */
  const keyKept = () => custody.actorKey().then((key) => key !== null);
  return {
    ...rendered,
    identity,
    drafts,
    seals,
    forgetSeenRecord,
    tokens,
    erase,
    leave,
    deviceLock,
    releaseKeyCheck: () => act(async () => releaseKeyCheck()),
    keyKept,
  };
}

/** The node a registered path names (`data-node.ts`). */
const byNode = (path: string, key?: string) =>
  key === undefined
    ? screen.getByTestId(path)
    : screen.getAllByTestId(path).find((element) => element.getAttribute("data-testid-key") === key)!;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  setAccountFilterLevel(null);
  delete document.documentElement.dataset.theme;
  push.mockReset();
  replace.mockReset();
  search = new URLSearchParams();
  server.use(accountHandler(), deletionHandler("BY_LINK"));
});

describe("the settings page", () => {
  it("groups_stand_in_the_ruled_order", async () => {
    renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    const groups = [
      "settings.theme",
      "settings.stance",
      "settings.writing",
      "settings.reading",
      "settings.people",
      "settings.sensitive",
      "settings.backup",
      "settings.sessions",
      "settings.credentials",
      "settings.about",
      "settings.leaving",
      "settings.ending",
    ].map((path) => screen.getByTestId(path));
    for (let i = 1; i < groups.length; i += 1) {
      // Each group follows the one before it in the document.
      expect(groups[i - 1].compareDocumentPosition(groups[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getByTestId("settings.stance.label")).toHaveTextContent("Giving an opinion");
  });

  it("delete_account_is_the_last_row_quiet_with_the_members_footnote", async () => {
    renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    const row = screen.getByTestId("settings.ending.delete");
    expect(screen.getByTestId("settings.ending")).toHaveAccessibleName("Delete account");
    expect(screen.getByTestId("settings.ending.delete.label")).toHaveTextContent("Delete account");
    expect(screen.getByTestId("settings.ending.delete.chevron")).toBeInTheDocument();
    expect(screen.getByTestId("settings.ending.footnote")).toHaveTextContent(
      "Nothing is deleted here. The next screen says what goes and what stays, and the deletion is confirmed by a link we email you.",
    );
    // The mailed path's row opens the request screen (DeleteAccount.md:3).
    await waitFor(() => {
      fireEvent.click(row);
      expect(push).toHaveBeenCalledWith("/settings/delete");
    });
  });

  it("an_applicants_delete_footnote_drops_the_mailed_link", async () => {
    // Keyed on the server's path, never on the account state (OS-15).
    server.use(deletionHandler("IMMEDIATE"));
    renderSettings();
    await waitFor(() =>
      expect(screen.getByTestId("settings.ending.footnote")).toHaveTextContent(
        /^Nothing is deleted here\. The next screen says what goes and what stays\.$/,
      ),
    );
    fireEvent.click(screen.getByTestId("settings.ending.delete"));
    expect(push).toHaveBeenCalledWith("/settings/delete");
  });

  it("a_locked_row_wears_the_locked_look_and_answers_with_a_snackbar", async () => {
    server.use(deletionHandler("LOCKED"));
    renderSettings();
    const row = screen.getByTestId("settings.ending.delete");
    await waitFor(() => expect(row).toHaveAttribute("aria-disabled", "true"));
    expect(row.className).toContain("opacity-[var(--state-disabled)]");
    // Still tappable: the tap is how it says why (Settings.md:175).
    fireEvent.click(row);
    expect(await screen.findByTestId("settings-snackbar")).toHaveTextContent(
      "You can delete your account once your registration lands.",
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("the_lock_is_the_servers_never_the_account_states", async () => {
    // An applicant the server reads BY_LINK (item 69's registered applicant)
    // walks the mailed path; nothing here re-derives a lock.
    server.use(accountHandler({ accountState: "APPLICANT" }), deletionHandler("BY_LINK"));
    renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    await waitFor(() => {
      fireEvent.click(screen.getByTestId("settings.ending.delete"));
      expect(push).toHaveBeenCalledWith("/settings/delete");
    });
    expect(screen.getByTestId("settings.ending.delete")).not.toHaveAttribute("aria-disabled");
  });

  it("during_the_grace_the_row_counts_down_the_footnote_goes_and_the_band_rides", async () => {
    server.use(
      deletionHandler("BY_LINK", {
        __typename: "AccountDeletion",
        scheduledFor: new Date(Date.now() + 6 * 86_400_000).toISOString(),
        includesContent: false,
      }),
    );
    renderSettings();
    expect(await screen.findByTestId("settings.ending.delete.status")).toHaveTextContent("Deletion in 6 days");
    expect(screen.queryByTestId("settings.ending.footnote")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings.deletionBand.line")).toHaveTextContent("Your account is deleted in 6 days.");
    fireEvent.click(screen.getByTestId("settings.ending.delete"));
    // The grace page, never the request screen (SettingsDeleting.md:13).
    expect(push).toHaveBeenCalledWith("/settings/delete/pending");
  });

  it("the_bands_cancel_restores_the_row_and_its_footnote", async () => {
    server.use(
      deletionHandler("BY_LINK", {
        __typename: "AccountDeletion",
        scheduledFor: new Date(Date.now() + 6 * 86_400_000).toISOString(),
        includesContent: false,
      }),
      okMutation("CancelAccountDeletion", "AccountDeletionPayload", { accountDeletion: null }),
    );
    renderSettings();
    fireEvent.click(await screen.findByTestId("settings.deletionBand.cancel"));
    expect(await screen.findByTestId("deletion-snackbar")).toHaveTextContent(
      "Canceled — your account stays.",
    );
    expect(screen.queryByTestId("settings.deletionBand")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings.ending.delete.status")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings.ending.footnote")).toBeInTheDocument();
  });

  it("the_grace_pages_cancel_returns_with_the_canceled_snackbar", async () => {
    search = new URLSearchParams("done=deletionCanceled");
    renderSettings();
    expect(await screen.findByTestId("settings-snackbar")).toHaveTextContent(
      "Canceled — your account stays.",
    );
  });

  it("back_returns_to_the_own_profile", async () => {
    renderSettings();
    const back = await screen.findByTestId("settings.header.back");
    expect(back).toHaveAttribute("href", "/profile");
    expect(back).toHaveAccessibleName("Back to your profile");
    expect(screen.getByTestId("settings.header.title")).toHaveTextContent("Settings");
  });

  it("header_stays_pinned_while_scrolling", async () => {
    renderSettings();
    const header = await screen.findByTestId("settings.header");
    // The header and its band are one block inside the pinned bar.
    expect(header.closest(".sticky")).toHaveClass("sticky", "top-0");
  });

  it("carries no restore card and no collapsing top", async () => {
    renderSettings({ keyOnDevice: false });
    await screen.findByTestId("settings.credentials.password.status");
    expect(screen.queryByTestId("home_restore")).not.toBeInTheDocument();
    expect(screen.queryByTestId("collapsing-top")).not.toBeInTheDocument();
  });

  it("theme_choice_repaints_and_stays_on_this_device", async () => {
    renderSettings();
    const auto = await screen.findByTestId("settings.theme.picker.autoOption");
    expect(auto).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByTestId("settings.theme.picker.darkOption"));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("cogra.theme")).toBe("dark");
    await waitFor(() =>
      expect(screen.getByTestId("settings.theme.picker.darkOption")).toHaveAttribute("aria-pressed", "true"),
    );
  });

  it("auto_follows_the_device_setting", async () => {
    window.localStorage.setItem("cogra.theme", "light");
    document.documentElement.dataset.theme = "light";
    renderSettings();
    fireEvent.click(await screen.findByTestId("settings.theme.picker.autoOption"));
    // Auto leaves the attribute off, where the stylesheet follows the device.
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(window.localStorage.getItem("cogra.theme")).toBe("auto");
  });

  it("exactly_one_opinion_input_stands_selected", async () => {
    renderSettings();
    const radios = within(await screen.findByTestId("settings.stance")).getAllByRole("radio");
    expect(radios.filter((radio) => (radio as HTMLInputElement).checked)).toHaveLength(1);
    fireEvent.click(screen.getByTestId("settings.stance.sliders"));
    await waitFor(() =>
      expect(screen.getByTestId("settings.stance.sliders").querySelector("input")).toBeChecked(),
    );
    expect(screen.getByTestId("settings.stance.pad").querySelector("input")).not.toBeChecked();
    // Kept for this account alone (design/backlog.md item 20.10).
    expect(window.localStorage.getItem("cogra.stanceInputMode.acct-1")).toBe("sliders");
    expect(window.localStorage.getItem("cogra.stanceInputMode")).toBeNull();
  });

  // Round 84 retired the multi-action switch row: Writing holds the default
  // license alone, and no switch stands for the batch confirmation.
  it("the Writing group holds no multi-action switch, only the default license", async () => {
    renderSettings();
    const writing = await screen.findByTestId("settings.writing");
    expect(within(writing).getByTestId("settings.writing.license")).toHaveTextContent("Default license");
    expect(screen.getByTestId("settings.writing.footnote").textContent).toBe(
      "A post's license is settled when it is first signed and never changes.",
    );
    expect(screen.queryByTestId("settings.writing.confirm")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain("Confirm multi-action submits");
    expect(within(writing).queryByRole("switch")).not.toBeInTheDocument();
  });

  it("exact_values_switch_is_device_local", async () => {
    renderSettings();
    const row = await screen.findByTestId("settings.reading.exact");
    expect(row).toHaveAttribute("aria-checked", "false");
    fireEvent.click(row);
    await waitFor(() => expect(row).toHaveAttribute("aria-checked", "true"));
    expect(window.localStorage.getItem("cogra.exactValues")).toBe("on");
  });

  it("hidden_row_is_inert_and_reads_none_when_nobody_is_hidden", async () => {
    renderSettings();
    const row = await screen.findByTestId("settings.people.hidden");
    expect(row.tagName).toBe("DIV");
    expect(screen.getByTestId("settings.people.hidden.value")).toHaveTextContent("None");
    expect(screen.queryByTestId("settings.people.hidden.chevron")).not.toBeInTheDocument();
  });

  it("reads the recovery code's date, and Not made yet without one", async () => {
    renderSettings();
    expect(await screen.findByTestId("settings.backup.recovery.status")).toHaveTextContent(
      "Last created 12.08.2026",
    );
    expect(screen.getByTestId("settings.backup.footnote")).toHaveTextContent(
      "Your recovery code is the only way back.",
    );
  });

  it("an unbacked key reads Not made yet and says it can't be brought back", async () => {
    server.use(accountHandler({ keyBackupCreatedAt: null }));
    renderSettings();
    expect(await screen.findByTestId("settings.backup.recovery.status")).toHaveTextContent("Not made yet");
    expect(screen.getByTestId("settings.backup.footnote")).toHaveTextContent(
      "Until you make a recovery code, it can't be brought back.",
    );
  });

  it("an applicant before the key ceremony reads Not made yet on both rows and opens the ceremony", async () => {
    server.use(accountHandler({ actorPubkey: null, keyBackupCreatedAt: null, accountState: "APPLICANT" }));
    renderSettings({ keyOnDevice: false });
    expect(await screen.findByTestId("settings.backup.key.status")).toHaveTextContent("Not made yet");
    fireEvent.click(screen.getByTestId("settings.backup.recovery"));
    // `from=settings` carries the way back to a refusal on a browser that
    // cannot hold a key (KeyCeremonyUnsupported.md: "from a key row in settings").
    expect(push).toHaveBeenCalledWith("/key?from=settings");
    fireEvent.click(screen.getByTestId("settings.backup.key"));
    expect(push).toHaveBeenLastCalledWith("/key?from=settings");
  });

  it("current_session_reads_this_browser and carries no Revoke", async () => {
    renderSettings();
    expect(await screen.findAllByTestId("settings.sessions.session.status")).toHaveLength(3);
    const first = byNode("settings.sessions.session", "1");
    expect(first).toHaveTextContent("Firefox on Ubuntu");
    expect(within(first).getByTestId("settings.sessions.session.status")).toHaveTextContent("This browser");
    expect(within(first).queryByTestId("settings.sessions.session.revoke")).not.toBeInTheDocument();
    const second = byNode("settings.sessions.session", "2");
    expect(second).toHaveTextContent("Pixel 8");
    expect(second).toHaveTextContent("Last used 2d");
    // Past the ladder's thirty days an age is a date.
    const third = byNode("settings.sessions.session", "3");
    expect(third).toHaveTextContent("Unnamed device");
    expect(third).toHaveTextContent(/Last used \d\d\.\d\d\.\d{4}/);
  });

  // SettingsRow.jsx `cut` (jakob 2026-12-21, long-text audit, Q2): the label is
  // the client's own text, so it is one line and `Revoke` keeps its room.
  it("a_long_device_label_stands_on_one_line_cut_at_its_end", async () => {
    const label = "W".repeat(100);
    server.use(
      accountHandler({
        sessions: [{ __typename: "Session", ...SESSIONS[1] }, { __typename: "Session", ...SESSIONS[0], deviceLabel: label }],
      }),
    );
    renderSettings();
    expect(await screen.findAllByTestId("settings.sessions.session.label")).toHaveLength(2);
    const shown = within(byNode("settings.sessions.session", "2")).getByTestId("settings.sessions.session.label");
    expect(shown).toHaveTextContent(label);
    expect(shown).toHaveClass("truncate");
    expect(shown.parentElement).toHaveClass("min-w-0");
    // The product's own labels keep wrapping.
    expect(screen.getByTestId("settings.credentials.password.label")).not.toHaveClass("truncate");
  });

  it("the_sessions_group_carries_no_footnote", async () => {
    renderSettings();
    expect(await screen.findAllByTestId("settings.sessions.session.status")).toHaveLength(3);
    expect(screen.queryByTestId("settings.sessions.footnote")).not.toBeInTheDocument();
  });

  it("revoke_removes_the_row_and_names_the_device", async () => {
    server.use(okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s2" } }));
    renderSettings();
    await screen.findByText("Pixel 8");
    fireEvent.click(within(byNode("settings.sessions.session", "2")).getByTestId("settings.sessions.session.revoke"));
    expect(await screen.findByTestId("settings-snackbar")).toHaveTextContent("Signed out of Pixel 8.");
    expect(screen.queryByText("Pixel 8")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("revoke_moves_focus_to_the_next_row", async () => {
    server.use(okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s2" } }));
    renderSettings();
    await screen.findByText("Pixel 8");
    fireEvent.click(within(byNode("settings.sessions.session", "2")).getByTestId("settings.sessions.session.revoke"));
    await screen.findByTestId("settings-snackbar");
    await waitFor(() => expect(document.activeElement).toHaveTextContent("Unnamed device"));
  });

  it("revoke_reads_revoking_after_200ms_and_never_spins", async () => {
    server.use(
      gqlLink.mutation("RevokeSession", async () => {
        await delay(400);
        return HttpResponse.json({
          data: {
            revokeSession: {
              __typename: "RevokeSessionPayload",
              session: { __typename: "Session", id: "s2" },
              userErrors: [],
            },
          },
        });
      }),
    );
    renderSettings();
    await screen.findByText("Pixel 8");
    const revoke = within(byNode("settings.sessions.session", "2")).getByTestId("settings.sessions.session.revoke");
    fireEvent.click(revoke);
    // Never within 200ms.
    expect(revoke).toHaveTextContent("Revoke");
    expect(revoke).not.toHaveTextContent("Revoking…");
    await waitFor(() => expect(revoke).toHaveTextContent("Revoking…"));
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    // The delayed revoke lands inside this test, never the next one's.
    expect(await screen.findByTestId("settings-snackbar")).toHaveTextContent("Signed out of Pixel 8.");
  });

  // Settings.md:111 — no answer and an answered refusal alike: the row stays,
  // its line last on it in the failure voice with Retry, never the snackbar.
  it.each([
    ["no answer", () => HttpResponse.error()],
    [
      "an answered refusal",
      () =>
        HttpResponse.json({
          data: {
            revokeSession: {
              __typename: "RevokeSessionPayload",
              session: null,
              userErrors: [{ __typename: "UserError", code: "NOT_FOUND", message: "no such session", field: ["id"] }],
            },
          },
        }),
    ],
  ])("a_revoke_with_%s_keeps_the_row_with_its_line_and_retry", async (_, answer) => {
    server.use(gqlLink.mutation("RevokeSession", answer));
    renderSettings();
    await screen.findByText("Pixel 8");
    fireEvent.click(within(byNode("settings.sessions.session", "2")).getByTestId("settings.sessions.session.revoke"));
    const row = () => byNode("settings.sessions.session", "2");
    const line = await within(row()).findByRole("alert");
    expect(line).toHaveTextContent(/^That didn't go through\.$/);
    expect(line.className).toMatch(/\btext-error\b/);
    const status = within(row()).getByTestId("settings.sessions.session.status");
    // Last on the row: the age first, then the line, then Retry at its end.
    expect(status.textContent).toBe("Last used 2dThat didn't go through. Retry");
    // Revoke gives way while the line stands.
    expect(within(row()).queryByTestId("settings.sessions.session.revoke")).toBeNull();
    // Never the snackbar.
    expect(screen.queryByTestId("settings-snackbar")?.textContent ?? "").not.toMatch(/didn't/);
  });

  // Settings.md:113 — Retry asks the same revoke again; its wait reads Revoking….
  it("retry_on_a_failed_revoke_asks_again_and_waits_as_revoking", async () => {
    let calls = 0;
    server.use(
      gqlLink.mutation("RevokeSession", async () => {
        calls += 1;
        if (calls === 1) return HttpResponse.error();
        await delay(400);
        return HttpResponse.json({
          data: {
            revokeSession: {
              __typename: "RevokeSessionPayload",
              session: { __typename: "Session", id: "s2" },
              userErrors: [],
            },
          },
        });
      }),
    );
    renderSettings();
    await screen.findByText("Pixel 8");
    fireEvent.click(within(byNode("settings.sessions.session", "2")).getByTestId("settings.sessions.session.revoke"));
    fireEvent.click(await screen.findByTestId("settings-session-s2-retry"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const revoke = within(byNode("settings.sessions.session", "2")).getByTestId("settings.sessions.session.revoke");
    await waitFor(() => expect(revoke).toHaveTextContent("Revoking…"));
    expect(await screen.findByTestId("settings-snackbar")).toHaveTextContent("Signed out of Pixel 8.");
    expect(calls).toBe(2);
  });

  it("sign_out_everywhere_else_keeps_this_device", async () => {
    server.use(okMutation("RevokeOtherSessions", "RevokeSessionsPayload", { revokedCount: 2 }));
    renderSettings();
    await screen.findByText("Pixel 8");
    fireEvent.click(screen.getByTestId("settings.sessions.elsewhere"));
    expect(await screen.findByTestId("settings-snackbar")).toHaveTextContent("Signed out everywhere else.");
    expect(screen.queryByText("Pixel 8")).not.toBeInTheDocument();
    expect(screen.getByText("Firefox on Ubuntu")).toBeInTheDocument();
  });

  // Settings.md:113 (round 87 lane G, backlog 374): offline, every session row
  // stays and `That didn't go through.` stands last on the row, in the failure
  // voice, with Retry, as a session's Revoke reads; never the snackbar.
  it("sign_out_everywhere_else_offline_stands_the_line_last_on_the_row_with_retry", async () => {
    let calls = 0;
    server.use(
      gqlLink.mutation("RevokeOtherSessions", () => {
        calls += 1;
        return HttpResponse.error();
      }),
    );
    renderSettings();
    await screen.findByText("Pixel 8");
    fireEvent.click(screen.getByTestId("settings.sessions.elsewhere"));
    const status = await screen.findByTestId("settings.sessions.elsewhere.status");
    expect(status).toHaveTextContent(/^That didn't go through\.$/);
    expect(status).toHaveClass("text-error");
    expect(screen.getByText("Pixel 8")).toBeInTheDocument();
    expect(screen.queryByText("That didn't send. Try again.")).toBeNull();
    // Retry stands in the place of Sign out everywhere else (Settings.md:113,
    // jakob 2026-12-15): the row's own press is gone while the line stands.
    expect(screen.queryByRole("button", { name: /Sign out everywhere else/ })).toBeNull();
    fireEvent.click(screen.getByTestId("settings.sessions.elsewhere"));
    await act(async () => {});
    expect(calls).toBe(1);
    fireEvent.click(screen.getByTestId("settings-elsewhere-retry"));
    await waitFor(() => expect(calls).toBe(2));
  });

  it("password_row_reads_changed_and_its_age", async () => {
    renderSettings();
    expect(await screen.findByTestId("settings.credentials.password.status")).toHaveTextContent("Changed 21d");
    fireEvent.click(screen.getByTestId("settings.credentials.password"));
    expect(push).toHaveBeenCalledWith("/settings/password");
  });

  it("reads the handle and opens its change", async () => {
    renderSettings();
    expect(await screen.findByTestId("settings.credentials.handle.value")).toHaveTextContent("@sol");
    fireEvent.click(screen.getByTestId("settings.credentials.handle"));
    expect(push).toHaveBeenCalledWith("/settings/handle");
  });

  it("email_row_reads_change_pending_while_a_side_is_owed", async () => {
    server.use(
      accountHandler({
        pendingEmailChange: {
          __typename: "PendingEmailChange",
          newEmail: "sol@ferreira.studio",
          requiresCode: true,
          codeConfirmed: false,
          linkConfirmed: true,
          expiresAt: ago(-1),
        },
      }),
    );
    renderSettings();
    expect(await screen.findByTestId("settings.credentials.email.status")).toHaveTextContent("Change pending");
    // email_row_never_reads_the_new_address_while_pending
    expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent("sol@solferreira.art");
    expect(screen.getByTestId("settings.credentials.email")).not.toHaveTextContent("sol@ferreira.studio");
    // email_row_opens_the_confirmation_on_the_owed_side
    fireEvent.click(screen.getByTestId("settings.credentials.email"));
    expect(push).toHaveBeenCalledWith("/settings/email/confirm");
  });

  it("email_row_opens_the_request_after_a_change_ran_out", async () => {
    // A run-out change reads null on the account (EC delta 3).
    renderSettings();
    await screen.findByTestId("settings.credentials.email.value");
    expect(screen.queryByTestId("settings.credentials.email.status")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings.credentials.email"));
    expect(push).toHaveBeenCalledWith("/settings/email");
  });

  it("email_row_opens_the_applicant_change_for_an_unverified_applicant", async () => {
    server.use(accountHandler({ emailVerified: false, accountState: "APPLICANT" }));
    renderSettings();
    await screen.findByTestId("settings.credentials.email.value");
    fireEvent.click(screen.getByTestId("settings.credentials.email"));
    expect(push).toHaveBeenCalledWith("/settings/email/applicant");
  });

  it("contact_opens_mail_not_the_report", async () => {
    renderSettings();
    expect(await screen.findByTestId("settings.about.contact.value")).toHaveTextContent("contact@cogra.me");
    // The running version, as the build inlines it (`next.config.ts`).
    expect(screen.getByTestId("settings.about.whatsNew.value")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings.about.aboutCogra"));
    expect(push).toHaveBeenCalledWith("/about?from=settings");
  });

  // Settings.md: the address Report a problem writes to as well.
  it("contact_reads_the_address_the_report_goes_to", async () => {
    renderSettings();
    expect(await screen.findByTestId("settings.about.contact.value")).toHaveTextContent(REPORT_ADDRESS);
  });

  // Settings.md, Imprint.md:5: the three legal rows, worded and ordered as the board draws them.
  it("the_about_group_ends_with_the_three_legal_rows", async () => {
    renderSettings();
    const last = await screen.findByTestId("settings.about.imprint");
    const rows = ["privacy", "terms", "imprint"].map((row) => screen.getByTestId(`settings.about.${row}`));
    expect(rows[0]!.compareDocumentPosition(rows[1]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(rows[1]!.compareDocumentPosition(rows[2]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const names = [...screen.getByTestId("settings.about").querySelectorAll('[data-testid^="settings.about."]')];
    expect(
      names.filter(
        (element) =>
          !last.contains(element) && element.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_PRECEDING,
      ),
    ).toEqual([]);
    expect(last).toContainElement(screen.getByTestId("settings.about.imprint.label"));
    expect(last).toContainElement(screen.getByTestId("settings.about.imprint.chevron"));
  });

  it.each([
    { row: "privacy", label: "Privacy Policy", route: "/privacy?from=settings" },
    { row: "terms", label: "Terms", route: "/terms?from=settings" },
    { row: "imprint", label: "Imprint", route: "/imprint?from=settings" },
  ])("the $row row opens its page, naming settings", async ({ row, label, route }) => {
    renderSettings();
    const door = await screen.findByTestId(`settings.about.${row}`);
    expect(door).toHaveTextContent(label);
    expect(door).toHaveAccessibleName(label);
    fireEvent.click(door);
    expect(push).toHaveBeenCalledWith(route);
  });

  it("whats_new_opens_the_release_chronicle_and_reads_the_running_version", async () => {
    renderSettings();
    const value = await screen.findByTestId("settings.about.whatsNew.value");
    // The one source the chronicle's `installed` reads too (WhatsNew.md:7).
    expect(value).toHaveTextContent(RUNNING_VERSION);
    fireEvent.click(screen.getByTestId("settings.about.whatsNew"));
    expect(push).toHaveBeenCalledWith("/settings/whats-new");
  });

  it("report_a_problem_opens_the_report_page", async () => {
    renderSettings();
    await screen.findByTestId("settings.about.contact.value");
    fireEvent.click(screen.getByTestId("settings.about.report"));
    expect(push).toHaveBeenCalledWith("/settings/report");
  });

  it("says a subpage's return in its snackbar, once", async () => {
    search = new URLSearchParams("done=handle");
    renderSettings();
    expect(await screen.findByTestId("settings-snackbar")).toHaveTextContent("Your handle is now @sol.");
    // The `?done=` is dropped in the effect after the snackbar's render.
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
  });

  it("success_returns_to_settings_with_the_snackbar_and_new_age", async () => {
    search = new URLSearchParams("done=password");
    server.use(accountHandler({ passwordChangedAt: new Date().toISOString() }));
    renderSettings();
    expect(await screen.findByTestId("settings-snackbar")).toHaveTextContent(
      "Password changed — other devices are signed out.",
    );
    expect(screen.getByTestId("settings.credentials.password.status")).toHaveTextContent("Changed now");
  });
});

describe("sensitive content (B5)", () => {
  function preferencesWith(level: number | null) {
    return {
      preferences: {
        __typename: "UserPreferences",
        defaultLicense: null,
        contentFilteringSeverityLevel: level,
      },
    };
  }

  /** A SetPreferences that records each input and answers the level it was sent. */
  function recordingSave(sent: unknown[]) {
    return gqlLink.mutation("SetPreferences", ({ variables }) => {
      sent.push(variables.input);
      const level = (variables.input as { contentFilteringSeverityLevel: number | null })
        .contentFilteringSeverityLevel;
      return HttpResponse.json({
        data: {
          setPreferences: {
            __typename: "SetPreferencesPayload",
            preferences: {
              __typename: "UserPreferences",
              defaultLicense: null,
              contentFilteringSeverityLevel: level,
            },
            userErrors: [],
          },
        },
      });
    });
  }

  it("sensitive_group_stands_after_people", async () => {
    renderSettings();
    const group = await screen.findByTestId("settings.sensitive");
    expect(screen.getByTestId("settings.sensitive.label")).toHaveTextContent("Sensitive content");
    // Settings.md:61 — no footnote: a setting that follows the account never says so.
    expect(screen.queryByTestId("settings.sensitive.footnote")).toBeNull();
    expect(group).not.toHaveTextContent("follows your account");
    const people = screen.getByTestId("settings.people");
    const backup = screen.getByTestId("settings.backup");
    expect(people.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group.compareDocumentPosition(backup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // One switch, never a sheet or a pair of rows.
    expect(within(group).getAllByRole("switch")).toHaveLength(1);
  });

  it("unveil_switch_reads_off_by_default", async () => {
    renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    const row = screen.getByTestId("settings.sensitive.unveil");
    expect(row).toHaveAttribute("role", "switch");
    expect(row).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("settings.sensitive.unveil.label")).toHaveTextContent(
      "Always unveil sensitive content",
    );
    // Settings.md:59 — no second line, on or off.
    expect(screen.queryByTestId("settings.sensitive.unveil.status")).toBeNull();
  });

  /** The switch's two taps while off: the row, then the window's `Turn on`. */
  function turnUnveilOn() {
    fireEvent.click(screen.getByTestId("settings.sensitive.unveil"));
    fireEvent.click(screen.getByTestId("settings.dialog.unveil"));
  }

  it("turning_the_switch_on_asks_first_and_changes_nothing_before_an_answer", async () => {
    const sent: unknown[] = [];
    server.use(recordingSave(sent));
    renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    const row = screen.getByTestId("settings.sensitive.unveil");
    fireEvent.click(row);
    expect(screen.getByTestId("settings.dialog.title")).toHaveTextContent("Always show sensitive content?");
    expect(screen.getByTestId("settings.dialog.title")).toHaveFocus();
    expect(row).toHaveAttribute("aria-checked", "false");
    const buttons = within(screen.getByTestId("settings.dialog")).getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["Cancel", "Turn on"]);
    expect(screen.getByTestId("settings.dialog.unveil").className).toMatch(/\bbg-primary\b/);
    expect(screen.getByTestId("settings.dialog.cancel").className).not.toMatch(/\bbg-primary\b/);
    expect(sent).toEqual([]);
  });

  it.each([
    ["Cancel", () => fireEvent.click(screen.getByTestId("settings.dialog.cancel"))],
    ["a tap on the scrim", () => fireEvent.click(screen.getByTestId("settings.dialog"))],
    [
      "Escape",
      () => void fireEvent(screen.getByTestId("settings.dialog"), new Event("cancel", { cancelable: true })),
    ],
  ])("%s closes the window with the switch off and focus back on it", async (_, close) => {
    const sent: unknown[] = [];
    server.use(recordingSave(sent));
    renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    const row = screen.getByTestId("settings.sensitive.unveil");
    fireEvent.click(row);
    close();
    expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument();
    expect(row).toHaveAttribute("aria-checked", "false");
    expect(row).toHaveFocus();
    expect(sent).toEqual([]);
  });

  it("turn_on_saves_to_the_account_and_turning_off_asks_nothing", async () => {
    const sent: unknown[] = [];
    server.use(recordingSave(sent));
    renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    const row = screen.getByTestId("settings.sensitive.unveil");
    turnUnveilOn();
    // Optimistic: on at once, the window closed, focus back on the switch.
    expect(row).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(row).toHaveFocus();
    await waitFor(() => expect(sent).toEqual([{ contentFilteringSeverityLevel: 0 }]));
    await waitFor(() => expect(accountFilterLevel()).toBe(0));
    expect(screen.queryByTestId("settings.sensitive.unveil.status")).toBeNull();

    fireEvent.click(row);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(row).toHaveAttribute("aria-checked", "false");
    // Off writes the explicit null that restores the default veil.
    await waitFor(() =>
      expect(sent).toEqual([
        { contentFilteringSeverityLevel: 0 },
        { contentFilteringSeverityLevel: null },
      ]),
    );
    await waitFor(() => expect(accountFilterLevel()).toBeNull());
    // Never written to this device.
    expect(JSON.stringify({ ...window.localStorage })).not.toMatch(/unveil|sensitive/i);
  });

  it("a_choice_made_on_another_device_reads_here", async () => {
    server.use(accountHandler(preferencesWith(0)));
    renderSettings();
    await waitFor(() =>
      expect(screen.getByTestId("settings.sensitive.unveil")).toHaveAttribute("aria-checked", "true"),
    );
    expect(accountFilterLevel()).toBe(0);
  });

  it("a level other than 0 reads off — the gradient is post-MVP", async () => {
    server.use(accountHandler(preferencesWith(4)));
    renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    expect(screen.getByTestId("settings.sensitive.unveil")).toHaveAttribute("aria-checked", "false");
  });

  // Settings.md:57 — no answer and an answered refusal alike: the switch goes
  // back, the row's second line reads the revert with Retry, never the snackbar.
  it.each([
    ["no answer", () => HttpResponse.error()],
    [
      "an answered refusal",
      () =>
        HttpResponse.json({
          data: {
            setPreferences: {
              __typename: "SetPreferencesPayload",
              preferences: null,
              userErrors: [{ __typename: "UserError", code: "INTERNAL", message: "no", field: null }],
            },
          },
        }),
    ],
  ])("an_unveil_save_with_%s_goes_back_with_its_line_and_retry", async (_, answer) => {
    server.use(gqlLink.mutation("SetPreferences", answer));
    renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    const row = screen.getByTestId("settings.sensitive.unveil");
    turnUnveilOn();
    expect(row).toHaveAttribute("aria-checked", "true");
    const line = await within(screen.getByTestId("settings.sensitive")).findByRole("alert");
    expect(line).toHaveTextContent(/^That didn't go through\.$/);
    expect(line.className).toMatch(/\btext-error\b/);
    expect(screen.getByTestId("settings.sensitive.unveil.status").textContent).toBe("That didn't go through. Retry");
    expect(accountFilterLevel()).toBeNull();
    // Never the snackbar.
    expect(screen.queryByTestId("settings-snackbar")?.textContent ?? "").not.toMatch(/didn't/);
  });

  it("retry_on_a_failed_unveil_asks_the_same_write_again", async () => {
    const sent: unknown[] = [];
    server.use(
      gqlLink.mutation("SetPreferences", ({ variables }) => {
        sent.push(variables.input);
        if (sent.length === 1) return HttpResponse.error();
        return HttpResponse.json({
          data: {
            setPreferences: {
              __typename: "SetPreferencesPayload",
              preferences: { __typename: "UserPreferences", defaultLicense: null, contentFilteringSeverityLevel: 0 },
              userErrors: [],
            },
          },
        });
      }),
    );
    renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    turnUnveilOn();
    // Retry asks the write again, with no second window.
    fireEvent.click(await screen.findByTestId("settings-unveil-retry"));
    expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(accountFilterLevel()).toBe(0));
    // The same write, asked again.
    expect(sent).toEqual([{ contentFilteringSeverityLevel: 0 }, { contentFilteringSeverityLevel: 0 }]);
    expect(screen.getByTestId("settings.sensitive.unveil")).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("the default license", () => {
  it("opens_with_the_current_default_focus_on_title", async () => {
    server.use(
      accountHandler({
        preferences: {
          __typename: "UserPreferences",
          defaultLicense: { __typename: "License", attribution: 1, provenance: 0 },
        },
      }),
    );
    renderSettings();
    expect(await screen.findByTestId("settings.writing.license.value")).toHaveTextContent(
      "Credit always · Not logged",
    );
    fireEvent.click(screen.getByTestId("settings.writing.license"));
    const sheet = await screen.findByTestId("settings.licenseSheet");
    expect(within(sheet).getByTestId("settings.licenseSheet.title")).toHaveTextContent("Default license");
    expect(within(sheet).getByTestId("settings.licenseSheet.title.help")).toHaveAccessibleName("License");
    expect(document.activeElement).toHaveTextContent("Default license");
    const chosen = byNode("settings.licenseSheet.credit.tier", "3").querySelector("input");
    expect(chosen).toBeChecked();
    expect(screen.getByTestId("settings.licenseSheet.foot.summary").textContent).toBe("Credit always · Not logged");
    // No name-repeating hints, and the note keeps only what it adds (round 42).
    expect(
      sheet.querySelector('[data-testid="settings.licenseSheet.credit.tier.hint"][data-testid-key="1"]'),
    ).toBeNull();
    expect(
      sheet.querySelector('[data-testid="settings.licenseSheet.credit.tier.hint"][data-testid-key="2"]'),
    ).toHaveTextContent("Commercial uses credit you; everything else is free.");
    expect(within(sheet).getByTestId("settings.licenseSheet.note").textContent).toBe(
      "A post's terms settle when it is first signed, so changing this never reaches one you have already published.",
    );
    // The foot's slot adds no space (BottomSheet.jsx:121-131): the column ends
    // on its own 16 above the hairline (SettingsLicense measured 16 at 390).
    const column = within(sheet).getByTestId("settings.licenseSheet.note").closest(".flex.flex-col.gap-2");
    expect(column?.className.split(" ")).toContain("pb-4");
    expect(within(sheet).getByTestId("bottom-sheet-body").className).not.toMatch(/\bpb-/);
  });

  it("taps_stage_until_done and done_saves_and_the_row_reads_it", async () => {
    const saved: unknown[] = [];
    server.use(
      gqlLink.mutation("SetPreferences", ({ variables }) => {
        saved.push(variables);
        return HttpResponse.json({
          data: {
            setPreferences: {
              __typename: "SetPreferencesPayload",
              preferences: {
                __typename: "UserPreferences",
                defaultLicense: { __typename: "License", attribution: 0.5, provenance: 1 },
              },
              userErrors: [],
            },
          },
        });
      }),
    );
    renderSettings();
    expect(await screen.findByTestId("settings.writing.license.value")).toHaveTextContent("Public domain");
    fireEvent.click(screen.getByTestId("settings.writing.license"));
    await screen.findByTestId("settings.licenseSheet");
    fireEvent.click(byNode("settings.licenseSheet.credit.tier", "2").querySelector("input")!);
    fireEvent.click(byNode("settings.licenseSheet.record.tier", "3").querySelector("input")!);
    // Staged, not saved.
    expect(saved).toEqual([]);
    expect(screen.getByTestId("settings.writing.license.value")).toHaveTextContent("Public domain");
    fireEvent.click(screen.getByTestId("settings.licenseSheet.foot.done"));
    await waitFor(() =>
      expect(screen.getByTestId("settings.writing.license.value")).toHaveTextContent(
        "Credit commercially · Log every use",
      ),
    );
    await waitFor(() => expect(saved).toEqual([{ input: { defaultLicense: { attribution: 0.5, provenance: 1 } } }]));
  });

  it("failed_save_reverts_with_that_didnt_go_through_and_retry", async () => {
    server.use(gqlLink.mutation("SetPreferences", () => HttpResponse.error()));
    renderSettings();
    await screen.findByTestId("settings.writing.license.value");
    fireEvent.click(screen.getByTestId("settings.writing.license"));
    await screen.findByTestId("settings.licenseSheet");
    fireEvent.click(byNode("settings.licenseSheet.credit.tier", "3").querySelector("input")!);
    fireEvent.click(screen.getByTestId("settings.licenseSheet.foot.done"));
    expect(await screen.findByTestId("settings.writing.license.status")).toHaveTextContent(
      "That didn't go through.",
    );
    expect(screen.getByTestId("settings.writing.license.value")).toHaveTextContent("Public domain");
    expect(screen.getByTestId("settings-license-retry")).toHaveTextContent("Retry");
  });

  it("scrim_swipe_back_escape_discard", async () => {
    const saved: unknown[] = [];
    server.use(
      gqlLink.mutation("SetPreferences", ({ variables }) => {
        saved.push(variables);
        return HttpResponse.json({ data: null });
      }),
    );
    renderSettings();
    await screen.findByTestId("settings.writing.license.value");
    fireEvent.click(screen.getByTestId("settings.writing.license"));
    const sheet = await screen.findByTestId("settings.licenseSheet");
    fireEvent.click(byNode("settings.licenseSheet.credit.tier", "3").querySelector("input")!);
    // A press on the backdrop is a press on the dialog element itself.
    fireEvent.click(sheet);
    await waitFor(() => expect(screen.queryByTestId("settings.licenseSheet")).not.toBeInTheDocument());
    expect(saved).toEqual([]);
    expect(screen.getByTestId("settings.writing.license.value")).toHaveTextContent("Public domain");
  });
});

describe("signing out", () => {
  it("forget_switch_flips_without_signing_out", async () => {
    const { identity, tokens } = renderSettings();
    const row = await screen.findByTestId("settings.leaving.forget");
    expect(row).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("settings.leaving.forget.status")).toHaveTextContent(
      "Your key, your draft, any kept picks and what you've seen are cleared from this browser when you sign out.",
    );
    fireEvent.click(row);
    await waitFor(() => expect(row).toHaveAttribute("aria-checked", "true"));
    expect(await identity.isEphemeral()).toBe(true);
    expect(tokens.accessToken()).toBe("access-1");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("forget_switch_on_obtains_a_lock_and_off_discards_it", async () => {
    const { deviceLock } = renderSettings();
    const row = await screen.findByTestId("settings.leaving.forget");
    fireEvent.click(row);
    await waitFor(() => expect(deviceLock.hold).toHaveBeenCalledWith("acct-1", "access-1"));
    fireEvent.click(row);
    await waitFor(() => expect(deviceLock.discard).toHaveBeenCalledWith("acct-1"));
    // Neither waits in the way: the switch reads its new state at once.
    expect(row).toHaveAttribute("aria-checked", "false");
  });

  // auth.md "Device lock", the switch flipped offline: the next start asks again.
  it.each([
    ["gets no answer", async (): Promise<HoldAnswer> => ({ kind: "notHeld", fault: "noAnswer" })],
    ["throws", () => Promise.reject(new Error("storage blocked"))],
  ] as const)("the forget switch stays on when its lock %s", async (_what, hold) => {
    const { deviceLock, identity } = renderSettings();
    deviceLock.hold.mockImplementationOnce(hold);
    const row = await screen.findByTestId("settings.leaving.forget");
    fireEvent.click(row);
    await waitFor(() => expect(deviceLock.hold).toHaveBeenCalled());
    await act(async () => {});
    expect(row).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("settings.leaving.forget.status")).toHaveTextContent(FORGET_LINE);
    expect(await identity.isEphemeral()).toBe(true);
  });

  // Settings.md:183.
  it.each(["limited", "refused"] as const)(
    "a %s lock sends the forget switch back, its row reading the limit line until the next press",
    async (fault) => {
      const { deviceLock, identity } = renderSettings();
      deviceLock.hold.mockResolvedValueOnce({ kind: "notHeld", fault });
      const row = await screen.findByTestId("settings.leaving.forget");
      fireEvent.click(row);
      await waitFor(() => expect(screen.getByTestId("settings.leaving.forget.status")).toHaveTextContent(LIMIT_LINE));
      expect(row).toHaveAttribute("aria-checked", "false");
      expect(within(row).getByRole("alert")).toHaveTextContent(LIMIT_LINE);
      expect(row).not.toHaveTextContent(FORGET_LINE);
      await waitFor(async () => expect(await identity.isEphemeral()).toBe(false));
      expect(within(screen.getByTestId("settings.leaving")).queryByText("Retry")).not.toBeInTheDocument();
      expect(screen.queryByTestId("settings-snackbar")?.textContent ?? "").not.toContain("Limit reached");
      // The row stays a switch: the next press asks again and its line comes back.
      fireEvent.click(row);
      expect(screen.getByTestId("settings.leaving.forget.status")).toHaveTextContent(FORGET_LINE);
      await waitFor(() => expect(deviceLock.hold).toHaveBeenCalledTimes(2));
      expect(row).toHaveAttribute("aria-checked", "true");
      await waitFor(async () => expect(await identity.isEphemeral()).toBe(true));
    },
  );

  it("a switch that cannot be put back in the store reads on again", async () => {
    const { deviceLock, identity } = renderSettings();
    const row = await screen.findByTestId("settings.leaving.forget");
    vi.spyOn(identity, "setEphemeral").mockResolvedValueOnce().mockRejectedValueOnce(new Error("storage blocked"));
    deviceLock.hold.mockResolvedValueOnce({ kind: "notHeld", fault: "limited" });
    fireEvent.click(row);
    await waitFor(() => expect(identity.setEphemeral).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(row).toHaveAttribute("aria-checked", "true"));
    expect(screen.getByTestId("settings.leaving.forget.status")).toHaveTextContent(FORGET_LINE);
  });

  // A refusal that comes late never turns the flag off behind the reader: it
  // would keep a key they asked to have cleared.
  describe("a late lock refusal leaves the forget flag on", () => {
    async function flippedOn() {
      const r = renderSettings();
      const setEphemeral = vi.spyOn(r.identity, "setEphemeral");
      let refuse = () => {};
      r.deviceLock.hold.mockImplementationOnce(
        () => new Promise((resolve) => (refuse = () => resolve({ kind: "notHeld", fault: "limited" }))),
      );
      const row = await screen.findByTestId("settings.leaving.forget");
      fireEvent.click(row);
      await waitFor(() => expect(r.deviceLock.hold).toHaveBeenCalledTimes(1));
      return { ...r, row, setEphemeral, refuse: () => act(async () => refuse()) };
    }

    it("when the switch was pressed again since", async () => {
      const r = await flippedOn();
      fireEvent.click(r.row);
      fireEvent.click(r.row);
      await waitFor(() => expect(r.deviceLock.hold).toHaveBeenCalledTimes(2));
      await r.refuse();
      expect(r.row).toHaveAttribute("aria-checked", "true");
      expect(screen.getByTestId("settings.leaving.forget.status")).toHaveTextContent(FORGET_LINE);
      expect(r.setEphemeral).toHaveBeenLastCalledWith(true);
    });

    it("when the page was left", async () => {
      const r = await flippedOn();
      r.unmount();
      await r.refuse();
      expect(r.setEphemeral).toHaveBeenLastCalledWith(true);
    });

    it("when another account is the active one", async () => {
      const r = await flippedOn();
      act(() => r.tokens.save({ accessToken: "access-2", refreshToken: "refresh-2", accountId: "acct-2" }));
      await r.refuse();
      expect(r.setEphemeral).toHaveBeenLastCalledWith(true);
    });

    it("when Sign out was pressed", async () => {
      const r = await flippedOn();
      fireEvent.click(screen.getByTestId("settings.leaving.leave"));
      await r.refuse();
      expect(r.row).toHaveAttribute("aria-checked", "true");
      expect(r.setEphemeral).toHaveBeenLastCalledWith(true);
    });

    it("when Erase everything was pressed", async () => {
      const r = await flippedOn();
      r.erase.mockImplementationOnce(() => new Promise(() => {}));
      server.use(okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s1" } }));
      fireEvent.click(screen.getByTestId("settings.clearing.erase"));
      fireEvent.click(byNode("settings.dialog.erase", "made"));
      await r.refuse();
      expect(r.setEphemeral).toHaveBeenLastCalledWith(true);
    });
  });

  it("sign_out_remembered_keeps_the_key_and_offers_the_account — and keeps the draft (F4)", async () => {
    server.use(okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s1" } }));
    const { identity, drafts, seals, forgetSeenRecord, tokens } = renderSettings();
    window.localStorage.setItem("cogra.securityNotice.acct-1", "2026-08-10T09:30:00Z");
    window.localStorage.setItem("cogra.profileChangeFate.acct-1", PROFILE_FATE);
    keepExpiredCards("acct-1", [{ kind: "vouch", name: "@rafa", at: 1 }]);
    await waitFor(async () => expect(await readExpiredCards("acct-1")).toHaveLength(1));
    window.localStorage.setItem("cogra.reportWords.acct-1", "a half-written report");
    window.localStorage.setItem("cogra.stanceInputMode.acct-1", "entry");
    window.localStorage.setItem("cogra.confirmMultiActionSubmits.acct-1", "false");
    await addDidntSignRow("acct-1", DIDNT_SIGN_ROW);
    await screen.findByTestId("settings.credentials.password.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    await waitFor(() => expect(tokens.accessToken()).toBeNull());
    expect(await identity.actorKey()).not.toBeNull();
    // The `Didn't sign` rows wait for the account's return (SignOutConfirm.md:41).
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
    // The account's device choices wait for its return (design/backlog.md item 20.10).
    expect(window.localStorage.getItem("cogra.stanceInputMode.acct-1")).toBe("entry");
    expect(window.localStorage.getItem("cogra.confirmMultiActionSubmits.acct-1")).toBe("false");
    // A plain sign-out keeps the report's words, hidden until this account returns (seam 504 D2).
    expect(window.localStorage.getItem("cogra.reportWords.acct-1")).toBe("a half-written report");
    // A remembered sign-out clears nothing — the draft and its sealed copies included.
    expect(drafts.clear).not.toHaveBeenCalled();
    expect(seals.forget).not.toHaveBeenCalled();
    // a_remembered_sign_out_keeps_the_record
    expect(forgetSeenRecord).not.toHaveBeenCalled();
    // a_remembered_sign_out_keeps_a_pending_security_notice
    expect(window.localStorage.getItem("cogra.securityNotice.acct-1")).toBe("2026-08-10T09:30:00Z");
    // ...and the profile change's watch and notice (`profile-change-fate.ts`).
    expect(window.localStorage.getItem("cogra.profileChangeFate.acct-1")).toBe(PROFILE_FATE);
    // ...and the other families' did-not-land cards (`expired-cards.ts`).
    expect(await readExpiredCards("acct-1")).toHaveLength(1);
  });

  it("sign_out_forgotten_with_a_backup_asks_sign_out_and_clear_then_clears_on_its_sign_out", async () => {
    server.use(okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s1" } }));
    const { identity, drafts, seals, forgetSeenRecord, tokens } = renderSettings({ ephemeral: true });
    window.localStorage.setItem("cogra.securityNotice.acct-1", "2026-08-10T09:30:00Z");
    window.localStorage.setItem("cogra.profileChangeFate.acct-1", PROFILE_FATE);
    window.localStorage.setItem("cogra.securityNotice.acct-2", "2026-08-11T00:00:00Z");
    window.localStorage.setItem("cogra.profileChangeFate.acct-2", PROFILE_FATE);
    keepExpiredCards("acct-1", [{ kind: "vouch", name: "@rafa", at: 1 }]);
    await waitFor(async () => expect(await readExpiredCards("acct-1")).toHaveLength(1));
    keepExpiredCards("acct-2", [{ kind: "vouch", name: "@rafa", at: 1 }]);
    await waitFor(async () => expect(await readExpiredCards("acct-2")).toHaveLength(1));
    window.localStorage.setItem("cogra.profileChangePressed.acct-1", "1000");
    window.localStorage.setItem("cogra.profileChangePressed.acct-2", "2000");
    window.localStorage.setItem("cogra.stanceInputMode.acct-1", "entry");
    window.localStorage.setItem("cogra.stanceInputMode.acct-2", "sliders");
    window.localStorage.setItem("cogra.confirmMultiActionSubmits.acct-1", "false");
    window.localStorage.setItem("cogra.confirmMultiActionSubmits.acct-2", "false");
    window.localStorage.setItem("cogra.confirmMultiActionSubmits", "false");
    await addDidntSignRow("acct-1", DIDNT_SIGN_ROW);
    await addDidntSignRow("acct-2", DIDNT_SIGN_ROW);
    await screen.findByTestId("settings.credentials.password.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    // SignOutClear.md:3: the dialog asks first; nothing ends and nothing is
    // cleared before an answer.
    expect(await screen.findByTestId("settings.dialog.title")).toHaveTextContent("Sign out and clear this browser?");
    expect(tokens.accessToken()).toBe("access-1");
    expect(await identity.actorKey()).not.toBeNull();
    expect(await readExpiredCards("acct-1")).toHaveLength(1);
    expect(drafts.clear).not.toHaveBeenCalled();
    // :15: its Sign out clears it all.
    fireEvent.click(screen.getByTestId("settings.dialog.leave"));
    await waitFor(() => expect(tokens.accessToken()).toBeNull());
    // The `Didn't sign` rows go with the backed key (DidntSign.md:67; seam 650
    // point 5), and no other account's.
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
    expect(await listDidntSignRows("acct-2")).toHaveLength(1);
    // The account's device choices go with its other device material, and no
    // other account's (design/backlog.md item 20.10).
    expect(window.localStorage.getItem("cogra.stanceInputMode.acct-1")).toBeNull();
    expect(window.localStorage.getItem("cogra.confirmMultiActionSubmits.acct-1")).toBeNull();
    expect(window.localStorage.getItem("cogra.confirmMultiActionSubmits")).toBeNull();
    expect(window.localStorage.getItem("cogra.confirmMultiActionSubmits.acct-2")).toBe("false");
    expect(window.localStorage.getItem("cogra.stanceInputMode.acct-2")).toBe("sliders");
    // a_dont_remember_sign_out_purges_its_pending_security_notice — and no other account's
    // (auth.md "Sign-out": device-local flags are purged).
    expect(window.localStorage.getItem("cogra.securityNotice.acct-1")).toBeNull();
    expect(window.localStorage.getItem("cogra.securityNotice.acct-2")).toBe("2026-08-11T00:00:00Z");
    // The profile change's watch and notice go the same way, and no other account's.
    expect(window.localStorage.getItem("cogra.profileChangeFate.acct-1")).toBeNull();
    expect(window.localStorage.getItem("cogra.profileChangeFate.acct-2")).toBe(PROFILE_FATE);
    // The other families' did-not-land cards too, and no other account's.
    await waitFor(async () => expect(await readExpiredCards("acct-1")).toEqual([]));
    expect(await readExpiredCards("acct-2")).toHaveLength(1);
    // ...and the newest profile change press (`profile-change.ts`).
    expect(window.localStorage.getItem("cogra.profileChangePressed.acct-1")).toBeNull();
    expect(window.localStorage.getItem("cogra.profileChangePressed.acct-2")).toBe("2000");
    expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument();
    expect(await identity.actorKey()).toBeNull();
    expect(drafts.clear).toHaveBeenCalled();
    // A staged post's sealed copy is the draft it came from (Settings.md:145).
    expect(seals.forget).toHaveBeenCalled();
    // a_dont_remember_sign_out_clears_the_accounts_seen_record: this account's, by id, once.
    expect(forgetSeenRecord).toHaveBeenCalledTimes(1);
    expect(forgetSeenRecord).toHaveBeenCalledWith("acct-1");
  });

  it("sign_out_forgotten_with_the_only_key_asks_first", async () => {
    server.use(accountHandler({ keyBackupCreatedAt: null }));
    const { identity, drafts, seals, forgetSeenRecord, tokens } = renderSettings({ ephemeral: true, seed: TEST_SEED });
    await screen.findByTestId("settings.backup.recovery.status");
    // Nothing of the key stands on settings itself.
    expect(keyInDocument()).toBe(false);
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    const dialog = await screen.findByTestId("settings.dialog");
    // The key this browser holds is in view before any answer (SignOutConfirm.md:47).
    expect(await within(dialog).findByTestId("settings.dialog.export.hex.value")).toHaveTextContent(TEST_HEX);
    // Nothing ends or is cleared before an answer.
    expect(tokens.accessToken()).toBe("access-1");
    expect(await identity.actorKey()).not.toBeNull();
    expect(drafts.clear).not.toHaveBeenCalled();
    expect(seals.forget).not.toHaveBeenCalled();
    expect(forgetSeenRecord).not.toHaveBeenCalled();
    // dialog_names_key_draft_and_kept_picks
    expect(within(dialog).getByTestId("settings.dialog.title")).toHaveTextContent("Sign out without a backup?");
    expect(within(dialog).getByTestId("settings.dialog.body")).toHaveTextContent(
      "This browser holds the only copy of your key. Signing out leaves your key, your draft and any opinions you kept pending here",
    );
    // Item 87 (ruled): the custody sentence ends without the locality, both twins.
    expect(within(dialog).getByTestId("settings.dialog.body")).toHaveTextContent(
      "kept pending here, locked until you sign in again. Erase them instead",
    );
    expect(within(dialog).getByTestId("settings.dialog.recovery")).toHaveTextContent("Make a recovery code");
    expect(within(dialog).getByTestId("settings.dialog.erase")).toHaveTextContent("Erase them and sign out");
    // SignOutConfirm.md:11 and the board's order: the filled answer leads,
    // `Sign out, keep them locked` and `Erase them and sign out` are quiet.
    expect(within(dialog).getByTestId("settings.dialog.lock")).toHaveTextContent("Sign out, keep them locked");
    expect(within(dialog).getAllByRole("button").map((b) => b.getAttribute("data-testid"))).toEqual([
      "settings.dialog.export.pem.copy",
      "settings.dialog.export.hex.copy",
      "settings.dialog.recovery",
      "settings.dialog.lock",
      "settings.dialog.erase",
    ]);
    expect(within(dialog).getByTestId("settings.dialog.recovery").className).toBe(
      buttonClassName({ variant: "primary" }),
    );
    for (const quiet of ["settings.dialog.lock", "settings.dialog.erase"]) {
      expect(within(dialog).getByTestId(quiet).className).toBe(buttonClassName({ variant: "text" }));
    }
    expect(document.activeElement).toBe(within(dialog).getByTestId("settings.dialog.title"));
  });

  it("an unconfirmed backup asks too", async () => {
    // No account read and a seed still retained: nothing proves an upload.
    server.use(gqlLink.query("SettingsAccount", () => HttpResponse.error()));
    renderSettings({ ephemeral: true, seed: new Uint8Array(32) });
    await screen.findByTestId("settings-read-failed");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    expect(await screen.findByTestId("settings.dialog")).toBeInTheDocument();
  });

  it("make_a_recovery_code_stays_signed_in", async () => {
    server.use(accountHandler({ keyBackupCreatedAt: null }));
    const { tokens } = renderSettings({ ephemeral: true });
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    fireEvent.click(await screen.findByTestId("settings.dialog.recovery"));
    expect(push).toHaveBeenCalledWith("/settings/backup");
    expect(tokens.accessToken()).toBe("access-1");
  });

  it("erase_purges_and_signs_out", async () => {
    server.use(
      accountHandler({ keyBackupCreatedAt: null }),
      okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s1" } }),
    );
    const { identity, drafts, seals, forgetSeenRecord, tokens, deviceLock } = renderSettings({ ephemeral: true });
    window.localStorage.setItem("cogra.reportWords.acct-1", "a half-written report");
    window.localStorage.setItem("cogra.reportWords.acct-2", "another account's report");
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    fireEvent.click(await screen.findByTestId("settings.dialog.erase"));
    await waitFor(() => expect(tokens.accessToken()).toBeNull());
    expect(await identity.actorKey()).toBeNull();
    // The report's kept words go with the draft — this account's, and no other's (seam 504 D2).
    expect(window.localStorage.getItem("cogra.reportWords.acct-1")).toBeNull();
    expect(window.localStorage.getItem("cogra.reportWords.acct-2")).toBe("another account's report");
    expect(drafts.clear).toHaveBeenCalled();
    expect(seals.forget).toHaveBeenCalled();
    expect(forgetSeenRecord).toHaveBeenCalledWith("acct-1");
    // erase_discards_the_device_lock (sign-out-custody §3.5 ERASE)
    expect(deviceLock.discard).toHaveBeenCalledWith("acct-1");
  });

  it("erase_discards_the_device_lock", async () => {
    // The Clearing-data erase too: the server half goes while a session
    // still exists to name it.
    const { deviceLock, leave } = renderSettings();
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(screen.getByTestId("settings.clearing.erase"));
    fireEvent.click(byNode("settings.dialog.erase", "made"));
    await waitFor(() => expect(leave).toHaveBeenCalledWith("/login"));
    expect(deviceLock.discard).toHaveBeenCalledWith("acct-1");
  });

  it("a forgotten sign-out with a backup discards the lock before it purges", async () => {
    server.use(okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s1" } }));
    const { deviceLock, tokens } = renderSettings({ ephemeral: true });
    await screen.findByTestId("settings.credentials.password.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    fireEvent.click(await screen.findByTestId("settings.dialog.leave"));
    await waitFor(() => expect(tokens.accessToken()).toBeNull());
    expect(deviceLock.discard).toHaveBeenCalledWith("acct-1");
  });

  it("scrim_and_back_close_still_signed_in_focus_on_sign_out", async () => {
    server.use(accountHandler({ keyBackupCreatedAt: null }));
    const { identity, tokens } = renderSettings({ ephemeral: true, seed: TEST_SEED });
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    const dialog = await screen.findByTestId("settings.dialog");
    await screen.findByTestId("settings.dialog.export.hex.value");
    fireEvent.click(dialog);
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
    // The key goes with the dialog.
    expect(keyInDocument()).toBe(false);
    expect(tokens.accessToken()).toBe("access-1");
    expect(await identity.actorKey()).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("settings.leaving.leave")));

    // System Back and Escape arrive as the dialog's cancel.
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    const again = await screen.findByTestId("settings.dialog");
    act(() => {
      again.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
    expect(tokens.accessToken()).toBe("access-1");
  });

  it("sign_out_reads_signing_out_after_200ms", async () => {
    server.use(
      gqlLink.mutation("RevokeSession", async () => {
        await delay(400);
        return HttpResponse.json({
          data: {
            revokeSession: {
              __typename: "RevokeSessionPayload",
              session: { __typename: "Session", id: "s1" },
              userErrors: [],
            },
          },
        });
      }),
    );
    const { tokens } = renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    expect(screen.getByTestId("settings.leaving.leave.label")).toHaveTextContent("Sign out");
    await waitFor(() =>
      expect(screen.getByTestId("settings.leaving.leave.label")).toHaveTextContent("Signing out…"),
    );
    // The delayed sign-out lands inside this test, never the next one's.
    await waitFor(() => expect(tokens.accessToken()).toBeNull());
  });

  // A KEY WHOSE STATE IS NOT KNOWN IS NEVER PURGED SILENTLY (auth.md "Sign-out":
  // without a backup the material "is never destroyed silently"; Settings.md:183-185).
  // The key check answers after the page draws; a tap before it lands, or a
  // check that cannot answer, must never read as "no key here".

  it("a sign-out tapped while the key check is still resolving never purges an unbacked key", async () => {
    server.use(
      accountHandler({ keyBackupCreatedAt: null }),
      okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s1" } }),
    );
    const { tokens, drafts, seals, forgetSeenRecord, deviceLock, keyKept, releaseKeyCheck } = renderSettings({
      ephemeral: true,
      keyCheck: "held",
    });
    await screen.findByTestId("settings.backup.recovery.status");
    await waitFor(() => expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    // Let every answer but the key check's land: nothing ends, nothing is cleared.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(await keyKept()).toBe(true);
    expect(tokens.accessToken()).toBe("access-1");
    expect(drafts.clear).not.toHaveBeenCalled();
    expect(seals.forget).not.toHaveBeenCalled();
    expect(forgetSeenRecord).not.toHaveBeenCalled();
    expect(deviceLock.discard).not.toHaveBeenCalled();
    // Once the check settles on an unbacked key here, the dialog asks.
    await releaseKeyCheck();
    expect(await screen.findByTestId("settings.dialog")).toBeInTheDocument();
    expect(tokens.accessToken()).toBe("access-1");
    expect(await keyKept()).toBe(true);
  });

  /** Each key-check state as the fakes script it: the check, the key in custody, the account's backup. */
  const KEY_STATES = {
    resolving: { keyCheck: "held", keyHere: true, backed: false },
    "resolving, then backed": { keyCheck: "held", keyHere: true, backed: true },
    "resolving, then no key": { keyCheck: "held", keyHere: false, backed: false },
    unavailable: { keyCheck: "unavailable", keyHere: true, backed: false },
    "unavailable, backup known": { keyCheck: "unavailable", keyHere: true, backed: true },
    backed: { keyCheck: "settled", keyHere: true, backed: true },
    unbacked: { keyCheck: "settled", keyHere: true, backed: false },
    "no key": { keyCheck: "settled", keyHere: false, backed: false },
  } as const satisfies Record<string, { keyCheck: KeyCheck; keyHere: boolean; backed: boolean }>;
  type KeyState = keyof typeof KEY_STATES;
  type Path = "plain" | "purge" | "clear" | "ask";

  /** The state table: {remember on/off} × {the key check's answer} → the path that runs. */
  const TABLE: ReadonlyArray<[remember: boolean, key: KeyState, path: Path]> = [
    [true, "resolving", "plain"],
    [true, "unavailable", "plain"],
    [true, "unavailable, backup known", "plain"],
    [true, "backed", "plain"],
    [true, "unbacked", "plain"],
    [true, "no key", "plain"],
    // A resolving check makes the tap wait; the answer then decides as always.
    [false, "resolving", "ask"],
    [false, "resolving, then backed", "clear"],
    [false, "resolving, then no key", "purge"],
    [false, "unavailable", "ask"],
    // A backup positively known asks the clearing question, every time, whatever
    // custody answered short of "no key" (Settings.md:191, SignOutClear.md:3).
    [false, "unavailable, backup known", "clear"],
    [false, "backed", "clear"],
    [false, "unbacked", "ask"],
    [false, "no key", "purge"],
  ];

  it.each(TABLE)("remembered: %s, key check %s → %s", async (remember, key, path) => {
    const state = KEY_STATES[key];
    server.use(
      accountHandler({ keyBackupCreatedAt: state.backed ? "2026-08-12T10:00:00Z" : null }),
      okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s1" } }),
    );
    const keyHere = state.keyHere;
    const { tokens, keyKept, releaseKeyCheck } = renderSettings({
      ephemeral: !remember,
      keyOnDevice: keyHere,
      keyCheck: state.keyCheck,
    });
    await screen.findByTestId("settings.backup.recovery.status");
    await waitFor(() =>
      expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", String(!remember)),
    );
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    if (state.keyCheck === "held" && !remember) {
      // While the check is out, nothing ends and nothing is cleared.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      expect(await keyKept()).toBe(keyHere);
      expect(tokens.accessToken()).toBe("access-1");
      expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument();
      await releaseKeyCheck();
    }
    if (path === "ask") {
      expect(await screen.findByTestId("settings.dialog.title")).toHaveTextContent("Sign out without a backup?");
      expect(await keyKept()).toBe(true);
      expect(tokens.accessToken()).toBe("access-1");
    } else if (path === "clear") {
      // Sign out and clear this browser? asks; nothing ends before its answer,
      // and its Sign out clears (SignOutClear.md:3, :15).
      expect(await screen.findByTestId("settings.dialog.title")).toHaveTextContent("Sign out and clear this browser?");
      expect(await keyKept()).toBe(true);
      expect(tokens.accessToken()).toBe("access-1");
      fireEvent.click(screen.getByTestId("settings.dialog.leave"));
      await waitFor(() => expect(tokens.accessToken()).toBeNull());
      expect(await keyKept()).toBe(false);
    } else {
      await waitFor(() => expect(tokens.accessToken()).toBeNull());
      expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument();
      expect(await keyKept()).toBe(path === "plain" && keyHere);
    }
    // A held check is released before the test ends, whatever ran.
    await releaseKeyCheck();
  });

  it("the waiting tap reads the drawn Signing out… and stays inert (Settings.md:187)", async () => {
    server.use(accountHandler({ keyBackupCreatedAt: null }));
    const { tokens, releaseKeyCheck } = renderSettings({ ephemeral: true, keyCheck: "held" });
    await screen.findByTestId("settings.backup.recovery.status");
    await waitFor(() => expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "true"));
    const row = screen.getByTestId("settings.leaving.leave");
    fireEvent.click(row);
    await waitFor(() => expect(row).toHaveAttribute("aria-busy", "true"));
    await waitFor(() =>
      expect(screen.getByTestId("settings.leaving.leave.label")).toHaveTextContent("Signing out…"),
    );
    // A second tap while waiting does nothing more.
    fireEvent.click(row);
    expect(tokens.accessToken()).toBe("access-1");
    await releaseKeyCheck();
    expect(await screen.findByTestId("settings.dialog")).toBeInTheDocument();
    // The dialog's answer is the row's again: not busy, reading Sign out.
    await waitFor(() => expect(row).not.toHaveAttribute("aria-busy"));
    expect(screen.getByTestId("settings.leaving.leave.label")).toHaveTextContent("Sign out");
  });
});

describe("Sign out, keep them locked (SignOutConfirm.md:19)", () => {
  /** The dialog open for the only copy of an unbacked key; `steps` records the calls in order. */
  async function openDialog(revoke: "ok" | "offline" = "ok") {
    const steps: string[] = [];
    server.use(
      accountHandler({ keyBackupCreatedAt: null }),
      gqlLink.mutation("RevokeSession", () => {
        steps.push("revoke");
        return revoke === "offline"
          ? HttpResponse.error()
          : HttpResponse.json({
              data: {
                revokeSession: {
                  __typename: "RevokeSessionPayload",
                  session: { __typename: "Session", id: "s1" },
                  userErrors: [],
                },
              },
            });
      }),
    );
    const rendered = renderSettings({ ephemeral: true });
    const { deviceLock } = rendered;
    const hold = deviceLock.hold.getMockImplementation()!;
    deviceLock.hold.mockImplementation(async (account) => {
      steps.push("hold");
      return hold(account);
    });
    const lock = deviceLock.lock.getMockImplementation()!;
    deviceLock.lock.mockImplementation(async (account, clear) => {
      steps.push("lock");
      return lock(account, clear);
    });
    await screen.findByTestId("settings.backup.recovery.status");
    await waitFor(() => expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    await screen.findByTestId("settings.dialog");
    return { ...rendered, steps };
  }

  /** Nothing of the custody set was cleared by the page: no purge, no draft or seal cleared, no lock discarded. */
  async function nothingErased(r: Awaited<ReturnType<typeof openDialog>>) {
    expect(await r.keyKept()).toBe(true);
    expect(r.drafts.clear).not.toHaveBeenCalled();
    expect(r.seals.forget).not.toHaveBeenCalled();
    expect(r.deviceLock.discard).not.toHaveBeenCalled();
    expect(r.erase).not.toHaveBeenCalled();
  }

  it("ends the session and seals the set: the lock held, the session revoked, then LOCK", async () => {
    const r = await openDialog();
    fireEvent.click(screen.getByTestId("settings.dialog.lock"));
    await waitFor(() => expect(r.tokens.accessToken()).toBeNull());
    expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument();
    // Revoked while a token still names the session; the engine's LOCK clears it.
    expect(r.steps).toEqual(["hold", "revoke", "lock"]);
    expect(r.deviceLock.lock).toHaveBeenCalledWith("acct-1", expect.any(Function));
    // NEVER erased: the page clears nothing of the set — the engine seals it.
    await nothingErased(r);
    // The seen record is never locked; it goes, as on the remote path (PR-69).
    await waitFor(() => expect(r.forgetSeenRecord).toHaveBeenCalledWith("acct-1"));
  });

  // SignOutConfirm.md:19 — the rows on DidntSign stay on this device, sealed,
  // AND NEVER anything is erased: the page never touches them, and nothing
  // stands between the press and the lock (the order above is all there is).
  it("never erases the Didn't sign rows: the lock seals them with the draft", async () => {
    await addDidntSignRow("acct-1", DIDNT_SIGN_ROW);
    const r = await openDialog();
    fireEvent.click(screen.getByTestId("settings.dialog.lock"));
    await waitFor(() => expect(r.tokens.accessToken()).toBeNull());
    expect(r.steps).toEqual(["hold", "revoke", "lock"]);
    // The stub lock seals nothing, so the rows still stand in plaintext:
    // the page itself removed none of them.
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
  });

  it("an unreachable server never stops it: the lock still seals and the session ends here", async () => {
    const r = await openDialog("offline");
    fireEvent.click(screen.getByTestId("settings.dialog.lock"));
    await waitFor(() => expect(r.tokens.accessToken()).toBeNull());
    expect(r.steps).toEqual(["hold", "revoke", "lock"]);
    await nothingErased(r);
  });

  it("reads Signing out… on its row while it runs (Settings.md:187)", async () => {
    const r = await openDialog();
    let finish = () => {};
    r.deviceLock.lock.mockImplementation(
      (_account, clear) =>
        new Promise<boolean>((resolve) => {
          finish = () => {
            clear();
            resolve(true);
          };
        }),
    );
    fireEvent.click(screen.getByTestId("settings.dialog.lock"));
    await waitFor(() =>
      expect(screen.getByTestId("settings.leaving.leave.label")).toHaveTextContent("Signing out…"),
    );
    expect(screen.getByTestId("settings.leaving.leave")).toHaveAttribute("aria-busy", "true");
    await act(async () => finish());
    await waitFor(() => expect(r.tokens.accessToken()).toBeNull());
  });

  // SignOutConfirm.md (jakob 2026-12-04, question 12): past 200ms the pressed
  // answer reads `Signing out…` in its own place, the dialog keyed `signing`;
  // before that it keeps its word, and no spinner stands.
  it("the pressed answer reads Signing out… past 200ms, the dialog keyed signing", async () => {
    const r = await openDialog();
    let finish = () => {};
    r.deviceLock.lock.mockImplementation(
      (_account, clear) =>
        new Promise<boolean>((resolve) => {
          finish = () => {
            clear();
            resolve(true);
          };
        }),
    );
    const answer = screen.getByTestId("settings.dialog.lock");
    fireEvent.click(answer);
    expect(answer).toHaveTextContent("Sign out, keep them locked");
    await waitFor(() => expect(answer).toHaveTextContent("Signing out…"));
    expect(screen.getByTestId("settings.dialog")).toHaveAttribute("data-testid-key", "signing");
    expect(screen.getByTestId("settings.dialog.erase")).toHaveTextContent("Erase them and sign out");
    expect(screen.queryByRole("progressbar")).toBeNull();
    await act(async () => finish());
    await waitFor(() => expect(r.tokens.accessToken()).toBeNull());
  });

  it("Erase them and sign out holds the dialog and reads Signing out… past 200ms", async () => {
    const r = await openDialog();
    let finish = () => {};
    r.deviceLock.discard.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    const answer = screen.getByTestId("settings.dialog.erase");
    fireEvent.click(answer);
    expect(screen.getByTestId("settings.dialog")).toBeInTheDocument();
    await waitFor(() => expect(answer).toHaveTextContent("Signing out…"));
    expect(answer).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("settings.dialog.lock")).toHaveTextContent("Sign out, keep them locked");
    expect(screen.getByTestId("settings.dialog")).toHaveAttribute("data-testid-key", "signing");
    await act(async () => finish());
    await waitFor(() => expect(r.tokens.accessToken()).toBeNull());
    // The dialog closes once the session's end has run to its last step
    // (`endSession(true).then(...)`), a turn AFTER the tokens are cleared — so
    // it is waited for in its own right, never read in the same breath.
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
  });

  // The order the assertion above rests on: the tokens are cleared while the
  // dialog still stands, and it goes only after.
  it("Erase them and sign out clears the tokens first and closes the dialog after", async () => {
    const r = await openDialog();
    let dialogAtClear: boolean | null = null;
    const unsubscribe = r.tokens.subscribe(() => {
      if (r.tokens.accessToken() === null && dialogAtClear === null) {
        dialogAtClear = screen.queryByTestId("settings.dialog") !== null;
      }
    });
    fireEvent.click(screen.getByTestId("settings.dialog.erase"));
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
    unsubscribe();
    expect(dialogAtClear).toBe(true);
  });

  // SignOutConfirm.md:23 (the cards with the rows, jakob 2026-12-17): Erase
  // them and sign out erases the did-not-land cards for good with the rows.
  it("signoutconfirm_md_23_erase_them_and_sign_out_erases_the_did_not_land_cards", async () => {
    const r = await openDialog();
    keepExpiredCards("acct-1", [{ kind: "vouch", name: "@rafa", at: 1 }]);
    await raiseExpiredCard("acct-1", "post", 2);
    await raiseExpiredCard("acct-1", "profileChange", 3);
    await waitFor(async () => expect(await readExpiredCards("acct-1")).toHaveLength(3));
    fireEvent.click(screen.getByTestId("settings.dialog.erase"));
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
    await waitFor(async () => expect(await readExpiredCards("acct-1")).toEqual([]));
    expect(r.deviceLock.ensureHeld).not.toHaveBeenCalled();
    expect(r.deviceLock.hold).not.toHaveBeenCalled();
  });

  // EVERY WAY THE LOCK CAN FAIL STANDS IN THE DIALOG (NetworkError.md:67-69,
  // :77). With no lock to seal under, nothing can be sealed: the reader stays
  // signed in, nothing is touched, the dialog stays up with its pair, the
  // fault's line stands in it and the answer reads Retry — never the
  // snackbar. The engine's hold says which fault it was (`hold`): no answer
  // (SignOutConfirm.md:27) or a refusal (:29); a throw is a refusal the
  // device made itself (NetworkError.md:7). The server's limit (:31) keeps
  // the answer's word, below.
  it.each([
    ["gets no answer", async (): Promise<HoldAnswer> => ({ kind: "notHeld", fault: "noAnswer" }), "That didn't send. Try again.", "failed"],
    ["is refused", async (): Promise<HoldAnswer> => ({ kind: "notHeld", fault: "refused" }), "That didn't go through. Try again.", "refused"],
    [
      "throws",
      async (): Promise<HoldAnswer> => {
        throw new Error("storage blocked");
      },
      "That didn't go through. Try again.",
      "refused",
    ],
  ])("with no lock held, when obtaining one %s, the line stands in the dialog and Retry retries", async (_name, held, line, key) => {
    const r = await openDialog();
    r.deviceLock.hold.mockImplementationOnce(held);
    const answer = screen.getByTestId("settings.dialog.lock");
    answer.focus();
    fireEvent.click(answer);
    expect(await screen.findByTestId("settings.dialog.line")).toHaveTextContent(line);
    expect(screen.getByTestId("settings.dialog")).toHaveAttribute("data-testid-key", key);
    expect(screen.getByTestId("settings.dialog.line")).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("settings.dialog")).toBeInTheDocument();
    expect(answer).toHaveTextContent("Retry");
    // Focus stays on the pressed answer, now Retry; the pair stays usable.
    expect(document.activeElement).toBe(answer);
    expect(screen.getByTestId("settings.dialog.recovery")).not.toHaveAttribute("aria-disabled");
    expect(screen.getByTestId("settings.dialog.erase")).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByTestId("settings-snackbar")).not.toBeInTheDocument();
    expect(r.tokens.accessToken()).toBe("access-1");
    expect(r.deviceLock.lock).not.toHaveBeenCalled();
    expect(r.steps).not.toContain("revoke");
    await nothingErased(r);
    expect(r.forgetSeenRecord).not.toHaveBeenCalled();
    // Retry asks again; this time the lock is had and the session ends.
    fireEvent.click(answer);
    await waitFor(() => expect(r.tokens.accessToken()).toBeNull());
    expect(r.deviceLock.lock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-snackbar")).not.toBeInTheDocument();
  });

  it("a LOCK that fails before the tokens go reads as a refusal in the dialog, nothing touched, Retry retries", async () => {
    const r = await openDialog();
    r.deviceLock.lock.mockImplementationOnce(async () => {
      throw new Error("storage blocked");
    });
    fireEvent.click(screen.getByTestId("settings.dialog.lock"));
    expect(await screen.findByTestId("settings.dialog.line")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.getByTestId("settings.dialog.lock")).toHaveTextContent("Retry");
    expect(screen.queryByTestId("settings-snackbar")).not.toBeInTheDocument();
    expect(r.tokens.accessToken()).toBe("access-1");
    await nothingErased(r);
    expect(r.forgetSeenRecord).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("settings.dialog.lock"));
    await waitFor(() => expect(r.tokens.accessToken()).toBeNull());
  });

  it("while the lock runs the dialog holds: no answer takes a press, the scrim and Escape wait", async () => {
    const r = await openDialog();
    let finish: (held: HoldAnswer) => void = () => {};
    r.deviceLock.hold.mockImplementationOnce(
      () =>
        new Promise<HoldAnswer>((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(screen.getByTestId("settings.dialog.lock"));
    const dialog = screen.getByTestId("settings.dialog");
    await waitFor(() => expect(screen.getByTestId("settings.dialog.erase")).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(screen.getByTestId("settings.dialog.erase"));
    fireEvent.click(screen.getByTestId("settings.dialog.recovery"));
    fireEvent.click(dialog);
    act(() => {
      dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    expect(screen.getByTestId("settings.dialog")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(r.drafts.clear).not.toHaveBeenCalled();
    await act(async () => finish({ kind: "notHeld", fault: "noAnswer" }));
    expect(await screen.findByTestId("settings.dialog.line")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByTestId("settings.dialog.erase")).not.toHaveAttribute("aria-disabled");
  });

  // SignOutConfirm.md:31: the server will not issue the device lock — the
  // line stands, and `Sign out, keep them locked` keeps its word, never Retry.
  it("signoutconfirm_md_31_the_servers_limit_keeps_the_answers_word_and_touches_nothing", async () => {
    const r = await openDialog();
    r.deviceLock.hold.mockImplementationOnce(async () => ({ kind: "notHeld", fault: "limited" }));
    const answer = screen.getByTestId("settings.dialog.lock");
    fireEvent.click(answer);
    expect(await screen.findByTestId("settings.dialog.line")).toHaveTextContent(
      "Limit reached for now. Try again in a little while.",
    );
    expect(screen.getByTestId("settings.dialog")).toHaveAttribute("data-testid-key", "limited");
    expect(answer).toHaveTextContent("Sign out, keep them locked");
    expect(screen.queryByTestId("settings-snackbar")).not.toBeInTheDocument();
    expect(r.tokens.accessToken()).toBe("access-1");
    expect(r.deviceLock.lock).not.toHaveBeenCalled();
    expect(r.steps).not.toContain("revoke");
    await nothingErased(r);
    expect(r.forgetSeenRecord).not.toHaveBeenCalled();
  });

  it("a fault line is gone when the dialog is raised again", async () => {
    const r = await openDialog();
    r.deviceLock.hold.mockImplementationOnce(async () => ({ kind: "notHeld", fault: "noAnswer" }));
    fireEvent.click(screen.getByTestId("settings.dialog.lock"));
    await screen.findByTestId("settings.dialog.line");
    fireEvent.click(screen.getByTestId("settings.dialog"));
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    await screen.findByTestId("settings.dialog");
    expect(screen.queryByTestId("settings.dialog.line")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings.dialog.lock")).toHaveTextContent("Sign out, keep them locked");
    expect(r.tokens.accessToken()).toBe("access-1");
  });

  it("a LOCK that fails past the tokens has signed out; the page erases nothing (the next start finishes the lock)", async () => {
    const r = await openDialog();
    r.deviceLock.lock.mockImplementation(async (_account, clear) => {
      clear();
      throw new Error("storage blocked");
    });
    fireEvent.click(screen.getByTestId("settings.dialog.lock"));
    await waitFor(() => expect(r.tokens.accessToken()).toBeNull());
    await nothingErased(r);
  });

  it("a LOCK that finds no lock any more (another tab turned the switch off) signs out and erases nothing", async () => {
    const r = await openDialog();
    r.deviceLock.lock.mockImplementation(async (_account, clear) => {
      clear();
      return false;
    });
    fireEvent.click(screen.getByTestId("settings.dialog.lock"));
    await waitFor(() => expect(r.tokens.accessToken()).toBeNull());
    await nothingErased(r);
  });

  it("the other two answers are untouched by the third", async () => {
    const r = await openDialog();
    fireEvent.click(screen.getByTestId("settings.dialog.recovery"));
    expect(push).toHaveBeenCalledWith("/settings/backup");
    expect(r.tokens.accessToken()).toBe("access-1");
    expect(r.deviceLock.lock).not.toHaveBeenCalled();
    expect(r.deviceLock.ensureHeld).not.toHaveBeenCalled();
    expect(r.deviceLock.hold).not.toHaveBeenCalled();
  });
});

describe("clearing data (B6)", () => {
  const MADE_FOOTNOTE =
    "Your key lives only in this browser. Clear CoGra's data here and the key is erased with it — without your recovery code, your account is gone for good. Your draft, any kept picks and the choices kept on this device go too, and you're signed out. What you've seen comes back when you sign in.";
  const NONE_FOOTNOTE =
    "Your key lives only in this browser, and it has no recovery code yet. Clear CoGra's data here and the key is erased with it — your account is gone for good. Your draft, any kept picks and the choices kept on this device go too, and you're signed out. What you've seen comes back when you sign in.";

  it("the_footnote_opens_on_the_key_with_a_code_made", async () => {
    server.use(accountHandler());
    renderSettings();
    await screen.findByTestId("settings.backup.recovery.status");
    expect(screen.getByTestId("settings.clearing.label")).toHaveTextContent("Clearing data");
    expect(screen.getByTestId("settings.clearing.footnote")).toHaveTextContent(MADE_FOOTNOTE);
    expect(screen.getByTestId("settings.clearing.erase")).toHaveTextContent("Erase everything from this browser");
  });

  it("the_footnote_drops_its_condition_with_no_code", async () => {
    server.use(accountHandler({ keyBackupCreatedAt: null }));
    renderSettings();
    await screen.findByTestId("settings.backup.recovery.status");
    expect(screen.getByTestId("settings.clearing.footnote")).toHaveTextContent(NONE_FOOTNOTE);
  });

  it("the_row_asks_first_and_nothing_is_erased_before_an_answer", async () => {
    server.use(accountHandler({ keyBackupCreatedAt: null }));
    const { identity, tokens, erase, leave } = renderSettings();
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(screen.getByTestId("settings.clearing.erase"));
    const dialog = await screen.findByTestId("settings.dialog");
    expect(within(dialog).getByTestId("settings.dialog.title")).toHaveTextContent(
      "Erase everything from this browser?",
    );
    expect(within(dialog).getByTestId("settings.dialog.body")).toHaveTextContent(
      /^This browser holds the only copy of your key, and it has no recovery code\./,
    );
    // No code: Make a recovery code leads, the erase is the quiet answer, no Cancel.
    expect(byNode("settings.dialog.recovery", "none")).toHaveTextContent("Make a recovery code");
    expect(byNode("settings.dialog.erase", "none")).toHaveTextContent("Erase everything and sign out");
    expect(within(dialog).queryByTestId("settings.dialog.cancel")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(within(dialog).getByTestId("settings.dialog.title"));
    expect(erase).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
    expect(tokens.accessToken()).toBe("access-1");
    expect(await identity.actorKey()).not.toBeNull();
  });

  it("with_a_code_made_the_erase_is_quiet_and_cancel_is_filled", async () => {
    server.use(accountHandler());
    renderSettings();
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(screen.getByTestId("settings.clearing.erase"));
    const dialog = await screen.findByTestId("settings.dialog");
    expect(within(dialog).getByTestId("settings.dialog.body")).toHaveTextContent(
      /^Your key is erased with everything else, and only your recovery code can bring it back/,
    );
    expect(within(dialog).getByTestId("settings.dialog.body")).toHaveTextContent(
      "What you've seen comes back when you sign in.",
    );
    expect(byNode("settings.dialog.erase", "made")).toHaveTextContent("Erase everything and sign out");
    expect(byNode("settings.dialog.cancel", "made")).toHaveTextContent("Cancel");
    expect(within(dialog).queryByTestId("settings.dialog.recovery")).not.toBeInTheDocument();
  });

  it("the_erase_clears_this_browser_ends_the_session_and_lands_on_sign_in_without_a_snackbar", async () => {
    let revoked = false;
    server.use(
      accountHandler(),
      gqlLink.mutation("RevokeSession", () => {
        revoked = true;
        return HttpResponse.json({
          data: {
            revokeSession: {
              __typename: "RevokeSessionPayload",
              session: { __typename: "Session", id: "s1" },
              userErrors: [],
            },
          },
        });
      }),
    );
    const { tokens, erase, leave } = renderSettings();
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(screen.getByTestId("settings.clearing.erase"));
    fireEvent.click(byNode("settings.dialog.erase", "made"));
    await waitFor(() => expect(leave).toHaveBeenCalledWith("/login"));
    // Revoked while a token still named the session, then wiped, then ended.
    expect(revoked).toBe(true);
    expect(erase).toHaveBeenCalledTimes(1);
    expect(tokens.accessToken()).toBeNull();
    expect(screen.queryByTestId("settings-snackbar")).not.toBeInTheDocument();
  });

  it("cancel_the_scrim_and_back_close_still_signed_in", async () => {
    server.use(accountHandler());
    const { tokens, erase } = renderSettings();
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(screen.getByTestId("settings.clearing.erase"));
    fireEvent.click(byNode("settings.dialog.cancel", "made"));
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("settings.clearing.erase")));

    fireEvent.click(screen.getByTestId("settings.clearing.erase"));
    fireEvent.click(await screen.findByTestId("settings.dialog"));
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());

    fireEvent.click(screen.getByTestId("settings.clearing.erase"));
    const again = await screen.findByTestId("settings.dialog");
    act(() => {
      again.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
    expect(erase).not.toHaveBeenCalled();
    expect(tokens.accessToken()).toBe("access-1");
  });

  it("make_a_recovery_code_opens_the_code_and_stays_signed_in", async () => {
    server.use(accountHandler({ keyBackupCreatedAt: null }));
    const { tokens, erase } = renderSettings();
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(screen.getByTestId("settings.clearing.erase"));
    fireEvent.click(byNode("settings.dialog.recovery", "none"));
    expect(push).toHaveBeenCalledWith("/settings/backup");
    expect(erase).not.toHaveBeenCalled();
    expect(tokens.accessToken()).toBe("access-1");
  });
});

describe("hidden accounts (SettingsHidden.md; hidden-actors packet §5.4, §6)", () => {
  const JUNO = { id: "0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f", handle: "juno", displayName: "Juno Baptiste", hiddenAt: ago(3) };
  const ADA = { id: "7e9d2b4a-1c3f-4a6e-8b5d-9f0e1d2c3b4a", handle: "ada", displayName: "Ada Okonkwo", hiddenAt: ago(14) };

  /** The Unhide of the row keyed by the person's id. */
  const unhideOf = (id: string) => byNode("settings.hiddenSheet.list.account.trailing.unhide", id);

  it("hidden_row_reads_the_count_and_opens_the_sheet_titled_with_no_count", async () => {
    server.use(...hiddenHandlers(hiddenLog(), { entries: [JUNO, ADA] }));
    renderSettings();
    await waitFor(() => expect(screen.getByTestId("settings.people.hidden.value")).toHaveTextContent("2"));
    fireEvent.click(screen.getByTestId("settings.people.hidden"));
    const sheet = await screen.findByTestId("settings.hiddenSheet");
    expect(within(sheet).getByTestId("settings.hiddenSheet.title")).toHaveTextContent(/^Hidden accounts$/);
  });

  it("rows_stand_most_recently_hidden_first_reading_name_handle_and_hidden_age_with_unhide", async () => {
    server.use(...hiddenHandlers(hiddenLog(), { entries: [ADA, JUNO] }));
    renderSettings();
    await waitFor(() => expect(screen.getByTestId("settings.people.hidden.value")).toHaveTextContent("2"));
    fireEvent.click(screen.getByTestId("settings.people.hidden"));
    await screen.findByTestId("settings.hiddenSheet");
    const keys = screen
      .getAllByTestId("settings.hiddenSheet.list.account")
      .map((row) => row.getAttribute("data-testid-key"));
    expect(keys).toEqual([JUNO.id, ADA.id]);
    const juno = byNode("settings.hiddenSheet.list.account", JUNO.id);
    expect(juno).toHaveTextContent("Juno Baptiste");
    expect(juno).toHaveTextContent("@juno");
    expect(juno).toHaveTextContent("Hidden 3d");
    expect(unhideOf(JUNO.id)).toHaveTextContent("Unhide");
    // An inert row's name and handle stand as plain text: content (seam 631).
    expect(byNode("settings.hiddenSheet.list.account.title", JUNO.id)).toHaveClass("cg-selectable");
    expect(byNode("settings.hiddenSheet.list.account.aside", JUNO.id)).toHaveClass("cg-selectable");
  });

  it("unhide_takes_the_row_and_the_snackbar_offers_undo_which_puts_it_back_in_place", async () => {
    const log = hiddenLog();
    server.use(...hiddenHandlers(log, { entries: [JUNO, ADA] }));
    renderSettings();
    await waitFor(() => expect(screen.getByTestId("settings.people.hidden.value")).toHaveTextContent("2"));
    fireEvent.click(screen.getByTestId("settings.people.hidden"));
    await screen.findByTestId("settings.hiddenSheet");
    fireEvent.click(unhideOf(JUNO.id));
    expect(screen.getAllByTestId("settings.hiddenSheet.list.account")).toHaveLength(1);
    expect(await screen.findByTestId("settings-snackbar")).toHaveTextContent(
      "@juno is unhidden.",
    );
    await waitFor(() => expect(log.unhides).toEqual([JUNO.id]));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    // Back in its place, with its own age (the restore passes the row's hiddenAt).
    expect(
      screen.getAllByTestId("settings.hiddenSheet.list.account").map((row) => row.getAttribute("data-testid-key")),
    ).toEqual([JUNO.id, ADA.id]);
    await waitFor(() => expect(log.hides).toEqual([{ actor: JUNO.id, at: JUNO.hiddenAt }]));
  });

  it("unhiding_the_last_closes_onto_settings_reading_none", async () => {
    server.use(...hiddenHandlers(hiddenLog(), { entries: [JUNO] }));
    renderSettings();
    await waitFor(() => expect(screen.getByTestId("settings.people.hidden.value")).toHaveTextContent("1"));
    fireEvent.click(screen.getByTestId("settings.people.hidden"));
    await screen.findByTestId("settings.hiddenSheet");
    fireEvent.click(unhideOf(JUNO.id));
    await waitFor(() => expect(screen.getByTestId("settings.people.hidden.value")).toHaveTextContent("None"));
    await waitFor(() =>
      expect((screen.getByTestId("settings.hiddenSheet") as HTMLDialogElement).open).toBe(false),
    );
  });

  it("a_failed_unhide_reverts_with_retry_in_the_rows_own_slots", async () => {
    const log = hiddenLog();
    server.use(...hiddenHandlers(log, { entries: [JUNO, ADA], failUnhide: true }));
    renderSettings();
    await waitFor(() => expect(screen.getByTestId("settings.people.hidden.value")).toHaveTextContent("2"));
    fireEvent.click(screen.getByTestId("settings.people.hidden"));
    await screen.findByTestId("settings.hiddenSheet");
    fireEvent.click(unhideOf(JUNO.id));
    await waitFor(() =>
      expect(byNode("settings.hiddenSheet.list.account", JUNO.id)).toHaveTextContent("That didn't go through."),
    );
    fireEvent.click(screen.getByTestId(`settings-hidden-${JUNO.id}-retry`));
    await waitFor(() => expect(log.unhides).toEqual([JUNO.id, JUNO.id]));
  });

  it("a_deleted_accounts_row_reads_deleted_account_keyed_by_its_id", async () => {
    server.use(
      ...hiddenHandlers(hiddenLog(), {
        entries: [{ id: "gone-1", handle: "gone", displayName: "x", hiddenAt: ago(40), redacted: true }],
      }),
    );
    renderSettings();
    await waitFor(() => expect(screen.getByTestId("settings.people.hidden.value")).toHaveTextContent("1"));
    fireEvent.click(screen.getByTestId("settings.people.hidden"));
    await screen.findByTestId("settings.hiddenSheet");
    const row = byNode("settings.hiddenSheet.list.redactedAccount", "gone-1");
    expect(row).toHaveTextContent("Deleted account");
    expect(row).not.toHaveTextContent("@gone");
    fireEvent.click(byNode("settings.hiddenSheet.list.redactedAccount.trailing.unhide", "gone-1"));
    expect(await screen.findByTestId("settings-snackbar")).toHaveTextContent(
      "This account is unhidden.",
    );
  });
});

// Settings.md:73-81, PadKeyAbsent.md:37-41 — the kept picks in the Key backup
// group, and in the sign-out's custody step.
describe("the kept picks in settings", () => {
  const POST = { kind: "post" as const, id: "post-1" };
  const PICK = { pDirected: 0.1, pInterest: 0.1 };

  it("stands the kept-picks row last in Key backup while the key is here, and opens the review", async () => {
    await keepPick("acct-1", POST, PICK);
    await keepPick("acct-1", { kind: "post", id: "post-2" }, PICK);
    renderSettings();
    const row = await screen.findByTestId("settings.backup.kept");
    expect(row).toHaveTextContent("2 kept picks waiting");
    const group = screen.getByTestId("settings.backup");
    const rows = within(group).getAllByRole("button");
    expect(rows[rows.length - 1]).toBe(row);
    fireEvent.click(row);
    expect(push).toHaveBeenCalledWith("/kept-picks?from=%2Fsettings");
  });

  // Settings.md:75 (round 24's fixture: four picks, a feeling among them) — a
  // feeling kept on a topic's pad is a kept pick, and the row counts it.
  it("counts a kept feeling with the opinions, as 4 kept picks waiting", async () => {
    await keepPick("acct-1", POST, PICK);
    await keepPick("acct-1", { kind: "post", id: "post-2" }, PICK);
    await keepPick("acct-1", { kind: "profile", id: "user-3" }, PICK);
    await keepPick("acct-1", { kind: "topic", id: "saltmarsh" }, PICK);
    renderSettings();
    expect(await screen.findByTestId("settings.backup.kept")).toHaveTextContent("4 kept picks waiting");
  });

  it("reads 1 kept pick waiting in the singular", async () => {
    await keepPick("acct-1", POST, PICK);
    renderSettings();
    expect(await screen.findByTestId("settings.backup.kept")).toHaveTextContent("1 kept pick waiting");
  });

  // Settings.md:217: settings.backup.kept is gone GIVEN the kept picks' batch
  // was closed on and still signs, or was closed on and did not go through, its
  // failure then standing as one row on DidntSign (KeptPicksSeal.md:65).
  it("is gone while the closed seal's batch signs, and while its failure stands on Didn't sign", async () => {
    resetKeptBatchForTests();
    await keepPick("acct-1", POST, PICK);
    await keepPick("acct-1", { kind: "post", id: "post-2" }, PICK);
    renderSettings();
    await screen.findByTestId("settings.backup.kept");
    const batch = [
      { target: POST, pick: PICK },
      { target: { kind: "post" as const, id: "post-2" }, pick: PICK },
    ];
    const answers: ((outcome: Outcome<StanceCommit>) => void)[] = [];
    const commit = vi.fn(
      () => new Promise<Outcome<StanceCommit>>((resolve) => answers.push(resolve)),
    );
    await act(async () => {
      void signKeptBatch(commit, batch);
      closeKeptBatchSeal();
    });
    // While it signs the row is gone: the wait is on the targets' faces.
    await waitFor(() => expect(screen.queryByTestId("settings.backup.kept")).toBeNull());
    await act(async () => answers.shift()?.({ kind: "failed", cause: new Error("offline") }));
    await act(async () => {
      await keptBatchRowsSettledForTests();
    });
    // Not through: the batch is its row on Didn't sign, and this row stays gone.
    expect(await listDidntSignRows("acct-1")).toEqual([expect.objectContaining({ kind: "keptBatch", name: "2 kept picks" })]);
    expect(screen.queryByTestId("settings.backup.kept")).toBeNull();
    expect(screen.queryByTestId("settings-kept-retry")).toBeNull();
  });

  it("stands no kept-picks row while the key is elsewhere, nor when none waits", async () => {
    await keepPick("acct-1", POST, PICK);
    renderSettings({ keyOnDevice: false });
    await screen.findByTestId("settings.backup.recovery.status");
    expect(screen.queryByTestId("settings.backup.kept")).toBeNull();
  });

  it("keeps every kept pick on a remembered sign-out", async () => {
    server.use(okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s1" } }));
    await keepPick("acct-1", POST, PICK);
    const { tokens } = renderSettings();
    await screen.findByTestId("settings.credentials.password.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    await waitFor(() => expect(tokens.accessToken()).toBeNull());
    expect(await listKeptPicks("acct-1")).toHaveLength(1);
  });

  it("clears the kept picks with the draft on a don't-remember sign-out with a backup", async () => {
    server.use(okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s1" } }));
    await keepPick("acct-1", POST, PICK);
    await keepPick("other-account", POST, PICK);
    const { tokens, drafts } = renderSettings({ ephemeral: true });
    await screen.findByTestId("settings.credentials.password.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    fireEvent.click(await screen.findByTestId("settings.dialog.leave"));
    await waitFor(() => expect(tokens.accessToken()).toBeNull());
    expect(drafts.clear).toHaveBeenCalled();
    expect(await listKeptPicks("acct-1")).toEqual([]);
    // Another account's picks are never touched.
    expect(await listKeptPicks("other-account")).toHaveLength(1);
  });

  it("asks first, never clearing the kept picks, when the device holds the only key", async () => {
    server.use(accountHandler({ keyBackupCreatedAt: null }));
    await keepPick("acct-1", POST, PICK);
    renderSettings({ ephemeral: true });
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    await screen.findByTestId("settings.dialog");
    expect(await listKeptPicks("acct-1")).toHaveLength(1);
  });

  // SIGN OUT AND CLEAR THIS BROWSER? (SignOutClear.md), raised by the Sign
  // out row for a forget-on account whose key here is backed.
  describe("the sign-out-and-clear dialog", () => {
    async function raise() {
      const rendered = renderSettings({ ephemeral: true });
      await screen.findByTestId("settings.credentials.password.status");
      await waitFor(() => expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "true"));
      fireEvent.click(screen.getByTestId("settings.leaving.leave"));
      await screen.findByTestId("settings.dialog");
      return rendered;
    }

    it("signoutclear_md_5_opens_at_every_such_sign_out_and_clears_nothing_before_an_answer", async () => {
      const { tokens, identity, drafts, deviceLock } = await raise();
      expect(screen.getByTestId("settings.dialog.title")).toHaveTextContent("Sign out and clear this browser?");
      expect(tokens.accessToken()).toBe("access-1");
      expect(await identity.actorKey()).not.toBeNull();
      expect(drafts.clear).not.toHaveBeenCalled();
      expect(deviceLock.discard).not.toHaveBeenCalled();
      // :19: Cancel closes onto settings, signed in, focus on the Sign out row.
      fireEvent.click(screen.getByTestId("settings.dialog.cancel"));
      await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
      expect(tokens.accessToken()).toBe("access-1");
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("settings.leaving.leave")));
      // :5: the next sign-out asks again.
      fireEvent.click(screen.getByTestId("settings.leaving.leave"));
      expect(await screen.findByTestId("settings.dialog.title")).toHaveTextContent("Sign out and clear this browser?");
    });

    it("signoutclear_md_21_23_the_scrim_and_back_close_it_signed_in_nothing_cleared", async () => {
      const { tokens, identity } = await raise();
      fireEvent.click(screen.getByTestId("settings.dialog"));
      await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("settings.leaving.leave")));
      fireEvent.click(screen.getByTestId("settings.leaving.leave"));
      const again = await screen.findByTestId("settings.dialog");
      act(() => {
        again.dispatchEvent(new Event("cancel", { cancelable: true }));
      });
      await waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
      expect(tokens.accessToken()).toBe("access-1");
      expect(await identity.actorKey()).not.toBeNull();
    });

    it("signoutclear_md_15_clears_and_signs_out_with_no_answer_at_all_no_line_no_retry_no_snackbar", async () => {
      server.use(gqlLink.mutation("RevokeSession", () => HttpResponse.error()));
      keepExpiredCards("acct-1", [{ kind: "vouch", name: "@rafa", at: 1 }]);
      await waitFor(async () => expect(await readExpiredCards("acct-1")).toHaveLength(1));
      const { tokens, identity, drafts, forgetSeenRecord } = await raise();
      fireEvent.click(screen.getByTestId("settings.dialog.leave"));
      await waitFor(() => expect(tokens.accessToken()).toBeNull());
      expect(await identity.actorKey()).toBeNull();
      expect(drafts.clear).toHaveBeenCalled();
      expect(forgetSeenRecord).toHaveBeenCalledWith("acct-1");
      await waitFor(async () => expect(await readExpiredCards("acct-1")).toEqual([]));
      expect(screen.queryByTestId("settings.dialog.line")).not.toBeInTheDocument();
      expect(screen.queryByText("Retry")).not.toBeInTheDocument();
      expect(screen.queryByTestId("settings-snackbar")?.textContent ?? "").toBe("");
    });

    it("signoutclear_md_17_a_slow_sign_out_reads_signing_out_in_its_own_place", async () => {
      server.use(
        gqlLink.mutation("RevokeSession", async () => {
          await delay(400);
          return HttpResponse.json({
            data: {
              revokeSession: { __typename: "RevokeSessionPayload", session: { __typename: "Session", id: "s1" }, userErrors: [] },
            },
          });
        }),
      );
      const { tokens } = await raise();
      fireEvent.click(screen.getByTestId("settings.dialog.leave"));
      await waitFor(() => expect(byNode("settings.dialog.leave", "signing")).toHaveTextContent("Signing out…"));
      await waitFor(() => expect(tokens.accessToken()).toBeNull());
    });

    it("signoutclear_md_7_never_opens_where_no_key_is_held", async () => {
      server.use(okMutation("RevokeSession", "RevokeSessionPayload", { session: { __typename: "Session", id: "s1" } }));
      const { tokens } = renderSettings({ ephemeral: true, keyOnDevice: false });
      await screen.findByTestId("settings.credentials.password.status");
      fireEvent.click(screen.getByTestId("settings.leaving.leave"));
      await waitFor(() => expect(tokens.accessToken()).toBeNull());
      expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument();
    });
  });
});

// FOCUS BACK ON THE SIGN OUT ROW UNDER A REAL MODAL (SignOutClear.md:19, :21;
// SignOutConfirm.md:33). jsdom draws no top layer, so a row under an open
// modal dialog takes focus as if nothing covered it. This block models the one
// platform rule the return depends on (HTML Standard, `showModal()`: the page
// outside the blocking modal dialog is inert, and an inert element is not a
// focusable area, so `focus()` on it does nothing). The dialog's removing
// steps take it out of the top layer, so a disconnected dialog blocks nothing.
// What it still cannot prove: real top-layer rendering, the platform's own
// focus restore, or a real pointer on the scrim. The browser check does that.
describe("focus back on the Sign out row under a modal dialog", () => {
  function modelModalInertness() {
    const modal = new Set<HTMLDialogElement>();
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) {
      this.open = true;
      modal.add(this);
    });
    const close = HTMLDialogElement.prototype.close;
    const closeSpy = vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function (this: HTMLDialogElement, value?: string) {
      modal.delete(this);
      close.call(this, value);
    });
    const focus = HTMLElement.prototype.focus;
    const focusSpy = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
      const blocking = [...modal].find((dialog) => dialog.isConnected && dialog.open);
      if (blocking !== undefined && !blocking.contains(this)) return;
      focus.call(this, options);
    });
    return () => {
      showModal.mockRestore();
      closeSpy.mockRestore();
      focusSpy.mockRestore();
    };
  }

  let restore: () => void = () => {};
  beforeEach(() => {
    restore = modelModalInertness();
    return () => restore();
  });

  const row = () => screen.getByTestId("settings.leaving.leave");
  const gone = () => waitFor(() => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument());
  const cancelEvent = () =>
    act(() => {
      screen.getByTestId("settings.dialog").dispatchEvent(new Event("cancel", { cancelable: true }));
    });

  async function raiseClear() {
    const rendered = renderSettings({ ephemeral: true });
    await screen.findByTestId("settings.credentials.password.status");
    await waitFor(() => expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(row());
    expect(await screen.findByTestId("settings.dialog.title")).toHaveTextContent("Sign out and clear this browser?");
    return rendered;
  }

  async function raiseConfirm() {
    server.use(accountHandler({ keyBackupCreatedAt: null }));
    const rendered = renderSettings({ ephemeral: true });
    await screen.findByTestId("settings.backup.recovery.status");
    fireEvent.click(row());
    expect(await screen.findByTestId("settings.dialog.title")).toHaveTextContent("Sign out without a backup?");
    return rendered;
  }

  it("signoutclear_md_19_cancel_returns_focus_to_sign_out", async () => {
    const { tokens } = await raiseClear();
    // The model holds: the row under the open dialog takes no focus.
    row().focus();
    expect(document.activeElement).not.toBe(row());
    fireEvent.click(screen.getByTestId("settings.dialog.cancel"));
    await gone();
    expect(document.activeElement).toBe(row());
    expect(tokens.accessToken()).toBe("access-1");
  });

  it("signoutclear_md_21_scrim_and_escape_return_focus_to_sign_out", async () => {
    await raiseClear();
    fireEvent.click(screen.getByTestId("settings.dialog"));
    await gone();
    expect(document.activeElement).toBe(row());
    fireEvent.click(row());
    await screen.findByTestId("settings.dialog");
    cancelEvent();
    await gone();
    expect(document.activeElement).toBe(row());
  });

  it("signoutconfirm_md_33_scrim_and_escape_return_focus_to_sign_out", async () => {
    const { tokens } = await raiseConfirm();
    fireEvent.click(screen.getByTestId("settings.dialog"));
    await gone();
    expect(document.activeElement).toBe(row());
    fireEvent.click(row());
    await screen.findByTestId("settings.dialog");
    cancelEvent();
    await gone();
    expect(document.activeElement).toBe(row());
    expect(tokens.accessToken()).toBe("access-1");
  });
});

// WHAT YOUR FEED SHOWS (SettingsReading.md), compiled line for line: the
// Reading row opens the feed's own filter sheet, titled, over Settings; Done
// saves the reader's default ON THIS DEVICE and the row reads it back.
describe("What your feed shows (SettingsReading.md)", () => {
  const sheet = () => screen.getByTestId("settings.feedSheet") as HTMLDialogElement;
  const open = async () => {
    fireEvent.click(await screen.findByTestId("settings.reading.feed"));
    await waitFor(() => expect(sheet().open).toBe(true));
    return sheet();
  };

  it("reads CoGra's default back in the pill's words where the reader has set none", async () => {
    renderSettings();
    expect(await screen.findByTestId("settings.reading.feed")).toHaveTextContent("Posts");
  });

  it("opens the feed's own sheet over settings, titled, with focus on its title and the \"?\" on its row", async () => {
    renderSettings();
    const dialog = await open();
    expect(dialog).toHaveAccessibleName("What your feed shows");
    expect(within(dialog).getByTestId("settings.feedSheet.title")).toHaveTextContent("What your feed shows");
    expect(within(dialog).getByRole("heading", { name: "What your feed shows" })).toHaveFocus();
    expect(within(dialog).getByTestId("settings.feedSheet.title.help")).toHaveAccessibleName("How the filter works");
    // Nothing stands under the title (SettingsReading.jsx; seam 314).
    expect(within(dialog).queryByTestId("settings.feedSheet.note")).toBeNull();
    // The feed's sections; no topic section (round 88).
    for (const section of ["kinds", "forms", "order", "also", "people"]) {
      expect(within(dialog).getByTestId(`settings.feedSheet.${section}`)).toBeInTheDocument();
    }
    expect(within(dialog).queryByRole("group", { name: "One tag" })).toBeNull();
    const foot = within(dialog).getByTestId("settings.feedSheet.foot");
    expect(within(foot).getAllByRole("button").map((button) => button.textContent)).toEqual(["Reset", "Done"]);
  });

  it("tags the people rows and the sign row by the people chip's value", async () => {
    renderSettings();
    const dialog = await open();
    expect(within(dialog).getByTestId("settings.feedSheet.people.everyone")).toHaveAttribute("data-testid-key", "everyone");
    expect(within(dialog).queryByTestId("settings.feedSheet.people.sign")).toBeNull();
    fireEvent.click(within(dialog).getByRole("radio", { name: /^Your people/ }));
    expect(within(dialog).getByTestId("settings.feedSheet.people.sign")).toHaveAttribute("data-testid-key", "your-people");
    expect(within(dialog).getByTestId("settings.feedSheet.people.sign.either")).toHaveTextContent("Either");
  });

  it("stages every tap and saves nothing before Done; Done saves it on this device and the row reads it back", async () => {
    renderSettings();
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole("button", { name: "Newest" }));
    fireEvent.click(within(dialog).getByRole("radio", { name: /^Your people/ }));
    fireEvent.click(within(dialog).getByRole("radio", { name: "For" }));
    expect(window.localStorage.getItem("cogra.feed.default.acct-1")).toBeNull();
    fireEvent.click(within(dialog).getByTestId("settings.feedSheet.foot.done"));
    await waitFor(() => expect(screen.queryByTestId("settings.feedSheet")).toBeNull());
    const saved = JSON.parse(window.localStorage.getItem("cogra.feed.default.acct-1")!);
    expect(saved).toMatchObject({ order: "newest", people: "yourPeople", peopleSign: "for" });
    expect(saved).not.toHaveProperty("topic");
    expect(screen.getByTestId("settings.reading.feed")).toHaveTextContent("Posts · 2 changes");
    expect(screen.getByTestId("settings.reading.feed")).toHaveFocus();
  });

  it("opens on the reader's own default, and Reset stages CoGra's, never theirs", async () => {
    window.localStorage.setItem(
      "cogra.feed.default.acct-1",
      JSON.stringify({
        kinds: ["posts"],
        forms: ["text", "photos", "video"],
        order: "newest",
        seen: true,
        also: ["settling"],
        topic: null,
        people: "everyone",
        peopleSign: "either",
      }),
    );
    renderSettings();
    const dialog = await open();
    expect(within(dialog).getByRole("button", { name: "Newest" })).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByRole("checkbox", { name: "Show what you've already seen" })).toBeChecked();
    fireEvent.click(within(dialog).getByTestId("settings.feedSheet.foot.reset"));
    expect(within(dialog).getByRole("button", { name: "Ranked" })).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByRole("checkbox", { name: "Show what you've already seen" })).not.toBeChecked();
    // Reset only stages: nothing is saved before Done.
    expect(JSON.parse(window.localStorage.getItem("cogra.feed.default.acct-1")!).order).toBe("newest");
  });

  it("the scrim closes it and the default is what it was", async () => {
    renderSettings();
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole("button", { name: "Newest" }));
    fireEvent.click(dialog);
    await waitFor(() => expect(screen.queryByTestId("settings.feedSheet")).toBeNull());
    expect(window.localStorage.getItem("cogra.feed.default.acct-1")).toBeNull();
    expect(screen.getByTestId("settings.reading.feed")).toHaveTextContent("Posts");
    expect(screen.getByTestId("settings.reading.feed")).toHaveFocus();
  });
});

describe("Watch the intro again (Settings.md:135, OnboardingSteps.md:7)", () => {
  it("opens the intro at its first card, and Skip brings Settings back", async () => {
    renderSettings();
    fireEvent.click(await screen.findByTestId("settings.about.intro"));
    expect(screen.getByTestId("intro")).toHaveAttribute("data-card", "steps");
    fireEvent.click(screen.getByTestId("onboarding.next"));
    fireEvent.click(screen.getByTestId("onboarding.skip"));
    expect(screen.queryByTestId("intro")).toBeNull();
    expect(screen.getByTestId("settings.about.intro")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("Start reading brings Settings back (OnboardingVouch.md:29)", async () => {
    renderSettings();
    fireEvent.click(await screen.findByTestId("settings.about.intro"));
    for (let step = 1; step <= 5; step++) fireEvent.click(screen.getByTestId("onboarding.next"));
    expect(screen.queryByTestId("intro")).toBeNull();
    expect(screen.getByTestId("settings.about.intro")).toBeInTheDocument();
  });

  it("gives focus back to Watch the intro again on leave", async () => {
    renderSettings();
    const row = await screen.findByTestId("settings.about.intro");
    row.focus();
    fireEvent.click(row);
    expect(screen.getByTestId("onboarding.title")).toHaveFocus();
    fireEvent.click(screen.getByTestId("onboarding.skip"));
    expect(row).toHaveFocus();
  });
});
