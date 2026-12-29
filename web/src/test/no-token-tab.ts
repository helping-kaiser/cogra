// A TAB THAT HOLDS NO ACCESS TOKEN: freshly loaded, or back from a long sleep.
// Its session stands in the browser's storage and its first request asks the
// refresh first; these are the three ways that refresh leaves it without a
// token of the account it was asked as.

import { HttpResponse } from "msw/http";

import { createTokenStore, type TokenStore } from "@/lib/session/token-store";
import { gqlLink } from "./gql-link";

export function tabWithoutToken(account = "acct-1"): TokenStore {
  window.localStorage.setItem("cogra.activeAccount", account);
  window.localStorage.setItem("cogra.refreshToken", `refresh-${account}`);
  return createTokenStore();
}

/** The refresh gets no answer it can use; the session stands. */
export function refreshUnanswered(asked: () => void = () => {}) {
  return gqlLink.mutation("RefreshSession", () => {
    asked();
    return new HttpResponse(null, { status: 503 });
  });
}

/** The refresh ends the session. */
export function refreshEnds(asked: () => void = () => {}) {
  return gqlLink.mutation("RefreshSession", () => {
    asked();
    return HttpResponse.json({
      data: {
        refreshSession: {
          auth: null,
          userErrors: [{ code: "REFRESH_TOKEN_INVALID", message: "revoked", field: null }],
        },
      },
    });
  });
}

/** Another account signs in over the session while its refresh is out. */
export function refreshOvertaken(store: TokenStore, account = "acct-2") {
  return gqlLink.mutation("RefreshSession", () => {
    store.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });
    return new HttpResponse(null, { status: 503 });
  });
}
