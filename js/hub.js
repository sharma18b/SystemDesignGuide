/* Problems hub, category pages and problem overview pages.
   Reads reading progress written by /js/generated-page.js:
   localStorage['sysdesign-progress'] = { "<slug>": ["01-problem-statement", ...] } (never written here). */
(function () {
  'use strict';

  var SECTIONS = [
    ['01-problem-statement', 'Problem Statement'], ['02-scale-constraints', 'Scale & Constraints'],
    ['03-architecture', 'Architecture'], ['04-database-design', 'Database Design'],
    ['05-api-design', 'API Design'], ['06-scaling-considerations', 'Scaling Considerations'],
    ['07-tradeoffs-alternatives', 'Trade-offs & Alternatives'], ['08-variations-followups', 'Variations & Follow-ups'],
    ['09-security-privacy', 'Security & Privacy'], ['10-interview-tips', 'Interview Tips']
  ];
  var IDS = SECTIONS.map(function (s) { return s[0]; });

  function getProgress() {
    try {
      var p = JSON.parse(localStorage.getItem('sysdesign-progress'));
      return p && typeof p === 'object' ? p : {};
    } catch (e) { return {}; }
  }
  var progress = getProgress();

  function readSet(slug) {
    var list = Array.isArray(progress[slug]) ? progress[slug] : [];
    return IDS.filter(function (id) { return list.indexOf(id) !== -1; });
  }
  function nextUnread(slug) {
    var read = readSet(slug);
    for (var i = 0; i < IDS.length; i++) if (read.indexOf(IDS[i]) === -1) return i;
    return -1;
  }
  function sectionUrl(slug, i) { return '/problems/' + slug + '/' + IDS[i] + '.html'; }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // ─── Rings + card CTAs (every page type) ───────────────────────────────────
  function paintCards() {
    $all('.ring[data-ring]').forEach(function (ring) {
      var slug = ring.getAttribute('data-ring');
      var read = readSet(slug);
      $all('.seg', ring).forEach(function (seg, i) { seg.classList.toggle('on', read.indexOf(IDS[i]) !== -1); });
      var n = read.length;
      $('.ring-n', ring).textContent = n;
      ring.classList.toggle('has-progress', n > 0);
      ring.setAttribute('aria-label', n === 0 ? 'Not started' : n === IDS.length ? 'Completed: all 10 sections read' : n + ' of 10 sections read');
    });
    $all('.pcard[data-slug]').forEach(function (card) {
      var slug = card.getAttribute('data-slug');
      var n = readSet(slug).length;
      var cta = $('.pcard-cta', card);
      var title = $('.pcard-title a', card).textContent;
      card.classList.toggle('is-done', n === IDS.length);
      card.classList.toggle('is-started', n > 0 && n < IDS.length);
      if (!cta) return;
      if (n === 0) {
        cta.innerHTML = 'Start<span class="sr-only"> ' + escapeHtml(title) + '</span> →';
        cta.href = sectionUrl(slug, 0);
      } else if (n < IDS.length) {
        var i = nextUnread(slug);
        cta.innerHTML = 'Continue<span class="sr-only"> ' + escapeHtml(title) + ': ' + SECTIONS[i][1] + '</span> →';
        cta.href = sectionUrl(slug, i);
      } else {
        cta.innerHTML = 'Review<span class="sr-only"> ' + escapeHtml(title) + '</span>';
        cta.href = '/problems/' + slug + '/';
      }
    });
  }
  function escapeHtml(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ─── Hub: resume banner ────────────────────────────────────────────────────
  function paintResume() {
    var box = $('#resume');
    if (!box) return;
    var cards = $all('#groups .pcard');
    var totalRead = 0, started = 0, best = null;
    cards.forEach(function (c) {
      var slug = c.getAttribute('data-slug'), n = readSet(slug).length;
      totalRead += n;
      if (n > 0) started++;
      if (n > 0 && n < IDS.length && (!best || n > best.n)) best = { slug: slug, n: n, title: $('.pcard-title a', c).textContent };
    });
    if (!totalRead) return;
    var html = '<p><strong>' + plural(totalRead, 'section', 'sections') + ' read</strong> <span class="mono">across ' + plural(started, 'problem', 'problems') + ' · ' + (cards.length * IDS.length - totalRead) + ' to go</span></p>';
    if (best) {
      var i = nextUnread(best.slug);
      html += '<a class="btn" href="' + sectionUrl(best.slug, i) + '">Continue ' + escapeHtml(best.title) + ': ' + SECTIONS[i][1] + ' →</a>';
    }
    box.innerHTML = html;
    box.hidden = false;
  }

  // ─── Hub: search, filters, sort, random ────────────────────────────────────
  function initHub() {
    var groupsEl = $('#groups');
    if (!groupsEl) return;
    var flat = $('#flat'), q = $('#q'), sort = $('#sort'), count = $('#count'), empty = $('#empty'), clear = $('#clear');
    var cards = $all('.pcard', groupsEl);
    var home = new Map(cards.map(function (c) { return [c, c.parentNode]; }));
    var LEVEL_RANK = { Beginner: 0, Intermediate: 1, Advanced: 2 };
    var state = { level: [], cat: [], tag: [] };

    // restore from URL (?level=Beginner&tag=sharding&q=chat&sort=short) so filtered views can be shared
    var params = new URLSearchParams(location.search);
    ['level', 'cat', 'tag'].forEach(function (k) { state[k] = params.getAll(k); });
    if (params.get('q')) q.value = params.get('q');
    if (params.get('sort') && $('option[value="' + params.get('sort') + '"]', sort)) sort.value = params.get('sort');

    $all('.chip[data-filter]').forEach(function (chip) {
      var k = chip.getAttribute('data-filter'), v = chip.getAttribute('data-value');
      chip.setAttribute('aria-pressed', state[k].indexOf(v) !== -1 ? 'true' : 'false');
      chip.addEventListener('click', function () {
        var list = state[k], at = list.indexOf(v);
        if (at === -1) list.push(v); else list.splice(at, 1);
        chip.setAttribute('aria-pressed', at === -1 ? 'true' : 'false');
        apply();
      });
    });
    var concepts = $('#concepts'), more = $('#more-concepts');
    if (more) more.addEventListener('click', function () {
      var open = concepts.classList.toggle('is-open');
      more.setAttribute('aria-expanded', open ? 'true' : 'false');
      more.textContent = open ? 'Fewer concepts' : 'More concepts';
    });
    q.addEventListener('input', apply);
    sort.addEventListener('change', apply);
    clear.addEventListener('click', function () {
      state = { level: [], cat: [], tag: [] };
      q.value = '';
      $all('.chip[data-filter]').forEach(function (c) { c.setAttribute('aria-pressed', 'false'); });
      apply();
      q.focus();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && document.activeElement !== q && !/input|textarea|select/i.test(document.activeElement.tagName)) {
        e.preventDefault(); q.focus();
      }
    });

    function matches(card) {
      var words = q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      var hay = card.getAttribute('data-title');
      if (words.some(function (w) { return hay.indexOf(w) === -1; })) return false;
      if (state.level.length && state.level.indexOf(card.getAttribute('data-level')) === -1) return false;
      if (state.cat.length && state.cat.indexOf(card.getAttribute('data-cat')) === -1) return false;
      if (state.tag.length) {
        var tags = card.getAttribute('data-tags').split(' ');
        if (!state.tag.some(function (t) { return tags.indexOf(t) !== -1; })) return false;
      }
      return true;
    }
    function num(c, a) { return +c.getAttribute(a); }
    function apply() {
      var visible = cards.filter(matches);
      var mode = sort.value;
      cards.forEach(function (c) { c.hidden = visible.indexOf(c) === -1; });
      if (mode === 'category') {
        cards.slice().sort(function (a, b) { return num(a, 'data-order') - num(b, 'data-order'); })
          .forEach(function (c) { home.get(c).appendChild(c); });
        $all('.cat-group', groupsEl).forEach(function (g) { g.hidden = !$all('.pcard', g).some(function (c) { return !c.hidden; }); });
        groupsEl.hidden = false; flat.hidden = true;
      } else {
        var score = {
          level: function (c) { return LEVEL_RANK[c.getAttribute('data-level')] * 1000 + num(c, 'data-minutes'); },
          short: function (c) { return num(c, 'data-minutes'); },
          progress: function (c) { // in progress first (most read first), then not started, completed last
            var n = readSet(c.getAttribute('data-slug')).length;
            return n === IDS.length ? 2000 : n > 0 ? 100 - n : 1000;
          }
        }[mode];
        visible.slice().sort(function (a, b) { return score(a) - score(b) || num(a, 'data-order') - num(b, 'data-order'); })
          .forEach(function (c) { flat.appendChild(c); });
        groupsEl.hidden = true; flat.hidden = false;
      }
      var filtered = q.value.trim() || state.level.length || state.cat.length || state.tag.length;
      count.textContent = filtered ? 'Showing ' + visible.length + ' of ' + cards.length + ' problems' : 'Showing all ' + cards.length + ' problems';
      empty.hidden = visible.length !== 0;
      clear.hidden = !filtered;

      var p = new URLSearchParams();
      if (q.value.trim()) p.set('q', q.value.trim());
      ['level', 'cat', 'tag'].forEach(function (k) { state[k].forEach(function (v) { p.append(k, v); }); });
      if (mode !== 'category') p.set('sort', mode);
      var qs = p.toString();
      history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
    }

    $('#random').addEventListener('click', function () {
      var pool = cards.filter(function (c) { return !c.hidden; });
      var fresh = pool.filter(function (c) { return readSet(c.getAttribute('data-slug')).length < IDS.length; });
      var from = fresh.length ? fresh : pool;
      if (!from.length) return;
      var pick = from[Math.floor(Math.random() * from.length)];
      location.href = '/problems/' + pick.getAttribute('data-slug') + '/';
    });

    apply();
  }

  // ─── Category page summary ────────────────────────────────────────────────
  function paintCategory() {
    var el = $('[data-cat-progress]');
    if (!el) return;
    var cards = $all('.pcard');
    var read = cards.reduce(function (sum, c) { return sum + readSet(c.getAttribute('data-slug')).length; }, 0);
    var done = cards.filter(function (c) { return readSet(c.getAttribute('data-slug')).length === IDS.length; }).length;
    el.textContent = read
      ? 'Your progress: ' + read + ' of ' + cards.length * IDS.length + ' sections read · ' + done + ' of ' + cards.length + ' problems completed'
      : '';
  }

  // ─── Problem overview page ────────────────────────────────────────────────
  function paintOverview() {
    var main = $('[data-problem]');
    if (!main) return;
    var slug = main.getAttribute('data-problem');
    var read = readSet(slug), next = nextUnread(slug);
    $all('[data-sec]').forEach(function (el) {
      var id = el.getAttribute('data-sec'), i = IDS.indexOf(id), isRead = read.indexOf(id) !== -1;
      el.classList.toggle('is-read', isRead);
      el.classList.toggle('is-next', i === next && read.length > 0);
      var sr = $('.srow-sr', el);
      if (sr) sr.textContent = isRead ? 'Read' : 'Not read';
      if (el.classList.contains('cell')) el.setAttribute('aria-label', 'Step ' + (i + 1) + ': ' + SECTIONS[i][1] + (isRead ? ' (read)' : ''));
    });
    var cta = $('#ov-cta'), status = $('#ov-status');
    if (read.length === 0) return;
    if (next === -1) {
      cta.textContent = 'Review from the start →';
      cta.href = sectionUrl(slug, 0);
      status.textContent = 'Completed: all 10 sections read. Try the practice questions next.';
    } else {
      cta.textContent = 'Continue with ' + SECTIONS[next][1] + ' →';
      cta.href = sectionUrl(slug, next);
      status.textContent = read.length + ' of 10 sections read';
    }
  }

  function run() {
    paintCards();
    paintResume();
    initHub();
    paintCategory();
    paintOverview();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  // progress can change in another tab (e.g. reading a section); keep the view in sync
  window.addEventListener('storage', function (e) {
    if (e.key === 'sysdesign-progress') { progress = getProgress(); paintCards(); paintCategory(); paintOverview(); }
  });
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) { progress = getProgress(); paintCards(); paintCategory(); paintOverview(); }
  });
})();
