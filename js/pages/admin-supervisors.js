import { fs, h, $, col, all, button, notify, table, date } from '../app.js';
import { COURSES, PERMS, addSupervisor, updateSupervisor, setAccountStatus, sendSetup } from '../admin-ops.js';
import { adminPage } from './admin-common.js';

const checks = (name, options, chosen = []) => h('div', { class: 'checks', role: 'group', 'aria-label': name },
  Object.entries(options).map(([v, t]) => h('label', {}, h('input', { type: 'checkbox', name, value: v, checked: chosen.includes(v) }), t)));
const picked = (box, name) => [...box.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
const need = (permissions, courseIds) => {
  if (!permissions.length) throw new Error('اختار صلاحية واحدة على الأقل');
  // الكورسات مطلوبة لكل الصلاحيات ما عدا إدارة الفيديوهات والمكتبة ومكتبة الكتب
  if (!courseIds.length && permissions.some((p) => p !== 'manageContent' && p !== 'manageBooks')) throw new Error('اختار كورس واحد على الأقل للصلاحيات المرتبطة بالكورسات');
};

let open = null;
adminPage(async (ctx, draw) => {
  const [sups, courses] = await Promise.all([all(fs.query(col('users'), fs.where('role', '==', 'supervisor'))), all(col('courses'))]);
  const names = { ...COURSES, ...Object.fromEntries(courses.map((c) => [c.id, c.name])) };
  const labels = (ids, map) => (ids || []).map((i) => map[i] || i).join('، ') || '—';

  const editor = h('div', { id: 'editor' });
  const s = sups.find((x) => x.id === open);
  if (s) {
    const box = h('section', { class: 'card' }, h('h2', {}, 'تعديل صلاحيات ', h('bdi', {}, s.name)),
      h('h3', {}, 'الصلاحيات'), checks('e-perm', PERMS, s.permissions), h('h3', {}, 'الكورسات'), checks('e-course', names, s.courseIds));
    box.append(h('div', { class: 'row' },
      button('احفظ الصلاحيات', async () => {
        const permissions = picked(box, 'e-perm'), courseIds = picked(box, 'e-course');
        need(permissions, courseIds);
        await updateSupervisor(s, { permissions, courseIds }); notify('اتحفظت الصلاحيات'); open = null; await draw();
      }, 'gold'),
      button('إلغاء', async () => { open = null; await draw(); }, 'outline')));
    editor.append(box);
  }

  const form = h('section', { class: 'card', id: 'add-supervisor' }, h('h2', {}, 'إضافة مشرف'),
    h('div', { class: 'row' },
      h('input', { id: 's-name', placeholder: 'الاسم بالكامل', 'aria-label': 'الاسم بالكامل' }),
      h('input', { id: 's-email', type: 'email', placeholder: 'البريد الإلكتروني', 'aria-label': 'البريد الإلكتروني' }),
      h('input', { id: 's-phone', type: 'tel', placeholder: 'الهاتف (اختياري)', 'aria-label': 'الهاتف' })),
    h('h3', {}, 'الصلاحيات'), checks('n-perm', PERMS), h('h3', {}, 'الكورسات اللي يتابعها'), checks('n-course', names));
  form.append(button('أضف المشرف', async () => {
    const name = $('s-name').value.trim(), email = $('s-email').value.trim();
    if (name.length < 3 || !/^\S+@\S+\.\S{2,}$/.test(email)) throw new Error('اكتب اسم وبريد صحيحين');
    const permissions = picked(form, 'n-perm'), courseIds = picked(form, 'n-course');
    need(permissions, courseIds);
    await addSupervisor({ name, email, phone: $('s-phone').value.trim(), permissions, courseIds });
    notify('اتضاف المشرف واتبعتله رابط تعيين كلمة المرور'); await draw();
  }, 'gold'));

  return [
    table(['الاسم', 'البريد', 'الحالة', 'الصلاحيات', 'الكورسات', 'آخر دخول', 'إجراءات'], sups.map((u) => [
      u.name, h('bdi', {}, u.email), h('span', { class: 'badge' }, u.status === 'active' ? 'مفعّل' : 'موقوف'),
      labels(u.permissions, PERMS), labels(u.courseIds, names), date(u.lastLoginAt),
      h('div', { class: 'row' },
        button('تعديل', async () => { open = u.id; await draw(); $('editor').scrollIntoView(); }, 'outline'),
        button(u.status === 'active' ? 'إيقاف' : 'تفعيل', async () => { await setAccountStatus(u, u.status === 'active' ? 'disabled' : 'active'); notify('تم'); await draw(); }, 'outline'),
        button('رابط كلمة المرور', async () => { await sendSetup(u.email); notify('اتبعت الرابط'); }, 'outline'))]), 'مفيش مشرفين لسه'),
    editor,
    form,
    h('p', { class: 'muted' }, 'المشرف يدخل من صفحة دخول الأعضاء أو الإدارة، ويشوف الكورسات المحددة له بس. مايقدرش يقبل طلبات أو يشوف المدفوعات أو ينشئ حسابات؛ القبول والتفعيل للمالك فقط.')];
});
