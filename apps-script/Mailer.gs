/**
 * GEMY Academy: الإيميلات والنسخ الاحتياطي.
 * مشروع Apps Script منفصل تمامًا عن سكربت التسجيل القديم.
 * الإعداد: Script property باسم PROJECT_ID ثم تشغيل install() مرة واحدة.
 */
var SITE = 'https://gemyacademy.github.io';
var RECEIPT_RESERVE = 30;   // رصيد محجوز لإيميلات القبول فلا يستهلكه نموذج التسجيل العام
var BATCH = 20;
var BACKUP_PATHS = ['users', 'registrations', 'courses', 'courseLinks', 'enrollments', 'payments',
  'progress', 'certificates', 'counters', 'auditLogs', 'mail', 'videos', 'library', 'books'];
// books: بيانات الكتب بس. ملفات PDF نفسها بتفضل مقسّمة في Firestore، ونسخها الأصلية على Google Drive.

/** يتأكد أن السكربت يقدر يقرأ قاعدة البيانات قبل تفعيل الإرسال. */
function check() {
  find_('mail', 'status', { stringValue: 'pending' }, 1);
  console.log('الاتصال بقاعدة البيانات سليم. رصيد الإيميل اليوم: ' + MailApp.getRemainingDailyQuota());
}

function install() {
  check();
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('processQueue').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('weeklyBackup').timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(3).create();
}

/**
 * تفعيل النسخ الاحتياطي الأسبوعي لوحده (من غير إرسال إيميلات).
 * بيقرأ قاعدة البيانات بس، ومابيكتبش فيها حاجة.
 */
function installBackupOnly() {
  check();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'weeklyBackup') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('weeklyBackup').timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(3).create();
  console.log('اتفعّل النسخ الاحتياطي الأسبوعي: كل جمعة الساعة 3 الفجر بتوقيت القاهرة. إرسال الإيميلات مش متفعّل.');
}

/** نسخة احتياطية دلوقتي + فحصها. انسخ السطر الأخير اللي بيبدأ بـ BACKUP_PROOF. */
function backupNow() {
  return verifyBackup(weeklyBackup());
}

/**
 * يفحص ملف نسخة احتياطية من غير ما يكتب أي حاجة في قاعدة البيانات:
 * الملف بيتقري ويتفك، وعدد السجلات في كل مجموعة بيتقارن بالموجود في القاعدة دلوقتي.
 * السطر اللي بيتطبع مافيهوش أي بيانات شخصية.
 */
function verifyBackup(fileId) {
  var docs = JSON.parse(DriveApp.getFileById(fileId).getBlob().getDataAsString());
  var bad = docs.filter(function (d) { return !d || typeof d.path !== 'string' || !d.fields || typeof d.fields !== 'object'; }).length;
  var count = function (list) {
    var c = {};
    list.forEach(function (path) { var k = path.split('/').length > 2 ? path.split('/')[0] + '/*/' + path.split('/')[2] : path.split('/')[0]; c[k] = (c[k] || 0) + 1; });
    return c;
  };
  var inFile = count(docs.map(function (d) { return d.path; }));
  var live = count(snapshot_().map(function (d) { return d.path; }));
  var names = Object.keys(inFile).concat(Object.keys(live)).filter(function (k, i, a) { return a.indexOf(k) === i; }).sort();
  var collections = {}, same = true;
  names.forEach(function (k) { collections[k] = [inFile[k] || 0, live[k] || 0]; if ((inFile[k] || 0) !== (live[k] || 0)) same = false; });
  var proof = { file: fileId, at: Utilities.formatDate(new Date(), 'Africa/Cairo', 'yyyy-MM-dd HH:mm'), docs: docs.length, broken: bad,
    matchesLiveNow: same, collections: collections };
  console.log('BACKUP_PROOF ' + JSON.stringify(proof));
  return proof;
}

/* ---------- Firestore REST ---------- */
function root_() {
  var id = PropertiesService.getScriptProperties().getProperty('PROJECT_ID');
  if (!id) throw new Error('PROJECT_ID غير مضبوط');
  return 'projects/' + id + '/databases/(default)/documents';
}
function api_(method, path, body) {
  var res = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/' + path, {
    method: method, contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
      'x-goog-user-project': PropertiesService.getScriptProperties().getProperty('PROJECT_ID') },
    payload: body ? JSON.stringify(body) : undefined
  });
  var code = res.getResponseCode();
  if (code >= 300) { var e = new Error('Firestore ' + code + ': ' + res.getContentText().slice(0, 300)); e.code = code; throw e; }
  return JSON.parse(res.getContentText() || '{}');
}
function val_(v) {
  if (!v) return '';
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(val_);
  if ('mapValue' in v) return plain_(v.mapValue.fields);
  return '';
}
function plain_(fields) {
  var o = {};
  Object.keys(fields || {}).forEach(function (k) { o[k] = val_(fields[k]); });
  return o;
}
function find_(collection, field, value, limit) {
  return api_('post', root_() + ':runQuery', { structuredQuery: {
    from: [{ collectionId: collection }],
    where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: value } },
    limit: limit } }).filter(function (r) { return r.document; }).map(function (r) { return r.document; });
}
function encodeName_(name) { return name.split('/').map(encodeURIComponent).join('/'); }
function set_(name, field, value) {
  var fields = {}; fields[field] = value;
  return api_('patch', encodeName_(name) + '?updateMask.fieldPaths=' + field + '&currentDocument.exists=true', { fields: fields });
}

/* ---------- الإيميلات ---------- */
function clean_(s, max) {  // نص يأتي من الزوار: بلا روابط ولا أسطر جديدة
  return String(s || '').replace(/(https?:\/\/|www\.)\S*/gi, '').replace(/[\r\n<>]+/g, ' ').trim().slice(0, max || 100);
}
function compose_(type, d) {
  var name = clean_(d.name, 60), course = clean_(d.course, 80), reason = clean_(d.reason, 500);
  var hi = 'أهلاً ' + name + '،\n\n', bye = '\n\nGEMY Academy';
  if (type === 'received') return { subject: 'استلمنا طلبك', body: hi + 'استلمنا طلب تسجيلك' + (course ? ' في: ' + course : '') + '. هنراجعه ونبلغك بالنتيجة.' + bye };
  if (type === 'approved') return { subject: 'تم قبول طلبك', body: hi + 'تم قبول طلبك' + (course ? ' في: ' + course : '') +
    (d.studentNumber ? '\nرقم الطالب: ' + clean_(d.studentNumber, 30) : '') +
    '\n\nلو دي أول مرة، هيوصلك إيميل تاني لتعيين كلمة المرور.\nالدخول: ' + SITE + '/login.html' + bye };
  if (type === 'rejected') return { subject: 'بخصوص طلب التسجيل', body: hi + 'لم يتم قبول طلبك' + (course ? ' في: ' + course : '') + '.' + (reason ? '\nالسبب: ' + reason : '') + bye };
  if (type === 'needs_info') return { subject: 'طلبك محتاج بيانات إضافية', body: hi + 'محتاجين بيانات إضافية لاستكمال طلبك' + (course ? ' في: ' + course : '') + '.' + (reason ? '\n' + reason : '') + bye };
  return null;
}
/** عناوين التجارب المحجوزة: مايتبعتلهاش إيميل عشان مانستهلكش الرصيد ولا يرجع لنا Bounce. */
function testAddress_(to) { return /@example\.(test|com|org|net)$|\.invalid$/i.test(String(to || '')); }
function send_(to, msg) { MailApp.sendEmail({ to: to, subject: msg.subject + ' | GEMY Academy', body: msg.body, name: 'GEMY Academy' }); }

function processQueue() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    // 1) قرارات الإدارة أولًا
    find_('mail', 'status', { stringValue: 'pending' }, BATCH).forEach(function (doc) {
      if (MailApp.getRemainingDailyQuota() < 1) return;
      var m = plain_(doc.fields), msg = compose_(m.type, m.data || {});
      if (testAddress_(m.to)) { set_(doc.name, 'status', { stringValue: 'skipped' }); return; }
      set_(doc.name, 'status', { stringValue: msg ? 'sending' : 'failed' });  // نحجزه قبل الإرسال فلا يتكرر
      if (!msg) return;
      try { send_(m.to, msg); set_(doc.name, 'status', { stringValue: 'sent' }); }
      catch (e) { console.error(e.message); set_(doc.name, 'status', { stringValue: 'failed' }); }
    });
    // 2) تأكيدات استلام الطلبات من الرصيد الزائد فقط
    find_('registrations', 'notified', { booleanValue: false }, BATCH).forEach(function (doc) {
      if (MailApp.getRemainingDailyQuota() <= RECEIPT_RESERVE) return;
      var r = plain_(doc.fields);
      set_(doc.name, 'notified', { booleanValue: true });
      if (testAddress_(r.email)) return;
      try { send_(r.email, compose_('received', { name: r.fullName, course: r.courseName })); }
      catch (e) { console.error(e.message); }
    });
  } finally { lock.releaseLock(); }
}

/* ---------- النسخ الاحتياطي والاستعادة ---------- */
function list_(path) {
  var out = [], token = '';
  do {
    var page = api_('get', root_() + '/' + encodeName_(path) + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    out = out.concat(page.documents || []);
    token = page.nextPageToken || '';
  } while (token);
  return out;
}
function snapshot_() {
  var docs = [];
  BACKUP_PATHS.forEach(function (p) { docs = docs.concat(list_(p)); });
  list_('courses').forEach(function (c) { docs = docs.concat(list_('courses/' + c.name.split('/').pop() + '/lessons')); });
  return docs.map(function (d) { return { path: d.name.split('/documents/')[1], fields: d.fields || {} }; });
}
function safeCell_(v) {  // يمنع تنفيذ أي قيمة كمعادلة داخل الشيت
  if (v !== null && typeof v === 'object') v = JSON.stringify(v);
  return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v;
}
function weeklyBackup() {
  var docs = snapshot_();
  var stamp = Utilities.formatDate(new Date(), 'Africa/Cairo', 'yyyy-MM-dd_HHmm');
  // ملف JSON للاستعادة (خاص بحسابك على Drive)
  var file = DriveApp.createFile('GEMY_backup_' + stamp + '.json', JSON.stringify(docs), 'application/json');
  // وشيت للقراءة
  var ss = SpreadsheetApp.create('GEMY_archive_' + stamp);
  ['users', 'registrations', 'enrollments', 'payments'].forEach(function (name) {
    var rows = docs.filter(function (d) { return d.path.split('/')[0] === name; }).map(function (d) {
      var o = plain_(d.fields); o._id = d.path.split('/')[1]; return o; });
    var head = [];
    rows.forEach(function (r) { Object.keys(r).forEach(function (k) { if (head.indexOf(k) < 0) head.push(k); }); });
    var sheet = ss.insertSheet(name);
    if (!head.length) return;
    var values = [head].concat(rows.map(function (r) { return head.map(function (k) { return safeCell_(k in r ? r[k] : ''); }); }));
    sheet.getRange(1, 1, values.length, head.length).setValues(values);
  });
  return file.getId();
}
/** يستعيد المفقود فقط، ولا يكتب فوق أي سجل موجود. */
function restoreMissing(fileId) {
  var docs = JSON.parse(DriveApp.getFileById(fileId).getBlob().getDataAsString());
  var result = { restored: 0, skipped: 0 };
  docs.forEach(function (d) {
    try {
      api_('patch', encodeName_(root_() + '/' + d.path) + '?currentDocument.exists=false', { fields: d.fields });
      result.restored++;
    } catch (e) {
      if (e.code !== 409 && !/ALREADY_EXISTS|FAILED_PRECONDITION/.test(e.message)) throw e;
      result.skipped++;
    }
  });
  console.log(JSON.stringify(result));
  return result;
}
