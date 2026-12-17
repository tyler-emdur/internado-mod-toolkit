// Keeps the player's own ROM in IndexedDB so they only ever pick it once,
// and carries a freshly patched build from the editor to the player.

const DB = 'internado-rom';
const STORE = 'roms';
const VERSION = 1;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Resolve only once the TRANSACTION commits, not when the request succeeds. A
// write's request can succeed while the transaction is still in flight; if the page
// then navigates (the editor goes straight to /play), the browser aborts it and the
// 64 MB build silently never lands.
function tx(mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    let result;
    req.onsuccess = () => { result = req.result; };
    t.oncomplete = () => { db.close(); resolve(result); };
    t.onerror = () => { db.close(); reject(t.error || req.error); };
    t.onabort = () => { db.close(); reject(t.error || new Error('storage transaction aborted')); };
  }));
}

/** key is 'original' (what the player supplied) or 'patched' (editor output). */
export const putRom = (key, name, bytes) =>
  tx('readwrite', (s) => s.put({ name, bytes, at: Date.now() }, key));

export const getRom = (key) => tx('readonly', (s) => s.get(key));

export const delRom = (key) => tx('readwrite', (s) => s.delete(key));
