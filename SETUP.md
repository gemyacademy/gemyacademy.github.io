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

## الاستعادة من نسخة احتياطية
- من لوحة المالك: "استرجاع من ملف".
- أو من Apps Script: `restoreMissing('<معرّف ملف GEMY_backup_...json>')`، وبتستعيد المفقود بس.
- حسابات الدخول (Authentication) مش داخلة في النسخ.

## الرجوع عن الإطلاق
خلي `window.GEMY_FIREBASE = null` في `js/firebase-config.js` فيرجع التسجيل للنظام القديم.
صفحات الدخول والإدارة هتقف، والبيانات تفضل محفوظة.

## إضافة الفيديوهات القصيرة
ضيف عنصر في `data/videos.js` (الشرح والأقسام مكتوبين أول الملف). الملف عام، فمتحطش فيه روابط الكورسات.
