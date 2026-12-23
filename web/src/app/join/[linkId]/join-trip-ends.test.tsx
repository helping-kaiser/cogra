// WHEN THE TRIP TO A PAGE THE FORM OPENED ENDS WITHOUT ITS BACK (Join.md; About.md,
// Terms.md, Privacy.md). The passwords and the date of birth ride that one
// trip, for the reader who left the form; whoever opens the invite's form by
// any other way finds those fields empty. The fields of each way back are
// `join-legal-doors.test.tsx`'s.

import { fireEvent, screen } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tokenStore } from "@/lib/session/token-store";
import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { forgetTyped, JoinView } from "./join-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("next/link", () => import("@/test/mock-link"));

const server = startMswServer();

const ID = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const OTHER_ID = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8f";

const FIELDS = ["handle", "email", "password", "confirm", "birthDate.day", "birthDate.month", "birthDate.year"] as const;
const field = (name: (typeof FIELDS)[number]) => screen.getByTestId(`join.${name}.input`) as HTMLInputElement;
const values = () => FIELDS.map((name) => field(name).value);
const FILLED = ["ada", "ada@example.org", "correct horse battery", "correct horse battery", "07", "11", "1996"];
/** The passwords and the date of birth: the fields only the trip's own way back may fill. */
const unkept = () => values().slice(2);
const EMPTY = ["", "", "", "", ""];

type Origin = "door" | "arrival";
type Answer = "usable" | "dead" | "none" | "waiting";

/** What the invite's check answers from here on. */
function checkAnswers(answer: Answer) {
  server.use(
    gqlLink.query("InviteLinkCheck", async () => {
      if (answer === "none") return HttpResponse.error();
      if (answer === "waiting") await delay("infinite");
      return HttpResponse.json({
        data: {
          inviteLinkCheck: {
            __typename: "InviteLinkCheck",
            usable: answer === "usable",
            inviterHandle: "grace",
            inviter: null,
            expiresAt: "2026-08-08T00:00:00Z",
          },
        },
      });
    }),
  );
}

/** Mounts the invite's route as a navigation to it does, under the tab's own token store. */
const open = (id = ID, origin: Origin = "arrival") =>
  renderWithProviders(<JoinView linkId={id} origin={origin} />, { store: tokenStore }).unmount;

/** The same, once its form stands. */
async function openForm(id = ID, origin: Origin = "arrival") {
  const leave = open(id, origin);
  await screen.findByTestId("join.handle.input");
  return leave;
}

const fill = () => FIELDS.forEach((name, at) => fireEvent.change(field(name), { target: { value: FILLED[at] } }));

/** Fills the form and leaves it by one of its pages' doors. */
async function leaveOnTrip(door = "join.terms.open", origin: Origin = "arrival") {
  const leave = await openForm(ID, origin);
  fill();
  fireEvent.click(screen.getByTestId(door));
  leave();
}

const signInAs = (account: string) =>
  tokenStore.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });

/** Another tab's sign-in or sign-out, as the browser tells this one. */
function otherTabSets(account: string | null) {
  const oldValue = window.localStorage.getItem("cogra.activeAccount");
  if (account === null) {
    window.localStorage.removeItem("cogra.refreshToken");
    window.localStorage.removeItem("cogra.activeAccount");
  } else {
    window.localStorage.setItem("cogra.activeAccount", account);
    window.localStorage.setItem("cogra.refreshToken", `refresh-${account}`);
  }
  window.dispatchEvent(new StorageEvent("storage", { key: "cogra.activeAccount", oldValue, newValue: account }));
}

beforeEach(() => {
  tokenStore.clear();
  forgetTyped();
  checkAnswers("usable");
});
afterEach(() => {
  historyUnknown();
  window.history.replaceState(null, "", "/");
});

describe("an account that begins, ends or changes while the reader is on the page", () => {
  it.each(["join.terms.open", "join.privacy.open", "join.header.help"])(
    "a sign-in as an existing account ends the trip begun at %s",
    async (door) => {
      await leaveOnTrip(door);
      signInAs("acct-a");
      await openForm();
      expect(unkept()).toEqual(EMPTY);
    },
  );

  it("a sign-in that was signed out again leaves the next guest nothing", async () => {
    await leaveOnTrip();
    signInAs("acct-a");
    tokenStore.clear();
    await openForm();
    expect(unkept()).toEqual(EMPTY);
  });

  it("a sign-out ends the trip of a form that stood over the signed-in state", async () => {
    signInAs("acct-a");
    await leaveOnTrip();
    tokenStore.clear();
    await openForm();
    expect(unkept()).toEqual(EMPTY);
  });

  it("a switch to another account ends it", async () => {
    signInAs("acct-a");
    await leaveOnTrip();
    signInAs("acct-b");
    await openForm();
    expect(unkept()).toEqual(EMPTY);
  });

  it("an account made or signed in to in another tab ends it", async () => {
    await leaveOnTrip();
    otherTabSets("acct-a");
    // This tab holds no access token of that account yet, so its reads refresh first.
    server.use(
      gqlLink.mutation("RefreshSession", () =>
        HttpResponse.json({
          data: {
            refreshSession: {
              __typename: "AuthPayload",
              auth: {
                __typename: "AuthSession",
                accessToken: "access-acct-a",
                refreshToken: "refresh-acct-a",
                user: { __typename: "User", id: "acct-a" },
              },
              userErrors: [],
            },
          },
        }),
      ),
    );
    await openForm();
    expect(unkept()).toEqual(EMPTY);
  });

  it("a sign-out in another tab ends it", async () => {
    signInAs("acct-a");
    await leaveOnTrip();
    otherTabSets(null);
    await openForm();
    expect(unkept()).toEqual(EMPTY);
  });

  it("a refreshed session is the same account, so the form comes back as it was left", async () => {
    signInAs("acct-a");
    await leaveOnTrip();
    signInAs("acct-a");
    await openForm();
    expect(values()).toEqual(FILLED);
  });
});

describe("a way back that found no form", () => {
  it("ends the trip when the check gets no answer and the reader leaves by the back arrow", async () => {
    await leaveOnTrip();
    checkAnswers("none");
    const leave = open();
    await screen.findByTestId("invite_transport_error");
    fireEvent.click(screen.getByRole("link", { name: "Back" }));
    leave();
    checkAnswers("usable");
    await openForm();
    expect(unkept()).toEqual(EMPTY);
  });

  it("ends it when the reader leaves by the back arrow before the check answers", async () => {
    await leaveOnTrip();
    checkAnswers("waiting");
    const leave = open();
    await screen.findByTestId("invite_progress");
    fireEvent.click(screen.getByRole("link", { name: "Back" }));
    leave();
    checkAnswers("usable");
    await openForm();
    expect(unkept()).toEqual(EMPTY);
  });

  it("ends it when the invite died meanwhile", async () => {
    await leaveOnTrip("join.terms.open", "door");
    checkAnswers("dead");
    const leave = open(ID, "door");
    await screen.findByRole("heading", { name: "This invite can't be used anymore" });
    leave();
    checkAnswers("usable");
    await openForm(ID, "door");
    expect(unkept()).toEqual(EMPTY);
  });
});

describe("another opening of the form", () => {
  it("another invite's form ends the trip", async () => {
    await leaveOnTrip();
    (await openForm(OTHER_ID))();
    await openForm();
    expect(unkept()).toEqual(EMPTY);
  });

  it("another invite ends it though its check gets no answer", async () => {
    await leaveOnTrip();
    checkAnswers("none");
    const leave = open(OTHER_ID);
    await screen.findByTestId("invite_transport_error");
    leave();
    checkAnswers("usable");
    await openForm();
    expect(unkept()).toEqual(EMPTY);
  });

  it("the same invite pasted at the door is not the page's way back", async () => {
    await leaveOnTrip();
    await openForm(ID, "door");
    expect(unkept()).toEqual(EMPTY);
  });

  it("a form the door opened comes back to its own trip as it was left", async () => {
    await leaveOnTrip("join.terms.open", "door");
    await openForm(ID, "door");
    expect(values()).toEqual(FILLED);
  });
});

// Join.md: left by Sign in or the back arrow, the form opens again with those
// fields empty, a page's door pressed just before it or not.
describe("a way out pressed before the page has opened", () => {
  it.each([
    ["Sign in", () => screen.getByTestId("join.signInDoor")],
    ["the back arrow", () => screen.getByRole("link", { name: "Back" })],
  ])("%s ends the trip", async (_name, wayOut) => {
    const leave = await openForm();
    fill();
    fireEvent.click(screen.getByTestId("join.terms.open"));
    fireEvent.click(wayOut());
    leave();
    await openForm();
    expect(values()).toEqual(["ada", "ada@example.org", ...EMPTY]);
  });
});

/** How much of what only the trip carries the form holds, told without its values. */
function carried(): "all" | "some" | "none" {
  if (unkept().every((value) => value === "")) return "none";
  return unkept().every((value, at) => value === FILLED[at + 2]) ? "all" : "some";
}

const FORM = `/join/${ID}`;
const FROM_FORM = `from=join&invite=${ID}`;
const TERMS = `/terms?${FROM_FORM}`;
const ABOUT = `/about?${FROM_FORM}`;
/** The policy opened from the form's Terms, as `legalHref` writes it. */
const POLICY_FROM_TERMS = `/privacy?from=terms&opener=${encodeURIComponent(FROM_FORM)}`;

/** Fills the form at the top of `beneath`, leaves it by its door to `page`, and stands there. */
async function leaveAt(page: string, beneath: readonly string[] = ["/feed", FORM]) {
  historyHolds(...beneath);
  await leaveOnTrip(page.startsWith("/about") ? "join.header.help" : "join.terms.open");
  historyHolds(...beneath, page);
}

/** Stands the reader at each history in turn, then at the form, which opens. */
async function goBy(...histories: readonly (readonly string[])[]) {
  histories.forEach((history) => historyHolds(...history));
  await openForm();
}

// What is carried goes with the move that ends the trip, so even an arrival at
// the form's own entry later finds nothing.
describe("the reader goes on from the page to where the trip does not lead back", () => {
  it.each([
    { way: "a page opened over the Terms", page: TERMS, on: [["/feed", FORM, TERMS, "/explore"]] },
    { way: "a page opened over About", page: ABOUT, on: [["/feed", FORM, ABOUT, "/explore"]] },
    { way: "a page in the Terms' place", page: TERMS, on: [["/feed", FORM, "/explore"]] },
    { way: "a page in the form's own place", page: TERMS, on: [["/feed", "/explore"]] },
    { way: "a jump down past the form", page: TERMS, on: [["/feed"]] },
    { way: "another invite's page", page: TERMS, on: [["/feed", FORM, TERMS, `/about?from=join&invite=${OTHER_ID}`]] },
    { way: "the sign-in over the form", page: TERMS, on: [["/feed", FORM, `/login?${FROM_FORM}`]] },
    { way: "About with no way to the form", page: TERMS, on: [["/feed", FORM, "/explore", "/about"]] },
    {
      way: "a page opened over a second legal page",
      page: TERMS,
      on: [
        ["/feed", FORM, TERMS, POLICY_FROM_TERMS],
        ["/feed", FORM, TERMS, POLICY_FROM_TERMS, "/explore"],
      ],
    },
  ])("$way ends it", async ({ page, on }) => {
    await leaveAt(page);
    await goBy(...on, ["/feed", FORM]);
    expect(carried()).toBe("none");
  });

  it("a jump down to a legal page the form did not open ends it", async () => {
    await leaveAt(TERMS, ["/feed", "/terms", FORM]);
    await goBy(["/feed", "/terms"], ["/feed", "/terms", FORM]);
    expect(carried()).toBe("none");
  });

  // A browser without the Navigation API still tells a step through its history.
  it("a step through the history ends it where the browser tells no more", async () => {
    await leaveOnTrip();
    window.history.replaceState(null, "", "/explore");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await openForm();
    expect(carried()).toBe("none");
  });
});

// Join.md:27, :107, :109, :135: every way back the pages have finds the form
// as it was left.
describe("a way back that finds the form as it was left", () => {
  it.each([
    { way: "Back from the Terms", page: TERMS, on: [["/feed", FORM]] },
    { way: "the Terms' arrow, which opens the form anew", page: TERMS, on: [["/feed", FORM, TERMS, FORM]] },
    { way: "About's arrow, which opens the form anew", page: ABOUT, on: [["/feed", FORM, ABOUT, FORM]] },
    {
      way: "two legal pages and Back twice",
      page: TERMS,
      on: [
        ["/feed", FORM, TERMS, POLICY_FROM_TERMS],
        ["/feed", FORM, TERMS],
        ["/feed", FORM],
      ],
    },
    {
      way: "a legal page opened from About, and Back twice",
      page: ABOUT,
      on: [
        ["/feed", FORM, ABOUT, "/terms"],
        ["/feed", FORM, ABOUT, "/terms", "/imprint?from=terms"],
        ["/feed", FORM, ABOUT, "/terms"],
        ["/feed", FORM, ABOUT],
        ["/feed", FORM],
      ],
    },
    {
      way: "a second legal page whose own beneath is gone",
      page: TERMS,
      on: [[POLICY_FROM_TERMS], [POLICY_FROM_TERMS, TERMS], [POLICY_FROM_TERMS, TERMS, FORM]],
    },
    { way: "a full history that let the form's entry go", page: TERMS, on: [[TERMS, "/imprint?from=terms"], [TERMS], [TERMS, FORM]] },
  ])("$way", async ({ page, on }) => {
    await leaveAt(page);
    await goBy(...on);
    expect(carried()).toBe("all");
  });

  it("a jump down to a page of an earlier trip, whose arrow leads to the form too", async () => {
    await leaveAt(TERMS, [FORM, ABOUT, FORM]);
    await goBy([FORM, ABOUT], [FORM, ABOUT, FORM]);
    expect(carried()).toBe("all");
  });

  it("the form at an address written another way", async () => {
    const written = `/join/${ID.toUpperCase()}?utm_source=mail`;
    await leaveAt(TERMS, ["/feed", written]);
    await goBy(["/feed", written]);
    expect(carried()).toBe("all");
  });

  it.each(["/terms", ABOUT, FORM])("a step through the history to %s where the browser tells no more", async (address) => {
    await leaveOnTrip();
    window.history.replaceState(null, "", address);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await openForm();
    expect(carried()).toBe("all");
  });
});
