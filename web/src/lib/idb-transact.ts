/**
 * One transaction over one object store, resolved only on COMPLETE: a request's
 * success is not yet a written row. `body` issues the requests and answers how
 * to read their results once they are durable. The connection closes on every
 * path. `label` names the store's subject where the transaction aborts with no
 * error of its own.
 */
export function idbTransact<T>(
  opened: Promise<IDBDatabase>,
  storeName: string,
  mode: IDBTransactionMode,
  label: string,
  body: (store: IDBObjectStore) => () => T,
): Promise<T> {
  return opened.then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        try {
          const transaction = db.transaction(storeName, mode);
          const result = body(transaction.objectStore(storeName));
          transaction.oncomplete = () => {
            db.close();
            resolve(result());
          };
          transaction.onabort = () => {
            db.close();
            reject(transaction.error ?? new Error(`${label} transaction aborted`));
          };
        } catch (e) {
          db.close();
          reject(e);
        }
      }),
  );
}
