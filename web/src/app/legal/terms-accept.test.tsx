// THE TERMS AS THE ACCOUNT THEY WAIT FOR MEETS THEM (TermsAccept.md; the board
// screens/TermsAccept.jsx, states rest, accepting, failed, refused, limited).

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { legalHref, type LegalPage } from "@/lib/legal/pages";
import { createTokenStore } from "@/lib/session/token-store";
import { CarriedSnackbar, resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import PrivacyPage from "../privacy/page";
import TermsPage from "../terms/page";

let search = new URLSearchParams();
const { replace, push } = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
const router = { replace, push };
vi.mock("next/navigation", () => ({ useSearchParams: () => search, useRouter: () => router }));

const server = startMswServer();

const INVITE = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const OLD = "The text in force, clause one.";
const NEW = "The announced text, clause two.";
const NEWEST = "The text announced after that, clause three.";

const version = (number: number, body: string) => ({
  __typename: "LegalVersion",
  version: number,
  texts: [
    { __typename: "LegalText", language: "de", body: "Deutscher Text." },
    { __typename: "LegalText", language: "en", body },
  ],
});
type Version = ReturnType<typeof version>;

const document = (inForce: Version | null) => ({ __typename: "LegalDocument", kind: "TERMS", inForce });
const account = (waiting: Version | null) => ({ __typename: "User", id: "acct-1", termsToAccept: waiting });

/** What the account's read answers; counts the reads. */
function waits(waiting: Version | null, inForce: Version | null = version(1, OLD)) {
  const reads = { count: 0 };
  server.use(
    gqlLink.query("TermsForAccount", () => {
      reads.count += 1;
      return HttpResponse.json({ data: { legalDocument: document(inForce), me: account(waiting) } });
    }),
  );
  return reads;
}

type Answer = () => Response | Promise<Response>;
const accepted: Answer = () =>
  HttpResponse.json({
    data: { acceptTerms: { __typename: "AcceptTermsPayload", user: account(null), userErrors: [] } },
  });
const refusal =
  (code: string, field: string[] | null = null): Answer =>
  () =>
    HttpResponse.json({
      data: {
        acceptTerms: {
          __typename: "AcceptTermsPayload",
          user: null,
          userErrors: [{ __typename: "UserError", code, message: "the server's own words", field }],
        },
      },
    });
const thrown =
  (code: string): Answer =>
  () =>
    HttpResponse.json({ data: null, errors: [{ message: "the server's own words", extensions: { code } }] });
const newerAnnounced = refusal("BAD_INPUT", ["version"]);

/** Answers the presses of `Accept`; collects the versions they name. */
function answersAccept(answer: Answer) {
  const named: number[] = [];
  server.use(
    gqlLink.mutation("AcceptTerms", ({ variables }) => {
      named.push((variables.input as { version: number }).version);
      return answer();
    }),
  );
  return named;
}

function held() {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release: () => release() };
}

const SIGNED_IN = { accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" };

function openTerms({ signedIn = true, query = "from=settings" } = {}) {
  search = new URLSearchParams(query);
  const store = createTokenStore();
  if (signedIn) store.save(SIGNED_IN);
  return renderWithProviders(
    <>
      <TermsPage />
      <CarriedSnackbar />
    </>,
    { store },
  );
}

const text = () => screen.findByTestId("terms.text");
const accept = () => screen.getByTestId("terms.text.consent");
const snackbar = () => screen.getByTestId("carried-snackbar");

beforeEach(() => {
  window.localStorage.clear();
  replace.mockClear();
  push.mockClear();
  resetCarriedSnackbarForTests();
});

afterEach(() => {
  vi.useRealTimers();
  historyUnknown();
});

describe("who meets Accept", () => {
  it("Terms.md:53 finds a bare mail address in the text to accept a link to their mail, in both languages", async () => {
    const bare = version(2, "Write to mail@example.org.");
    bare.texts[0]!.body = "Schreib an post@example.org.";
    waits(bare);
    openTerms();
    await text();
    expect(accept()).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "mail@example.org" })).toHaveAttribute("href", "mailto:mail@example.org");
    fireEvent.click(screen.getByTestId("terms.text.language"));
    expect(screen.getByRole("link", { name: "post@example.org" })).toHaveAttribute("href", "mailto:post@example.org");
  });

  it("the account the announced version waits for, at the end of that version's text", async () => {
    waits(version(2, NEW));
    openTerms();
    const page = await text();
    expect(page).toHaveTextContent(NEW);
    expect(page).not.toHaveTextContent(OLD);
    expect(page).toHaveAttribute("lang", "en");
    expect(accept()).toHaveTextContent(/^Accept$/);
    // Inside the scrolling text, after its last paragraph, and never pinned.
    expect(page.lastElementChild).toContainElement(accept());
    expect(accept().closest(".sticky, .fixed")).toBeNull();
    expect(screen.queryByTestId("terms.text.fault")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it.each(["", "from=settings", "from=privacy"])("from whichever door but the join form's opened the page (%s)", async (query) => {
    waits(version(2, NEW));
    openTerms({ query });
    await text();
    expect(accept()).toBeInTheDocument();
  });

  // jakob 2026-12-23, M1: the form accepts the version in force, so that is what its door shows.
  it("nobody from the join form, where another account is signed in behind it: the version in force", async () => {
    server.use(
      gqlLink.query("LegalDocument", () => HttpResponse.json({ data: { legalDocument: document(version(1, OLD)) } })),
    );
    const reads = waits(version(2, NEW));
    openTerms({ query: `from=join&invite=${INVITE}&door=1` });
    expect(await text()).toHaveTextContent(OLD);
    expect(screen.queryByTestId("terms.text.consent")).toBeNull();
    expect(reads.count).toBe(0);
    expect(screen.getByTestId("terms.header.back")).toHaveAttribute("href", `/join/${INVITE}?from=door`);
  });

  // Terms.md:83, TermsAccept.md:53, Join.md:145, Privacy.md:85, Imprint.md:53
  it.each<{ way: string; through: LegalPage[] }>([
    { way: "Privacy", through: ["privacy"] },
    { way: "the Imprint", through: ["imprint"] },
    { way: "the Terms and Privacy", through: ["terms", "privacy"] },
    { way: "every page, more than once", through: ["privacy", "terms", "imprint", "privacy", "imprint"] },
  ])("nobody on the join form's trip by way of $way: the version in force", async ({ through }) => {
    server.use(
      gqlLink.query("LegalDocument", () => HttpResponse.json({ data: { legalDocument: document(version(1, OLD)) } })),
    );
    const reads = waits(version(2, NEW));
    let query = `from=join&invite=${INVITE}&door=1`;
    const next: LegalPage[] = [...through.slice(1), "terms"];
    through.forEach((here, index) => {
      query = legalHref(next[index]!, here, query).split("?")[1]!;
    });
    openTerms({ query });
    expect(await text()).toHaveTextContent(OLD);
    expect(screen.queryByTestId("terms.text.consent")).toBeNull();
    expect(reads.count).toBe(0);
  });

  it("nobody once the version is accepted: the text in force, as before", async () => {
    waits(null);
    openTerms();
    expect(await text()).toHaveTextContent(OLD);
    expect(screen.queryByTestId("terms.text.consent")).toBeNull();
  });

  it("nobody signed out: the account's read is not made", async () => {
    server.use(
      gqlLink.query("LegalDocument", () => HttpResponse.json({ data: { legalDocument: document(version(1, OLD)) } })),
    );
    const reads = waits(version(2, NEW));
    openTerms({ signedIn: false });
    expect(await text()).toHaveTextContent(OLD);
    expect(screen.queryByTestId("terms.text.consent")).toBeNull();
    expect(reads.count).toBe(0);
  });

  it("nobody any more once the session ends on the open page", async () => {
    server.use(
      gqlLink.query("LegalDocument", () => HttpResponse.json({ data: { legalDocument: document(version(1, OLD)) } })),
    );
    waits(version(2, NEW));
    const { store } = openTerms();
    await text();
    expect(accept()).toBeInTheDocument();
    act(() => store.clear());
    await waitFor(() => expect(screen.getByTestId("terms.text")).toHaveTextContent(OLD));
    expect(screen.queryByTestId("terms.text.consent")).toBeNull();
  });

  it("a read that did not answer is a failed read over Retry, never the text without its question", async () => {
    server.use(gqlLink.query("TermsForAccount", () => HttpResponse.error()));
    openTerms();
    expect(await screen.findByTestId("terms.fault")).toBeInTheDocument();
    expect(screen.queryByTestId("terms.text.consent")).toBeNull();
    waits(version(2, NEW));
    fireEvent.click(screen.getByTestId("terms.fault.retry"));
    expect(await text()).toHaveTextContent(NEW);
    expect(accept()).toBeInTheDocument();
  });

  it("wears the board's registered nodes, the fault's among them", async () => {
    const names = new Set<string>();
    const look = () =>
      window.document
        .querySelectorAll('[data-testid^="terms."]')
        .forEach((element) => names.add(element.getAttribute("data-testid")!));
    server.use(
      gqlLink.query("TermsForAccount", async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
        return HttpResponse.error();
      }),
    );
    answersAccept(refusal("INTERNAL"));
    openTerms();
    await screen.findByTestId("terms.loading");
    look();
    await screen.findByTestId("terms.fault");
    look();
    waits(version(2, "Version.\n\n> Box.\n\n## 1. One\n\nText.\n\n### A\n\n- item"));
    fireEvent.click(screen.getByTestId("terms.fault.retry"));
    fireEvent.click(await screen.findByTestId("terms.text.contents.row"));
    fireEvent.click(accept());
    await screen.findByTestId("terms.text.fault");
    look();
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design/designs/canonical/nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    expect([...names].sort()).toEqual(Object.keys(registry.screens.TermsAccept!.nodes).sort());
  });
});

describe("a press of Accept", () => {
  it.each([
    { door: "settings", query: "from=settings", back: "/settings" },
    { door: "the other legal page", query: "from=privacy&opener=from%3Dsettings", back: "/privacy?from=settings" },
    { door: "its address alone", query: "", back: "/" },
  ])("accepts the version shown and returns to $door, the snackbar saying so", async ({ query, back }) => {
    waits(version(2, NEW));
    const named = answersAccept(accepted);
    openTerms({ query });
    await text();
    fireEvent.click(accept());
    await waitFor(() => expect(replace).toHaveBeenCalledWith(back));
    expect(named).toEqual([2]);
    expect(replace).toHaveBeenCalledTimes(1);
    // The same place the back arrow names.
    expect(screen.getByTestId("terms.header.back")).toHaveAttribute("href", back);
    expect(snackbar()).toHaveTextContent("Terms accepted.");
  });

  it("goes back to the other legal page where that is the page beneath", async () => {
    const wentBack = vi.spyOn(window.history, "back").mockImplementation(() => {});
    historyHolds("/settings", "/privacy?from=settings", "/terms?from=privacy");
    waits(version(2, NEW));
    answersAccept(accepted);
    openTerms({ query: "from=privacy" });
    await text();
    fireEvent.click(accept());
    await waitFor(() => expect(wentBack).toHaveBeenCalledTimes(1));
    expect(replace).not.toHaveBeenCalled();
    expect(snackbar()).toHaveTextContent("Terms accepted.");
    wentBack.mockRestore();
  });

  it("accepts the same version from the German text", async () => {
    waits(version(2, NEW));
    const named = answersAccept(accepted);
    openTerms();
    fireEvent.click(await screen.findByTestId("terms.text.language"));
    expect(await text()).toHaveTextContent("Deutscher Text.");
    fireEvent.click(accept());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
    expect(named).toEqual([2]);
  });

  it("sends once however often it is pressed", async () => {
    waits(version(2, NEW));
    const wait = held();
    const named = answersAccept(async () => {
      await wait.gate;
      return accepted();
    });
    openTerms();
    await text();
    fireEvent.click(accept());
    fireEvent.click(accept());
    expect(accept()).toHaveAttribute("aria-busy", "true");
    expect(accept()).toHaveTextContent(/^Accept$/);
    await waitFor(() => expect(named).toHaveLength(1));
    expect(replace).not.toHaveBeenCalled();
    wait.release();
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    // Accepted: nothing is left to press while the page leaves.
    fireEvent.click(accept());
    expect(named).toEqual([2]);
  });

  // copy-voice "In-flight labels": the participle once the answer is 200ms late,
  // the control inert and never dimmed.
  it("reads Accepting… once its answer is 200ms late, and Accept again where it stays", async () => {
    waits(version(2, NEW));
    const wait = held();
    const named = answersAccept(async () => {
      await wait.gate;
      return HttpResponse.error();
    });
    openTerms();
    await text();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(accept());
    act(() => vi.advanceTimersByTime(199));
    expect(accept()).toHaveTextContent(/^Accept$/);
    act(() => vi.advanceTimersByTime(1));
    expect(accept()).toHaveTextContent(/^Accepting…$/);
    expect(accept()).toHaveAttribute("aria-disabled", "true");
    expect(accept()).toBeEnabled();
    fireEvent.click(accept());
    vi.useRealTimers();
    wait.release();
    await screen.findByTestId("terms.text.fault");
    expect(accept()).toHaveTextContent(/^Accept$/);
    expect(accept()).not.toHaveAttribute("aria-disabled");
    expect(named).toEqual([2]);
  });

  it("left by the back arrow before its answer navigates nowhere, and still says it was accepted", async () => {
    waits(version(2, NEW));
    const wait = held();
    answersAccept(async () => {
      await wait.gate;
      return accepted();
    });
    const { rerender } = openTerms();
    await text();
    fireEvent.click(accept());
    rerender(<CarriedSnackbar />);
    wait.release();
    await waitFor(() => expect(snackbar()).toHaveTextContent("Terms accepted."));
    expect(replace).not.toHaveBeenCalled();
  });

  it("the back arrow alone accepts nothing", async () => {
    waits(version(2, NEW));
    const named = answersAccept(accepted);
    openTerms();
    await text();
    expect(screen.getByTestId("terms.header.back")).toHaveAccessibleName("Back to settings");
    fireEvent.click(screen.getByTestId("terms.header.back"));
    expect(named).toEqual([]);
    expect(screen.queryByText("Terms accepted.")).toBeNull();
  });
});

describe("a press that does not go through", () => {
  const LIMITED = "Limit reached for now. Try again in a little while.";
  const NOT_THROUGH = "That didn't go through. Try again.";

  it.each([
    { cause: "no answer", answer: () => HttpResponse.error(), line: "That didn't send. Try again." },
    { cause: "INTERNAL in the payload", answer: refusal("INTERNAL"), line: NOT_THROUGH },
    { cause: "INTERNAL on the errors array", answer: thrown("INTERNAL"), line: NOT_THROUGH },
    { cause: "the rate limit in the payload", answer: refusal("RATE_LIMITED"), line: LIMITED },
    { cause: "the rate limit on the errors array", answer: thrown("RATE_LIMITED"), line: LIMITED },
  ])("$cause: its line above Accept, which stays, the retry", async ({ answer, line }) => {
    const reads = waits(version(2, NEW));
    answersAccept(answer);
    openTerms();
    await text();
    fireEvent.click(accept());
    const fault = await screen.findByTestId("terms.text.fault");
    expect(fault).toHaveTextContent(line);
    expect(fault.textContent).toBe(line);
    expect(fault.nextElementSibling).toBe(accept());
    expect(await text()).toHaveTextContent(NEW);
    expect(reads.count).toBe(1);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText("Terms accepted.")).toBeNull();

    const named = answersAccept(accepted);
    fireEvent.click(accept());
    expect(screen.queryByTestId("terms.text.fault")).toBeNull();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
    expect(named).toEqual([2]);
  });
});

describe("a newer version announced while the page stood open", () => {
  it("takes the older one's place without a line, and Accept is for the newer", async () => {
    waits(version(2, NEW));
    const first = answersAccept(newerAnnounced);
    openTerms();
    await text();
    waits(version(3, NEWEST));
    fireEvent.click(accept());
    await waitFor(() => expect(screen.getByTestId("terms.text")).toHaveTextContent(NEWEST));
    expect(first).toEqual([2]);
    expect(screen.getByTestId("terms.text")).not.toHaveTextContent(NEW);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText("Terms accepted.")).toBeNull();

    await waitFor(() => expect(accept()).not.toHaveAttribute("aria-busy"));
    const second = answersAccept(accepted);
    fireEvent.click(accept());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
    expect(second).toEqual([3]);
  });

  it("keeps the older text and its Accept while the newer cannot be read, saying the press did not send", async () => {
    waits(version(2, NEW));
    answersAccept(newerAnnounced);
    openTerms();
    await text();
    server.use(gqlLink.query("TermsForAccount", () => HttpResponse.error()));
    fireEvent.click(accept());
    expect(await screen.findByTestId("terms.text.fault")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByTestId("terms.text")).toHaveTextContent(NEW);
    // The press again asks again, and then finds the newer text.
    waits(version(3, NEWEST));
    fireEvent.click(accept());
    await waitFor(() => expect(screen.getByTestId("terms.text")).toHaveTextContent(NEWEST));
    expect(screen.queryByTestId("terms.text.fault")).toBeNull();
  });
});

// The app's scroller is the shell's middle, never the document (`shell.tsx`),
// so the page stands in one here and every move of it is counted.
describe("where the page stands after another read (jakob 2026-12-22)", () => {
  function openScrolled(page = <TermsPage />) {
    search = new URLSearchParams("from=settings");
    const store = createTokenStore();
    store.save(SIGNED_IN);
    const host: { current: HTMLDivElement | null } = { current: null };
    renderWithProviders(
      <ScrollHostProvider value={host}>
        <div
          ref={(element) => {
            host.current = element;
          }}
        >
          {page}
        </div>
      </ScrollHostProvider>,
      { store },
    );
    let offset = 900;
    const moved = vi.fn((to: number) => {
      offset = to;
    });
    Object.defineProperty(host.current, "scrollTop", { configurable: true, get: () => offset, set: moved });
    return moved;
  }

  let windowScroll: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    windowScroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });
  afterEach(() => {
    windowScroll.mockRestore();
  });

  const settled = () => waitFor(() => expect(accept()).not.toHaveAttribute("aria-busy"));

  it("goes to the top once when a newer version takes the older one's place, the title taking the focus", async () => {
    waits(version(2, NEW));
    answersAccept(newerAnnounced);
    const moved = openScrolled();
    await text();
    expect(moved).not.toHaveBeenCalled();
    waits(version(3, NEWEST));
    accept().focus();
    fireEvent.click(accept());
    await waitFor(() => expect(screen.getByTestId("terms.text")).toHaveTextContent(NEWEST));
    await settled();
    expect(moved.mock.calls).toEqual([[0]]);
    expect(windowScroll).not.toHaveBeenCalled();
    // jakob 2026-12-23, M18: a screen reader hears the title of what it now reads.
    expect(screen.getByTestId("terms.header.title")).toHaveFocus();
  });

  it("keeps its place when the same version is read again", async () => {
    const reads = waits(version(2, NEW));
    answersAccept(newerAnnounced);
    const moved = openScrolled();
    await text();
    fireEvent.click(accept());
    await waitFor(() => expect(reads.count).toBe(2));
    await settled();
    expect(moved).not.toHaveBeenCalled();
  });

  it("keeps its place when the newer text cannot be read", async () => {
    waits(version(2, NEW));
    answersAccept(newerAnnounced);
    const moved = openScrolled();
    await text();
    server.use(gqlLink.query("TermsForAccount", () => HttpResponse.error()));
    fireEvent.click(accept());
    await screen.findByTestId("terms.text.fault");
    expect(moved).not.toHaveBeenCalled();
  });

  it("keeps its place when the read finds nothing waiting any more", async () => {
    waits(version(2, NEW));
    answersAccept(newerAnnounced);
    const moved = openScrolled();
    await text();
    waits(null);
    fireEvent.click(accept());
    await waitFor(() => expect(screen.queryByTestId("terms.text.consent")).toBeNull());
    expect(moved).not.toHaveBeenCalled();
  });

  it("does not move on an acceptance", async () => {
    waits(version(2, NEW));
    answersAccept(accepted);
    const moved = openScrolled();
    await text();
    fireEvent.click(accept());
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(moved).not.toHaveBeenCalled();
  });

  it("does not move on the Privacy Policy", async () => {
    server.use(
      gqlLink.query("LegalDocument", () =>
        HttpResponse.json({ data: { legalDocument: { ...document(version(1, OLD)), kind: "PRIVACY_POLICY" } } }),
      ),
    );
    const moved = openScrolled(<PrivacyPage />);
    expect(await screen.findByTestId("privacy.text")).toHaveTextContent(OLD);
    expect(moved).not.toHaveBeenCalled();
    expect(windowScroll).not.toHaveBeenCalled();
  });
});
