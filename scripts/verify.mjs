// فحص أمني حي على الخدمة نفسها: حسابات مؤقتة وبيانات وهمية تُمسح في النهاية.
// يستخدمه firebase-setup.mjs على المشروع التجريبي، وتشغّله CI على المحاكي.
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export async function verify({ projectId, apiKey, adminHeaders, authBase = 'https://identitytoolkit.googleapis.com', fsBase = 'https://firestore.googleapis.com', log = console.log }) {
  const docs = `${fsBase}/v1/projects/${projectId}/databases/(default)/documents`;
  const run = randomBytes(4).toString('hex'), password = 'T1!' + randomBytes(18).toString('hex');
  const call = async (method, url, headers = {}, body) => {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const must = async (what, promise) => {
    const r = await promise;
    if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
    return r.body;
  };
  const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k,
    typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map((s) => ({ stringValue: s })) } } : { stringValue: v }]));
  const accounts = [], created = [];
  const seed = async (path, data) => {
    await must('تجهيز ' + path, call('PATCH', `${docs}/${path}`, adminHeaders, { fields: fields(data) }));
    created.push(path);
  };
  const student = async (tag) => {
    const email = `verify-${tag}-${run}@example.test`;
    const { localId } = await must('حساب مؤقت', call('POST', `${authBase}/v1/projects/${projectId}/accounts`, adminHeaders, { email, password }));
    accounts.push(localId);
    const { idToken } = await must('دخول الحساب المؤقت', call('POST', `${authBase}/v1/accounts:signInWithPassword?key=${apiKey}`, {}, { email, password, returnSecureToken: true }));
    return { uid: localId, headers: { Authorization: 'Bearer ' + idToken } };
  };
  const failed = [];
  let passed = 0;
  const check = async (name, promise, expected) => {
    const { status } = await promise;
    if (status === expected) { passed++; log('ok - ' + name); } else { failed.push(name); log(`FAIL - ${name} (${status} بدل ${expected})`); }
  };

  try {
    const a = await student('a'), b = await student('b');
    const courseA = 'verify-a-' + run, courseB = 'verify-b-' + run;
    for (const [u, c] of [[a, courseA], [b, courseB]]) {
      await seed('users/' + u.uid, { name: 'حساب فحص', email: 'x@example.test', phone: '', role: 'student', status: 'active', enrolledCourses: [c] });
      await seed('courseLinks/' + c, { youtube: 'https://example.test/' + c });
      await seed(`enrollments/${u.uid}__${c}`, { uid: u.uid, courseId: c, status: 'active' });
    }
    const email = `verify-r-${run}@example.test`, regPath = `registrations/${email}__sales`;
    const registration = { writes: [{
      update: { name: `projects/${projectId}/databases/(default)/documents/${regPath}`, fields: {
        ...fields({ fullName: 'طلب فحص', email, phone: '01000000000', type: 'paid', courseId: 'sales', courseName: 'المبيعات',
          paymentMethod: 'InstaPay', senderName: 'فحص', transferRef: '', notes: '', status: 'new' }), notified: { booleanValue: true } } },
      currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }] }] };
    // notified=true حتى لا يرسل نظام البريد رسالة لطلب الفحص، فالقواعد يجب أن ترفضه
    await check('الزائر لا يقدر يزوّر حالة الإشعار', call('POST', docs + ':commit', {}, registration), 403);
    registration.writes[0].update.fields.notified = { booleanValue: false };
    created.push(regPath);
    await check('الزائر لا يقدر يبعت طلب مدفوع', call('POST', docs + ':commit', {}, registration), 403);
    await seed(regPath, { fullName: 'طلب قديم فحص', email, type: 'paid', courseId: 'sales', status: 'new' });
    await check('الزائر لا يقرأ الطلبات', call('GET', `${docs}/${regPath}`), 403);
    await check('الزائر لا يقرأ الحسابات', call('GET', `${docs}/users`), 403);
    await check('الزائر لا ينشئ مالكًا', call('PATCH', `${docs}/users/verify-evil-${run}`, {}, { fields: fields({ role: 'owner', status: 'active' }) }), 403);
    await check('الطالب يقرأ حسابه', call('GET', `${docs}/users/${a.uid}`, a.headers), 200);
    await check('الطالب لا يقرأ حساب غيره', call('GET', `${docs}/users/${b.uid}`, a.headers), 403);
    await check('الطالب يفتح روابط كورسه', call('GET', `${docs}/courseLinks/${courseA}`, a.headers), 200);
    await check('الطالب لا يفتح كورسًا غير مشترك فيه', call('GET', `${docs}/courseLinks/${courseB}`, a.headers), 403);
    await check('الطالب لا يغير دوره', call('PATCH', `${docs}/users/${a.uid}?updateMask.fieldPaths=role`, a.headers, { fields: fields({ role: 'owner' }) }), 403);
    await check('الطالب لا يمنح نفسه اشتراكًا', call('PATCH', `${docs}/enrollments/${a.uid}__${courseB}`, a.headers, { fields: fields({ uid: a.uid, courseId: courseB, status: 'active' }) }), 403);
    await check('الطالب لا يقرأ الطلبات', call('GET', `${docs}/registrations`, a.headers), 403);

    // المحتوى العام: المنشور للجميع، والمخفي ومواد الأعضاء محمية، والكتابة للمحررين بس
    const item = (o) => ({ title: 'عنصر فحص', description: '', category: 'عام', url: 'https://example.test/v', thumbnail: '', order: 1, ...o });
    await seed(`videos/verify-pub-${run}`, item({ kind: 'youtube', access: 'public', status: 'published' }));
    await seed(`videos/verify-draft-${run}`, item({ kind: 'youtube', access: 'public', status: 'hidden' }));
    await seed(`library/verify-members-${run}`, item({ kind: 'pdf', access: 'members', status: 'published' }));
    const published = { structuredQuery: { from: [{ collectionId: 'videos' }], where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'published' } } } } };
    await check('الزائر يشوف الفيديوهات المنشورة', call('POST', docs + ':runQuery', {}, published), 200);
    await check('الزائر لا يشوف فيديو مخفي', call('GET', `${docs}/videos/verify-draft-${run}`), 403);
    await check('الزائر لا يضيف فيديو', call('PATCH', `${docs}/videos/verify-evil-${run}`, {}, { fields: fields(item({ kind: 'youtube', access: 'public', status: 'published' })) }), 403);
    await check('الطالب لا يضيف للمكتبة', call('PATCH', `${docs}/library/verify-evil-${run}`, a.headers, { fields: fields(item({ kind: 'pdf', access: 'public', status: 'published' })) }), 403);
    await check('مواد الأعضاء مقفولة على الزائر', call('GET', `${docs}/library/verify-members-${run}`), 403);
    await check('أي عضو نشط يشوف المواد المجانية للأعضاء', call('GET', `${docs}/library/verify-members-${run}`, a.headers), 200);

    // التسجيل المجاني: بيوصل كطلب جديد من غير دفع، ومابيعملش حساب، والزائر مايقدرش يوافق لنفسه
    const freeEmail = `verify-free-${run}@example.test`, freePath = `registrations/${freeEmail}__free`;
    const free = (over) => ({ writes: [{
      update: { name: `projects/${projectId}/databases/(default)/documents/${freePath}`, fields: {
        ...fields({ fullName: 'طلب مجاني فحص', email: freeEmail, phone: '01000000000', type: 'free', courseId: 'free', courseName: 'المبيعات',
          paymentMethod: '', senderName: '', transferRef: '', notes: '', status: 'new', notified: false, ...over }) } },
      currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }] }] });
    created.push(freePath);
    await check('الزائر لا يوافق على طلبه بنفسه', call('POST', docs + ':commit', {}, free({ status: 'approved' })), 403);
    await check('التسجيل المجاني بيتقبل كطلب من غير بيانات دفع', call('POST', docs + ':commit', {}, free({})), 200);
    await check('الطالب لا يوافق على طلبات', call('PATCH', `${docs}/${freePath}?updateMask.fieldPaths=status`, a.headers, { fields: fields({ status: 'approved' }) }), 403);

    // مكتبة الكتب: كتاب تجريبي عربي مقسّم لجزئين. الملف متولد للاختبار ومفيهوش أي محتوى حقيقي
    const pdf = readFileSync(new URL('../tests/fixtures/arabic-sample.pdf', import.meta.url));
    const half = Math.ceil(pdf.length / 2), parts = [pdf.subarray(0, half), pdf.subarray(half)];
    const books = {};
    for (const [tag, status, access] of [['open', 'published', 'public'], ['members', 'published', 'members'], ['hidden', 'hidden', 'public']]) {
      const id = books[tag] = `verify-${tag}-${run}`;
      await seed('books/' + id, { title: 'كتاب فحص', author: 'مؤلف فحص', description: '', category: 'عام', language: 'العربية', status, access, cover: '', currentFile: 'v2', fileChunks: 2, fileSize: pdf.length, fileName: 'x.pdf' });
      for (const [file, n] of [['v1', 0], ['v2', 0], ['v2', 1]]) {
        const path = `books/${id}/files/${file}/chunks/${n}`;
        await must('تجهيز ' + path, call('PATCH', `${docs}/${path}`, adminHeaders, { fields: { data: { bytesValue: parts[n].toString('base64') } } }));
        created.push(path);
      }
    }
    const part = (tag, file, n, headers = {}) => call('GET', `${docs}/books/${books[tag]}/files/${file}/chunks/${n}`, headers);
    await check('الزائر يشوف كتاب منشور', call('GET', `${docs}/books/${books.open}`), 200);
    await check('الزائر لا يشوف كتاب مخفي', call('GET', `${docs}/books/${books.hidden}`), 403);
    await check('الزائر يقرأ ملف الكتاب العام', part('open', 'v2', 0), 200);
    await check('الإصدار القديم مقفول', part('open', 'v1', 0), 403);
    await check('ملف الكتاب المخفي مقفول', part('hidden', 'v2', 0, a.headers), 403);
    await check('كتاب الأعضاء مقفول على الزائر', part('members', 'v2', 0), 403);
    await check('كتاب الأعضاء متاح للعضو النشط', part('members', 'v2', 0, a.headers), 200);
    await check('الزائر لا يضيف كتاب', call('PATCH', `${docs}/books/verify-evil-${run}`, {}, { fields: fields({ title: 'x' }) }), 403);
    await check('الطالب لا يعدّل كتاب', call('PATCH', `${docs}/books/${books.open}?updateMask.fieldPaths=title`, a.headers, { fields: fields({ title: 'x' }) }), 403);
    const got = Buffer.concat(await Promise.all([0, 1].map(async (n) => Buffer.from((await part('open', 'v2', n)).body.fields?.data?.bytesValue || '', 'base64'))));
    const sha = (x) => createHash('sha256').update(x).digest('hex');
    await check('ملف الـ PDF العربي بيرجع كامل ومطابق للأصل', Promise.resolve({ status: sha(got) === sha(pdf) ? 200 : 0 }), 200);
  } finally {
    for (const path of created) await call('DELETE', `${docs}/${path}`, adminHeaders);
    for (const localId of accounts) await call('POST', `${authBase}/v1/projects/${projectId}/accounts:delete`, adminHeaders, { localId });
  }
  log(`النتيجة: ${passed} نجح، ${failed.length} فشل`);
  return { passed, failed };
}
