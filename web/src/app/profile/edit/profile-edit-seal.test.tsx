import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { outcomeOf, useProfileChange, type ProfileChangeOutcome } from "@/lib/profile/profile-change";
import { createTokenStore } from "@/lib/session/token-store";
import { createStubStanceData } from "@/lib/stance/stub-stance-data";
import { forgetTheLostLock, KEY_GONE_LAW, loseTheLock, NO_BACKUP_LAW } from "@/test/key-gone";
import { renderWithProviders } from "@/test/providers";
import {
  BUG_FACT,
  BUG_TITLE,
  OFFLINE_LINE,
  ProfileEditSeal,
  PUBLIC_RECORD_LINE,
  WRITE_RULE_FACT,
  WRITE_RULE_TITLE,
} from "./profile-edit-seal";

/** A signing the test answers when it chooses. */
function deferred() {
  let answer!: (outcome: ProfileChangeOutcome) => void;
  const promise = new Promise<ProfileChangeOutcome>((resolve) => (answer = resolve));
  return { promise, answer };
}

function HeadReadout() {
  const change = useProfileChange();
  return <output data-testid="head">{change?.kind ?? "none"}</output>;
}

function draw({
  sign = vi.fn(async (): Promise<ProfileChangeOutcome> => ({ kind: "taken" })),
  hasKey = async () => true,
}: {
  sign?: () => Promise<ProfileChangeOutcome>;
  hasKey?: () => Promise<boolean>;
} = {}) {
  const handlers = { onTaken: vi.fn(), onBack: vi.fn(), onLeave: vi.fn(), onClosed: vi.fn() };
  render(
    <>
      <ProfileEditSeal
        avatar={<span data-testid="disc" />}
        change="A new picture, bio and website"
        hasKey={hasKey}
        owner={() => null}
        stillTheirs={() => true}
        sign={sign}
        {...handlers}
      />
      <HeadReadout />
    </>,
  );
  return handlers;
}

const sign = () => screen.getByTestId("profile-edit-seal-sign");
const press = async () => {
  await act(async () => {
    fireEvent.click(sign());
  });
};

afterEach(() => {
  vi.useRealTimers();
});

// ProfileEditSeal.jsx / .md:3-11.
describe("what the seal reads back", () => {
  it("reads the change back as one Profile row, 1 thing, signed, with the record line", () => {
    draw();
    expect(screen.getByRole("heading", { name: "What you sign" })).toHaveFocus();
    expect(screen.getByText("Your profile")).toBeInTheDocument();
    const acts = screen.getByTestId("profile-edit-seal-acts");
    expect(acts).toHaveTextContent("Profile");
    expect(acts).toHaveTextContent("A new picture, bio and website");
    expect(acts).toHaveTextContent("1 thing, signed");
    // No all-or-nothing line.
    expect(acts).not.toHaveTextContent(/together|none does/);
    expect(screen.getByTestId("profile-edit-seal-record")).toHaveTextContent(PUBLIC_RECORD_LINE);
    expect(sign()).toHaveTextContent("Sign the change");
  });

  it("opens Changing your profile from its ?", () => {
    draw();
    fireEvent.click(screen.getByTestId("profile-edit-seal-help"));
    expect(screen.getByTestId("profile-edit-seal-help-dialog")).toHaveAttribute("aria-label", "Changing your profile");
  });

  it("says copy-voice's blessed Changing your profile, both paragraphs (jakob 2026-11-17)", () => {
    draw();
    fireEvent.click(screen.getByTestId("profile-edit-seal-help"));
    const dialog = screen.getByTestId("profile-edit-seal-help-dialog");
    expect(dialog).toHaveTextContent(
      "Your profile is a public record, and changes to it are signed actions in your name.",
    );
    expect(dialog).toHaveTextContent(
      "Everything you change here signs together, as one change. The record that you changed it stays, like every signed action.",
    );
    expect(dialog).not.toHaveTextContent("The signing is paid for");
  });
});

describe("the commit", () => {
  it("signs, and hands the taken change to its host", async () => {
    const handlers = draw();
    await press();
    expect(handlers.onTaken).toHaveBeenCalledTimes(1);
  });

  it("refuses a second press until the signing answers, and never dims", async () => {
    const pending = deferred();
    const run = vi.fn(() => pending.promise);
    draw({ sign: run });
    await press();
    await press();
    expect(run).toHaveBeenCalledTimes(1);
    expect(sign()).not.toBeDisabled();
    await act(async () => pending.answer({ kind: "taken" }));
  });

  it("reads Signing the change… past 200ms and the slow line past 5s, never before", async () => {
    vi.useFakeTimers();
    const pending = deferred();
    draw({ sign: () => pending.promise });
    await press();
    expect(sign()).toHaveTextContent("Sign the change");
    await act(async () => vi.advanceTimersByTime(200));
    expect(sign()).toHaveTextContent("Signing the change…");
    expect(screen.getByTestId("profile-edit-seal-acts")).not.toHaveTextContent("Still signing");
    await act(async () => vi.advanceTimersByTime(4800));
    expect(screen.getByTestId("profile-edit-seal-acts")).toHaveTextContent(
      "Still signing — the network is slow right now.",
    );
    await act(async () => pending.answer({ kind: "taken" }));
  });

  it("reads Close from the press, and closing never cancels: the head takes the wait", async () => {
    const pending = deferred();
    const handlers = draw({ sign: () => pending.promise });
    await press();
    expect(screen.getByTestId("profile-edit-seal-back")).toHaveTextContent("Close");
    expect(screen.getByLabelText("Close", { selector: "[data-testid=header-leave]" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("profile-edit-seal-back"));
    expect(handlers.onClosed).toHaveBeenCalledTimes(1);
    expect(handlers.onBack).not.toHaveBeenCalled();
    expect(screen.getByTestId("head")).toHaveTextContent("signing");
    // Its answer, after Close, is no longer the seal's: the head's wait goes
    // and a failure is a row on `Didn't sign`, never a line on the head
    // (ProfileEditSeal.md:83; `profile-change-rows.test.ts`).
    await act(async () => pending.answer({ kind: "offline" }));
    expect(screen.getByTestId("head")).not.toHaveTextContent("signing");
    expect(screen.getByTestId("head")).not.toHaveTextContent("failed");
    expect(handlers.onTaken).not.toHaveBeenCalled();
  });
});

describe("what a press can come to", () => {
  it("puts the fault line and Retry in the commit's place when no answer came", async () => {
    const run = vi
      .fn<() => Promise<ProfileChangeOutcome>>()
      .mockResolvedValueOnce({ kind: "offline" })
      .mockResolvedValueOnce({ kind: "taken" });
    const handlers = draw({ sign: run });
    await press();
    expect(screen.getByTestId("profile-edit-seal-offline")).toHaveTextContent(OFFLINE_LINE);
    expect(screen.queryByTestId("profile-edit-seal-sign")).not.toBeInTheDocument();
    expect(screen.getByTestId("profile-edit-seal-acts")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("profile-edit-seal-retry"));
    });
    expect(handlers.onTaken).toHaveBeenCalledTimes(1);
  });

  it("puts the write rule's notice there, with Not now and never Retry", async () => {
    draw({ sign: async () => ({ kind: "writeRule" }) });
    await press();
    const notice = screen.getByTestId("profile-edit-seal-write-rule");
    expect(notice).toHaveTextContent(WRITE_RULE_TITLE);
    expect(notice).toHaveTextContent(WRITE_RULE_FACT);
    expect(notice.className).not.toMatch(/error/);
    expect(screen.queryByTestId("profile-edit-seal-retry")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("profile-edit-seal-not-now"));
    expect(sign()).toHaveTextContent("Sign the change");
  });

  it("puts the bug's notice there: Try again, Report a problem, Not now back to the edit", async () => {
    const handlers = draw({ sign: async () => ({ kind: "bug" }) });
    await press();
    const notice = screen.getByTestId("profile-edit-seal-bug");
    expect(notice).toHaveTextContent(BUG_TITLE);
    expect(notice).toHaveTextContent(BUG_FACT);
    expect(screen.getByTestId("profile-edit-seal-try-again")).toBeInTheDocument();
    expect(screen.getByTestId("profile-edit-seal-report")).toHaveTextContent("Report a problem");
    // ReportProblem.md:3,31 — the one report page, over the notice; back returns it.
    fireEvent.click(screen.getByTestId("profile-edit-seal-report"));
    expect(screen.getByTestId("reportProblem")).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId("reportProblem")).getByRole("button", { name: "Back" }));
    expect(screen.queryByTestId("reportProblem")).toBeNull();
    expect(screen.getByTestId("profile-edit-seal-bug")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("profile-edit-seal-not-now"));
    expect(handlers.onBack).toHaveBeenCalledTimes(1);
  });

  // ProfileEditSeal.md (jakob 2026-12-04, question 14): WHEN the staged change
  // expires before its signing is taken -> the seal closes … AND NEVER the bug
  // notice answers.
  it("closes the seal on a change that expired before its signing was taken, never the bug notice", async () => {
    const handlers = draw({
      sign: async () =>
        outcomeOf([
          {
            kind: "refused",
            id: "w0",
            errors: [{ code: "STAGED_WRITE_EXPIRED", message: "garbage-collected unlanded", field: null }],
          },
        ]),
    });
    await press();
    expect(handlers.onClosed).toHaveBeenCalledTimes(1);
    expect(handlers.onTaken).not.toHaveBeenCalled();
    expect(screen.queryByTestId("profile-edit-seal-bug")).toBeNull();
    expect(screen.queryByText(BUG_TITLE)).toBeNull();
    expect(screen.getByTestId("head")).toHaveTextContent("none");
  });

  it("puts the key-absent notice there when the key is not on this browser, signing nothing", async () => {
    const run = vi.fn(async (): Promise<ProfileChangeOutcome> => ({ kind: "taken" }));
    draw({ sign: run, hasKey: async () => false });
    await press();
    expect(screen.getByTestId("profile-edit-seal-key-absent")).toBeInTheDocument();
    expect(screen.getByTestId("profile-edit-seal-restore")).toHaveAttribute("href", "/restore?from=%2Fprofile");
    expect(screen.queryByText("Keep the draft, restore later")).not.toBeInTheDocument();
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("profile-edit-seal-not-now"));
    expect(sign()).toBeInTheDocument();
  });
});

describe("the ways out before the press", () => {
  it("goes one stage back from Back and the arrow, and leaves from the X", () => {
    const handlers = draw();
    fireEvent.click(screen.getByTestId("profile-edit-seal-back"));
    fireEvent.click(screen.getByLabelText("Back a step"));
    expect(handlers.onBack).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByLabelText("Leave"));
    expect(handlers.onLeave).toHaveBeenCalledTimes(1);
  });
});

// NetworkError.md:13-19 — an answered fault of the whole change takes the
// no-answer foot in its own line, never the bug notice (W-PROFILESEAL-FORBIDDEN).
describe("an answered fault on the change's seal", () => {
  it.each([
    ["FORBIDDEN", "That didn't go through. Try again."],
    ["INTERNAL", "That didn't go through. Try again."],
    ["SIGNATURE_INVALID", "That didn't go through. Try again."],
  ] as const)("reads a %s signing as its line with Retry and Back", async (code, line) => {
    const run = vi
      .fn<() => Promise<ProfileChangeOutcome>>()
      .mockResolvedValueOnce(outcomeOf([{ kind: "refused", id: "w0", errors: [{ code, message: "", field: null }] }]))
      .mockResolvedValueOnce({ kind: "taken" });
    const handlers = draw({ sign: run });
    await press();
    const fault = screen.getByTestId("profile-edit-seal-offline");
    expect(fault).toHaveTextContent(line);
    expect(fault).not.toHaveTextContent(OFFLINE_LINE);
    expect(screen.queryByTestId("profile-edit-seal-bug")).not.toBeInTheDocument();
    expect(screen.getByTestId("profile-edit-seal-acts")).toBeInTheDocument();
    expect(screen.getByTestId("profile-edit-seal-back")).toHaveTextContent("Back");
    await act(async () => {
      fireEvent.click(screen.getByTestId("profile-edit-seal-retry"));
    });
    expect(handlers.onTaken).toHaveBeenCalledTimes(1);
  });
});

// NetworkError.md:19 with seam 355: EMAIL_NOT_VERIFIED carries Retry like every
// in-place fault, Back under it.
it("reads an EMAIL_NOT_VERIFIED signing as Verify your email first, with Retry and Back", async () => {
  draw({
    sign: async () =>
      outcomeOf([{ kind: "refused", id: "w0", errors: [{ code: "EMAIL_NOT_VERIFIED", message: "", field: null }] }]),
  });
  await press();
  expect(screen.getByTestId("profile-edit-seal-offline")).toHaveTextContent(
    "Verify your email first — the link is in your inbox.",
  );
  expect(screen.getByTestId("profile-edit-seal-retry")).toHaveTextContent("Retry");
  expect(screen.queryByTestId("profile-edit-seal-sign")).not.toBeInTheDocument();
  expect(screen.getByTestId("profile-edit-seal-back")).toHaveTextContent("Back");
});

// ProfileEditSeal.md:95, AvatarSeal.md:85 (one seal, two readings), given an
// account that can never sign again; `Not now` stays (:67).
it("says the account can't sign anymore at the change's seal, with Not now alone", async () => {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "u1" });
  loseTheLock("u1");
  try {
    renderWithProviders(
      <ProfileEditSeal
        avatar={<span />}
        change="A new bio"
        hasKey={async () => false}
        owner={() => "u1"}
        stillTheirs={() => true}
        sign={vi.fn()}
        onTaken={vi.fn()}
        onBack={vi.fn()}
        onLeave={vi.fn()}
        onClosed={vi.fn()}
      />,
      { store, stanceData: createStubStanceData({ keyAbsent: true, noBackup: true }) },
    );
    await press();
    expect(screen.getByTestId("profile-edit-seal-key-absent").textContent).toBe(KEY_GONE_LAW);
    expect(screen.queryByTestId("profile-edit-seal-restore")).not.toBeInTheDocument();
    expect(screen.queryByTestId("profile-edit-seal-key-help")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("profile-edit-seal-not-now"));
    expect(sign()).toBeInTheDocument();
  } finally {
    store.clear();
    forgetTheLostLock("u1");
  }
});

// KeyElsewhereNoBackup.md:17
it("says at the change's seal that there is no backup, with no restore", async () => {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "u1" });
  try {
    renderWithProviders(
      <ProfileEditSeal
        avatar={<span />}
        change="A new bio"
        hasKey={async () => false}
        owner={() => "u1"}
        stillTheirs={() => true}
        sign={vi.fn()}
        onTaken={vi.fn()}
        onBack={vi.fn()}
        onLeave={vi.fn()}
        onClosed={vi.fn()}
      />,
      { store, stanceData: createStubStanceData({ keyAbsent: true, noBackup: true }) },
    );
    await press();
    expect(screen.getByTestId("profile-edit-seal-key-absent")).toHaveTextContent(NO_BACKUP_LAW);
    expect(screen.queryByTestId("profile-edit-seal-restore")).not.toBeInTheDocument();
    expect(screen.getByTestId("profile-edit-seal-key-help")).toBeInTheDocument();
    expect(screen.getByTestId("profile-edit-seal-not-now")).toBeInTheDocument();
  } finally {
    store.clear();
  }
});
