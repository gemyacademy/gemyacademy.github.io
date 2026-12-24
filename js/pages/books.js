/* GEMY Academy Digital Library – مكتبة جيمي الرقمية: تصفح الكتب المنشورة والبحث والتصفية */
import { $, h } from '../app.js';
import { publishedBooks, bookBrowser } from '../books.js';

const root = $('books-app');
if (!window.GEMY_FIREBASE) root.replaceChildren(h('p', { class: 'card center muted' }, 'المكتبة هتتفعل قريب.'));
else {
  try { root.replaceChildren(bookBrowser(await publishedBooks())); }
  catch (e) {
    console.error(e);
    // القواعد الخاصة بالكتب لسه مااتفعلتش على المشروع: نفس رسالة المكتبة الفاضية
    const pending = e.code === 'permission-denied';
    root.replaceChildren(h('p', { class: 'card center muted' }, pending ? 'الكتب هتتضاف هنا قريب.' : 'تعذر تحميل المكتبة دلوقتي، حاول تاني بعد شوية.'));
  }
}
