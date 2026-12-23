import { fs, db, h, ref, col, all, button, notify, audit } from '../app.js';
import { COURSES, STATUS } from '../admin-ops.js';
import { adminPage, download } from './admin-common.js';

const BACKUP = ['users', 'registrations', 'courses', 'courseLinks', 'enrollments', 'payments', 'progress', 'certificates', 'counters', 'videos', 'library', 'books'];  // books: بيانات الكتب بس؛ ملفات PDF بتفضل في Firestore والنسخ الأصلية على Google Drive
const encode = (v) => v && typeof v.toDate === 'function' ? { __time: v.toDate().toISOString() }
  : Array.isArray(v) ? v.map(encode) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)])) : v;
const decode = (v) => v && typeof v === 'object' && v.__time ? fs.Timestamp.fromDate(new Date(v.__time))
  : Array.isArray(v) ? v.map(decode) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)])) : v;

async function backup() {
  const data = { version: 1, at: new Date().toISOString(), docs: {} };
  const read = async (path) => (await fs.getDocs(fs.collection(db, path))).docs.forEach((d) => { data.docs[path + '/' + d.id] = encode(d.data()); });
  for (const c of BACKUP) await read(c);
  for (const c of await all(col('courses'))) await read(`courses/${c.id}/lessons`);
  await audit('backup.export', 'all', Object.keys(data.docs).length + ' docs');
  return data;
}
async function restore(file) {
  const data = JSON.parse(await file.text());
  if (data.version !== 1) throw new Error('ملف نسخة احتياطية غير معروف');
  let count = 0, skipped = 0;
  for (const [path, value] of Object.entries(data.docs)) {
    // حساب المالك لا يُنشأ ولا يُستبدل من نسخة احتياطية
    if (!BACKUP.concat('courses').includes(path.split('/')[0]) || (path.startsWith('users/') && value.role === 'owner')) { skipped++; continue; }
    await fs.setDoc(fs.doc(db, path), decode(value)); count++;
  }
  await audit('backup.restore', 'all', `${count} restored, ${skipped} skipped`);
  return count;
}

adminPage(async (ctx, draw) => {
  const [regs, users, courses, enrollments] = await Promise.all(['registrations', 'users', 'courses', 'enrollments'].map((c) => all(col(c))));
  const by = (s) => regs.filter((r) => r.status === s).length;
  const students = users.filter((u) => u.role === 'student');
  const month = Date.now() - 30 * 864e5;
  const stat = (label, value, key) => h('div', { class: 'card', 'data-stat': key }, h('b', {}, value), label);
  const perCourse = Object.entries({ ...COURSES, ...Object.fromEntries(courses.map((c) => [c.id, c.name])) })
    .map(([id, name]) => stat(name, enrollments.filter((e) => e.courseId === id && e.status === 'active').length, 'course-' + id));
  const file = h('input', { type: 'file', accept: '.json', id: 'restore-file', 'aria-label': 'ملف النسخة الاحتياطية' });
  const csv = () => {
    const head = ['createdAt', 'fullName', 'email', 'phone', 'type', 'courseName', 'status', 'rejectReason'];
    const cell = (v) => { let s = String(v?.toDate ? v.toDate().toISOString() : v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    download('gemy-registrations.csv', '\ufeff' + [head, ...regs.map((r) => head.map((k) => r[k]))].map((row) => row.map(cell).join(',')).join('\r\n'), 'text/csv');
  };
  const waiting = by('new') + by('reviewing');
  return [
    waiting ? h('p', { class: 'note' }, `عندك ${waiting} طلب محتاج مراجعة. `, h('a', { href: 'registrations.html' }, 'افتح الطلبات')) : null,
    h('div', { class: 'stats' }, stat('إجمالي الطلبات', regs.length, 'total'), ...Object.entries(STATUS).map(([k, t]) => stat(t, by(k), k)),
      stat('الطلاب المقبولين', students.length, 'students'), stat('النشطين آخر 30 يوم', students.filter((s) => s.status === 'active' && s.lastLoginAt?.toMillis() > month).length, 'active'),
      stat('عدد الكورسات', courses.filter((c) => c.id !== 'free').length, 'courses')),
    h('h2', {}, 'الاشتراكات المفعّلة لكل كورس'), h('div', { class: 'stats' }, ...perCourse),
    courses.length < Object.keys(COURSES).length ? h('section', { class: 'card' }, h('p', {}, 'أول تشغيل: أضف المجالات الأربعة والمكتبة المجانية لقاعدة البيانات.'),
      button('أضف الكورسات الأساسية', async () => {
        const have = new Set(courses.map((c) => c.id));
        for (const [id, name] of Object.entries(COURSES)) if (!have.has(id))
          await fs.setDoc(ref('courses', id), { name, type: id === 'free' ? 'free' : 'paid', price: 0, status: 'published', createdAt: fs.serverTimestamp() });
        await audit('course.seed', 'courses'); notify('اتضافت'); await draw();
      })) : null,
    h('section', { class: 'card' }, h('h2', {}, 'التقارير والنسخ الاحتياطي'), h('p', { class: 'muted' }, 'النسخة فيها بيانات الطلاب: احفظها في مكان خاص ومترفعهاش على GitHub.'),
      h('div', { class: 'row' }, button('تصدير الطلبات CSV', csv, 'outline'),
        button('تنزيل نسخة احتياطية', async () => download('gemy-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(await backup(), null, 1), 'application/json'))),
      h('div', { class: 'row' }, file, button('استرجاع من ملف', async () => {
        if (!file.files[0]) throw new Error('اختار ملف النسخة الأول');
        if (!confirm('هيتم استبدال السجلات الموجودة بنسخة الملف. متأكد؟')) return;
        notify(`اترجع ${await restore(file.files[0])} سجل`); await draw();
      }, 'outline'))),
  ];
});
