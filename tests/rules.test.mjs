import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds as ok, assertFails as no } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, query, where, serverTimestamp, Bytes, Timestamp } from 'firebase/firestore';

let env;
const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const reg = (over = {}) => ({ fullName: 'طالب تجريبي', email: 'new@example.test', phone: '01000000000', type: 'free', courseId: 'free', courseName: 'المبيعات',
  paymentMethod: '', senderName: '', transferRef: '', notes: '', status: 'new', createdAt: serverTimestamp(), notified: false, ...over });
const PAID = { type: 'paid', courseId: 'sales', paymentMethod: 'InstaPay', senderName: 'مرسل' };
const R = 'registrations/new@example.test__free';
const OLD = 'registrations/old@example.test__sales';   // طلب مدفوع قديم محفوظ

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
    await put('registrations/x@example.test__marketing', reg({ ...PAID, email: 'x@example.test', courseId: 'marketing', createdAt: new Date() }));
    await put('certificates/b__marketing', { uid: 'b' });
    await put('users/m', { role: 'student', status: 'active', name: 'عضو مجاني', phone: '', enrolledCourses: ['free'] });
    await put('enrollments/m__free', { uid: 'm', courseId: 'free', status: 'active' });
    await put('users/ms', { role: 'student', status: 'active', name: 'عضويته موقوفة', phone: '', enrolledCourses: ['free'] });
    await put('enrollments/ms__free', { uid: 'ms', courseId: 'free', status: 'suspended' });
    await put('registrations/old@example.test__sales', reg({ ...PAID, email: 'old@example.test', createdAt: new Date() }));
    await put('users/editor', { role: 'supervisor', status: 'active', name: 'محرر', phone: '', permissions: ['manageContent'], courseIds: [] });
    const item = (o) => ({ title: 'عنصر', description: '', category: 'المبيعات', url: 'https://example.test/x', thumbnail: '', order: 1, createdAt: new Date(), updatedAt: new Date(), ...o });
    await put('videos/pub', item({ kind: 'youtube', access: 'public', status: 'published' }));
    await put('videos/draft', item({ kind: 'youtube', access: 'public', status: 'hidden' }));
    await put('library/pub', item({ kind: 'pdf', access: 'public', status: 'published' }));
    await put('library/members', item({ kind: 'excel', access: 'members', status: 'published' }));
    await put('library/hidden', item({ kind: 'link', access: 'public', status: 'hidden' }));
    // مكتبة الكتب: كتاب عام منشور، وكتاب للأعضاء، وكتاب مخفي، وكتاب محذوف من العرض. كل كتاب ليه إصداران
    await put('users/librarian', { role: 'supervisor', status: 'active', name: 'أمين المكتبة', phone: '', permissions: ['manageBooks'], courseIds: [] });
    const book = (o) => ({ title: 'كتاب', author: 'مؤلف', description: '', category: 'عام', language: 'العربية', access: 'public', cover: '',
      currentFile: 'v2', fileChunks: 1, fileSize: 3, fileName: 'b.pdf', versions: [], createdAt: new Date(), updatedAt: new Date(), ...o });
    for (const [id, o] of [['open', { status: 'published' }], ['mem', { status: 'published', access: 'members' }], ['hid', { status: 'hidden' }], ['gone', { status: 'removed' }]]) {
      await put('books/' + id, book(o));
      for (const f of ['v1', 'v2']) {
        await put(`books/${id}/files/${f}`, { version: 1, name: 'b.pdf', size: 3, chunks: 1, sha256: '', createdAt: new Date(), by: 'owner' });
        await put(`books/${id}/files/${f}/chunks/0`, { data: Bytes.fromUint8Array(new Uint8Array([37, 80, 68])) });
      }
    }
  });
});
after(() => env.cleanup());

test('الطلبات المدفوعة القديمة محفوظة: المالك يقراها ومفيش حد يمسحها', async () => {
  const p = 'registrations/old@example.test__sales';
  await ok(getDoc(doc(as('owner'), p))); await no(getDoc(doc(anon(), p))); await no(deleteDoc(doc(as('owner'), p)));
});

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
  await bad('s@example.test__free', { email: 's@example.test', status: 'approved' });
  await bad('r@example.test__free', { email: 'r@example.test', role: 'owner' });
  await bad('wrong-id', { email: 'w@example.test' });
  await bad('p@example.test__sales', { ...PAID, email: 'p@example.test' });               // مفيش طلب مدفوع جديد
  await bad('q@example.test__free', { email: 'q@example.test', paymentMethod: 'InstaPay', senderName: 'مرسل' });
  await bad('f@example.test__sales', { email: 'f@example.test', courseId: 'sales' });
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
  await ok(getDoc(doc(s, OLD)));
  await no(getDoc(doc(s, 'registrations/x@example.test__marketing')));
  await ok(updateDoc(doc(s, OLD), { status: 'reviewing', reviewedBy: 'sup' }));
  await no(updateDoc(doc(s, OLD), { status: 'approved', reviewedBy: 'sup' }));
  await no(updateDoc(doc(s, OLD), { email: 'other@example.test' }));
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

test('المحتوى العام: الزائر يشوف المنشور بس، والأعضاء المجانيين يشوفوا مواد الأعضاء، والتعديل للمحررين', async () => {
  const v = anon(), a = as('a'), m = as('m'), e = as('editor'), sup = as('sup');
  const pub = (c) => query(collection(c, 'videos'), where('status', '==', 'published'));
  const lib = (c, access) => query(collection(c, 'library'), where('status', '==', 'published'), ...(access ? [where('access', '==', access)] : []));
  await ok(getDocs(pub(v))); await ok(getDoc(doc(v, 'videos/pub')));
  await no(getDoc(doc(v, 'videos/draft'))); await no(getDocs(collection(v, 'videos')));
  await ok(getDocs(lib(v, 'public'))); await no(getDocs(lib(v))); await no(getDoc(doc(v, 'library/members'))); await no(getDoc(doc(v, 'library/hidden')));
  // طالب قديم من غير عضوية مجانية بيشوف كل المجاني؛ والموقوف (حساب أو عضوية) لأ
  await ok(getDocs(lib(a))); await ok(getDoc(doc(a, 'library/members'))); await no(getDoc(doc(a, 'library/hidden')));
  for (const x of ['ms', 'off']) { await no(getDocs(lib(as(x)))); await no(getDoc(doc(as(x), 'library/members'))); await ok(getDocs(lib(as(x), 'public'))); }
  await ok(getDocs(lib(m))); await ok(getDoc(doc(m, 'library/members'))); await no(getDoc(doc(m, 'library/hidden')));
  const good = { title: 'فيديو', description: '', category: 'المبيعات', url: 'https://youtube.com/shorts/abcdefghijk', thumbnail: '', kind: 'youtube', access: 'public', order: 2, status: 'hidden', createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  for (const c of [v, a, m, sup]) await no(setDoc(doc(c, 'videos/new'), good));
  await ok(setDoc(doc(e, 'videos/new'), good)); await ok(setDoc(doc(as('owner'), 'videos/new2'), good));
  await no(setDoc(doc(e, 'videos/bad'), { ...good, url: 'javascript:alert(1)' }));
  await no(setDoc(doc(e, 'videos/bad'), { ...good, access: 'members' }));
  await no(setDoc(doc(e, 'videos/bad'), { ...good, secret: 'x' }));
  await ok(setDoc(doc(e, 'library/new'), { ...good, kind: 'pdf', access: 'members' }));
  await no(setDoc(doc(e, 'library/bad'), { ...good, kind: 'exe' }));
  await no(deleteDoc(doc(a, 'library/pub'))); await ok(deleteDoc(doc(e, 'library/new')));
  await ok(getDocs(collection(e, 'videos')));
});

test('مكتبة الكتب: البيانات للمنشور بس، والملف للإصدار الحالي وحسب الإتاحة، والإدارة لأمين المكتبة والمالك، ومفيش حذف', async () => {
  const v = anon(), a = as('a'), off = as('off'), lib = as('librarian'), o = as('owner'), e = as('editor');
  const chunk = (c, b, f = 'v2') => getDoc(doc(c, `books/${b}/files/${f}/chunks/0`));
  // الزائر
  await ok(getDocs(query(collection(v, 'books'), where('status', '==', 'published'))));
  await no(getDocs(collection(v, 'books')));
  await ok(getDoc(doc(v, 'books/open'))); await ok(getDoc(doc(v, 'books/mem')));
  await no(getDoc(doc(v, 'books/hid'))); await no(getDoc(doc(v, 'books/gone')));
  await ok(chunk(v, 'open'));
  await no(chunk(v, 'open', 'v1'));            // الإصدار القديم مش متاح للزوار
  await no(chunk(v, 'mem')); await no(chunk(v, 'hid')); await no(chunk(v, 'gone'));
  await no(getDoc(doc(v, 'books/open/files/v2')));
  // العضو النشط والموقوف
  await ok(chunk(a, 'mem')); await no(chunk(off, 'mem')); await no(chunk(a, 'hid'));
  // الكتابة
  const good = { title: 'كتاب جديد', author: 'مؤلف', description: 'وصف', category: 'المبيعات', language: 'العربية', status: 'hidden', access: 'public',
    cover: 'data:image/jpeg;base64,AAAA', currentFile: 'v1', fileChunks: 1, fileSize: 3, fileName: 'x.pdf', versions: [{ version: 1, fileId: 'v1' }],
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: 'librarian' };
  for (const c of [v, a, e, as('sup')]) await no(setDoc(doc(c, 'books/new'), good));
  await ok(setDoc(doc(lib, 'books/new'), good)); await ok(setDoc(doc(o, 'books/new2'), good));
  await no(setDoc(doc(lib, 'books/bad'), { ...good, cover: 'https://evil.test/x.jpg' }));
  await no(setDoc(doc(lib, 'books/bad'), { ...good, status: 'deleted' }));
  await no(setDoc(doc(lib, 'books/bad'), { ...good, extra: 1 }));
  await no(setDoc(doc(lib, 'books/bad'), { ...good, createdAt: Timestamp.fromDate(new Date(2000, 1, 1)) }));
  await ok(updateDoc(doc(lib, 'books/new'), { status: 'removed', updatedAt: serverTimestamp() }));
  await no(updateDoc(doc(a, 'books/open'), { title: 'تخريب', updatedAt: serverTimestamp() }));
  await no(updateDoc(doc(lib, 'books/new'), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  // الملفات والأجزاء
  const part = { data: Bytes.fromUint8Array(new Uint8Array(1000)) };
  await ok(setDoc(doc(lib, 'books/new/files/v3/chunks/0'), part));
  await no(setDoc(doc(a, 'books/open/files/v9/chunks/0'), part));
  await no(setDoc(doc(lib, 'books/new/files/v3/chunks/0'), part));   // مفيش كتابة فوق جزء موجود
  await no(setDoc(doc(lib, 'books/new/files/v3/chunks/1'), { data: 'نص مش ملف' }));
  await ok(setDoc(doc(lib, 'books/new/files/v3'), { version: 3, name: 'x.pdf', size: 1000, chunks: 1, sha256: 'x', createdAt: serverTimestamp(), by: 'librarian' }));
  await no(setDoc(doc(lib, 'books/new/files/v4'), { version: 4, name: 'x.pdf', size: 1000, chunks: 1, sha256: 'x', createdAt: serverTimestamp(), by: 'owner' }));
  await ok(chunk(lib, 'hid', 'v1')); await ok(getDoc(doc(lib, 'books/hid')));
  // مفيش حذف نهائي لأي حد
  for (const c of [lib, o]) {
    await no(deleteDoc(doc(c, 'books/open'))); await no(deleteDoc(doc(c, 'books/open/files/v1'))); await no(deleteDoc(doc(c, 'books/open/files/v1/chunks/0')));
  }
});
