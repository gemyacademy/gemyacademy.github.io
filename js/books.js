/* مكتبة GEMY Academy الرقمية: أدوات مشتركة بين صفحات الزوار ولوحة الإدارة.
   ملف PDF بيتخزن داخل Firestore كأجزاء (books/{id}/files/{fileId}/chunks/{n})، ومفيش رابط مباشر للملف.
   القواعد بتسمح بقراءة الأجزاء للإصدار الحالي من كتاب منشور بس. */
import { fs, h, ref, col, all, one } from './app.js';

export const BOOK_CATEGORIES = ['المبيعات', 'الإدارة', 'التسويق', 'التنمية البشرية والذاتية', 'عام'];
export const BOOK_LANGUAGES = ['العربية', 'الإنجليزية', 'أخرى'];
export const BOOK_STATUS = { published: 'منشور', hidden: 'مخفي', removed: 'محذوف من العرض' };
export const BOOK_ACCESS = { public: 'متاح لكل الزوار', members: 'للأعضاء بعد تسجيل الدخول' };
export const CHUNK = 900000;          // أقل من حد المستند في Firestore (1 MiB)
export const MAX_PDF = 60 * 1024 * 1024;
export const COVER_MAX = 160000;      // طول صورة الغلاف بعد الضغط (data URL)

export const bookDate = (b) => b.createdAt?.toDate ? b.createdAt.toDate().toLocaleDateString('ar-EG', { dateStyle: 'medium' }) : '';
export const sizeText = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(n / 1024)) + ' ك.ب';
export const newestFirst = (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);

export async function publishedBooks() {
  return (await all(fs.query(col('books'), fs.where('status', '==', 'published')))).sort(newestFirst);
}
export const getBook = (id) => one(ref('books', id));

export function coverOf(b, cls = 'cover') {
  if (/^data:image\/(jpeg|png|webp);base64,/.test(b.cover || '')) return h('img', { class: cls, src: b.cover, alt: 'غلاف ' + b.title, loading: 'lazy' });
  return h('div', { class: cls + ' cover-blank', 'aria-hidden': 'true' }, h('span', {}, b.title));
}

export function bookCard(b, href = 'book.html?id=' + encodeURIComponent(b.id)) {
  return h('article', { class: 'card book', 'data-book': b.id || '' },
    h('a', { class: 'book-link', href, 'aria-label': 'تفاصيل كتاب ' + b.title }, coverOf(b)),
    h('div', { class: 'book-body' },
      h('div', { class: 'row' }, h('span', { class: 'tag' }, b.category), b.access === 'members' ? h('span', { class: 'badge' }, 'للأعضاء') : null),
      h('h3', {}, h('a', { href }, b.title)), h('p', { class: 'muted' }, b.author),
      b.description ? h('p', { class: 'book-desc' }, b.description) : null,
      b.fileChunks ? h('a', { class: 'btn read', href: 'reader.html?id=' + encodeURIComponent(b.id), 'aria-label': 'اقرأ الكتاب: ' + b.title }, 'اقرأ الكتاب') : null));
}

/* بحث بالاسم أو المؤلف + تصفية بالتصنيف */
export function bookBrowser(items, { empty = 'الكتب هتتضاف هنا قريب.' } = {}) {
  let cat = '', q = '';
  const grid = h('div', { class: 'grid books' });
  const cats = [...new Set(items.map((i) => i.category).filter(Boolean))];
  const render = () => {
    const term = q.trim().toLowerCase();
    const shown = items.filter((i) => (!cat || i.category === cat) && (!term || [i.title, i.author].some((t) => (t || '').toLowerCase().includes(term))));
    grid.replaceChildren(...(shown.length ? shown.map((b) => bookCard(b)) : [h('p', { class: 'card center muted' }, items.length ? 'مفيش كتب مطابقة للبحث' : empty)]));
  };
  const buttons = [''].concat(cats).map((c) => {
    const b = h('button', { type: 'button', class: c ? 'btn outline' : 'btn', 'aria-pressed': String(!c) }, c || 'الكل');
    b.addEventListener('click', () => {
      cat = c;
      for (const o of buttons) { o.className = o === b ? 'btn' : 'btn outline'; o.setAttribute('aria-pressed', String(o === b)); }
      render();
    });
    return b;
  });
  render();
  return h('div', { class: 'stack' },
    h('input', { type: 'search', class: 'search', id: 'book-search', placeholder: 'ابحث باسم الكتاب أو المؤلف', 'aria-label': 'ابحث باسم الكتاب أو المؤلف', oninput: (e) => { q = e.target.value; render(); } }),
    cats.length ? h('div', { class: 'filters', role: 'group', 'aria-label': 'التصنيف' }, buttons) : null, grid);
}

/* تحميل تدريجي: القارئ بيطلب الجزء اللي محتاجه بس وقت ما يحتاجه، والأجزاء في الذاكرة فقط (من غير رابط تنزيل).
   fetchChunk بيحاول 3 مرات قبل ما يبلّغ بالفشل، وكل جزء بيتقري مرة واحدة بس في الجلسة. */
export function chunkLoader(b, onLoad = () => {}) {
  const cache = new Map();
  const fetchChunk = async (n) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const snap = await fs.getDoc(ref('books', b.id, 'files', b.currentFile, 'chunks', String(n)));
        if (!snap.exists()) throw new Error('ملف الكتاب ناقص؛ بلغ الإدارة');
        onLoad(n);
        return snap.data().data.toUint8Array();
      } catch (e) {
        if (attempt >= 3 || /permission/.test(e.code || '')) throw e;
        await new Promise((r) => setTimeout(r, 600 * attempt));
      }
    }
  };
  const chunk = (n) => {
    if (!cache.has(n)) cache.set(n, fetchChunk(n).catch((e) => { cache.delete(n); throw e; }));
    return cache.get(n);
  };
  /* بايتات الملف من begin لحد end (من غير end) */
  return async function range(begin, end) {
    const first = Math.floor(begin / CHUNK), last = Math.floor((end - 1) / CHUNK);
    const parts = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => chunk(first + i)));
    const out = new Uint8Array(end - begin);
    parts.forEach((p, i) => {
      const start = (first + i) * CHUNK, from = Math.max(begin, start), to = Math.min(end, start + p.length);
      if (to > from) out.set(p.subarray(from - start, to - start), from - begin);
    });
    return out;
  };
}

/* رفع ملف PDF كإصدار جديد. يرجع بيانات الإصدار؛ الكتاب نفسه بيتحدث بعد نجاح الرفع بالكامل */
export async function uploadBookFile(bookId, file, version, uid, onProgress = () => {}) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') throw new Error('الملف مش PDF صحيح');
  if (bytes.length > MAX_PDF) throw new Error('حجم الملف أكبر من ' + sizeText(MAX_PDF));
  const fileId = 'v' + version + '-' + Date.now().toString(36);
  const chunks = Math.ceil(bytes.length / CHUNK);
  const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
  for (let n = 0; n < chunks; n++) {
    await fs.setDoc(ref('books', bookId, 'files', fileId, 'chunks', String(n)), { data: fs.Bytes.fromUint8Array(bytes.slice(n * CHUNK, (n + 1) * CHUNK)) });
    onProgress(n + 1, chunks);
  }
  const name = file.name.slice(0, 120);
  await fs.setDoc(ref('books', bookId, 'files', fileId), { version, name, size: bytes.length, chunks, sha256, createdAt: fs.serverTimestamp(), by: uid });
  return { fileId, version, name, size: bytes.length, chunks, sha256, uploadedAt: new Date().toISOString() };
}

/* يصغّر صورة الغلاف ويحولها JPEG مضغوط عشان صفحة المكتبة تفضل خفيفة */
export async function compressCover(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('الغلاف لازم يكون صورة JPG أو PNG أو WEBP');
  const img = await createImageBitmap(file);
  for (const [width, quality] of [[420, 0.8], [360, 0.7], [300, 0.6], [240, 0.5]]) {
    const scale = Math.min(1, width / img.width);
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= COVER_MAX) return url;
  }
  throw new Error('صورة الغلاف كبيرة جدًا، جرّب صورة أصغر');
}
