/* قارئ PDF داخل الموقع: الأجزاء بتتحمل من Firestore عند الحاجة بس، وكل صفحة بتترسم على canvas.
   مفيش رابط للملف، ولا طبقة نص للنسخ، وأزرار التنزيل والطباعة مش موجودة.
   ده بيقلل فرص أخذ الملف، لكن أي محتوى بيظهر على الشاشة ممكن يتصوّر؛ الحماية الكاملة 100% مش ممكنة. */
import { $, h, fa, auth, one, ref, notify } from '../app.js';
import { getBook, chunkLoader } from '../books.js';

const root = $('reader-app');
const id = new URLSearchParams(location.search).get('id') || '';
const stopWith = (title, text, extra = null) => root.replaceChildren(h('section', { class: 'card center' }, h('h1', {}, title),
  h('p', { class: 'muted' }, text), h('div', { class: 'actions center' }, extra, h('a', { class: 'btn outline', href: 'books.html' }, 'رجوع للمكتبة'))));

const signedInActive = () => new Promise((resolve) => {
  const stop = fa.onAuthStateChanged(auth, async (user) => {
    stop();
    try { resolve(Boolean(user && (await one(ref('users', user.uid)))?.status === 'active')); } catch { resolve(false); }
  });
});

/* منع الطرق السهلة للحفظ والطباعة والنسخ أثناء القراءة */
function guard() {
  document.body.classList.add('reading');
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('.reader')) e.preventDefault(); });
  document.addEventListener('dragstart', (e) => { if (e.target.closest('.reader')) e.preventDefault(); });
  document.addEventListener('copy', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && /^[spc]$/i.test(e.key)) e.preventDefault();
  });
}

async function start() {
  if (!window.GEMY_FIREBASE || !id) return stopWith('الكتاب ده مش متاح', 'الرابط ناقص أو غلط.');
  let book = null;
  try { book = await getBook(id); } catch (e) { console.error(e); }
  if (!book || !book.fileChunks) return stopWith('الكتاب ده مش متاح', 'ممكن يكون اتشال أو الرابط غلط.');
  if (book.access === 'members' && book.status === 'published' && !(await signedInActive()))
    return stopWith('الكتاب ده للأعضاء', 'ادخل حسابك المجاني عشان تقرأه.', h('a', { class: 'btn', href: 'login.html' }, 'دخول الأعضاء'));
  document.title = 'قراءة: ' + book.title + ' | GEMY Academy';
  guard();

  root.replaceChildren(h('section', { class: 'card center' }, h('h1', {}, book.title), h('p', {}, 'جارٍ فتح الكتاب...'), h('progress', { 'aria-label': 'فتح الكتاب' })));
  // تحميل تدريجي: أول جزء وفهرس الملف الأول، وباقي الأجزاء لما القارئ يوصل لصفحاتها
  const range = chunkLoader(book, () => { root.dataset.loaded = String(Number(root.dataset.loaded || 0) + 1); });
  let pdfjs;
  try {
    [, pdfjs] = await Promise.all([range(0, Math.min(1024, book.fileSize)), import('../../vendor/pdfjs/pdf.min.mjs')]);
  } catch (e) {
    console.error(e);
    if (/permission/.test(e.code || '')) return stopWith('مش مسموح تقرأ الكتاب ده', 'الكتاب ممكن يكون للأعضاء أو اتخفى.', h('a', { class: 'btn', href: 'login.html' }, 'دخول الأعضاء'));
    return stopWith('تعذر تحميل الكتاب', 'حاول تاني بعد شوية. لو المشكلة استمرت بلغ الإدارة.');
  }
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  let opened = false, failOpen;
  const failed = new Promise((_, reject) => { failOpen = reject; });
  const transport = new pdfjs.PDFDataRangeTransport(book.fileSize, null);
  transport.requestDataRange = (begin, end) => {
    range(begin, end).then((data) => transport.onDataRange(begin, data)).catch((e) => {
      console.error(e);
      if (!opened) failOpen(e);
      else notify('تعذر تحميل الصفحة. اتأكد من الاتصال وحدّث الصفحة.', true);
    });
  };
  let pdf;
  try {
    pdf = await Promise.race([failed, pdfjs.getDocument({ range: transport, disableAutoFetch: true, disableStream: true,
      isEvalSupported: false, enableXfa: false, disableFontFace: false }).promise]);
    opened = true;
  } catch (e) { console.error(e); return stopWith('تعذر فتح الكتاب', 'حاول تاني بعد شوية. لو المشكلة استمرت بلغ الإدارة.'); }
  viewer(book, pdf);
}

function viewer(book, pdf) {
  const total = pdf.numPages;
  let page = 1, mode = 'width', zoom = 1, task = null, drawing = 0;
  // dir=ltr ضروري: pdf.js بيرسم الحروف بترتيب جاهز، ولو الـ canvas ورث RTL من الصفحة العربي بيظهر متداخل
  const canvas = h('canvas', { class: 'page-canvas', dir: 'ltr', 'aria-label': 'صفحة من الكتاب', draggable: 'false' });
  const stage = h('div', { class: 'stage', tabindex: '0' }, canvas);
  const waiting = h('p', { class: 'muted small center', id: 'page-wait', role: 'status', hidden: true }, 'جارٍ تحميل الصفحة...');
  const pageInput = h('input', { type: 'number', id: 'page-input', min: 1, max: total, value: 1, inputmode: 'numeric', 'aria-label': 'رقم الصفحة' });
  const zoomLabel = h('span', { class: 'zoom-label', id: 'zoom-label' }, '100%');
  const btn = (label, title, fn, idv) => h('button', { type: 'button', class: 'btn outline', title, 'aria-label': title, id: idv, onclick: fn }, label);

  async function render() {
    const mine = ++drawing;
    const slow = setTimeout(() => { if (mine === drawing) waiting.hidden = false; }, 400);
    const settle = () => { clearTimeout(slow); if (mine === drawing) waiting.hidden = true; };
    const p = await pdf.getPage(page);
    if (mine !== drawing) { settle(); return; }
    const base = p.getViewport({ scale: 1 });
    const width = stage.clientWidth - 16, height = Math.max(320, window.innerHeight - stage.getBoundingClientRect().top - 24);
    const fit = mode === 'page' ? Math.min(width / base.width, height / base.height) : width / base.width;
    const scale = Math.max(0.25, Math.min(6, fit * zoom));
    const view = p.getViewport({ scale });
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    task?.cancel();
    canvas.width = Math.floor(view.width * ratio); canvas.height = Math.floor(view.height * ratio);
    canvas.style.width = Math.floor(view.width) + 'px'; canvas.style.height = Math.floor(view.height) + 'px';
    task = p.render({ canvasContext: canvas.getContext('2d'), viewport: view, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null });
    try { await task.promise; } catch (e) { if (e?.name !== 'RenderingCancelledException') console.error(e); }
    settle();
    if (mine !== drawing) return;
    pageInput.value = page; zoomLabel.textContent = Math.round(zoom * 100) + '%';
    prev.disabled = page <= 1; next.disabled = page >= total;
    stage.dataset.page = String(page);
  }
  const go = (n) => { const v = Math.min(total, Math.max(1, Math.round(n) || 1)); if (v !== page) { page = v; stage.scrollTop = 0; render(); } else pageInput.value = page; };
  const prev = btn('السابقة', 'الصفحة السابقة', () => go(page - 1), 'prev-page');
  const next = btn('التالية', 'الصفحة التالية', () => go(page + 1), 'next-page');
  pageInput.addEventListener('change', () => go(Number(pageInput.value)));
  pageInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(Number(pageInput.value)); });

  const toolbar = h('div', { class: 'reader-bar', role: 'toolbar', 'aria-label': 'أدوات القراءة' },
    h('div', { class: 'row' }, next, h('label', { class: 'page-box', for: 'page-input' }, 'صفحة ', pageInput, h('span', { id: 'page-total' }, ' من ' + total)), prev),
    h('div', { class: 'row' },
      btn('−', 'تصغير', () => { zoom = Math.max(0.4, +(zoom - 0.2).toFixed(2)); render(); }, 'zoom-out'), zoomLabel,
      btn('+', 'تكبير', () => { zoom = Math.min(4, +(zoom + 0.2).toFixed(2)); render(); }, 'zoom-in'),
      btn('ملاءمة العرض', 'ملاءمة عرض الصفحة مع الشاشة', () => { mode = 'width'; zoom = 1; render(); }, 'fit-width'),
      btn('الصفحة كاملة', 'عرض الصفحة كاملة على الشاشة', () => { mode = 'page'; zoom = 1; render(); }, 'fit-page'),
      document.fullscreenEnabled ? btn('ملء الشاشة', 'ملء الشاشة', () => (document.fullscreenElement ? document.exitFullscreen() : reader.requestFullscreen()), 'full-screen') : null));
  const reader = h('section', { class: 'reader', 'data-book': book.id },
    h('div', { class: 'reader-head' }, h('h1', {}, book.title), h('p', { class: 'muted' }, book.author)),
    book.status !== 'published' ? h('p', { class: 'note' }, 'معاينة للإدارة: الكتاب ده مش منشور للزوار.') : null,
    toolbar, waiting, stage, h('p', { class: 'muted small center' }, 'القراءة من داخل الموقع بس. التنزيل والطباعة والنسخ مش متاحين.'));
  root.replaceChildren(reader);

  document.addEventListener('keydown', (e) => {
    if (e.target === pageInput) return;
    // الكتب العربية بتتقلب لليسار: السهم الأيسر = التالية
    if (e.key === 'ArrowLeft' || e.key === 'PageDown') { e.preventDefault(); go(page + 1); }
    if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); go(page - 1); }
  });
  let resize;
  window.addEventListener('resize', () => { clearTimeout(resize); resize = setTimeout(render, 200); });
  document.addEventListener('fullscreenchange', () => setTimeout(render, 100));
  render();
}

await start();
