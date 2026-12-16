# إعداد GEMY Academy (مجاني بالكامل، من غير بطاقة دفع)

اعمل الخطوات أولًا على مشروع تجريبي `gemy-academy-test`، وبعد نجاح الاختبار كررها لمشروع الإنتاج.

## 1. Firebase
1. من console.firebase.google.com أنشئ مشروعًا. Google Analytics مقفول، وخطة Spark.
2. Authentication > Sign-in method: فعّل Email/Password فقط.
3. Authentication > Settings > Authorized domains: أضف `gemyacademy.github.io`.
4. Firestore Database: إنشاء بوضع Production في منطقة أوروبية (لا يمكن تغيير المنطقة لاحقًا).
5. Firestore > Rules: الصق محتوى `firestore.rules` ثم Publish.
6. Project settings > Your apps > Web: انسخ `firebaseConfig` وضعه في `js/firebase-config.js` بدل `null`.
   هذه معرّفات عامة وليست أسرارًا. **مشروع الإنتاج فقط** هو الذي يدخل فرع `main`.

## 2. حساب المالك (مرة واحدة، من لوحة Firebase فقط)
1. Authentication > Users > Add user: بريدك وكلمة مرور قوية.
2. انسخ الـ UID.
3. Firestore: أنشئ `users/{UID}` بالحقول النصية: `name`، `email` (بحروف صغيرة)، `role` = `owner`، `status` = `active`.
4. ادخل من `admin/login.html` ثم أضف الكورسات الأساسية من صفحة الكورسات.

## 3. الإيميلات والنسخ الاحتياطي (مشروع Apps Script جديد)
لا تعدّل سكربت التسجيل القديم.
1. من script.google.com أنشئ مشروعًا جديدًا بنفس حساب Google المالك لمشروع Firebase.
2. Project Settings: فعّل Show `appsscript.json`.
3. الصق `apps-script/Mailer.gs` و `apps-script/appsscript.json`.
4. Script properties: أضف `PROJECT_ID` = معرّف مشروع Firebase.
5. شغّل `install` مرة واحدة ووافق على الصلاحيات.

الحدود المجانية: حوالي 100 مستلم يوميًا لـ Apps Script، و150 رسالة استعادة كلمة مرور يوميًا في Firebase Spark.

## 4. الاستعادة
من محرر Apps Script نفّذ `restoreMissing('<معرّف ملف GEMY_backup_...json>')` من دالة مؤقتة.
تستعيد السجلات المفقودة فقط ولا تكتب فوق الموجود. حسابات Authentication لا تدخل في هذه النسخة.

## 5. الرجوع عن الإطلاق
اجعل `window.GEMY_FIREBASE = null` في `js/firebase-config.js` فيعود التسجيل للنظام القديم.
صفحات الدخول والإدارة تتوقف. طلبات Firestore تبقى محفوظة.
