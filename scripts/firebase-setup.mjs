// إعداد Firebase من Google Cloud Shell:  node scripts/firebase-setup.mjs test   أو   prod
// يمكن إعادة تشغيله بأمان. لا يربط أي حساب دفع ولا يطبع أي سر.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { verify } from './verify.mjs';

const env = process.argv[2];
if (!['test', 'prod'].includes(env)) { console.error('اكتب: node scripts/firebase-setup.mjs test  أو  prod'); process.exit(1); }
const NAME = env === 'test' ? 'GEMY Academy Test' : 'GEMY Academy';
const gcloud = (...args) => execFileSync('gcloud', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const step = (t) => console.log('\n▶ ' + t);
const rl = createInterface({ input: process.stdin, output: process.stdout });
const pause = (t) => rl.question(t + '\nبعد ما تخلص اضغط Enter... ');

step('الحساب');
const account = gcloud('config', 'get-value', 'account');
console.log('حساب المالك: ' + account);

step('المشروع');
// GEMY_PROJECT=<معرّف> يستخدم مشروعًا موجودًا بالفعل بدل البحث بالاسم أو إنشاء مشروع جديد
let projectId = process.env.GEMY_PROJECT
  || gcloud('projects', 'list', `--filter=name="${NAME}" AND lifecycleState=ACTIVE`, '--format=value(projectId)').split('\n')[0];
if (process.env.GEMY_PROJECT) gcloud('projects', 'describe', projectId, '--format=value(projectId)');  // يقف لو المعرّف غلط
if (!projectId) {
  projectId = `gemy-academy-${env}-${randomBytes(2).toString('hex')}`;
  gcloud('projects', 'create', projectId, `--name=${NAME}`);
}
console.log(projectId);
gcloud('services', 'enable', 'firebase.googleapis.com', 'firestore.googleapis.com', 'firebaserules.googleapis.com',
  'identitytoolkit.googleapis.com', `--project=${projectId}`);

const headers = () => ({ Authorization: 'Bearer ' + gcloud('auth', 'print-access-token'), 'x-goog-user-project': projectId });
async function api(method, url, body, allow = []) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers() }, body: body && JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok && !allow.includes(r.status)) throw new Error(`${method} ${url}\n${r.status} ${data.error?.message || ''}`);
  return { status: r.status, data };
}
async function wait(name) {
  for (let i = 0; i < 60; i++) {
    const { data } = await api('GET', `https://firebase.googleapis.com/v1beta1/${name}`);
    if (data.done) { if (data.error) throw new Error(data.error.message); return data.response; }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error('العملية اتأخرت، شغّل الأمر تاني');
}
const FB = `https://firebase.googleapis.com/v1beta1/projects/${projectId}`;

step('إضافة Firebase');
while ((await api('GET', FB, null, [403, 404])).status !== 200) {
  const r = await api('POST', FB + ':addFirebase', {}, [403, 409]);
  if (r.status === 200) { await wait(r.data.name); break; }
  await pause(`افتح https://console.firebase.google.com ثم Add project > Add Firebase to Google Cloud project > ${projectId}\nوافق على الشروط، خليك على خطة Spark، واقفل Analytics.`);
}

step('قاعدة البيانات');
if (!gcloud('firestore', 'databases', 'list', `--project=${projectId}`, '--format=value(name)'))
  gcloud('firestore', 'databases', 'create', '--location=eur3', '--type=firestore-native', `--project=${projectId}`);

step('قواعد الأمان');
const content = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const RULES = `https://firebaserules.googleapis.com/v1/projects/${projectId}`;
const { data: ruleset } = await api('POST', RULES + '/rulesets', { source: { files: [{ name: 'firestore.rules', content }] } });
const release = { name: `projects/${projectId}/releases/cloud.firestore`, rulesetName: ruleset.name };
if ((await api('PATCH', `${RULES}/releases/cloud.firestore`, { release }, [404])).status === 404) await api('POST', RULES + '/releases', release);

step('تسجيل الدخول');
const AUTH = `https://identitytoolkit.googleapis.com/admin/v2/projects/${projectId}/config`;
let auth;
while ((auth = await api('GET', AUTH, null, [403, 404])).status !== 200)
  await pause(`افتح https://console.firebase.google.com/project/${projectId}/authentication\nاضغط Get started ثم فعّل Email/Password.`);
const domains = new Set([...(auth.data.authorizedDomains || []), 'gemyacademy.github.io']);
const previewHost = env === 'test' && process.env.WEB_HOST ? '8080-' + process.env.WEB_HOST : '';
if (previewHost) domains.add(previewHost);
await api('PATCH', AUTH + '?updateMask=signIn.email,authorizedDomains',
  { signIn: { email: { enabled: true, passwordRequired: true } }, authorizedDomains: [...domains] });

step('تطبيق الويب');
let app = (await api('GET', FB + '/webApps')).data.apps?.[0];
if (!app) app = await wait((await api('POST', FB + '/webApps', { displayName: NAME })).data.name);
const cfg = (await api('GET', `${FB}/webApps/${app.appId}/config`)).data;
const config = { apiKey: cfg.apiKey, authDomain: cfg.authDomain, projectId: cfg.projectId, appId: cfg.appId };

step('حساب المالك');
const IDT = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}`;
let uid = (await api('POST', IDT + '/accounts:lookup', { email: [account] })).data.users?.[0]?.localId;
const isNew = !uid;
if (isNew) uid = (await api('POST', IDT + '/accounts', { email: account, password: 'A1!' + randomBytes(24).toString('hex') })).data.localId;
const s = (v) => ({ stringValue: v });
await api('PATCH', `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${uid}`,
  { fields: { name: s('المالك'), email: s(account.toLowerCase()), phone: s(''), role: s('owner'), status: s('active') } });
if (isNew) {
  await api('POST', IDT + '/accounts:sendOobCode', { requestType: 'PASSWORD_RESET', email: account });
  console.log('اتبعت لك إيميل تعيين كلمة المرور.');
}

let result;
if (env === 'test') {
  step('فحص الأمان على الخدمة الحقيقية');
  await new Promise((r) => setTimeout(r, 20000)); // انتظار سريان القواعد
  result = await verify({ projectId, apiKey: config.apiKey, adminHeaders: headers() });
  writeFileSync(new URL('../js/firebase-config.js', import.meta.url),
    `/* نسخة معاينة محلية للمشروع التجريبي: لا ترفعها */\nwindow.GEMY_FIREBASE = ${JSON.stringify(config)};\n`);
}

step('ابعت السطور دي لـ Claude (مفيهاش أسرار)');
console.log(JSON.stringify({ env, config, verify: result && { passed: result.passed, failed: result.failed } }));
if (previewHost) console.log(`\nللمعاينة قبل الإطلاق:  python3 -m http.server 8080  ثم افتح https://${previewHost}/login.html`);
rl.close();
process.exit(result?.failed.length ? 1 : 0);
