// THE PAGES THE FORM OPENS AND THE WAY BACK (Join.md; About.md, Terms.md,
// Privacy.md): each names this form, and the form comes back with every field as
// the reader left it.

import type { ComponentProps, MouseEvent } from "react";

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { forgetTyped, JoinView } from "./join-view";

const { navigated } = vi.hoisted(() => ({ navigated: vi.fn() }));
// The "?" is a button, so its trip is the router's.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: navigated }) }));
// Next's own link needs its running router: a plain click its `onClick` let
// through is a client navigation, which is when Next calls `onNavigate`.
vi.mock("next/link", () => ({
  default: ({ onNavigate, onClick, children, ...anchor }: ComponentProps<"a"> & { onNavigate?: () => void }) => (
    <a
      {...anchor}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        event.preventDefault();
        onNavigate?.();
        navigated(anchor.href);
      }}
    >
      {children}
    </a>
  ),
}));

const server = startMswServer();

const ID = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const OTHER_ID = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8f";

const FIELDS = ["handle", "email", "password", "confirm", "birthDate.day", "birthDate.month", "birthDate.year"] as const;
const field = (name: (typeof FIELDS)[number]) => screen.getByTestId(`join.${name}.input`);
const values = () => FIELDS.map((name) => (field(name) as HTMLInputElement).value);
const FILLED = ["ada", "ada@example.org", "correct horse battery", "correct horse battery", "07", "11", "1996"];
const type = (typed: readonly string[]) =>
  FIELDS.forEach((name, at) => fireEvent.change(field(name), { target: { value: typed[at] } }));

/** Opens the form as a fresh page does, and closes it as leaving does. */
async function openForm(id = ID, origin?: "door" | "arrival") {
  const { unmount } = renderWithProviders(<JoinView linkId={id} origin={origin} />);
  await screen.findByTestId("join.handle.input");
  return unmount;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  navigated.mockClear();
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

const LEGAL = [
  { door: "join.terms.open", name: "Terms", path: "/terms" },
  { door: "join.privacy.open", name: "Privacy Policy", path: "/privacy" },
];

describe.each(LEGAL)("the $name door", ({ door, name, path }) => {
  it("is a link to its page that names this form and the way it was reached", async () => {
    const leave = await openForm();
    expect(screen.getByTestId(door)).toHaveAccessibleName(name);
    expect(screen.getByTestId(door)).toHaveAttribute("href", `${path}?from=join&invite=${ID}`);
    leave();
    await openForm(ID, "door");
    expect(screen.getByTestId(door)).toHaveAttribute("href", `${path}?from=join&invite=${ID}&door=1`);
  });
});

// The line of three doors at the page's end takes the same trip (Join.md:135).
const FOOT = [
  { door: "join.legal.imprint", name: "Imprint", path: "/imprint" },
  { door: "join.legal.privacy", name: "Privacy Policy", path: "/privacy" },
  { door: "join.legal.terms", name: "Terms", path: "/terms" },
];

describe.each([...LEGAL, ...FOOT, { door: "join.header.help", name: "About CoGra", path: "/about" }])("the trip to $name", ({ door }) => {
  it.each([
    { state: "filled", typed: FILLED },
    { state: "half-filled", typed: ["ada", "", "correct ho", "", "12", "", ""] },
    { state: "empty", typed: ["", "", "", "", "", "", ""] },
  ])("brings the form back $state, as it was left", async ({ typed }) => {
    const leave = await openForm();
    type(typed);
    fireEvent.click(screen.getByTestId(door));
    expect(navigated).toHaveBeenCalledTimes(1);
    leave();
    await openForm();
    expect(values()).toEqual(typed);
  });

  it("carries the passwords and the date of birth for that one trip, in no address and no storage", async () => {
    const leave = await openForm();
    type(FILLED);
    fireEvent.click(screen.getByTestId(door));
    expect(navigated.mock.calls[0][0]).not.toContain("correct");
    expect(navigated.mock.calls[0][0]).not.toContain("1996");
    expect(JSON.stringify({ ...window.localStorage, ...window.sessionStorage })).not.toContain("correct");
    expect(JSON.stringify({ ...window.localStorage, ...window.sessionStorage })).not.toContain("1996");
    leave();
    const leaveAgain = await openForm();
    leaveAgain();
    // This time the form was left another way, so its passwords and date are empty.
    await openForm();
    expect(values()).toEqual(["ada", "ada@example.org", "", "", "", "", ""]);
  });

  it("never hands one invite's passwords or date of birth to another invite's form", async () => {
    const leave = await openForm();
    type(FILLED);
    fireEvent.click(screen.getByTestId(door));
    leave();
    await openForm(OTHER_ID);
    expect(values().slice(2)).toEqual(["", "", "", "", ""]);
  });

  // Join.md:51 — the ways out refuse a press from 200ms after Create account until its answer.
  it("leaves within 200ms of Create account, and from then refuses a press, undimmed, until the answer", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      gqlLink.mutation("Register", async () => {
        await held;
        return HttpResponse.error();
      }),
    );
    await openForm();
    type(FILLED);
    fireEvent.click(screen.getByTestId("join.commit.action"));
    fireEvent.click(screen.getByTestId(door));
    expect(navigated).toHaveBeenCalledTimes(1);
    await screen.findByText("Creating account…");
    // The label and the ways out each count their own 200ms, the label first.
    await waitFor(() => expect(screen.getByTestId(door)).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(screen.getByTestId(door));
    expect(navigated).toHaveBeenCalledTimes(1);
    release();
    await screen.findByTestId("apply_error");
    expect(screen.getByTestId(door)).not.toHaveAttribute("aria-disabled");
    fireEvent.click(screen.getByTestId(door));
    expect(navigated).toHaveBeenCalledTimes(2);
  });
});
