// اختبار سكربت النسخ الاحتياطي (apps-script-backup) ببدائل وهمية لخدمات Google (مش على الخدمة الحقيقية)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readBackup } from '../scripts/restore-drill.mjs';

const PROJECT = 'gemy-academy-prod-9944', DB = `projects/${PROJECT}/databases/(default)`, ROOT = DB + '/documents';
const SRC = fs.readFileSync(new URL('../apps-script-backup/Backup.gs', import.meta.url), 'utf8');
const s = (v) => ({ stringValue: v });

function load(data, { otherProjectDoc = false, uid = 'db-uid-1' } = {}) {
  const db = new Map(Object.entries(data));
  const files = new Map(), calls = [], triggers = [{ getHandlerFunction: () => 'somethingElse' }];
  const props = new Map();
  let nextId = 1;
  const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => typeof body === 'string' ? body : JSON.stringify(body) });
  const ctx = {
    console: { log: (x) => ctx.logs.push(String(x)), error() {} }, logs: [],
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) || null, setProperty: (k, v) => props.set(k, v) }) },
    ScriptApp: { getOAuthToken: () => 't', WeekDay: { FRIDAY: 'FRIDAY' }, getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn) => ({ timeBased: () => ({ onWeekDay: (d) => ({ atHour: (h) => ({ create: () => triggers.push({ getHandlerFunction: () => fn, day: d, hour: h }) }) }) }) }) },
    Utilities: {
      formatDate: () => '2026-12-23_0900', DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (a, text) => [...createHash('sha256').update(text, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (str) => ({ getBytes: () => [...Buffer.from(str, 'utf8')] }),
    },
    UrlFetchApp: { fetch(url, opt) {
      const u = new URL(url), method = (opt.method || 'get').toLowerCase();
      calls.push({ host: u.host, method, path: decodeURIComponent(u.pathname), headers: opt.headers });
      if (u.host === 'firestore.googleapis.com') {
        if (method !== 'get') return reply(500, 'firestore write attempted');
        const path = decodeURIComponent(u.pathname).slice('/v1/'.length);
        if (path === DB) return reply(200, { name: DB, uid, locationId: 'eur3', createTime: '2026-12-16T00:00:00Z' });
        const rel = path.slice(ROOT.length + 1), depth = rel.split('/').length + 1, missing = u.searchParams.get('showMissing') === 'true';
        let docs = [...db].filter(([p]) => p.startsWith(rel + '/') && p.split('/').length === depth)
          .map(([p, f]) => ({ name: (otherProjectDoc ? 'projects/other/databases/(default)/documents/' : ROOT + '/') + p, fields: f, createTime: 'x', updateTime: 'y' }));
        if (missing) {  // سجلات أب ليها مجموعات فرعية بس
          const parents = new Set([...db.keys()].filter((p) => p.startsWith(rel + '/') && p.split('/').length > depth).map((p) => p.split('/').slice(0, depth).join('/')));
          for (const p of parents) if (!db.has(p)) docs.push({ name: ROOT + '/' + p });
        }
        const start = Number(u.searchParams.get('pageToken') || 0), page = docs.slice(start, start + 2);  // صفحات صغيرة عشان نختبر التقليب
        return reply(200, { documents: page, ...(start + 2 < docs.length ? { nextPageToken: String(start + 2) } : {}) });
      }
      if (u.host === 'www.googleapis.com') {
        if (u.pathname === '/upload/drive/v3/files' && method === 'post') {
          const body = Buffer.from(opt.payload).toString('utf8'), boundary = opt.contentType.split('boundary=')[1];
          const parts = body.split('--' + boundary).slice(1, 3).map((p) => p.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''));
          const meta = JSON.parse(parts[0]), id = 'file' + nextId++;
          files.set(id, { meta: { id, name: meta.name, parents: meta.parents, shared: false, trashed: false, size: String(Buffer.byteLength(parts[1])) }, content: parts[1] });
          return reply(200, { id });
        }
        if (u.pathname === '/drive/v3/files' && method === 'post') { const id = 'folder' + nextId++; return reply(200, { id }); }
        const id = u.pathname.split('/').pop(), f = files.get(id);
        if (!f) return reply(200, { id, trashed: false });
        return reply(200, u.searchParams.get('alt') === 'media' ? f.content : f.meta);
      }
      return reply(500, 'unexpected host ' + u.host);
    } },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return { ctx, db, files, calls, triggers, props };
}
const data = () => ({
  'users/owner': { role: s('owner'), name: s('المالك') }, 'users/u1': { role: s('student'), name: s('طالب سري'), email: s('secret@x.test') },
  'users/u2': { role: s('student') }, 'enrollments/u1__sales': { status: s('active') }, 'payments/u1__sales': { method: s('InstaPay') },
  'courses/sales': { name: s('المبيعات') }, 'courses/sales/lessons/l1': { title: s('درس') }, 'courses/sales/lessons/l2': { title: s('درس 2') },
  'courses/orphan/lessons/l1': { title: s('درس كورس من غير بيانات') },
  'books/b1': { title: s('كتاب') }, 'books/b1/files/v1': { size: { integerValue: '10' } },
  'books/b1/files/v1/chunks/0': { data: { bytesValue: 'AAAA' } },
});

test('الـ manifest فيه 4 صلاحيات بس: من غير إيميل ولا Gmail ولا شيتات ولا Drive كامل', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../apps-script-backup/appsscript.json', import.meta.url), 'utf8'));
  assert.deepEqual(m.oauthScopes.sort(), ['https://www.googleapis.com/auth/datastore', 'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/script.external_request', 'https://www.googleapis.com/auth/script.scriptapp']);
});
test('الكود مافيهوش أي خدمة إرسال أو كتابة على قاعدة البيانات', () => {
  for (const bad of ['MailApp', 'GmailApp', 'sendEmail', 'SpreadsheetApp', 'DriveApp', 'currentDocument', ':commit', ':runQuery', "'patch'", "'delete'"])
    assert.ok(!SRC.includes(bad), 'found ' + bad);
});
test('backupNow: نسخة كاملة (مع التقليب والمجموعات الفرعية) في فولدر خاص، والفحص بيطلع ok ومن غير بيانات شخصية', () => {
  const m = load(data());
  const p = m.ctx.backupNow();
  assert.equal(p.ok, true, JSON.stringify(p.checks));
  assert.equal(p.project, PROJECT); assert.equal(p.databaseUid, 'db-uid-1');
  assert.deepEqual(JSON.parse(JSON.stringify(p.collections)), { books: [1, 1], 'books/*/files': [1, 1], courses: [1, 1], 'courses/*/lessons': [3, 3],
    enrollments: [1, 1], payments: [1, 1], users: [3, 3] });
  assert.equal(p.docs, 11);  // أجزاء PDF مش داخلة
  assert.ok(m.calls.filter((c) => c.host === 'firestore.googleapis.com').every((c) => c.method === 'get'), 'firestore non-GET call');
  assert.ok(m.calls.filter((c) => c.host === 'www.googleapis.com').every((c) => !('x-goog-user-project' in c.headers)));
  const f = [...m.files.values()][0];
  assert.match(f.meta.name, /^GEMY_backup_gemy-academy-prod-9944_/); assert.deepEqual(f.meta.parents, [m.props.get('FOLDER_ID')]);
  const line = m.ctx.logs.find((l) => l.startsWith('BACKUP_PROOF ')); assert.ok(line);
  assert.doesNotMatch(line, /secret|طالب سري|InstaPay/);
  // نفس الملف بيترجع على المحاكي بـ restore-drill
  assert.equal(readBackup(f.content).length, 11);
});
test('الفحص بيكشف ملف اتغير أو ناقص، ونسخة فيها سجل من مشروع تاني بتقف', () => {
  const m = load(data());
  const p = m.ctx.backupNow();
  const f = m.files.get(p.fileId), d = JSON.parse(f.content); d.docs.pop(); f.content = JSON.stringify(d);
  assert.throws(() => m.ctx.verifyBackup(p.fileId, p.sha256), /فحص النسخة فشل/);
  const bad = m.ctx.logs.filter((l) => l.startsWith('BACKUP_PROOF ')).pop();
  assert.match(bad, /"fileUnchanged":false/); assert.match(bad, /"totalMatchesHeader":false/);
  assert.throws(() => load(data(), { otherProjectDoc: true }).ctx.backupNow(), /خارج مشروع الإنتاج/);
});
test('الفحص بيفشل لو القاعدة اتغيرت بعد النسخة، أو لو قاعدة البيانات نفسها مش هي', () => {
  const m = load(data());
  const p = m.ctx.backupNow();
  m.db.set('users/u9', { role: s('student') });
  assert.throws(() => m.ctx.verifyBackup(p.fileId));
  assert.match(m.ctx.logs.pop(), /"matchesLiveNow":false/);
});
test('installBackupOnly: Trigger أسبوعي واحد لـ weeklyBackup، وأي Trigger تاني بيفضل زي ما هو', () => {
  const m = load(data());
  m.ctx.installBackupOnly(); m.ctx.installBackupOnly();
  assert.deepEqual(m.triggers.map((t) => t.getHandlerFunction()), ['somethingElse', 'weeklyBackup']);
  const t = m.triggers[1]; assert.equal(t.day, 'FRIDAY'); assert.equal(t.hour, 3);
  assert.equal(m.files.size, 0, 'install should not create files');
  assert.ok(m.calls.every((c) => c.method === 'get'));
});
