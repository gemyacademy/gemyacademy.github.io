// تجربة استرجاع آمنة لنسخة احتياطية على المحاكي المحلي فقط (مش على الإنتاج ولا المشروع التجريبي).
// الاستخدام (داخل firebase emulators:exec):  node scripts/restore-drill.mjs <ملف النسخة.json>
// بيقبل: ملف سكربت النسخ الاحتياطي (GEMY_backup_*.json، القديم والجديد) وملف لوحة المالك (gemy-backup-*.json).
// بيطبع أعداد بس، من غير أي بيانات شخصية.
import { readFileSync } from 'node:fs';

const HOST = 'http://127.0.0.1:8080', PROJECT = 'demo-gemy';
const DOCS = `${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;
const ADMIN = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

/* صيغة لوحة المالك: قيم JSON عادية و{__time} للتواريخ، نحولها لصيغة Firestore REST */
const toValue = (v) => v === null || v === undefined ? { nullValue: null }
  : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === 'string' ? { stringValue: v }
  : Array.isArray(v) ? { arrayValue: { values: v.map(toValue) } }
  : v.__time ? { timestampValue: v.__time }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } };
export function readBackup(text) {
  const data = JSON.parse(text);
  if (Array.isArray(data)) return data.map((d) => ({ path: d.path, fields: d.fields || {} }));
  if (data && data.format === 'gemy-backup' && Array.isArray(data.docs)) return data.docs.map((d) => ({ path: d.path, fields: d.fields || {} }));
  if (data && data.version === 1 && data.docs) return Object.entries(data.docs).map(([path, o]) => ({ path, fields: toValue(o).mapValue.fields }));
  throw new Error('صيغة ملف غير معروفة');
}
/* مقارنة مستقلة عن ترتيب الحقول وطريقة كتابة التاريخ */
const norm = (v) => {
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') {
    if ('timestampValue' in v) return { t: new Date(v.timestampValue).toISOString() };
    if ('integerValue' in v) return { i: String(v.integerValue) };
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])]));
  }
  return v;
};
const same = (a, b) => JSON.stringify(norm(a || {})) === JSON.stringify(norm(b || {}));
const group = (path) => { const p = path.split('/'); return p.length > 2 ? `${p[0]}/*/${p[2]}` : p[0]; };
const url = (path) => `${DOCS}/${path.split('/').map(encodeURIComponent).join('/')}`;

async function restoreMissing(docs) {  // نفس منطق restoreMissing في Apps Script
  const r = { restored: 0, skipped: 0 };
  for (const d of docs) {
    const res = await fetch(url(d.path) + '?currentDocument.exists=false', { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ fields: d.fields }) });
    if (res.ok) r.restored++;
    else if (res.status === 409 || res.status === 400 || res.status === 412) r.skipped++;
    else throw new Error('restore ' + res.status + ' ' + (await res.text()).slice(0, 200));
  }
  return r;
}
const read = async (path) => { const r = await fetch(url(path), { headers: ADMIN }); return r.ok ? (await r.json()).fields || {} : null; };

export async function drill(docs, log = console.log) {
  if (!/^http:\/\/127\.0\.0\.1:/.test(HOST)) throw new Error('التجربة مسموحة على المحاكي المحلي بس');
  const clear = await fetch(`${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  if (!clear.ok) throw new Error('المحاكي مش شغال');
  const counts = {};
  for (const d of docs) counts[group(d.path)] = (counts[group(d.path)] || 0) + 1;
  const result = { docs: docs.length, collections: counts };

  // 1) استرجاع كامل على قاعدة فاضية، ثم مقارنة كل سجل بالملف
  result.firstRestore = await restoreMissing(docs);
  let mismatched = 0;
  for (const d of docs) if (!same(await read(d.path), d.fields)) mismatched++;
  result.mismatchedAfterRestore = mismatched;

  // 2) إعادة الاسترجاع: لازم كل حاجة تتخطى ومفيش كتابة فوق الموجود
  result.secondRestore = await restoreMissing(docs);

  // 3) فقد جزئي: سجل واحد من كل مجموعة يتمسح، وسجل تاني يتعدل؛ الاسترجاع يرجّع الممسوح بس ومايلمسش المعدّل
  const firstOf = Object.keys(counts).map((g) => docs.filter((d) => group(d.path) === g));
  const lost = firstOf.map((list) => list[0]);
  const edited = firstOf.map((list) => list[1]).filter(Boolean);
  for (const d of lost) await fetch(url(d.path), { method: 'DELETE', headers: ADMIN });
  for (const d of edited) await fetch(url(d.path) + '?updateMask.fieldPaths=__drill', { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ fields: { __drill: { stringValue: 'newer' } } }) });
  result.partialRestore = await restoreMissing(docs);
  let lostBack = 0, editedKept = 0;
  for (const d of lost) if (same(await read(d.path), d.fields)) lostBack++;
  for (const d of edited) if ((await read(d.path))?.__drill?.stringValue === 'newer') editedKept++;
  result.lostDocsRestored = `${lostBack}/${lost.length}`;
  result.newerDocsKept = `${editedKept}/${edited.length}`;

  result.ok = mismatched === 0 && result.firstRestore.restored === docs.length && result.secondRestore.restored === 0
    && lostBack === lost.length && editedKept === edited.length && result.partialRestore.restored === lost.length;
  await fetch(`${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });  // المحاكي يفضى بعد التجربة
  log('RESTORE_DRILL ' + JSON.stringify(result));
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) { console.error('اكتب مسار ملف النسخة'); process.exit(2); }
  const r = await drill(readBackup(readFileSync(file, 'utf8')));
  process.exit(r.ok ? 0 : 1);
}
