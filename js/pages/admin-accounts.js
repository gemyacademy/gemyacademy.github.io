import { h, $, col, all, button, notify, table, date } from '../app.js';
import { COURSES, enrol, setAccountStatus, sendSetup } from '../admin-ops.js';
import { adminPage, select } from './admin-common.js';

const ROLE = { owner: 'مالك', supervisor: 'مشرف', student: 'طالب' };
let q = '', role = '';
adminPage(async (ctx, draw) => {
  const [users, regs] = await Promise.all([all(col('users')), all(col('registrations'))]);
  const requested = new Set(regs.map((r) => r.email));
  const list = h('div');
  const render = () => {
    const term = q.trim().toLowerCase();
    const rows = users.filter((u) => (!role || u.role === role) && (!term || [u.name, u.email, u.studentNumber].some((v) => (v || '').toLowerCase().includes(term))));
    list.replaceChildren(table(['الاسم', 'البريد', 'رقم الطالب', 'النوع', 'الحالة', 'اتعمل', 'آخر دخول', 'إجراءات'], rows.map((u) => [
      u.name, h('bdi', {}, u.email), h('bdi', {}, u.studentNumber || '—'), ROLE[u.role] + (u.role === 'student' && !requested.has(u.email) ? ' (بدون طلب)' : ''),
      h('span', { class: 'badge' }, u.status === 'active' ? 'مفعّل' : 'موقوف'), date(u.createdAt), date(u.lastLoginAt),
      u.role === 'owner' ? '—' : h('div', { class: 'row' },
        h('a', { class: 'btn outline', href: 'students.html?id=' + encodeURIComponent(u.id) }, 'الملف'),
        button(u.status === 'active' ? 'إيقاف' : 'تفعيل', async () => { await setAccountStatus(u, u.status === 'active' ? 'disabled' : 'active'); notify('تم'); await draw(); }, 'outline'),
        button('رابط كلمة المرور', async () => { await sendSetup(u.email); notify('اتبعت الرابط'); }, 'outline'))])));
  };
  render();
  const input = (id, placeholder, type = 'text') => h('input', { id, type, placeholder, 'aria-label': placeholder });
  return [
    h('div', { class: 'row' }, h('input', { type: 'search', id: 'q', value: q, placeholder: 'ابحث بالاسم أو البريد أو رقم الطالب', 'aria-label': 'بحث', oninput: (e) => { q = e.target.value; render(); } }),
      select('role-filter', { '': 'كل الأنواع', ...ROLE }, role, (e) => { role = e.target.value; render(); }, 'نوع الحساب')),
    list,
    h('section', { class: 'card' }, h('h2', {}, 'إضافة حساب طالب من غير طلب'),
      h('div', { class: 'row' }, input('m-name', 'الاسم بالكامل'), input('m-email', 'البريد الإلكتروني', 'email'), input('m-phone', 'الهاتف', 'tel'),
        select('m-course', { '': 'من غير اشتراك', ...COURSES }, '', null, 'الكورس')),
      button('أنشئ الحساب', async () => {
        const name = $('m-name').value.trim(), email = $('m-email').value.trim();
        if (name.length < 3 || !/^\S+@\S+\.\S{2,}$/.test(email)) throw new Error('اكتب اسم وبريد صحيحين');
        const res = await enrol({ email, fullName: name, phone: $('m-phone').value.trim(), courseId: $('m-course').value });
        notify('اتعمل الحساب ' + res.studentNumber); await draw();
      })),
    h('p', { class: 'muted' }, 'حساب دخول اتعمل من غير ملف (لو حصل) مش بيظهر هنا؛ بيتراجع من Firebase Console ← Authentication.')];
});
