import './style.css';
import './hero64.css';
import { db, createUser, verifyUser, addBook, listBooks, getBook, updateBook, deleteBook, getSetting, setSetting } from './db.js';
import { loadPdf, renderPage, unloadPdf } from './pdf.js';
import { Reader } from './reader.js';
import { music, parseSpotifyUrl, spotifyEmbedUrl } from './music.js';
import { generateSamplePdfBlob } from './sample.js';

const $ = (id) => document.getElementById(id);
const prettyTitle = (name) =>
  name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled book';
const formatSize = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
const firstName = (name) => (name || '').trim().split(/\s+/)[0] || 'reader';

// ---------------- toasts ----------------
function toast(msg, type = '') {
  const box = $('toasts');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .3s ease';
    setTimeout(() => el.remove(), 320);
  }, 3400);
}

// ---------------- confirm modal ----------------
let confirmResolver = null;
function confirmAction(title, text, yesLabel = 'Yes') {
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmYesBtn').textContent = yesLabel;
  $('confirmModal').classList.remove('hidden');
  return new Promise((resolve) => { confirmResolver = resolve; });
}
function closeConfirm(value) {
  $('confirmModal').classList.add('hidden');
  if (confirmResolver) confirmResolver(value);
  confirmResolver = null;
}
$('confirmYesBtn').addEventListener('click', () => closeConfirm(true));
$('confirmNoBtn').addEventListener('click', () => closeConfirm(false));
$('confirmModal').addEventListener('click', (e) => { if (e.target.id === 'confirmModal') closeConfirm(false); });

// ---------------- state ----------------
let sessionType = 'none'; // 'user' | 'guest'
let currentUser = null; // {email,name}
let userBooks = [];
let guestBook = null; // ephemeral, in-memory only
let guestSpotifyUrl = '';
let shouldSaveGuestOnAuth = false;
let pendingBookmarkPage = null;
let authFlipping = false;
let libraryFilter = 'all'; // all | reading | finished | bookmarks

const isGuest = () => sessionType === 'guest';

// ---------------- reader ----------------
const reader = new Reader({
  toast,
  onFlip(direction) {
    music.playPageTurn(direction);
  },
  onProgress(page) {
    if (!reader.book) return;
    if (reader.book.isGuest) {
      if (guestBook) guestBook.lastPage = page;
    } else {
      updateBook(reader.book.id, { lastPage: page }).catch(() => {});
    }
  },
  onBookmarks(arr) {
    if (!reader.book) return;
    if (!reader.book.isGuest) updateBook(reader.book.id, { bookmarks: arr }).catch(() => {});
  },
  onLighting(val) {
    if (!reader.book) return;
    if (reader.book.isGuest) {
      if (guestBook) guestBook.lighting = val;
    } else {
      updateBook(reader.book.id, { lighting: val }).catch(() => {});
    }
  },
  onBookmarkGate(page) {
    pendingBookmarkPage = page;
    shouldSaveGuestOnAuth = true;
    showGate(
      'Save this bookmark?',
      'Bookmarks, saved progress and a permanent library need a free local account. Create one and this book — with your place and bookmark — comes with you.'
    );
  }
});

// ---------------- view switching + landing meadow ----------------
let meadowCleanup = null;
let meadowLoading = false;

async function mountLandingMeadow() {
  if (meadowCleanup || meadowLoading) return;
  const host = $('meadowHost');
  if (!host) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  meadowLoading = true;
  try {
    const mod = await import('./meadow.ts');
    if ($('authView').classList.contains('hidden')) return; // user already moved on
    meadowCleanup = mod.mountStillSunsetMeadow(host, {
      sky: { top: '#FFFFFF', horizon: '#F8B9A4', glow: '#FFD9A8' },
      haze: 4,
      speed: 20,
      hover: 20,
      cloudSpeed: 6
    });
  } catch (err) {
    console.warn('Landing meadow unavailable:', err);
  } finally {
    meadowLoading = false;
  }
}

function unmountLandingMeadow() {
  if (meadowCleanup) {
    try { meadowCleanup(); } catch (_) {}
    meadowCleanup = null;
  }
  const host = $('meadowHost');
  if (host) host.innerHTML = '';
}

function showView(name) {
  $('authView').classList.toggle('hidden', name !== 'auth');
  $('appView').classList.toggle('hidden', name !== 'library');
  $('readerView').classList.toggle('hidden', name !== 'reader');
  if (name === 'auth') mountLandingMeadow();
  else { closeAuthModal(); unmountLandingMeadow(); }
}

// ---------------- auth card flip ----------------
function showAuthForm(mode, animate = true) {
  const signin = $('signinForm');
  const signup = $('signupForm');
  const isSigninVisible = !signin.classList.contains('hidden');
  if (mode === 'signin' && isSigninVisible) return;
  if (mode === 'signup' && !isSigninVisible) return;
  const swap = () => {
    signin.classList.toggle('hidden', mode !== 'signin');
    signup.classList.toggle('hidden', mode !== 'signup');
    const target = mode === 'signin' ? $('siEmail') : $('suName');
    if (target) target.focus({ preventScroll: true });
  };
  if (!animate || authFlipping) { swap(); return; }
  authFlipping = true;
  const card = $('authCard');
  card.classList.remove('flipping');
  void card.offsetWidth;
  card.classList.add('flipping');
  setTimeout(() => {
    swap();
    setTimeout(() => { card.classList.remove('flipping'); authFlipping = false; }, 330);
  }, 315);
}
document.querySelectorAll('[data-goto]').forEach((btn) => {
  btn.addEventListener('click', () => showAuthForm(btn.dataset.goto));
});

// ---------------- guest gate ----------------
function showGate(title, text) {
  $('gateTitle').textContent = title || 'Save this book?';
  $('gateText').textContent = text || 'Guests can read for this session, but saving books, progress and bookmarks needs a free local account. Sign up and this book comes with you.';
  $('gateModal').classList.remove('hidden');
}
function hideGate() {
  $('gateModal').classList.add('hidden');
}
$('gateCloseBtn').addEventListener('click', () => {
  hideGate();
  shouldSaveGuestOnAuth = false;
  pendingBookmarkPage = null;
});
$('gateModal').addEventListener('click', (e) => { if (e.target.id === 'gateModal') $('gateCloseBtn').click(); });
$('gateSignupBtn').addEventListener('click', () => goToAuthFromGate('signup'));
$('gateSigninBtn').addEventListener('click', () => goToAuthFromGate('signin'));

function goToAuthFromGate(mode) {
  hideGate();
  music.stopAll();
  $('rainToggle').checked = false;
  $('softMusicToggle').checked = false;
  reader.close();
  localStorage.removeItem('grimoire-session');
  sessionType = 'none';
  currentUser = null;
  showView('auth');
  showAuthForm(mode, true);
}

// ---------------- session / auth success ----------------
function saveSession(data) {
  localStorage.setItem('grimoire-session', JSON.stringify(data));
}

async function onAuthSuccess(user) {
  currentUser = user;
  sessionType = 'user';
  saveSession({ type: 'user', email: user.email, name: user.name });
  if (guestBook && shouldSaveGuestOnAuth) {
    await convertGuestBookToLibrary();
  }
  shouldSaveGuestOnAuth = false;
  pendingBookmarkPage = null;
  await enterLibrary();
  toast(`Welcome${user.name ? ', ' + firstName(user.name) : ''} — your library is ready.`);
}

async function convertGuestBookToLibrary() {
  const gb = guestBook;
  const bookmarks = new Set(gb.bookmarks || []);
  if (pendingBookmarkPage) bookmarks.add(pendingBookmarkPage);
  try {
    await importBlobToLibrary(gb.blob, {
      title: gb.title,
      author: gb.author || '',
      lastPage: gb.lastPage || 1,
      bookmarks: [...bookmarks],
      lighting: gb.lighting || 'parchment'
    });
    unloadPdf(`guest-${gb.sessionId}`);
    guestBook = null;
    toast('Your guest book was saved to your library.');
  } catch (e) {
    console.error(e);
    toast('Signed in, but your guest book could not be saved automatically.', 'error');
  }
}

$('signinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('signinError');
  err.textContent = '';
  try {
    const user = await verifyUser($('siEmail').value, $('siPassword').value);
    $('siPassword').value = '';
    await onAuthSuccess(user);
  } catch (ex) {
    err.textContent = ex.message;
  }
});

$('signupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('signupError');
  err.textContent = '';
  const name = $('suName').value.trim();
  const email = $('suEmail').value.trim();
  const pw = $('suPassword').value;
  const confirm = $('suConfirm').value;
  if (name.length < 2) return (err.textContent = 'Please tell us your name (or a nickname).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return (err.textContent = 'That email doesn’t look quite right.');
  if (pw.length < 6) return (err.textContent = 'Password needs at least 6 characters.');
  if (pw !== confirm) return (err.textContent = 'Passwords don’t match yet.');
  try {
    const user = await createUser(name, email, pw);
    $('suPassword').value = '';
    $('suConfirm').value = '';
    await onAuthSuccess(user);
  } catch (ex) {
    err.textContent = ex.message;
  }
});

$('demoBtn').addEventListener('click', async () => {
  const err = $('signinError');
  err.textContent = '';
  try {
    let user;
    try {
      user = await createUser('Demo Reader', 'demo@grimoire.local', 'demo1234');
    } catch (_) {
      user = await verifyUser('demo@grimoire.local', 'demo1234');
    }
    await onAuthSuccess(user);
  } catch (ex) {
    err.textContent = ex.message;
  }
});

$('guestBtn').addEventListener('click', async () => {
  sessionType = 'guest';
  currentUser = null;
  saveSession({ type: 'guest' });
  await enterLibrary();
  toast('Guest mode: import one book to read now. Sign up any time to save it.');
});

// landing hero CTAs
const landingGuestBtn = $('landingGuestBtn');
if (landingGuestBtn) landingGuestBtn.addEventListener('click', () => $('guestBtn').click());
function openAuthModal() {
  const modal = $('authModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => {
    const target = $('signinForm').classList.contains('hidden') ? $('suName') : $('siEmail');
    if (target) target.focus({ preventScroll: true });
  }, 380);
}
function closeAuthModal() {
  const modal = $('authModal');
  if (modal) modal.classList.add('hidden');
  document.body.style.overflow = '';
}
['landingStartBtn', 'landingNavCta'].forEach((id) => {
  const el = $(id);
  if (el) el.addEventListener('click', (e) => { e.preventDefault(); openAuthModal(); });
});
document.querySelectorAll('.hero-64 a[href="#authCardWrap"]').forEach((a) => {
  a.addEventListener('click', (e) => { e.preventDefault(); openAuthModal(); });
});
const authModalClose = $('authModalClose');
if (authModalClose) authModalClose.addEventListener('click', closeAuthModal);
const authModalBackdrop = $('authModalBackdrop');
if (authModalBackdrop) authModalBackdrop.addEventListener('click', closeAuthModal);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAuthModal(); });

$('logoutBtn').addEventListener('click', async () => {
  if (!isGuest()) {
    const ok = await confirmAction('Sign out?', 'Your books and progress stay saved on this device for next time.', 'Sign out');
    if (!ok) return;
  }
  signOutToAuth();
});

function signOutToAuth() {
  music.stopAll();
  reader.close();
  if (guestBook) {
    unloadPdf(`guest-${guestBook.sessionId}`);
    guestBook = null;
  }
  shouldSaveGuestOnAuth = false;
  pendingBookmarkPage = null;
  currentUser = null;
  sessionType = 'none';
  localStorage.removeItem('grimoire-session');
  $('logoutBtn').textContent = 'Sign out';
  showView('auth');
  showAuthForm('signin', false);
}

// ---------------- library ----------------
async function enterLibrary() {
  $('guestBadge').classList.toggle('hidden', !isGuest());
  $('userChip').textContent = isGuest()
    ? 'Guest reader'
    : `${currentUser ? currentUser.name : ''}`;
  $('logoutBtn').textContent = isGuest() ? 'Exit guest' : 'Sign out';
  $('libraryGreeting').textContent = isGuest()
    ? 'Your library'
    : `${currentUser ? firstName(currentUser.name) : ''}’s library`;
  if (!isGuest() && currentUser) {
    userBooks = await listBooks(currentUser.email);
  } else {
    userBooks = [];
  }
  showView('library');
  renderLibrary();
  window.scrollTo({ top: 0 });
}

function bookmarkCountOf(b) {
  if (!b.bookmarks) return 0;
  return Array.isArray(b.bookmarks) ? b.bookmarks.length : (b.bookmarks.size || 0);
}
function progressPctOf(b) {
  return b.pages ? ((b.lastPage || 1) / b.pages) * 100 : 0;
}
function matchesFilter(b) {
  if (libraryFilter === 'reading') return (b.lastPage || 1) > 1 && progressPctOf(b) < 100;
  if (libraryFilter === 'finished') return progressPctOf(b) >= 100;
  if (libraryFilter === 'bookmarks') return bookmarkCountOf(b) > 0;
  return true;
}

function sortedBooks() {
  const q = $('searchInput').value.trim().toLowerCase();
  const sort = $('sortSelect').value;
  let list = [...userBooks];
  if (sort === 'title') list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  else if (sort === 'progress') list.sort((a, b) => ((b.lastPage || 1) / (b.pages || 1)) - ((a.lastPage || 1) / (a.pages || 1)));
  else list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)); // recent (db order)
  if (q) list = list.filter((b) => `${b.title} ${b.author || ''}`.toLowerCase().includes(q));
  list = list.filter(matchesFilter);
  // guest pseudo-book first (when it matches search + filter)
  if (guestBook && matchesFilter(guestBook) && (!q || `${guestBook.title} ${guestBook.author || ''}`.toLowerCase().includes(q))) {
    list = [guestBook, ...list];
  }
  return list;
}

function renderLibrary() {
  const grid = $('booksGrid');
  grid.innerHTML = '';
  const books = sortedBooks();

  const totalPages = userBooks.reduce((s, b) => s + (b.pages || 0), 0);
  $('libraryStats').textContent = isGuest()
    ? (guestBook ? '1 book this session (not saved)' : 'Guest session')
    : `${userBooks.length} book${userBooks.length === 1 ? '' : 's'}${totalPages ? ` • ${totalPages} pages` : ''}`;

  // sidebar filter counts (guest session book included)
  const allForCounts = guestBook ? [...userBooks, guestBook] : userBooks;
  const setCount = (id, n) => { const el = $(id); if (el) el.textContent = String(n); };
  setCount('countAll', allForCounts.length);
  setCount('countReading', allForCounts.filter((b) => (b.lastPage || 1) > 1 && progressPctOf(b) < 100).length);
  setCount('countFinished', allForCounts.filter((b) => progressPctOf(b) >= 100).length);
  setCount('countBookmarks', allForCounts.filter((b) => bookmarkCountOf(b) > 0).length);

  $('emptyState').classList.toggle('hidden', books.length !== 0);

  for (const book of books) {
    grid.appendChild(bookCard(book));
  }
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function bookCard(book) {
  const guest = !!book.isGuest;
  const card = el('article', 'book-card');

  const cover = el('div', 'book-cover');
  if (guest) cover.appendChild(el('span', 'session-tag', 'SESSION ONLY'));
  if (book.cover) {
    const img = el('img');
    img.src = book.cover;
    img.alt = '';
    cover.appendChild(img);
  } else {
    cover.appendChild(el('span', 'book-cover-fallback', (book.title || 'B').charAt(0).toUpperCase()));
  }
  cover.title = 'Open book';
  cover.addEventListener('click', () => openBook(book));
  card.appendChild(cover);

  const body = el('div', 'book-card-body');
  body.appendChild(el('h3', null, book.title || 'Untitled'));
  const pages = book.pages || book.totalPages || 0;
  body.appendChild(el('p', 'book-meta', [book.author, pages ? `${pages} pages` : '', formatSize(book.size)].filter(Boolean).join(' • ')));

  const pct = pages ? Math.min(100, Math.round(((book.lastPage || 1) / pages) * 100)) : 0;
  const track = el('div', 'progress-track');
  const fill = el('div', 'progress-fill');
  fill.style.width = `${pct}%`;
  track.appendChild(fill);
  body.appendChild(track);
  const bmCount = book.bookmarks ? book.bookmarks.size || book.bookmarks.length : 0;
  body.appendChild(el('p', 'book-meta', bmCount ? `${pct}% read • 🔖 ${bmCount} bookmark${bmCount > 1 ? 's' : ''}` : `${pct}% read`));

  const actions = el('div', 'book-actions');
  const readBtn = el('button', 'btn-primary', pct > 0 ? 'Continue →' : 'Read →');
  readBtn.addEventListener('click', () => openBook(book));
  actions.appendChild(readBtn);

  if (guest) {
    const saveBtn = el('button', 'mini-btn', 'Save 🔐');
    saveBtn.addEventListener('click', () => {
      shouldSaveGuestOnAuth = true;
      pendingBookmarkPage = null;
      showGate('Save this book to your library?', 'Create a free local account and this book, your current page and bookmarks will be saved on this PC.');
    });
    actions.appendChild(saveBtn);
  } else {
    const renameBtn = el('button', 'mini-btn', 'Rename');
    renameBtn.addEventListener('click', async () => {
      const name = window.prompt('Rename this book:', book.title || '');
      if (name && name.trim()) {
        await updateBook(book.id, { title: name.trim() });
        await enterLibrary();
      }
    });
    actions.appendChild(renameBtn);
  }

  if (!guest) {
    const delBtn = el('button', 'mini-btn danger', 'Delete');
    delBtn.addEventListener('click', async () => {
      const ok = await confirmAction('Remove this book?', `“${book.title}” will be removed from your library on this device.`, 'Remove');
      if (!ok) return;
      unloadPdf(`book-${book.id}`);
      await deleteBook(book.id);
      await enterLibrary();
      toast('Book removed from your library.');
    });
    actions.appendChild(delBtn);
  } else {
    const delBtn = el('button', 'mini-btn danger', 'Discard');
    delBtn.addEventListener('click', async () => {
      const ok = await confirmAction('Discard this session book?', 'This book is not saved anywhere — discarding closes it for this session.', 'Discard');
      if (!ok) return;
      unloadPdf(`guest-${book.sessionId}`);
      guestBook = null;
      renderLibrary();
    });
    actions.appendChild(delBtn);
  }

  body.appendChild(actions);
  card.appendChild(body);
  return card;
}

$('searchInput').addEventListener('input', renderLibrary);
$('sortSelect').addEventListener('change', renderLibrary);
document.querySelectorAll('.nav-item[data-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    libraryFilter = btn.dataset.filter;
    document.querySelectorAll('.nav-item[data-filter]').forEach((b) => b.classList.toggle('active', b === btn));
    renderLibrary();
  });
});

// ---------------- importing ----------------
async function makeCover(docKey) {
  try {
    return await renderPage(docKey, 1, 520, 'image/jpeg');
  } catch (_) {
    return null;
  }
}

async function importBlobToLibrary(blob, overrides = {}) {
  const tempKey = `import-${crypto.randomUUID()}`;
  const info = await loadPdf(tempKey, blob);
  const title = overrides.title || info.title || prettyTitle(blob.name || 'Untitled book');
  const book = {
    ownerEmail: currentUser.email,
    title,
    author: overrides.author ?? info.author ?? '',
    size: blob.size || 0,
    pages: info.totalPages,
    cover: null,
    lastPage: overrides.lastPage || 1,
    bookmarks: overrides.bookmarks || [],
    lighting: overrides.lighting || 'parchment',
    blob
  };
  const id = await addBook(book);
  const cover = await makeCover(tempKey);
  if (cover) await updateBook(id, { cover });
  unloadPdf(tempKey);
  return getBook(id);
}

async function createGuestBook(blob, fallbackTitle) {
  const sessionId = crypto.randomUUID();
  const key = `guest-${sessionId}`;
  const info = await loadPdf(key, blob);
  const cover = await makeCover(key);
  return {
    sessionId,
    isGuest: true,
    title: (fallbackTitle || info.title || prettyTitle(blob.name || 'Untitled')) ,
    author: info.author || '',
    size: blob.size || 0,
    pages: info.totalPages,
    cover,
    blob,
    lastPage: 1,
    bookmarks: new Set(),
    lighting: 'parchment'
  };
}

async function handleFiles(fileList) {
  const files = [...fileList].filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  if (!files.length) {
    toast('Please choose a PDF file.', 'error');
    return;
  }
  if (isGuest()) {
    if (guestBook) {
      shouldSaveGuestOnAuth = true;
      showGate('One book per guest session', 'Guests can read one book at a time without an account. Create a free local account to keep this book and add more to your library.');
      return;
    }
    try {
      guestBook = await createGuestBook(files[0]);
      if (files.length > 1) toast('Guest mode keeps the first book for this session — sign up to add the rest.');
      await openBook(guestBook);
    } catch (e) {
      toast(e.message || 'That PDF could not be imported.', 'error');
    }
    return;
  }
  // signed-in user: import all
  let imported = 0;
  for (const file of files) {
    try {
      toast(`Importing “${prettyTitle(file.name)}”…`);
      await importBlobToLibrary(file);
      imported++;
    } catch (e) {
      console.error(e);
      toast(e.name === 'QuotaExceededError' ? 'Storage is full — remove a book or free up browser space, then try again.' : `Could not import “${file.name}”. It may be damaged or still encrypted.`, 'error');
    }
  }
  if (imported) {
    await enterLibrary();
    toast(imported === 1 ? 'Book added to your library.' : `${imported} books added to your library.`);
  }
}

const dropzone = $('dropzone');
const fileInput = $('fileInput');
dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
});
fileInput.addEventListener('change', () => {
  if (fileInput.files.length) handleFiles(fileInput.files);
  fileInput.value = '';
});
['dragenter', 'dragover'].forEach((ev) => dropzone.addEventListener(ev, (e) => {
  e.preventDefault();
  dropzone.classList.add('drag-over');
}));
['dragleave', 'drop'].forEach((ev) => dropzone.addEventListener(ev, (e) => {
  e.preventDefault();
  dropzone.classList.remove('drag-over');
}));
dropzone.addEventListener('drop', (e) => {
  if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

document.querySelectorAll('.sample-btn').forEach((sampleBtn) => sampleBtn.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = '✦ Creating sample…';
  try {
    const blob = await generateSamplePdfBlob();
    if (isGuest()) {
      if (guestBook) {
        shouldSaveGuestOnAuth = true;
        showGate('One book per guest session', 'Guests can read one book at a time without an account. Create a free local account to keep this book and add more to your library.');
        return;
      }
      guestBook = await createGuestBook(blob, 'The Library at the End of the Lane');
      await openBook(guestBook);
    } else {
      const book = await importBlobToLibrary(blob, { title: 'The Library at the End of the Lane', author: 'Grimoire sample' });
      await enterLibrary();
      toast('Sample book added — enjoy.');
      await openBook(book);
    }
  } catch (ex) {
    console.error(ex);
    toast('The sample book could not be created.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}));

// empty-state import button (same file picker as the dropzone)
const emptyImportBtn = $('emptyImportBtn');
if (emptyImportBtn) emptyImportBtn.addEventListener('click', () => fileInput.click());

// ---------------- opening / exiting reader ----------------
async function openBook(book) {
  try {
    let record;
    let blob;
    if (book.isGuest) {
      record = book; // guestBook itself (shared ref keeps session progress)
      blob = book.blob;
    } else {
      record = await getBook(book.id);
      if (!record) throw new Error('This book is no longer in your library.');
      blob = record.blob;
      record = { ...record, bookmarks: new Set(record.bookmarks || []) };
    }
    showView('reader');
    await restoreReaderSettings(record);
    await reader.open(record, blob);
    // keep guestBook reference in sync if reader created its own object
    if (record.isGuest) guestBook = record;
  } catch (e) {
    console.error(e);
    toast(e.message || 'Could not open this book.', 'error');
    showView('library');
    renderLibrary();
  }
}

async function restoreReaderSettings(record) {
  // Spotify
  let url = guestSpotifyUrl;
  $('spotifyError').textContent = '';
  if (!record.isGuest && currentUser) {
    url = (await getSetting(`spotify-${currentUser.email}`, '')) || '';
    const vol = await getSetting(`musicVolume-${currentUser.email}`, null);
    if (vol != null) {
      $('musicVolume').value = Math.round(vol * 100);
      music.setVolume(vol);
    }
  }
  $('spotifyUrl').value = url || '';
  mountSpotify(url, { silent: true });
}

$('readerBackBtn').addEventListener('click', async () => {
  // flush current state
  if (reader.book) {
    const page = reader.left;
    if (reader.book.isGuest) {
      if (guestBook) {
        guestBook.lastPage = page;
        guestBook.bookmarks = reader.book.bookmarks;
        guestBook.lighting = reader.book.lighting;
      }
    } else {
      try {
        await updateBook(reader.book.id, {
          lastPage: page,
          bookmarks: reader.bookmarksArray(),
          lighting: reader.book.lighting
        });
      } catch (_) {}
    }
  }
  music.stopAll();
  $('rainToggle').checked = false;
  $('softMusicToggle').checked = false;
  reader.close();
  await enterLibrary();
});

// ---------------- music UI ----------------
$('rainToggle').addEventListener('change', (e) => {
  try {
    music.setRain(e.target.checked);
  } catch (err) {
    e.target.checked = false;
    toast(err.message, 'error');
  }
});
$('softMusicToggle').addEventListener('change', (e) => {
  try {
    music.setSoftMusic(e.target.checked);
  } catch (err) {
    e.target.checked = false;
    toast(err.message, 'error');
  }
});
// page-turn sound preference (remembered on this device)
const pageSoundToggle = $('pageSoundToggle');
if (pageSoundToggle) {
  const savedSound = localStorage.getItem('grimoire-page-sound');
  music.pageSoundOn = savedSound === null ? true : savedSound === '1';
  pageSoundToggle.checked = music.pageSoundOn;
  pageSoundToggle.addEventListener('change', (e) => {
    music.pageSoundOn = e.target.checked;
    localStorage.setItem('grimoire-page-sound', e.target.checked ? '1' : '0');
  });
}

$('musicVolume').addEventListener('input', (e) => {
  const v = Number(e.target.value) / 100;
  music.setVolume(v);
  if (!isGuest() && currentUser) setSetting(`musicVolume-${currentUser.email}`, v).catch(() => {});
});

// ---------------- Spotify UI ----------------
function mountSpotify(url, { silent = false } = {}) {
  const mount = $('spotifyMount');
  mount.innerHTML = '';
  if (!url) {
    mount.appendChild(el('p', 'muted', 'No playlist loaded yet.'));
    return;
  }
  const parsed = parseSpotifyUrl(url);
  if (!parsed) {
    if (!silent) $('spotifyError').textContent = 'That doesn’t look like a Spotify playlist/album/track link. Paste the full open.spotify.com link.';
    mount.appendChild(el('p', 'muted', 'No playlist loaded yet.'));
    return null;
  }
  $('spotifyError').textContent = '';
  const iframe = document.createElement('iframe');
  iframe.src = spotifyEmbedUrl(parsed);
  iframe.width = '100%';
  iframe.height = parsed.type === 'track' ? '152' : '352';
  iframe.frameBorder = '0';
  iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
  iframe.loading = 'lazy';
  iframe.title = 'Spotify player';
  mount.appendChild(iframe);
  return parsed;
}

$('spotifyLoadBtn').addEventListener('click', async () => {
  const url = $('spotifyUrl').value.trim();
  const parsed = mountSpotify(url);
  if (!parsed) return;
  guestSpotifyUrl = url;
  if (!isGuest() && currentUser) {
    await setSetting(`spotify-${currentUser.email}`, url);
    toast('Spotify playlist saved for your account.');
  } else {
    toast('Spotify playlist loaded for this session.');
  }
});

// ---------------- init ----------------
(async function init() {
  let session = null;
  try {
    session = JSON.parse(localStorage.getItem('grimoire-session') || 'null');
  } catch (_) {}
  if (session && session.type === 'user' && session.email) {
    const user = await db.users.get(session.email);
    if (user) {
      currentUser = { email: user.email, name: user.name };
      sessionType = 'user';
      await enterLibrary();
      return;
    }
    localStorage.removeItem('grimoire-session');
  } else if (session && session.type === 'guest') {
    sessionType = 'guest';
    currentUser = null;
    await enterLibrary();
    return;
  }
  showView('auth');
  showAuthForm('signin', false);
})();
