// THE CHANGE IS THE ACCOUNT'S THAT MADE IT (auth.md "Multi-account device
// custody"): a seal still open when the active account changes signs nothing
// for the other account, takes nothing of its, and shows it nothing.

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { addDidntSignRow, listDidntSignRows } from "@/lib/didnt-sign/rows";
import { resetProfileChangeForTests, type ProfileChangeOutcome } from "@/lib/profile/profile-change";
import { tokenStore } from "@/lib/session/token-store";
import { AvatarSeal } from "./picture/avatar-seal";

const signInAs = (account: string) =>
  tokenStore.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });
const mark = { kind: "person", handle: "bea", avatarUrl: null } as const;

function draw(sign: () => Promise<ProfileChangeOutcome>) {
  const handlers = { onTaken: vi.fn(), onBack: vi.fn(), onLeave: vi.fn(), onClosed: vi.fn() };
  const owned = { owner: () => "acct-a", stillTheirs: () => true };
  render(<AvatarSeal avatar={<span />} hasKey={async () => true} {...owned} sign={sign} {...handlers} />);
  return handlers;
}
const press = (part: "sign" | "retry") =>
  act(async () => {
    fireEvent.click(screen.getByTestId(`avatar-seal-${part}`));
  });

beforeEach(() => signInAs("acct-a"));
afterEach(() => {
  resetProfileChangeForTests();
  tokenStore.clear();
});

describe("the account changes while a profile change's seal stands open", () => {
  it("another_accounts_retry_takes_none_of_its_own_older_changes_and_signs_nothing", async () => {
    const sign = vi.fn(async (): Promise<ProfileChangeOutcome> => ({ kind: "offline" }));
    draw(sign);
    await press("sign");
    expect(sign).toHaveBeenCalledTimes(1);

    signInAs("acct-b");
    await addDidntSignRow("acct-b", {
      kind: "profileChange",
      name: "Bea",
      mark,
      pressedAt: 1,
      state: "failed",
      retry: { kind: "none" },
    });
    await press("retry");
    expect(await listDidntSignRows("acct-b")).toHaveLength(1);
    expect(window.localStorage.getItem("cogra.profileChangePressed.acct-b")).toBeNull();
    expect(sign).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("avatar-seal-retry")).toBeInTheDocument();

    // The owner back, its Retry asks again.
    signInAs("acct-a");
    await press("retry");
    expect(sign).toHaveBeenCalledTimes(2);
  });

  it("a_change_that_is_not_the_active_accounts_is_neither_marked_nor_signed_though_its_seal_opened_as_it", async () => {
    const sign = vi.fn(async (): Promise<ProfileChangeOutcome> => ({ kind: "taken" }));
    const ways = { onTaken: vi.fn(), onBack: vi.fn(), onLeave: vi.fn(), onClosed: vi.fn() };
    render(
      <AvatarSeal
        avatar={<span />}
        hasKey={async () => true}
        owner={() => "acct-a"}
        stillTheirs={() => false}
        sign={sign}
        {...ways}
      />,
    );
    await press("sign");
    expect(sign).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("cogra.profileChangePressed.acct-a")).toBeNull();
    expect(screen.getByTestId("avatar-seal-retry")).toBeInTheDocument();
  });

  it("a_seal_opened_while_another_account_was_active_signs_for_its_changes_owner_and_says_it_was_taken", async () => {
    const sign = vi.fn(async (): Promise<ProfileChangeOutcome> => ({ kind: "taken" }));
    signInAs("acct-b");
    const handlers = draw(sign);
    signInAs("acct-a");
    await press("sign");
    expect(sign).toHaveBeenCalledTimes(1);
    expect(handlers.onTaken).toHaveBeenCalledTimes(1);
    expect(handlers.onClosed).not.toHaveBeenCalled();
  });

  it("a_change_taken_after_the_switch_is_never_said_to_the_other_account", async () => {
    const handlers = draw(async () => {
      signInAs("acct-b");
      return { kind: "taken" };
    });
    await press("sign");
    expect(handlers.onTaken).not.toHaveBeenCalled();
    expect(handlers.onClosed).toHaveBeenCalledTimes(1);
  });
});
