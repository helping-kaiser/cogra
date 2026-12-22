import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, screen } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import PrivacyPage, { metadata as privacyMetadata } from "../privacy/page";
import TermsPage, { metadata as termsMetadata } from "../terms/page";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => search }));

const server = startMswServer();

const INVITE = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const CLAUSE = "Clause a1b2c3, sent by the server.";

type Version = { version: number; texts: { language: string; body: string }[] } | null;

/** The API's answer, and which documents were asked for. */
function answers(inForce: Version) {
  const asked: string[] = [];
  server.use(
    gqlLink.query("LegalDocument", ({ variables, query }) => {
      asked.push(variables.kind as string);
      // The announced version is not even asked for (terms-accept.test.tsx has the reader who owes it).
      expect(query).not.toContain("latest");
      return HttpResponse.json({
        data: {
          legalDocument: {
            __typename: "LegalDocument",
            kind: variables.kind,
            inForce: inForce && {
              __typename: "LegalVersion",
              version: inForce.version,
              texts: inForce.texts.map((text) => ({ __typename: "LegalText", ...text })),
            },
          },
        },
      });
    }),
  );
  return asked;
}

const inEnglish = (body: string): Version => ({ version: 1, texts: [{ language: "en", body }] });

beforeEach(() => {
  search = new URLSearchParams();
});

describe.each([
  { page: "terms", kind: "TERMS", title: "CoGra Terms", Page: TermsPage, noun: "the Terms" },
  { page: "privacy", kind: "PRIVACY_POLICY", title: "Privacy Policy", Page: PrivacyPage, noun: "the Privacy Policy" },
] as const)("the $title page", ({ page, kind, title, Page, noun }) => {
  // Terms.md, Privacy.md: header, title, text; no "?", no bottom bar, no Accept.
  it("is the title over the text the server sent, and nothing else", async () => {
    const asked = answers(inEnglish(`## Scope\n\n${CLAUSE}`));
    renderWithProviders(<Page />);
    const text = await screen.findByTestId(`${page}.text`);
    expect(asked).toEqual([kind]);
    expect(text).toHaveTextContent(CLAUSE);
    expect(text).toHaveAttribute("lang", "en");
    expect(screen.getByTestId(`${page}.header.title`)).toHaveTextContent(title);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("keeps the header pinned over the scrolling text, whose words can be selected", async () => {
    answers(inEnglish(CLAUSE));
    renderWithProviders(<Page />);
    const text = await screen.findByTestId(`${page}.text`);
    expect(text).toHaveClass("cg-selectable");
    const band = screen.getByTestId(`${page}.header`).closest(".sticky");
    expect(band).toHaveClass("top-0");
    expect(band).not.toContainElement(text);
  });

  it("says nothing for 200ms, then Loading…, and shows no text of its own", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      gqlLink.query("LegalDocument", async () => {
        await held;
        return HttpResponse.json({ data: null, errors: [{ message: "late" }] });
      }),
    );
    renderWithProviders(<Page />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(await screen.findByRole("status")).toHaveTextContent("Loading…");
    expect(document.body.textContent).toBe(`${title}Loading…`);
    release();
    await screen.findByRole("alert");
  });

  it("a read with no answer says so over Retry, which reads again", async () => {
    server.use(gqlLink.query("LegalDocument", () => HttpResponse.error()));
    renderWithProviders(<Page />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      `Can't reach the server — ${noun} can't load right now.`,
    );
    expect(screen.queryByTestId(`${page}.text`)).toBeNull();
    answers(inEnglish(CLAUSE));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId(`${page}.text`)).toHaveTextContent(CLAUSE);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a document with no version in force, or none in a readable language, is a failed read", async () => {
    answers(null);
    const { unmount } = renderWithProviders(<Page />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    unmount();
    answers({ version: 1, texts: [{ language: "de", body: "Nur deutsch." }] });
    renderWithProviders(<Page />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("Nur deutsch.");
  });

  it("shows English among several languages", async () => {
    answers({
      version: 2,
      texts: [
        { language: "de", body: "Deutscher Text." },
        { language: "en", body: CLAUSE },
      ],
    });
    renderWithProviders(<Page />);
    const text = await screen.findByTestId(`${page}.text`);
    expect(text).toHaveTextContent(CLAUSE);
    expect(text).not.toHaveTextContent("Deutscher");
  });

  describe("the back arrow", () => {
    const back = () => screen.getByTestId(`${page}.header.back`);
    const open = async (query: string) => {
      search = new URLSearchParams(query);
      answers(inEnglish(CLAUSE));
      const { unmount } = renderWithProviders(<Page />);
      await screen.findByTestId(`${page}.text`);
      return unmount;
    };

    it("reads Back to settings from settings", async () => {
      await open("from=settings");
      expect(back()).toHaveAccessibleName("Back to settings");
      expect(back()).toHaveAttribute("href", "/settings");
    });

    it("reads a plain Back to the join form that opened it, keeping that form's own door", async () => {
      const unmount = await open(`from=join&invite=${INVITE}&door=1`);
      expect(back()).toHaveAccessibleName("Back");
      expect(back()).toHaveAttribute("href", `/join/${INVITE}?from=door`);
      unmount();
      await open(`from=join&invite=${INVITE}`);
      expect(back()).toHaveAttribute("href", `/join/${INVITE}`);
    });

    it("reads a plain Back to the root when opened cold, or by a link that names no form", async () => {
      const unmount = await open("");
      expect(back()).toHaveAccessibleName("Back");
      expect(back()).toHaveAttribute("href", "/");
      unmount();
      await open("from=join&invite=//example.org");
      expect(back()).toHaveAttribute("href", "/");
    });
  });

  it("titles its tab", () => {
    expect((page === "terms" ? termsMetadata : privacyMetadata).title).toContain(title);
  });

  // The registry's names for the board (nodes.json), all worn, none invented.
  it("wears the board's registered nodes", async () => {
    answers(inEnglish(CLAUSE));
    renderWithProviders(<Page />);
    await screen.findByTestId(`${page}.text`);
    const board = page === "terms" ? "Terms" : "Privacy";
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design/designs/canonical/nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    const worn = [...document.querySelectorAll(`[data-testid^="${page}."]`)].map((e) => e.getAttribute("data-testid"));
    expect(worn.sort()).toEqual(Object.keys(registry.screens[board]!.nodes).sort());
  });
});

// Privacy.md: a changed Privacy Policy asks nothing, so the account's own read
// is not made for it (an unhandled request fails the test).
it("the Privacy Policy reads the same signed in, with nothing to accept", async () => {
  const asked = answers(inEnglish(CLAUSE));
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  renderWithProviders(<PrivacyPage />, { store });
  expect(await screen.findByTestId("privacy.text")).toHaveTextContent(CLAUSE);
  expect(asked).toEqual(["PRIVACY_POLICY"]);
  expect(screen.queryByRole("button")).toBeNull();
});

// jakob 2026-12-22: the text is the API's, never the client's.
it("no source file of the pages carries a legal text, the seeded placeholder's or the board's", () => {
  const root = join(process.cwd(), "src");
  const sources = ["app/legal", "app/terms", "app/privacy", "lib/legal"].flatMap((folder) =>
    readdirSync(join(root, folder))
      .filter((name) => !name.includes(".test."))
      .map((name) => readFileSync(join(root, folder, name), "utf8")),
  );
  expect(sources.length).toBeGreaterThanOrEqual(5);
  for (const source of sources) expect(source).not.toMatch(/placeholder/i);
});
