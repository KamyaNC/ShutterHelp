// The private on-device gallery. Photos live in IndexedDB, so they survive a refresh
// and never leave the phone unless the person saves or shares them. Where IndexedDB
// is unavailable (e.g. some private-browsing modes) it falls back to memory.

export const MAX_PHOTOS = 60;
const DB = 'shutterhelp';
const STORE = 'photos';

let nextId = 1;
const newId = () => `${Date.now().toString(36)}-${(nextId++).toString(36)}`;

/** @typedef {{id:string, blob:Blob, createdAt:number, look?:string, scene?:string}} Photo */

export function createMemoryGallery(max = MAX_PHOTOS) {
  let photos = [];
  return {
    persistent: false,
    async list() {
      return photos.slice();
    },
    async add(blob, meta = {}) {
      const photo = { id: newId(), blob, createdAt: Date.now(), ...meta };
      photos = [photo, ...photos].slice(0, max);
      return photo;
    },
    async remove(id) {
      photos = photos.filter((p) => p.id !== id);
    },
  };
}

const req = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('blocked'));
  });
}

/** @returns {Promise<{persistent:boolean, list():Promise<Photo[]>, add(blob:Blob, meta?:object):Promise<Photo>, remove(id:string):Promise<void>}>} */
export async function openGallery(max = MAX_PHOTOS) {
  let db;
  try {
    if (!globalThis.indexedDB) throw new Error('no indexeddb');
    db = await openDb();
  } catch {
    return createMemoryGallery(max);
  }
  const store = (mode) => db.transaction(STORE, mode).objectStore(STORE);
  const list = async () => (await req(store('readonly').getAll())).sort((a, b) => b.createdAt - a.createdAt);
  return {
    persistent: true,
    list,
    async add(blob, meta = {}) {
      const photo = { id: newId(), blob, createdAt: Date.now(), ...meta };
      await req(store('readwrite').put(photo));
      const all = await list();
      await Promise.all(all.slice(max).map((p) => req(store('readwrite').delete(p.id))));
      return photo;
    },
    async remove(id) {
      await req(store('readwrite').delete(id));
    },
  };
}
