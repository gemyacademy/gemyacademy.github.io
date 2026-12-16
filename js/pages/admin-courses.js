import { fs, h, $, ref, col, all, one, button, notify, table, audit, safeUrl } from '../app.js';
import { COURSES } from '../admin-ops.js';
import { adminPage, select } from './admin-common.js';

let current = 'sales';
const url = (id) => { const v = $(id).value.trim(); if (v && !safeUrl(v)) throw new Error('الرابط لازم يبدأ بـ https://'); return v; };
const field = (id, label, value = '', type = 'text') => h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, type, value }));

adminPage(async (ctx, draw) => {
  const courses = await all(col('courses'));
  const names = { ...COURSES, ...Object.fromEntries(courses.map((c) => [c.id, c.name])) };
  const c = courses.find((x) => x.id === current);
  const [links, lessons] = await Promise.all([one(ref('courseLinks', current)), all(fs.query(col('courses', current, 'lessons'), fs.orderBy('order')))]);
  const picker = select('course-pick', names, current, async (e) => { current = e.target.value; await draw(); }, 'الكورس');
  if (!c) return [h('div', { class: 'row' }, picker), h('p', { class: 'card' }, 'أضف الكورسات الأساسية من لوحة التحكم الأول.')];
  const price = field('c-price', 'السعر بالجنيه', c.price || 0, 'number');
  return [
    h('div', { class: 'row' }, picker),
    h('section', { class: 'card' }, h('h2', {}, 'بيانات الكورس وروابطه'), field('c-name', 'اسم الكورس', c.name), price,
      field('l-youtube', 'رابط قائمة يوتيوب', links?.youtube, 'url'), field('l-channel', 'رابط قناة تيليجرام', links?.telegramChannel, 'url'), field('l-group', 'رابط جروب تيليجرام', links?.telegramGroup, 'url'),
      h('p', { class: 'muted' }, 'الروابط بتظهر للمشتركين المقبولين بس. رابط يوتيوب غير المدرج ممكن يتنقل، فغيّره لو اتسرب.'),
      button('احفظ', async () => {
        const data = { youtube: url('l-youtube'), telegramChannel: url('l-channel'), telegramGroup: url('l-group') };
        await fs.updateDoc(ref('courses', current), { name: $('c-name').value.trim() || c.name, price: Number($('c-price').value) || 0 });
        await fs.setDoc(ref('courseLinks', current), data);
        await audit('course.update', current); notify('اتحفظ');
      })),
    h('section', { class: 'card' }, h('h2', {}, 'الدروس'),
      table(['الترتيب', 'العنوان', 'الرابط', ''], lessons.map((l) => [l.order, l.title, safeUrl(l.url) ? h('a', { href: l.url, target: '_blank', rel: 'noopener' }, 'فتح') : '—',
        button('حذف', async () => {
          if (!confirm('حذف الدرس "' + l.title + '" نهائيًا؟')) return;
          await fs.deleteDoc(ref('courses', current, 'lessons', l.id)); await audit('lesson.delete', current + '/' + l.id, l.title); await draw();
        }, 'outline')]), 'مفيش دروس'),
      h('div', { class: 'row' }, field('n-title', 'عنوان الدرس'), field('n-url', 'رابط الدرس', '', 'url'), field('n-order', 'الترتيب', lessons.length + 1, 'number')),
      button('أضف الدرس', async () => {
        const title = $('n-title').value.trim();
        if (!title) throw new Error('اكتب عنوان الدرس');
        const added = await fs.addDoc(col('courses', current, 'lessons'), { title, url: url('n-url'), order: Number($('n-order').value) || lessons.length + 1 });
        await audit('lesson.add', current + '/' + added.id, title); await draw();
      })),
    h('section', { class: 'card' }, h('h2', {}, 'كورس جديد'), h('div', { class: 'row' }, field('new-id', 'معرّف بالإنجليزي (مثال negotiation)'), field('new-name', 'اسم الكورس')),
      button('أنشئ', async () => {
        const id = $('new-id').value.trim(), name = $('new-name').value.trim();
        if (!/^[a-z0-9-]{3,40}$/.test(id) || !name) throw new Error('المعرّف حروف إنجليزي صغيرة وأرقام و - فقط');
        if (names[id]) throw new Error('المعرّف مستخدم');
        await fs.setDoc(ref('courses', id), { name, type: 'paid', price: 0, status: 'published', createdAt: fs.serverTimestamp() });
        await audit('course.create', id); current = id; await draw();
      }, 'outline'),
      h('p', { class: 'muted' }, 'ظهوره في صفحة التسجيل العامة محتاج إضافته للقائمة هناك.'))];
});
