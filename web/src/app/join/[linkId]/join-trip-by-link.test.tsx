// THE JOIN FORM'S TRIP BY ORDINARY LINKS, in a browser without the Navigation
// API (Join.md; About.md, Terms.md, Privacy.md): no event tells such a move, so
// it is walked under the app's own root layout, which hears it. How the trip is
// judged where the browser tells every move is `join-trip-ends.test.tsx`'s.

import { ApolloClient, InMemoryCache } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { fireEvent, render, screen } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RootLayout from "@/app/layout";
import { tokenStore } from "@/lib/session/token-store";
import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { gqlLink, startMswServer } from "@/test/msw";
import { forgetTyped, JoinView } from "./join-view";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() } }));
vi.mock("next/font/google", () => ({ Figtree: () => ({ variable: "font-figtree" }) }));
vi.mock("next/link", () => import("@/test/mock-link"));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
// The Next integration streams through Next's own server; the client under it
// is the app's, built by the same guard over the same link.
vi.mock("@/lib/apollo-wrapper", async () => {
  const { createGuardedClient } = await import("@/lib/session/browser-guard");
  const store = await import("@/lib/session/token-store");
  const client = createGuardedClient(
    store.tokenStore,
    "http://localhost/graphql",
    (link) => new ApolloClient({ cache: new InMemoryCache(), link }),
  );
  return {
    ApolloWrapper: ({ children }: { children: ReactNode }) => (
      <ApolloProvider client={client}>{children}</ApolloProvider>
    ),
  };
});

const server = startMswServer();

const ID = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const OTHER_ID = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8f";
const FORM = `/join/${ID}`;
const FROM_FORM = `from=join&invite=${ID}`;
const TERMS = `/terms?${FROM_FORM}`;
const ABOUT = `/about?${FROM_FORM}`;
const POLICY_FROM_TERMS = `/privacy?from=terms&opener=${encodeURIComponent(FROM_FORM)}`;

const TYPED = {
  password: "correct horse battery",
  confirm: "correct horse battery",
  "birthDate.day": "07",
  "birthDate.month": "11",
  "birthDate.year": "1996",
};
const field = (name: string) => screen.getByTestId(`join.${name}.input`) as HTMLInputElement;

/** How much of what only the trip carries the form holds, told without its values. */
function carried(): "all" | "some" | "none" {
  const held = Object.entries(TYPED).map(([name, value]) => [field(name).value, value]);
  if (held.every(([now]) => now === "")) return "none";
  return held.every(([now, value]) => now === value) ? "all" : "some";
}

/** What the root layout puts in the body; jsdom keeps its own `<html>`. */
function underLayout(page: ReactNode): ReactNode {
  const { children } = (RootLayout({ children: page }) as ReactElement<{ children: ReactNode }>).props;
  const body = ([] as ReactNode[]).concat(children).find((child) => isValidElement(child) && child.type === "body");
  return (body as ReactElement<{ children: ReactNode }>).props.children;
}

const pageNow = () =>
  underLayout(window.location.pathname === FORM ? <JoinView key="form" linkId={ID} /> : <p key="other">Another page</p>);

/** Opens the app at the form, fills it, and presses the door of the page the trip begins with. */
async function leaveBy(door: string) {
  window.history.replaceState(null, "", FORM);
  const { rerender } = render(<>{pageNow()}</>);
  await screen.findByTestId("join.password.input");
  Object.entries(TYPED).forEach(([name, value]) => fireEvent.change(field(name), { target: { value } }));
  fireEvent.click(screen.getByTestId(door));
  /** Follows ordinary links to each address in turn: the address is written, then the page stands. */
  return (...addresses: readonly string[]) =>
    addresses.forEach((address) => {
      window.history.pushState(null, "", address);
      rerender(<>{pageNow()}</>);
    });
}

beforeEach(() => {
  historyUnknown();
  tokenStore.clear();
  forgetTyped();
  server.use(
    gqlLink.query("InviteLinkCheck", () =>
      HttpResponse.json({
        data: {
          inviteLinkCheck: {
            __typename: "InviteLinkCheck",
            usable: true,
            inviterHandle: "grace",
            inviter: null,
            expiresAt: "2026-08-08T00:00:00Z",
          },
        },
      }),
    ),
  );
});
afterEach(() => {
  historyUnknown();
  window.history.replaceState(null, "", "/");
});

const DOOR = { terms: "join.terms.open", about: "join.header.help" };

describe("a link to a place that does not lead back to the form", () => {
  it.each([
    { way: "from the Terms", door: DOOR.terms, on: [TERMS, "/explore"] },
    { way: "from About", door: DOOR.about, on: [ABOUT, "/explore"] },
    { way: "from a second legal page", door: DOOR.terms, on: [TERMS, POLICY_FROM_TERMS, "/"] },
    { way: "to the sign-in", door: DOOR.terms, on: [TERMS, `/login?${FROM_FORM}`] },
    { way: "to About from another invite", door: DOOR.terms, on: [TERMS, `/about?from=join&invite=${OTHER_ID}`] },
    { way: "from the form, before its page had opened", door: DOOR.terms, on: ["/explore"] },
    { way: "and on to a legal page", door: DOOR.terms, on: [TERMS, "/explore", TERMS] },
  ])("$way drops what the trip carried", async ({ door, on }) => {
    const follow = await leaveBy(door);
    follow(...on, FORM);
    await screen.findByTestId("join.password.input");
    expect(carried()).toBe("none");
  });
});

describe("a link that leads back to the form", () => {
  it.each([
    { way: "the Terms and their arrow", door: DOOR.terms, on: [TERMS] },
    { way: "About and its arrow", door: DOOR.about, on: [ABOUT] },
    { way: "two legal pages and both arrows", door: DOOR.terms, on: [TERMS, POLICY_FROM_TERMS, TERMS] },
    { way: "legal pages opened from About", door: DOOR.about, on: [ABOUT, "/terms", "/imprint?from=terms", ABOUT] },
  ])("$way find the form as it was left", async ({ door, on }) => {
    const follow = await leaveBy(door);
    follow(...on, FORM);
    await screen.findByTestId("join.password.input");
    expect(carried()).toBe("all");
  });
});

it("a browser with the Navigation API is judged by what it tells, and by nothing else", async () => {
  historyHolds("/feed", FORM);
  const follow = await leaveBy(DOOR.terms);
  historyHolds("/feed", FORM, TERMS);
  follow(TERMS, "/explore", FORM);
  await screen.findByTestId("join.password.input");
  expect(carried()).toBe("all");
});
