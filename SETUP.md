# إعداد GEMY Academy وإطلاقه

مجاني بالكامل. **لو أي شاشة طلبت بطاقة دفع أو Upgrade، اقفلها ومتكملش.**
المطلوب: كمبيوتر وحساب Google اللي هيملك المشروع. إيميل الحساب ده هو إيميل دخول المالك.

## الخطوة 1: المشروع التجريبي (أمر واحد)
1. افتح https://shell.cloud.google.com ووافق لو طلب التفويض.
2. الصق واضغط Enter:

```
git clone -b phase-2-to-7-app https://github.com/gemyacademy/gemyacademy.github.io gemy && cd gemy && node scripts/firebase-setup.mjs test
```

3. السكربت ممكن يقف مرتين ويقولك تعمل ضغطة في لوحة Firebase (إضافة Firebase للمشروع، وتفعيل Email/Password). اعمل اللي مكتوب وارجع اضغط Enter.
4. في الآخر ابعت لـ Claude آخر سطر (بيبدأ بـ `{"env"`). مفيهوش أسرار.

السكربت بيعمل: المشروع، وقاعدة البيانات في أوروبا، وقواعد الأمان، والدخول بالإيميل، وحساب المالك (كلمة المرور إنت اللي بتعينها من الإيميل)، وفحص أمان حي بيانات وهمية بيمسحها.

**لازم النتيجة تكون 0 فشل.** لو فيه فشل، متكملش.

لو المشروع معمول بالفعل من لوحة Firebase، حط معرّفه قبل الأمر عشان السكربت يستخدمه ومايعملش مشروع جديد:
`GEMY_PROJECT=gemy-academy-test node scripts/firebase-setup.mjs test`

## الخطوة 2: تجربة المشروع التجريبي
في نفس نافذة Cloud Shell: `python3 -m http.server 8080` وافتح رابط المعاينة اللي السكربت طبعه.
ادخل من `admin/login.html`، وأضف الكورسات الأساسية، وسجّل طلبًا تجريبيًا، واقبله.

### فحص رحلة القبول على Firebase الحقيقي
بعد ما تقبل طلب تجريبي (إيميله بينتهي بـ `@example.test`) من لوحة الإدارة، شغّل في Cloud Shell:
```
cd ~/gemy && git pull && GEMY_PROJECT=gemy-academy-test node scripts/live-check.mjs
```
بيتأكد إن القبول عمل الحساب والاشتراك وإيميل القبول، وبيدخل كطالب بكلمة مرور عشوائية مؤقتة محدش بيشوفها، ويتأكد إنه بيوصل لكورسه بس. في الآخر بيمسح بيانات التجربة الخاصة بعناوين `@example.test` بس، ولو عايز تحتفظ بيها حط `KEEP=1` قبل الأمر.

## الخطوة 3: المشروع الحقيقي
```
cd ~/gemy && git checkout js/firebase-config.js && git pull && node scripts/firebase-setup.mjs prod
```
ابعت السطر الأخير لـ Claude. هو بيحط الإعدادات في `GEMY_PROD` داخل `js/firebase-config.js` (الموقع الرسمي بس هو اللي بيستخدمها)، وينشر، ويتحقق من الموقع.

## الخطوة 4: الإيميلات والنسخ الاحتياطي (للمشروع الحقيقي)
مشروع Apps Script **جديد**. سكربت التسجيل القديم ميتلمسش.
1. افتح https://script.google.com ثم New project.
2. من Project Settings فعّل "Show appsscript.json".
3. انسخ محتوى `apps-script/Mailer.gs` و`apps-script/appsscript.json` من GitHub والصقهم.
4. من Script properties أضف `PROJECT_ID` بقيمة معرّف المشروع اللي ظهر في الخطوة 3.
5. شغّل `check` ووافق على الصلاحيات، وبعد ما تنجح شغّل `install`.

لو `check` طلعت خطأ 403، ابعت نص الخطأ لـ Claude.
الحدود المجانية: حوالي 100 مستلم يوميًا من Apps Script، و150 رسالة استعادة كلمة مرور يوميًا من Firebase.

## النسخ الاحتياطي الأسبوعي لوحده (سكربت منفصل من غير إيميلات)
الكود في مجلد `apps-script-backup` (Backup.gs وappsscript.json). مشروع Apps Script جديد ومنفصل عن الإيميلات:
مافيهوش أي إرسال إيميل، وبيقرا Firestore بس، وبيكتب ملف JSON في فولدر «GEMY Backups» على Drive بصلاحية drive.file.
1. مشروع جديد على https://script.google.com، وفعّل عرض appsscript.json من Project Settings.
2. الصق Backup.gs وappsscript.json كما هم. معرّف مشروع الإنتاج مكتوب في الكود، ومش محتاج Script properties.
3. شغّل `installBackupOnly` (Trigger كل جمعة 3 الفجر)، وبعدها `backupNow` وانسخ سطر `BACKUP_PROOF` (أعداد بس، مفيهوش بيانات شخصية).

## تجربة مكتبة الكتب على gemy-academy-test (قبل أي نشر)
من Cloud Shell بحساب المالك. بيحدّث قواعد المشروع التجريبي بس، وبيعمل بيانات وكتاب وهميين ويمسحهم، ومابيلمسش الإنتاج:
```
git clone -b phase-8-books-library https://github.com/gemyacademy/gemyacademy.github.io gemy-books && cd gemy-books && GEMY_PROJECT=gemy-academy-test node scripts/firebase-setup.mjs test
```
النتيجة المطلوبة 31 نجح و0 فشل. بعدها `python3 -m http.server 8080`، وسجّل طلب مجاني بإيميل `test-books@example.test`، ووافق عليه من لوحة الإدارة، وأضف كتاب تجريبي من ملف `tests/fixtures/arabic-sample.pdf`، وبعدها `GEMY_PROJECT=gemy-academy-test node scripts/live-check.mjs`.

## تجربة استرجاع آمنة على المحاكي
`npx firebase emulators:exec --config ../firebase.json --only firestore --project demo-gemy "node ../scripts/restore-drill.mjs <ملف النسخة>"` من داخل مجلد tests.
بترجّع الملف على قاعدة محلية فاضية وتقارن كل سجل، وتتأكد إن الاسترجاع مابيكتبش فوق الأحدث، وبعدين تفضّي المحاكي. مابتلمسش الإنتاج.

## الاستعادة من نسخة احتياطية
- من لوحة المالك: "استرجاع من ملف".
- أو من Apps Script: `restoreMissing('<معرّف ملف GEMY_backup_...json>')`، وبتستعيد المفقود بس.
- حسابات الدخول (Authentication) مش داخلة في النسخ.

## الرجوع عن الإطلاق
خلي `window.GEMY_FIREBASE = null` في `js/firebase-config.js` فيرجع التسجيل للنظام القديم.
صفحات الدخول والإدارة هتقف، والبيانات تفضل محفوظة.

## إضافة الفيديوهات القصيرة
ضيف عنصر في `data/videos.js` (الشرح والأقسام مكتوبين أول الملف). الملف عام، فمتحطش فيه روابط الكورسات.
