import { fs, h, ref, col, all, button, notify, table, date, audit } from '../app.js';
import { COURSES, setEnrollmentStatus } from '../admin-ops.js';
import { adminPage } from './admin-common.js';

adminPage(async (ctx, draw) => {
  const [enrollments, payments] = await Promise.all([all(col('enrollments')), all(col('payments'))]);
  const name = new Map(enrollments.map((e) => [e.id, e]));
  return [
    h('h2', {}, 'الاشتراكات'),
    table(['رقم الاشتراك', 'الطالب', 'الكورس', 'تاريخ القبول', 'الحالة', ''], enrollments.map((e) => [h('bdi', {}, e.number),
      h('a', { href: 'students.html?id=' + encodeURIComponent(e.uid) }, e.studentName), COURSES[e.courseId] || e.courseId, date(e.approvedAt), e.status === 'active' ? 'مفعّل' : 'موقوف',
      button(e.status === 'active' ? 'إيقاف' : 'تفعيل', async () => { await setEnrollmentStatus(e, e.status === 'active' ? 'suspended' : 'active'); await draw(); }, 'outline')]), 'مفيش اشتراكات'),
    h('h2', {}, 'المدفوعات'),
    table(['الطالب', 'الكورس', 'الطريقة', 'المحوِّل', 'المرجع', 'المبلغ بالجنيه', 'تاريخ التأكيد'], payments.map((p) => {
      const amount = h('input', { type: 'number', min: 0, value: p.amount || 0, 'aria-label': 'المبلغ' });
      return [name.get(p.id)?.studentName || '—', COURSES[p.courseId] || p.courseId, p.method, p.sender, h('bdi', {}, p.reference || '—'),
        h('div', { class: 'row' }, amount, button('احفظ', async () => {
          await fs.updateDoc(ref('payments', p.id), { amount: Number(amount.value) || 0 }); await audit('payment.amount', p.id, amount.value); notify('اتحفظ');
        }, 'outline')), date(p.reviewedAt)];
    }), 'مفيش مدفوعات')];
});
