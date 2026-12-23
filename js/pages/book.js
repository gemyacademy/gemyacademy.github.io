/* صفحة تفاصيل الكتاب وزر «اقرأ الكتاب» */
import { $, h, fa, auth, one, ref } from '../app.js';
import { getBook, coverOf, bookDate, sizeText, BOOK_ACCESS } from '../books.js';

const root = $('book-app');
const id = new URLSearchParams(location.search).get('id') || '';
const missing = () => root.replaceChildren(h('section', { class: 'card center' }, h('h1', {}, 'الكتاب ده مش متاح'),
  h('p', { class: 'muted' }, 'ممكن يكون اتشال أو الرابط غلط.'), h('a', { class: 'btn', href: 'books.html' }, 'رجوع للمكتبة')));

/* هل الزائر داخل بحساب نشط؟ (لكتب الأعضاء) */
const member = () => new Promise((resolve) => {
  const stop = fa.onAuthStateChanged(auth, async (user) => {
    stop();
    try { resolve(Boolean(user && (await one(ref('users', user.uid)))?.status === 'active')); } catch { resolve(false); }
  });
});

if (!window.GEMY_FIREBASE || !id) missing();
else {
  let book = null;
  try { book = await getBook(id); } catch (e) { console.error(e); }
  if (!book) missing();
  else {
    document.title = book.title + ' | GEMY Academy';
    const canRead = book.access === 'public' || await member();
    const facts = [['المؤلف', book.author], ['التصنيف', book.category], ['اللغة', book.language], ['تاريخ الإضافة', bookDate(book)],
      ['حجم الملف', book.fileSize ? sizeText(book.fileSize) : ''], ['الإتاحة', BOOK_ACCESS[book.access]]].filter((f) => f[1]);
    root.replaceChildren(
      h('section', { class: 'book-detail card' },
        coverOf(book, 'cover big'),
        h('div', { class: 'stack' },
          book.status !== 'published' ? h('p', { class: 'note' }, 'معاينة للإدارة: الكتاب ده مش منشور للزوار.') : null,
          h('h1', {}, book.title),
          h('dl', { class: 'facts' }, facts.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
          book.description ? h('p', {}, book.description) : null,
          h('div', { class: 'actions' },
            canRead && book.fileChunks ? h('a', { class: 'btn gold', id: 'read-book', href: 'reader.html?id=' + encodeURIComponent(book.id) }, 'اقرأ الكتاب') : null,
            !canRead ? h('a', { class: 'btn', href: 'login.html' }, 'ادخل حسابك عشان تقرأ') : null,
            !canRead ? h('a', { class: 'btn outline', href: 'register.html' }, 'سجّل عضوية مجانية') : null,
            h('a', { class: 'btn outline', href: 'books.html' }, 'رجوع للمكتبة')),
          h('p', { class: 'muted small' }, 'القراءة من داخل الموقع بس، ومفيش تنزيل للملف.'))));
  }
}
