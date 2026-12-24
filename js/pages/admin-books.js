/* إدارة مكتبة الكتب الرقمية: للمالك وللمشرف اللي عنده صلاحية «إدارة مكتبة الكتب الرقمية».
   مفيش حذف نهائي: «حذف من العرض» بيغير الحالة بس، والإصدارات القديمة لملف PDF بتفضل محفوظة. */
import { fs, fa, auth, h, $, ref, col, all, session, button, notify, table, date, audit, errorText } from '../app.js';
import { BOOK_CATEGORIES, BOOK_LANGUAGES, BOOK_STATUS, BOOK_ACCESS, coverOf, sizeText, newestFirst, uploadBookFile, compressCover } from '../books.js';

const { user, profile } = await session('any', 'login.html');
const allowed = profile.role === 'owner' || (profile.role === 'supervisor' && (profile.permissions || []).includes('manageBooks'));
if (!allowed) { await fa.signOut(auth); location.replace('login.html'); await new Promise(() => {}); }
if (profile.role === 'supervisor') {
  document.querySelector('.admin-nav').replaceChildren(h('a', { href: 'review.html' }, 'مساحة المشرف'), h('a', { href: 'books.html', 'aria-current': 'page' }, 'مكتبة الكتب'));
  document.querySelector('.brand').setAttribute('href', 'review.html');
}

const root = $('app');
let editing = null, view = 'active', coverData = null;
const opt = (id, options, value, label) => h('select', { id, 'aria-label': label }, Object.entries(options).map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
const list = (arr) => Object.fromEntries(arr.map((x) => [x, x]));
const field = (label, control) => h('div', { class: 'field' }, h('label', { for: control.id }, label), control);
const input = (id, value = '', type = 'text', extra = {}) => h('input', { id, type, value: value ?? '', ...extra });
const progressText = h('p', { id: 'upload-progress', class: 'muted', role: 'status' });

function readForm() {
  const title = $('b-title').value.trim(), author = $('b-author').value.trim();
  if (title.length < 2) throw new Error('اكتب اسم الكتاب (حرفين على الأقل)');
  if (!author) throw new Error('اكتب اسم المؤلف');
  return { title, author, description: $('b-desc').value.trim(), category: $('b-category').value, language: $('b-language').value,
    access: $('b-access').value, status: $('b-status').value };
}

async function draw() {
  root.dataset.busy = '1';  // بيساعد الاختبارات تستنى لحد ما الصفحة تخلص تحديث
  try {
    const books = (await all(col('books'))).sort(newestFirst);
    const current = books.find((b) => b.id === editing) || null;
    const shown = books.filter((b) => (view === 'removed') === (b.status === 'removed'));
    coverData = null;

    const coverInput = input('b-cover', '', 'file', { accept: 'image/jpeg,image/png,image/webp' });
    const coverPreview = h('div', { class: 'cover-preview' }, current ? coverOf(current, 'cover small') : null);
    coverInput.addEventListener('change', async () => {
      try {
        if (!coverInput.files[0]) return;
        coverData = await compressCover(coverInput.files[0]);
        coverPreview.replaceChildren(h('img', { class: 'cover small', src: coverData, alt: 'معاينة الغلاف' }));
      } catch (e) { coverInput.value = ''; notify(errorText(e), true); }
    });
    const pdfInput = input('b-pdf', '', 'file', { accept: 'application/pdf,.pdf' });

    const save = async () => {
      const data = readForm();
      const pdf = pdfInput.files[0];
      if (!current && !pdf) throw new Error('اختار ملف PDF للكتاب');
      if (current && pdf && !confirm('هيتم رفع إصدار جديد من ملف الكتاب. الإصدار الحالي هيفضل محفوظ وتقدر ترجعله. نكمل؟')) return;
      const id = current?.id || fs.doc(col('books')).id;
      const body = { ...data, updatedAt: fs.serverTimestamp(), updatedBy: user.uid };
      if (coverData) body.cover = coverData;
      if (pdf) {
        const version = Math.max(0, ...(current?.versions || []).map((v) => v.version || 0)) + 1;
        const v = await uploadBookFile(id, pdf, version, user.uid, (done, total) => { progressText.textContent = `جارٍ رفع الملف: ${done} من ${total}`; });
        Object.assign(body, { currentFile: v.fileId, fileChunks: v.chunks, fileSize: v.size, fileName: v.name, versions: [...(current?.versions || []), v] });
      }
      if (current) await fs.updateDoc(ref('books', id), body);
      else await fs.setDoc(ref('books', id), { cover: '', ...body, createdAt: fs.serverTimestamp() });
      await audit(current ? 'books.update' : 'books.create', id, data.title + ' | ' + data.status + (pdf ? ' | ملف جديد' : ''));
      progressText.textContent = '';
      editing = null; await draw();
      notify(data.status === 'published' ? 'اتحفظ واتنشر' : 'اتحفظ ومخفي عن الزوار');
    };
    const setStatus = async (b, status, done) => {
      await fs.updateDoc(ref('books', b.id), { status, updatedAt: fs.serverTimestamp(), updatedBy: user.uid });
      await audit('books.' + status, b.id, b.title); await draw(); notify(done);
    };
    const useVersion = async (b, v) => {
      if (!confirm(`ترجع الكتاب للإصدار ${v.version}؟ الإصدار الحالي هيفضل محفوظ.`)) return;
      await fs.updateDoc(ref('books', b.id), { currentFile: v.fileId, fileChunks: v.chunks, fileSize: v.size, fileName: v.name, updatedAt: fs.serverTimestamp(), updatedBy: user.uid });
      await audit('books.version', b.id, b.title + ' → v' + v.version); await draw(); notify('اترجع للإصدار ' + v.version);
    };

    const versions = current ? h('section', { class: 'card', id: 'versions' }, h('h3', {}, 'إصدارات ملف الكتاب'),
      table(['الإصدار', 'اسم الملف', 'الحجم', 'تاريخ الرفع', ''], (current.versions || []).slice().reverse().map((v) => [
        v.version, h('bdi', {}, v.name || '—'), sizeText(v.size || 0), v.uploadedAt ? new Date(v.uploadedAt).toLocaleString('ar-EG') : '—',
        v.fileId === current.currentFile ? h('span', { class: 'badge' }, 'الحالي') : button('رجّع للإصدار ده', () => useVersion(current, v), 'outline')]))) : null;

    const form = h('section', { class: 'card', id: 'book-form' }, h('h2', {}, current ? 'تعديل: ' + current.title : 'إضافة كتاب جديد'),
      h('div', { class: 'row' }, field('اسم الكتاب', input('b-title', current?.title)), field('اسم المؤلف', input('b-author', current?.author))),
      field('وصف مختصر', h('textarea', { id: 'b-desc', rows: 3, maxlength: 1500 }, current?.description || '')),
      h('div', { class: 'row' },
        field('التصنيف', opt('b-category', list(BOOK_CATEGORIES), current?.category || BOOK_CATEGORIES[0], 'التصنيف')),
        field('لغة الكتاب', opt('b-language', list(BOOK_LANGUAGES), current?.language || BOOK_LANGUAGES[0], 'لغة الكتاب')),
        field('مين يقدر يقرأ', opt('b-access', BOOK_ACCESS, current?.access || 'public', 'مين يقدر يقرأ')),
        field('الحالة', opt('b-status', { hidden: BOOK_STATUS.hidden, published: BOOK_STATUS.published }, current?.status === 'published' ? 'published' : 'hidden', 'الحالة'))),
      h('div', { class: 'row' },
        field('غلاف الكتاب (صورة، اختياري)', coverInput), coverPreview,
        field(current ? 'استبدال ملف PDF بإصدار جديد (اختياري)' : 'ملف PDF', pdfInput)),
      h('p', { class: 'muted' }, 'الملف بيتحفظ مقسّم داخل قاعدة البيانات، ومفيش رابط مباشر ليه. الزوار بيقروه من القارئ بس. كل استبدال بيحتفظ بالإصدار اللي قبله.'),
      progressText,
      h('div', { class: 'row' }, button('احفظ', save, 'gold'),
        current ? h('a', { class: 'btn outline', href: '../book.html?id=' + encodeURIComponent(current.id), target: '_blank', rel: 'noopener' }, 'معاينة صفحة الكتاب') : null,
        current ? button('إلغاء التعديل', async () => { editing = null; await draw(); }, 'outline') : null),
      versions);

    const rows = shown.map((b) => [coverOf(b, 'cover tiny'), b.title, b.author, b.category, h('span', { class: 'badge' }, BOOK_STATUS[b.status] + (b.access === 'members' ? ' · للأعضاء' : '')),
      'v' + Math.max(0, ...(b.versions || []).filter((v) => v.fileId === b.currentFile).map((v) => v.version)), date(b.createdAt),
      h('div', { class: 'row' },
        button('تعديل', async () => { editing = b.id; await draw(); $('book-form').scrollIntoView(); }, 'outline'),
        b.status === 'removed' ? button('استرجاع (مخفي)', () => setStatus(b, 'hidden', 'اترجع كمخفي'), 'outline')
          : button(b.status === 'published' ? 'إخفاء' : 'نشر', () => setStatus(b, b.status === 'published' ? 'hidden' : 'published', b.status === 'published' ? 'اتخفى' : 'اتنشر'), 'outline'),
        b.status !== 'removed' ? button('حذف من العرض', async () => {
          const typed = prompt(`حذف «${b.title}» من العرض؟\nالكتاب وكل ملفاته هيفضلوا محفوظين وتقدر تسترجعه.\nللتأكيد اكتب كلمة: حذف`);
          if ((typed || '').trim() !== 'حذف') { notify('ماتمش الحذف'); return; }
          await setStatus(b, 'removed', 'اتشال من العرض');
        }, 'outline') : null)]);

    root.className = 'stack';
    root.replaceChildren(
      h('div', { class: 'filters', role: 'tablist' }, Object.entries({ active: 'الكتب', removed: 'المحذوفة من العرض' }).map(([k, t]) =>
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === view), class: k === view ? 'btn' : 'btn outline', onclick: async () => { view = k; await draw(); } }, t))),
      h('section', { class: 'card' }, h('h2', {}, view === 'removed' ? 'المحذوفة من العرض' : 'كتب المكتبة'),
        h('div', { id: 'books-list' }, table(['الغلاف', 'اسم الكتاب', 'المؤلف', 'التصنيف', 'الحالة', 'الإصدار', 'تاريخ الإضافة', 'إجراءات'], rows, 'مفيش كتب لسه'))),
      form);
  } catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'card' }, e.code === 'permission-denied' ? 'مكتبة الكتب لسه مستنية تفعيل قواعد الأمان الجديدة على قاعدة البيانات. بعد التفعيل هتقدر تضيف الكتب من هنا.' : errorText(e))); }
  finally { delete root.dataset.busy; }
}
await draw();
