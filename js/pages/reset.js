import { auth, fa, $, ready, errorText } from '../app.js';
if (ready()) $('reset').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const out = $('result');
  try {
    await fa.sendPasswordResetEmail(auth, $('email').value.trim());
  } catch (e) {
    if (e.code !== 'auth/user-not-found') { out.textContent = errorText(e); return; }
  }
  // رسالة محايدة: لا تكشف إن كان البريد مسجلًا
  out.textContent = 'لو البريد ده ليه حساب، هيوصلك رابط خلال دقائق. راجع البريد المزعج (Spam) كمان.';
});
