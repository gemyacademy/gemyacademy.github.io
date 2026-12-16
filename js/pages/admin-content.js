/* إدارة المحتوى العام: الفيديوهات القصيرة والمكتبة المجانية. للمالك وللمشرف اللي عنده صلاحية إدارة المحتوى. */
import { fs, fa, auth, h, $, ref, col, all, session, button, notify, table, date, audit, safeUrl, errorText } from '../app.js';
import { CATEGORIES, KINDS, ACCESS, platform, tiktokThumbnail, videoCard, libraryCard, byOrder } from '../content.js';

const { profile } = await session('any', 'login.html');
const allowed = profile.role === 'owner' || (profile.role === 'supervisor' && (profile.permissions || []).includes('manageContent'));
if (!allowed) { await fa.signOut(auth); location.replace('login.html'); await new Promise(() => {}); }
if (profile.role === 'supervisor') {
  document.querySelector('.admin-nav').replaceChildren(h('a', { href: 'review.html' }, 'مساحة المشرف'), h('a', { href: 'content.html', 'aria-current': 'page' }, 'المحتوى'));
  document.querySelector('.brand').setAttribute('href', 'review.html');
}

const TABS = { videos: 'الفيديوهات القصيرة', library: 'المكتبة المجانية' };
const PLATFORM = { youtube: 'YouTube', tiktok: 'TikTok', other: 'رابط آخر' };
const STATE = { hidden: 'مخفي (مسودة)', published: 'منشور' };
let tab = 'videos', editing = null, keep = null;
const FIELDS = ['f-title', 'f-desc', 'f-category', 'f-kind', 'f-access', 'f-order', 'f-status', 'f-url', 'f-thumb'];
const root = $('app');

const opt = (id, options, value, label) => h('select', { id, 'aria-label': label }, Object.entries(options).map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
const field = (label, control) => h('div', { class: 'field' }, h('label', { for: control.id }, label), control);
const input = (id, value = '', type = 'text', placeholder = '') => h('input', { id, type, value: value ?? '', placeholder });

function readForm() {
  const title = $('f-title').value.trim(), url = $('f-url').value.trim(), thumbnail = $('f-thumb').value.trim();
  if (title.length < 2) throw new Error('اكتب عنوان (حرفين على الأقل)');
  if (!safeUrl(url)) throw new Error('الرابط لازم يبدأ بـ https://');
  if (thumbnail && !safeUrl(thumbnail)) throw new Error('رابط الصورة المصغرة لازم يبدأ بـ https://');
  return {
    title, url, thumbnail, description: $('f-desc').value.trim(), category: $('f-category').value,
    kind: tab === 'videos' ? platform(url) : $('f-kind').value, access: tab === 'videos' ? 'public' : $('f-access').value,
    order: Number($('f-order').value) || 1, status: $('f-status').value,
  };
}

async function draw() {
  // اللي اتكتب في النموذج ومااتحفظش بيفضل زي ما هو لو الصفحة اتحدثت بسبب إجراء على عنصر تاني
  const key = tab + '|' + (editing || ''), same = keep && keep.key === key;
  keep = { key };
  try {
    const items = (await all(col(tab))).sort(byOrder);
    const current = items.find((i) => i.id === editing) || null;
    const card = tab === 'videos' ? videoCard : libraryCard;
    const preview = h('div', { id: 'preview' });

    const save = async () => {
      const data = readForm();
      if (tab === 'videos' && data.kind === 'tiktok' && !data.thumbnail) data.thumbnail = await tiktokThumbnail(data.url);
      const body = { ...data, updatedAt: fs.serverTimestamp() };
      if (current) await fs.updateDoc(ref(tab, current.id), body);
      else await fs.addDoc(col(tab), { ...body, createdAt: fs.serverTimestamp() });
      await audit('content.' + tab + '.save', current?.id || 'new', data.title + ' | ' + data.status);
      editing = null; keep = null; await draw(); notify(data.status === 'published' ? 'اتحفظ واتنشر' : 'اتحفظ كمسودة مخفية');
    };
    const move = async (i, dir) => {
      const other = items[i + dir];
      if (!other) return;
      const a = items[i];
      // ترتيب ثابت 1..n ثم تبديل العنصرين
      const order = items.map((x, n) => n + 1);
      [order[i], order[i + dir]] = [order[i + dir], order[i]];
      await Promise.all(items.map((x, n) => x.order === order[n] ? null : fs.updateDoc(ref(tab, x.id), { order: order[n], updatedAt: fs.serverTimestamp() })));
      await audit('content.' + tab + '.order', a.id, a.title + ' ↔ ' + other.title); await draw();
    };

    const form = h('section', { class: 'card', id: 'content-form' }, h('h2', {}, current ? 'تعديل: ' + current.title : 'إضافة ' + (tab === 'videos' ? 'فيديو قصير' : 'مادة للمكتبة')),
      field('العنوان', input('f-title', current?.title)),
      field('الوصف (اختياري)', h('textarea', { id: 'f-desc', rows: 2 }, current?.description || '')),
      h('div', { class: 'row' },
        field('التصنيف', opt('f-category', Object.fromEntries(CATEGORIES.map((c) => [c, c])), current?.category || CATEGORIES[0], 'التصنيف')),
        tab === 'library' ? field('النوع', opt('f-kind', KINDS, current?.kind || 'pdf', 'النوع')) : null,
        tab === 'library' ? field('مين يشوفها', opt('f-access', ACCESS, current?.access || 'public', 'مين يشوفها')) : null,
        field('الترتيب', input('f-order', current?.order ?? items.length + 1, 'number')),
        field('الحالة', opt('f-status', STATE, current?.status || 'hidden', 'الحالة'))),
      field(tab === 'videos' ? 'رابط الفيديو المنشور (YouTube أو TikTok)' : 'رابط المادة (Google Drive أو YouTube أو أي رابط https)', input('f-url', current?.url, 'url', 'https://')),
      field('رابط صورة مصغرة (اختياري؛ YouTube بيتجاب تلقائي)', input('f-thumb', current?.thumbnail, 'url', 'https://')),
      h('p', { class: 'muted' }, tab === 'videos' ? 'الفيديو بيفضل على المنصة؛ الموقع بيعرض الصورة ويشغّله من رابطه.' : 'الملفات بتفضل على Google Drive أو أي مكان خارجي؛ الموقع بيحفظ الرابط بس. خلي مشاركة الملف «أي حد معاه الرابط».'),
      h('div', { class: 'row' },
        button('معاينة', async () => { const d = readForm(); preview.replaceChildren(h('p', { class: 'muted' }, 'معاينة زي ما هتظهر للزوار:'), h('div', { class: 'preview' }, card({ ...d, id: 'preview' }))); }, 'outline'),
        button('احفظ', save, 'gold'),
        current ? button('إلغاء التعديل', async () => { editing = null; keep = null; await draw(); }, 'outline') : null),
      preview);

    const rows = items.map((x, i) => [x.order, x.title, x.category, tab === 'videos' ? PLATFORM[x.kind] || x.kind : KINDS[x.kind] + (x.access === 'members' ? ' · للأعضاء' : ''),
      h('span', { class: 'badge' }, STATE[x.status]), date(x.updatedAt),
      h('div', { class: 'row' },
        button('↑', () => move(i, -1), 'outline'), button('↓', () => move(i, 1), 'outline'),
        button('تعديل', async () => { editing = x.id; keep = null; await draw(); $('content-form').scrollIntoView(); }, 'outline'),
        button(x.status === 'published' ? 'إخفاء' : 'نشر', async () => {
          const status = x.status === 'published' ? 'hidden' : 'published';
          await fs.updateDoc(ref(tab, x.id), { status, updatedAt: fs.serverTimestamp() });
          await audit('content.' + tab + '.' + status, x.id, x.title); await draw(); notify(status === 'published' ? 'اتنشر' : 'اتخفى');
        }, 'outline'),
        button('حذف', async () => {
          if (!confirm('حذف "' + x.title + '" نهائيًا من الموقع؟ (الملف الأصلي على المنصة مش هيتمسح)')) return;
          await fs.deleteDoc(ref(tab, x.id)); await audit('content.' + tab + '.delete', x.id, x.title); await draw(); notify('اتحذف');
        }, 'outline'))]);

    root.className = 'stack';
    const typed = same && $('content-form') ? Object.fromEntries(FIELDS.filter((f) => $(f)).map((f) => [f, $(f).value])) : null;
    root.replaceChildren(
      h('div', { class: 'filters', role: 'tablist' }, Object.entries(TABS).map(([k, t]) =>
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === tab), class: k === tab ? 'btn' : 'btn outline', onclick: async () => { tab = k; editing = null; keep = null; await draw(); } }, t))),
      h('section', { class: 'card' }, h('h2', {}, TABS[tab]),
        h('div', { id: 'content-list' }, table(['الترتيب', 'العنوان', 'التصنيف', tab === 'videos' ? 'المنصة' : 'النوع', 'الحالة', 'آخر تعديل', 'إجراءات'], rows, 'مفيش محتوى لسه'))),
      form);
    if (typed) for (const [f, v] of Object.entries(typed)) if ($(f)) $(f).value = v;
  } catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'card' }, errorText(e))); }
}
await draw();
