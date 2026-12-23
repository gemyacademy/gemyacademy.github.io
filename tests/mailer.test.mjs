// اختبار منطق Mailer.gs ببدائل وهمية لخدمات Google (ليس اختبارًا على الخدمة الحقيقية)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const BASE = 'projects/p/databases/(default)/documents';
const enc = (v) => typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'object'
  ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } } : { stringValue: String(v) };
const doc = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));

function load(data, quota = 100) {
  const db = new Map(Object.entries(data).map(([p, o]) => [p, doc(o)]));
  const sent = [], files = new Map(), sheets = [], triggers = [];
  const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
  const ctx = {
    console: { log() {}, error() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'p' }) },
    ScriptApp: { getOAuthToken: () => 't', WeekDay: { FRIDAY: 'FRIDAY' }, deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      getProjectTriggers: () => triggers.slice(),
      newTrigger: (fn) => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push({ getHandlerFunction: () => fn }) }),
        onWeekDay: () => ({ atHour: () => ({ create: () => triggers.push({ getHandlerFunction: () => fn }) }) }) }) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    MailApp: { getRemainingDailyQuota: () => quota - sent.length, sendEmail: (m) => sent.push(m) },
    Utilities: { formatDate: () => 'stamp' },
    DriveApp: {
      createFile: (n, c) => { files.set('f1', c); return { getId: () => 'f1' }; },
      getFileById: (id) => ({ getBlob: () => ({ getDataAsString: () => files.get(id) }) }),
    },
    SpreadsheetApp: { create: () => ({ insertSheet: (name) => ({ getRange: () => ({ setValues: (v) => sheets.push({ name, v }) }) }) }) },
    UrlFetchApp: { fetch(url, opt) {
      const u = new URL(url);
      const path = decodeURIComponent(u.pathname.slice('/v1/'.length));
      const body = opt.payload && JSON.parse(opt.payload);
      if (path === BASE + ':runQuery') {
        const q = body.structuredQuery, f = q.where.fieldFilter;
        return reply(200, [...db].filter(([p, d]) => p.split('/')[0] === q.from[0].collectionId
          && JSON.stringify(d[f.field.fieldPath]) === JSON.stringify(f.value))
          .slice(0, q.limit).map(([p, d]) => ({ document: { name: BASE + '/' + p, fields: d } })));
      }
      const rel = path.slice(BASE.length + 1);
      if (opt.method === 'get') {
        const depth = rel.split('/').length + 1;
        return reply(200, { documents: [...db].filter(([p]) => p.startsWith(rel + '/') && p.split('/').length === depth)
          .map(([p, d]) => ({ name: BASE + '/' + p, fields: d })) });
      }
      const must = u.searchParams.get('currentDocument.exists');
      if (must === 'false' && db.has(rel)) return reply(409, { error: { status: 'ALREADY_EXISTS' } });
      if (must === 'true' && !db.has(rel)) return reply(404, {});
      const mask = u.searchParams.get('updateMask.fieldPaths');
      db.set(rel, mask ? { ...db.get(rel), ...body.fields } : body.fields);
      return reply(200, {});
    } },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Mailer.gs', import.meta.url), 'utf8'), ctx);
  return { ctx, db, sent, files, sheets, triggers };
}
const reg = { email: 'a@x.test', fullName: 'طالب http://evil.test', courseName: 'المبيعات', notified: false };
const approved = { type: 'approved', to: 'a@x.test', status: 'pending', data: { name: 'طالب', course: 'المبيعات', studentNumber: 'GEMY-ST-0001' } };

test('يرسل مرة واحدة فقط ويحدّث الحالة', () => {
  const m = load({ 'mail/1': approved, 'registrations/a@x.test__sales': reg });
  m.ctx.processQueue(); m.ctx.processQueue();
  assert.equal(m.sent.length, 2);
  assert.equal(m.db.get('mail/1').status.stringValue, 'sent');
  assert.equal(m.db.get('registrations/a@x.test__sales').notified.booleanValue, true);
  assert.match(m.sent[0].body, /GEMY-ST-0001/);
  assert.doesNotMatch(m.sent[1].body, /evil/);
});
test('رصيد قليل: قرارات الإدارة تُرسل وتأكيدات الاستلام تنتظر', () => {
  const m = load({ 'mail/1': approved, 'registrations/a@x.test__sales': reg }, 20);
  m.ctx.processQueue();
  assert.equal(m.sent.length, 1);
  assert.equal(m.db.get('registrations/a@x.test__sales').notified.booleanValue, false);
});
test('نسخة احتياطية ثم استعادة المفقود دون الكتابة فوق الموجود', () => {
  const m = load({ 'users/u1': { name: '=1+1' }, 'courses/sales': { title: 'المبيعات' }, 'courses/sales/lessons/l1': { title: 'درس' } });
  const id = m.ctx.weeklyBackup();
  assert.equal(m.sheets.find((s) => s.name === 'users').v[1][0], "'=1+1");
  m.db.delete('courses/sales/lessons/l1');
  m.db.set('users/u1', doc({ name: 'أحدث' }));
  const r = m.ctx.restoreMissing(id);
  assert.deepEqual({ ...r }, { restored: 1, skipped: 2 });
  assert.equal(m.db.get('users/u1').name.stringValue, 'أحدث');
  assert.ok(m.db.has('courses/sales/lessons/l1'));
});

test('عناوين التجارب (example.test) مايتبعتلهاش إيميل', () => {
  const m = load({ 'mail/1': { ...approved, to: 'test-ui@example.test' }, 'registrations/t@example.test__sales': { ...reg, email: 't@example.test' } });
  m.ctx.processQueue();
  assert.equal(m.sent.length, 0);
  assert.equal(m.db.get('mail/1').status.stringValue, 'skipped');
  assert.equal(m.db.get('registrations/t@example.test__sales').notified.booleanValue, true);
});

test('تفعيل النسخ الاحتياطي لوحده: trigger أسبوعي واحد ومن غير إيميلات ولا كتابة في القاعدة', () => {
  const m = load({ 'mail/1': approved, 'registrations/a@x.test__sales': reg });
  const before = JSON.stringify([...m.db]);
  m.ctx.installBackupOnly(); m.ctx.installBackupOnly();
  assert.deepEqual(m.triggers.map((t) => t.getHandlerFunction()), ['weeklyBackup']);
  assert.equal(m.sent.length, 0);
  assert.equal(JSON.stringify([...m.db]), before);
});
test('backupNow بيعمل نسخة ويفحصها ويطابقها بالقاعدة، والفحص مابيكتبش ولا بيطبع بيانات شخصية', () => {
  const m = load({ 'users/u1': { name: 'طالب سري', email: 'secret@x.test' }, 'books/b1': { title: 'كتاب' }, 'courses/sales': { title: 'المبيعات' }, 'courses/sales/lessons/l1': { title: 'درس' } });
  const logs = []; m.ctx.console.log = (x) => logs.push(String(x));
  const before = JSON.stringify([...m.db]);
  const p = m.ctx.backupNow();
  assert.equal(p.docs, 4); assert.equal(p.broken, 0); assert.equal(p.matchesLiveNow, true);
  assert.deepEqual(JSON.parse(JSON.stringify(p.collections)), { books: [1, 1], courses: [1, 1], 'courses/*/lessons': [1, 1], users: [1, 1] });
  assert.equal(JSON.stringify([...m.db]), before);
  const line = logs.find((l) => l.startsWith('BACKUP_PROOF '));
  assert.ok(line); assert.doesNotMatch(line, /secret|طالب سري/);
  m.db.set('users/u2', doc({ name: 'جديد' }));
  assert.equal(m.ctx.verifyBackup(p.file).matchesLiveNow, false);
});
