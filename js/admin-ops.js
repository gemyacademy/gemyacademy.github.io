/* عمليات المالك: قبول ورفض الطلبات وإنشاء الحسابات والاشتراكات */
import { fa, fs, db, auth, ref, col, all, one, audit, secondaryAuth } from './app.js';

export const STATUS = { new: 'جديد', reviewing: 'قيد المراجعة', needs_info: 'مطلوب استكمال بيانات', approved: 'مقبول', rejected: 'مرفوض' };
export const COURSES = { free: 'المكتبة المجانية', sales: 'المبيعات', management: 'الإدارة', marketing: 'التسويق', personal: 'التنمية البشرية والذاتية' };
const pad = (n) => String(n).padStart(4, '0');
const mail = (type, to, data) => fs.addDoc(col('mail'), { type, to, data, status: 'pending', createdAt: fs.serverTimestamp() });

export async function setStatus(reg, status, reason = '') {
  if (reg.status === 'approved') throw new Error('الطلب مقبول بالفعل؛ أوقف الاشتراك من صفحة الاشتراكات');
  await fs.updateDoc(ref('registrations', reg.id), { status, rejectReason: reason, reviewedBy: auth.currentUser.uid, reviewedAt: fs.serverTimestamp() });
  await audit('registration.' + status, reg.id, reason);
  if (status === 'rejected' || status === 'needs_info') await mail(status, reg.email, { name: reg.fullName, course: COURSES[reg.courseId] || reg.courseName, reason });
}

async function findUser(email) {
  return (await all(fs.query(col('users'), fs.where('email', '==', email))))[0] || null;
}

/* ينشئ حساب دخول بكلمة مرور عشوائية لا تُحفظ ولا تُرسل؛ الطالب يعيّنها من رابط البريد */
async function createLogin(email) {
  const secret = 'A1!' + Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
  const second = secondaryAuth();
  try {
    const cred = await fa.createUserWithEmailAndPassword(second, email, secret);
    await fa.signOut(second);
    return cred.user.uid;
  } catch (e) {
    if (e.code === 'auth/email-already-in-use')
      throw new Error('البريد ده ليه حساب دخول من غير ملف. امسحه من Firebase Console ← Authentication ثم أعد القبول.');
    throw e;
  }
}
export const sendSetup = (email) => fa.sendPasswordResetEmail(auth, email);

async function nextNumbers(tx, needStudent, needEnrollment) {
  const sRef = ref('counters', 'students'), eRef = ref('counters', 'enrollments');
  const [s, e] = [await tx.get(sRef), await tx.get(eRef)];
  const sn = (s.data()?.value || 0) + 1, en = (e.data()?.value || 0) + 1;
  return {
    student: 'GEMY-ST-' + pad(sn), enrollment: 'GEMY-EN-' + pad(en),
    save() {
      if (needStudent) tx.set(sRef, { value: sn });
      if (needEnrollment) tx.set(eRef, { value: en });
    },
  };
}

/* حساب واحد لكل طالب، واشتراك مستقل لكل كورس. reg اختياري (إضافة يدوية). */
export async function enrol({ email, fullName, phone, courseId, reg = null }) {
  email = email.trim().toLowerCase();
  const existing = await findUser(email);
  let uid = existing?.id || reg?.authUid, created = false;
  if (!uid) {
    uid = await createLogin(email);
    created = true;
    // نحفظ المعرّف فورًا لتنجح إعادة المحاولة لو انقطعت العملية
    if (reg) await fs.updateDoc(ref('registrations', reg.id), { authUid: uid });
  }
  const result = await fs.runTransaction(db, async (tx) => {
    const uRef = ref('users', uid), eRef = courseId ? ref('enrollments', uid + '__' + courseId) : null;
    const rRef = reg ? ref('registrations', reg.id) : null;
    const user = await tx.get(uRef);
    const enrollment = eRef ? await tx.get(eRef) : null;
    const current = rRef ? await tx.get(rRef) : null;
    if (current && current.data().status === 'approved') throw new Error('الطلب اتقبل بالفعل');
    const needStudent = !user.data()?.studentNumber;
    const needEnrollment = Boolean(eRef) && !enrollment.exists();
    const n = await nextNumbers(tx, needStudent, needEnrollment);
    const studentNumber = user.data()?.studentNumber || n.student;
    const enrollmentNumber = enrollment?.data()?.number || (eRef ? n.enrollment : '');
    n.save();
    const courses = courseId ? fs.arrayUnion(courseId) : [];
    if (!user.exists()) tx.set(uRef, { name: fullName, email, phone, role: 'student', status: 'active', studentNumber,
      createdAt: fs.serverTimestamp(), lastLoginAt: null, enrolledCourses: courseId ? [courseId] : [] });
    else if (user.data().role !== 'owner') tx.update(uRef, { studentNumber, ...(courseId ? { enrolledCourses: courses } : {}) });
    if (needEnrollment) tx.set(eRef, { uid, courseId, number: enrollmentNumber, studentNumber, studentName: user.data()?.name || fullName,
      status: 'active', approvedAt: fs.serverTimestamp(), approvedBy: auth.currentUser.uid });
    else if (eRef) tx.update(eRef, { status: 'active' });
    if (rRef) tx.update(rRef, { status: 'approved', rejectReason: '', reviewedBy: auth.currentUser.uid, reviewedAt: fs.serverTimestamp() });
    if (reg && reg.type === 'paid' && needEnrollment) tx.set(ref('payments', uid + '__' + courseId), { uid, courseId, registrationId: reg.id,
      method: reg.paymentMethod, sender: reg.senderName, reference: reg.transferRef, amount: 0, status: 'verified',
      reviewedBy: auth.currentUser.uid, reviewedAt: fs.serverTimestamp() });
    return { studentNumber, enrollmentNumber, isNew: !user.exists() };
  });
  await audit(reg ? 'registration.approved' : 'enrollment.manual', reg ? reg.id : uid + '__' + courseId, result.studentNumber + ' ' + result.enrollmentNumber);
  if (result.isNew || created) await sendSetup(email);
  await mail('approved', email, { name: fullName, course: COURSES[courseId] || courseId || '', studentNumber: result.studentNumber });
  return { uid, ...result };
}

export const approve = (reg) => enrol({ email: reg.email, fullName: reg.fullName, phone: reg.phone, courseId: reg.courseId, reg });

export async function setAccountStatus(user, status) {
  await fs.updateDoc(ref('users', user.id), { status });
  await audit('account.' + status, user.id, user.email);
}
export async function setEnrollmentStatus(enrollment, status) {
  await fs.updateDoc(ref('enrollments', enrollment.id), { status });
  await audit('enrollment.' + status, enrollment.id);
}

/* المشرفين: حساب دخول + صلاحيات وكورسات محددة. القواعد تمنع المشرف من القبول والمدفوعات وإنشاء الحسابات. */
export const PERMS = { reviewRegistrations: 'مراجعة الطلبات', manageStudents: 'متابعة الطلاب', manageSubscriptions: 'متابعة الاشتراكات', manageCourses: 'إدارة محتوى الكورسات', manageContent: 'إدارة الفيديوهات والمكتبة المجانية', manageBooks: 'إدارة مكتبة الكتب الرقمية' };
export async function addSupervisor({ name, email, phone, permissions, courseIds }) {
  email = email.trim().toLowerCase();
  if (await findUser(email)) throw new Error('البريد ده عليه حساب بالفعل');
  const uid = await createLogin(email);
  await fs.setDoc(ref('users', uid), { name, email, phone, role: 'supervisor', status: 'active', permissions, courseIds,
    createdAt: fs.serverTimestamp(), lastLoginAt: null });
  await audit('supervisor.create', uid, email + ' | ' + permissions.join(',') + ' | ' + courseIds.join(','));
  await sendSetup(email);
  return uid;
}
export async function updateSupervisor(user, { permissions, courseIds }) {
  await fs.updateDoc(ref('users', user.id), { permissions, courseIds });
  await audit('supervisor.update', user.id, permissions.join(',') + ' | ' + courseIds.join(','));
}
export { findUser, one };
