/* إعدادات Firebase للويب. هذه معرّفات عامة وليست أسرارًا، والحماية في firestore.rules.
   بعد إنشاء المشروع: استبدل null بكائن firebaseConfig كما يظهر في لوحة Firebase.
   طالما القيمة null يظل نظام التسجيل القديم يعمل كما هو. */
// المشروع التجريبي gemy-academy-test (فرع التطوير فقط). عند الإطلاق تُستبدل بإعدادات مشروع الإنتاج.
window.GEMY_FIREBASE = {
  apiKey: 'AIzaSyASkTYgQPqgZZRV9ULZJI4gOzxDdBRGNGs',
  authDomain: 'gemy-academy-test.firebaseapp.com',
  projectId: 'gemy-academy-test',
  appId: '1:724136946497:web:34b891fd95a572baf38fc0',
};
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]emu=1/.test(location.search)) sessionStorage.setItem('gemyEmu', '1');
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && sessionStorage.getItem('gemyEmu')) {
  window.GEMY_FIREBASE = { apiKey: 'demo-key', authDomain: 'demo-gemy.firebaseapp.com', projectId: 'demo-gemy', appId: 'demo', emulator: true };
}
