import { renderPage, loadPdf, pageAspect } from './pdf.js';

export const LIGHTING_PRESETS = [
  {
    id: 'parchment', name: 'Parchment', sub: 'soft daylight',
    swatch: 'linear-gradient(135deg,#f3e8cf,#d9c39a)',
    vars: { bg1: '#fff3e0', bg2: '#ffd9ae', glow: 'rgba(255,190,120,.55)', filter: 'sepia(.18) brightness(1.02) contrast(1.02)', tint: 'rgba(255,220,160,0)' }
  },
  {
    id: 'lamp', name: 'Warm Lamp', sub: 'cosy amber',
    swatch: 'linear-gradient(135deg,#a06a33,#5d3a17)',
    vars: { bg1: '#dfbd8b', bg2: '#93703f', glow: 'rgba(255,183,92,.7)', filter: 'sepia(.48) brightness(.94) saturate(1.06) contrast(1.03)', tint: 'rgba(255,190,110,.15)' }
  },
  {
    id: 'sepia', name: 'Old Sepia', sub: 'antique pages',
    swatch: 'linear-gradient(135deg,#b08c57,#6f4f2a)',
    vars: { bg1: '#d8c096', bg2: '#a37f4f', glow: 'rgba(226,183,120,.5)', filter: 'sepia(.75) brightness(.92) contrast(1.06)', tint: 'rgba(150,100,50,.12)' }
  },
  {
    id: 'forest', name: 'Forest', sub: 'green shade',
    swatch: 'linear-gradient(135deg,#5d7d5a,#2c4630)',
    vars: { bg1: '#b9c4a3', bg2: '#64765a', glow: 'rgba(190,220,170,.5)', filter: 'sepia(.3) hue-rotate(28deg) brightness(.97)', tint: 'rgba(90,130,80,.14)' }
  },
  {
    id: 'midnight', name: 'Midnight', sub: 'night blue',
    swatch: 'linear-gradient(135deg,#3a3f5e,#14121f)',
    vars: { bg1: '#454159', bg2: '#1c1a28', glow: 'rgba(130,150,255,.35)', filter: 'brightness(.8) sepia(.35) hue-rotate(16deg) contrast(1.05)', tint: 'rgba(70,85,170,.18)' }
  },
  {
    id: 'rose', name: 'Rose Dusk', sub: 'soft pink',
    swatch: 'linear-gradient(135deg,#d9a08f,#8a5546)',
    vars: { bg1: '#e3bda9', bg2: '#b3816c', glow: 'rgba(255,190,170,.55)', filter: 'sepia(.25) hue-rotate(-12deg) brightness(1.0)', tint: 'rgba(220,140,120,.14)' }
  }
];

function hexToRgba(hex, alpha) {
  const m = hex.replace('#', '');
  const r = parseInt(m.slice(0, 2), 16);
  const g = parseInt(m.slice(2, 4), 16);
  const b = parseInt(m.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
function luminance(hex) {
  const m = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const $ = (id) => document.getElementById(id);

export class Reader {
  constructor(callbacks) {
    this.cb = callbacks; // {onProgress, onBookmarks, onLighting, onBookmarkGate, toast}
    this.book = null;
    this.docKey = null;
    this.total = 0;
    this.left = 1;
    this.aspect = 0.72; // single-page w/h
    this.zoom = 1;
    this.flipping = false;
    this.modeOverride = null; // 'single' | 'spread'
    this.renderSeq = 0;
    this.thumbObserver = null;
    this.thumbEls = new Map();
    this.autoSingle = this.computeAutoSingle();
    this.saveTimer = null;
    this.tilt = true;
    let savedMode = null;
    try { savedMode = localStorage.getItem('grimoire-turn-mode'); } catch (_) {}
    this.turnMode = ['slide', 'flip', 'scroll'].includes(savedMode) ? savedMode : 'slide';
    this.scrollObserver = null;
    this.scrollSlots = new Map();
    this.scrollRaf = false;

    this.el = {
      view: $('readerView'), main: $('readerMain'), stage: $('stageWrap'), book: $('book'),
      title: $('readerTitle'), label: $('readerPageLabel'),
      imgLeft: $('imgLeft'), imgRight: $('imgRight'),
      numLeft: $('numLeft'), numRight: $('numRight'),
      sheet: $('flipSheet'), curlLayer: $('curlLayer'),
      flipShade: document.querySelector('.flip-shade'),
      slider: $('progressSlider'), progressText: $('railProgressText'), progressBar: $('readerProgressBar'),
      gotoInput: $('gotoPageInput'), thumbs: $('thumbsGrid'), bookmarkList: $('bookmarkList'),
      bookmarkBtn: $('bookmarkBtn'), loading: $('readerLoading'),
      sideRail: $('sideRail'), railShowBtn: $('railShowBtn'),
      castLeft: $('castLeft'), castRight: $('castRight'),
      scrollView: $('scrollView'), bookPerspective: $('bookPerspective'),
      slideLayer: $('slideLayer'), turnModeSelect: $('turnModeSelect'),
      hint: $('readerHint')
    };
    // blank placeholders inside each face
    this.faces = {
      left: { img: this.el.imgLeft, blank: $('pageLeft').querySelector('.page-blank'), num: this.el.numLeft },
      right: { img: this.el.imgRight, blank: $('pageRight').querySelector('.page-blank'), num: this.el.numRight },
      slideLeft: { img: $('imgSlideLeft'), blank: document.querySelector('.slide-left .page-blank') },
      slideRight: { img: $('imgSlideRight'), blank: document.querySelector('.slide-right .page-blank') }
    };

    this.wireEvents();
    this.buildLightingUI();
  }

  computeAutoSingle() {
    return window.innerWidth < 760;
  }
  isSingle() {
    return this.modeOverride ? this.modeOverride === 'single' : this.autoSingle;
  }
  primaryPage() {
    return this.left;
  }
  displayedPages() {
    if (this.turnMode === 'scroll') return [this.left];
    if (this.isSingle() || this.total === 1) return [this.left];
    return [this.left, this.left + 1 <= this.total ? this.left + 1 : null];
  }
  normalizeLeft(page) {
    page = Math.max(1, Math.min(page, this.total));
    if (this.isSingle() || this.total === 1) return page;
    let left = page % 2 === 1 ? page : page - 1;
    if (left < 1) left = 1;
    if (left > this.total) left = this.total % 2 === 1 ? this.total : this.total - 1;
    return Math.max(1, left);
  }

  // ---------------- open / close ----------------
  async open(book, blob) {
    this.book = book;
    this.docKey = book.isGuest ? `guest-${book.sessionId}` : `book-${book.id}`;
    this.zoom = 1;
    this.modeOverride = null;
    this.autoSingle = this.computeAutoSingle();
    this.el.loading.classList.remove('hidden');
    this.el.title.textContent = book.title;
    try {
      const info = await loadPdf(this.docKey, blob);
      this.total = info.totalPages;
      this.aspect = await pageAspect(this.docKey, 1);
    } catch (e) {
      this.el.loading.classList.add('hidden');
      throw new Error('This PDF could not be opened. It may be damaged or still encrypted.');
    }
    this.applyBookClass();
    if (this.el.turnModeSelect) this.el.turnModeSelect.value = this.turnMode;
    const start = this.turnMode === 'scroll'
      ? Math.max(1, Math.min(book.lastPage || 1, this.total))
      : this.normalizeLeft(book.lastPage || 1);
    this.left = start;
    this.buildThumbs();
    this.applyLighting(book.lighting || 'parchment', { persist: false });
    this.applyTilt();
    this.updateBookmarkUI();
    // On narrower windows the sidebar would shrink the book too much —
    // start collapsed there (user can reopen with the ☰ Pages button).
    this.setRail(window.innerWidth < 1100);
    this.closePanel();
    this.layout();
    if (this.turnMode === 'scroll') {
      this.buildScroll(start);
    } else {
      this.el.scrollView.classList.add('hidden');
      this.el.bookPerspective.classList.remove('hidden');
      this.updateHint();
      await this.renderStatic();
    }
    this.afterNav(false);
    this.el.loading.classList.add('hidden');
    this.layout();
    this.preloadNeighbors();
  }

  close() {
    if (this.thumbObserver) { this.thumbObserver.disconnect(); this.thumbObserver = null; }
    if (this.scrollObserver) { this.scrollObserver.disconnect(); this.scrollObserver = null; }
    this.book = null;
  }

  applyBookClass() {
    this.el.book.classList.toggle('single', this.isSingle());
  }

  applyTilt() {
    this.el.book.classList.toggle('tilt-off', !this.tilt);
    const btn = $('tiltBtn');
    if (btn) btn.classList.toggle('active', this.tilt);
    if (this.book) this.layout();
  }

  // ---------------- rendering ----------------
  async urlFor(page) {
    if (!page || page < 1 || page > this.total) return null;
    // Render at a resolution matched to the on-screen page size (crisp when
    // the book is large), bucketed so cache keys stay stable.
    const bookW = this.el.book.clientWidth || 0;
    const perPageCss = bookW ? bookW / (this.isSingle() ? 1 : 2) : 800;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = Math.round(((perPageCss * dpr) || 1100) / 200) * 200;
    w = Math.max(1100, Math.min(1700, w || 1100));
    return renderPage(this.docKey, page, w, 'image/png');
  }

  setFace(face, url, pageNum) {
    if (url) {
      // Skip re-assigning the identical image: re-setting src can cause a
      // repaint flash even when the URL is unchanged.
      if (face.img.dataset.url !== url) {
        face.img.src = url;
        face.img.dataset.url = url;
      }
      face.img.style.visibility = 'visible';
      face.blank.classList.add('hidden');
    } else {
      if (face.img.dataset.url) {
        face.img.removeAttribute('src');
        delete face.img.dataset.url;
      }
      face.img.style.visibility = 'hidden';
      face.blank.classList.remove('hidden');
    }
    if (face.num) face.num.textContent = url ? String(pageNum) : '';
  }

  async renderStatic() {
    const seq = ++this.renderSeq;
    const pages = this.displayedPages();
    const urls = await Promise.all([this.urlFor(pages[0]), this.urlFor(pages[1] || null)]);
    if (seq !== this.renderSeq) return;
    this.setFace(this.faces.left, urls[0], pages[0]);
    if (!this.isSingle()) this.setFace(this.faces.right, urls[1], pages[1]);
    else this.setFace(this.faces.right, null, null);
  }

  preloadNeighbors() {
    const pages = new Set();
    const cur = this.displayedPages();
    cur.forEach((p) => { if (p) { pages.add(p + 1); pages.add(p + 2); pages.add(p - 1); pages.add(p - 2); } });
    pages.forEach((p) => { if (p >= 1 && p <= this.total) this.urlFor(p).catch(() => {}); });
  }

  // Segments are built once and reused across flips — recreating 24 DOM
  // nodes and re-uploading textures on every turn was the main source of
  // first-frame hitches. Per flip we only swap background images.
  buildCurlSegments() {
    if (this.curlSegs || !this.el.curlLayer) return;
    const layer = this.el.curlLayer;
    layer.innerHTML = '';
    this.curlSegs = [];
    for (let i = 0; i < 12; i++) {
      const seg = document.createElement('div');
      seg.className = 'curl-seg';
      const front = document.createElement('div');
      front.className = 'curl-face curl-front';
      const fShade = document.createElement('div');
      fShade.className = 'curl-shade';
      front.appendChild(fShade);
      const back = document.createElement('div');
      back.className = 'curl-face curl-back';
      const bShade = document.createElement('div');
      bShade.className = 'curl-shade';
      back.appendChild(bShade);
      seg.appendChild(front);
      seg.appendChild(back);
      layer.appendChild(seg);
      this.curlSegs.push({ el: seg, front, back, fShade, bShade });
    }
  }

  // ---------------- flipping ----------------
  // The turning page is built from hinged vertical segments. Each segment
  // gets its own angle (outer edge leads, spine follows mid-flip) and hinge
  // position is accumulated segment-by-segment, so the sheet visibly bends
  // and curls like paper instead of swinging like a rigid door. Per-segment
  // shading darkens as each slice turns edge-on to the light.
  // The sheet is NOT hidden here — the caller swaps the static pages
  // underneath first, then calls hideSheet() (no blank-flash frame).
  animateSheet(fromDeg, toDeg, fadeOutside, frontUrl, backUrl) {
    const sheet = this.el.sheet;
    const layer = this.el.curlLayer;
    const duration = 760;
    return new Promise((resolve) => {
      this.el.bookPerspective.style.transition = 'none';
      this.el.book.classList.add('is-flipping');
      sheet.classList.remove('hidden');
      sheet.style.transition = 'none';
      sheet.style.transform = '';
      sheet.style.opacity = fadeOutside && fromDeg !== 0 ? '0' : '1';

      const sheetW = sheet.clientWidth || 400;
      const segCount = 12;
      const segW = sheetW / segCount;
      // Bottom-corner peel: a folded triangle at the grabbing corner that
      // grows first, so the turn reads as lifting the page from its bottom
      // corner (down at the corner, sweeping up and over).
      const dirNext = toDeg < fromDeg;
      const sheetH = sheet.clientHeight || 400;
      const peel = document.createElement('div');
      peel.className = 'corner-peel';
      peel.style.opacity = '0';
      if (backUrl) {
        peel.style.backgroundImage = `url("${backUrl}")`;
        peel.style.backgroundSize = `${sheetW}px ${sheetH}px`;
      }
      if (dirNext) {
        peel.style.right = '0';
        peel.style.clipPath = 'polygon(100% 0, 100% 100%, 0 100%)';
        peel.style.transformOrigin = '100% 100%';
        peel.style.backgroundPosition = '100% 100%';
      } else {
        peel.style.left = '0';
        peel.style.clipPath = 'polygon(0 0, 0 100%, 100% 100%)';
        peel.style.transformOrigin = '0 100%';
        peel.style.backgroundPosition = '0 100%';
      }
      sheet.appendChild(peel);
      this._cornerPeel = peel;
      // Reuse pre-built segments; only swap their background slices.
      this.buildCurlSegments();
      const segments = this.curlSegs;
      for (let i = 0; i < segments.length; i++) {
        const sg = segments[i];
        sg.el.style.width = `${segW}px`;
        sg.front.style.backgroundImage = frontUrl ? `url("${frontUrl}")` : 'none';
        sg.front.style.backgroundSize = `${sheetW}px 100%`;
        sg.front.style.backgroundPosition = `${-i * segW}px 0`;
        sg.back.style.backgroundImage = backUrl ? `url("${backUrl}")` : 'none';
        sg.back.style.backgroundSize = `${sheetW}px 100%`;
        sg.back.style.backgroundPosition = `${-(sheetW - (i + 1) * segW)}px 0`;
        sg.fShade.style.opacity = '0';
        sg.bShade.style.opacity = '0';
      }

      let start = null;
      let done = false;
      let raf = 0;
      const finish = () => {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        resolve();
      };
      const applyPose = (p) => {
        // smootherstep: zero velocity AND acceleration at both ends
        const eased = p * p * p * (p * (p * 6 - 15) + 10);
        const dirSign = toDeg < fromDeg ? -1 : 1;
        // tiny overshoot as the page slaps down at the end
        const settle = p > 0.85 ? dirSign * 1.6 * Math.sin(((p - 0.85) / 0.15) * Math.PI) : 0;
        const globalDeg = fromDeg + (toDeg - fromDeg) * eased + settle;
        const bendAmt = Math.sin(p * Math.PI);

        let x = 0;
        let z = 0;
        for (let i = 0; i < segments.length; i++) {
          const sg = segments[i];
          const frac = (i + 0.5) / segCount;
          const theta = globalDeg * (1 + 0.5 * bendAmt * Math.pow(frac, 1.25));
          const rad = (theta * Math.PI) / 180;
          sg.el.style.transform = `translate3d(${x.toFixed(2)}px, 0px, ${z.toFixed(2)}px) rotateY(${theta.toFixed(2)}deg)`;
          // Explicitly show only the face turned toward the viewer — relying
          // on CSS backface-visibility alone let both faces show in places.
          const facingFront = Math.cos(rad) > 0;
          sg.front.style.visibility = facingFront ? 'visible' : 'hidden';
          sg.back.style.visibility = facingFront ? 'hidden' : 'visible';
          const sinv = Math.abs(Math.sin(rad));
          sg.fShade.style.opacity = (0.04 + 0.22 * Math.pow(sinv, 1.6)).toFixed(3);
          sg.bShade.style.opacity = (0.03 + 0.18 * sinv * sinv).toFixed(3);
          x += segW * Math.cos(rad);
          z += -segW * Math.sin(rad);
        }

        if (toDeg < fromDeg) {
          this.el.castLeft.style.opacity = (bendAmt * 0.55).toFixed(3);
          this.el.castRight.style.opacity = (bendAmt * 0.2).toFixed(3);
        } else {
          this.el.castRight.style.opacity = (bendAmt * 0.55).toFixed(3);
          this.el.castLeft.style.opacity = (bendAmt * 0.2).toFixed(3);
        }
        // corner peel grows first, then fades as the sheet takes over
        if (this._cornerPeel) {
          const peelP = Math.min(1, p / 0.35);
          this._cornerPeel.style.opacity = p > 0.55 ? String(Math.max(0, 1 - (p - 0.55) / 0.25)) : '1';
          this._cornerPeel.style.transform = `scale(${0.25 + 0.75 * peelP})`;
        }
        // slight in-plane lift from the bottom corner as the page comes over
        sheet.style.transformOrigin = dirNext ? 'left bottom' : 'right bottom';
        sheet.style.transform = `rotateZ(${bendAmt * (dirNext ? -3.5 : 3.5)}deg)`;
        if (fadeOutside) {
          sheet.style.opacity = fromDeg === 0
            ? String(p < 0.5 ? 1 : 1 - (p - 0.5) * 2)
            : String(p < 0.5 ? 0 : (p - 0.5) * 2);
        }
      };
      let warmup = 0;
      const frame = (ts) => {
        if (done) return;
        if (!start) {
          // Warm-up frames: paint segment textures at the rest pose so the
          // first animated frame doesn't hitch on texture upload.
          applyPose(0);
          warmup++;
          if (warmup < 2) { raf = requestAnimationFrame(frame); return; }
          start = ts;
        }
        const p = Math.min(1, (ts - start) / duration);
        applyPose(p);
        if (p < 1) raf = requestAnimationFrame(frame);
        else finish();
      };
      raf = requestAnimationFrame(frame);
      setTimeout(finish, duration + 300);
    });
  }

  hideSheet() {
    const sheet = this.el.sheet;
    sheet.classList.add('hidden');
    sheet.style.transition = 'none';
    sheet.style.transform = '';
    sheet.style.transformOrigin = '';
    if (this._cornerPeel) { this._cornerPeel.remove(); this._cornerPeel = null; }
    sheet.style.opacity = '1';
    // curl segments persist for the next flip (no teardown/rebuild)
    if (this.el.flipShade) this.el.flipShade.style.opacity = '0';
    if (this.el.castLeft) this.el.castLeft.style.opacity = '0';
    if (this.el.castRight) this.el.castRight.style.opacity = '0';
    this.el.bookPerspective.style.transition = '';
    this.el.book.classList.remove('is-flipping');
  }

  async next() {
    if (this.flipping || !this.book) return;
    if (this.turnMode === 'scroll') { this.scrollStep(1); return; }
    if (this.turnMode === 'slide') { await this.slideNext(); return; }
    const single = this.isSingle();
    const step = single ? 1 : 2;
    if (this.left + step > this.total && single) return;
    if (!single && this.left + 2 > this.total) return;
    // single-page mode with odd last page etc handled by normalize
    if (single && this.left >= this.total) return;

    this.flipping = true;
    try {
      if (single) {
        const cur = this.left;
        const nxt = cur + 1;
        const [uFront, uBack] = await Promise.all([this.urlFor(cur), this.urlFor(nxt)]);
        this.setFace(this.faces.left, uBack, nxt); // underneath reveal
        if (this.cb.onFlip) this.cb.onFlip(1);
        await this.animateSheet(0, -180, true, uFront, uBack);
        this.left = nxt;
      } else {
        const curRight = this.left + 1;
        const nextLeft = this.left + 2;
        const nextRight = nextLeft + 1 <= this.total ? nextLeft + 1 : null;
        const [uFront, uBack, uUnder] = await Promise.all([
          this.urlFor(curRight <= this.total ? curRight : null),
          this.urlFor(nextLeft),
          this.urlFor(nextRight)
        ]);
        this.setFace(this.faces.right, uUnder, nextRight);
        if (this.cb.onFlip) this.cb.onFlip(1);
        await this.animateSheet(0, -180, false, uFront, uBack);
        this.left = nextLeft;
      }
    } finally {
      this.flipping = false;
      // Static pages are swapped in UNDER the still-visible turning sheet,
      // then the sheet hides — so the new left page is never blank/late.
      try { await this.renderStatic(); } finally { this.hideSheet(); }
      this.afterNav(true);
      this.preloadNeighbors();
    }
  }

  async prev() {
    if (this.flipping || !this.book) return;
    if (this.turnMode === 'scroll') { this.scrollStep(-1); return; }
    if (this.turnMode === 'slide') { await this.slidePrev(); return; }
    const single = this.isSingle();
    if (single && this.left <= 1) return;
    if (!single && this.left <= 1) return;

    this.flipping = true;
    try {
      if (single) {
        const cur = this.left;
        const prv = cur - 1;
        const [uFront, uBack] = await Promise.all([this.urlFor(prv), this.urlFor(cur)]);
        this.setFace(this.faces.left, uFront, prv);
        if (this.cb.onFlip) this.cb.onFlip(-1);
        await this.animateSheet(-180, 0, true, uFront, uBack);
        this.left = prv;
      } else {
        const targetLeft = this.left - 2;
        const targetRight = targetLeft + 1;
        const [uFront, uBack, uUnder] = await Promise.all([
          this.urlFor(targetRight),
          this.urlFor(this.left),
          this.urlFor(targetLeft)
        ]);
        this.setFace(this.faces.left, uUnder, targetLeft);
        if (this.cb.onFlip) this.cb.onFlip(-1);
        await this.animateSheet(-180, 0, false, uFront, uBack);
        this.left = targetLeft;
      }
    } finally {
      this.flipping = false;
      // Static pages are swapped in UNDER the still-visible turning sheet,
      // then the sheet hides — so the new left page is never blank/late.
      try { await this.renderStatic(); } finally { this.hideSheet(); }
      this.afterNav(true);
      this.preloadNeighbors();
    }
  }

  // ---------------- turn modes: slide & scroll ----------------
  updateHint() {
    if (!this.el.hint) return;
    this.el.hint.textContent = this.turnMode === 'scroll'
      ? 'Scroll to read • ← → jump a page'
      : 'Drag the corner, tap the edges, or press ← → to turn the page';
  }

  clearSlide() {
    const layer = this.el.slideLayer;
    if (layer) {
      layer.classList.add('hidden');
      layer.style.transform = '';
      layer.style.transition = '';
    }
    this.el.book.querySelectorAll('.page-face').forEach((f) => {
      f.style.transform = '';
      f.style.transition = '';
    });
    this.setFace(this.faces.slideLeft, null, null);
    this.setFace(this.faces.slideRight, null, null);
  }

  runSlide(dir) {
    const layer = this.el.slideLayer;
    const single = this.isSingle();
    const outL = this.el.book.querySelector('.page-left');
    const outR = this.el.book.querySelector('.page-right');
    const outs = [outL, outR].filter(Boolean);
    return new Promise((resolve) => {
      layer.classList.remove('hidden');
      layer.style.transition = 'none';
      layer.style.transform = dir > 0 ? 'translateX(100%)' : 'translateX(-100%)';
      outs.forEach((f) => { f.style.transition = 'none'; f.style.transform = ''; });
      void layer.offsetWidth;
      const dur = 480;
      const trans = `transform ${dur}ms cubic-bezier(.22,.61,.36,1)`;
      const outShift = dir > 0
        ? (single ? 'translateX(-100%)' : 'translateX(-200%)')
        : (single ? 'translateX(100%)' : 'translateX(200%)');
      layer.style.transition = trans;
      outs.forEach((f) => { f.style.transition = trans; f.style.transform = outShift; });
      layer.style.transform = 'translateX(0)';
      let done = false;
      const finish = () => { if (done) return; done = true; resolve(); };
      const onEnd = (e) => {
        if (e.propertyName !== 'transform') return;
        layer.removeEventListener('transitionend', onEnd);
        finish();
      };
      layer.addEventListener('transitionend', onEnd);
      setTimeout(finish, dur + 120);
    });
  }

  async slideNext() {
    const single = this.isSingle();
    if (single ? this.left >= this.total : this.left + 2 > this.total) return;
    this.flipping = true;
    try {
      const targetLeft = single ? this.left + 1 : this.left + 2;
      const inRight = !single && targetLeft + 1 <= this.total ? targetLeft + 1 : null;
      const [uL, uR] = await Promise.all([this.urlFor(targetLeft), this.urlFor(inRight)]);
      this.setFace(this.faces.slideLeft, uL, targetLeft);
      this.setFace(this.faces.slideRight, single ? null : uR, inRight);
      if (this.cb.onFlip) this.cb.onFlip(1);
      await this.runSlide(1);
      this.left = targetLeft;
    } finally {
      this.flipping = false;
      try { await this.renderStatic(); } finally { this.clearSlide(); }
      this.afterNav(true);
      this.preloadNeighbors();
    }
  }

  async slidePrev() {
    const single = this.isSingle();
    if (this.left <= 1) return;
    this.flipping = true;
    try {
      const targetLeft = single ? this.left - 1 : this.left - 2;
      const inRight = targetLeft + 1;
      const [uL, uR] = await Promise.all([this.urlFor(targetLeft), this.urlFor(inRight)]);
      this.setFace(this.faces.slideLeft, uL, targetLeft);
      this.setFace(this.faces.slideRight, single ? null : uR, inRight);
      if (this.cb.onFlip) this.cb.onFlip(-1);
      await this.runSlide(-1);
      this.left = targetLeft;
    } finally {
      this.flipping = false;
      try { await this.renderStatic(); } finally { this.clearSlide(); }
      this.afterNav(true);
      this.preloadNeighbors();
    }
  }

  scrollStep(dir) {
    if (!this.book) return;
    const target = Math.max(1, Math.min(this.total, this.left + dir));
    if (target === this.left) return;
    if (this.cb.onFlip) this.cb.onFlip(dir);
    this.left = target;
    const slot = this.scrollSlots.get(target);
    if (slot) slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
    this.afterNav(true);
  }

  buildScroll(startPage) {
    const sv = this.el.scrollView;
    this.el.bookPerspective.classList.add('hidden');
    sv.classList.remove('hidden');
    sv.innerHTML = '';
    this.scrollSlots.clear();
    if (this.scrollObserver) this.scrollObserver.disconnect();
    for (let p = 1; p <= this.total; p++) {
      const slot = document.createElement('div');
      slot.className = 'scroll-page';
      slot.dataset.page = String(p);
      slot.style.aspectRatio = String(this.aspect);
      const ph = document.createElement('div');
      ph.className = 'scroll-placeholder';
      ph.textContent = '❧';
      slot.appendChild(ph);
      sv.appendChild(slot);
      this.scrollSlots.set(p, slot);
    }
    this.scrollObserver = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const slot = en.target;
        this.scrollObserver.unobserve(slot);
        const page = Number(slot.dataset.page);
        this.urlFor(page).then((url) => {
          if (!url) return;
          const img = document.createElement('img');
          img.src = url;
          img.alt = `Page ${page}`;
          img.draggable = false;
          slot.replaceChildren(img);
        }).catch(() => {});
      }
    }, { root: sv, rootMargin: '400px 0px' });
    this.scrollSlots.forEach((s) => this.scrollObserver.observe(s));
    this.layoutScroll();
    const startSlot = this.scrollSlots.get(startPage);
    requestAnimationFrame(() => { if (startSlot) startSlot.scrollIntoView({ block: 'start' }); });
    this.updateHint();
  }

  layoutScroll() {
    if (this.turnMode !== 'scroll') return;
    const sv = this.el.scrollView;
    if (!sv) return;
    const baseW = Math.max(260, (sv.clientHeight - 40) * this.aspect);
    const w = baseW * this.zoom;
    this.scrollSlots.forEach((s) => { s.style.width = `${w}px`; });
  }

  updateScrollCurrent() {
    if (this.turnMode !== 'scroll' || !this.book || this.flipping) return;
    const sv = this.el.scrollView;
    const center = sv.scrollTop + sv.clientHeight / 2;
    let found = null;
    for (const [p, slot] of this.scrollSlots) {
      if (slot.offsetTop + slot.offsetHeight >= center) { found = p; break; }
    }
    if (found && found !== this.left) {
      this.left = found;
      this.afterNav(true);
    }
  }

  async setTurnMode(mode) {
    if (!['slide', 'flip', 'scroll'].includes(mode) || mode === this.turnMode) return;
    this.turnMode = mode;
    try { localStorage.setItem('grimoire-turn-mode', mode); } catch (_) {}
    if (this.el.turnModeSelect) this.el.turnModeSelect.value = mode;
    if (mode === 'scroll') {
      this.buildScroll(Math.max(1, Math.min(this.left, this.total)));
      this.afterNav(false);
    } else {
      this.el.scrollView.classList.add('hidden');
      this.scrollSlots.clear();
      if (this.scrollObserver) { this.scrollObserver.disconnect(); this.scrollObserver = null; }
      this.el.bookPerspective.classList.remove('hidden');
      this.updateHint();
      await this.goTo(this.left);
    }
    this.cb.toast && this.cb.toast(mode === 'scroll' ? 'Scroll mode' : mode === 'slide' ? 'Slide mode' : 'Flip 3D mode');
  }

  async goTo(page) {
    if (this.flipping || !this.book) return;
    if (this.turnMode === 'scroll') {
      this.left = Math.max(1, Math.min(page, this.total));
      const slot = this.scrollSlots.get(this.left);
      if (slot) slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
      this.afterNav(true);
      return;
    }
    this.left = this.normalizeLeft(page);
    this.renderSeq++;
    await this.renderStatic();
    this.applyBookClass();
    this.layout();
    this.afterNav(true);
    this.preloadNeighbors();
  }

  afterNav(save = true) {
    const pages = this.displayedPages();
    const label = !this.isSingle() && pages[1]
      ? `Pages ${pages[0]}–${pages[1]} of ${this.total}`
      : `Page ${pages[0]} of ${this.total}`;
    this.el.label.textContent = label;
    this.el.slider.max = this.total;
    this.el.slider.value = this.left;
    this.el.gotoInput.value = this.left;
    const pct = this.total ? Math.round((this.left / this.total) * 100) : 0;
    this.el.progressText.textContent = `${pct}%`;
    this.el.progressBar.style.width = `${pct}%`;
    // thumb highlight
    this.thumbEls.forEach((el, p) => {
      el.classList.toggle('current', pages.includes(p));
    });
    const curThumb = this.thumbEls.get(this.left);
    if (curThumb) curThumb.scrollIntoView({ block: 'nearest' });
    this.updateBookmarkUI();
    if (save && this.book) {
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.cb.onProgress && this.cb.onProgress(this.left), 250);
    }
  }

  // ---------------- layout / zoom ----------------
  layout() {
    if (!this.book) return;
    const stage = this.el.stage;
    if (this.turnMode === 'scroll') {
      stage.style.overflow = 'hidden';
      this.layoutScroll();
      return;
    }
    const availW = Math.max(280, stage.clientWidth - 72);
    const availH = Math.max(260, stage.clientHeight - 76);
    const ratio = this.isSingle() ? this.aspect : this.aspect * 2;
    // Compensate for the tabletop rotateX slant: projected height shrinks by
    // cos(6°), so allow a taller box to still fill the screen height.
    const tiltCos = this.tilt ? Math.cos((6 * Math.PI) / 180) : 1;
    const fitW = Math.min(availW, (availH * ratio) / tiltCos);
    // The tilted book's layout box can exceed the stage even though its
    // projected shape fits — hide scrollbars at fit-zoom (allow pan >1x).
    stage.style.overflow = this.zoom > 1 ? 'auto' : 'hidden';
    const w = fitW * this.zoom;
    const h = w / ratio;
    this.el.book.style.width = `${Math.round(w)}px`;
    this.el.book.style.height = `${Math.round(h)}px`;
  }

  // ---------------- thumbnails & bookmarks ----------------
  buildThumbs() {
    const grid = this.el.thumbs;
    grid.innerHTML = '';
    this.thumbEls.clear();
    if (this.thumbObserver) this.thumbObserver.disconnect();

    const frag = document.createDocumentFragment();
    for (let p = 1; p <= this.total; p++) {
      const btn = document.createElement('button');
      btn.className = 'thumb';
      btn.dataset.page = String(p);
      btn.innerHTML = `<span class="thumb-placeholder">${p}</span><span class="thumb-num">${p}</span><span class="thumb-mark hidden">🔖</span>`;
      btn.addEventListener('click', () => this.goTo(p));
      frag.appendChild(btn);
      this.thumbEls.set(p, btn);
    }
    grid.appendChild(frag);

    this.thumbObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const btn = entry.target;
        this.thumbObserver.unobserve(btn);
        const page = Number(btn.dataset.page);
        renderPage(this.docKey, page, 240, 'image/jpeg', { cache: 'thumb' })
          .then((url) => {
            const ph = btn.querySelector('.thumb-placeholder');
            if (ph) {
              const img = document.createElement('img');
              img.src = url;
              img.alt = `Page ${page}`;
              ph.replaceWith(img);
            }
          })
          .catch(() => {});
      }
    }, { root: this.el.sideRail, threshold: 0.05 });
    this.thumbEls.forEach((el) => this.thumbObserver.observe(el));
  }

  bookmarksArray() {
    return this.book ? [...this.book.bookmarks].sort((a, b) => a - b) : [];
  }

  updateBookmarkUI() {
    if (!this.book) return;
    const primary = this.primaryPage();
    const isMarked = this.book.bookmarks.has(primary);
    this.el.bookmarkBtn.classList.toggle('active', isMarked);
    this.el.bookmarkBtn.title = isMarked ? 'Remove bookmark' : 'Bookmark this page';
    this.thumbEls.forEach((el, p) => {
      const mark = el.querySelector('.thumb-mark');
      if (mark) mark.classList.toggle('hidden', !this.book.bookmarks.has(p));
    });
    const list = this.el.bookmarkList;
    const marks = this.bookmarksArray();
    if (!marks.length) {
      list.innerHTML = '<p class="muted">No bookmarks yet. Tap 🔖 while reading.</p>';
      return;
    }
    list.innerHTML = '';
    for (const p of marks) {
      const row = document.createElement('div');
      row.className = 'bookmark-item';
      const jump = document.createElement('button');
      jump.textContent = `🔖 Page ${p}`;
      jump.addEventListener('click', () => this.goTo(p));
      const remove = document.createElement('button');
      remove.className = 'bm-remove';
      remove.textContent = 'Remove';
      remove.addEventListener('click', () => this.toggleBookmark(p));
      row.appendChild(jump);
      row.appendChild(remove);
      list.appendChild(row);
    }
  }

  toggleBookmark(page = this.primaryPage()) {
    if (!this.book) return;
    if (this.book.bookmarks.has(page)) {
      this.book.bookmarks.delete(page);
      this.cb.toast && this.cb.toast(`Bookmark removed from page ${page}`);
    } else {
      this.book.bookmarks.add(page);
      this.cb.toast && this.cb.toast(`🔖 Bookmarked page ${page}`);
    }
    this.cb.onBookmarks && this.cb.onBookmarks(this.bookmarksArray());
    this.updateBookmarkUI();
  }

  tryTogglePrimaryBookmark() {
    if (!this.book) return;
    if (this.book.isGuest) {
      // Guests must sign up to save bookmarks — main opens the gate.
      if (this.cb.onBookmarkGate) this.cb.onBookmarkGate(this.primaryPage());
      return;
    }
    this.toggleBookmark(this.primaryPage());
  }

  // ---------------- lighting ----------------
  buildLightingUI() {
    const wrap = $('lightPresets');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const preset of LIGHTING_PRESETS) {
      const btn = document.createElement('button');
      btn.className = 'light-preset';
      btn.dataset.id = preset.id;
      btn.style.background = preset.swatch;
      btn.innerHTML = `<span>${preset.name}</span><small>${preset.sub}</small>`;
      btn.addEventListener('click', () => this.applyLighting(preset.id, { persist: true }));
      wrap.appendChild(btn);
    }
    const custom = $('customLightColor');
    if (custom) {
      custom.addEventListener('input', (e) => {
        this.applyLighting({ custom: e.target.value }, { persist: false });
      });
      custom.addEventListener('change', (e) => {
        this.applyLighting({ custom: e.target.value }, { persist: true });
      });
    }
  }

  applyLighting(value, { persist = true } = {}) {
    const root = this.el.view;
    let vars;
    let activeId = null;
    if (typeof value === 'string') {
      const preset = LIGHTING_PRESETS.find((p) => p.id === value) || LIGHTING_PRESETS[0];
      vars = preset.vars;
      activeId = preset.id;
      if (this.book) this.book.lighting = preset.id;
    } else if (value && value.custom) {
      const hex = value.custom;
      const bright = luminance(hex) < 0.35 ? 0.82 : 0.98;
      vars = {
        bg1: hexToRgba(hex, 0.55),
        bg2: hex,
        glow: hexToRgba(hex, 0.6),
        filter: `sepia(.3) brightness(${bright}) contrast(1.03)`,
        tint: hexToRgba(hex, 0.16)
      };
      // bg gradients need solid-ish colors; blend by using the hex directly for bg2
      vars.bg1 = hex;
      if (this.book) this.book.lighting = { custom: hex };
    } else {
      vars = LIGHTING_PRESETS[0].vars;
      activeId = 'parchment';
    }
    root.style.setProperty('--reader-bg-1', vars.bg1);
    root.style.setProperty('--reader-bg-2', vars.bg2);
    root.style.setProperty('--reader-glow', vars.glow);
    root.style.setProperty('--page-filter', vars.filter);
    root.style.setProperty('--page-tint', vars.tint);

    document.querySelectorAll('.light-preset').forEach((b) => {
      b.classList.toggle('active', b.dataset.id === activeId);
    });
    if (persist && this.book && this.cb.onLighting) this.cb.onLighting(this.book.lighting);
  }

  // ---------------- rail & panel ----------------
  setRail(collapsed) {
    this.el.main.classList.toggle('rail-collapsed', collapsed);
    this.el.railShowBtn.classList.toggle('hidden', !collapsed);
    $('railToggleBtn').classList.toggle('active', !collapsed);
    setTimeout(() => this.layout(), 320);
  }
  railCollapsed() {
    return this.el.main.classList.contains('rail-collapsed');
  }

  openPanel(tab = 'light') {
    const panel = $('controlPanel');
    panel.classList.remove('hidden');
    document.querySelectorAll('.panel-tab').forEach((t) => t.classList.toggle('active', t.dataset.panel === tab));
    $('panelLight').classList.toggle('hidden', tab !== 'light');
    $('panelMusic').classList.toggle('hidden', tab !== 'music');
    $('lightBtn').classList.toggle('active', tab === 'light');
    $('musicBtn').classList.toggle('active', tab === 'music');
    setTimeout(() => this.layout(), 60);
  }
  closePanel() {
    $('controlPanel').classList.add('hidden');
    $('lightBtn').classList.remove('active');
    $('musicBtn').classList.remove('active');
    setTimeout(() => this.layout(), 60);
  }
  panelOpen() {
    return !$('controlPanel').classList.contains('hidden');
  }

  // ---------------- events ----------------
  wireEvents() {
    $('edgeNext').addEventListener('click', (e) => { e.stopPropagation(); this.next(); });
    $('edgePrev').addEventListener('click', (e) => { e.stopPropagation(); this.prev(); });

    $('bookmarkBtn').addEventListener('click', () => this.tryTogglePrimaryBookmark());
    $('railToggleBtn').addEventListener('click', () => this.setRail(!this.railCollapsed()));
    $('railHideBtn').addEventListener('click', () => this.setRail(true));
    this.el.railShowBtn.addEventListener('click', () => this.setRail(false));

    const tiltBtn = $('tiltBtn');
    if (tiltBtn) {
      tiltBtn.addEventListener('click', () => {
        this.tilt = !this.tilt;
        this.applyTilt();
        this.cb.toast && this.cb.toast(this.tilt ? '3D slant on' : '3D slant off — flat view');
      });
    }

    if (this.el.turnModeSelect) {
      this.el.turnModeSelect.addEventListener('change', (e) => this.setTurnMode(e.target.value));
    }
    if (this.el.scrollView) {
      this.el.scrollView.addEventListener('scroll', () => {
        if (this.scrollRaf) return;
        this.scrollRaf = true;
        requestAnimationFrame(() => {
          this.scrollRaf = false;
          this.updateScrollCurrent();
        });
      });
    }

    $('modeBtn').addEventListener('click', () => {
      const nextSingle = !this.isSingle();
      this.modeOverride = nextSingle ? 'single' : 'spread';
      this.goTo(this.left);
      this.cb.toast && this.cb.toast(nextSingle ? 'Single-page mode' : 'Two-page spread');
    });

    $('zoomInBtn').addEventListener('click', () => { this.zoom = Math.min(3, +(this.zoom + 0.25).toFixed(2)); this.layout(); });
    $('zoomOutBtn').addEventListener('click', () => { this.zoom = Math.max(0.6, +(this.zoom - 0.25).toFixed(2)); this.layout(); });
    $('zoomFitBtn').addEventListener('click', () => { this.zoom = 1; this.layout(); });

    $('lightBtn').addEventListener('click', () => {
      if (this.panelOpen() && $('panelLight') && !$('panelLight').classList.contains('hidden')) this.closePanel();
      else this.openPanel('light');
    });
    $('musicBtn').addEventListener('click', () => {
      if (this.panelOpen() && !$('panelMusic').classList.contains('hidden')) this.closePanel();
      else this.openPanel('music');
    });
    $('panelCloseBtn').addEventListener('click', () => this.closePanel());
    document.querySelectorAll('.panel-tab').forEach((t) => {
      t.addEventListener('click', () => this.openPanel(t.dataset.panel));
    });

    this.el.slider.addEventListener('change', (e) => this.goTo(Number(e.target.value)));
    const go = () => {
      const v = Number(this.el.gotoInput.value);
      if (v >= 1) this.goTo(v);
    };
    $('gotoPageBtn').addEventListener('click', go);
    this.el.gotoInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });

    document.addEventListener('keydown', (e) => {
      if (this.el.view.classList.contains('hidden') || !this.book) return;
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); this.next(); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); this.prev(); }
    });

    // swipe / drag to turn
    let startX = null;
    let startY = null;
    this.el.book.addEventListener('pointerdown', (e) => {
      startX = e.clientX;
      startY = e.clientY;
    });
    this.el.book.addEventListener('pointerup', (e) => {
      if (startX === null) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      startX = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) this.next();
        else this.prev();
      }
    });

    // Hover tilt: the open book subtly turns toward your cursor as you move
    // around it (mouse only, not in scroll mode). CSS transition smooths it.
    this.el.stage.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || !this.book || this.turnMode === 'scroll' || this.flipping) return;
      const r = this.el.stage.getBoundingClientRect();
      const dx = (e.clientX - r.left) / r.width - 0.5;
      const dy = (e.clientY - r.top) / r.height - 0.5;
      this.el.bookPerspective.style.transform = `rotateY(${(dx * 7).toFixed(2)}deg) rotateX(${(-dy * 5).toFixed(2)}deg)`;
    });
    this.el.stage.addEventListener('pointerleave', () => {
      this.el.bookPerspective.style.transform = '';
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const nowSingle = this.computeAutoSingle();
        if (!this.book) return;
        if (!this.modeOverride && nowSingle !== this.isSingle()) {
          this.autoSingle = nowSingle;
          this.goTo(this.left);
        } else {
          this.autoSingle = nowSingle;
          this.layout();
        }
      }, 180);
    });
  }
}
