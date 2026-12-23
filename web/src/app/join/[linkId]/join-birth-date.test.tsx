// JOIN'S DATE OF BIRTH (Join.md, JoinErrors.md; the boards' `BirthDateFields`;
// auth.md "The age check").

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RegisterMutationVariables } from "@/__generated__/graphql";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { forgetTyped, JoinView } from "./join-view";

const { replace, push } = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push }),
}));
vi.mock("next/link", () => import("@/test/mock-link"));

const server = startMswServer();

const ID = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const UNDERAGE = "You can't create an account.";
const NO_SUCH_DATE = "That date doesn't exist.";
const PARTS = ["day", "month", "year"] as const;

const usableCheck = gqlLink.query("InviteLinkCheck", () =>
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
);

const refused = (code: string, field: string[] | null) =>
  HttpResponse.json({
    data: {
      register: {
        __typename: "RegisterPayload",
        auth: null,
        expiresAt: null,
        userErrors: [{ __typename: "UserError", message: "server words for developers", code, field }],
      },
    },
  });

const registered = () =>
  HttpResponse.json({
    data: {
      register: {
        __typename: "RegisterPayload",
        auth: {
          __typename: "AuthSession",
          accessToken: "access-1",
          refreshToken: "refresh-1",
          user: { __typename: "User", id: "acct-1" },
        },
        expiresAt: "2026-08-08T00:00:00Z",
        userErrors: [],
      },
    },
  });

/** Answers each registration with the next of `answers`, keeping what was sent. */
function answering(...answers: (() => Response)[]) {
  const sent: RegisterMutationVariables["input"][] = [];
  server.use(
    gqlLink.mutation("Register", ({ variables }) => {
      sent.push((variables as RegisterMutationVariables).input);
      return answers[sent.length - 1]!();
    }),
  );
  return sent;
}

const input = (part: (typeof PARTS)[number]) => screen.getByTestId(`join.birthDate.${part}.input`) as HTMLInputElement;
const typeDate = (day: string, month: string, year: string) =>
  [day, month, year].forEach((value, at) => fireEvent.change(input(PARTS[at]!), { target: { value } }));
const dateValues = () => PARTS.map((part) => input(part).value);
const createAccount = () => fireEvent.click(screen.getByTestId("join.commit.action"));

async function openFilled() {
  const view = renderWithProviders(<JoinView linkId={ID} />);
  await screen.findByTestId("join.handle.input");
  const others = { handle: "ada", email: "ada@example.org", password: "correct horse battery", confirm: "correct horse battery" };
  for (const [name, value] of Object.entries(others)) {
    fireEvent.change(screen.getByTestId(`join.${name}.input`), { target: { value } });
  }
  return view;
}

function expectErrorState(line: string) {
  expect(screen.getByTestId("join.birthDate.support")).toHaveTextContent(line);
  for (const part of PARTS) {
    expect(input(part)).toHaveAttribute("aria-invalid", "true");
    expect(input(part)).toHaveAccessibleDescription(line);
    expect(screen.getByTestId(`join.birthDate.${part}.label`)).toHaveClass("text-error");
    expect(screen.queryByTestId(`join.birthDate.${part}.support`)).not.toBeInTheDocument();
  }
  expect(screen.getByTestId("join.birthDate.label")).toHaveClass("text-error");
  expect(screen.getAllByText(line)).toHaveLength(1);
}

/** Everything the page could have written the date to. */
const written = () =>
  JSON.stringify([
    { ...window.localStorage },
    { ...window.sessionStorage },
    window.location.href,
    window.history.state,
    document.cookie,
    push.mock.calls,
    replace.mock.calls,
  ]);

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  push.mockClear();
  replace.mockClear();
  forgetTyped();
  server.use(usableCheck);
});

afterEach(() => vi.restoreAllMocks());

describe("Join's date of birth", () => {
  it("stands last among the fields: three empty typed fields, Day, Month, Year, with no hint", async () => {
    renderWithProviders(<JoinView linkId={ID} />);
    const group = await screen.findByRole("group", { name: "Date of birth" });
    expect(group).toBe(screen.getByTestId("join.birthDate"));
    expect(screen.getByTestId("join.confirm").nextElementSibling).toBe(group);
    expect(group.parentElement!.lastElementChild).toBe(group);
    expect([...group.querySelectorAll("input")]).toEqual(PARTS.map(input));
    expect(PARTS.map((part) => screen.getByTestId(`join.birthDate.${part}.label`).textContent)).toEqual([
      "Day",
      "Month",
      "Year",
    ]);
    expect(dateValues()).toEqual(["", "", ""]);
    for (const part of PARTS) {
      expect(input(part)).toHaveAttribute("type", "text");
      expect(input(part)).toHaveAttribute("inputmode", "numeric");
      expect(input(part)).toHaveAttribute("autocomplete", `bday-${part}`);
      expect(input(part)).not.toHaveAttribute("placeholder");
      expect(input(part)).not.toHaveAttribute("name");
      expect(input(part)).not.toHaveAttribute("aria-describedby");
    }
    expect(PARTS.map((part) => input(part).getAttribute("enterkeyhint"))).toEqual(["next", "next", "go"]);
    expect(screen.queryByTestId("join.birthDate.support")).not.toBeInTheDocument();
  });

  it.each(PARTS)("keeps Create account disabled while the %s is empty", async (empty) => {
    await openFilled();
    typeDate("7", "11", "1996");
    fireEvent.change(input(empty), { target: { value: "" } });
    expect(screen.getByTestId("join.commit.action")).toBeDisabled();
    expect(screen.getByTestId("join.commit.action")).toHaveAccessibleDescription(
      "Waiting for a handle, your email, a password and your date of birth",
    );
  });

  it("sends the date zero-padded as YYYY-MM-DD", async () => {
    const sent = answering(registered);
    await openFilled();
    typeDate("7", "3", "1996");
    createAccount();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(sent[0]?.dateOfBirth).toBe("1996-03-07");
  });

  it("reads a date that does not exist on the press, and nothing goes out", async () => {
    const sent = answering(registered);
    await openFilled();
    typeDate("31", "02", "1996");
    // Typing never marks a field before the press.
    expect(screen.queryByTestId("join.birthDate.support")).not.toBeInTheDocument();
    createAccount();
    expectErrorState(NO_SUCH_DATE);
    expect(dateValues()).toEqual(["31", "02", "1996"]);
    expect(sent).toEqual([]);
    // A local line re-checks as the text changes, and typing alone never brings it back.
    fireEvent.change(input("day"), { target: { value: "28" } });
    expect(screen.queryByTestId("join.birthDate.support")).not.toBeInTheDocument();
    expect(input("day")).not.toHaveAttribute("aria-invalid");
    fireEvent.change(input("day"), { target: { value: "30" } });
    expect(screen.queryByTestId("join.birthDate.support")).not.toBeInTheDocument();
  });

  it("reads a date more than 120 years back as one that does not exist", async () => {
    const sent = answering(registered);
    await openFilled();
    typeDate("7", "3", "1800");
    createAccount();
    expectErrorState(NO_SUCH_DATE);
    expect(dateValues()).toEqual(["7", "3", "1800"]);
    expect(sent).toEqual([]);
  });

  it("stands beside the other fields' own lines, each checked on its own", async () => {
    await openFilled();
    fireEvent.change(screen.getByTestId("join.handle.input"), { target: { value: "a!" } });
    typeDate("31", "02", "1996");
    createAccount();
    expect(screen.getByTestId("join.handle.support")).toHaveTextContent("A handle is 3–30 characters");
    expectErrorState(NO_SUCH_DATE);
  });

  it("refused under the age: one line, the fields kept and correctable, and nothing written anywhere", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level));
    const sent = answering(() => refused("UNDERAGE", ["dateOfBirth"]), registered);
    const { store } = await openFilled();
    typeDate("12", "05", "2012");
    createAccount();
    await screen.findByTestId("join.birthDate.support");
    expectErrorState(UNDERAGE);
    expect(dateValues()).toEqual(["12", "05", "2012"]);
    expect(store.hasSession()).toBe(false);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId("apply_error")).not.toBeInTheDocument();
    expect(screen.queryByText("server words for developers")).not.toBeInTheDocument();
    // Nothing on the form names an age or speaks of it.
    expect(document.body.textContent).not.toMatch(/\b18\b|eighteen|years old|under ?age|older|younger/i);
    expect(written()).not.toContain("2012");
    expect(JSON.stringify(logs.flatMap((spy) => spy.mock.calls))).not.toContain("2012");
    // A server's line stands while typing, and the form goes again at once.
    fireEvent.change(input("year"), { target: { value: "1996" } });
    expectErrorState(UNDERAGE);
    createAccount();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(sent[1]?.dateOfBirth).toBe("1996-05-12");
  });

  it("reads the server's BAD_INPUT at the date as a date that does not exist", async () => {
    answering(() => refused("BAD_INPUT", ["dateOfBirth"]));
    await openFilled();
    typeDate("12", "05", "1996");
    createAccount();
    await screen.findByTestId("join.birthDate.support");
    expectErrorState(NO_SUCH_DATE);
    expect(screen.queryByTestId("apply_error")).not.toBeInTheDocument();
  });

  it("leaves a BAD_INPUT naming no field to the whole act's line", async () => {
    answering(() => refused("BAD_INPUT", null));
    await openFilled();
    typeDate("12", "05", "1996");
    createAccount();
    expect(await screen.findByTestId("apply_error")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.queryByTestId("join.birthDate.support")).not.toBeInTheDocument();
  });

  it("is empty again after a way out, a refused one included", async () => {
    answering(() => refused("UNDERAGE", ["dateOfBirth"]));
    const first = await openFilled();
    typeDate("12", "05", "2012");
    createAccount();
    await screen.findByTestId("join.birthDate.support");
    first.unmount();
    renderWithProviders(<JoinView linkId={ID} />);
    await screen.findByTestId("join.handle.input");
    expect(dateValues()).toEqual(["", "", ""]);
    expect(screen.queryByTestId("join.birthDate.support")).not.toBeInTheDocument();
    expect(written()).not.toContain("2012");
  });
});
