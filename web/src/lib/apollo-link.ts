// The browser's request chain, in one place so the app and the tests
// that stand in for it send the same thing. What rides every call is
// this tab's access token, and it is held in memory — a tab that has
// not signed in or refreshed yet has none, and its requests go out
// anonymous. Server-side answers to those are viewer-shaped nulls, not
// errors, so which reads carry the header is a correctness question and
// belongs where both sides can see it. A token the server no longer honours
// is another matter: every operation outside the way back in is refused.
//
// WHICH IS WHY NOTHING LEAVES THIS TAB BEFORE THE SESSION HAS SETTLED. A
// freshly loaded page holds no access token at all — the refresh token sits in
// localStorage, but the access token is minted by a refresh — so every read a
// surface starts on mount would otherwise go out anonymous and be answered
// with the guest's view: the borrowed-view band under a stranger's name, a
// listing without the reader's own pending writes. Those answers are
// viewer-shaped nulls rather than refusals, so the guard never sees an
// UNAUTHENTICATED to replay and nothing refetches when the token lands. The
// gate below is the whole tab's version of the rule the uploads already
// follow: settle the session first, then send.
//
// A TOKEN PAST ITS LIFETIME IS REFRESHED HERE TOO, so an old tab's reads and
// uploads leave once, with a token that holds, instead of coming back refused.
// What was asked as its account stops here where that refresh left the account
// without its session: only an operation no account asks goes on
// (`ASKED_AS_NOBODY`). A tab that held no token at all has nothing to judge
// by, so a read whose null would be taken for a fact about the account carries
// `ASKED_AS_ACCOUNT`, and goes as that account or not at all.
//
// THE TOKEN IN HAND CAN BE ANOTHER ACCOUNT'S. Another tab's switch is in the
// store before this tab hears of it and drops its token, and the server answers
// as whoever the token names. So a query whose token names another account than
// the store does is not sent (`answeredAsSender`).
//
// SETTLED IS NOT SIGNED IN. `prime` resolves three ways and all three are
// settlements — a token already in hand, a refresh that produced one, and a
// refresh that could not run or did not succeed. After the last the request
// goes out as the tab then stands: anonymous where it held no token, with
// the old one where the refresh got no answer. A
// signed-out visitor pays no network for it: priming asks the refresher,
// which reads the stored refresh token synchronously and answers false, so
// the gate costs a guest microtasks and nothing more.
//
// THE REFRESH ITSELF IS THE ONE OPERATION THAT MUST NOT WAIT — it is what
// readiness resolves to, so waiting for readiness would be waiting for
// itself. It carries `SKIP_SESSION_READINESS`, and it is the only thing that
// does.
//
// THE TERMINATING LINK CARRIES UPLOADS. `uploadMedia` takes the bytes as an
// `Upload` scalar, which on the wire is a GraphQL multipart request — a
// `multipart/form-data` POST whose `operations` field holds the operation with
// the file replaced by null, whose `map` field says where each file belongs,
// and whose remaining fields are the files themselves
// (https://github.com/jaydenseric/graphql-multipart-request-spec).
//
// Apollo Client does not build that request: "Apollo Client doesn't support a
// file upload feature out of the box… you will have to set Apollo Client up
// manually with a 3rd party package", and the package its own documentation
// names is `apollo-upload-client`
// (https://www.apollographql.com/docs/react/data/file-uploads). So the
// terminating link is that package's `UploadHttpLink` rather than `HttpLink`:
// it sends a plain POST for every operation whose variables hold no file, and
// switches to the multipart encoding only when one does — which means every
// existing call keeps its current shape on the wire.
//
// EVERY REQUEST IT MAKES IS BOUNDED. Its `fetch` is `boundedFetch`: an
// operation with nothing moving for the idle bound ends as no answer, the
// upload included (`api/bounded-fetch.ts`).

import { ApolloLink } from "@apollo/client";
import { SetContextLink } from "@apollo/client/link/context";
import UploadHttpLink from "apollo-upload-client/UploadHttpLink.mjs";
import { OperationTypeNode } from "graphql";
import { map, tap, throwError } from "rxjs";

import { boundedFetch } from "@/lib/api/bounded-fetch";
import { accountOf } from "@/lib/session/access-expiry";
import { ACCOUNT_FROZEN, watchFreeze } from "@/lib/session/account-freeze";
import { AskerGone } from "@/lib/session/guard";
import type { TokenStore } from "@/lib/session/token-store";

/**
 * Settle this tab's session — a token in hand that is not past its lifetime,
 * or the knowledge that there is none to have; a rejection is a request that
 * must not leave. `SessionGate.ready` is the implementation; the link takes it
 * as a function because the guard refreshes *through* the client whose chain
 * this is (`session/browser-guard.ts` ties the knot).
 */
export type SessionReadiness = (asNobody: boolean, askedBy: string | true | null) => Promise<void>;

/** Marks the refresh mutation, the one operation the readiness gate lets by. */
export const SKIP_SESSION_READINESS = "cograSkipSessionReadiness";

/**
 * Marks an operation no account asks: the way back in, the steps a mailed or
 * shared link opens, the documents anybody reads. The server answers these
 * whatever token rides along (`OPEN`, `crates/api/src/bearer_gate.rs`), so
 * they wait on the gate and then go whoever stands. No other operation may
 * carry it, nor an open one that an account's act depends on: the host key is
 * read inside a signing, which has to stop with its account.
 */
export const ASKED_AS_NOBODY = "cograAskedAsNobody";

/**
 * Marks a read of an account's own things whose null the reader takes for a
 * fact (a staged write that is gone, a profile that is not there): the account
 * asked after, or `true` for the one standing as it is asked. The server gives
 * a visitor null too, so the gate sends such a read with that account's token
 * or not at all. Every other read goes unmarked, a visitor's page among them.
 */
export const ASKED_AS_ACCOUNT = "cograAskedAsAccount";

/**
 * An access token the operation carries INSTEAD of the tab's — the device
 * lock's calls made around a session the store does not hold: the sign-in's
 * release, which runs before the fresh pair is committed, and the lock's
 * revoke, which runs after the pair was cleared (sign-out-custody §3.5). Such
 * a call also skips the readiness gate, since the session it rides is not the
 * tab's to settle.
 */
export const EXPLICIT_ACCESS_TOKEN = "cograExplicitAccessToken";

/**
 * The account the attached token names, left by `authorizedLink` for
 * `answeredAsSender` and `freezeWitness`. Absent where nobody asks it of the
 * token: an operation without the tab's own, or one no account asks; null where
 * it does not say.
 */
const TOKEN_ACCOUNT = "cograTokenAccount";

export function authorizedLink(
  store: TokenStore,
  uri: string,
  ready: SessionReadiness,
): ApolloLink {
  const authLink = new SetContextLink(async (prevContext) => {
    const explicit: unknown = prevContext[EXPLICIT_ACCESS_TOKEN];
    if (typeof explicit === "string") {
      return { headers: { ...prevContext.headers, authorization: `Bearer ${explicit}` } };
    }
    const asNobody = prevContext[ASKED_AS_NOBODY] === true;
    if (prevContext[SKIP_SESSION_READINESS] !== true) {
      const askedBy: unknown = prevContext[ASKED_AS_ACCOUNT];
      await ready(
        asNobody,
        askedBy === true || typeof askedBy === "string" ? askedBy : null,
      );
    }
    const accessToken = store.accessToken();
    if (accessToken === null) return {};
    return {
      headers: { ...prevContext.headers, authorization: `Bearer ${accessToken}` },
      ...(asNobody ? {} : { [TOKEN_ACCOUNT]: accountOf(accessToken) }),
    };
  });
  return ApolloLink.from([
    authLink,
    freezeWitness(store),
    answeredAsSender(store),
    new UploadHttpLink({ uri, fetch: boundedFetch() }),
  ]);
}

/**
 * The writes a mailed link stands behind: their ACCOUNT_FROZEN is about the
 * account behind the LINK, "whoever opens them" (auth.md "A frozen account"),
 * so it says nothing about the account signed in here.
 */
const MAILED_LINK_WRITES: ReadonlySet<string> = new Set(["VerifyEmail", "ConfirmAccountDeletion"]);

type FreezeCarrier = { id?: string; accountFreeze?: unknown } | null | undefined;

/**
 * THE ONE PLACE THAT HEARS A FREEZE OVER GRAPHQL. Every answer passes here, so
 * no surface asks: a user of the viewer's own carrying `accountFreeze` says
 * what stands, and an ACCOUNT_FROZEN refuses the account the request went out
 * as: the one its token names, or the active one where the token does not say.
 * The answer itself goes on untouched — the write that met the refusal fails as
 * it would have, keeping what it keeps.
 *
 * What lands after the account's session ended here says nothing either: a
 * late read is refused below (`answeredAsSender`), a late write is asked. Only
 * the sign-in speaks of an account that is not the active one yet.
 */
function freezeWitness(store: TokenStore): ApolloLink {
  return new ApolloLink((operation, forward) => {
    const watch = watchFreeze();
    const { [EXPLICIT_ACCESS_TOKEN]: explicit, [TOKEN_ACCOUNT]: named } = operation.getContext();
    const sentAs =
      typeof explicit === "string" || MAILED_LINK_WRITES.has(operation.operationName ?? "")
        ? null
        : typeof named === "string"
          ? named
          : store.activeAccountId();
    return forward(operation).pipe(
      tap((result) => {
        const data = result.data as
          | {
              me?: FreezeCarrier;
              logIn?: { auth?: { user?: FreezeCarrier } | null } | null;
              refreshSession?: { auth?: { user?: FreezeCarrier } | null } | null;
            }
          | null
          | undefined;
        const active = store.activeAccountId();
        const signedIn = data?.logIn?.auth?.user;
        if (typeof signedIn?.id === "string") watch.told(signedIn.id, signedIn.accountFreeze);
        for (const user of [data?.me, data?.refreshSession?.auth?.user]) {
          if (user?.id !== undefined && user.id === active) watch.told(active, user.accountFreeze);
        }
        const refusal = result.errors?.find((error) => error.extensions?.code === ACCOUNT_FROZEN);
        if (refusal !== undefined && sentAs !== null && sentAs === active) {
          watch.refused(sentAs, refusal.extensions?.accountFreeze);
        }
      }),
    );
  });
}

/**
 * A READ'S ANSWER BELONGS TO THE ACCOUNT IT WAS SENT AS: the one its token
 * names, or the active one where the token does not say or none rides along.
 * While the store names another, or nobody, the read is not sent. It is refused
 * as the gate refuses one whose account was replaced behind an expired token
 * (`guard.ts`), and not sent as the account that stands: whoever asked may be
 * the first account's page, and would file the answer under it.
 *
 * It is asked again as the answer comes. The account boundary
 * empties the cache (`session/browser-guard.ts`), and a read already on the
 * wire when it does would otherwise land afterwards and write the ended
 * account's answer back. So a query answered after the active account moved
 * is refused here, before the cache sees it — the same refusal Apollo's own
 * `clearStore` gives a read in flight. It sits after the session gate, so a
 * read the gate lets go through a refused refresh, from a tab that held no
 * token or marked `ASKED_AS_NOBODY`, is sent, and answered, as the guest it
 * then is. Mutations pass: an act the server took is the caller's to hear.
 */
function answeredAsSender(store: TokenStore): ApolloLink {
  return new ApolloLink((operation, forward) => {
    if (operation.operationType !== OperationTypeNode.QUERY) return forward(operation);
    const standing = store.activeAccountId();
    const named: unknown = operation.getContext()[TOKEN_ACCOUNT];
    const sentAs = typeof named === "string" ? named : standing;
    if (sentAs !== standing) return throwError(() => new AskerGone(standing !== null));
    return forward(operation).pipe(
      map((result) => {
        if (store.activeAccountId() !== sentAs) {
          throw new Error("answered after the account it was sent as ended");
        }
        return result;
      }),
    );
  });
}
