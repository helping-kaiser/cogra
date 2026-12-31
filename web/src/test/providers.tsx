// Renders a surface under the real provider stack: an injectable token
// store, a real Apollo client pointed at MSW, and the auth runtime.

import { ApolloClient, InMemoryCache } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { render } from "@testing-library/react";
import { useEffect, type ReactNode } from "react";
import { renderToString } from "react-dom/server";

import { ScriptedCeremony } from "@/app/(app)/key/held-ceremony";
import { CommentEditor } from "@/app/posts/[id]/edit/comment-editor";
import { CommentEditDoor } from "@/lib/compose/comment-edit-door";
import { createGuardedClient } from "@/lib/session/browser-guard";
import { HiddenProvider } from "@/lib/hidden/provider";
import type { KeyCeremony } from "@/lib/identity/key-ceremony";
import { RemovalProvider } from "@/lib/removal/provider";
import { SavedProvider } from "@/lib/saved/provider";
import { SessionProvider, useActiveAccountId } from "@/lib/session/provider";
import {
  readerState,
  settleReaderState,
  type ReaderAccountState,
  type ReaderState,
} from "@/lib/session/reader-state";
import { AuthRuntimeProvider } from "@/lib/session/runtime";
import { createTokenStore, type TokenStore } from "@/lib/session/token-store";
import { RegistrationProvider } from "@/lib/signing/provider";
import type { RegistrationFlow } from "@/lib/signing/registration-flow";
import type { WriteSigner } from "@/lib/signing/write-signer";
import { StanceDataProvider } from "@/lib/stance/provider";
import type { StanceData } from "@/lib/stance/stance-data";

/**
 * THE SESSION OF A TEST THAT SAYS NOTHING OF ITS READER IS A LANDED MEMBER'S:
 * a reader nobody has read yet is asked about at every press that stages
 * (`ask-reader.ts`), which is not what such a test is about. It stands for each
 * account in turn, and only while nothing else settles the reader: a mounted
 * `AccountPreferencesSync`, or the test itself, has the last word.
 */
let stood: ReaderState | null = null;

function standAsMember(account: string | null): void {
  if (account === null || (readerState().settled && readerState() !== stood)) return;
  settleReaderState("MEMBER", account);
  stood = readerState();
}

function StandingMember() {
  const account = useActiveAccountId();
  useEffect(() => standAsMember(account), [account]);
  return null;
}

export function renderWithProviders(
  ui: ReactNode,
  {
    store = createTokenStore(),
    ceremony,
    flow,
    writeSigner,
    stanceData,
    cache = new InMemoryCache(),
    hydrate = false,
    reader,
  }: {
    store?: TokenStore;
    /**
     * What the session's one account read answered (`reader-state.ts`), as the
     * root layout's `AccountPreferencesSync` publishes it — staged, since the
     * sync is not mounted here. Absent, a member's, unless the test settled
     * its own before; `UNSETTLED` leaves it unread.
     */
    reader?: ReaderAccountState | "UNSETTLED" | null;
    /**
     * Arrive cold: server-render the tree, then hydrate it, as a reload or a
     * shared link does. The first client commit then reads the session's
     * server snapshot (`resolving`), not the store — the window a surface
     * that waits for its reader must survive.
     */
    hydrate?: boolean;
    /**
     * The client's cache, for a test that needs what an earlier surface (the
     * feed) left in it before the first render. Fresh by default.
     */
    cache?: InMemoryCache;
    ceremony?: KeyCeremony;
    flow?: RegistrationFlow;
    writeSigner?: WriteSigner;
    stanceData?: StanceData;
  } = {},
) {
  if (reader === undefined) standAsMember(store.activeAccountId());
  else if (reader !== "UNSETTLED") settleReaderState(reader, store.activeAccountId());
  // The same chain the browser builds, over the injected store: which reads
  // carry the viewer's token — and whether they wait for the session to
  // settle before they go at all — is part of what a surface does.
  const client = createGuardedClient(
    store,
    "http://localhost/graphql",
    (link) => new ApolloClient({ cache, link }),
  );
  const tree = (
    <SessionProvider store={store}>
      <ApolloProvider client={client}>
        <AuthRuntimeProvider>
          <RegistrationProvider ceremony={ceremony} flow={flow} writeSigner={writeSigner}>
            <StanceDataProvider data={stanceData}>
              <SavedProvider>
                <HiddenProvider>
                  <RemovalProvider>
                    {/* The shell's door to a comment's edit off its thread (`shell.tsx`). */}
                    <CommentEditDoor editor={CommentEditor}>
                      {reader === undefined && <StandingMember />}
                      <ScriptedCeremony value={ceremony ?? null}>{ui}</ScriptedCeremony>
                    </CommentEditDoor>
                  </RemovalProvider>
                </HiddenProvider>
              </SavedProvider>
            </StanceDataProvider>
          </RegistrationProvider>
        </AuthRuntimeProvider>
      </ApolloProvider>
    </SessionProvider>
  );
  if (!hydrate) return { store, client, ...render(tree) };
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(tree);
  return { store, client, ...render(tree, { container, hydrate: true }) };
}
