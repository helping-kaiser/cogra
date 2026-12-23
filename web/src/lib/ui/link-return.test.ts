// The layer law's way back (design/readme.md, Navigation), entry by entry.

import { afterEach, describe, expect, it } from "vitest";

import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { placeBeneath, type LinkLanding } from "./link-return";

const ID = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const OTHER = "0b2f5c1e-7a43-4c8e-9d0a-5e6f1a2b3c4d";
const INVITE: LinkLanding = { kind: "invite", id: ID };
const ASK: LinkLanding = { kind: "ask", id: ID };

const pathOf = (landing: LinkLanding, phase: Parameters<typeof placeBeneath>[1] = "signedIn") => {
  const url = placeBeneath(landing, phase)?.url;
  return url === undefined || url === null ? null : url.replace("http://localhost:3000", "");
};

afterEach(historyUnknown);

describe("placeBeneath", () => {
  it("is the page the link opened over", () => {
    historyHolds("/feed", "/posts/p1?from=saved", `/join/${ID}`);
    expect(pathOf(INVITE)).toBe("/posts/p1?from=saved");
  });

  it("is nothing on a cold open, and in a browser that cannot say", () => {
    expect(pathOf(INVITE)).toBeNull();
    historyHolds(`/join/${ID}`);
    expect(pathOf(INVITE)).toBeNull();
  });

  it("never looks above the page on screen", () => {
    historyHolds(`/join/${ID}`, "/feed");
    const { navigation } = window;
    Object.assign(navigation, { currentEntry: navigation.entries()[0] });
    expect(pathOf(INVITE)).toBeNull();
  });

  it("walks past the form itself and the pages its own arrow comes back from", () => {
    historyHolds(
      "/explore",
      `/join/${ID.toUpperCase()}`,
      `/about?from=join&invite=${ID}`,
      `/join/${ID}`,
      `/login?from=join&invite=${ID}`,
      `/join/${ID}`,
    );
    expect(pathOf(INVITE)).toBe("/explore");
    expect(pathOf(INVITE, "signedOut")).toBe("/explore");
  });

  it("stops at another link's form, which is a place of its own", () => {
    historyHolds("/feed", `/join/${OTHER}`, `/join/${ID}`);
    expect(pathOf(INVITE)).toBe(`/join/${OTHER}`);
  });

  it("walks past the ask a sign-in brought back", () => {
    historyHolds("/feed", `/vouch/${ID}`, `/vouch/${ID}`);
    expect(pathOf(ASK)).toBe("/feed");
  });

  it("is sign-in for a signed-out reader only", () => {
    historyHolds("/feed", "/login", `/vouch/${ID}`);
    expect(pathOf(ASK, "signedOut")).toBe("/login");
    expect(pathOf(ASK, "signedIn")).toBe("/feed");
    expect(pathOf(ASK, "resolving")).toBe("/feed");
    historyHolds("/login", `/vouch/${ID}`);
    expect(pathOf(ASK, "signedIn")).toBeNull();
  });

  it("is nothing where the browser withholds the address beneath", () => {
    historyHolds("/feed", null, `/join/${ID}`);
    expect(pathOf(INVITE)).toBeNull();
  });
});

// SignIn.md:3, :101: with no place beneath, sign-in is the app's first screen.
describe("placeBeneath sign-in", () => {
  const SIGN_IN: LinkLanding = { kind: "signIn" };

  it("is the page sign-in was opened from", () => {
    historyHolds("/login", "/feed", "/posts/p1", "/login");
    expect(pathOf(SIGN_IN, "signedOut")).toBe("/posts/p1");
  });

  it("walks past itself and the reset page its arrow leads back from", () => {
    historyHolds("/login", "/reset", "/login");
    expect(pathOf(SIGN_IN, "signedOut")).toBeNull();
    historyHolds("/feed", "/login", "/reset", "/login");
    expect(pathOf(SIGN_IN, "signedOut")).toBe("/feed");
  });
});

// InviteEntry.md:45: the door carries no id, so every form it opened is its own.
describe("placeBeneath the invite door", () => {
  const DOOR: LinkLanding = { kind: "door" };

  it("walks past the forms it opened and the pages those opened", () => {
    historyHolds("/wallet", "/join", `/join/${OTHER}?from=door`, `/terms?from=join&invite=${OTHER}`, `/join/${ID}?from=door`, "/join");
    expect(pathOf(DOOR)).toBe("/wallet");
  });

  it("is nothing where only sign-in is beneath a signed-in reader", () => {
    historyHolds("/login", "/join");
    expect(pathOf(DOOR)).toBeNull();
  });
});
