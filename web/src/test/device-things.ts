// What one account keeps in a browser, planted and read back raw, for the
// suites that prove what a deletion removes and what it leaves. Raw on
// purpose: the reading walks every store of both databases, so a record no
// module lists any more is still seen. The seed is the fixed test seed.

import { open, STORE } from "@/lib/compose/draft-store";
import { createIdentityStore } from "@/lib/identity/store";

import { TEST_SEED } from "./key-reveal";

const IDENTITY = "cogra.identity";
const COMPOSE = "cogra.compose";

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function write(name: string, rows: readonly (readonly [store: string, key: string, value: unknown])[]) {
  const db = await openDatabase(name);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([...new Set(rows.map(([store]) => store))], "readwrite");
    for (const [store, key, value] of rows) tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
  db.close();
}

/** Both databases at the version and with the stores this build opens. */
async function created() {
  await createIdentityStore({ activeAccountId: () => null }).lockSlots();
  (await open(indexedDB)).close();
}

const bytes = (fill: number) => new Uint8Array(4).fill(fill);

function actor(seed: Uint8Array | null) {
  return { privateKey: "test key", publicKey: bytes(1), seed };
}

/** The records of `plantDeviceThings` that are the draft's tier (`draft-custody.ts`), by key. */
export function composeKeys(account: string): string[] {
  return [
    account,
    `sealed:${account}:write-1`,
    `carried:${account}:write-1`,
    `kept:${account}:post:post-1`,
    `didntSign:${account}:row-1`,
    `didntLand:${account}:post`,
  ];
}

/**
 * Plants the whole set for `account`: the key (backed: without its seed), a
 * parked backup, a handshake, the switch, the draft with its sealed copy and
 * carried expectation, a kept pick, a `Didn't sign` row and a card.
 */
export async function plantDeviceThings(
  account: string,
  { forget, backed = false }: { forget: boolean; backed?: boolean },
): Promise<void> {
  await created();
  await write(IDENTITY, [
    ["actor", account, actor(backed ? null : TEST_SEED.slice())],
    ["pendingBackup", account, bytes(2)],
    [
      "handshake",
      `${account}/write-1`,
      {
        proposal: bytes(3),
        authorPubkey: bytes(1),
        contentNonce: bytes(4),
        dependencyNonce: bytes(5),
        preSignature: bytes(6),
      },
    ],
    ["ux", account, { ephemeral: forget }],
  ]);
  await write(
    COMPOSE,
    composeKeys(account).map((key) => [STORE, key, { planted: key }] as const),
  );
}

/** A key an earlier build kept under no account's name, waiting for the account it belongs to. */
export async function plantUnnamedKey(): Promise<void> {
  await created();
  await write(IDENTITY, [["actor", "current", actor(TEST_SEED.slice())]]);
}

/** Every record either database holds under a key naming `mark`, as `store:key`, sorted. */
export async function deviceThings(mark: string): Promise<string[]> {
  await created();
  const found: string[] = [];
  for (const name of [IDENTITY, COMPOSE]) {
    const db = await openDatabase(name);
    for (const store of Array.from(db.objectStoreNames)) {
      const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
        const request = db.transaction(store, "readonly").objectStore(store).getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const key of keys.map(String)) if (key.includes(mark)) found.push(`${store}:${key}`);
    }
    db.close();
  }
  return found.sort();
}
