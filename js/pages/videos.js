/* صفحة الفيديوهات القصيرة: المنشور من لوحة الإدارة + أي فيديو قديم في data/videos.js */
import { fs, $, col, all } from '../app.js';
import { videoCard, browser, byOrder } from '../content.js';

let items = [];
if (window.GEMY_FIREBASE) {
  try { items = (await all(fs.query(col('videos'), fs.where('status', '==', 'published')))).sort(byOrder); } catch (e) { console.error(e); }
}
const legacy = (window.GEMY_VIDEOS || []).filter((v) => v && v.title && /^https:\/\//.test(v.url || ''))
  .map((v, i) => ({ ...v, thumbnail: /^https:\/\//.test(v.image || '') ? v.image : '', order: 100000 + i }));
$('videos-app').replaceChildren(browser([...items, ...legacy], videoCard, { empty: 'الفيديوهات هتتضاف هنا قريب.' }));
