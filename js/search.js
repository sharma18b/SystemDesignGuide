/**
 * Site-wide search palette.
 * - Adds a "Search" button to the page header (or a floating button when the page has no header).
 * - Opens with Ctrl/Cmd+K or "/" (ignored while typing in a field).
 * - Lazy-loads /data/search-index.json on first use. Everything runs in the browser; nothing is sent anywhere.
 * Index format: see tools/build-search-index.py.
 */
(function () {
  'use strict';
  if (window.__lsdSearch) return;
  window.__lsdSearch = true;

  var INDEX_URL = '/data/search-index.json';
  var RECENT_KEY = 'sysdesign-search-recent';
  var MAX_RESULTS = 30;
  var PER_GROUP = 8;
  var SUGGESTIONS = ['consistent hashing', 'idempotency key', 'rate limiter', 'sharding', 'CAP theorem', 'fan-out'];
  var GROUP_CLASS = ['problems', 'fundamentals', 'animations', 'tools'];
  var STOP = {};
  ('a an and are as at be by can do for from how i if in into is it its of on or so that the their them then there these ' +
   'they this to was we what when where which who why will with you your not no vs').split(' ').forEach(function (w) { STOP[w] = 1; });

  var isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  var state = { index: null, loading: null, error: false, open: false, results: [], active: -1, lastFocus: null, query: '' };
  var els = {};

  // ─── Index ──────────────────────────────────────────────────────────────────
  function tokenize(text) {
    return (text.toLowerCase().match(/[a-z0-9][a-z0-9_+\-]*[a-z0-9+]|[a-z0-9]/g) || []);
  }

  // Index-side tokens: compounds also yield their parts and joined form ('fan-out' -> fan, out, fanout).
  function indexTokens(text) {
    var out = [];
    tokenize(text).forEach(function (t) {
      out.push(t);
      if (/[-_]/.test(t)) {
        var parts = t.split(/[-_]+/).filter(function (x) { return x.length > 1; });
        out.push.apply(out, parts);
        if (parts.length > 1) out.push(parts.join(''));
      }
    });
    return out;
  }

  function loadIndex() {
    if (state.index) return Promise.resolve(state.index);
    if (state.loading) return state.loading;
    state.error = false;
    state.loading = fetch(INDEX_URL, { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(prepare)
      .catch(function (e) { state.error = true; state.loading = null; throw e; });
    return state.loading;
  }

  function addTo(map, key, id) {
    var list = map[key];
    if (!list) map[key] = [id];
    else if (list[list.length - 1] !== id) list.push(id);
  }

  function prepare(raw) {
    var docs = [], titleIdx = {}, crumbIdx = {}, problemIdx = {};
    raw.p.forEach(function (p) {
      docs.push({ url: p[0], title: p[1], crumb: p[2], group: p[3], snip: p[4], kind: 0 });
    });
    raw.s.forEach(function (s) {
      var page = docs[s[0]];
      var anchor = typeof s[1] === 'number' ? 'section-' + s[1] : s[1];
      docs.push({ url: page.url + '#' + anchor, title: s[2], crumb: page.crumb === page.title ? page.title : page.crumb,
        group: page.group, snip: s[3], kind: 1, page: s[0] });
    });
    docs.forEach(function (d, i) {
      d.titleLower = d.title.toLowerCase();
      d.titleFlat = d.titleLower.replace(/[^a-z0-9]+/g, '');
      // Problem name = first crumb segment ("Rate Limiter › Database Design" -> "rate limiter").
      d.problem = d.group === 0 && d.crumb.indexOf('›') > -1 ? d.crumb.split('›')[0].trim().toLowerCase() : '';
      d.problemTokens = d.problem ? tokenize(d.problem) : [];
      d.first = /\/01-[^/]+\.html$/.test(d.url) && d.kind === 0;
      indexTokens(d.title).forEach(function (t) { addTo(titleIdx, t, i); });
      indexTokens(d.crumb).forEach(function (t) { addTo(crumbIdx, t, i); });
      if (d.problem) indexTokens(d.problem).forEach(function (t) { addTo(problemIdx, t, i); });
    });
    var vocab = {};
    Object.keys(raw.t).forEach(function (t) { vocab[t] = 1; });
    Object.keys(titleIdx).forEach(function (t) { vocab[t] = 1; });
    state.index = { docs: docs, groups: raw.g, postingsRaw: raw.t, postings: {}, titleIdx: titleIdx, crumbIdx: crumbIdx, problemIdx: problemIdx,
      vocab: Object.keys(vocab).sort(), candCache: {} };
    return state.index;
  }

  function postings(tok) {
    var idx = state.index;
    if (idx.postings[tok]) return idx.postings[tok];
    var raw = idx.postingsRaw[tok];
    var out = [];
    if (raw) {
      var prev = 0;
      raw.split(',').forEach(function (b) { prev += parseInt(b, 36); out.push(prev); });
    }
    idx.postings[tok] = out;
    return out;
  }

  // Edit distance <= 1 (insert, delete, substitute, or adjacent swap).
  function withinOne(a, b) {
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    var i = 0;
    while (i < la && i < lb && a[i] === b[i]) i++;
    if (i === la || i === lb) return Math.abs(la - lb) <= 1;
    if (la === lb) {
      if (a.slice(i + 1) === b.slice(i + 1)) return true;
      return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
    }
    return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }

  // Vocabulary tokens that match a query term, with a weight: exact 1, prefix 0.75, typo 0.5.
  function candidates(term) {
    var idx = state.index;
    if (idx.candCache[term]) return idx.candCache[term];
    var out = [], vocab = idx.vocab;
    // Binary search to the first token >= term, then walk the prefix range.
    var lo = 0, hi = vocab.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (vocab[mid] < term) lo = mid + 1; else hi = mid; }
    for (var i = lo; i < vocab.length && vocab[i].lastIndexOf(term, 0) === 0 && out.length < 60; i++) {
      out.push([vocab[i], vocab[i] === term ? 1 : (term.length >= 2 ? 0.75 : 0)]);
    }
    if (term.length >= 4 && !(out.length && out[0][1] === 1)) {
      for (var j = 0; j < vocab.length; j++) {
        var v = vocab[j];
        if (v[0] !== term[0] && v[1] !== term[1]) continue;
        if (v !== term && withinOne(term, v)) out.push([v, 0.5]);
      }
    }
    idx.candCache[term] = out.filter(function (c) { return c[1] > 0; });
    return idx.candCache[term];
  }

  function search(query) {
    var idx = state.index;
    var q = query.trim().toLowerCase();
    if (!q) return { items: [], terms: [] };
    var terms = tokenize(q).filter(function (t) { return !STOP[t]; });
    if (!terms.length) terms = tokenize(q);
    if (!terms.length) return { items: [], terms: [] };

    var total = {}, hits = {}, strong = {}, matchedTokens = [];
    terms.forEach(function (term) {
      var best = {}, inTitle = {};
      candidates(term).forEach(function (c) {
        var tok = c[0], w = c[1];
        if (w >= 0.75) matchedTokens.push(tok); else if (matchedTokens.length < 40) matchedTokens.push(tok);
        (idx.titleIdx[tok] || []).forEach(function (d) { inTitle[d] = 1; if ((best[d] || 0) < 10 * w) best[d] = 10 * w; });
        // A section inside the named problem ("twitter" + "Fan-out Service") counts almost like a title hit.
        (idx.problemIdx[tok] || []).forEach(function (d) { inTitle[d] = 1; if ((best[d] || 0) < 7 * w) best[d] = 7 * w; });
        (idx.crumbIdx[tok] || []).forEach(function (d) { if ((best[d] || 0) < 3 * w) best[d] = 3 * w; });
        postings(tok).forEach(function (d) {
          var bw = (idx.docs[d].kind === 0 ? 1.5 : 2.5) * w;
          if ((best[d] || 0) < bw) best[d] = bw;
        });
      });
      Object.keys(best).forEach(function (d) {
        total[d] = (total[d] || 0) + best[d];
        hits[d] = (hits[d] || 0) + 1;
        if (inTitle[d]) strong[d] = (strong[d] || 0) + 1;
      });
    });

    var need = terms.length;
    var qFlat = q.replace(/[^a-z0-9]+/g, '');
    var ids = Object.keys(total).filter(function (d) { return hits[d] === need; });
    if (!ids.length && need > 1) {
      var most = 0;
      Object.keys(hits).forEach(function (d) { if (hits[d] > most) most = hits[d]; });
      ids = Object.keys(total).filter(function (d) { return hits[d] === most; });
    }
    var scored = ids.map(function (d) {
      var doc = idx.docs[d], s = total[d] + 2 * (strong[d] || 0);
      // Phrase match on the title, ignoring spaces/hyphens so "fanout", "fan out" and "Fan-out" agree.
      if (qFlat) {
        if (doc.titleFlat === qFlat) s += 25;
        else if (doc.titleFlat.indexOf(qFlat) === 0) s += 14;
        else if (doc.titleFlat.indexOf(qFlat) > -1) s += 9;
      }
      if (doc.kind === 0) s += 1.5;
      // The query names a problem ("rate limiter", "uber"): surface that problem's own pages first.
      if (doc.problemTokens.length && terms.every(function (t) {
        return doc.problemTokens.some(function (p) { return p.lastIndexOf(t, 0) === 0 || (t.length >= 4 && withinOne(t, p)); });
      })) s += doc.kind === 0 ? (doc.first ? 30 : 18) : 6;
      if (doc.group === 1 || doc.group === 2) s += 0.5; // concept pages first on ties
      if (/^interview talking points$|^overview$|^summary$/i.test(doc.title)) s -= 3;
      return { id: +d, doc: doc, score: s };
    }).sort(function (a, b) { return b.score - a.score || a.id - b.id; });

    // Collapse: a page and its own sections shouldn't flood the list.
    var perPage = {}, out = [];
    for (var i = 0; i < scored.length && out.length < MAX_RESULTS; i++) {
      var r = scored[i], key = r.doc.kind === 0 ? r.id : r.doc.page;
      perPage[key] = (perPage[key] || 0) + 1;
      if (perPage[key] > 3) continue;
      out.push(r);
    }
    return { items: out, terms: terms, tokens: matchedTokens };
  }

  // ─── Recent searches ────────────────────────────────────────────────────────
  function getRecent() {
    try { var v = JSON.parse(localStorage.getItem(RECENT_KEY)); return Array.isArray(v) ? v.slice(0, 6) : []; }
    catch (e) { return []; }
  }
  function saveRecent(q) {
    q = q.trim();
    if (!q) return;
    try {
      var list = getRecent().filter(function (x) { return x.toLowerCase() !== q.toLowerCase(); });
      list.unshift(q);
      localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6)));
    } catch (e) { /* storage unavailable: ignore */ }
  }
  function clearRecent() {
    try { localStorage.removeItem(RECENT_KEY); } catch (e) { /* ignore */ }
  }

  // ─── Rendering ──────────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // Builds text with <mark> around words that start with a matched token. Uses DOM nodes, never innerHTML.
  function highlight(text, re) {
    var frag = document.createDocumentFragment();
    if (!re) { frag.appendChild(document.createTextNode(text)); return frag; }
    var last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      var start = m.index + m[1].length;
      if (start > last) frag.appendChild(document.createTextNode(text.slice(last, start)));
      frag.appendChild(el('mark', null, m[2]));
      last = start + m[2].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    return frag;
  }

  function buildHighlighter(res) {
    var words = (res.tokens || []).concat(res.terms || []);
    var seen = {}, uniq = [];
    words.forEach(function (w) { if (w && !seen[w]) { seen[w] = 1; uniq.push(w); } });
    if (!uniq.length) return null;
    uniq.sort(function (a, b) { return b.length - a.length; });
    return new RegExp('(^|[^a-z0-9])(' + uniq.slice(0, 40).map(escapeRe).join('|') + ')', 'gi');
  }

  function setStatus(text) {
    els.status.textContent = text;
  }

  function renderEmpty() {
    els.list.innerHTML = '';
    state.results = [];
    state.active = -1;
    var recent = getRecent();
    var items = recent.length ? recent : SUGGESTIONS;
    var head = el('li', 'lsd-s-group');
    head.setAttribute('role', 'presentation');
    head.appendChild(el('span', null, recent.length ? 'Recent searches' : 'Try searching for'));
    if (recent.length) {
      var clear = el('button', 'lsd-s-clear', 'Clear');
      clear.type = 'button';
      clear.addEventListener('click', function () { clearRecent(); renderEmpty(); els.input.focus(); });
      head.appendChild(clear);
    }
    els.list.appendChild(head);
    items.forEach(function (q, i) {
      var li = el('li', 'lsd-s-option lsd-s-option--query');
      li.id = 'lsd-s-opt-' + i;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.appendChild(el('span', 'lsd-s-qicon', recent.length ? '↺' : '→'));
      li.appendChild(el('span', 'lsd-s-title', q));
      li.addEventListener('mousedown', function (e) { e.preventDefault(); });
      li.addEventListener('click', function () { runQuery(q, true); });
      els.list.appendChild(li);
      state.results.push({ query: q, node: li });
    });
    els.input.setAttribute('aria-expanded', 'true');
    setStatus(recent.length ? recent.length + ' recent searches' : '');
  }

  function renderResults(res) {
    var idx = state.index;
    els.list.innerHTML = '';
    state.results = [];
    state.active = -1;
    if (!res.items.length) {
      var li = el('li', 'lsd-s-empty');
      li.setAttribute('role', 'presentation');
      li.appendChild(el('strong', null, 'No matches for “' + state.query.trim() + '”.'));
      li.appendChild(el('span', null, 'Check the spelling, or try a broader term such as “cache” or “queue”.'));
      els.list.appendChild(li);
      setStatus('No results');
      return;
    }
    var re = buildHighlighter(res);
    // Order groups by their best result, keep result order inside a group.
    var groups = {}, order = [];
    res.items.forEach(function (r) {
      var g = r.doc.group;
      if (!groups[g]) { groups[g] = []; order.push(g); }
      if (groups[g].length < PER_GROUP) groups[g].push(r);
    });
    var n = 0;
    order.forEach(function (g) {
      var head = el('li', 'lsd-s-group lsd-s-group--' + GROUP_CLASS[g]);
      head.setAttribute('role', 'presentation');
      head.appendChild(el('span', null, idx.groups[g]));
      els.list.appendChild(head);
      groups[g].forEach(function (r) {
        var d = r.doc;
        var li = el('li', 'lsd-s-option lsd-s-option--' + GROUP_CLASS[g]);
        li.id = 'lsd-s-opt-' + n;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        var a = el('a', 'lsd-s-link');
        a.href = d.url;
        a.tabIndex = -1;
        var top = el('span', 'lsd-s-top');
        var title = el('span', 'lsd-s-title');
        title.appendChild(highlight(d.title, re));
        top.appendChild(title);
        if (d.kind === 1) top.appendChild(el('span', 'lsd-s-kind', 'Section'));
        a.appendChild(top);
        if (d.crumb && d.crumb !== d.title) a.appendChild(el('span', 'lsd-s-crumb', d.crumb));
        if (d.snip) {
          var snip = el('span', 'lsd-s-snip');
          snip.appendChild(highlight(d.snip, re));
          a.appendChild(snip);
        }
        a.addEventListener('click', function (e) {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) { saveRecent(state.query); return; }
          e.preventDefault();
          go(d.url, false);
        });
        li.appendChild(a);
        li.addEventListener('mousemove', function () { setActive(state.results.indexOf(entry)); });
        var entry = { doc: d, node: li };
        state.results.push(entry);
        els.list.appendChild(li);
        n++;
      });
    });
    setActive(0);
    setStatus(n + (n === 1 ? ' result' : ' results'));
  }

  function setActive(i) {
    if (!state.results.length) return;
    if (i < 0) i = state.results.length - 1;
    if (i >= state.results.length) i = 0;
    if (state.active > -1 && state.results[state.active]) {
      state.results[state.active].node.classList.remove('is-active');
      state.results[state.active].node.setAttribute('aria-selected', 'false');
    }
    state.active = i;
    var node = state.results[i].node;
    node.classList.add('is-active');
    node.setAttribute('aria-selected', 'true');
    els.input.setAttribute('aria-activedescendant', node.id);
    var list = els.list, top = node.offsetTop, bottom = top + node.offsetHeight;
    if (top < list.scrollTop + 28) list.scrollTop = Math.max(0, top - 28);
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }

  function go(url, newTab) {
    saveRecent(state.query);
    if (newTab) { window.open(url, '_blank', 'noopener'); return; }
    var target = new URL(url, location.href);
    var samePage = target.pathname === location.pathname;
    close(false);
    if (samePage && target.hash) {
      location.hash = target.hash;
      var t = document.getElementById(target.hash.slice(1));
      if (t) t.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    } else {
      location.href = url;
    }
  }

  var timer = null;
  function onInput() {
    clearTimeout(timer);
    timer = setTimeout(function () { runQuery(els.input.value, false); }, 60);
  }

  function runQuery(q, fromSuggestion) {
    if (fromSuggestion) { els.input.value = q; }
    state.query = q;
    if (!q.trim()) { renderEmpty(); return; }
    if (!state.index) {
      setStatus('Loading search index…');
      renderMessage('Loading search index…');
      loadIndex().then(function () { if (state.query === q) renderResults(search(q)); })
        .catch(function () { renderMessage('Search index couldn’t load. Check your connection, then close and reopen search.'); });
      return;
    }
    renderResults(search(q));
  }

  function renderMessage(text) {
    els.list.innerHTML = '';
    state.results = [];
    state.active = -1;
    var li = el('li', 'lsd-s-empty');
    li.setAttribute('role', 'presentation');
    li.appendChild(el('span', null, text));
    els.list.appendChild(li);
  }

  // ─── Dialog ─────────────────────────────────────────────────────────────────
  function build() {
    var root = el('div', 'lsd-search');
    root.hidden = true;
    root.innerHTML =
      '<div class="lsd-s-backdrop" data-close></div>' +
      '<div class="lsd-s-panel" role="dialog" aria-modal="true" aria-labelledby="lsd-s-label">' +
        '<div class="lsd-s-bar">' +
          '<svg class="lsd-s-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg>' +
          '<label id="lsd-s-label" for="lsd-s-input" class="lsd-s-sr">Search problems, fundamentals and animations</label>' +
          '<input id="lsd-s-input" class="lsd-s-input" type="text" role="combobox" autocomplete="off" autocapitalize="off" spellcheck="false" ' +
            'aria-autocomplete="list" aria-expanded="false" aria-controls="lsd-s-list" placeholder="Search topics, e.g. consistent hashing">' +
          '<button type="button" class="lsd-s-close" data-close aria-label="Close search"><kbd>Esc</kbd></button>' +
        '</div>' +
        '<ul id="lsd-s-list" class="lsd-s-list" role="listbox" aria-label="Search results"></ul>' +
        '<div class="lsd-s-foot" aria-hidden="true">' +
          '<span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span>' +
          '<span><kbd>' + (isMac ? '⌘' : 'Ctrl') + '</kbd><kbd>Enter</kbd> new tab</span>' +
        '</div>' +
        '<div class="lsd-s-sr" role="status" aria-live="polite"></div>' +
      '</div>';
    document.body.appendChild(root);
    els.root = root;
    els.panel = root.querySelector('.lsd-s-panel');
    els.input = root.querySelector('.lsd-s-input');
    els.list = root.querySelector('.lsd-s-list');
    els.status = root.querySelector('[role="status"]');
    root.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) close(true); });
    els.input.addEventListener('input', onInput);
    els.input.addEventListener('keydown', onKeydown);
    els.panel.addEventListener('keydown', trapTab);
  }

  function onKeydown(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(state.active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(state.active - 1); }
    else if (e.key === 'Home' && e.ctrlKey) { e.preventDefault(); setActive(0); }
    else if (e.key === 'End' && e.ctrlKey) { e.preventDefault(); setActive(state.results.length - 1); }
    else if (e.key === 'Enter') {
      var r = state.results[state.active];
      if (!r) return;
      e.preventDefault();
      if (r.query) runQuery(r.query, true);
      else go(r.doc.url, e.metaKey || e.ctrlKey);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (els.input.value) { els.input.value = ''; runQuery('', false); }
      else close(true);
    }
  }

  function trapTab(e) {
    if (e.key !== 'Tab') return;
    var f = Array.prototype.filter.call(els.panel.querySelectorAll('input, button'), function (n) { return !n.disabled && n.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function open() {
    if (!els.root) build();
    if (state.open) { els.input.focus(); els.input.select(); return; }
    state.open = true;
    state.lastFocus = document.activeElement;
    els.root.hidden = false;
    document.documentElement.classList.add('lsd-s-locked');
    requestAnimationFrame(function () { els.root.classList.add('is-open'); });
    els.input.focus();
    if (els.input.value.trim()) { els.input.select(); runQuery(els.input.value, false); } else renderEmpty();
    loadIndex().catch(function () { if (state.query.trim()) renderMessage('Search index couldn’t load. Check your connection, then close and reopen search.'); });
  }

  function close(restoreFocus) {
    if (!state.open) return;
    state.open = false;
    els.root.classList.remove('is-open');
    els.root.hidden = true;
    els.input.setAttribute('aria-expanded', 'false');
    els.input.removeAttribute('aria-activedescendant');
    document.documentElement.classList.remove('lsd-s-locked');
    if (restoreFocus && state.lastFocus && state.lastFocus.focus) state.lastFocus.focus();
  }

  // ─── Trigger button + shortcuts ─────────────────────────────────────────────
  function isTyping(t) {
    if (!t) return false;
    var tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  function makeTrigger(floating) {
    var b = el('button', 'lsd-search-trigger' + (floating ? ' lsd-search-trigger--floating' : ''));
    b.type = 'button';
    b.setAttribute('aria-label', 'Search the site');
    b.setAttribute('aria-keyshortcuts', isMac ? 'Meta+K /' : 'Control+K /');
    b.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">' +
      '<circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg>' +
      '<span class="lsd-search-trigger__label">Search</span>' +
      '<kbd class="lsd-search-trigger__kbd" aria-hidden="true">' + (isMac ? '⌘K' : 'Ctrl K') + '</kbd>';
    b.addEventListener('click', open);
    // Warm the index when the user shows intent.
    var warm = function () { loadIndex().catch(function () {}); };
    b.addEventListener('pointerenter', warm, { once: true });
    b.addEventListener('focus', warm, { once: true });
    return b;
  }

  function mountTrigger() {
    var slot = document.querySelector('[data-search-slot]');
    if (slot) { slot.appendChild(makeTrigger(false)); return; }
    var gen = document.querySelector('.gen-nav-actions');
    if (gen) { gen.insertBefore(makeTrigger(false), gen.firstChild); return; }
    // Known headers across the site; [data-search-slot] above lets any page choose the spot explicitly.
    var nav = document.querySelector('.h-nav .h-wrap, .hub-nav, .nav-actions, .navbar .nav-links, .page-nav, .navbar-inner');
    if (nav) { var t = makeTrigger(false); t.classList.add('lsd-search-trigger--end'); nav.appendChild(t); return; }
    if (window.self !== window.top) return; // embedded animations: no floating button
    document.body.appendChild(makeTrigger(true));
  }

  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (k === 'k' || k === 'K')) {
      e.preventDefault();
      if (state.open) close(true); else open();
    } else if (k === '/' && !state.open && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) {
      e.preventDefault();
      open();
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountTrigger);
  else mountTrigger();

  window.LSDSearch = { open: open, close: function () { close(true); } };
})();
