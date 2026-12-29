// Session tokens per web.md § Session tokens in the browser: rotating
// refresh token in persistent storage, access token in per-tab memory.
// localStorage is the persistent half because its `storage` event
// propagates sign-out and rotation to other tabs for free.

import { safeStorage } from "@/lib/safe-storage";

export type SessionAuth = {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** The account the pair authenticates — `AuthSession.user.id`. */
  readonly accountId: string;
};

export type TokenStore = {
  /** The persisted refresh token; null when signed out. */
  refreshToken(): string | null;
  /** This tab's in-memory access token; null until a save or refresh. */
  accessToken(): string | null;
  /** When this tab received that token, by its own clock; null without one. In memory, as the token is. */
  accessReceivedAt(): number | null;
  /** The signed-in account's id; null when signed out. */
  activeAccountId(): string | null;
  /** Token presence — what the auth phase derives from (provider.tsx). */
  hasSession(): boolean;
  /** Overwrite everything; rotation replaces the stored refresh token. */
  save(auth: SessionAuth): void;
  /** Sign-out: forget the tokens and the active account. */
  clear(): void;
  /**
   * Drop the token of a session that is no longer stored, as the `storage`
   * event of the tab that ended it will: for a caller that finds the session
   * gone before the event has come. Nothing where a session stands.
   */
  dropEndedSession(): void;
  /**
   * Hear of another tab's account switch before its `storage` event has come,
   * as that event will be heard: a token of any other account than the stored
   * one is dropped, and the listeners are told.
   */
  hearSwitch(): void;
  subscribe(listener: () => void): () => void;
};

const REFRESH_KEY = "cogra.refreshToken";
const ACCOUNT_KEY = "cogra.activeAccount";

// A browser that refuses storage still gets a working tab: the pair then
// lives in memory (`safe-storage.ts`) and a reload signs out.
const storage = safeStorage();

export function createTokenStore(): TokenStore {
  let access: { readonly token: string; readonly receivedAt: number; readonly account: string } | null = null;
  const listeners = new Set<() => void>();

  const notify = () => listeners.forEach((listener) => listener());

  const stored = (key: string) => storage.getItem(key);

  const dropWithoutSession = () => {
    if (stored(REFRESH_KEY) === null) access = null;
  };

  if (typeof window !== "undefined") {
    // A refresh token stored before custody was account-keyed carries no
    // account id and is treated as absent — one re-login is the accepted
    // migration cost. IndexedDB records are untouched here; the identity
    // store adopts them once an account signs in.
    if (stored(REFRESH_KEY) !== null && stored(ACCOUNT_KEY) === null) {
      storage.removeItem(REFRESH_KEY);
    }
    if (stored(REFRESH_KEY) === null && stored(ACCOUNT_KEY) !== null) {
      storage.removeItem(ACCOUNT_KEY);
    }
    // Fires only in *other* tabs; key === null means a wholesale clear.
    window.addEventListener("storage", (event) => {
      if (event.key !== REFRESH_KEY && event.key !== ACCOUNT_KEY && event.key !== null) return;
      dropWithoutSession();
      // An account switch in another tab: this tab's access token still
      // authenticates the OLD account while everything else resolves to
      // the new one — drop it; the guard refreshes as the new account.
      if (event.key === ACCOUNT_KEY && event.oldValue !== event.newValue) access = null;
      // Any key's event can be the first to find the store naming another
      // account, and whoever is told now reads as that one.
      if (access !== null && access.account !== stored(ACCOUNT_KEY)) access = null;
      notify();
    });
  }

  return {
    refreshToken: () => stored(REFRESH_KEY),
    accessToken: () => access?.token ?? null,
    accessReceivedAt: () => access?.receivedAt ?? null,
    activeAccountId: () => stored(ACCOUNT_KEY),
    hasSession: () => stored(REFRESH_KEY) !== null,
    save(auth) {
      access = { token: auth.accessToken, receivedAt: Date.now(), account: auth.accountId };
      // Account first: no observer window ever sees a refresh token
      // without the account it belongs to.
      storage.setItem(ACCOUNT_KEY, auth.accountId);
      storage.setItem(REFRESH_KEY, auth.refreshToken);
      notify();
    },
    clear() {
      access = null;
      storage.removeItem(REFRESH_KEY);
      storage.removeItem(ACCOUNT_KEY);
      notify();
    },
    dropEndedSession() {
      if (access === null || stored(REFRESH_KEY) !== null) return;
      dropWithoutSession();
      notify();
    },
    hearSwitch() {
      if (access !== null && access.account !== stored(ACCOUNT_KEY)) access = null;
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const tokenStore: TokenStore = createTokenStore();
