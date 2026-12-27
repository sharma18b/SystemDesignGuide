/* Glossary: instant filter over terms and definitions. Content is static HTML;
   this script only hides non-matching entries and highlights matches. */
(function () {
  'use strict';
  document.addEventListener('DOMContentLoaded', function () {
    var input = document.getElementById('gl-filter');
    var count = document.getElementById('gl-count');
    var empty = document.getElementById('gl-empty');
    var terms = Array.prototype.slice.call(document.querySelectorAll('.gl-term'));
    var letters = Array.prototype.slice.call(document.querySelectorAll('.gl-section'));
    var total = terms.length;
    terms.forEach(function (t) {
      t._dt = t.querySelector('.gl-name');
      t._dd = t.querySelector('.gl-def');
      t._dtHTML = t._dt.innerHTML;
      t._ddHTML = t._dd.innerHTML;
      t._text = (t._dt.textContent + ' ' + (t.getAttribute('data-aka') || '') + ' ' + t._dd.textContent).toLowerCase();
    });

    function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    function mark(html, q) {
      if (!q) return html;
      var re = new RegExp('(' + esc(q) + ')', 'ig');
      // only touch text between tags
      return html.replace(/(^|>)([^<]+)/g, function (m, a, txt) { return a + txt.replace(re, '<mark class="gl-hit">$1</mark>'); });
    }

    function run() {
      var q = input.value.trim().toLowerCase();
      var shown = 0;
      terms.forEach(function (t) {
        var hit = !q || t._text.indexOf(q) !== -1;
        t.hidden = !hit;
        t._dt.innerHTML = hit && q ? mark(t._dtHTML, q) : t._dtHTML;
        t._dd.innerHTML = hit && q ? mark(t._ddHTML, q) : t._ddHTML;
        if (hit) shown++;
      });
      letters.forEach(function (sec) {
        sec.hidden = !sec.querySelector('.gl-term:not([hidden])');
      });
      count.textContent = q ? shown + ' of ' + total + ' terms match “' + input.value.trim() + '”' : total + ' terms';
      empty.hidden = shown !== 0;
      if (q) history.replaceState(null, '', '?q=' + encodeURIComponent(input.value.trim()));
      else if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    }

    var t;
    input.addEventListener('input', function () { clearTimeout(t); t = setTimeout(run, 80); });
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && document.activeElement !== input && !e.target.closest('input, textarea')) { e.preventDefault(); input.focus(); }
      else if (e.key === 'Escape' && document.activeElement === input) { input.value = ''; run(); }
    });
    var q = new URLSearchParams(location.search).get('q');
    if (q) input.value = q;
    run();
  });
})();
