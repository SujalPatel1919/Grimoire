import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const docs = new Map(); // key -> { pdf, totalPages, title, author }
// Separate caches: thumbnails must never evict full-page renders (that caused
// pages to re-render — and blank-flash — mid-flip).
const mainCache = new Map(); // key -> Promise<dataURL>
const thumbCache = new Map();
const MAX_MAIN = 48;
const MAX_THUMB = 160;

export async function loadPdf(key, blob) {
  if (docs.has(key)) return docs.get(key);
  const buf = await blob.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
  let title = '';
  let author = '';
  try {
    const meta = await pdf.getMetadata();
    title = (meta.info && (meta.info.Title || meta.info.title)) || '';
    author = (meta.info && (meta.info.Author || meta.info.author)) || '';
  } catch (_) {
    /* metadata optional */
  }
  const info = { pdf, totalPages: pdf.numPages, title, author };
  docs.set(key, info);
  return info;
}

export function unloadPdf(key) {
  docs.delete(key);
  for (const cache of [mainCache, thumbCache]) {
    for (const k of [...cache.keys()]) {
      if (k.startsWith(key + '|')) cache.delete(k);
    }
  }
}

async function decodeImage(url) {
  // Fully decode the bitmap now so assigning it to <img> later paints instantly
  // instead of showing a blank cream page while the browser decodes.
  try {
    const img = new Image();
    img.src = url;
    if (img.decode) await img.decode();
  } catch (_) {
    /* decode is best-effort */
  }
}

/**
 * Render a page to a data URL image.
 * @param {string} key doc key used in loadPdf
 * @param {number} pageNum 1-indexed (clamped)
 * @param {number} targetWidth desired image width in px
 */
export function renderPage(key, pageNum, targetWidth = 1000, mime = 'image/png', opts = {}) {
  const info = docs.get(key);
  if (!info) return Promise.reject(new Error('PDF not loaded'));
  pageNum = Math.max(1, Math.min(pageNum, info.totalPages));
  const isThumb = opts.cache === 'thumb';
  const cache = isThumb ? thumbCache : mainCache;
  const maxEntries = isThumb ? MAX_THUMB : MAX_MAIN;
  const cacheKey = `${key}|${pageNum}|${targetWidth}|${mime}`;
  if (cache.has(cacheKey)) {
    // LRU refresh: recently used pages survive eviction.
    const hit = cache.get(cacheKey);
    cache.delete(cacheKey);
    cache.set(cacheKey, hit);
    return hit;
  }

  const promise = (async () => {
    const page = await info.pdf.getPage(pageNum);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = targetWidth / vp1.width;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f3e8cf';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    page.cleanup();
    const url = canvas.toDataURL(mime, mime === 'image/jpeg' ? 0.82 : undefined);
    if (!isThumb) await decodeImage(url);
    return url;
  })();

  if (cache.size >= maxEntries) {
    const first = cache.keys().next().value;
    cache.delete(first);
  }
  cache.set(cacheKey, promise);
  promise.catch(() => cache.delete(cacheKey));
  return promise;
}

export async function pageAspect(key, pageNum = 1) {
  const info = docs.get(key);
  if (!info) return 0.72;
  const page = await info.pdf.getPage(Math.min(pageNum, info.totalPages));
  const vp = page.getViewport({ scale: 1 });
  const ratio = vp.width / vp.height;
  page.cleanup();
  return ratio;
}
