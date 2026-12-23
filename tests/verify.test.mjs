// يشغّل الفحص الحي على محاكيات Firebase بقواعد المشروع نفسها
import test from 'node:test';
import assert from 'node:assert/strict';
import { verify } from '../scripts/verify.mjs';

test('الفحص الأمني الحي ينجح على المحاكي وينظف بعده', async () => {
  const adminHeaders = { Authorization: 'Bearer owner' };
  const r = await verify({ projectId: 'demo-gemy', apiKey: 'demo-key', adminHeaders,
    authBase: 'http://127.0.0.1:9099/identitytoolkit.googleapis.com', fsBase: 'http://127.0.0.1:8080' });
  assert.deepEqual(r.failed, []);
  assert.equal(r.passed, 30);
  for (const c of ['users', 'enrollments', 'registrations', 'courseLinks', 'videos', 'library', 'books']) {
    const left = await (await fetch(`http://127.0.0.1:8080/v1/projects/demo-gemy/databases/(default)/documents/${c}`, { headers: adminHeaders })).json();
    assert.equal((left.documents || []).length, 0, 'بيانات فحص باقية في ' + c);
  }
});
