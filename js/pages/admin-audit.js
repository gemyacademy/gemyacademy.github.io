import { fs, h, col, all, table, date } from '../app.js';
import { adminPage } from './admin-common.js';
adminPage(async () => {
  const logs = await all(fs.query(col('auditLogs'), fs.orderBy('at', 'desc'), fs.limit(300)));
  return [h('p', { class: 'muted' }, 'آخر 300 عملية. السجل للقراءة فقط.'),
    table(['الوقت', 'المنفذ', 'العملية', 'السجل', 'تفاصيل'], logs.map((l) => [date(l.at), h('bdi', {}, l.actorEmail), h('bdi', {}, l.action), h('bdi', {}, l.target), l.details]))];
});
