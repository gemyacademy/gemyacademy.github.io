// فحص حي لرحلة القبول على Firebase الحقيقي، يتشغل من Cloud Shell بعد ما المالك يقبل طلب تجريبي من اللوحة:
//   GEMY_PROJECT=gemy-academy-test node scripts/live-check.mjs
// بيتأكد إن القبول عمل الحساب والاشتراك والإيميل، وبيدخل كطالب بكلمة مرور عشوائية مؤقتة (محدش بيشوفها)
// ويتأكد إنه بيوصل لكورسه بس. في الآخر بيمسح بيانات التجربة الخاصة بعناوين @example.test فقط.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const projectId = process.env.GEMY_PROJECT;
if (!projectId) { console.error('اكتب: GEMY_PROJECT=<معرّف المشروع> node scripts/live-check.mjs'); process.exit(1); }
const KEEP = process.env.KEEP === '1';
const token = execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' }).trim();
const admin = { Authorization: 'Bearer ' + token, 'x-goog-user-project': projectId };
const DOCS = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
const IDT = 'https://identitytoolkit.googleapis.com/v1';
const call = async (method, url, headers = {}, body) => {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const val = (f) => !f ? undefined : f.arrayValue ? (f.arrayValue.values || []).map(val) : Object.values(f)[0];
const plain = (d) => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)]));
const query = async (collectionId, field, value) => ((await call('POST', DOCS + ':runQuery', admin,
  { structuredQuery: { from: [{ collectionId }], where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } } } })).body || [])
  .filter((x) => x.document).map((x) => ({ id: x.document.name.split('/').pop(), path: x.document.name.split('/documents/')[1], ...plain(x.document) }));

const passed = [], failed = [];
const check = (name, ok, extra = '') => { (ok ? passed : failed).push(name); console.log((ok ? 'ok - ' : 'FAIL - ') + name + (ok || !extra ? '' : ` (${extra})`)); };

const regs = (await query('registrations', 'status', 'approved')).filter((r) => r.email.endsWith('@example.test'));
if (!regs.length) { console.error('مفيش طلب تجريبي مقبول. اقبل طلب من عناوين @example.test من لوحة الإدارة الأول.'); process.exit(1); }
const reg = regs[0];
console.log(`الطلب التجريبي: ${reg.fullName} — ${reg.courseName}`);

const user = (await query('users', 'email', reg.email))[0];
check('القبول عمل حساب طالب مفعّل', user && user.role === 'student' && user.status === 'active');
const uid = user?.id;
const enr = uid && (await call('GET', `${DOCS}/enrollments/${uid}__${reg.courseId}`, admin));
check('القبول عمل اشتراك مفعّل في الكورس', enr?.status === 200 && val(enr.body.fields?.status) === 'active');
if (reg.type === 'paid') check('القبول سجّل الدفع', (await call('GET', `${DOCS}/payments/${uid}__${reg.courseId}`, admin)).status === 200);
const mails = await query('mail', 'to', reg.email);
check('إيميل القبول اتحط في طابور الإرسال', mails.some((m) => m.type === 'approved'));

const app = (await call('GET', `https://firebase.googleapis.com/v1beta1/projects/${projectId}/webApps`, admin)).body.apps?.[0];
const apiKey = app && (await call('GET', `https://firebase.googleapis.com/v1beta1/projects/${projectId}/webApps/${app.appId}/config`, admin)).body.apiKey;
const link = (await call('POST', `${IDT}/projects/${projectId}/accounts:sendOobCode`, admin, { requestType: 'PASSWORD_RESET', email: reg.email, returnOobLink: true })).body.oobLink;
const oobCode = link && new URL(link).searchParams.get('oobCode');
const password = 'T1!' + randomBytes(18).toString('hex');
check('رابط تعيين كلمة المرور بيشتغل', (await call('POST', `${IDT}/accounts:resetPassword?key=${apiKey}`, {}, { oobCode, newPassword: password })).status === 200);
const login = await call('POST', `${IDT}/accounts:signInWithPassword?key=${apiKey}`, {}, { email: reg.email, password, returnSecureToken: true });
check('الطالب بيدخل بعد القبول', login.status === 200);
const me = { Authorization: 'Bearer ' + login.body.idToken };
const other = ['sales', 'management', 'marketing', 'personal'].find((c) => c !== reg.courseId && !(user?.enrolledCourses || []).includes(c));

if (login.status === 200) {
  check('الطالب بيقرا حسابه', (await call('GET', `${DOCS}/users/${uid}`, me)).status === 200);
  check('الطالب بيقرا اشتراكه', (await call('GET', `${DOCS}/enrollments/${uid}__${reg.courseId}`, me)).status === 200);
  const own = (await call('GET', `${DOCS}/courseLinks/${reg.courseId}`, me)).status;
  check('الطالب بيوصل لروابط كورسه', own === 200 || own === 404, String(own));
  check('الطالب مايوصلش لكورس مش مشترك فيه', (await call('GET', `${DOCS}/courseLinks/${other}`, me)).status === 403);
  check('الطالب مايشوفش الطلبات', (await call('GET', `${DOCS}/registrations`, me)).status === 403);
  check('الطالب مايشوفش حسابات غيره', (await call('GET', `${DOCS}/users`, me)).status === 403);
  check('الطالب مايقدرش يمنح نفسه اشتراك', (await call('PATCH', `${DOCS}/enrollments/${uid}__${other}`, me,
    { fields: { uid: { stringValue: uid }, courseId: { stringValue: other }, status: { stringValue: 'active' } } })).status === 403);
  check('الطالب بيحفظ تقدمه', (await call('PATCH', `${DOCS}/progress/${uid}__${reg.courseId}`, me,
    { fields: { uid: { stringValue: uid }, courseId: { stringValue: reg.courseId }, completed: { arrayValue: { values: [] } }, updatedAt: { timestampValue: new Date().toISOString() } } })).status === 200);
}

if (!KEEP) {
  // بيانات التجربة بس: كل حاجة مرتبطة بعناوين @example.test
  const test = (await query('users', 'role', 'student')).filter((u) => (u.email || '').endsWith('@example.test'));
  for (const u of test) {
    for (const c of ['enrollments', 'payments', 'progress', 'certificates'])
      for (const d of await query(c, 'uid', u.id)) await call('DELETE', `${DOCS}/${d.path}`, admin);
    await call('DELETE', `${DOCS}/users/${u.id}`, admin);
    await call('POST', `${IDT}/projects/${projectId}/accounts:delete`, admin, { localId: u.id });
  }
  const all = (await call('GET', `${DOCS}/registrations?pageSize=300`, admin)).body.documents || [];
  for (const d of all) if ((val(d.fields?.email) || '').endsWith('@example.test')) await call('DELETE', 'https://firestore.googleapis.com/v1/' + d.name, admin);
  const queued = ((await call('GET', `${DOCS}/mail?pageSize=300`, admin)).body.documents || []);
  for (const d of queued) if ((val(d.fields?.to) || '').endsWith('@example.test')) await call('DELETE', 'https://firestore.googleapis.com/v1/' + d.name, admin);
  console.log(`اتمسحت بيانات التجربة: ${test.length} حساب تجريبي وطلباته.`);
}
console.log(`\nالنتيجة: ${passed.length} نجح، ${failed.length} فشل`);
process.exit(failed.length ? 1 : 0);
