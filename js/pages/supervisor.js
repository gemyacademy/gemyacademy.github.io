/* مساحة المشرف: كل قسم بيظهر حسب صلاحياته، ومحصور في الكورسات المحددة له (والقواعد بتفرض نفس الحدود) */
import { fs, h, $, ref, col, all, one, session, button, notify, table, date, audit, safeUrl, errorText } from '../app.js';
import { STATUS, COURSES, PERMS } from '../admin-ops.js';
import { select } from './admin-common.js';

const { user, profile } = await session('supervisor', 'login.html');
const perms = new Set(profile.permissions || []), mine = profile.courseIds || [];
const root = $('app');
let open = null, current = mine[0] || '';

const perCourse = async (name) =>
  (await Promise.all(mine.map((c) => all(fs.query(col(name), fs.where('courseId', '==', c)))))).flat();
const newest = (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);
const url = (id) => { const v = $(id).value.trim(); if (v && !safeUrl(v)) throw new Error('الرابط لازم يبدأ بـ https://'); return v; };
const field = (id, label, value = '', type = 'text') => h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, type, value: value ?? '' }));

async function review(r, status, reason) {
  if (r.status === 'approved') throw new Error('الطلب مقبول بالفعل');
  await fs.updateDoc(ref('registrations', r.id), { status, rejectReason: reason, reviewedBy: user.uid, reviewedAt: fs.serverTimestamp() });
  await audit('registration.' + status, r.id, 'مشرف' + (reason ? ': ' + reason : ''));
}

async function registrations(names) {
  const regs = (await perCourse('registrations')).sort(newest);
  const detail = h('div', { id: 'detail' });
  const r = regs.find((x) => x.id === open);
  if (r) {
    const reason = h('input', { id: 'reason', value: r.rejectReason || '', 'aria-label': 'ملاحظة', placeholder: 'سبب الرفض أو المطلوب استكماله (اختياري)' });
    const move = (status, label) => button(label, async () => { await review(r, status, reason.value.trim()); notify('اتحدثت الحالة: ' + STATUS[status]); await draw(); }, 'outline');
    const info = [['الاسم', r.fullName], ['البريد', r.email], ['الهاتف', r.phone], ['الكورس', names[r.courseId] || r.courseName],
      ['طريقة الدفع', r.paymentMethod], ['صاحب التحويل', r.senderName], ['مرجع التحويل', r.transferRef], ['ملاحظات', r.notes], ['الحالة', STATUS[r.status]], ['ملاحظة المراجعة', r.rejectReason]];
    detail.append(h('section', { class: 'card' }, h('h3', {}, 'تفاصيل الطلب'), table(['البيان', 'القيمة'], info.filter((i) => i[1]).map(([k, v]) => [k, h('bdi', {}, v)])),
      r.status === 'approved' ? h('p', {}, 'الطلب مقبول.') : h('div', {}, reason, h('div', { class: 'row' },
        move('reviewing', 'قيد المراجعة'), move('needs_info', 'مطلوب استكمال'), move('rejected', 'رفض'))),
      h('p', { class: 'muted' }, 'القبول وتفعيل الحساب من صلاحيات المالك بس، وهو اللي بيأكد وصول التحويل.')));
  }
  return h('section', { class: 'card', id: 'sup-registrations' }, h('h2', {}, 'طلبات كورساتك'),
    h('div', { id: 'list' }, table(['الاسم', 'البريد', 'الكورس', 'التاريخ', 'الحالة', ''], regs.map((x) => [
      x.fullName, h('bdi', {}, x.email), names[x.courseId] || x.courseName, date(x.createdAt), h('span', { class: 'badge' }, STATUS[x.status]),
      button('تفاصيل', async () => { open = x.id; await draw(); $('detail').scrollIntoView(); }, 'outline')]), 'مفيش طلبات على كورساتك')), detail);
}

async function students(names) {
  const enr = await perCourse('enrollments');
  return h('section', { class: 'card', id: 'sup-students' }, h('h2', {}, 'طلاب كورساتك'),
    table(['الطالب', 'رقم الطالب', 'الكورس', 'رقم الاشتراك', 'الحالة', 'تاريخ القبول'], enr.map((e) => [
      e.studentName, h('bdi', {}, e.studentNumber), names[e.courseId] || e.courseId, h('bdi', {}, e.number),
      h('span', { class: 'badge' }, e.status === 'active' ? 'مفعّل' : 'موقوف'), date(e.approvedAt)]), 'مفيش طلاب مشتركين لسه'));
}

async function content(names) {
  if (!current) return null;
  const [links, lessons] = await Promise.all([one(ref('courseLinks', current)), all(fs.query(col('courses', current, 'lessons'), fs.orderBy('order')))]);
  const pick = Object.fromEntries(mine.map((c) => [c, names[c] || c]));
  return h('section', { class: 'card', id: 'sup-content' }, h('h2', {}, 'محتوى الكورسات'),
    select('course-pick', pick, current, async (e) => { current = e.target.value; await draw(); }, 'الكورس'),
    field('l-youtube', 'رابط قائمة يوتيوب', links?.youtube, 'url'), field('l-channel', 'رابط قناة تيليجرام', links?.telegramChannel, 'url'), field('l-group', 'رابط جروب تيليجرام', links?.telegramGroup, 'url'),
    button('احفظ الروابط', async () => {
      await fs.setDoc(ref('courseLinks', current), { youtube: url('l-youtube'), telegramChannel: url('l-channel'), telegramGroup: url('l-group') });
      await audit('course.update', current, 'مشرف'); notify('اتحفظ');
    }),
    h('h3', {}, 'الدروس'),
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
    }));
}

async function draw() {
  try {
    const courses = await all(col('courses'));
    const names = { ...COURSES, ...Object.fromEntries(courses.map((c) => [c.id, c.name])) };
    const head = h('section', { class: 'card' }, h('h2', {}, 'أهلًا ', h('bdi', {}, profile.name)),
      h('p', {}, 'صلاحياتك: ', [...perms].map((p) => PERMS[p] || p).join('، ') || '—'),
      h('p', {}, 'كورساتك: ', mine.map((c) => names[c] || c).join('، ') || '—'));
    const parts = [head];
    if (perms.has('manageContent')) parts.push(h('section', { class: 'card', id: 'sup-site-content' }, h('h2', {}, 'الفيديوهات القصيرة والمكتبة المجانية'),
      h('p', {}, 'إضافة وتعديل وترتيب ونشر محتوى الموقع العام.'), h('a', { class: 'btn', href: 'content.html' }, 'إدارة المحتوى')));
    if (perms.has('manageBooks')) parts.push(h('section', { class: 'card', id: 'sup-books' }, h('h2', {}, 'مكتبة GEMY Academy الرقمية'),
      h('p', {}, 'إضافة الكتب وتعديلها ونشرها وإخفاؤها.'), h('a', { class: 'btn', href: 'books.html' }, 'إدارة مكتبة الكتب')));
    if (!mine.length) { if (!perms.has('manageContent') && !perms.has('manageBooks')) parts.push(h('p', { class: 'card' }, 'لسه مفيش كورسات محددة لك. كلم المالك.')); }
    else {
      if (perms.has('reviewRegistrations')) parts.push(await registrations(names));
      if (perms.has('manageStudents') || perms.has('manageSubscriptions')) parts.push(await students(names));
      if (perms.has('manageCourses')) parts.push(await content(names));
    }
    root.className = 'stack';
    root.replaceChildren(...parts.filter(Boolean));
  } catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'card' }, errorText(e))); }
}
await draw();
