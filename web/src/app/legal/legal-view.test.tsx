import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useRef, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { addressesOf, expectNoLegalDoors, theLegalDoors } from "@/test/legal-doors";
import { followed } from "@/test/mock-link";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import PrivacyPage, { metadata as privacyMetadata } from "../privacy/page";
import TermsPage, { metadata as termsMetadata } from "../terms/page";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => search, useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("next/link", () => import("@/test/mock-link"));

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

const NOT_THROUGH = "That didn't go through. Try again.";
const inBoth = (english: string, german: string, version = 1): Version => ({
  version,
  texts: [
    { language: "de", body: german },
    { language: "en", body: english },
  ],
});
/** Every registered name on screen under one page. */
const worn = (page: string) => [...document.querySelectorAll(`[data-testid^="${page}."]`)].map((e) => e.getAttribute("data-testid")!);

beforeEach(() => {
  search = new URLSearchParams();
  followed.length = 0;
});
afterEach(historyUnknown);

/** The app's scroller, the shell's middle: it stays while the page in it leaves and comes back. */
function Shell({ children }: { children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [here, setHere] = useState(true);
  return (
    <ScrollHostProvider value={host}>
      <div ref={host} data-testid="scroller">
        {here && children}
      </div>
      <button type="button" data-testid="another page" onClick={() => setHere(!here)} />
    </ScrollHostProvider>
  );
}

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
    // Contents alone: no "?", no Accept, and no other language to bring.
    expect(screen.getAllByRole("button").map((e) => e.dataset.testid)).toEqual([`${page}.text.contents.row`]);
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
    expect(screen.getByRole("status")).toBe(screen.getByTestId(`${page}.loading`));
    expect(document.body.textContent).toBe(`${title}Loading…ImprintPrivacy PolicyTerms`);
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

  // Terms.md, Privacy.md (M7): the server answered, so nothing says it could not be reached.
  it.each([
    ["an error in the answer", gqlLink.query("LegalDocument", () => HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "INTERNAL" } }] }))],
    ["the rate limit", gqlLink.query("LegalDocument", () => HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "RATE_LIMITED" } }] }))],
    ["a server error without GraphQL", gqlLink.query("LegalDocument", () => new HttpResponse<null>(null, { status: 502 }))],
  ])("%s reads That didn't go through over Retry, at the opening and at a press of it", async (_, answer) => {
    server.use(answer);
    renderWithProviders(<Page />);
    expect(await screen.findByRole("alert")).toHaveTextContent(NOT_THROUGH);
    expect(within(screen.getByTestId(`${page}.fault`)).getByTestId(`${page}.fault.retry`)).toHaveTextContent("Retry");
    expect(screen.getByTestId(`${page}.header.back`)).toBeInTheDocument();

    server.use(gqlLink.query("LegalDocument", () => HttpResponse.error()));
    fireEvent.click(screen.getByTestId(`${page}.fault.retry`));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(`Can't reach the server — ${noun}`));
    server.use(answer);
    fireEvent.click(screen.getByTestId(`${page}.fault.retry`));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(NOT_THROUGH));
  });

  // Terms.md:85, Privacy.md:87
  it("the fault stands until Retry's read is late, Loading… then until the answer, one read a press", async () => {
    server.use(gqlLink.query("LegalDocument", () => HttpResponse.error()));
    renderWithProviders(<Page />);
    await screen.findByTestId(`${page}.fault`);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let reads = 0;
    server.use(
      gqlLink.query("LegalDocument", async () => {
        reads += 1;
        await held;
        return HttpResponse.error();
      }),
    );
    fireEvent.click(screen.getByTestId(`${page}.fault.retry`));
    fireEvent.click(screen.getByTestId(`${page}.fault.retry`));
    expect(screen.getByTestId(`${page}.fault`)).toBeInTheDocument();
    expect(screen.queryByTestId(`${page}.loading`)).toBeNull();
    expect(await screen.findByTestId(`${page}.loading`)).toHaveTextContent(/^Loading…$/);
    expect(screen.queryByTestId(`${page}.fault`)).toBeNull();
    expect(reads).toBe(1);
    release();
    // The next press reads again, so this one was answered.
    fireEvent.click(await screen.findByTestId(`${page}.fault.retry`));
    await waitFor(() => expect(reads).toBe(2));
  });

  it("a document with no version in force, or none in English, is a failed read the server answered", async () => {
    answers(null);
    const { unmount } = renderWithProviders(<Page />);
    expect(await screen.findByRole("alert")).toHaveTextContent(NOT_THROUGH);
    unmount();
    answers({ version: 1, texts: [{ language: "de", body: "Nur deutsch." }] });
    renderWithProviders(<Page />);
    expect(await screen.findByRole("alert")).toHaveTextContent(NOT_THROUGH);
    expect(document.body).not.toHaveTextContent("Nur deutsch.");
  });

  it("opens in English, one quiet line at its top bringing the German text and back", async () => {
    answers(inBoth(`## 1. Scope\n\n${CLAUSE}`, "## 1. Geltung\n\nDeutscher Text."));
    renderWithProviders(<Page />);
    const text = await screen.findByTestId(`${page}.text`);
    const line = screen.getByTestId(`${page}.text.language`);
    expect(text.firstElementChild).toBe(line);
    expect(line).toHaveTextContent(/^Deutsch$/);
    expect(line).toHaveAttribute("lang", "de");
    expect(text).toHaveTextContent(CLAUSE);
    expect(text).not.toHaveTextContent("Deutscher Text.");
    expect(screen.getByTestId(`${page}.text.contents.row`)).toHaveTextContent(/^Contents$/);

    fireEvent.click(line);
    expect(text).toHaveAttribute("lang", "de");
    expect(text).toHaveTextContent("Deutscher Text.");
    expect(text).not.toHaveTextContent(CLAUSE);
    expect(line).toHaveTextContent(/^English$/);
    expect(line).toHaveAttribute("lang", "en");
    expect(screen.getByTestId(`${page}.text.contents.row`)).toHaveTextContent(/^Inhalt$/);
    expect(screen.getByTestId(`${page}.header.title`)).toHaveTextContent(title);
    expect(screen.getByTestId(`${page}.header.back`)).toHaveAccessibleName("Back");

    fireEvent.click(line);
    expect(text).toHaveTextContent(CLAUSE);
  });

  it("offers no other language where the version is published in one", async () => {
    answers(inEnglish(CLAUSE));
    renderWithProviders(<Page />);
    await screen.findByTestId(`${page}.text`);
    expect(screen.queryByTestId(`${page}.text.language`)).toBeNull();
  });

  const openScrolled = () => {
    renderWithProviders(
      <Shell>
        <Page />
      </Shell>,
    );
    return screen.getByTestId("scroller");
  };

  // Terms.md, Privacy.md (M5): the heading at the top of the text's place, the
  // list still open, and nothing for the system's Back to undo.
  it("a jump moves the page to its section and leaves the history alone", async () => {
    answers(inEnglish("## 1. One\n\nText.\n\n## 2. Two\n\nText."));
    const scroller = openScrolled();
    fireEvent.click(await screen.findByTestId(`${page}.text.contents.row`));
    const [, second] = screen.getAllByTestId(`${page}.text.heading`);
    const band = screen.getByTestId(`${page}.header`).closest(".sticky")!;
    vi.spyOn(band, "getBoundingClientRect").mockReturnValue({ bottom: 48 } as DOMRect);
    vi.spyOn(second!, "getBoundingClientRect").mockReturnValue({ top: 900 } as DOMRect);
    scroller.scrollTop = 100;
    const before = { length: window.history.length, href: window.location.href };
    fireEvent.click(screen.getAllByTestId(`${page}.text.contents.list.jump`)[1]!);
    // 900 down the screen to 8 under the 48 of the header.
    expect(scroller.scrollTop).toBe(100 + 900 - 48 - 8);
    expect(second).toHaveFocus();
    expect(screen.getByTestId(`${page}.text.contents.list`)).toBeInTheDocument();
    expect({ length: window.history.length, href: window.location.href }).toEqual(before);
    expect(followed).toEqual([]);
  });

  describe("left for another page", () => {
    const LEFT = `/${page}?from=settings`;
    const both = inBoth("## 1. One\n\nText.", "## 1. Eins\n\nText.");
    const crossing = () => fireEvent.click(screen.getByTestId("another page"));
    /** Reads down the German text with the Contents row open, and leaves it at history entry 1. */
    const leave = async () => {
      answers(both);
      historyHolds("/settings", LEFT);
      const scroller = openScrolled();
      fireEvent.click(await screen.findByTestId(`${page}.text.language`));
      fireEvent.click(screen.getByTestId(`${page}.text.contents.row`));
      scroller.scrollTop = 640;
      crossing();
      expect(screen.queryByTestId(`${page}.text`)).toBeNull();
      scroller.scrollTop = 0;
      return scroller;
    };

    it("stands again where the reader left it: the place, the language, the open row", async () => {
      const scroller = await leave();
      crossing();
      expect(await screen.findByTestId(`${page}.text`)).toHaveAttribute("lang", "de");
      expect(scroller.scrollTop).toBe(640);
      expect(screen.getByTestId(`${page}.text.contents.list`)).toBeInTheDocument();
    });

    it.each([
      ["opened anew", () => void historyHolds("/settings", LEFT, "/settings", LEFT)],
      ["in a browser that cannot say", historyUnknown],
      ["over another version", () => void answers({ ...both!, version: 2 })],
    ])("starts at its top %s", async (_, arrange) => {
      const scroller = await leave();
      arrange();
      crossing();
      expect(await screen.findByTestId(`${page}.text`)).toHaveAttribute("lang", "en");
      expect(scroller.scrollTop).toBe(0);
      expect(screen.queryByTestId(`${page}.text.contents.list`)).toBeNull();
    });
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

    // M6; "its back arrow returns to the text where the reader left it".
    describe("from the other legal page", () => {
      const other = page === "terms" ? "privacy" : "terms";
      const query = `from=${other}&opener=${encodeURIComponent(`from=join&invite=${INVITE}`)}`;

      it("reads a plain Back and goes back to it, the page beneath", async () => {
        const wentBack = vi.spyOn(window.history, "back").mockImplementation(() => {});
        historyHolds(`/join/${INVITE}`, `/${other}?from=join&invite=${INVITE}`, `/${page}?${query}`);
        await open(query);
        expect(back()).toHaveAccessibleName("Back");
        fireEvent.click(back());
        expect(wentBack).toHaveBeenCalledTimes(1);
        expect(followed).toEqual([]);
        wentBack.mockRestore();
      });

      it("opens it with its own origin where it is not beneath", async () => {
        const wentBack = vi.spyOn(window.history, "back").mockImplementation(() => {});
        historyHolds("/explore", `/${page}?${query}`);
        await open(query);
        fireEvent.click(back());
        expect(wentBack).not.toHaveBeenCalled();
        expect(followed.map((to) => to.replace(window.location.origin, ""))).toEqual([
          `/${other}?from=join&invite=${INVITE}`,
        ]);
        wentBack.mockRestore();
      });
    });

    // Terms.md:65, Privacy.md, M9: the foot line of a signed-out screen names
    // nothing in the address, so the browser says what is beneath.
    describe("from a page that named nothing", () => {
      let wentBack: ReturnType<typeof vi.spyOn>;
      beforeEach(() => {
        wentBack = vi.spyOn(window.history, "back").mockImplementation(() => {});
      });
      afterEach(() => wentBack.mockRestore());

      it("reads a plain Back and goes back to the page beneath", async () => {
        historyHolds("/feed", "/login", `/${page}`);
        await open("");
        expect(back()).toHaveAccessibleName("Back");
        fireEvent.click(back());
        expect(wentBack).toHaveBeenCalledTimes(1);
        expect(followed).toEqual([]);
      });

      it.each([
        ["nothing is beneath", [`/${page}`]],
        ["the browser withholds what is beneath", [null, `/${page}`]],
        ["the page beneath was opened from this one", [`/privacy?from=${page}`, `/${page}`]],
      ])("opens the root when %s", async (_, entries) => {
        historyHolds(...entries);
        await open("");
        fireEvent.click(back());
        expect(wentBack).not.toHaveBeenCalled();
        expect(followed.map((to) => to.replace(window.location.origin, ""))).toEqual(["/"]);
      });
    });
  });

  // Terms.md:61-:71, Privacy.md:65-:75.
  describe("the three doors", () => {
    const open = async (query = "", store = createTokenStore()) => {
      search = new URLSearchParams(query);
      answers(inEnglish(CLAUSE));
      const scroller = document.createElement("div");
      renderWithProviders(
        <ScrollHostProvider value={{ current: scroller }}>
          <Page />
        </ScrollHostProvider>,
        { store },
      );
      await screen.findByTestId(`${page}.text`);
      return scroller;
    };

    it("stand under the text, each other page opened from this one", async () => {
      await open();
      const doors = theLegalDoors(`${page}.legal`);
      const other = page === "terms" ? "privacy" : "terms";
      const addresses = addressesOf(doors);
      expect(addresses[0]).toBe(`/imprint?from=${page}`);
      expect(addresses).toContain(`/${other}?from=${page}`);
      const line = screen.getByTestId(`${page}.legal`);
      expect(screen.getByTestId(`${page}.text`).nextElementSibling).toBe(line);
    });

    it("carry the join form along, whichever page is opened from here", async () => {
      await open(`from=join&invite=${INVITE}`);
      expect(addressesOf(theLegalDoors(`${page}.legal`))[0]).toBe(
        `/imprint?from=${page}&opener=${encodeURIComponent(`from=join&invite=${INVITE}`)}`,
      );
    });

    it("the page's own door is marked, takes it to its top and opens nothing", async () => {
      const scroller = await open();
      scroller.scrollTop = 500;
      const own = screen.getByTestId(`${page}.legal.${page}`);
      expect(own).toHaveAttribute("aria-current", "page");
      expect(document.querySelectorAll("[aria-current]")).toHaveLength(1);
      fireEvent.click(own);
      expect(scroller.scrollTop).toBe(0);
      expect(followed).toEqual([]);
    });

    it("none stand for a signed-in reader", async () => {
      const store = createTokenStore();
      store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
      server.use(
        gqlLink.query("TermsForAccount", () =>
          HttpResponse.json({
            data: {
              legalDocument: {
                __typename: "LegalDocument",
                kind: "TERMS",
                inForce: { __typename: "LegalVersion", version: 1, texts: [{ __typename: "LegalText", language: "en", body: CLAUSE }] },
              },
              me: { __typename: "User", id: "acct-1", termsToAccept: null },
            },
          }),
        ),
      );
      await open("", store);
      expectNoLegalDoors();
    });
  });

  it("titles its tab", () => {
    expect((page === "terms" ? termsMetadata : privacyMetadata).title).toContain(title);
  });

  // The registry's names for the board (nodes.json), all worn in one state or
  // another, none invented.
  it("wears the board's registered nodes", async () => {
    const names = new Set<string>();
    const look = () => worn(page).forEach((name) => names.add(name));
    server.use(
      gqlLink.query("LegalDocument", async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
        return HttpResponse.error();
      }),
    );
    renderWithProviders(<Page />);
    await screen.findByTestId(`${page}.loading`);
    look();
    await screen.findByTestId(`${page}.fault`);
    look();
    answers(
      inBoth(
        `Version.\n\n> Box.\n\n## 1. One\n\nText.\n\n### A\n\n- item${page === "privacy" ? "\n\n| A | B |\n| - | - |\n| a | b |" : ""}`,
        "Text.",
      ),
    );
    fireEvent.click(screen.getByTestId(`${page}.fault.retry`));
    fireEvent.click(await screen.findByTestId(`${page}.text.contents.row`));
    look();
    const board = page === "terms" ? "Terms" : "Privacy";
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design/designs/canonical/nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    expect([...names].sort()).toEqual(Object.keys(registry.screens[board]!.nodes).sort());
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
  expect(screen.queryByText("Accept")).toBeNull();
});

// jakob 2026-12-22: the text is the API's, never the client's.
it("no source file of the pages carries a legal text, the seeded placeholder's or the board's", () => {
  const root = join(process.cwd(), "src");
  const sources = ["app/legal", "app/terms", "app/privacy", "app/imprint", "lib/legal"].flatMap((folder) =>
    readdirSync(join(root, folder))
      .filter((name) => !name.includes(".test."))
      .map((name) => readFileSync(join(root, folder, name), "utf8")),
  );
  expect(sources.length).toBeGreaterThanOrEqual(5);
  for (const source of sources) expect(source).not.toMatch(/placeholder/i);
});
