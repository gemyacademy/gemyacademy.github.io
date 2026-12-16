/* إعدادات Firebase للويب. هذه معرّفات عامة وليست أسرارًا، والحماية في firestore.rules.
   بعد إنشاء المشروع: استبدل null بكائن firebaseConfig كما يظهر في لوحة Firebase.
   طالما القيمة null يظل نظام التسجيل القديم يعمل كما هو. */
// المشروع التجريبي: لأي عنوان غير الموقع الرسمي (معاينات واختبارات).
var GEMY_TEST = {
  apiKey: 'AIzaSyASkTYgQPqgZZRV9ULZJI4gOzxDdBRGNGs',
  authDomain: 'gemy-academy-test.firebaseapp.com',
  projectId: 'gemy-academy-test',
  appId: '1:724136946497:web:34b891fd95a572baf38fc0',
};
// مشروع الإنتاج: يتملى بعد `node scripts/firebase-setup.mjs prod`. طالما null الموقع الرسمي يفضل على التسجيل القديم.
var GEMY_PROD = null;
window.GEMY_FIREBASE = location.hostname === 'gemyacademy.github.io' ? GEMY_PROD : GEMY_TEST;
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]emu=1/.test(location.search)) sessionStorage.setItem('gemyEmu', '1');
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && sessionStorage.getItem('gemyEmu')) {
  window.GEMY_FIREBASE = { apiKey: 'demo-key', authDomain: 'demo-gemy.firebaseapp.com', projectId: 'demo-gemy', appId: 'demo', emulator: true };
}
