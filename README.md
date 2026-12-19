# 📖 Grimoire — a cozy fantasy PDF reader

Drop in any PDF, and Grimoire turns it into a large book you read by lamplight —
under a Hero 64–style landing with an animated Three.js voxel sunset meadow,
clean white/ink/sunset-peach theming, reading-light presets, soft rain and
piano sounds generated live in your browser, and your own Spotify playlist.

**Your books never leave your device.** There is no server and no upload anywhere:
accounts, PDFs, progress and bookmarks live entirely in your browser's IndexedDB.

## ✨ What I built

- 🔐 **Local accounts** — sign up / sign in with a flip-card transition. Passwords are
  salted and hashed (SHA-256 via Web Crypto); a one-click demo account is included.
- 📚 **Library shelf** — drag-and-drop or click-to-browse import (single or many PDFs),
  auto-generated book covers, search, sorting, filters (All / In Progress / Finished /
  Bookmarked), rename and delete, with per-book reading-progress bars.
- 📖 **A reader with three page-turn modes** (top-bar dropdown):
  - *Slide* — smooth horizontal page transitions (default)
  - *Flip 3D* — a segmented, curling page-turn with per-segment shading and cast
    shadows, on a subtly slanted tabletop book (toggle the slant with the **3D** button)
  - *Scroll* — continuous vertical scrolling with lazy rendering

  Desktop shows a two-page spread, mobile a single page. Turn pages by dragging,
  swiping, tapping the page edges, or pressing **← →**. Includes zoom + fit, a
  hideable page-thumbnail sidebar, progress slider, go-to-page, and bookmarks.
  Pages are pre-decoded and preloaded so there are **no blank-page flashes** mid-flip.
- 💡 **Reading light** — six presets (Parchment, Warm Lamp, Old Sepia, Forest,
  Midnight, Rose Dusk) plus a custom colour picker, affecting page tint and the
  ambient glow around the book. Saved per book.
- 🎵 **Generative music** — rain noise and gentle piano tones synthesized live with
  the Web Audio API (no audio files, works offline), plus a realistic paper-rustle
  page-turn sound. Paste any public Spotify playlist/album/track link to embed it;
  your playlist and volume are remembered per account.
- 👤 **Guest mode** — read one book per session with no account at all. Saving the
  book, your progress, or a bookmark opens a signup gate — and after registering,
  your guest book, page, and bookmarks come with you.
- ✍️ **Built-in sample book** — *The Library at the End of the Lane*, an original
  short story generated at runtime with pdf-lib, so you can try the reader instantly
  with no file needed.

## 🛠 Tech stack

| Layer | Choice |
|---|---|
| App | Vite + vanilla JavaScript (ES modules) |
| PDF rendering | PDF.js (`pdfjs-dist`), with separate LRU caches for pages & thumbnails |
| Local storage | Dexie.js over IndexedDB (`users`, `books`, `settings`) |
| Sample book | pdf-lib |
| Audio | Web Audio API — generative rain, piano & paper sounds |
| Styling | Hand-written CSS (Hero 64 theme tokens), 3D transforms for the page flip |
| Landing meadow | Three.js (`src/meadow.ts`, lazy-loaded, disposed on exit) |
| Fonts | Instrument Serif (display), Inter (UI) |

## 🗂 Project structure

```
index.html          Auth / Library / Reader views
src/main.js         App shell: auth, library UI, import, guest gate
src/db.js           Dexie schema + password hashing
src/pdf.js          PDF.js loading & page rendering (cached)
src/reader.js       Slide / Flip 3D / Scroll modes, lighting, bookmarks
src/music.js        Generative rain/piano/paper audio + Spotify helper
src/sample.js       Runtime-generated sample book (pdf-lib)
src/style.css       Warm parchment design system
```

## ⚠️ Honest v1 limitations

- Accounts are **local to this browser/device** (no backend yet): no cross-device
  sign-in and no email password reset.
- Clearing browser site data deletes the library — keep your PDFs backed up elsewhere.
- Spotify embeds use Spotify's web player; full in-app playback control would
  need a Spotify Premium login.
- Some password-protected / DRM PDFs can't be opened by PDF.js.

## 🚀 Roadmap ideas

Backend sync with real cross-device accounts · Three.js bending pages ·
highlights & notes · text-to-speech · reading statistics.

---

## 💻 Run locally

```bash
npm install
npm run dev     # → http://127.0.0.1:5173/
npm run build   # production build into dist/
```
