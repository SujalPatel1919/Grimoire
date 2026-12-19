import Dexie from 'dexie';

export const db = new Dexie('grimoire-db');
db.version(1).stores({
  users: 'email',
  books: '++id, ownerEmail, addedAt',
  settings: 'key'
});

// ---------- password helpers (local-only v1: salted SHA-256) ----------
function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomSalt() {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return bytesToHex(arr);
}
export async function hashPassword(password, salt) {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

// ---------- users ----------
export async function createUser(name, email, password) {
  email = email.trim().toLowerCase();
  const existing = await db.users.get(email);
  if (existing) throw new Error('An account with this email already exists on this device. Try signing in.');
  const salt = randomSalt();
  const hash = await hashPassword(password, salt);
  const user = { email, name: name.trim(), salt, hash, createdAt: Date.now() };
  await db.users.add(user);
  return { email: user.email, name: user.name };
}

export async function verifyUser(email, password) {
  email = email.trim().toLowerCase();
  const user = await db.users.get(email);
  if (!user) throw new Error('No account with that email on this device. Create one — it takes a few seconds.');
  const hash = await hashPassword(password, user.salt);
  if (hash !== user.hash) throw new Error('That password doesn’t match. Try again.');
  return { email: user.email, name: user.name };
}

// ---------- books ----------
export async function addBook(book) {
  const id = await db.books.add({ ...book, addedAt: Date.now() });
  return id;
}
export async function listBooks(ownerEmail) {
  const books = await db.books.where('ownerEmail').equals(ownerEmail).toArray();
  return books.sort((a, b) => b.addedAt - a.addedAt);
}
export async function getBook(id) {
  return db.books.get(id);
}
export async function updateBook(id, patch) {
  return db.books.update(id, patch);
}
export async function deleteBook(id) {
  return db.books.delete(id);
}

// ---------- settings (per-user preferences like Spotify playlist) ----------
export async function getSetting(key, fallback = null) {
  const row = await db.settings.get(key);
  return row ? row.value : fallback;
}
export async function setSetting(key, value) {
  await db.settings.put({ key, value });
}
