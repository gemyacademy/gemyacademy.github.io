// يشغّل scripts/live-check.mjs ببدائل وهمية لـ gcloud وواجهات Google (يتحقق من قراءة البيانات والتسلسل والتنظيف، مش من الخدمة الحقيقية)
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const fake = `
import { appendFileSync } from 'node:fs';
const S = (v) => ({ stringValue: v });
const db = new Map(Object.entries({
  'registrations/t@example.test__sales': { email: S('t@example.test'), fullName: S('تجربة'), courseName: S('المبيعات'), courseId: S('sales'), type: S('paid'), status: S('approved') },
  'registrations/real@gmail.com__sales': { email: S('real@gmail.com'), fullName: S('حقيقي'), courseId: S('sales'), type: S('paid'), status: S('approved') },
  'users/u1': { email: S('t@example.test'), role: S('student'), status: S('active'), enrolledCourses: { arrayValue: { values: [S('sales')] } } },
  'enrollments/u1__sales': { uid: S('u1'), courseId: S('sales'), status: S('active') },
  'payments/u1__sales': { uid: S('u1'), courseId: S('sales') },
  'mail/m1': { to: S('t@example.test'), type: S('approved') },
}));
const B = 'projects/p/databases/(default)/documents/';
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(url), m = o.method || 'GET', body = o.body && JSON.parse(o.body), auth = (o.headers || {}).Authorization || '';
  appendFileSync(process.env.CALLS, m + ' ' + u.pathname + '\\n');
  const reply = (status, b = {}) => ({ status, json: async () => b });
  if (u.pathname.endsWith('/webApps')) return reply(200, { apps: [{ appId: 'a1' }] });
  if (u.pathname.endsWith('/config')) return reply(200, { apiKey: 'k' });
  if (u.pathname.endsWith('accounts:sendOobCode')) return reply(200, { oobLink: 'https://x/__/auth/action?mode=resetPassword&oobCode=abc' });
  if (u.pathname.endsWith('accounts:resetPassword')) return reply(body.oobCode === 'abc' ? 200 : 400);
  if (u.pathname.endsWith('accounts:signInWithPassword')) return reply(200, { idToken: 'student' });
  if (u.pathname.endsWith('accounts:delete')) return reply(200);
  const p = decodeURIComponent(u.pathname).split('/documents')[1] || '';
  if (p === ':runQuery') {
    const f = body.structuredQuery.where.fieldFilter, c = body.structuredQuery.from[0].collectionId;
    return reply(200, [...db].filter(([k, d]) => k.split('/')[0] === c && d[f.field.fieldPath]?.stringValue === f.value.stringValue).map(([k, d]) => ({ document: { name: B + k, fields: d } })));
  }
  const rel = p.slice(1);
  if (auth === 'Bearer student') {
    const allowed = ['users/u1', 'enrollments/u1__sales', 'progress/u1__sales'].includes(rel);
    if (rel === 'courseLinks/sales') return reply(404);
    return reply(allowed ? 200 : 403);
  }
  if (m === 'DELETE') { db.delete(rel.replace(/^.*documents\\//, '')); return reply(200); }
  if (m === 'GET' && db.has(rel)) return reply(200, { fields: db.get(rel) });
  if (m === 'GET' && !rel.includes('/')) return reply(200, { documents: [...db].filter(([k]) => k.startsWith(rel + '/')).map(([k, d]) => ({ name: B + k, fields: d })) });
  return reply(404);
};
`;

test('فحص رحلة القبول الحي: يقرأ البيانات صح ويمسح بيانات التجربة بس', () => {
  const dir = mkdtempSync(join(tmpdir(), 'live-'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin/gcloud'), '#!/bin/sh\necho fake\n'); chmodSync(join(dir, 'bin/gcloud'), 0o755);
  writeFileSync(join(dir, 'fake.mjs'), fake);
  const calls = join(dir, 'calls.txt');
  const r = spawnSync(process.execPath, ['--import', join(dir, 'fake.mjs'), join(root, 'scripts/live-check.mjs')],
    { env: { ...process.env, PATH: join(dir, 'bin') + ':' + process.env.PATH, CALLS: calls, GEMY_PROJECT: 'p' }, encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /النتيجة: 14 نجح، 0 فشل/);
  const log = readFileSync(calls, 'utf8');
  assert.match(log, /DELETE .*registrations\/t@example.test__sales/);
  assert.doesNotMatch(log, /DELETE .*real@gmail/);
  assert.doesNotMatch(r.stdout, /T1!/);
});
