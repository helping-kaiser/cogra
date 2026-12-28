// A HOST'S SNACKBAR BELONGS TO THE ACCOUNT THAT RAISED IT (SignOutConfirm.md:41,
// :43): another account neither reads it nor presses its Undo, which acts as
// the account whose act it takes back or not at all.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useEffect, useRef } from "react";
import { beforeEach, describe, expect, it } from "vitest";

import { hidePerson, unhideFrom } from "@/lib/hidden/hide-row";
import type { HiddenPerson } from "@/lib/hidden/hidden-set";
import { useHiddenSet } from "@/lib/hidden/provider";
import { createTokenStore } from "@/lib/session/token-store";
import { Snackbar } from "@/lib/ui/snackbar";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { hiddenPage } from "@/test/hidden";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { useSavedWrites } from "./provider";
import { toggleSaved, UNDO, useHostSnack } from "./save-row";

const A = "acct-a";
const B = "acct-b";
const KEPT = "2026-10-01T00:00:00Z";
const ADA: HiddenPerson = { id: "u-ada", handle: "ada", displayName: "Ada", avatarUrl: null, redacted: false };
const JUNO: HiddenPerson = { id: "u-juno", handle: "juno", displayName: "Juno", avatarUrl: null, redacted: false };

/** Every write sent: its verb, and what it named. */
let sent: string[] = [];
beforeEach(() => {
  sent = [];
});

const bookmark = () =>
  HttpResponse.json({
    data: {
      setBookmark: {
        __typename: "SetBookmarkPayload",
        bookmark: { __typename: "BookmarkEdge", cursor: "c", bookmarkedAt: KEPT },
        userErrors: [],
      },
    },
  });

const server = startMswServer(
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: `access-${id}`,
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id },
          },
          userErrors: [],
        },
      },
    });
  }),
  gqlLink.query("HiddenActorsPage", () =>
    HttpResponse.json(hiddenPage([{ id: JUNO.id, handle: "juno", displayName: "Juno", hiddenAt: KEPT }])),
  ),
  gqlLink.mutation("HideActor", () => {
    sent.push("hide");
    return HttpResponse.json({
      data: {
        hideActor: {
          __typename: "HideActorPayload",
          hidden: { __typename: "HiddenActorEdge", hiddenAt: KEPT },
          userErrors: [],
        },
      },
    });
  }),
  gqlLink.mutation("UnhideActor", () => {
    sent.push("unhide");
    return HttpResponse.json({
      data: { unhideActor: { __typename: "UnhideActorPayload", ok: true, userErrors: [] } },
    });
  }),
  gqlLink.mutation("SetBookmark", () => {
    sent.push("keep");
    return bookmark();
  }),
  gqlLink.mutation("RemoveBookmark", () => {
    sent.push("drop");
    return HttpResponse.json({
      data: { removeBookmark: { __typename: "RemoveBookmarkPayload", ok: true, userErrors: [] } },
    });
  }),
);

/** A host as every surface is one: the acts its rows make, and its one snackbar. */
function Host({ initial }: { initial?: string }) {
  const hidden = useHiddenSet();
  const writes = useSavedWrites();
  const { snack, notify, dismiss } = useHostSnack(initial);
  return (
    <>
      <button data-testid="hide" onClick={() => hidePerson(hidden, ADA, "row", notify)} />
      <button data-testid="unhide" onClick={() => unhideFrom(hidden, JUNO, "row", notify)} />
      <button data-testid="unsave" onClick={() => toggleSaved(writes, "p1", KEPT, notify)} />
      <button data-testid="say" onClick={() => notify("Reported.")} />
      <p data-testid="hidden">{hidden.list().map(({ handle }) => handle).join(" ")}</p>
      <p data-testid="kept">{String(writes.kept("p1", KEPT))}</p>
      <Snackbar
        message={snack?.message ?? null}
        action={snack?.action}
        token={snack?.token}
        onDismiss={dismiss}
        testId="snack"
      />
    </>
  );
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

async function host() {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  renderWithProviders(<Host />, { store });
  await waitFor(() => expect(screen.getByTestId("hidden")).toHaveTextContent("juno"));
}

const press = (id: string) => fireEvent.click(screen.getByTestId(id));
const undo = () => screen.queryByRole("button", { name: UNDO });

const ACTS = [
  { act: "hide", line: "@ada is hidden.", sends: "hide", undoes: "unhide" },
  { act: "unhide", line: "@juno is unhidden.", sends: "unhide", undoes: "hide" },
  { act: "unsave", line: "Removed from Saved.", sends: "drop", undoes: "keep" },
] as const;

describe.each(ACTS)("the snackbar of an $act", ({ act: button, line, sends, undoes }) => {
  async function raised() {
    await host();
    press(button);
    expect(screen.getByTestId("snack")).toHaveTextContent(line);
    await waitFor(() => expect(sent).toEqual([sends]));
    await settle();
  }

  it("takes the act back for the account that made it", async () => {
    await raised();
    fireEvent.click(undo()!);
    await waitFor(() => expect(sent).toEqual([sends, undoes]));
    expect(undo()).toBeNull();
  });

  it("SignOutConfirm.md:41 is gone once another tab changes the account, and does not come back", async () => {
    await raised();
    switchInAnotherTab(B);
    expect(screen.queryByText(line)).toBeNull();
    expect(undo()).toBeNull();
    switchInAnotherTab(A);
    await settle();
    expect(undo()).toBeNull();
    expect(sent).toEqual([sends]);
  });

  it("its Undo does nothing before this tab hears of the change", async () => {
    await raised();
    const hear = writeFromAnotherTab(B);
    const before = [screen.getByTestId("hidden").textContent, screen.getByTestId("kept").textContent];
    fireEvent.click(undo()!);
    expect([screen.getByTestId("hidden").textContent, screen.getByTestId("kept").textContent]).toEqual(before);
    await settle();
    expect(sent).toEqual([sends]);
    hear();
    await settle();
    expect(sent).toEqual([sends]);
  });

  it("a refused Undo is never sent again as the account that came after", async () => {
    await raised();
    const refuse = (name: string, verb: string) =>
      gqlLink.mutation(name, () => {
        sent.push(verb);
        writeFromAnotherTab(B);
        return HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }] });
      });
    server.use(refuse("HideActor", "hide"), refuse("UnhideActor", "unhide"), refuse("SetBookmark", "keep"));
    fireEvent.click(undo()!);
    await waitFor(() => expect(sent).toEqual([sends, undoes]));
    await settle();
    expect(sent).toEqual([sends, undoes]);
  });

  it("offers a guest nothing once its account signed out", async () => {
    await raised();
    signOutInAnotherTab();
    expect(undo()).toBeNull();
  });
});

describe("a host's other lines", () => {
  it("SignOutConfirm.md:41 a result said to one account is not read by the next", async () => {
    await host();
    press("say");
    expect(screen.getByTestId("snack")).toHaveTextContent("Reported.");
    switchInAnotherTab(B);
    expect(screen.queryByText("Reported.")).toBeNull();
  });

  it("the next account's own line stands", async () => {
    await host();
    press("say");
    switchInAnotherTab(B);
    press("say");
    expect(screen.getByTestId("snack")).toHaveTextContent("Reported.");
  });

  it("a line the host opens with, or says as it mounts, outlives the session settling", async () => {
    const store = createTokenStore();
    store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
    function Speaks() {
      const { snack, notify } = useHostSnack();
      const said = useRef(false);
      useEffect(() => {
        if (said.current) return;
        said.current = true;
        notify("Said at mount.");
      }, [notify]);
      return <p>{snack?.message}</p>;
    }
    renderWithProviders(
      <>
        <Host initial="Published." />
        <Speaks />
      </>,
      { store, hydrate: true },
    );
    await settle();
    expect(screen.getByText("Published.")).toBeInTheDocument();
    expect(screen.getByText("Said at mount.")).toBeInTheDocument();
  });
});
