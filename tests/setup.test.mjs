// يشغّل سكربت الإعداد كاملًا ببدائل وهمية لـ gcloud وواجهات Google (يتحقق من التسلسل، لا من الخدمة الحقيقية)
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, cpSync, writeFileSync, chmodSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const gcloud = `#!/bin/sh
case "$*" in
  "config get-value account") echo owner@example.test ;;
  "auth print-access-token") echo fake ;;
esac
`;
const fake = `
import { appendFileSync } from 'node:fs';
let added = false, app = false, release = false;
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(url), p = u.pathname, m = o.method;
  appendFileSync(process.env.CALLS, m + ' ' + u.host + p + '\\n');
  const reply = (status, body = {}) => ({ ok: status < 300, status, json: async () => body });
  if (p.endsWith(':addFirebase')) { added = true; return reply(200, { name: 'operations/a' }); }
  if (p.includes('/operations/')) return reply(200, { done: true, response: { appId: 'app1' } });
  if (p.endsWith('/webApps/app1/config')) return reply(200, { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'app1' });
  if (p.endsWith('/webApps')) return reply(200, m === 'POST' ? { name: 'operations/w' } : {});
  if (u.host === 'firebase.googleapis.com') return reply(added ? 200 : 404);
  if (p.endsWith('/rulesets')) return reply(200, { name: 'rulesets/1' });
  if (p.endsWith('/releases/cloud.firestore')) return reply(404);
  if (p.endsWith('/config')) return reply(200, { authorizedDomains: ['localhost'] });
  if (p.endsWith('accounts:lookup')) return reply(200, {});
  if (p.endsWith('/accounts')) return reply(200, { localId: 'owner1' });
  return reply(200);
};
`;

test('الإعداد للإنتاج يمر بكل الخطوات ولا يطبع أسرارًا', () => {
  const dir = mkdtempSync(join(tmpdir(), 'setup-'));
  cpSync(join(root, 'scripts'), join(dir, 'scripts'), { recursive: true });
  cpSync(join(root, 'firestore.rules'), join(dir, 'firestore.rules'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin/gcloud'), gcloud); chmodSync(join(dir, 'bin/gcloud'), 0o755);
  writeFileSync(join(dir, 'fake.mjs'), fake);
  const calls = join(dir, 'calls.txt');
  const r = spawnSync(process.execPath, ['--import', join(dir, 'fake.mjs'), join(dir, 'scripts/firebase-setup.mjs'), 'prod'],
    { env: { ...process.env, PATH: join(dir, 'bin') + ':' + process.env.PATH, CALLS: calls }, encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const log = readFileSync(calls, 'utf8');
  for (const part of [':addFirebase', '/rulesets', '/releases\n', 'PATCH identitytoolkit', '/webApps/app1/config', 'accounts:sendOobCode', 'documents/users/owner1'])
    assert.ok(log.includes(part), 'خطوة ناقصة: ' + part);
  assert.match(r.stdout, /"env":"prod","config":\{"apiKey":"k"/);
  assert.doesNotMatch(r.stdout, /password|fake/i);
});

test('GEMY_PROJECT يستخدم المشروع الموجود ولا ينشئ مشروعًا جديدًا', () => {
  const dir = mkdtempSync(join(tmpdir(), 'setup-'));
  cpSync(join(root, 'scripts'), join(dir, 'scripts'), { recursive: true });
  cpSync(join(root, 'firestore.rules'), join(dir, 'firestore.rules'));
  mkdirSync(join(dir, 'bin'));
  const gcalls = join(dir, 'gcloud.txt');
  writeFileSync(join(dir, 'bin/gcloud'), `#!/bin/sh\necho "$*" >> ${gcalls}\n` + gcloud.split('\n').slice(1).join('\n'));
  chmodSync(join(dir, 'bin/gcloud'), 0o755);
  writeFileSync(join(dir, 'fake.mjs'), fake);
  const r = spawnSync(process.execPath, ['--import', join(dir, 'fake.mjs'), join(dir, 'scripts/firebase-setup.mjs'), 'prod'],
    { env: { ...process.env, PATH: join(dir, 'bin') + ':' + process.env.PATH, CALLS: join(dir, 'calls.txt'), GEMY_PROJECT: 'gemy-academy-test' },
      encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const g = readFileSync(gcalls, 'utf8');
  assert.match(g, /projects describe gemy-academy-test/);
  assert.doesNotMatch(g, /projects (create|list)/);
  assert.match(g, /--project=gemy-academy-test/);
});
