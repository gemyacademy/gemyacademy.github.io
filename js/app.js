import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
import * as fa from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import * as fs from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';
export { fa, fs };

const config = window.GEMY_FIREBASE;
export let auth, db;

function connect(app) {
  const a = fa.getAuth(app);
  if (config.emulator) fa.connectAuthEmulator(a, 'http://127.0.0.1:9099', { disableWarnings: true });
  return a;
}
if (config) {
  const app = initializeApp(config);
  auth = connect(app);
  auth.languageCode = 'ar';
  db = fs.getFirestore(app);
  if (config.emulator) fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

// تطبيق ثانوي لإنشاء حساب طالب بدون تسجيل خروج المالك
let second;
export function secondaryAuth() {
  if (!second) {
    second = connect(initializeApp(config, 'secondary'));
    second.languageCode = 'ar';
  }
  return second;
}

/* أدوات واجهة: كل النصوص تُضاف كنص وليس HTML */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
export const $ = (id) => document.getElementById(id);
export const table = (heads, rows, empty = 'لا توجد بيانات') => rows.length
  ? h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => h('td', { 'data-label': heads[i] }, c ?? '')))))))
  : h('p', { class: 'muted' }, empty);
export const date = (v) => v && v.toDate ? v.toDate().toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
export const safeUrl = (u) => /^https:\/\//i.test(u || '') ? u : null;
export const link = (u, label) => safeUrl(u) ? h('a', { class: 'btn outline', href: u, target: '_blank', rel: 'noopener' }, label) : null;

export function notify(text, bad) {
  let box = $('toast');
  if (!box) { box = h('div', { id: 'toast', role: 'status' }); document.body.append(box); }
  box.textContent = text;
  box.className = bad ? 'bad' : '';
  box.hidden = false;
  clearTimeout(box.timer);
  box.timer = setTimeout(() => { box.hidden = true; }, 8000);
}
export function errorText(e) {
  const code = e?.code || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)) return 'البريد أو كلمة المرور غير صحيحة';
  if (/too-many-requests/.test(code)) return 'محاولات كثيرة، حاول بعد شوية';
  if (/permission-denied/.test(code)) return 'مفيش صلاحية لتنفيذ العملية دي';
  if (/network|unavailable/.test(code)) return 'مشكلة في الاتصال، حاول تاني';
  if (/weak-password/.test(code)) return 'كلمة المرور ضعيفة (8 حروف على الأقل)';
  return e?.message || 'حصل خطأ غير متوقع';
}
/* زر ينفذ عملية واحدة في المرة ويعرض الخطأ */
export function button(label, fn, cls = '') {
  const b = h('button', { type: 'button', class: 'btn ' + cls }, label);
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await fn(); } catch (e) { console.error(e); notify(errorText(e), true); }
    b.disabled = false;
  });
  return b;
}

export const ref = (...p) => fs.doc(db, ...p);
export const col = (...p) => fs.collection(db, ...p);
export const all = async (q) => (await fs.getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
export const one = async (r) => { const d = await fs.getDoc(r); return d.exists() ? { id: d.id, ...d.data() } : null; };

export function ready() {
  if (config) return true;
  document.querySelector('main').replaceChildren(h('section', { class: 'card' }, h('h2', {}, 'النظام لسه تحت التجهيز'),
    h('p', {}, 'خدمة حسابات الأعضاء هتتفعل قريبًا. للاستفسار كلمنا على واتساب.')));
  return false;
}

/* يعيد المستخدم وملفه، أو يحوله لصفحة الدخول */
export function session(role, loginPage) {
  return new Promise((resolve) => {
    if (!ready()) return;
    const stop = fa.onAuthStateChanged(auth, async (user) => {
      stop();
      let profile = null;
      try { if (user) profile = await one(ref('users', user.uid)); } catch (e) { console.error(e); }
      const allowed = profile && profile.status === 'active' && (role === 'any' || profile.role === role);
      if (!allowed) { if (user) await fa.signOut(auth); location.replace(loginPage); return; }
      document.querySelectorAll('[data-logout]').forEach((b) => b.addEventListener('click', async () => {
        await fa.signOut(auth); location.replace(loginPage);
      }));
      document.body.classList.add('signed-in');
      resolve({ user, profile });
    });
  });
}

export const audit = (action, target, details = '') =>
  fs.addDoc(col('auditLogs'), { actorUid: auth.currentUser.uid, actorEmail: auth.currentUser.email, action, target, details, at: fs.serverTimestamp() });
