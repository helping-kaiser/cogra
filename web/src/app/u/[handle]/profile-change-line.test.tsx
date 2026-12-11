import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { listDidntSignRows } from "@/lib/didnt-sign/rows";
import {
  closeProfileChangeSeal,
  profileChangeRowsSettledForTests,
  resetProfileChangeForTests,
  signProfileChange,
  type ProfileChangeOutcome,
} from "@/lib/profile/profile-change";
import { tokenStore } from "@/lib/session/token-store";
import { ProfileChangeLine } from "./profile-view";

function deferred() {
  let answer!: (outcome: ProfileChangeOutcome) => void;
  const promise = new Promise<ProfileChangeOutcome>((resolve) => (answer = resolve));
  return { promise, answer };
}

const ROW = { name: "Ada", mark: { kind: "person", handle: "ada", avatarUrl: null } } as const;

beforeEach(() => {
  tokenStore.save({ accessToken: "access-a", refreshToken: "refresh-a", accountId: "acct-a" });
});

afterEach(() => {
  vi.useRealTimers();
  resetProfileChangeForTests();
  tokenStore.clear();
});

// Profile.md:117; Profile.jsx's `change` chip (`none` / `signing`): the line
// under one's own head for a change whose seal closed while it signs. A
// change that does not go through leaves no line: it is a row on
// `Didn't sign` (SigningAfterClose.md:43-45; ProfileEditSeal.md:81-83).
describe("the line under the profile's head", () => {
  it("stands empty while nothing is signing", () => {
    render(<ProfileChangeLine />);
    expect(screen.queryByTestId("profile-change-line")).not.toBeInTheDocument();
  });

  it("reads Signing… once 200ms pass, as a status, and goes when the change is taken", async () => {
    // Only the clock the 200ms wait reads: custody's IndexedDB runs on real tasks.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(<ProfileChangeLine />);
    const pending = deferred();
    act(() => void signProfileChange(() => pending.promise, { row: ROW }));
    act(() => closeProfileChangeSeal());
    expect(screen.queryByTestId("profile-change-line")).not.toBeInTheDocument();
    await act(async () => vi.advanceTimersByTime(200));
    const line = screen.getByTestId("profile-change-line");
    expect(line).toHaveTextContent("Signing…");
    expect(line).toHaveAttribute("role", "status");
    await act(async () => pending.answer({ kind: "taken" }));
    expect(screen.queryByTestId("profile-change-line")).not.toBeInTheDocument();
  });

  it.each([
    ["offline", { kind: "offline" }],
    ["the write rule", { kind: "writeRule" }],
    ["a bug", { kind: "bug" }],
    ["not through", { kind: "notThrough", line: "That didn't go through. Try again." }],
  ] as const)("a closed change that came to %s: the line goes, no failed line, no Retry, and a row stands", async (_, outcome) => {
    // Only the clock the 200ms wait reads: custody's IndexedDB runs on real tasks.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(<ProfileChangeLine />);
    const pending = deferred();
    act(() => void signProfileChange(() => pending.promise, { row: ROW }));
    act(() => closeProfileChangeSeal());
    await act(async () => vi.advanceTimersByTime(200));
    expect(screen.getByTestId("profile-change-line")).toHaveTextContent("Signing…");
    await act(async () => pending.answer(outcome));
    await act(async () => profileChangeRowsSettledForTests());

    expect(screen.queryByTestId("profile-change-line")).not.toBeInTheDocument();
    expect(screen.queryByText("That didn't sign.")).not.toBeInTheDocument();
    expect(screen.queryByText("Signing limit reached for now.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    const rows = await listDidntSignRows("acct-a");
    expect(rows.map((row) => [row.kind, row.state])).toEqual([["profileChange", "failed"]]);
  });
});
