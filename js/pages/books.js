/* مكتبة GEMY Academy الرقمية: تصفح الكتب المنشورة والبحث والتصفية */
import { $, h } from '../app.js';
import { publishedBooks, bookBrowser } from '../books.js';

const root = $('books-app');
if (!window.GEMY_FIREBASE) root.replaceChildren(h('p', { class: 'card center muted' }, 'المكتبة هتتفعل قريب.'));
else {
  try { root.replaceChildren(bookBrowser(await publishedBooks())); }
  catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'card center muted' }, 'تعذر تحميل المكتبة دلوقتي، حاول تاني بعد شوية.')); }
}
