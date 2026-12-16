import { fs, h, $, col, all, button, notify, table, date } from '../app.js';
import { STATUS, COURSES, setStatus, approve } from '../admin-ops.js';
import { adminPage, select } from './admin-common.js';

let filter = { q: '', course: '', status: '' }, open = null;
adminPage(async (ctx, draw) => {
  const regs = await all(fs.query(col('registrations'), fs.orderBy('createdAt', 'desc')));
  const list = h('div', { id: 'list' }), detail = h('div', { id: 'detail' });
  const render = () => {
    const q = filter.q.trim().toLowerCase();
    const rows = regs.filter((r) => (!q || [r.fullName, r.email, r.phone].some((v) => (v || '').toLowerCase().includes(q)))
      && (!filter.course || r.courseId === filter.course) && (!filter.status || r.status === filter.status));
    list.replaceChildren(table(['الاسم', 'البريد', 'الهاتف', 'الكورس', 'التاريخ', 'الحالة', ''], rows.map((r) => [
      r.fullName, h('bdi', {}, r.email), h('bdi', {}, r.phone), COURSES[r.courseId] || r.courseName, date(r.createdAt),
      h('span', { class: 'badge' }, STATUS[r.status]), button('تفاصيل', () => { open = r.id; render(); detail.scrollIntoView(); }, 'outline')]), 'مفيش طلبات مطابقة'));
    const r = regs.find((x) => x.id === open);
    if (!r) { detail.replaceChildren(); return; }
    const reason = h('input', { id: 'reason', value: r.rejectReason || '', 'aria-label': 'سبب الرفض', placeholder: 'سبب الرفض أو المطلوب استكماله (اختياري)' });
    const move = (status, label) => button(label, async () => { await setStatus(r, status, reason.value.trim()); notify('اتحدثت الحالة: ' + STATUS[status]); await draw(); }, 'outline');
    const info = [['الاسم', r.fullName], ['البريد', r.email], ['الهاتف', r.phone], ['النوع', r.type === 'paid' ? 'اشتراك مدفوع' : 'اشتراك مجاني'],
      ['الكورس', r.type === 'free' ? `المكتبة المجانية (اهتمام: ${r.courseName})` : r.courseName], ['طريقة الدفع', r.paymentMethod], ['صاحب التحويل', r.senderName],
      ['مرجع التحويل', r.transferRef], ['ملاحظات', r.notes], ['الحالة', STATUS[r.status]], ['سبب الرفض', r.rejectReason], ['تاريخ المراجعة', r.reviewedAt ? date(r.reviewedAt) : '']];
    detail.replaceChildren(h('section', { class: 'card' }, h('h2', {}, 'تفاصيل الطلب'), table(['البيان', 'القيمة'], info.filter((i) => i[1]).map(([k, v]) => [k, h('bdi', {}, v)])),
      r.status === 'approved' ? h('p', {}, 'الطلب مقبول.') : h('div', {}, reason, h('div', { class: 'row' },
        button('قبول وتفعيل', async () => {
          if (r.type === 'paid' && !confirm('أكدت بنفسك إن التحويل وصل؟')) return;
          const res = await approve(r); notify(`اتقبل. رقم الطالب ${res.studentNumber} — رقم الاشتراك ${res.enrollmentNumber}`); await draw();
        }, 'gold'),
        move('reviewing', 'قيد المراجعة'), move('needs_info', 'مطلوب استكمال'), move('rejected', 'رفض'), r.status === 'rejected' ? move('new', 'إعادة فتح') : null))));
  };
  render();
  return [
    h('div', { class: 'row' },
      h('input', { type: 'search', id: 'q', value: filter.q, placeholder: 'ابحث بالاسم أو البريد أو الهاتف', 'aria-label': 'بحث', oninput: (e) => { filter.q = e.target.value; render(); } }),
      select('course-filter', { '': 'كل الكورسات', ...COURSES }, filter.course, (e) => { filter.course = e.target.value; render(); }, 'الكورس'),
      select('status-filter', { '': 'كل الحالات', ...STATUS }, filter.status, (e) => { filter.status = e.target.value; render(); }, 'الحالة')),
    list, detail];
});
