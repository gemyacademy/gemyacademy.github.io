/* المكتبة المجانية: المواد المتاحة للزوار. مواد الأعضاء بتظهر في حساب العضو المعتمد بس. */
import { fs, $, col, all, h } from '../app.js';
import { libraryCard, browser, byOrder } from '../content.js';

const root = $('library-app');
if (!window.GEMY_FIREBASE) root.closest('section').hidden = true;
else {
  try {
    const items = (await all(fs.query(col('library'), fs.where('status', '==', 'published'), fs.where('access', '==', 'public')))).sort(byOrder);
    root.replaceChildren(browser(items, libraryCard, { search: true, empty: 'المواد المجانية هتتضاف هنا قريب.' }));
  } catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'card muted' }, 'تعذر تحميل المكتبة دلوقتي، حاول تاني بعد شوية.')); }
}
