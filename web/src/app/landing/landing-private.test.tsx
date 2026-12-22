// THE LANDING'S PROMISE (Landing.md:35; the Privacy Policy's): it loads
// nothing from another host, and it counts, tags or reports nothing about its
// visitors. Held on the whole page as a signed-out visitor gets it: the root
// layout's own head and providers round the route's own page.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { ApolloClient, InMemoryCache } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { act, render, screen } from "@testing-library/react";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RootLayout, { metadata } from "../layout";
import RootPage from "../page";

vi.mock("next/font/google", () => ({ Figtree: () => ({ variable: "font-figtree" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
// The Next integration streams through Next's own server; the client under it
// is the app's, built by the same guard over the same link.
vi.mock("@/lib/apollo-wrapper", async () => {
  const { createGuardedClient } = await import("@/lib/session/browser-guard");
  const { tokenStore } = await import("@/lib/session/token-store");
  const client = createGuardedClient(
    tokenStore,
    "/graphql",
    (link) => new ApolloClient({ cache: new InMemoryCache(), link }),
  );
  return {
    ApolloWrapper: ({ children }: { children: ReactNode }) => (
      <ApolloProvider client={client}>{children}</ApolloProvider>
    ),
  };
});

/** Every attribute that names something to load or to go to. */
const ADDRESSES = ["src", "srcset", "href", "xlink:href", "poster", "action", "formaction", "data", "ping", "background"];

/** What an element tree points at outside this origin: any address that is not a path or a fragment. */
function elsewhere(root: ParentNode): string[] {
  const found: string[] = [];
  for (const element of root.querySelectorAll("*")) {
    for (const name of ADDRESSES) {
      const value = element.getAttribute(name);
      if (value !== null && !/^(?:\/(?!\/)|#)/.test(value)) found.push(`${element.tagName} ${name}=${value}`);
    }
    for (const { name, value } of element.attributes) {
      for (const [, target] of value.matchAll(/url\(\s*["']?([^)"']*)/g)) {
        if (!/^(?:\/(?!\/)|#)/.test(target!)) found.push(`${element.tagName} ${name}=url(${target})`);
      }
    }
  }
  return found;
}

/** The layout's document, taken apart: jsdom keeps its own `<html>`. */
function documentParts(tree: ReactElement<{ children: ReactNode }>): { head: ReactElement<{ children: ReactNode }>; body: ReactNode } {
  const children = ([] as ReactNode[]).concat(tree.props.children);
  const part = (type: string) =>
    children.find((child) => isValidElement(child) && child.type === type) as ReactElement<{ children: ReactNode }>;
  return { head: part("head"), body: part("body").props.children };
}

const sent = vi.fn();
beforeEach(() => {
  const never = (kind: string) =>
    vi.fn((target: unknown) => {
      sent(kind, String(target));
      return new Promise<never>(() => {});
    });
  sent.mockClear();
  vi.stubGlobal("fetch", never("fetch"));
  vi.spyOn(XMLHttpRequest.prototype, "open").mockImplementation((_method: string, url: string | URL) => sent("xhr", String(url)));
  vi.stubGlobal(
    "WebSocket",
    class {
      constructor(url: string) {
        sent("socket", url);
      }
    },
  );
  vi.stubGlobal(
    "EventSource",
    class {
      constructor(url: string) {
        sent("events", url);
      }
    },
  );
  Object.defineProperty(navigator, "sendBeacon", {
    configurable: true,
    value: (url: string) => {
      sent("beacon", url);
      return true;
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (navigator as unknown as Record<string, unknown>).sendBeacon;
});

async function openLanding() {
  const parts = documentParts(RootLayout({ children: await RootPage() }) as ReactElement<{ children: ReactNode }>);
  const { container } = render(<>{parts.body}</>);
  expect(screen.getByTestId("landing.signInDoor")).toBeInTheDocument();
  return { container, head: parts.head };
}

describe("the landing keeps its visitors to itself", () => {
  it("points at nothing outside this origin, page and head", async () => {
    const { container, head } = await openLanding();
    expect(container.querySelectorAll("[href]").length).toBeGreaterThan(4);
    expect(elsewhere(container)).toEqual([]);
    const drawnHead = document.createElement("div");
    drawnHead.innerHTML = renderToStaticMarkup(<>{head.props.children}</>);
    expect(elsewhere(drawnHead)).toEqual([]);
    expect(drawnHead.innerHTML).not.toMatch(/https?:|\/\//);
  });

  it("carries no script, frame, picture or stylesheet of its own", async () => {
    const { container } = await openLanding();
    expect(container.querySelector("script, iframe, img, picture, video, audio, object, embed, link, style")).toBeNull();
  });

  it("sends nothing while it stands, and leaves nothing on the visitor's device to know them by", async () => {
    const cookies = document.cookie;
    await openLanding();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(sent).not.toHaveBeenCalled();
    expect(document.cookie).toBe(cookies);
    expect(Object.keys(window.localStorage)).toEqual([]);
    expect(Object.keys(window.sessionStorage)).toEqual([]);
  });

  it("names no other host in the head's metadata", () => {
    expect(JSON.stringify(metadata)).not.toMatch(/https?:|\/\//);
  });

  it("imports no stylesheet, font or picture from another host in any stylesheet", () => {
    const src = join(process.cwd(), "src");
    const sheets = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".css"));
    expect(sheets.length).toBeGreaterThanOrEqual(4);
    for (const sheet of sheets) {
      const rules = readFileSync(join(src, sheet), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(rules, sheet).not.toMatch(/url\(|https?:/);
    }
  });

  it("would notice an address on another host", () => {
    const page = document.createElement("div");
    page.innerHTML =
      '<img src="https://count.example/p.gif"><a href="//cdn.example/x">x</a><p style="background:url(https://f.example/a)"></p><a href="/login">in</a><svg><path mask="url(#m)"/></svg>';
    expect(elsewhere(page)).toHaveLength(3);
  });
});
