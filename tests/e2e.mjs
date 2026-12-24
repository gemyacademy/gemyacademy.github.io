import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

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
  page.on('dialog', (d) => d.type() === 'prompt' ? d.accept('حذف') : d.accept());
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
/* التسجيل من الموقع بقى مجاني بس. الطلبات المدفوعة بتتزرع مباشرة كبيانات قديمة عشان نتأكد إن الإدارة لسه بتتعامل معاها */
const COURSE_IDS = { 'المبيعات': 'sales', 'الإدارة': 'management', 'التسويق': 'marketing', 'التنمية البشرية والذاتية': 'personal' };
async function register(p, { name, email, type, course = 'المبيعات' }) {
  if (type === 'paid') {
    const str = (v) => ({ stringValue: v });
    const r = await fetch(`${FS}/registrations/${encodeURIComponent(email + '__' + COURSE_IDS[course])}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { fullName: str(name), email: str(email), phone: str('01000000000'), type: str('paid'), courseId: str(COURSE_IDS[course]), courseName: str(course),
        paymentMethod: str('InstaPay'), senderName: str('مرسل تجريبي'), transferRef: str(''), notes: str(''), status: str('new'), notified: { booleanValue: false },
        createdAt: { timestampValue: new Date().toISOString() } } }) });
    assert.equal(r.status, 200);
    return 'طلبك وصل';
  }
  await go(p, 'register.html');
  assert.equal(await p.locator('#type, #payment, #method').count(), 0, 'payment fields still on the register page');
  await p.fill('#name', name); await p.fill('#email', email); await p.fill('#phone', '01000000000');
  await p.selectOption('#course', course);
  await p.click('#send');
  await p.locator('#result-title').waitFor();
  return p.locator('#result-title').innerText();
}

/* ملف PDF تجريبي بعدد صفحات محدد، وحشو اختياري عشان يتقسم لأكتر من جزء */
function makePdf(pages, padBytes = 0) {
  const objs = [];
  const kids = Array.from({ length: pages }, (_, i) => 4 + i * 2);
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] /Count ${pages} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  for (let i = 0; i < pages; i++) {
    const text = `BT /F1 48 Tf 72 700 Td (GEMY test page ${i + 1}) Tj ET`;
    objs[4 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
    objs[5 + i * 2] = `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
  }
  if (padBytes) { const pad = 'x'.repeat(padBytes); objs.push(`<< /Length ${pad.length} >>\nstream\n${pad}\nendstream`); }
  let out = '%PDF-1.4\n';
  const offsets = [];
  for (let n = 1; n < objs.length; n++) { offsets[n] = out.length; out += `${n} 0 obj\n${objs[n]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offsets.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
/* صورة PNG تجريبية (لون واحد) لغلاف الكتاب */
function makePng(w, h, [r, g, b]) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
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
  for (const path of ['admin/index.html', 'admin/registrations.html', 'admin/accounts.html', 'admin/supervisors.html', 'admin/review.html', 'admin/content.html', 'admin/books.html', 'dashboard.html']) {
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
  assert.equal(await register(other, { name: 'طالب تجريبي أ', email: A.toUpperCase(), type: 'free' }), 'طلبك مسجل قبل كده');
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

/* ===== V2.0: إخفاء الكورسات + مكتبة الكتب الرقمية ===== */
const PUBLIC_PAGES = ['index.html', 'videos.html', 'free-library.html', 'about.html', 'contact.html', 'register.html', 'login.html', 'reset.html', 'books.html', 'courses.html'];
await step('قسم الكورسات اختفى من واجهة الزوار والتسجيل مجاني، وباقي الأقسام موجودة', async () => {
  for (const path of PUBLIC_PAGES) {
    await go(visitor, path);
    const nav = await visitor.locator('header nav').innerText();
    // صفحتي الدخول والاستعادة من الأصل مافيهمش رابط «دخول الأعضاء» في القائمة
    const labels = ['الرئيسية', 'مكتبة الكتب', 'الفيديوهات القصيرة', 'المكتبة المجانية', 'من نحن', 'التواصل'].concat(/^(login|reset)\.html$/.test(path) ? [] : ['دخول الأعضاء']);
    for (const label of labels) assert.ok(nav.includes(label), path + ' nav missing ' + label);
    assert.ok(!nav.includes('الكورسات'), path + ' still links courses');
    assert.equal(await visitor.locator('a[href^="courses.html"]').count(), 0, path + ' has a link to courses.html');
    assert.equal(await visitor.locator('a[href="register.html?type=paid"]').count(), 0, path + ' has a paid sign-up link');
  }
  await go(visitor, 'contact.html'); assert.ok(!(await visitor.locator('main').innerText()).includes('بيانات الدفع'));
  await go(visitor, 'courses.html'); await visitor.locator('h1', { hasText: 'GEMY Academy منصة مجانية' }).waitFor();
  await go(visitor, 'register.html'); assert.ok(!(await visitor.locator('main').innerText()).match(/مدفوع|InstaPay|تحويل/));
  for (const path of PUBLIC_PAGES.slice(0, 4)) { await go(visitor, path); await visitor.waitForLoadState('networkidle').catch(() => {}); await visitor.screenshot({ path: `shots/after-${path.replace('.html', '')}-1280.png`, fullPage: true }); }
});
let bookId = '';
const book = (title) => owner.locator('#books-list tr', { hasText: title });
const idle = () => owner.locator('#app:not([data-busy])').waitFor({ timeout: 60000 });
const editBook = async (title) => { await idle(); await book(title).getByRole('button', { name: 'تعديل' }).click(); await idle(); await owner.locator('#book-form h2', { hasText: 'تعديل' }).waitFor(); };
const saveEdit = async () => { await owner.getByRole('button', { name: 'احفظ', exact: true }).click(); await owner.locator('#book-form h2', { hasText: 'إضافة كتاب جديد' }).waitFor({ timeout: 60000 }); await idle(); };
const setBook = async (title, action, badge) => { await idle(); await book(title).getByRole('button', { name: action }).click(); await book(title).locator('.badge', { hasText: badge }).waitFor(); };
await step('مكتبة الكتب: المالك يضيف كتاب بغلاف وملف PDF من 3 صفحات وينشره', async () => {
  await go(owner, 'admin/books.html'); await owner.locator('#book-form').waitFor();
  await owner.fill('#b-title', 'فن البيع التجريبي'); await owner.fill('#b-author', 'مؤلف تجريبي');
  await owner.fill('#b-desc', 'كتاب تجريبي لاختبار المكتبة.'); await owner.selectOption('#b-category', 'المبيعات');
  await owner.setInputFiles('#b-cover', { name: 'cover.png', mimeType: 'image/png', buffer: makePng(300, 450, [15, 42, 67]) });
  await owner.locator('.cover-preview img[src^="data:image/jpeg"]').waitFor();
  await owner.setInputFiles('#b-pdf', { name: 'book-v1.pdf', mimeType: 'application/pdf', buffer: makePdf(3, 2000000) });
  await owner.getByRole('button', { name: 'احفظ', exact: true }).click(); await toast(owner, 'مخفي');
  const books = await docs('books'); assert.equal(books.length, 1); bookId = books[0].id;
  assert.equal(books[0].status, 'hidden'); assert.equal(Number(books[0].fileChunks), 3);
  assert.ok(!(await cards(visitor, 'books.html', '#books-app')).includes('فن البيع التجريبي'), 'hidden book visible to visitors');
  await setBook('فن البيع التجريبي', 'نشر', 'منشور');
  await owner.screenshot({ path: 'shots/after-admin-books-1280.png', fullPage: true });
});
await step('الزائر يتصفح ويبحث ويصفّي ويفتح التفاصيل ويقرأ داخل الموقع', async () => {
  let text = await cards(visitor, 'books.html', '#books-app'); assert.ok(text.includes('فن البيع التجريبي') && text.includes('مؤلف تجريبي'));
  assert.equal(await visitor.locator('#books-app .book img.cover[src^="data:image/jpeg"]').count(), 1);
  await visitor.locator('h1', { hasText: 'GEMY Academy Digital Library – مكتبة جيمي الرقمية' }).waitFor();
  assert.ok(text.includes('كتاب تجريبي لاختبار المكتبة.'), 'card has no description');
  assert.equal(await visitor.locator('#books-app .btn.read').getAttribute('href'), 'reader.html?id=' + bookId);
  await visitor.fill('#book-search', 'كلمة مش موجودة'); await visitor.getByText('مفيش كتب مطابقة للبحث').waitFor();
  await visitor.fill('#book-search', 'مؤلف تجريبي'); await visitor.locator('#books-app [data-book]').waitFor();
  await visitor.locator('#books-app .filters button', { hasText: 'المبيعات' }).click(); assert.equal(await visitor.locator('#books-app [data-book]').count(), 1);
  await visitor.screenshot({ path: 'shots/after-books-1280.png', fullPage: true });
  await visitor.locator('#books-app [data-book] h3 a').click(); await visitor.waitForURL(/book\.html\?id=/);
  await visitor.locator('h1', { hasText: 'فن البيع التجريبي' }).waitFor();
  assert.ok((await visitor.locator('main').innerText()).includes('المبيعات'));
  await visitor.screenshot({ path: 'shots/after-book-details-1280.png', fullPage: true });
  await visitor.locator('#read-book').click(); await visitor.waitForURL(/reader\.html\?id=/);
  await visitor.locator('.stage[data-page="1"]').waitFor(); await visitor.locator('#page-total', { hasText: '3' }).waitFor();
  assert.ok(await visitor.locator('.page-canvas').evaluate((c) => c.width > 100 && c.height > 100), 'page not drawn');
  assert.equal(await visitor.locator('.page-canvas').evaluate((c) => getComputedStyle(c).direction), 'ltr', 'canvas inherits RTL: Arabic glyphs overlap');
  await visitor.locator('#next-page').click(); await visitor.locator('.stage[data-page="2"]').waitFor();
  await visitor.fill('#page-input', '3'); await visitor.press('#page-input', 'Enter'); await visitor.locator('.stage[data-page="3"]').waitFor();
  assert.ok(await visitor.locator('#next-page').isDisabled());
  await visitor.locator('#prev-page').click(); await visitor.locator('.stage[data-page="2"]').waitFor();
  const w0 = await visitor.locator('.page-canvas').evaluate((c) => c.getBoundingClientRect().width);
  await visitor.locator('#zoom-in').click(); await visitor.locator('#zoom-label', { hasText: '120%' }).waitFor();
  const w1 = await visitor.locator('.page-canvas').evaluate((c) => c.getBoundingClientRect().width); assert.ok(w1 > w0, 'zoom in did not enlarge');
  await visitor.locator('#zoom-out').click(); await visitor.locator('#zoom-out').click(); await visitor.locator('#zoom-label', { hasText: '80%' }).waitFor();
  await visitor.locator('#fit-page').click(); await visitor.locator('#zoom-label', { hasText: '100%' }).waitFor();
  const fitted = await visitor.locator('.page-canvas').evaluate((c) => c.getBoundingClientRect().height <= window.innerHeight); assert.ok(fitted, 'fit page too tall');
  await visitor.locator('#fit-width').click();
  // مفيش رابط تنزيل أو طباعة أو ملف PDF في الصفحة
  assert.equal(await visitor.locator('a[download], a[href$=".pdf"], embed, object, iframe[src*="pdf"]').count(), 0);
  assert.equal(await visitor.getByRole('button', { name: /تنزيل|طباعة|تحميل/ }).count(), 0);
  assert.equal(await visitor.locator('.textLayer').count(), 0, 'text layer allows copying');
  await visitor.screenshot({ path: 'shots/after-reader-1280.png', fullPage: true });
  const phone = await tab(390); await go(phone, `reader.html?id=${bookId}`); await phone.locator('.stage[data-page="1"]').waitFor();
  await phone.locator('#next-page').click(); await phone.locator('.stage[data-page="2"]').waitFor();
  await phone.screenshot({ path: 'shots/after-reader-390.png', fullPage: true });
  await go(phone, 'books.html'); await phone.locator('#books-app [data-book]').waitFor(); await phone.screenshot({ path: 'shots/after-books-390.png', fullPage: true });
  await phone.context().close();
});
const restGet = (path, token) => fetch(FS + '/' + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} }).then((r) => r.status);
const idToken = async (email, password) => (await post(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', { email, password, returnSecureToken: true })).idToken;
await step('حماية الملفات: مفيش رابط مباشر، والإصدار القديم والمخفي وكتب الأعضاء مقفولة فعلًا', async () => {
  const b = (await docs('books'))[0];
  const chunk = (file, n = 0) => `books/${bookId}/files/${file}/chunks/${n}`;
  assert.equal(await restGet(chunk(b.currentFile)), 200);  // كتاب عام منشور: الجزء الحالي متاح للقارئ
  assert.equal(await restGet(`books/${bookId}/files/${b.currentFile}`), 403);
  assert.equal(await restGet(`books/${bookId}/files`), 403);
  await editBook('فن البيع التجريبي');
  await owner.setInputFiles('#b-pdf', { name: 'book-v2.pdf', mimeType: 'application/pdf', buffer: makePdf(2) });
  await saveEdit();
  const b2 = (await docs('books'))[0]; assert.notEqual(b2.currentFile, b.currentFile);
  assert.equal(await restGet(chunk(b.currentFile)), 403, 'old version still public');
  assert.equal(await restGet(chunk(b2.currentFile)), 200);
  await go(visitor, `reader.html?id=${bookId}`); await visitor.locator('#page-total', { hasText: '2' }).waitFor();
  await editBook('فن البيع التجريبي'); await owner.locator('#versions tr', { hasText: 'book-v1.pdf' }).waitFor();
  assert.equal(await owner.locator('#versions tbody tr').count(), 2);
  await owner.locator('#versions tr', { hasText: 'book-v1.pdf' }).getByRole('button', { name: 'رجّع للإصدار ده' }).click(); await toast(owner, 'اترجع للإصدار 1');
  await go(visitor, `reader.html?id=${bookId}`); await visitor.locator('#page-total', { hasText: '3' }).waitFor();
  await editBook('فن البيع التجريبي');
  await owner.selectOption('#b-access', 'members'); await saveEdit();
  assert.equal(await restGet(chunk(b.currentFile)), 403, 'members book readable by visitor');
  await go(visitor, `reader.html?id=${bookId}`); await visitor.locator('h1', { hasText: 'الكتاب ده للأعضاء' }).waitFor();
  await go(visitor, `book.html?id=${bookId}`); await visitor.getByRole('link', { name: 'ادخل حسابك عشان تقرأ' }).waitFor();
  assert.equal(await restGet(chunk(b.currentFile), await idToken(A, PASS)), 200, 'active member cannot read');
  await go(student, `reader.html?id=${bookId}`); await student.locator('.stage[data-page="1"]').waitFor();
  await setBook('فن البيع التجريبي', 'إخفاء', 'مخفي');
  assert.equal(await restGet(chunk(b.currentFile), await idToken(A, PASS)), 403, 'hidden book readable');
  assert.equal(await restGet(`books/${bookId}`), 403);
  assert.ok(!(await cards(visitor, 'books.html', '#books-app')).includes('فن البيع التجريبي'));
  await go(visitor, `book.html?id=${bookId}`); await visitor.locator('h1', { hasText: 'الكتاب ده مش متاح' }).waitFor();
  // الطالب ما يقدرش يعدل أو يضيف أو يحذف كتب
  const t = await idToken(A, PASS);
  const write = (method, path, body) => fetch(FS + '/' + path, { method, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then((r) => r.status);
  assert.equal(await write('PATCH', `books/${bookId}?updateMask.fieldPaths=status`, { fields: { status: { stringValue: 'published' } } }), 403);
  assert.equal(await write('PATCH', 'books/evil', { fields: { title: { stringValue: 'x' } } }), 403);
  assert.equal(await write('DELETE', `books/${bookId}`), 403);
});
await step('حذف الكتاب من العرض بتأكيد صريح ثم استرجاعه، والبيانات محفوظة', async () => {
  await book('فن البيع التجريبي').getByRole('button', { name: 'حذف من العرض' }).click(); await toast(owner, 'اتشال من العرض');
  assert.equal(await owner.locator('#books-list tr', { hasText: 'فن البيع التجريبي' }).count(), 0);
  await owner.getByRole('tab', { name: 'المحذوفة من العرض' }).click(); await book('فن البيع التجريبي').waitFor();
  const b = (await docs('books'))[0]; assert.equal(b.status, 'removed');
  assert.equal((await docs(`books/${bookId}/files`)).length, 2, 'file versions lost');
  await book('فن البيع التجريبي').getByRole('button', { name: 'استرجاع (مخفي)' }).click(); await toast(owner, 'اترجع كمخفي');
  await owner.getByRole('tab', { name: 'الكتب', exact: true }).click(); await setBook('فن البيع التجريبي', 'نشر', 'منشور');
  await editBook('فن البيع التجريبي');
  await owner.selectOption('#b-access', 'public'); await saveEdit();
});
await step('PDF عربي: الحروف متصلة ومطابقة لرسم مرجعي داخل القارئ', async () => {
  await owner.fill('#b-title', 'كتاب عربي تجريبي'); await owner.fill('#b-author', 'مؤلف عربي'); await owner.selectOption('#b-status', 'published');
  await owner.setInputFiles('#b-pdf', 'fixtures/arabic-sample.pdf');
  await owner.getByRole('button', { name: 'احفظ', exact: true }).click(); await book('كتاب عربي تجريبي').waitFor(); await idle();
  const id = (await docs('books')).find((b) => b.title === 'كتاب عربي تجريبي').id;
  await go(visitor, `reader.html?id=${id}`); await visitor.locator('.stage[data-page="1"]').waitFor();
  await visitor.fill('#page-input', '2'); await visitor.press('#page-input', 'Enter'); await visitor.locator('.stage[data-page="2"]').waitFor();
  // المرجع: نفس الصفحة مرسومة كأشكال (من غير خطوط المتصفح)، فاتجاه الصفحة مابيأثرش عليها
  const score = await visitor.evaluate(async (b64) => {
    const lib = await import('/vendor/pdfjs/pdf.min.mjs');
    const pdf = await lib.getDocument({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), disableFontFace: true, isEvalSupported: false }).promise;
    const p = await pdf.getPage(2), shown = document.querySelector('.page-canvas'), ref = document.createElement('canvas');
    const view = p.getViewport({ scale: shown.width / p.getViewport({ scale: 1 }).width });
    ref.width = shown.width; ref.height = shown.height; ref.dir = 'ltr';
    await p.render({ canvasContext: ref.getContext('2d'), viewport: view }).promise;
    const gray = (c) => { const o = document.createElement('canvas'); o.width = 400; o.height = Math.round(400 * c.height / c.width); const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, o.width, o.height); const d = x.getImageData(0, 0, o.width, o.height).data; return Array.from({ length: d.length / 4 }, (_, i) => d[i * 4]); };
    const a = gray(shown), b = gray(ref), mean = (v) => v.reduce((s, x) => s + x, 0) / v.length, ma = mean(a), mb = mean(b);
    let ab = 0, aa = 0, bb = 0; a.forEach((x, i) => { ab += (x - ma) * (b[i] - mb); aa += (x - ma) ** 2; bb += (b[i] - mb) ** 2; });
    return ab / Math.sqrt(aa * bb);
  }, readFileSync('fixtures/arabic-sample.pdf').toString('base64'));
  console.log('Arabic page similarity: ' + score.toFixed(3));
  assert.ok(score > 0.9, 'Arabic text drawn wrong: ' + score);
  await visitor.screenshot({ path: 'shots/after-reader-arabic-1280.png', fullPage: true });
});
await step('كتاب كبير: القارئ بيحمّل الأجزاء عند الحاجة مش الملف كله', async () => {
  // نفس الملف العربي وقبل الفهرس كائن بيانات 4.5 م.ب (زي صورة كبيرة): 6 أجزاء، والصفحات في الأول والفهرس في الآخر
  const src = readFileSync('fixtures/arabic-sample.pdf'), at = src.lastIndexOf('\nxref'), pad = 4500000;
  const head = Buffer.from(`\n999 0 obj\n<</Length ${pad}>>\nstream\n`), tail = Buffer.from('\nendstream\nendobj');
  assert.ok(at > 0, 'fixture has no xref table');
  const big = Buffer.concat([src.subarray(0, at), head, Buffer.alloc(pad, 0x20), tail, src.subarray(at)]);
  const old = Number(/startxref\s+(\d+)/.exec(src.toString('latin1'))[1]);
  const file = Buffer.from(big.toString('latin1').replace(/startxref\s+\d+/, 'startxref\n' + (old + pad + head.length + tail.length)), 'latin1');
  await go(owner, 'admin/books.html'); await owner.locator('#b-title').waitFor(); await idle();
  await owner.fill('#b-title', 'كتاب كبير تجريبي'); await owner.fill('#b-author', 'مؤلف'); await owner.selectOption('#b-status', 'published');
  await owner.setInputFiles('#b-pdf', { name: 'big.pdf', mimeType: 'application/pdf', buffer: file });
  await owner.getByRole('button', { name: 'احفظ', exact: true }).click(); await book('كتاب كبير تجريبي').waitFor(); await idle();
  const b = (await docs('books')).find((x) => x.title === 'كتاب كبير تجريبي'); b.fileChunks = Number(b.fileChunks); assert.equal(b.fileChunks, 6);
  await go(visitor, `reader.html?id=${b.id}`); await visitor.locator('.stage[data-page="1"]').waitFor();
  await visitor.fill('#page-input', '5'); await visitor.press('#page-input', 'Enter'); await visitor.locator('.stage[data-page="5"]').waitFor();
  const loaded = Number(await visitor.locator('#reader-app').getAttribute('data-loaded'));
  console.log(`Chunks loaded: ${loaded} of ${b.fileChunks}`);
  assert.ok(loaded < b.fileChunks, 'whole file was downloaded');
});
await step('بيانات الكورسات والاشتراكات والمدفوعات القديمة لسه موجودة ولوحاتها شغالة', async () => {
  assert.ok((await docs('courses')).length >= 5); assert.ok((await docs('enrollments')).length >= 3); assert.ok((await docs('payments')).length >= 1);
  assert.ok((await docs('registrations')).some((r) => r.type === 'paid'));
  for (const path of ['courses', 'enrollments', 'registrations']) { await go(owner, `admin/${path}.html`); await owner.locator('#app table').first().waitFor(); }
  await go(student, 'dashboard.html'); await student.locator('[data-course="sales"]').waitFor();
});
await step('طالب قديم من غير عضوية مجانية بيشوف مواد الأعضاء المجانية', async () => {
  const code = (await oob()).filter((c) => c.email === B && c.requestType === 'PASSWORD_RESET').pop();
  await post(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo-key', { oobCode: code.oobCode, newPassword: PASS });
  const old = await tab(); await login(old, B, PASS); await old.waitForURL(/dashboard\.html$/);
  await old.locator('[data-course="marketing"]').waitFor(); assert.equal(await old.locator('[data-course="free"]').count(), 0);
  await old.locator('#member-library', { hasText: 'شيت متابعة للأعضاء' }).waitFor();
  await old.context().close();
});
await step('صفحات الزوار من غير أي كلام عن كورسات أو دفع أو شراء أو تجديد', async () => {
  const BAD = /كورس|شراء|اشتر[يِ]|تجديد|سعر|الأسعار|بوابة دفع|طريقة الدفع|فودافون كاش|InstaPay|انستاباي|اشتراك/;
  for (const path of ['index', 'books', 'videos', 'free-library', 'about', 'contact', 'register', 'login', 'reset', 'courses']) {
    await go(visitor, path + '.html'); await visitor.waitForTimeout(400);
    const text = await visitor.locator('body').innerText(), hit = text.match(BAD);
    assert.equal(hit && `${path}: ${text.slice(Math.max(0, hit.index - 30), hit.index + 30)}`, null);
    assert.equal(await visitor.locator('a[href*="courses.html"], form[action*="pay"]').count(), 0, path);
  }
});
await step('تغيير كلمة المرور وبيانات الحساب', async () => {
  await student.fill('#set-name', 'طالب بعد التعديل'); await student.getByRole('button', { name: 'احفظ البيانات' }).click(); await toast(student, 'اتحفظت');
  await student.fill('#old-pass', PASS); await student.fill('#new-pass', PASS + 'x'); await student.getByRole('button', { name: 'غيّر كلمة المرور' }).click(); await toast(student, 'اتغيرت');
});
await step('تسجيل الخروج ثم الدخول تاني', async () => {
  await go(student, 'dashboard.html'); await student.locator('[data-logout]').first().click(); await student.waitForURL(/login\.html$/);
  await go(student, 'dashboard.html'); await student.waitForURL(/login\.html$/);
  await login(student, A, PASS + 'x'); await student.waitForURL(/dashboard\.html$/); await student.locator('[data-course="sales"]').waitFor();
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
  for (const path of ['index.html', 'register.html', 'login.html', 'reset.html', 'free-library.html', 'videos.html', 'books.html', `book.html?id=${bookId}`, `reader.html?id=${bookId}`, 'courses.html', 'contact.html', 'about.html', 'admin/login.html']) {
    await go(phone, path); await phone.waitForLoadState('networkidle').catch(() => {}); await new Promise((r) => setTimeout(r, 700)); await measure(phone, path);
  }
  await login(phone, A, PASS + 'x'); await phone.waitForURL(/dashboard\.html$/); await phone.locator('[data-course="sales"]').waitFor();
  await measure(phone, 'dashboard'); await phone.screenshot({ path: 'shots/dashboard-360.png', fullPage: true });
  await login(phone, 'owner@example.test', PASS, 'admin/login.html'); await phone.waitForURL(/admin\/index\.html$/);
  for (const path of ['index', 'registrations', 'accounts', 'students', 'courses', 'enrollments', 'content', 'books', 'audit', 'supervisors']) {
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
