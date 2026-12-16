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
      // صفحة دخول الإدارة للمالك والمشرفين؛ صفحة الأعضاء للجميع وكل واحد بيتحول لمساحته
      const admin = role === 'owner';
      const ok = profile && profile.status === 'active' && (role === 'any' || profile.role === role || (admin && profile.role === 'supervisor'));
      if (!ok) {
        await fa.signOut(auth);
        $('error').textContent = admin && profile?.status === 'active' ? 'الصفحة دي للإدارة والمشرفين فقط' : 'الحساب مش مفعّل. كلم إدارة الأكاديمية.';
      } else {
        await fs.updateDoc(ref('users', user.uid), { lastLoginAt: fs.serverTimestamp() });
        location.href = profile.role === 'owner' ? (admin ? 'index.html' : 'admin/index.html')
          : profile.role === 'supervisor' ? (admin ? 'review.html' : 'admin/review.html') : target;
      }
    } catch (e) { $('error').textContent = errorText(e); }
    btn.disabled = false;
  });
}
if (/(^|\/)login\.html$/.test(location.pathname) && !location.pathname.includes('/admin/')) loginForm('any', 'dashboard.html');
