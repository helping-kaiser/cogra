// The sign-in reads its query on the client so its route can be static
// (`login-from-query.tsx`); what it reads is what the server read before.

import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { joinLayerOf } from "@/lib/onboarding/join-origin";
import { LoginFromQuery } from "./login-from-query";
import LoginPage from "./page";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => search }));

const received: (string | null)[] = [];
vi.mock("./login-form", () => ({
  LoginForm: ({ joinLayer }: { joinLayer: string | null }) => {
    received.push(joinLayer);
    return null;
  },
}));

describe("LoginFromQuery", () => {
  beforeEach(() => {
    received.length = 0;
  });

  it("opens over the join layer when the query names it", () => {
    const invite = "https://cogra.test/i/3f2a6c1e-8b7d-4e2a-9c51-0d6e4b8a7f10";
    search = new URLSearchParams({ from: "join", invite, door: "1" });
    render(<LoginFromQuery />);
    const layer = joinLayerOf({ from: "join", invite, door: "1" });
    expect(layer).not.toBeNull();
    expect(received.at(-1)).toBe(layer);
  });

  it("opens plain for any other arrival", () => {
    search = new URLSearchParams();
    render(<LoginFromQuery />);
    expect(received.at(-1)).toBeNull();
  });

  it("reads a key given twice as no answer, as the server's reading did", () => {
    search = new URLSearchParams([
      ["from", "join"],
      ["from", "join"],
    ]);
    render(<LoginFromQuery />);
    expect(received.at(-1)).toBeNull();
  });
});

describe("the sign-in page", () => {
  // Nothing on the page reads the request, so the route is prerendered and a
  // prefetch holds it whole (`sign-in-ready.ts`): the page takes no props.
  it("reads no request of its own", () => {
    expect(LoginPage.length).toBe(0);
  });
});
