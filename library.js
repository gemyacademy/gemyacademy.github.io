(function () {
  'use strict';
  var list = document.getElementById('videos');
  var filters = document.getElementById('filters');
  var empty = document.getElementById('empty');
  var videos = (window.GEMY_VIDEOS || []).filter(function (v) {
    return v && v.title && /^https:\/\//.test(v.url || '');
  });

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function thumbnail(v) {
    if (v.image) return v.image;
    var id = v.url.match(/(?:youtu\.be\/|youtube\.com\/(?:shorts\/|embed\/|watch\?(?:.*&)?v=))([\w-]{11})/);
    return id ? 'https://i.ytimg.com/vi/' + id[1] + '/hqdefault.jpg' : '';
  }

  function card(v) {
    var article = make('article', 'card video');
    var src = thumbnail(v), picture = make(src ? 'img' : 'div', 'thumb');
    if (src) { picture.src = src; picture.alt = ''; picture.loading = 'lazy'; }
    var body = make('div', 'video-body');
    var watch = make('a', 'btn', 'مشاهدة');
    watch.href = v.url; watch.target = '_blank'; watch.rel = 'noopener';
    watch.setAttribute('aria-label', 'مشاهدة: ' + v.title);
    [make('span', 'tag', v.category), make('h3', '', v.title), make('p', '', v.description), watch]
      .forEach(function (n) { body.appendChild(n); });
    article.appendChild(picture);
    article.appendChild(body);
    return article;
  }

  function render(category) {
    list.textContent = '';
    videos.filter(function (v) { return !category || v.category === category; })
      .forEach(function (v) { list.appendChild(card(v)); });
  }

  empty.hidden = videos.length > 0;
  var categories = videos.map(function (v) { return v.category; })
    .filter(function (c, i, all) { return c && all.indexOf(c) === i; });
  [''].concat(categories).forEach(function (category) {
    var button = make('button', category ? 'btn outline' : 'btn', category || 'الكل');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(!category));
    button.addEventListener('click', function () {
      Array.prototype.forEach.call(filters.children, function (other) {
        other.className = other === button ? 'btn' : 'btn outline';
        other.setAttribute('aria-pressed', String(other === button));
      });
      render(category);
    });
    filters.appendChild(button);
  });
  filters.hidden = videos.length === 0;
  render('');
})();
