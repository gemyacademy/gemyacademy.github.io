import { fs, h, ref, col, all, one, button, notify, table, date, audit } from '../app.js';
import { COURSES, enrol, setEnrollmentStatus } from '../admin-ops.js';
import { adminPage, select } from './admin-common.js';

const wanted = new URLSearchParams(location.search).get('id');
adminPage(async (ctx, draw) => {
  if (!wanted) {
    const students = (await all(col('users'))).filter((u) => u.role === 'student');
    return [table(['رقم الطالب', 'الاسم', 'البريد', 'الهاتف', ''], students.map((u) => [h('bdi', {}, u.studentNumber), u.name, h('bdi', {}, u.email), h('bdi', {}, u.phone),
      h('a', { class: 'btn outline', href: 'students.html?id=' + encodeURIComponent(u.id) }, 'الملف')]), 'مفيش طلاب لسه')];
  }
  const u = await one(ref('users', wanted));
  if (!u) return [h('p', { class: 'card' }, 'الحساب غير موجود')];
  const mine = (c) => all(fs.query(col(c), fs.where('uid', '==', u.id)));
  const [enrollments, progress, certs] = await Promise.all([mine('enrollments'), mine('progress'), mine('certificates')]);
  const rows = await Promise.all(enrollments.map(async (e) => {
    const lessons = await all(col('courses', e.courseId, 'lessons'));
    const done = (progress.find((p) => p.courseId === e.courseId)?.completed || []).filter((id) => lessons.some((l) => l.id === id)).length;
    const cert = certs.find((c) => c.id === u.id + '__' + e.courseId);
    const complete = lessons.length > 0 && done === lessons.length && e.status === 'active' && e.courseId !== 'free';
    return [COURSES[e.courseId] || e.courseId, h('bdi', {}, e.number), e.status === 'active' ? 'مفعّل' : 'موقوف',
      lessons.length ? `${done} من ${lessons.length}` : 'مفيش دروس',
      cert ? h('bdi', {}, cert.number) : complete ? button('أصدر الشهادة', async () => {
        await fs.setDoc(ref('certificates', u.id + '__' + e.courseId), { uid: u.id, courseId: e.courseId, studentName: u.name,
          courseName: COURSES[e.courseId] || e.courseId, number: 'CERT-' + e.number, issuedAt: fs.serverTimestamp() });
        await audit('certificate.issue', u.id + '__' + e.courseId); notify('اتصدرت'); await draw();
      }) : '—',
      button(e.status === 'active' ? 'إيقاف' : 'تفعيل', async () => { await setEnrollmentStatus(e, e.status === 'active' ? 'suspended' : 'active'); await draw(); }, 'outline')];
  }));
  const course = select('add-course', COURSES, 'sales', null, 'الكورس');
  return [
    h('section', { class: 'card' }, h('h2', {}, u.name), table(['رقم الطالب', 'البريد', 'الهاتف', 'تاريخ الإنشاء', 'آخر دخول'],
      [[h('bdi', {}, u.studentNumber), h('bdi', {}, u.email), h('bdi', {}, u.phone), date(u.createdAt), date(u.lastLoginAt)]])),
    table(['الكورس', 'رقم الاشتراك', 'الحالة', 'التقدم', 'الشهادة', ''], rows, 'مفيش اشتراكات'),
    u.role === 'student' ? h('div', { class: 'row' }, course, button('أضف اشتراك', async () => {
      await enrol({ email: u.email, fullName: u.name, phone: u.phone, courseId: course.value }); notify('اتضاف'); await draw();
    })) : null];
});
