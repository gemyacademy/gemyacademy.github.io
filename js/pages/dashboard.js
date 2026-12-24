import { auth, fa, fs, $, h, ref, col, all, one, session, button, notify, errorText, date, link, safeUrl, table } from '../app.js';
import { COURSES } from '../admin-ops.js';
import { libraryCard, browser, byOrder } from '../content.js';

const { user, profile } = await session('any', 'login.html');
if (profile.role === 'supervisor') { location.replace('admin/review.html'); await new Promise(() => {}); }
const STATE = { active: 'مفعّل', suspended: 'موقوف' };

async function courseCard(en) {
  const name = COURSES[en.courseId] || (await one(ref('courses', en.courseId)))?.name || en.courseId;
  const card = h('section', { class: 'card', 'data-course': en.courseId }, h('h2', {}, name),
    h('p', {}, h('span', { class: 'badge' }, STATE[en.status] || en.status), en.courseId === 'free' ? ' رقم العضوية: ' : ' رقم الاشتراك: ', h('bdi', {}, en.number), ' · من ', date(en.approvedAt)));
  if (en.status !== 'active') { card.append(h('p', {}, (en.courseId === 'free' ? 'العضوية موقوفة' : 'الكورس ده موقوف') + ' حاليًا. للاستفسار كلم الإدارة.')); return card; }
  const [links, lessons, progress, cert] = await Promise.all([
    one(ref('courseLinks', en.courseId)),
    all(fs.query(col('courses', en.courseId, 'lessons'), fs.orderBy('order'))),
    one(ref('progress', user.uid + '__' + en.courseId)).catch(() => null),
    one(ref('certificates', user.uid + '__' + en.courseId)).catch(() => null),
  ]);
  const buttons = [link(links?.youtube, 'قائمة المحاضرات'), link(links?.telegramChannel, 'قناة تيليجرام'), link(links?.telegramGroup, 'جروب تيليجرام')].filter(Boolean);
  if (buttons.length) card.append(h('div', { class: 'row' }, buttons));
  if (!lessons.length) { card.append(h('p', { class: 'muted' }, 'الدروس هتتضاف قريبًا.')); return card; }
  const done = new Set(progress?.completed || []);
  const bar = h('progress', { max: lessons.length }), label = h('p');
  const refresh = () => {
    const count = lessons.filter((l) => done.has(l.id)).length;
    bar.value = count;
    label.textContent = `التقدم: ${Math.round((count / lessons.length) * 100)}% — خلصت ${count} وفاضل ${lessons.length - count}`;
  };
  refresh();
  card.append(label, bar, h('ul', { class: 'lessons' }, lessons.map((l) => h('li', {},
    h('input', { type: 'checkbox', id: en.courseId + l.id, checked: done.has(l.id), onchange: async (ev) => {
      ev.target.checked ? done.add(l.id) : done.delete(l.id);
      try {
        await fs.setDoc(ref('progress', user.uid + '__' + en.courseId), { uid: user.uid, courseId: en.courseId, completed: [...done], updatedAt: fs.serverTimestamp() });
        refresh();
      } catch (e) { notify(errorText(e), true); }
    } }),
    h('label', { for: en.courseId + l.id }, l.title),
    safeUrl(l.url) ? h('a', { href: l.url, target: '_blank', rel: 'noopener' }, 'شاهد') : null))));
  if (cert) card.append(h('div', { class: 'row' }, button('عرض الشهادة', () => showCertificate(cert), 'gold')));
  return card;
}

function showCertificate(c) {
  document.querySelector('.certificate')?.remove();
  const box = h('section', { class: 'card certificate' }, h('p', {}, 'GEMY Academy'), h('h2', {}, 'شهادة إتمام'), h('p', {}, 'تشهد الأكاديمية بأن'),
    h('h3', {}, c.studentName), h('p', {}, 'أتم دروس كورس ' + c.courseName), h('p', {}, h('bdi', {}, c.number), ' · ', date(c.issuedAt)),
    h('div', { class: 'row' }, button('طباعة أو حفظ PDF', () => { document.body.classList.add('printing'); window.print(); document.body.classList.remove('printing'); }),
      button('إغلاق', () => box.remove(), 'outline')));
  $('app').prepend(box);
  box.scrollIntoView();
}

/* مواد المكتبة المجانية (العامة + مواد الأعضاء) لأي حساب نشط، إلا لو المالك أوقف عضويته المجانية */
async function freeLibrary(enrollments) {
  const member = !enrollments.some((e) => e.courseId === 'free' && e.status !== 'active');
  const q = member ? fs.query(col('library'), fs.where('status', '==', 'published'))
    : fs.query(col('library'), fs.where('status', '==', 'published'), fs.where('access', '==', 'public'));
  // لو قواعد المشروع لسه بتربط مواد الأعضاء بالعضوية المجانية، نعرض المواد العامة بدل ما القسم يختفي
  const open = fs.query(col('library'), fs.where('status', '==', 'published'), fs.where('access', '==', 'public'));
  const items = (await all(q).catch(() => all(open)).catch(() => [])).sort(byOrder);
  if (!items.length) return null;
  return h('section', { class: 'card', id: 'member-library' }, h('h2', {}, 'المكتبة المجانية'), browser(items, libraryCard, { search: true }));
}

function settings() {
  const input = (id, label, value, type = 'text') => h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, type, value }));
  return h('section', { class: 'card' }, h('h2', {}, 'إعدادات الحساب'),
    input('set-name', 'الاسم', profile.name), input('set-phone', 'رقم الهاتف', profile.phone, 'tel'),
    button('احفظ البيانات', async () => {
      await fs.updateDoc(ref('users', user.uid), { name: $('set-name').value.trim(), phone: $('set-phone').value.trim() });
      notify('اتحفظت');
    }),
    h('hr'), input('old-pass', 'كلمة المرور الحالية', '', 'password'), input('new-pass', 'كلمة المرور الجديدة (8 حروف على الأقل)', '', 'password'),
    button('غيّر كلمة المرور', async () => {
      if ($('new-pass').value.length < 8) throw { code: 'auth/weak-password' };
      await fa.reauthenticateWithCredential(auth.currentUser, fa.EmailAuthProvider.credential(user.email, $('old-pass').value));
      await fa.updatePassword(auth.currentUser, $('new-pass').value);
      $('old-pass').value = $('new-pass').value = '';
      notify('اتغيرت كلمة المرور');
    }, 'outline'));
}

try {
  const enrollments = await all(fs.query(col('enrollments'), fs.where('uid', '==', user.uid)));
  enrollments.sort((a, b) => (a.courseId === 'free') - (b.courseId === 'free'));
  const cards = await Promise.all(enrollments.map(courseCard));
  $('app').className = 'stack';
  $('app').replaceChildren(
    h('section', { class: 'card' }, h('h2', {}, profile.name),
      table(['رقم الطالب', 'البريد', 'الهاتف', 'تاريخ إنشاء الحساب'], [[h('bdi', {}, profile.studentNumber || '—'), h('bdi', {}, profile.email), h('bdi', {}, profile.phone), date(profile.createdAt)]])),
    ...(cards.length ? cards : [h('p', { class: 'card' }, 'حسابك مفعّل، وكل المحتوى المجاني متاح ليك.')]),
    await freeLibrary(enrollments),
    settings());
} catch (e) { console.error(e); $('app').textContent = errorText(e); }
