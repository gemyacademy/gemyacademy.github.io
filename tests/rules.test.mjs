import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds as ok, assertFails as no } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, query, where, serverTimestamp } from 'firebase/firestore';

let env;
const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const reg = (over = {}) => ({ fullName: 'طالب تجريبي', email: 'new@example.test', phone: '01000000000', type: 'paid', courseId: 'sales', courseName: 'المبيعات',
  paymentMethod: 'InstaPay', senderName: 'مرسل', transferRef: '', notes: '', status: 'new', createdAt: serverTimestamp(), notified: false, ...over });
const R = 'registrations/new@example.test__sales';

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-gemy', firestore: { rules: readFileSync('../firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore(), put = (p, v) => setDoc(doc(d, p), v);
    await put('users/owner', { role: 'owner', status: 'active', name: 'المالك', phone: '' });
    await put('users/a', { role: 'student', status: 'active', name: 'طالب أ', phone: '', enrolledCourses: ['sales'] });
    await put('users/b', { role: 'student', status: 'active', name: 'طالب ب', phone: '', enrolledCourses: ['marketing'] });
    await put('users/off', { role: 'student', status: 'disabled', name: 'موقوف', phone: '' });
    await put('users/sup', { role: 'supervisor', status: 'active', name: 'مشرف', phone: '', permissions: ['reviewRegistrations'], courseIds: ['sales'] });
    for (const c of ['sales', 'marketing']) {
      await put('courses/' + c, { name: c, status: 'published' });
      await put('courseLinks/' + c, { youtube: 'https://example.test/' + c });
      await put(`courses/${c}/lessons/l1`, { title: 'درس', order: 1, url: 'https://example.test/v' });
    }
    await put('enrollments/a__sales', { uid: 'a', courseId: 'sales', status: 'active', number: 'GEMY-EN-0001' });
    await put('enrollments/b__marketing', { uid: 'b', courseId: 'marketing', status: 'active' });
    await put('enrollments/off__sales', { uid: 'off', courseId: 'sales', status: 'active' });
    await put('registrations/x@example.test__marketing', reg({ email: 'x@example.test', courseId: 'marketing', createdAt: new Date() }));
    await put('certificates/b__marketing', { uid: 'b' });
  });
});
after(() => env.cleanup());

test('الزائر: يسجل طلبًا صحيحًا فقط ولا يقرأ شيئًا', async () => {
  await ok(setDoc(doc(anon(), R), reg()));
  await no(setDoc(doc(anon(), R), reg()));                       // تكرار
  await no(getDoc(doc(anon(), R)));
  await no(getDocs(collection(anon(), 'registrations')));
  await no(getDocs(collection(anon(), 'users')));
  await no(getDoc(doc(anon(), 'courseLinks/sales')));
  await no(getDoc(doc(anon(), 'courses/sales/lessons/l1')));
  await ok(getDocs(collection(anon(), 'courses')));
});

test('الزائر: لا يمرر حالة أو دورًا أو معرفًا مزيفًا', async () => {
  const bad = (id, over) => no(setDoc(doc(anon(), 'registrations/' + id), reg(over)));
  await bad('s@example.test__sales', { email: 's@example.test', status: 'approved' });
  await bad('r@example.test__sales', { email: 'r@example.test', role: 'owner' });
  await bad('wrong-id', { email: 'w@example.test' });
  await bad('p@example.test__sales', { email: 'p@example.test', senderName: '' });
  await bad('f@example.test__sales', { email: 'f@example.test', type: 'free' });
  await bad('z@example.test__nope', { email: 'z@example.test', courseId: 'nope' });
  await ok(setDoc(doc(anon(), 'registrations/f@example.test__free'), reg({ email: 'f@example.test', type: 'free', courseId: 'free', paymentMethod: '', senderName: '' })));
});

test('لا يمكن لأي أحد إنشاء أو ترقية حساب مالك', async () => {
  await no(setDoc(doc(anon(), 'users/evil'), { role: 'owner', status: 'active' }));
  await no(setDoc(doc(as('evil'), 'users/evil'), { role: 'owner', status: 'active' }));
  await no(setDoc(doc(as('evil'), 'users/evil'), { role: 'student', status: 'active' }));
  await no(setDoc(doc(as('owner'), 'users/o2'), { role: 'owner', status: 'active' }));
  await no(updateDoc(doc(as('owner'), 'users/a'), { role: 'owner' }));
});

test('الطالب لا يرى بيانات غيره ولا كورسًا غير مشترك فيه', async () => {
  const a = as('a');
  await ok(getDoc(doc(a, 'users/a')));
  await no(getDoc(doc(a, 'users/b')));
  await no(getDocs(collection(a, 'users')));
  await ok(getDocs(query(collection(a, 'enrollments'), where('uid', '==', 'a'))));
  await no(getDocs(collection(a, 'enrollments')));
  await no(getDoc(doc(a, 'enrollments/b__marketing')));
  await ok(getDoc(doc(a, 'courseLinks/sales')));
  await ok(getDocs(collection(a, 'courses/sales/lessons')));
  await no(getDoc(doc(a, 'courseLinks/marketing')));
  await no(getDocs(collection(a, 'courses/marketing/lessons')));
  await no(getDoc(doc(a, 'certificates/b__marketing')));
  await no(getDoc(doc(a, R)));
  await no(getDocs(collection(a, 'auditLogs')));
});

test('الطالب لا يغير دوره أو حالته أو اشتراكاته', async () => {
  const a = as('a');
  await ok(updateDoc(doc(a, 'users/a'), { name: 'اسم جديد', phone: '01111111111' }));
  for (const patch of [{ role: 'owner' }, { role: 'supervisor' }, { status: 'disabled' }, { studentNumber: 'X' }, { permissions: ['x'] }, { enrolledCourses: ['sales', 'marketing'] }])
    await no(updateDoc(doc(a, 'users/a'), patch));
  await no(setDoc(doc(a, 'enrollments/a__marketing'), { uid: 'a', courseId: 'marketing', status: 'active' }));
  await no(updateDoc(doc(a, R), { status: 'approved' }));
  await no(setDoc(doc(a, 'certificates/a__sales'), { uid: 'a' }));
  await ok(setDoc(doc(a, 'progress/a__sales'), { uid: 'a', courseId: 'sales', completed: ['l1'], updatedAt: serverTimestamp() }));
  await no(setDoc(doc(a, 'progress/a__marketing'), { uid: 'a', courseId: 'marketing', completed: [], updatedAt: serverTimestamp() }));
  await no(setDoc(doc(a, 'progress/b__marketing'), { uid: 'b', courseId: 'marketing', completed: [], updatedAt: serverTimestamp() }));
});

test('الحساب الموقوف لا يرى شيئًا من المحتوى', async () => {
  const o = as('off');
  await ok(getDoc(doc(o, 'users/off')));
  await no(getDoc(doc(o, 'courseLinks/sales')));
  await no(getDocs(query(collection(o, 'enrollments'), where('uid', '==', 'off'))));
  await no(updateDoc(doc(o, 'users/off'), { name: 'محاولة' }));
});

test('المشرف محدود بصلاحياته وكورساته', async () => {
  const s = as('sup');
  await ok(getDoc(doc(s, R)));
  await no(getDoc(doc(s, 'registrations/x@example.test__marketing')));
  await ok(updateDoc(doc(s, R), { status: 'reviewing', reviewedBy: 'sup' }));
  await no(updateDoc(doc(s, R), { status: 'approved', reviewedBy: 'sup' }));
  await no(updateDoc(doc(s, R), { email: 'other@example.test' }));
  await no(setDoc(doc(s, 'users/n'), { role: 'student', status: 'active' }));
  await no(updateDoc(doc(s, 'users/sup'), { permissions: ['manageCourses'] }));
  await no(setDoc(doc(s, 'courseLinks/sales'), { youtube: 'x' }));
  await no(getDocs(collection(s, 'payments')));
});

test('المالك يدير، وسجل العمليات لا يُعدّل ولا يُمسح', async () => {
  const o = as('owner');
  await ok(setDoc(doc(o, 'progress/a__sales'), { uid: 'a', courseId: 'sales', completed: ['l1'], updatedAt: serverTimestamp() }));
  await ok(getDocs(collection(o, 'registrations')));
  await ok(getDocs(collection(o, 'users')));
  await ok(setDoc(doc(o, 'auditLogs/1'), { actorUid: 'owner', action: 't', at: serverTimestamp() }));
  await no(setDoc(doc(o, 'auditLogs/2'), { actorUid: 'a', action: 't', at: serverTimestamp() }));
  await no(updateDoc(doc(o, 'auditLogs/1'), { action: 'x' }));
  await no(deleteDoc(doc(o, 'auditLogs/1')));
  await no(deleteDoc(doc(o, R)));
  await no(deleteDoc(doc(o, 'users/a')));
});
