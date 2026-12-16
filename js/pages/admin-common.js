import { session, h, $, errorText } from '../app.js';
export async function adminPage(render) {
  const ctx = await session('owner', 'login.html');
  const root = $('app');
  const draw = async () => {
    try {
      const nodes = await render(ctx, draw);
      root.className = 'stack';
      root.replaceChildren(...nodes.filter(Boolean));
    } catch (e) { console.error(e); root.replaceChildren(h('p', { class: 'card' }, errorText(e))); }
  };
  await draw();
}
export const select = (id, options, value, onchange, label) =>
  h('select', { id, onchange, 'aria-label': label }, Object.entries(options).map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
export function download(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
}
