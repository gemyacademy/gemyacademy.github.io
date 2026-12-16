/* أدوات المحتوى العام: الفيديوهات القصيرة والمكتبة المجانية (روابط خارجية فقط) */
import { h, safeUrl } from './app.js';

export const CATEGORIES = ['المبيعات', 'الإدارة', 'التسويق', 'التنمية البشرية والذاتية', 'عام'];
export const KINDS = { video: 'فيديو', pdf: 'ملف PDF', excel: 'ملف Excel', doc: 'مستند', link: 'رابط خارجي' };
export const ACCESS = { public: 'متاح لكل الزوار', members: 'للأعضاء المعتمدين في المكتبة' };

export function youtubeId(url) {
  const m = (url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:shorts\/|embed\/|live\/|watch\?(?:.*&)?v=))([\w-]{11})/);
  return m ? m[1] : '';
}
export function tiktokId(url) {
  const m = (url || '').match(/tiktok\.com\/(?:@[\w.-]+\/video|v|embed(?:\/v2)?)\/(\d{8,25})/);
  return m ? m[1] : '';
}
export const platform = (url) => youtubeId(url) ? 'youtube' : tiktokId(url) ? 'tiktok' : 'other';
export function thumbnailOf(item) {
  if (safeUrl(item.thumbnail)) return item.thumbnail;
  const id = youtubeId(item.url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
}
export function embedOf(url) {
  const y = youtubeId(url), t = tiktokId(url);
  if (y) return `https://www.youtube-nocookie.com/embed/${y}?autoplay=1&rel=0`;
  if (t) return `https://www.tiktok.com/embed/v2/${t}`;
  return '';
}
/* صورة مصغرة لفيديو TikTok من خدمة oEmbed العامة (لو متاحة) */
export async function tiktokThumbnail(url) {
  try {
    const r = await fetch('https://www.tiktok.com/oembed?url=' + encodeURIComponent(url), { signal: AbortSignal.timeout(4000) });
    const d = await r.json();
    return safeUrl(d.thumbnail_url) || '';
  } catch { return ''; }
}

export const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);

/* كارت فيديو: صورة + تشغيل داخل الصفحة + رابط للمنصة */
export function videoCard(v) {
  const src = thumbnailOf(v), embed = embedOf(v.url), vertical = /shorts\/|tiktok\.com/.test(v.url);
  const media = h('div', { class: 'thumb' + (vertical ? ' vertical' : '') });
  if (src) media.append(h('img', { src, alt: '', loading: 'lazy' }));
  const play = embed ? h('button', { type: 'button', class: 'btn outline', 'aria-label': 'تشغيل هنا: ' + v.title }, 'تشغيل هنا') : null;
  if (play) play.addEventListener('click', () => {
    media.replaceChildren(h('iframe', { src: embed, title: v.title, loading: 'lazy', allow: 'autoplay; encrypted-media; picture-in-picture', allowfullscreen: true }));
    play.remove();
  });
  return h('article', { class: 'card video', 'data-video': v.id || '' }, media,
    h('div', { class: 'video-body' }, h('span', { class: 'tag' }, v.category), h('h3', {}, v.title), v.description ? h('p', {}, v.description) : null,
      h('div', { class: 'row' }, play, safeUrl(v.url) ? h('a', { class: 'btn', href: v.url, target: '_blank', rel: 'noopener', 'aria-label': 'مشاهدة على المنصة: ' + v.title }, 'مشاهدة') : null)));
}

export function libraryCard(item) {
  return h('article', { class: 'card resource', 'data-item': item.id || '' },
    h('div', { class: 'row' }, h('span', { class: 'tag' }, item.category), h('span', { class: 'badge' }, KINDS[item.kind] || item.kind),
      item.access === 'members' ? h('span', { class: 'badge' }, 'للأعضاء') : null),
    h('h3', {}, item.title), item.description ? h('p', {}, item.description) : null,
    safeUrl(item.url) ? h('a', { class: 'btn', href: item.url, target: '_blank', rel: 'noopener' }, item.kind === 'video' ? 'مشاهدة' : item.kind === 'link' ? 'فتح الرابط' : 'فتح الملف') : null);
}

/* فلاتر تصنيف + بحث لقائمة كروت */
export function browser(items, card, { search = false, empty = 'مفيش محتوى لسه' } = {}) {
  let cat = '', q = '';
  const grid = h('div', { class: 'grid three' });
  const cats = [...new Set(items.map((i) => i.category).filter(Boolean))];
  const render = () => {
    const term = q.trim().toLowerCase();
    const shown = items.filter((i) => (!cat || i.category === cat) && (!term || [i.title, i.description, i.category].some((t) => (t || '').toLowerCase().includes(term))));
    grid.replaceChildren(...(shown.length ? shown.map(card) : [h('p', { class: 'card center muted' }, items.length ? 'مفيش نتايج مطابقة' : empty)]));
  };
  const buttons = [''].concat(cats).map((c) => {
    const b = h('button', { type: 'button', class: c ? 'btn outline' : 'btn', 'aria-pressed': String(!c) }, c || 'الكل');
    b.addEventListener('click', () => {
      cat = c;
      for (const o of buttons) { o.className = o === b ? 'btn' : 'btn outline'; o.setAttribute('aria-pressed', String(o === b)); }
      render();
    });
    return b;
  });
  render();
  return h('div', { class: 'stack' },
    search ? h('input', { type: 'search', class: 'search', placeholder: 'ابحث في المحتوى', 'aria-label': 'بحث في المحتوى', oninput: (e) => { q = e.target.value; render(); } }) : null,
    cats.length ? h('div', { class: 'filters', role: 'group', 'aria-label': 'التصنيف' }, buttons) : null, grid);
}
