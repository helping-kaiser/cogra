// The Imprint page (design/designs/canonical/screens/Imprint.jsx;
// behavior/Imprint.md, cited by line).

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { expectNoLegalDoors, theLegalDoors } from "@/test/legal-doors";
import { followed } from "@/test/mock-link";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import ImprintPage, { metadata } from "./page";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => search, useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("next/link", () => import("@/test/mock-link"));

const server = startMswServer();

const GERMAN = "## Anbieter\n\nZeile eins.\n\nZeile zwei.\n\n## Kontakt\n\n<post@example.org>";
const ENGLISH = "## Provider\n\nLine one.\n\n## Contact\n\n[Outside](https://example.org/)";

/** The API's answer, English first: its order is no promise. */
function answers(texts: { language: string; body: string }[] | null) {
  const asked: unknown[] = [];
  server.use(
    gqlLink.query("LegalDocument", ({ variables }) => {
      asked.push(variables.kind);
      return HttpResponse.json({
        data: {
          legalDocument: {
            __typename: "LegalDocument",
            kind: variables.kind,
            inForce: texts && {
              __typename: "LegalVersion",
              version: 1,
              texts: texts.map((text) => ({ __typename: "LegalText", ...text })),
            },
          },
        },
      });
    }),
  );
  return asked;
}
const BOTH = [
  { language: "en", body: ENGLISH },
  { language: "de", body: GERMAN },
];

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
  return store;
}

const keysOf = (path: string) => screen.getAllByTestId(path).map((element) => element.getAttribute("data-testid-key"));

beforeEach(() => {
  window.localStorage.clear();
  search = new URLSearchParams();
  followed.length = 0;
});
afterEach(historyUnknown);

describe("Imprint", () => {
  it(":3, :7 stands the German text over the English one, whichever came first, each in its language", async () => {
    const asked = answers(BOTH);
    renderWithProviders(<ImprintPage />);
    const text = await screen.findByTestId("imprint.text");
    expect(asked).toEqual(["IMPRINT"]);
    expect(screen.getByTestId("imprint.header.title")).toHaveTextContent(/^Impressum$/);
    const halves = [...text.children] as HTMLElement[];
    expect(halves.map((half) => half.lang)).toEqual(["de", "en"]);
    expect(halves[0]).toHaveTextContent("Zeile eins.");
    expect(halves[1]).toHaveTextContent("Line one.");
  });

  it("counts its headings and paragraphs through the whole text, one id to a heading", async () => {
    answers([
      { language: "de", body: "## CoGra\n\nEins.\n\nZwei." },
      { language: "en", body: "## CoGra\n\nOne." },
    ]);
    renderWithProviders(<ImprintPage />);
    await screen.findByTestId("imprint.text");
    expect(keysOf("imprint.text.heading")).toEqual(["1", "2"]);
    expect(keysOf("imprint.text.paragraph")).toEqual(["1", "2", "3"]);
    const ids = screen.getAllByTestId("imprint.text.heading").map((heading) => heading.id);
    expect(new Set(ids).size).toBe(2);
  });

  it(":43 a bare mail address opens the reader's mail, in either language", async () => {
    answers([
      { language: "de", body: "## Kontakt\n\nE-Mail: post@example.org" },
      { language: "en", body: "## Contact\n\nE-mail: post@example.org" },
    ]);
    renderWithProviders(<ImprintPage />);
    const text = await screen.findByTestId("imprint.text");
    for (const half of text.children) {
      const link = within(half as HTMLElement).getByRole("link", { name: "post@example.org" });
      expect(link).toHaveAttribute("href", "mailto:post@example.org");
      expect(link).not.toHaveAttribute("target");
    }
  });

  it(":11 carries no language line, no Contents and no Accept", async () => {
    answers(BOTH);
    renderWithProviders(<ImprintPage />, { store: signedIn() });
    await screen.findByTestId("imprint.text");
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("shows the one language there is, and a document with none in force is a read the server answered", async () => {
    answers([{ language: "de", body: GERMAN }]);
    const { unmount } = renderWithProviders(<ImprintPage />);
    expect((await screen.findByTestId("imprint.text")).children).toHaveLength(1);
    unmount();
    for (const none of [null, []]) {
      answers(none);
      const view = renderWithProviders(<ImprintPage />);
      expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through. Try again.");
      expect(screen.getByTestId("imprint.fault.retry")).toBeInTheDocument();
      view.unmount();
    }
  });

  it(":35-:39 a read with no answer says so over Retry, which stays until the text comes", async () => {
    server.use(gqlLink.query("LegalDocument", () => HttpResponse.error()));
    renderWithProviders(<ImprintPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Can't reach the server — the Imprint can't load right now.",
    );
    answers(BOTH);
    fireEvent.click(screen.getByTestId("imprint.fault.retry"));
    expect(await screen.findByTestId("imprint.text")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it(":49 an error the server answered reads the not-through line", async () => {
    server.use(
      gqlLink.query("LegalDocument", () =>
        HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "INTERNAL" } }] }),
      ),
    );
    renderWithProviders(<ImprintPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through. Try again.");
  });

  it(":41, :43 a mail address opens the mail, an outside page opens outside", async () => {
    answers(BOTH);
    renderWithProviders(<ImprintPage />);
    expect(await screen.findByRole("link", { name: "post@example.org" })).toHaveAttribute(
      "href",
      "mailto:post@example.org",
    );
    expect(screen.getByRole("link", { name: "Outside" })).toHaveAttribute("target", "_blank");
  });

  it(":17 the back arrow reads Back to settings from settings", async () => {
    search = new URLSearchParams("from=settings");
    answers(BOTH);
    renderWithProviders(<ImprintPage />, { store: signedIn() });
    const back = screen.getByTestId("imprint.header.back");
    expect(back).toHaveAccessibleName("Back to settings");
    expect(back).toHaveAttribute("href", "/settings");
    await screen.findByTestId("imprint.text");
  });

  it(":27 no doors stand for a signed-in reader", async () => {
    answers(BOTH);
    renderWithProviders(<ImprintPage />, { store: signedIn() });
    await screen.findByTestId("imprint.text");
    expect(screen.queryByTestId("imprint.legal")).toBeNull();
    expectNoLegalDoors();
  });

  it("stands again where the reader left it", async () => {
    answers(BOTH);
    historyHolds("/login", "/imprint");
    const first = renderWithProviders(<ImprintPage />);
    await screen.findByTestId("imprint.text");
    const scrolled = vi.spyOn(window, "scrollY", "get").mockReturnValue(420);
    first.unmount();
    scrolled.mockRestore();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    renderWithProviders(<ImprintPage />);
    await screen.findByTestId("imprint.text");
    expect(scrollTo).toHaveBeenCalledWith(0, 420);
    scrollTo.mockRestore();
  });

  it("titles its tab", () => {
    expect(metadata.title).toContain("Impressum");
  });

  it("wears the board's registered nodes, all of them and none besides", async () => {
    const names = new Set<string>();
    const look = () =>
      document
        .querySelectorAll('[data-testid^="imprint."]')
        .forEach((element) => names.add(element.getAttribute("data-testid")!));
    server.use(
      gqlLink.query("LegalDocument", async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
        return HttpResponse.error();
      }),
    );
    renderWithProviders(<ImprintPage />);
    await screen.findByTestId("imprint.loading");
    // :25 under the wait, the fault and the text alike.
    theLegalDoors("imprint.legal");
    look();
    await screen.findByTestId("imprint.fault");
    theLegalDoors("imprint.legal");
    look();
    answers(BOTH);
    fireEvent.click(screen.getByTestId("imprint.fault.retry"));
    await waitFor(() => expect(screen.getByTestId("imprint.text")).toBeInTheDocument());
    theLegalDoors("imprint.legal");
    look();
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design/designs/canonical/nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    expect([...names].sort()).toEqual(Object.keys(registry.screens.Imprint!.nodes).sort());
  });
});
