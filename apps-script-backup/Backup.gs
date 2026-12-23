/**
 * GEMY Academy — نسخ احتياطي أسبوعي لقاعدة بيانات الإنتاج.
 *
 * مشروع Apps Script لوحده، منفصل تمامًا عن الإيميلات (Mailer.gs):
 * - مافيهوش أي كود إرسال إيميل، والـ manifest مافيهوش صلاحية إرسال إيميل.
 * - بيقرا من Firestore بطلبات GET بس، ومفيش فيه أي طلب كتابة أو مسح على قاعدة البيانات.
 * - بيكتب على Drive في فولدر واحد اسمه «GEMY Backups» بيعمله هو، وبصلاحية drive.file
 *   (يعني يقدر يشوف ويعدّل الملفات اللي هو عملها بس، مش باقي ملفات Drive بتاعك).
 * - مافيهوش استرجاع. الاسترجاع بيتجرب الأول على المحاكي المحلي بـ scripts/restore-drill.mjs.
 *
 * الدوال اللي بتتشغل يدويًا:
 *   installBackupOnly()  يعمل Trigger أسبوعي واحد لـ weeklyBackup (كل جمعة 3 الفجر بتوقيت القاهرة).
 *   backupNow()          نسخة دلوقتي + فحصها، ويطبع سطر BACKUP_PROOF.
 *   verifyBackup(id)     يفحص ملف نسخة موجود ويطبع BACKUP_PROOF.
 *   listTriggers()       يطبع الـ Triggers الموجودة في المشروع ده.
 */
var PROJECT_ID = 'gemy-academy-prod-9944';   // مشروع الإنتاج. ثابت في الكود عن قصد.
var DATABASE = 'projects/' + PROJECT_ID + '/databases/(default)';
var ROOT = DATABASE + '/documents';
var FIRESTORE = 'https://firestore.googleapis.com/v1/';
var DRIVE = 'https://www.googleapis.com/drive/v3';
var UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
var FOLDER_NAME = 'GEMY Backups';
var COLLECTIONS = ['users', 'registrations', 'courses', 'courseLinks', 'enrollments', 'payments', 'progress',
  'certificates', 'counters', 'auditLogs', 'mail', 'videos', 'library', 'books'];
// مجموعات فرعية. أجزاء ملفات PDF (books/*/files/*/chunks) مش داخلة: نسخها الأصلية على Google Drive.
var SUBCOLLECTIONS = { courses: ['lessons'], books: ['files'] };

/* ---------- طلبات القراءة ---------- */
// Firestore بيتحسب على مشروع الإنتاج (x-goog-user-project)، وDrive على حسابك من غير الهيدر ده
function headers_() { return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT_ID }; }
function driveHeaders_() { return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }; }
function get_(url, drive) {
  var res = UrlFetchApp.fetch(url, { method: 'get', headers: drive ? driveHeaders_() : headers_(), muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) throw new Error('GET ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  return res.getContentText();
}
function encode_(path) { return path.split('/').map(encodeURIComponent).join('/'); }

/** بيانات قاعدة الإنتاج نفسها من Google (المعرّف والمكان وتاريخ الإنشاء): دليل إن القراءة من المشروع الصح. */
function database_() {
  var db = JSON.parse(get_(FIRESTORE + encode_(DATABASE)) || '{}');
  if (db.name !== DATABASE) throw new Error('القاعدة اللي ردت مش قاعدة ' + PROJECT_ID);
  return { name: db.name, uid: db.uid || '', locationId: db.locationId || '', createTime: db.createTime || '' };
}

/** كل سجلات مجموعة، صفحة صفحة لحد آخر صفحة. أي سجل مش من مشروع الإنتاج بيوقف النسخة. */
function listAll_(path, showMissing) {
  var out = [], token = '';
  do {
    var page = JSON.parse(get_(FIRESTORE + encode_(ROOT + '/' + path) + '?pageSize=300' + (showMissing ? '&showMissing=true' : '') +
      (token ? '&pageToken=' + encodeURIComponent(token) : '')) || '{}');
    (page.documents || []).forEach(function (d) {
      if (d.name.indexOf(ROOT + '/') !== 0) throw new Error('سجل من خارج مشروع الإنتاج؛ النسخة وقفت');
      out.push({ path: d.name.slice(ROOT.length + 1), fields: d.fields || {}, updateTime: d.updateTime || '', exists: Boolean(d.createTime) });
    });
    token = page.nextPageToken || '';
  } while (token);
  return out;
}

function snapshot_() {
  var docs = [];
  COLLECTIONS.forEach(function (c) {
    var subs = SUBCOLLECTIONS[c] || [];
    // showMissing بيجيب كمان السجلات اللي ليها مجموعات فرعية بس، عشان مايفوتناش دروس أو ملفات
    var list = listAll_(c, subs.length > 0);
    list.forEach(function (d) { if (d.exists) docs.push({ path: d.path, fields: d.fields, updateTime: d.updateTime }); });
    subs.forEach(function (sub) {
      list.forEach(function (p) {
        listAll_(p.path + '/' + sub, false).forEach(function (d) { docs.push({ path: d.path, fields: d.fields, updateTime: d.updateTime }); });
      });
    });
  });
  return docs;
}

function group_(path) { var p = path.split('/'); return p.length > 2 ? p[0] + '/*/' + p[2] : p[0]; }
function counts_(docs) {
  var c = {};
  docs.forEach(function (d) { var k = group_(d.path); c[k] = (c[k] || 0) + 1; });
  return c;
}
function sha_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ((b + 256) % 256).toString(16); }).map(function (h) { return h.length < 2 ? '0' + h : h; }).join('');
}

/* ---------- Drive (drive.file: الملفات اللي السكربت عملها بس) ---------- */
function driveJson_(method, url, body) {
  var res = UrlFetchApp.fetch(url, { method: method, headers: driveHeaders_(), contentType: 'application/json',
    payload: body ? JSON.stringify(body) : undefined, muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) throw new Error('Drive ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText() || '{}');
}
function folderId_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('FOLDER_ID');
  if (id) {
    try { if (!driveJson_('get', DRIVE + '/files/' + id + '?fields=id,trashed').trashed) return id; } catch (e) { /* الفولدر اتمسح: نعمل واحد جديد */ }
  }
  id = driveJson_('post', DRIVE + '/files?fields=id', { name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }).id;
  props.setProperty('FOLDER_ID', id);
  return id;
}
function upload_(name, folder, text) {
  var boundary = 'gemy_backup_' + new Date().getTime();
  var meta = { name: name, parents: [folder], mimeType: 'application/json', description: 'GEMY Academy backup of ' + PROJECT_ID };
  var body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
    '\r\n--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + text + '\r\n--' + boundary + '--';
  var res = UrlFetchApp.fetch(UPLOAD + '/files?uploadType=multipart&fields=id', { method: 'post', headers: driveHeaders_(),
    contentType: 'multipart/related; boundary=' + boundary, payload: Utilities.newBlob(body).getBytes(), muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) throw new Error('Upload ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText()).id;
}

/* ---------- النسخة والفحص ---------- */
function weeklyBackup() {
  var started = new Date();
  var database = database_();
  var docs = snapshot_();
  var text = JSON.stringify({ format: 'gemy-backup', version: 2, project: PROJECT_ID, database: database,
    createdAt: started.toISOString(), counts: counts_(docs), total: docs.length, docs: docs });
  var name = 'GEMY_backup_' + PROJECT_ID + '_' + Utilities.formatDate(started, 'Africa/Cairo', 'yyyy-MM-dd_HHmm') + '.json';
  var id = upload_(name, folderId_(), text);
  return verifyBackup(id, sha_(text));
}

/** بيقرا الملف من Drive ويتأكد إنه سليم وكامل ومن مشروع الإنتاج وخاص بيك. مابيكتبش حاجة. */
function verifyBackup(fileId, expectedSha) {
  var meta = driveJson_('get', DRIVE + '/files/' + fileId + '?fields=id,name,size,shared,parents,owners(emailAddress),trashed');
  var text = get_(DRIVE + '/files/' + fileId + '?alt=media', true);
  var data = JSON.parse(text);
  var docs = data.docs || [];
  var inFile = counts_(docs);
  var live = counts_(snapshot_());
  var names = Object.keys(inFile).concat(Object.keys(live)).filter(function (k, i, a) { return a.indexOf(k) === i; }).sort();
  var collections = {}, differences = 0;
  names.forEach(function (k) { collections[k] = [inFile[k] || 0, live[k] || 0]; if ((inFile[k] || 0) !== (live[k] || 0)) differences++; });
  var checks = {
    format: data.format === 'gemy-backup' && data.version === 2,
    project: data.project === PROJECT_ID && data.database && data.database.name === DATABASE
      && docs.every(function (d) { return typeof d.path === 'string' && d.path.length > 0 && d.fields && typeof d.fields === 'object'; }),
    sameDatabaseNow: data.database && data.database.uid === database_().uid,
    totalMatchesHeader: docs.length === data.total && JSON.stringify(inFile) === JSON.stringify(data.counts),
    notEmpty: docs.length > 0 && (inFile.users || 0) > 0,
    fileUnchanged: expectedSha ? sha_(text) === expectedSha : true,
    matchesLiveNow: differences === 0,
    privateFile: meta.shared === false && !meta.trashed,
    inBackupFolder: (meta.parents || []).indexOf(PropertiesService.getScriptProperties().getProperty('FOLDER_ID')) >= 0,
  };
  var ok = Object.keys(checks).every(function (k) { return checks[k] === true; });
  var proof = { ok: ok, project: data.project, databaseUid: data.database && data.database.uid, location: data.database && data.database.locationId,
    file: meta.name, fileId: meta.id, bytes: Number(meta.size || 0), sha256: sha_(text), createdAt: data.createdAt,
    docs: docs.length, checks: checks, collections: collections };
  console.log('BACKUP_PROOF ' + JSON.stringify(proof));
  if (!ok) throw new Error('فحص النسخة فشل: راجع checks في سطر BACKUP_PROOF');
  return proof;
}

function backupNow() { return weeklyBackup(); }

function installBackupOnly() {
  database_();  // يتأكد إن الحساب يقدر يقرا قاعدة الإنتاج قبل التفعيل
  // بيمسح بس أي Trigger قديم لـ weeklyBackup في المشروع ده، عشان مايبقاش فيه اتنين. مابيلمسش أي مشروع تاني.
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'weeklyBackup') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('weeklyBackup').timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(3).create();
  listTriggers();
}

function listTriggers() {
  var list = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  console.log('TRIGGERS ' + JSON.stringify(list));
  return list;
}
