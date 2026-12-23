// تجربة الاسترجاع على المحاكي بنسختين وهميتين بالصيغتين (Apps Script ولوحة المالك)
import test from 'node:test';
import assert from 'node:assert/strict';
import { drill, readBackup } from '../scripts/restore-drill.mjs';

const s = (v) => ({ stringValue: v });
const appsScript = JSON.stringify([
  { path: 'users/u1', fields: { name: s('طالب'), role: s('student'), createdAt: { timestampValue: '2026-12-01T10:00:00Z' } } },
  { path: 'users/u2', fields: { name: s('طالب 2'), role: s('student') } },
  { path: 'enrollments/u1__sales', fields: { uid: s('u1'), courseId: s('sales'), status: s('active') } },
  { path: 'payments/u1__sales', fields: { uid: s('u1'), amount: { integerValue: '0' } } },
  { path: 'courses/sales', fields: { name: s('المبيعات') } },
  { path: 'courses/sales/lessons/l1', fields: { title: s('درس'), order: { integerValue: '1' } } },
  { path: 'courses/sales/lessons/l2', fields: { title: s('درس 2'), order: { integerValue: '2' } } },
  { path: 'books/b1', fields: { title: s('كتاب'), versions: { arrayValue: { values: [{ mapValue: { fields: { version: { integerValue: '1' } } } }] } } } },
]);
const panel = JSON.stringify({ version: 1, at: '2026-12-23T00:00:00Z', docs: {
  'users/u1': { name: 'طالب', role: 'student', createdAt: { __time: '2026-12-01T10:00:00.000Z' }, enrolledCourses: ['sales'] },
  'users/u2': { name: 'طالب 2', role: 'student', lastLoginAt: null },
  'certificates/c1': { uid: 'u1', number: 'CERT-1' },
  'counters/students': { value: 2 },
} });

test('استرجاع نسخة Apps Script على المحاكي: كامل ومطابق، ومن غير كتابة فوق الأحدث', async () => {
  const r = await drill(readBackup(appsScript), () => {});
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.mismatchedAfterRestore, 0);
  assert.equal(r.secondRestore.restored, 0);
});
test('استرجاع نسخة لوحة المالك على المحاكي', async () => {
  const r = await drill(readBackup(panel), () => {});
  assert.equal(r.ok, true, JSON.stringify(r));
});
test('استرجاع نسخة السكربت الجديد (gemy-backup v2) على المحاكي', async () => {
  const v2 = JSON.stringify({ format: 'gemy-backup', version: 2, project: 'gemy-academy-prod-9944', docs: JSON.parse(appsScript).map((d) => ({ ...d, updateTime: 'x' })) });
  const r = await drill(readBackup(v2), () => {});
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.docs, 8);
});
test('الملف الغلط بيترفض', () => assert.throws(() => readBackup('{"x":1}')));
