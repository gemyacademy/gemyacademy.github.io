import { auth, fa, fs, $, ref, one, ready, errorText } from '../app.js';
export function loginForm(role, target) {
  if (!ready()) return;
  $('login').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = ev.target.querySelector('button');
    btn.disabled = true; $('error').textContent = '';
    try {
      const { user } = await fa.signInWithEmailAndPassword(auth, $('email').value.trim(), $('password').value);
      const profile = await one(ref('users', user.uid));
      const ok = profile && profile.status === 'active' && (role === 'any' || profile.role === role);
      if (!ok) {
        await fa.signOut(auth);
        $('error').textContent = role === 'owner' ? 'الصفحة دي للمالك فقط' : 'الحساب مش مفعّل. كلم إدارة الأكاديمية.';
      } else {
        await fs.updateDoc(ref('users', user.uid), { lastLoginAt: fs.serverTimestamp() });
        location.href = profile.role === 'owner' ? (role === 'owner' ? 'index.html' : 'admin/index.html') : target;
      }
    } catch (e) { $('error').textContent = errorText(e); }
    btn.disabled = false;
  });
}
if (/(^|\/)login\.html$/.test(location.pathname) && !location.pathname.includes('/admin/')) loginForm('any', 'dashboard.html');
