// THE SHEET CLOSES AS THE SWITCH'S WRITE FAILS. ShowSensitiveConfirm.md has the
// failure read on feed.snackbar whatever the sheet does, and a line inside a
// closed sheet is read by nobody. Each case holds one order of the two events;
// `veil-gate.test.tsx` holds the plain one, a sheet closed after the line stands.

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { setAccountFilterLevel } from "@/lib/settings/sensitive-content";
import { BodyRegion, sensitiveSignature } from "@/lib/ui/post-media";
import { byNode } from "@/test/data-node";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { forgetReveals } from "./reveal";
import { VeilGate } from "./veil-gate";

const server = startMswServer();

const SIGNATURE = sensitiveSignature({ attachmentsStatus: "SENSITIVE", moderationStatus: "SENSITIVE" });

beforeEach(() => {
  forgetReveals();
  setAccountFilterLevel(null);
});

/** A veiled comment in an open sheet, `Always show` pressed on it. */
function alwaysShowInSheet(): HTMLDialogElement {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
  renderWithProviders(
    <VeilGate>
      <dialog open data-testid="sheet">
        <BodyRegion veiled testId="row" nodeId="comment-1" signature={SIGNATURE}>
          <p>a comment</p>
        </BodyRegion>
      </dialog>
    </VeilGate>,
    { store },
  );
  fireEvent.click(screen.getByTestId("row-veil-reveal"));
  fireEvent.click(screen.getByTestId(byNode("feed.dialog.always")));
  return screen.getByTestId("sheet") as HTMLDialogElement;
}

const snackbar = () => screen.queryByTestId(byNode("feed.snackbar"));

describe("a failed switch write and the sheet its veil stands in", () => {
  it("moves the line to the page when the sheet closes the moment the line appears", async () => {
    server.use(gqlLink.mutation("SetPreferences", () => HttpResponse.error()));
    const sheet = alwaysShowInSheet();
    // An observer is told in the microtask after the commit that drew the line:
    // the earliest a page can hear of it, ahead of any later task.
    let closed = false;
    const observer = new MutationObserver(() => {
      if (closed || !sheet.contains(snackbar())) return;
      closed = true;
      sheet.dispatchEvent(new Event("close"));
    });
    observer.observe(sheet, { childList: true, subtree: true });

    await waitFor(() => expect(closed).toBe(true));
    observer.disconnect();
    await waitFor(() => expect(sheet).not.toContainElement(snackbar()));
    expect(snackbar()).toBeInTheDocument();
  });

  it("says the line on the page when the sheet closed before the answer came", async () => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      gqlLink.mutation("SetPreferences", async () => {
        await held;
        return HttpResponse.error();
      }),
    );
    const sheet = alwaysShowInSheet();
    sheet.close();
    answer();

    await waitFor(() => expect(snackbar()).toBeInTheDocument());
    await waitFor(() => expect(sheet).not.toContainElement(snackbar()));
  });
});
