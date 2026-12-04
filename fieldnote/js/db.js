// IndexedDB 저장소. 모든 데이터는 이 기기 안에만 있다.
const DB_NAME = 'fieldnote';
const DB_VERSION = 3;

let dbPromise;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('visits')) {
        const s = db.createObjectStore('visits', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt');
        s.createIndex('placeId', 'placeId');
      }
      if (!db.objectStoreNames.contains('places')) db.createObjectStore('places', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
      // 2.0: 한 번 누르면 기록되는 카운터
      if (!db.objectStoreNames.contains('events')) {
        const s = db.createObjectStore('events', { keyPath: 'id' });
        s.createIndex('at', 'at');
      }
      if (!db.objectStoreNames.contains('shifts')) {
        const s = db.createObjectStore('shifts', { keyPath: 'id' });
        s.createIndex('start', 'start');
      }
      // 1.4: 재연락 가능 거절의 고객 연락처(본인 동의를 받은 경우만)
      if (!db.objectStoreNames.contains('contacts')) {
        const s = db.createObjectStore('contacts', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name, mode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

async function tx(names, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(names, 'readwrite');
    const stores = Object.fromEntries(names.map((n) => [n, t.objectStore(n)]));
    fn(stores);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const uid = (prefix) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// ── 기록(거절·신청) ──
export async function allEvents() {
  const list = await wrap((await store('events')).getAll());
  return list.sort((a, b) => (a.at < b.at ? 1 : -1));
}
export const getEvent = async (id) => wrap((await store('events')).get(id));
export const putEvent = async (e) => wrap((await store('events', 'readwrite')).put(e));
export const deleteEvent = async (id) => wrap((await store('events', 'readwrite')).delete(id));

// ── 근무(출근·퇴근) ──
export async function allShifts() {
  const list = await wrap((await store('shifts')).getAll());
  return list.sort((a, b) => (a.start < b.start ? 1 : -1));
}
export const putShift = async (s) => wrap((await store('shifts', 'readwrite')).put(s));
export const deleteShift = async (id) => wrap((await store('shifts', 'readwrite')).delete(id));

// ── 재연락 연락처 ──
export async function allContacts() {
  const list = await wrap((await store('contacts')).getAll());
  return list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
export const getContact = async (id) => wrap((await store('contacts')).get(id));
export const putContact = async (c) => wrap((await store('contacts', 'readwrite')).put(c));
export const deleteContactRow = async (id) => wrap((await store('contacts', 'readwrite')).delete(id));

// ── 1.0 방문 기록(옮긴 뒤에도 지우지 않고 남겨 둔다) ──
export async function allVisits() {
  const list = await wrap((await store('visits')).getAll());
  return list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}


// ── 설정(key-value) ──
export async function getKV(key, fallback = null) {
  const row = await wrap((await store('kv')).get(key));
  return row ? row.value : fallback;
}
export const setKV = async (key, value) => wrap((await store('kv', 'readwrite')).put({ key, value }));
export const delKV = async (key) => wrap((await store('kv', 'readwrite')).delete(key));

export async function bulkPut({ events = [], shifts = [], contacts = [] }) {
  await tx(['events', 'shifts', 'contacts'], (s) => {
    shifts.forEach((x) => s.shifts.put(x));
    events.forEach((x) => s.events.put(x));
    contacts.forEach((x) => s.contacts.put(x));
  });
}

export async function deleteWhere(pred) {
  const [events, shifts, contacts] = await Promise.all([allEvents(), allShifts(), allContacts()]);
  await tx(['events', 'shifts', 'contacts'], (s) => {
    events.filter(pred).forEach((x) => s.events.delete(x.id));
    shifts.filter(pred).forEach((x) => s.shifts.delete(x.id));
    contacts.filter(pred).forEach((x) => s.contacts.delete(x.id));
  });
}

export async function clearAll() {
  await tx(['visits', 'places', 'kv', 'events', 'shifts', 'contacts'], (s) => {
    s.visits.clear();
    s.places.clear();
    s.kv.clear();
    s.events.clear();
    s.shifts.clear();
    s.contacts.clear();
  });
}
