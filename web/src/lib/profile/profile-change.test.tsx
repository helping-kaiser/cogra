import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserError } from "@/lib/api/outcome";
import { tokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { NOT_THROUGH_LINE, UNVERIFIED_LINE } from "@/lib/ui/error-messages";
import {
  closeProfileChangeSeal,
  outcomeOf,
  PROFILE_SIGNED,
  signProfileChange,
  useProfileChange,
  useProfileChangesLanded,
  type ProfileChangeOutcome,
  type ProfileChangeState,
} from "./profile-change";
import { readSignedProfile, resetSignedProfileForTests } from "./signed-profile";
import { expiredCardsOf } from "@/lib/didnt-sign/expired-cards";

function Readout() {
  const change: ProfileChangeState | null = useProfileChange();
  const landed = useProfileChangesLanded();
  return (
    <>
      <output data-testid="readout">{`${change?.kind ?? "none"} ${landed}`}</output>
    </>
  );
}

function deferred() {
  let answer!: (outcome: ProfileChangeOutcome) => void;
  const promise = new Promise<ProfileChangeOutcome>((resolve) => (answer = resolve));
  return { promise, answer };
}

const readout = () => screen.getByTestId("readout").textContent;

// ProfileEditSeal.md:41-47; Profile.jsx's `change` chip.
describe("a profile change and the seal that started it", () => {
  it("leaves the answer to an open seal, keeping nothing", async () => {
    render(<Readout />);
    const pending = deferred();
    let outcome: ProfileChangeOutcome | null = null;
    act(() => void signProfileChange(() => pending.promise).then((o) => (outcome = o)));
    expect(readout()).toBe("signing 0");
    await act(async () => pending.answer({ kind: "bug" }));
    expect(outcome).toEqual({ kind: "bug" });
    expect(readout()).toBe("none 0");
  });

  it("lands a change taken after Close: the line goes, the profile reads again, the snackbar confirms", async () => {
    render(
      <>
        <Readout />
        <CarriedSnackbar />
      </>,
    );
    const pending = deferred();
    act(() => void signProfileChange(() => pending.promise));
    act(() => closeProfileChangeSeal());
    await act(async () => pending.answer({ kind: "taken" }));
    expect(readout()).toBe("none 1");
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent(PROFILE_SIGNED);
  });

  it("reads a signing that throws as no answer", async () => {
    render(<Readout />);
    let outcome: ProfileChangeOutcome | null = null;
    await act(async () => {
      outcome = await signProfileChange(() => Promise.reject(new Error("socket")));
    });
    expect(outcome).toEqual({ kind: "offline" });
  });

  it("leaves one line for a signing that throws, without its words", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await signProfileChange(() => Promise.reject(new TypeError("secret-words")));
    expect(warn.mock.calls).toEqual([["cogra: a profile change failed (TypeError)"]]);
    warn.mockRestore();
  });
});

// ProfileEditSeal.md:45 / :75-79, Profile.md:103: the head wears a change once
// it is taken, and stands as it was while it signs or after it did not go
// through. The change is the signing account's (auth.md "Multi-account device
// custody").
describe("what a change lays over the head", () => {
  const signed = { profileId: "pa", fields: { bio: "New." } };
  const signInAs = (accountId: string) =>
    tokenStore.save({ accessToken: `access-${accountId}`, refreshToken: `refresh-${accountId}`, accountId });

  beforeEach(() => {
    window.localStorage.clear();
    resetSignedProfileForTests();
    signInAs("a");
  });

  it("lays nothing while it signs, and its fields once taken, with the seal open or closed", async () => {
    const open = deferred();
    act(() => void signProfileChange(() => open.promise, { signed }));
    expect(readSignedProfile("pa")).toBeNull();
    await act(async () => open.answer({ kind: "taken" }));
    expect(readSignedProfile("pa")).toEqual({ bio: "New." });

    resetSignedProfileForTests();
    const closed = deferred();
    act(() => void signProfileChange(() => closed.promise, { signed }));
    act(() => closeProfileChangeSeal());
    await act(async () => closed.answer({ kind: "taken" }));
    expect(readSignedProfile("pa")).toEqual({ bio: "New." });
  });

  it.each(["offline", "writeRule", "bug"] as const)("lays nothing for a change that came to %s", async (kind) => {
    await act(async () => {
      await signProfileChange(async () => ({ kind }) as ProfileChangeOutcome, { signed });
    });
    expect(readSignedProfile("pa")).toBeNull();
  });

  it("lays nothing for a change taken after the tab moved to another account", async () => {
    const pending = deferred();
    act(() => void signProfileChange(() => pending.promise, { signed }));
    act(() => closeProfileChangeSeal());
    signInAs("b");
    await act(async () => pending.answer({ kind: "taken" }));
    expect(readSignedProfile("pa")).toBeNull();
    signInAs("a");
    expect(readSignedProfile("pa")).toBeNull();
  });
});

// NetworkError.md:3, :13-19 — what one signing came to, by code.
describe("outcomeOf", () => {
  const refusedWith = (code: UserError["code"], field: readonly string[] | null = null): WriteResult => ({
    kind: "refused",
    id: "w0",
    errors: [{ code, message: "", field }],
  });
  const internal = new CombinedGraphQLErrors({ errors: [{ message: "no", extensions: { code: "INTERNAL" } }] });

  it.each(["FORBIDDEN", "INTERNAL", "SIGNATURE_INVALID"] as const)("reads %s as not through", (code) => {
    expect(outcomeOf([refusedWith(code)])).toEqual({ kind: "notThrough", line: NOT_THROUGH_LINE });
  });

  it("reads a BAD_INPUT naming no field as not through, one naming a field as the bug", () => {
    expect(outcomeOf([refusedWith("BAD_INPUT")])).toEqual({ kind: "notThrough", line: NOT_THROUGH_LINE });
    expect(outcomeOf([refusedWith("BAD_INPUT", ["bio"])])).toEqual({ kind: "bug" });
  });

  it("reads EMAIL_NOT_VERIFIED in its own line", () => {
    expect(outcomeOf([refusedWith("EMAIL_NOT_VERIFIED")])).toEqual({ kind: "notThrough", line: UNVERIFIED_LINE });
  });

  it("keeps the write rule's notice and the no-answer line", () => {
    expect(outcomeOf([refusedWith("WRITE_RULE_FAILED")])).toEqual({ kind: "writeRule" });
    expect(outcomeOf([{ kind: "failed", id: "w0", cause: new Error("offline") }])).toEqual({ kind: "offline" });
  });

  // NetworkError.md:11, :13: the approval left and its answer was not
  // recorded, so nothing may say that nothing was signed.
  it("reads an approval with no word back as no answer, never as the bug", () => {
    expect(outcomeOf([refusedWith("APPROVAL_OUTCOME_UNKNOWN")])).toMatchObject({ kind: "offline" });
  });

  it("reads an INTERNAL on a failed leg as an answer, not as no answer", () => {
    expect(outcomeOf([{ kind: "failed", id: "w0", cause: internal }])).toEqual({
      kind: "notThrough",
      line: NOT_THROUGH_LINE,
    });
  });
});

// Seam 355: the device's own refusal reads not through, never the bug notice.
it("reads a device's own refusal of the bytes as not through", () => {
  expect(outcomeOf([{ kind: "rejectedByDevice", id: "w0", reason: "bad seal" }])).toEqual({
    kind: "notThrough",
    line: NOT_THROUGH_LINE,
  });
});

// ProfileEdit.md:109: a taken change can still expire, so the writes still
// relaying are kept for the signing account and the feed asks after them.
describe("a taken change's writes still open", () => {
  const signInAs = (accountId: string) =>
    tokenStore.save({ accessToken: `access-${accountId}`, refreshToken: `refresh-${accountId}`, accountId });

  beforeEach(() => {
    window.localStorage.clear();
    signInAs("a");
  });

  it("names the relaying writes, never a landed or carried one", () => {
    expect(
      outcomeOf([
        { kind: "done", id: "w-relay", state: "RELAYING" },
        { kind: "done", id: "w-landed", state: "LANDED" },
        { kind: "carried", id: "w-carried" },
      ]),
    ).toEqual({ kind: "taken", unlanded: ["w-relay"] });
    expect(outcomeOf([{ kind: "done", id: "w-landed", state: "LANDED" }])).toEqual({ kind: "taken" });
  });

  it("keeps them for the signing account, seal open or closed", async () => {
    await act(async () => {
      await signProfileChange(async () => ({ kind: "taken", unlanded: ["w-1"] }));
    });
    const kept = () => JSON.parse(window.localStorage.getItem("cogra.profileChangeFate.a") ?? "{}").watching;
    expect(kept()).toEqual([["w-1"]]);

    const closed = deferred();
    act(() => void signProfileChange(() => closed.promise));
    act(() => closeProfileChangeSeal());
    await act(async () => closed.answer({ kind: "taken", unlanded: ["w-2"] }));
    expect(kept()).toEqual([["w-1"], ["w-2"]]);
  });

  it("keeps nothing for a change that did not go through", async () => {
    await act(async () => {
      await signProfileChange(async () => ({ kind: "offline" }));
    });
    expect(window.localStorage.getItem("cogra.profileChangeFate.a")).toBeNull();
  });
});

// ProfileEditSeal.md (jakob 2026-12-04, question 14): WHEN the staged change
// expires before its signing is taken -> the seal closes AND the feed card
// Your profile change didn't land stands … AND NEVER the bug notice answers
// AND NEVER the change stands as a row on DidntSign; GIVEN the seal was
// closed while it signed -> the line under the head goes.
describe("a change that expires before its signing is taken", () => {
  const expiredWrite: WriteResult = {
    kind: "refused",
    id: "w0",
    errors: [{ code: "STAGED_WRITE_EXPIRED", message: "garbage-collected unlanded", field: null }],
  };
  const signInAs = (accountId: string) =>
    tokenStore.save({ accessToken: `access-${accountId}`, refreshToken: `refresh-${accountId}`, accountId });
  const notice = () => expiredCardsOf("a").find((card) => card.kind === "profileChange")?.at;

  beforeEach(() => {
    window.localStorage.clear();
    signInAs("a");
  });

  it("reads as expired, never the bug notice", () => {
    expect(outcomeOf([expiredWrite])).toEqual({ kind: "expired" });
  });

  it("reads as the undecided write while another is still undecided", () => {
    expect(outcomeOf([expiredWrite, { kind: "failed", id: "w1", cause: new Error("offline") }])).toEqual({
      kind: "offline",
    });
  });

  it("raises the feed's notice for the signing account, seal open", async () => {
    let outcome: ProfileChangeOutcome | null = null;
    await act(async () => {
      outcome = await signProfileChange(async () => ({ kind: "expired" }));
    });
    expect(outcome).toEqual({ kind: "expired" });
    expect(typeof notice()).toBe("number");
  });

  it("with the seal closed, the line under the head goes and no failed line stands", async () => {
    render(<Readout />);
    const pending = deferred();
    act(() => void signProfileChange(() => pending.promise));
    act(() => closeProfileChangeSeal());
    expect(readout()).toBe("signing 0");
    await act(async () => pending.answer({ kind: "expired" }));
    expect(readout()).toBe("none 0");
    expect(typeof notice()).toBe("number");
  });
});
