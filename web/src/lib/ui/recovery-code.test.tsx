import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CombinedGraphQLErrors } from "@apollo/client/errors";

import { pressFaultLine, RecoveryCode } from "./recovery-code";

const CODE = "ABCDE-FGHJK-MNPQR-STVWX-YZ0123";

function show(onConfirmed = vi.fn(() => Promise.resolve<string | null>(null))) {
  render(
    <RecoveryCode
      code={CODE}
      explainer="keep it somewhere safe"
      testId="code"
      onConfirmed={onConfirmed}
    />,
  );
  return onConfirmed;
}

// RecoveryCode.md:39 and :41: no answer is the no-answer line; an answered
// INTERNAL, CHALLENGE_EXPIRED or SIGNATURE_INVALID is the not-through line,
// on whichever tier it rode.
describe("pressFaultLine", () => {
  const refusal = (code: "INTERNAL" | "CHALLENGE_EXPIRED" | "SIGNATURE_INVALID") => ({
    kind: "refused" as const,
    errors: [{ message: "no", code, field: null }],
  });

  it.each(["INTERNAL", "CHALLENGE_EXPIRED", "SIGNATURE_INVALID"] as const)(
    "reads an answered %s as That didn't go through. Try again.",
    (code) => {
      expect(pressFaultLine(refusal(code))).toBe("That didn't go through. Try again.");
    },
  );

  it("reads an INTERNAL on the transport tier as the not-through line", () => {
    const cause = new CombinedGraphQLErrors({ errors: [{ message: "no", extensions: { code: "INTERNAL" } }] });
    expect(pressFaultLine({ kind: "failed", cause })).toBe("That didn't go through. Try again.");
  });

  it("reads no answer as That didn't send. Try again.", () => {
    expect(pressFaultLine({ kind: "failed", cause: new TypeError("Failed to fetch") })).toBe(
      "That didn't send. Try again.",
    );
  });
});

describe("RecoveryCode", () => {
  it("shows the code and keeps the confirmation closed", () => {
    show();
    expect(screen.getByTestId("code")).toHaveTextContent(CODE);
    expect(screen.getByTestId("code_saved")).toBeDisabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says nothing on a correct partial", () => {
    show();
    fireEvent.change(screen.getByTestId("code_typed_back"), { target: { value: "ABCDE-FGHJK" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByTestId("code_saved")).toBeDisabled();
  });

  it("names the mismatch the instant a keystroke diverges", () => {
    show();
    fireEvent.change(screen.getByTestId("code_typed_back"), { target: { value: "ABCDQ" } });

    expect(screen.getByRole("alert")).toHaveTextContent("That doesn't match the code above.");
    expect(screen.getByTestId("code_typed_back")).toHaveAttribute("aria-invalid", "true");
  });

  it("clears the mismatch on a backspace back to a valid prefix", () => {
    show();
    const field = screen.getByTestId("code_typed_back");
    fireEvent.change(field, { target: { value: "ABCDQ" } });
    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.change(field, { target: { value: "ABCD" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("never shows the mismatch on an empty field", () => {
    show();
    const field = screen.getByTestId("code_typed_back");
    fireEvent.change(field, { target: { value: "ABCDQ" } });
    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.change(field, { target: { value: "" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the confirm button disabled until the full code matches, even mid-diverge", () => {
    show();
    const field = screen.getByTestId("code_typed_back");
    fireEvent.change(field, { target: { value: "ABCDE-FGHJK" } });
    expect(screen.getByTestId("code_saved")).toBeDisabled();

    fireEvent.change(field, { target: { value: "ABCDQ" } });
    expect(screen.getByTestId("code_saved")).toBeDisabled();
  });

  it("enables the confirm button and calls onConfirmed on the exact code, reading confusable letters", () => {
    const onConfirmed = show();
    fireEvent.change(screen.getByTestId("code_typed_back"), {
      target: { value: "abcde fghjk mnpqr stvwx yzOI23" },
    });

    const saveButton = screen.getByTestId("code_saved");
    expect(saveButton).not.toBeDisabled();
    fireEvent.click(saveButton);
    expect(onConfirmed).toHaveBeenCalledOnce();
  });

  function typeItBack() {
    fireEvent.change(screen.getByTestId("code_typed_back"), { target: { value: CODE } });
  }

  // RecoveryCode.md:31: the press refuses a second one until its answer comes,
  // and never dims.
  it("refuses a second press until the answer comes, undimmed", async () => {
    let answer: (line: string | null) => void = () => {};
    const onConfirmed = show(vi.fn(() => new Promise<string | null>((resolve) => (answer = resolve))));
    typeItBack();
    fireEvent.click(screen.getByTestId("code_saved"));
    fireEvent.click(screen.getByTestId("code_saved"));
    expect(onConfirmed).toHaveBeenCalledOnce();
    expect(screen.getByTestId("code_saved")).not.toBeDisabled();
    await act(async () => answer(null));
    expect(screen.queryByTestId("code_fault")).not.toBeInTheDocument();
  });

  // RecoveryCode.md:39: no answer keeps the code with the retry line above the
  // button, and the button stays the retry.
  it("keeps the code and offers the retry when the press does not go through", async () => {
    const onConfirmed = show(vi.fn(() => Promise.resolve<string | null>("That didn't send. Try again.")));
    typeItBack();
    fireEvent.click(screen.getByTestId("code_saved"));
    expect(await screen.findByTestId("code_fault")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByTestId("code")).toHaveTextContent(CODE);
    fireEvent.click(screen.getByTestId("code_saved"));
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(2));
  });

  it("stands the line the press answered with", async () => {
    show(vi.fn(() => Promise.resolve<string | null>("That didn't go through. Try again.")));
    typeItBack();
    fireEvent.click(screen.getByTestId("code_saved"));
    expect(await screen.findByTestId("code_fault")).toHaveTextContent("That didn't go through. Try again.");
  });

  it("treats a thrown press as one that did not go through", async () => {
    show(vi.fn(() => Promise.reject(new Error("boom"))));
    typeItBack();
    fireEvent.click(screen.getByTestId("code_saved"));
    expect(await screen.findByTestId("code_fault")).toBeInTheDocument();
  });

  // RecoveryCode.md:47 (SettingsBackup.md:13): the browser's back stays on the
  // screen and says why — never swallowed silently.
  it("answers the browser's back with Type the code back to finish and stays", async () => {
    const pushState = vi.spyOn(window.history, "pushState");
    show();
    await waitFor(() => expect(pushState).toHaveBeenCalledOnce());
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(pushState).toHaveBeenCalledTimes(2);
    expect(await screen.findByTestId("code_back_note")).toHaveTextContent("Type the code back to finish");
    expect(screen.getByTestId("code")).toHaveTextContent(CODE);
    pushState.mockRestore();
  });

  it("copies the code itself", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    show();

    fireEvent.click(screen.getByTestId("code_copy"));

    expect(writeText).toHaveBeenCalledWith(CODE);
    // RecoveryCode.md:17: the copy that worked says so under Copy.
    expect(await screen.findByTestId("code_copied")).toHaveTextContent("Code copied");
    // Copying fills the clipboard; pasting it back is what answers.
    expect(screen.getByTestId("code_saved")).toBeDisabled();
  });

  it("names its parts under the Card's node where one is given", () => {
    render(
      <RecoveryCode
        code={CODE}
        explainer="keep it somewhere safe"
        testId="code"
        node={{ path: "recoveryCode.code" }}
        onConfirmed={() => Promise.resolve(null)}
      />,
    );
    expect(screen.getByTestId("recoveryCode.code.value")).toHaveTextContent(CODE);
    expect(screen.getByTestId("recoveryCode.code.explainer")).toHaveTextContent("keep it somewhere safe");
    expect(screen.getByTestId("recoveryCode.code.copy")).toBeInTheDocument();
    expect(screen.getByTestId("recoveryCode.code.confirm")).toBeInTheDocument();
    expect(screen.getByTestId("recoveryCode.code.confirm.label")).toHaveTextContent(
      "Type or paste the code to confirm",
    );
    fireEvent.change(screen.getByTestId("recoveryCode.code.confirm.input"), { target: { value: "Q" } });
    expect(screen.getByTestId("recoveryCode.code.confirm.support")).toHaveTextContent(
      "That doesn't match the code above.",
    );
    expect(screen.getByTestId("recoveryCode.code.done")).toBeDisabled();
  });

  it("says so when the browser refuses the copy", async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(() => Promise.reject(new Error("insecure context"))) },
    });
    show();

    fireEvent.click(screen.getByTestId("code_copy"));

    expect(await screen.findByTestId("code_copied")).toHaveTextContent(
      "This browser would not let the page copy. Select the code and copy it yourself.",
    );
  });
});
