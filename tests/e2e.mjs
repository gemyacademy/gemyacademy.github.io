import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:5000', AUTH = 'http://127.0.0.1:9099', FS = 'http://127.0.0.1:8080/v1/projects/demo-gemy/databases/(default)/documents';
const PASS = 'Test-only-pass-123';
const server = spawn('python3', ['-m', 'http.server', '5000', '--bind', '127.0.0.1'], { cwd: '..', stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));
mkdirSync('shots', { recursive: true });

const post = async (url, body) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
const rest = async (path) => (await fetch(FS + '/' + path + '?pageSize=200', { headers: { Authorization: 'Bearer owner' } })).json();
const docs = async (c) => ((await rest(c)).documents || []).map((d) => ({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, Object.values(v)[0]])) }));
const oob = async () => ((await (await fetch(AUTH + '/emulator/v1/projects/demo-gemy/oobCodes')).json()).oobCodes || []);

const browser = await chromium.launch();
const problems = [];
async function tab(width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ar-EG', acceptDownloads: true });
  await context.route(/script\.google\.com|fonts\.(googleapis|gstatic)/, (r) => r.abort());
  const page = await context.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => problems.push(page.url() + ' ' + e.message));
  page.setDefaultTimeout(20000);
  await page.goto(BASE + '/login.html?emu=1');
  return page;
}
const go = (p, path) => p.goto(BASE + '/' + path);
const toast = (p, text) => p.locator('#toast', { hasText: text }).waitFor();
const passed = [];
async function step(name, fn) {
  try { await fn(); passed.push(name); console.log('ok - ' + name); }
  catch (e) {
    console.log(`::error title=e2e step failed::${name} | ${String(e.message).replace(/\n/g, ' ').slice(0, 900)} | page errors: ${problems.join(' ; ').slice(0, 500)} | passed: ${passed.length}`);
    for (const c of browser.contexts()) for (const p of c.pages()) console.log('::warning title=open page::' + p.url() + ' | toast: ' + (await p.locator('#toast').innerText({ timeout: 500 }).catch(() => '-')) + ' | ' + (await p.locator('main').innerText().catch(() => '')).replace(/\n/g, ' ').slice(0, 300));
    await browser.close(); server.kill(); process.exit(1);
  }
}
async function login(p, email, password, path = 'login.html') {
  await go(p, path); await p.fill('#email', email); await p.fill('#password', password); await p.click('#login button');
}
async function register(p, { name, email, type, course = 'المبيعات' }) {
  await go(p, 'register.html');
  await p.fill('#name', name); await p.fill('#email', email); await p.fill('#phone', '01000000000');
  await p.selectOption('#type', type === 'paid' ? 'اشتراك مدفوع' : 'اشتراك مجاني');
  await p.selectOption('#course', course);
  if (type === 'paid') { await p.selectOption('#method', 'InstaPay'); await p.fill('#sender', 'مرسل تجريبي'); }
  await p.click('#send');
  await p.locator('#result-title').waitFor();
  return p.locator('#result-title').innerText();
}

const owner = await tab(), visitor = await tab(), student = await tab();
const A = 'student.a@example.test', B = 'student.b@example.test', C = 'student.c@example.test';

await step('إعداد حساب مالك تجريبي', async () => {
  const u = await post(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', { email: 'owner@example.test', password: PASS, returnSecureToken: true });
  const r = await fetch(FS + '/users/' + u.localId, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { name: { stringValue: 'المالك' }, email: { stringValue: 'owner@example.test' }, phone: { stringValue: '' }, role: { stringValue: 'owner' }, status: { stringValue: 'active' } } }) });
  assert.equal(r.status, 200);
});
await step('الزائر لا يدخل لوحات الإدارة ولا حساب الطالب', async () => {
  for (const path of ['admin/index.html', 'admin/registrations.html', 'admin/accounts.html', 'admin/supervisors.html', 'admin/review.html', 'admin/content.html', 'dashboard.html']) {
    await go(visitor, path); await visitor.waitForURL(/login\.html$/);
  }
});
await step('دخول المالك وإضافة الكورسات الأساسية', async () => {
  await login(owner, 'owner@example.test', PASS, 'admin/login.html');
  await owner.waitForURL(/admin\/index\.html$/);
  await owner.getByRole('button', { name: 'أضف الكورسات الأساسية' }).click();
  await owner.locator('[data-stat="courses"] b', { hasText: '4' }).waitFor();
});
await step('إضافة روابط ودرسين للمبيعات ودرس للمكتبة ورابط للتسويق', async () => {
  await go(owner, 'admin/courses.html');
  await owner.fill('#l-youtube', 'https://example.test/sales-list');
  await owner.fill('#l-group', 'https://example.test/sales-group');
  await owner.getByRole('button', { name: 'احفظ', exact: true }).click(); await toast(owner, 'اتحفظ');
  for (const title of ['درس أول', 'درس ثاني']) {
    await owner.fill('#n-title', title); await owner.fill('#n-url', 'https://example.test/l');
    await owner.getByRole('button', { name: 'أضف الدرس' }).click();
    await owner.locator('td', { hasText: title }).waitFor();
  }
  await owner.selectOption('#course-pick', 'free'); await owner.locator('#c-name[value="المكتبة المجانية"]').waitFor();
  await owner.fill('#n-title', 'محاضرة مجانية'); await owner.getByRole('button', { name: 'أضف الدرس' }).click();
  await owner.locator('td', { hasText: 'محاضرة مجانية' }).waitFor();
});
await step('التسجيل من الموقع يصل للقاعدة ولا ينشئ حسابًا', async () => {
  assert.equal(await register(visitor, { name: 'طالب تجريبي أ', email: A, type: 'paid' }), 'طلبك وصل');
  assert.equal(await register(visitor, { name: 'طالب تجريبي أ', email: A, type: 'free' }), 'طلبك وصل');
  assert.equal(await register(visitor, { name: 'طالب تجريبي ب', email: B, type: 'paid', course: 'التسويق' }), 'طلبك وصل');
  assert.equal(await register(visitor, { name: 'طالب تجريبي ج', email: C, type: 'paid' }), 'طلبك وصل');
  assert.equal((await docs('registrations')).length, 4);
  assert.equal((await docs('users')).length, 1);
});
await step('منع تكرار نفس البريد والكورس', async () => {
  const other = await tab();
  assert.equal(await register(other, { name: 'طالب تجريبي أ', email: A.toUpperCase(), type: 'paid' }), 'طلبك مسجل قبل كده');
  assert.equal((await docs('registrations')).length, 4);
  await other.context().close();
});
await step('لا دخول قبل القبول', async () => {
  await login(student, A, PASS);
  await student.locator('#error', { hasText: 'غير صحيحة' }).waitFor();
});
const row = (email, course) => owner.locator('#list tr', { hasText: email }).filter({ hasText: course });
async function decide(email, course, buttonName, expected) {
  await go(owner, 'admin/registrations.html');
  await row(email, course).getByRole('button', { name: 'تفاصيل' }).click();
  if (buttonName === 'رفض') await owner.fill('#reason', 'بيانات التحويل غير مطابقة');
  await owner.locator('#detail').getByRole('button', { name: buttonName, exact: true }).click();
  await toast(owner, expected);
}
await step('قبول ثلاثة طلبات ورفض طلب', async () => {
  await decide(A, 'المبيعات', 'قبول وتفعيل', 'رقم الطالب GEMY-ST-0001');
  await decide(A, 'المكتبة المجانية', 'قبول وتفعيل', 'رقم الطالب GEMY-ST-0001');
  await decide(B, 'التسويق', 'قبول وتفعيل', 'رقم الطالب GEMY-ST-0002');
  await decide(C, 'المبيعات', 'رفض', 'مرفوض');
  const users = await docs('users'), enr = await docs('enrollments'), regs = await docs('registrations');
  assert.equal(users.filter((u) => u.role === 'student').length, 2);
  assert.deepEqual(enr.map((e) => e.number).sort(), ['GEMY-EN-0001', 'GEMY-EN-0002', 'GEMY-EN-0003']);
  assert.equal(regs.filter((r) => r.status === 'approved').length, 3);
  assert.equal(regs.find((r) => r.status === 'rejected').rejectReason, 'بيانات التحويل غير مطابقة');
  assert.equal((await docs('payments')).length, 2);
  assert.equal((await docs('mail')).length, 4);
});
await step('البحث والتصفية في الطلبات', async () => {
  await go(owner, 'admin/registrations.html');
  await owner.selectOption('#status-filter', 'rejected'); assert.equal(await owner.locator('#list tbody tr').count(), 1);
  await owner.selectOption('#status-filter', ''); await owner.fill('#q', 'student.b'); assert.equal(await owner.locator('#list tbody tr').count(), 1);
});
await step('رابط تعيين كلمة المرور يصل ويعمل', async () => {
  const code = (await oob()).find((c) => c.email === A && c.requestType === 'PASSWORD_RESET');
  assert.ok(code, 'no reset code');
  const r = await post(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo-key', { oobCode: code.oobCode, newPassword: PASS });
  assert.equal(r.email, A);
});
await step('الطالب يدخل ويرى كورساته فقط', async () => {
  await login(student, A, PASS);
  await student.waitForURL(/dashboard\.html$/);
  await student.locator('[data-course="sales"]').waitFor();
  await student.locator('[data-course="free"]', { hasText: 'محاضرة مجانية' }).waitFor();
  assert.equal(await student.locator('[data-course="marketing"]').count(), 0);
  assert.equal(await student.locator('a[href="https://example.test/sales-group"]').count(), 1);
  const text = await student.locator('main').innerText();
  assert.ok(text.includes('GEMY-ST-0001') && !text.includes(B));
  await go(student, 'admin/index.html'); await student.waitForURL(/admin\/login\.html$/);
});
await step('الطالب يعلّم الدروس والتقدم يتحفظ', async () => {
  await login(student, A, PASS); await student.waitForURL(/dashboard\.html$/);
  const card = student.locator('[data-course="sales"]');
  await card.locator('input[type=checkbox]').nth(0).check(); await card.getByText('التقدم: 50%').waitFor();
  await card.locator('input[type=checkbox]').nth(1).check(); await card.getByText('التقدم: 100%').waitFor();
  await new Promise((r) => setTimeout(r, 1000)); await student.reload();
  await student.locator('[data-course="sales"]').getByText('التقدم: 100%').waitFor();
});
await step('المالك يصدر الشهادة والطالب يراها', async () => {
  await go(owner, 'admin/students.html');
  await owner.locator('tr', { hasText: A }).getByRole('link', { name: 'الملف' }).click();
  await owner.getByRole('button', { name: 'أصدر الشهادة' }).click(); await toast(owner, 'اتصدرت');
  await student.reload();
  await student.getByRole('button', { name: 'عرض الشهادة' }).click();
  await student.locator('.certificate', { hasText: 'CERT-GEMY-EN-0001' }).waitFor();
});
const cards = async (p, path, sel) => { await go(p, path); await p.locator(sel + ' .grid').waitFor(); return p.locator(sel + ' .grid').innerText(); };
await step('الفيديوهات القصيرة: إضافة ومعاينة ونشر وترتيب وإخفاء', async () => {
  await go(owner, 'admin/content.html'); await owner.locator('#content-form').waitFor();
  await owner.fill('#f-title', 'فيديو يوتيوب تجريبي'); await owner.fill('#f-url', 'https://youtube.com/shorts/abcdefghijk');
  await owner.getByRole('button', { name: 'معاينة' }).click();
  await owner.locator('#preview .video img[src*="i.ytimg.com/vi/abcdefghijk"]').waitFor();
  await owner.getByRole('button', { name: 'احفظ', exact: true }).click(); await toast(owner, 'مسودة');
  assert.ok(!(await cards(visitor, 'videos.html', '#videos-app')).includes('فيديو يوتيوب تجريبي'), 'draft visible to visitors');
  await owner.locator('#content-list tr', { hasText: 'فيديو يوتيوب تجريبي' }).getByRole('button', { name: 'نشر' }).click(); await toast(owner, 'اتنشر');
  await owner.fill('#f-title', 'فيديو تيك توك تجريبي'); await owner.fill('#f-url', 'https://www.tiktok.com/@gemy/video/7300000000000000001');
  await owner.selectOption('#f-status', 'published'); await owner.selectOption('#f-category', 'التسويق');
  await owner.getByRole('button', { name: 'احفظ', exact: true }).click();
  await owner.locator('#content-list tr', { hasText: 'فيديو تيك توك تجريبي' }).getByText('منشور').waitFor();
  let text = await cards(visitor, 'videos.html', '#videos-app');
  assert.ok(text.indexOf('فيديو يوتيوب تجريبي') < text.indexOf('فيديو تيك توك تجريبي') && text.indexOf('فيديو يوتيوب تجريبي') >= 0, text.slice(0, 200));
  await visitor.locator('#videos-app .filters button', { hasText: 'التسويق' }).click();
  assert.equal(await visitor.locator('#videos-app [data-video]').count(), 1);
  await owner.locator('#content-list tr', { hasText: 'فيديو يوتيوب تجريبي' }).getByRole('button', { name: '↓' }).click();
  await owner.locator('#content-list tbody tr').first().filter({ hasText: 'فيديو تيك توك تجريبي' }).waitFor();
  text = await cards(visitor, 'videos.html', '#videos-app');
  assert.ok(text.indexOf('فيديو تيك توك تجريبي') < text.indexOf('فيديو يوتيوب تجريبي'), 'order not applied');
  await visitor.locator('[data-video]', { hasText: 'فيديو يوتيوب تجريبي' }).getByRole('button', { name: 'تشغيل هنا' }).click();
  await visitor.locator('[data-video] iframe[src*="youtube-nocookie.com/embed/abcdefghijk"]').waitFor();
  await owner.locator('#content-list tr', { hasText: 'فيديو تيك توك تجريبي' }).getByRole('button', { name: 'إخفاء' }).click(); await toast(owner, 'اتخفى');
  assert.ok(!(await cards(visitor, 'videos.html', '#videos-app')).includes('فيديو تيك توك تجريبي'));
});
await step('المكتبة المجانية: مواد للزوار ومواد للأعضاء وبحث وتعديل وحذف', async () => {
  await go(owner, 'admin/content.html'); await owner.getByRole('tab', { name: 'المكتبة المجانية' }).click(); await owner.locator('#f-kind').waitFor();
  const add = async (title, kind, access, url) => {
    await owner.fill('#f-title', title); await owner.fill('#f-url', url); await owner.selectOption('#f-kind', kind);
    await owner.selectOption('#f-access', access); await owner.selectOption('#f-status', 'published');
    await owner.getByRole('button', { name: 'احفظ', exact: true }).click();
    await owner.locator('#content-list tr', { hasText: title }).getByText('منشور').waitFor();
  };
  await add('دليل المبيعات PDF', 'pdf', 'public', 'https://drive.google.com/file/d/test-pdf/view');
  await add('شيت متابعة للأعضاء', 'excel', 'members', 'https://docs.google.com/spreadsheets/d/test-sheet');
  let text = await cards(visitor, 'free-library.html', '#library-app');
  assert.ok(text.includes('دليل المبيعات PDF') && !text.includes('شيت متابعة للأعضاء'), text.slice(0, 200));
  await visitor.fill('#library-app input[type=search]', 'غير موجود'); await visitor.getByText('مفيش نتايج مطابقة').waitFor();
  await student.reload(); await student.locator('#member-library', { hasText: 'شيت متابعة للأعضاء' }).waitFor();
  assert.ok((await student.locator('#member-library').innerText()).includes('دليل المبيعات PDF'));
  await owner.locator('#content-list tr', { hasText: 'دليل المبيعات PDF' }).getByRole('button', { name: 'تعديل' }).click();
  await owner.locator('#content-form h2', { hasText: 'تعديل' }).waitFor();
  await owner.fill('#f-title', 'دليل المبيعات المحدّث'); await owner.getByRole('button', { name: 'احفظ', exact: true }).click();
  await owner.locator('#content-list td', { hasText: 'دليل المبيعات المحدّث' }).waitFor();
  text = await cards(visitor, 'free-library.html', '#library-app'); assert.ok(text.includes('دليل المبيعات المحدّث'));
  await owner.locator('#content-list tr', { hasText: 'دليل المبيعات المحدّث' }).getByRole('button', { name: 'حذف' }).click(); await toast(owner, 'اتحذف');
  text = await cards(visitor, 'free-library.html', '#library-app'); assert.ok(!text.includes('دليل المبيعات'));
});
await step('تغيير كلمة المرور وبيانات الحساب', async () => {
  await student.fill('#set-name', 'طالب بعد التعديل'); await student.getByRole('button', { name: 'احفظ البيانات' }).click(); await toast(student, 'اتحفظت');
  await student.fill('#old-pass', PASS); await student.fill('#new-pass', PASS + 'x'); await student.getByRole('button', { name: 'غيّر كلمة المرور' }).click(); await toast(student, 'اتغيرت');
});
await step('استعادة كلمة المرور من الموقع', async () => {
  const before = (await oob()).length;
  const p = await tab(); await go(p, 'reset.html'); await p.fill('#email', B); await p.click('#reset button');
  await p.locator('#result', { hasText: 'هيوصلك رابط' }).waitFor();
  assert.equal((await oob()).length, before + 1); await p.context().close();
});
await step('لا تظهر صفحات خاصة بعرض أفقي زائد على الموبايل', async () => {
  const phone = await tab(360);
  const wide = [];
  const measure = async (p, path) => { const w = await p.evaluate(() => document.documentElement.scrollWidth); if (w > 361) wide.push(path + ' ' + w); };
  for (const path of ['index.html', 'register.html', 'login.html', 'reset.html', 'free-library.html', 'videos.html', 'admin/login.html']) { await go(phone, path); await measure(phone, path); }
  await login(phone, A, PASS + 'x'); await phone.waitForURL(/dashboard\.html$/); await phone.locator('[data-course="sales"]').waitFor();
  await measure(phone, 'dashboard'); await phone.screenshot({ path: 'shots/dashboard-360.png', fullPage: true });
  await login(phone, 'owner@example.test', PASS, 'admin/login.html'); await phone.waitForURL(/admin\/index\.html$/);
  for (const path of ['index', 'registrations', 'accounts', 'students', 'courses', 'enrollments', 'content', 'audit', 'supervisors']) {
    await go(phone, `admin/${path}.html`); await phone.waitForLoadState('networkidle').catch(() => {}); await new Promise((r) => setTimeout(r, 700));
    await measure(phone, 'admin/' + path); await phone.screenshot({ path: `shots/admin-${path}-360.png`, fullPage: true });
  }
  assert.deepEqual(wide, []); await phone.context().close();
});
await step('إيقاف الحساب يمنع الدخول فورًا', async () => {
  await go(owner, 'admin/accounts.html');
  await owner.locator('tr', { hasText: A }).getByRole('button', { name: 'إيقاف' }).click(); await toast(owner, 'تم');
  await go(student, 'dashboard.html'); await student.waitForURL(/login\.html$/);
  await login(student, A, PASS + 'x'); await student.locator('#error', { hasText: 'مش مفعّل' }).waitFor();
});
await step('حساب يدوي من صفحة الحسابات', async () => {
  await go(owner, 'admin/accounts.html');
  await owner.fill('#m-name', 'طالب يدوي'); await owner.fill('#m-email', 'manual@example.test'); await owner.selectOption('#m-course', 'management');
  await owner.getByRole('button', { name: 'أنشئ الحساب' }).click(); await toast(owner, 'GEMY-ST-0003');
  await owner.locator('tr', { hasText: 'manual@example.test' }).getByText('بدون طلب').waitFor();
});
const SUP = 'supervisor@example.test';
const sup = await tab();
await step('المالك يضيف مشرفًا بصلاحيات وكورسات محددة', async () => {
  await go(owner, 'admin/supervisors.html');
  await owner.fill('#s-name', 'مشرف تجريبي'); await owner.fill('#s-email', SUP);
  const form = owner.locator('#add-supervisor');
  await form.locator('input[name="n-perm"][value="reviewRegistrations"]').check();
  await form.locator('input[name="n-perm"][value="manageStudents"]').check();
  await form.locator('input[name="n-course"][value="sales"]').check();
  await owner.getByRole('button', { name: 'أضف المشرف' }).click(); await toast(owner, 'اتضاف المشرف');
  await owner.locator('tr', { hasText: SUP }).getByText('مراجعة الطلبات').waitFor();
  const s = (await docs('users')).find((u) => u.email === SUP);
  assert.equal(s.role, 'supervisor');
  const code = (await oob()).find((c) => c.email === SUP && c.requestType === 'PASSWORD_RESET');
  assert.ok(code, 'no supervisor reset code');
  await post(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo-key', { oobCode: code.oobCode, newPassword: PASS });
});
await step('المشرف يدخل لمساحته ومايدخلش لوحة المالك', async () => {
  await login(sup, SUP, PASS); await sup.waitForURL(/admin\/review\.html$/);
  await go(sup, 'admin/registrations.html'); await sup.waitForURL(/admin\/login\.html$/);
  await login(sup, SUP, PASS, 'admin/login.html'); await sup.waitForURL(/admin\/review\.html$/);
  await sup.locator('#sup-registrations').waitFor();
  assert.equal(await sup.locator('#sup-content').count(), 0);
});
await step('المشرف يشوف طلبات وطلاب كورساته بس ويراجع من غير قبول', async () => {
  assert.equal(await register(visitor, { name: 'طالب تجريبي د', email: 'student.d@example.test', type: 'paid' }), 'طلبك وصل');
  assert.equal(await register(visitor, { name: 'طالب تجريبي هـ', email: 'student.e@example.test', type: 'paid', course: 'التسويق' }), 'طلبك وصل');
  await sup.reload(); await sup.locator('#sup-registrations').waitFor();
  const list = await sup.locator('#sup-registrations #list').innerText();
  assert.ok(list.includes('student.d@example.test') && !list.includes('student.e@example.test') && !list.includes(B), list.slice(0, 300));
  const students = await sup.locator('#sup-students').innerText();
  assert.ok(students.includes('GEMY-EN-0001') && !students.includes('GEMY-EN-0003'), students.slice(0, 300));
  await sup.locator('#list tr', { hasText: 'student.d@example.test' }).getByRole('button', { name: 'تفاصيل' }).click();
  assert.equal(await sup.locator('#detail').getByRole('button', { name: 'قبول وتفعيل' }).count(), 0);
  await sup.locator('#detail').getByRole('button', { name: 'قيد المراجعة', exact: true }).click(); await toast(sup, 'قيد المراجعة');
  const d = (await docs('registrations')).find((r) => r.email === 'student.d@example.test');
  const s = (await docs('users')).find((u) => u.email === SUP);
  assert.equal(d.status, 'reviewing'); assert.equal(d.reviewedBy, s.id);
});
await step('المالك يعدّل صلاحيات المشرف ثم يوقفه', async () => {
  await go(owner, 'admin/supervisors.html');
  await owner.locator('tr', { hasText: SUP }).getByRole('button', { name: 'تعديل' }).click();
  await owner.locator('#editor input[name="e-perm"][value="manageCourses"]').check();
  await owner.getByRole('button', { name: 'احفظ الصلاحيات' }).click(); await toast(owner, 'اتحفظت الصلاحيات');
  await sup.reload(); await sup.locator('#sup-content').waitFor();
  await sup.fill('#n-title', 'درس من المشرف'); await sup.fill('#n-url', 'https://example.test/sup');
  await sup.getByRole('button', { name: 'أضف الدرس' }).click(); await sup.locator('td', { hasText: 'درس من المشرف' }).waitFor();
  await go(owner, 'admin/supervisors.html');
  await owner.locator('tr', { hasText: SUP }).getByRole('button', { name: 'إيقاف' }).click(); await toast(owner, 'تم');
  await sup.reload(); await sup.waitForURL(/admin\/login\.html$/);
});
await step('سجل العمليات يعرض ما تم', async () => {
  await go(owner, 'admin/audit.html');
  await owner.getByText('registration.approved').first().waitFor(); await owner.getByText('account.disabled').first().waitFor();
  await owner.getByText('supervisor.create').waitFor();
});
await step('نسخة احتياطية ثم استرجاعها', async () => {
  await go(owner, 'admin/index.html');
  const [dl] = await Promise.all([owner.waitForEvent('download'), owner.getByRole('button', { name: 'تنزيل نسخة احتياطية' }).click()]);
  const file = await dl.path(), data = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(data.docs['courses/sales'] && data.docs['enrollments/' + Object.keys(data.docs).find((k) => k.startsWith('enrollments/')).split('/')[1]]);
  assert.ok(Object.keys(data.docs).some((k) => k.startsWith('courses/sales/lessons/')));
  await go(owner, 'admin/courses.html'); await owner.fill('#c-name', 'اسم غلط'); await owner.getByRole('button', { name: 'احفظ', exact: true }).click(); await toast(owner, 'اتحفظ');
  await go(owner, 'admin/index.html');
  await owner.setInputFiles('#restore-file', file); await owner.getByRole('button', { name: 'استرجاع من ملف' }).click(); await toast(owner, 'اترجع');
  assert.equal((await docs('courses')).find((c) => c.id === 'sales').name, 'المبيعات');
});
await step('لا أخطاء JavaScript في الصفحات', async () => assert.deepEqual(problems, []));

console.log(`::notice title=e2e::${passed.length} steps passed`);
await browser.close(); server.kill();
