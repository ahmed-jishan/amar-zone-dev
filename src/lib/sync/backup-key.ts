import type { BackupKey } from './crypto'

// IndexedDB can hold a CryptoKey without exposing its bytes. The password itself is never stored.
const DB = 'selfsync-cloud-backup', STORE = 'keys', ID = 'current'

function request<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DB, 1)
    opening.onupgradeneeded = () => { opening.result.createObjectStore(STORE) }
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      try {
        const tx = db.transaction(STORE, mode), result = run(tx.objectStore(STORE))
        // Wait for the transaction, not only the request: a write is durable after this event.
        tx.oncomplete = () => { db.close(); resolve(result.result) }
        tx.onabort = tx.onerror = () => { db.close(); reject(tx.error) }
      } catch (error) { db.close(); reject(error) }
    }
  })
}

export const backupKeyStore = {
  async load(): Promise<BackupKey | null> {
    const value = await request<BackupKey | undefined>('readonly', store => store.get(ID))
    return value?.key && value.salt && value.iterations ? value : null
  },
  async save(key: BackupKey) { await request('readwrite', store => store.put(key, ID)) },
  async clear() { await request('readwrite', store => store.delete(ID)) },
}
