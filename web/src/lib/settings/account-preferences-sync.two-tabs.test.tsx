// THE SESSION'S ONE ACCOUNT READ, IN A TAB THAT HEARS LATE. Another tab signed
// out and in as a second account before this one heard anything. The first event
// is then the refresh key's, and it already names the second account to every
// reader; the ones after it change nothing a reader sees. So the read has to go
// as the second account at that first event, or it never does.

import { screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, expect, it } from "vitest";

import { resetReaderStateForTests, useReaderState } from "@/lib/session/reader-state";
import { createTokenStore } from "@/lib/session/token-store";
import { accessTokenLasting } from "@/test/access-token";
import { writeFromAnotherTab } from "@/test/another-tab";
import { settleFetches } from "@/test/fetch";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { AccountPreferencesSync } from "./account-preferences-sync";
import { accountFilterLevel, setAccountFilterLevel, UNVEIL_LEVEL } from "./sensitive-content";

const server = startMswServer();

const A = "acct-a";
const B = "acct-b";
const TOKENS: Record<string, string> = {
  [A]: accessTokenLasting(900, { sub: A }),
  [B]: accessTokenLasting(900, { sub: B }),
};
const askedAs = (request: Request) =>
  Object.keys(TOKENS).find((id) => request.headers.get("authorization") === `Bearer ${TOKENS[id]}`) ?? "guest";

beforeEach(() => {
  window.localStorage.clear();
  resetReaderStateForTests();
  setAccountFilterLevel(null);
});

function Probe() {
  const { settled, accountState } = useReaderState();
  return <output data-testid="probe">{settled ? (accountState ?? "none") : "unsettled"}</output>;
}

it("reads as the account another tab switched to, though the refresh key is heard first", async () => {
  const asked: string[] = [];
  server.use(
    gqlLink.query("Me", ({ request }) => {
      const id = askedAs(request);
      asked.push(id);
      return HttpResponse.json({
        data: {
          me: {
            __typename: "User",
            id,
            handle: id,
            displayName: { __typename: "ModeratedText", value: id },
            actorPubkey: null,
            accountState: id === B ? "APPLICANT" : "MEMBER",
            hasReciprocated: false,
            vouchBackDismissed: false,
            invitedBy: null,
            preferences: {
              __typename: "UserPreferences",
              contentFilteringSeverityLevel: id === B ? UNVEIL_LEVEL : null,
            },
          },
        },
      });
    }),
    gqlLink.mutation("RefreshSession", () =>
      HttpResponse.json({
        data: {
          refreshSession: {
            __typename: "RefreshSessionPayload",
            auth: {
              __typename: "AuthSession",
              accessToken: TOKENS[B],
              refreshToken: `refresh-${B}`,
              user: { __typename: "User", id: B, accountFreeze: null },
            },
            userErrors: [],
          },
        },
      }),
    ),
  );
  const store = createTokenStore();
  store.save({ accessToken: TOKENS[A], refreshToken: `refresh-${A}`, accountId: A });
  renderWithProviders(
    <>
      <AccountPreferencesSync />
      <Probe />
    </>,
    { store },
  );
  await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("MEMBER"));

  const hear = writeFromAnotherTab(B, { signedOutFirst: true });
  hear(1);
  await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("APPLICANT"));
  expect(accountFilterLevel()).toBe(UNVEIL_LEVEL);

  hear();
  await settleFetches();
  expect(screen.getByTestId("probe")).toHaveTextContent("APPLICANT");
  expect(asked).toEqual([A, B]);
});
