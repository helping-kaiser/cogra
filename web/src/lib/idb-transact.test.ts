import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";

import { idbTransact } from "./idb-transact";

function opened(idb: IDBFactory = new IDBFactory()): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = idb.open("test", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("rows");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

describe("one transaction over one store", () => {
  it("answers what the body read, once it is written, and closes the connection", async () => {
    const idb = new IDBFactory();
    const db = await opened(idb);
    const close = vi.spyOn(db, "close");
    await idbTransact(Promise.resolve(db), "rows", "readwrite", "the test", (store) => {
      store.put("kept", "a");
      return () => undefined;
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(
      await idbTransact(opened(idb), "rows", "readonly", "the test", (store) => {
        const read = store.get("a");
        return () => read.result as string;
      }),
    ).toBe("kept");
  });

  it("rejects with its label where the transaction aborts without an error, and closes the connection", async () => {
    const db = await opened();
    const close = vi.spyOn(db, "close");
    await expect(
      idbTransact(Promise.resolve(db), "rows", "readwrite", "the test", (store) => {
        store.transaction.abort();
        return () => undefined;
      }),
    ).rejects.toThrow("the test transaction aborted");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("rejects with what the body threw, or what the open did, and closes the connection it had", async () => {
    const db = await opened();
    const close = vi.spyOn(db, "close");
    await expect(
      idbTransact(Promise.resolve(db), "rows", "readonly", "the test", () => {
        throw new Error("no such row");
      }),
    ).rejects.toThrow("no such row");
    expect(close).toHaveBeenCalledTimes(1);
    await expect(
      idbTransact(Promise.reject(new Error("blocked")), "rows", "readonly", "the test", () => () => undefined),
    ).rejects.toThrow("blocked");
  });
});
