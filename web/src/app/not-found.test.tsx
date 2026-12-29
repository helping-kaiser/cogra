// The page for an address that names nothing
// (design/designs/canonical/screens/PageNotFound.jsx;
// behavior/PageNotFound.md, cited by line).

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, screen, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { forgetAccountFreeze, watchFreeze } from "@/lib/session/account-freeze";
import { createTokenStore } from "@/lib/session/token-store";
import { byNode } from "@/test/data-node";
import { followed } from "@/test/mock-link";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { AccountFrozenGate } from "./account-frozen-gate";
import NotFound from "./not-found";

vi.mock("next/navigation", () => ({ usePathname: () => "/nowhere", useRouter: () => ({ replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock("next/link", () => import("@/test/mock-link"));

const server = startMswServer();

beforeEach(() => followed.splice(0));
afterEach(() => forgetAccountFreeze("acct-1"));

describe("an address that names no page (PageNotFound.md)", () => {
  it(":3 reads This page doesn't exist. under the arrow alone, with no title and no menu", () => {
    renderWithProviders(<NotFound />);
    expect(screen.getByTestId(byNode("pageNotFound.absence.title")).textContent).toBe("This page doesn't exist.");
    const header = screen.getByTestId(byNode("pageNotFound.header"));
    expect(within(header).queryByRole("heading")).toBeNull();
    expect(within(header).queryAllByRole("button")).toEqual([]);
    expect(within(header).getAllByRole("link")).toEqual([screen.getByTestId(byNode("pageNotFound.header.back"))]);
  });

  it(":9 is the answer no: no failure voice and nothing retries", () => {
    renderWithProviders(<NotFound />);
    expect(screen.getByTestId(byNode("pageNotFound.absence"))).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(screen.queryByText("Retry")).toBeNull();
  });

  it(":11 :13 the arrow is named Back to CoGra and opens the app's root", () => {
    renderWithProviders(<NotFound />);
    const back = screen.getByRole("link", { name: "Back to CoGra" });
    expect(back).toHaveAttribute("href", "/");
    fireEvent.click(back);
    expect(followed).toEqual(["/"]);
  });

  it("wears every path the registry gives the screen, and no other under it", () => {
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    const { container } = renderWithProviders(<NotFound />);
    const worn = Array.from(container.querySelectorAll("[data-testid]"), (el) => el.getAttribute("data-testid")!);
    expect(worn.filter((path) => path.startsWith("pageNotFound")).sort()).toEqual(
      Object.keys(registry.screens.PageNotFound!.nodes).sort(),
    );
  });

  // The gate wraps the shell, so a frozen account never reaches the page.
  it("a frozen account meets its frozen screen instead", async () => {
    const store = createTokenStore();
    store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
    watchFreeze().told("acct-1", "HOLD");
    server.use(
      gqlLink.query("AccountDeletion", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "acct-1",
              accountFreeze: "HOLD",
              deletionPath: "BY_LINK",
              accountDeletion: null,
            },
          },
        }),
      ),
    );
    renderWithProviders(
      <AccountDeletionProvider>
        <AccountFrozenGate>
          <NotFound />
        </AccountFrozenGate>
      </AccountDeletionProvider>,
      { store },
    );
    expect(await screen.findByTestId("frozen.line")).toBeVisible();
    expect(screen.queryByTestId(byNode("pageNotFound.absence"))).toBeNull();
  });
});
