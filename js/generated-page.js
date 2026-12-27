/**
 * Generated page interactivity (problem sections and fundamentals guides).
 * All enhancements are applied at runtime to the static HTML.
 *
 * - Reading progress bar and nav shadow
 * - Section progress (localStorage 'sysdesign-progress'), sidebar rail, "Mark as complete" card
 * - Contents drawer (section list + on-page headings) for small screens
 * - TOC scroll-spy, heading anchor links, back-to-top with time remaining
 * - Collapsible long code blocks, scrollable tables, blockquote callouts
 * - Keyboard shortcuts with a "?" help overlay
 * - Related problems
 *
 * Progress format (shared with other pages, do not change):
 *   { "<problem-slug>": ["01-problem-statement", "02-scale-constraints", ...] }
 */
(function () {
  'use strict';

  // Dark theme only.
  document.documentElement.setAttribute('data-theme', 'dark');
  document.body.setAttribute('data-theme', 'dark');

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 'instant' rather than 'auto': the site CSS sets html { scroll-behavior: smooth }.
  var scrollBehavior = reduceMotion ? 'instant' : 'smooth';
  var STORAGE_KEY = 'sysdesign-progress';
  var article = document.querySelector('.gen-article');
  var pathMatch = location.pathname.match(/\/problems\/([^/]+)\/(\d{2}-[^/.]+)/);
  var problem = pathMatch ? pathMatch[1] : null;
  var file = pathMatch ? pathMatch[2] : null;

  // ─── Helpers ──────────────────────────────────────────────────────────────
  function el(tag, attrs, html) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (html != null) n.innerHTML = html;
    return n;
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function isTyping(t) {
    if (!t) return false;
    var tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  var toast = (function () {
    var node = el('div', { class: 'gen-toast', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(node);
    var timer;
    return function (msg) {
      node.textContent = msg;
      node.classList.add('is-visible');
      clearTimeout(timer);
      timer = setTimeout(function () { node.classList.remove('is-visible'); }, 1800);
    };
  })();

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = el('textarea', { readonly: '', 'aria-hidden': 'true' });
      ta.value = text;
      ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy') ? resolve() : reject(); } catch (e) { reject(e); }
      ta.remove();
    });
  }

  // ─── Reading progress bar + nav shadow ────────────────────────────────────
  var bar = document.getElementById('reading-progress-bar');
  var nav = document.getElementById('gen-nav');
  var scrollHandlers = [];
  var ticking = false;
  function scrollFraction() {
    var h = document.documentElement.scrollHeight - window.innerHeight;
    return h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 1;
  }
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var f = scrollFraction();
      if (bar) bar.style.width = (f * 100) + '%';
      if (nav) nav.classList.toggle('scrolled', window.scrollY > 10);
      scrollHandlers.forEach(function (fn) { fn(f); });
    });
  }, { passive: true });

  // ─── Copy code button (called from inline onclick in the HTML) ────────────
  window.copyCode = function (btn) {
    var code = btn.closest('.code-block') && btn.closest('.code-block').querySelector('code');
    if (!code) return;
    copyText(code.textContent).then(function () {
      btn.textContent = 'Copied';
      btn.classList.add('copied');
      setTimeout(function () { btn.textContent = 'Copy'; btn.classList.remove('copied'); }, 2000);
    }, function () { toast('Copy failed. Select the code and copy it manually.'); });
  };

  // ─── Section progress ─────────────────────────────────────────────────────
  var progressApi = (function () {
    function load() {
      try {
        var p = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return p && typeof p === 'object' ? p : {};
      } catch (e) { return {}; }
    }
    function save(p) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); } catch (e) { /* storage full or blocked */ }
    }
    function readList() {
      var p = load();
      return Array.isArray(p[problem]) ? p[problem] : [];
    }
    function set(done) {
      var p = load();
      var list = Array.isArray(p[problem]) ? p[problem] : [];
      var i = list.indexOf(file);
      if (done && i === -1) list.push(file);
      if (!done && i !== -1) list.splice(i, 1);
      p[problem] = list;
      save(p);
      document.dispatchEvent(new CustomEvent('sysdesign:progress'));
    }
    return { readList: readList, set: set };
  })();

  var sections = Array.prototype.map.call(document.querySelectorAll('.gen-sidebar-files .sidebar-file'), function (a) {
    var m = (a.getAttribute('href') || '').match(/(\d{2}-[^/.]+)\.html/);
    var label = a.querySelector('span:last-child');
    return { href: a.getAttribute('href'), id: m ? m[1] : null, title: label ? label.textContent.trim() : a.textContent.trim(), link: a };
  }).filter(function (s) { return s.id; });

  function railHtml(readList, currentId) {
    return sections.map(function (s, i) {
      var cls = 'gen-rail-seg' + (readList.indexOf(s.id) !== -1 ? ' is-done' : '') + (s.id === currentId ? ' is-current' : '');
      return '<a class="' + cls + '" href="' + esc(s.href) + '" title="' + (i + 1) + '. ' + esc(s.title) +
        (readList.indexOf(s.id) !== -1 ? ' (completed)' : '') + '"><span class="sr-only">' + (i + 1) + '. ' + esc(s.title) +
        (readList.indexOf(s.id) !== -1 ? ', completed' : '') + '</span></a>';
    }).join('');
  }

  if (problem && sections.length) {
    // Sidebar: progress rail + count under the problem title.
    var sideHeader = document.querySelector('.gen-sidebar-header');
    var sideProgress = el('div', { class: 'gen-side-progress' });
    if (sideHeader) sideHeader.appendChild(sideProgress);

    // End-of-article completion card.
    var idx = sections.findIndex(function (s) { return s.id === file; });
    var next = sections[idx + 1];
    var card = el('section', { class: 'gen-complete', 'aria-label': 'Section progress' });
    var pagination = document.querySelector('.gen-pagination');
    if (pagination) pagination.parentNode.insertBefore(card, pagination);

    // If the reader marks this part as not done, don't auto-mark it again during this visit.
    var userUnmarked = false;

    var render = function () {
      var list = progressApi.readList();
      var done = list.indexOf(file) !== -1;
      var count = sections.filter(function (s) { return list.indexOf(s.id) !== -1; }).length;

      sideProgress.innerHTML =
        '<div class="gen-rail" aria-hidden="false">' + railHtml(list, file) + '</div>' +
        '<div class="gen-side-count">' + count + ' of ' + sections.length + ' sections done</div>';

      sections.forEach(function (s) {
        var icon = s.link.querySelector('.sidebar-file-icon');
        var isDone = list.indexOf(s.id) !== -1;
        s.link.classList.toggle('is-read', isDone);
        if (icon && !s.link.classList.contains('active')) icon.textContent = isDone ? '✓' : '○';
      });

      card.classList.toggle('is-done', done);
      card.innerHTML =
        '<div class="gen-complete-head">' +
          '<span class="gen-complete-step">Part ' + (idx + 1) + ' of ' + sections.length + '</span>' +
          '<span class="gen-complete-count">' + count + '/' + sections.length + ' done</span>' +
        '</div>' +
        '<div class="gen-rail gen-rail--wide">' + railHtml(list, file) + '</div>' +
        '<div class="gen-complete-actions">' +
          '<button type="button" class="gen-complete-btn" aria-pressed="' + done + '">' +
            (done ? '<span aria-hidden="true">✓</span> Completed' : 'Mark as complete') +
          '</button>' +
          (done ? '<span class="gen-complete-hint">Select again to mark as not done.</span>' : '') +
          (next ? '<a class="gen-complete-next" href="' + esc(next.href) + '">Next: ' + esc(next.title) + ' <span aria-hidden="true">→</span></a>'
                : (count === sections.length ? '<span class="gen-complete-all">You have finished all ' + sections.length + ' parts.</span>' : '')) +
        '</div>';
      card.querySelector('.gen-complete-btn').addEventListener('click', toggleComplete);
    };

    var toggleComplete = function () {
      var done = progressApi.readList().indexOf(file) !== -1;
      progressApi.set(!done);
      userUnmarked = done;
      toast(done ? 'Marked as not done' : 'Marked as complete');
      var btn = card.querySelector('.gen-complete-btn');
      if (btn) btn.focus();
    };
    window.__sysdesignToggleComplete = toggleComplete;

    document.addEventListener('sysdesign:progress', render);
    window.addEventListener('storage', function (e) { if (e.key === STORAGE_KEY) render(); });
    render();

    // Auto-mark as read once the reader reaches the end of the article.
    var autoMarked = progressApi.readList().indexOf(file) !== -1;
    var maybeAutoMark = function () {
      if (autoMarked || userUnmarked) return;
      var r = card.getBoundingClientRect();
      if (r.top < window.innerHeight) {
        autoMarked = true;
        progressApi.set(true);
      }
    };
    scrollHandlers.push(maybeAutoMark);
    if (document.documentElement.scrollHeight <= window.innerHeight + 100) setTimeout(maybeAutoMark, 3000);
  }

  // ─── Headings: anchors + scroll offset ────────────────────────────────────
  var headings = article ? Array.prototype.slice.call(article.querySelectorAll('h2[id], h3[id]')) : [];
  headings.forEach(function (h) {
    var a = el('a', { class: 'heading-anchor', href: '#' + h.id, 'aria-label': 'Copy link to section: ' + h.textContent.trim() }, '#');
    a.addEventListener('click', function (e) {
      e.preventDefault();
      var url = location.href.split('#')[0] + '#' + h.id;
      history.replaceState(null, '', '#' + h.id);
      h.scrollIntoView({ behavior: scrollBehavior, block: 'start' });
      copyText(url).then(function () { toast('Link copied'); }, function () { toast('Link updated in the address bar'); });
    });
    h.appendChild(a);
  });

  // ─── TOC scroll-spy ───────────────────────────────────────────────────────
  var tocNav = document.querySelector('.gen-toc .gen-toc-nav');
  var tocLinks = tocNav ? Array.prototype.slice.call(tocNav.querySelectorAll('.toc-link')) : [];
  var spyTargets = tocLinks.map(function (l) {
    var id = (l.getAttribute('href') || '').slice(1);
    return { link: l, el: id ? document.getElementById(id) : null };
  }).filter(function (t) { return t.el; });

  function currentHeadingIndex() {
    var y = 96; // fixed nav + breathing room
    var cur = -1;
    for (var i = 0; i < spyTargets.length; i++) {
      if (spyTargets[i].el.getBoundingClientRect().top - y <= 0) cur = i; else break;
    }
    return cur;
  }

  var lastActive = null;
  function updateSpy() {
    if (!spyTargets.length) return;
    var i = currentHeadingIndex();
    var active = i >= 0 ? spyTargets[i].link : null;
    if (active === lastActive) return;
    if (lastActive) { lastActive.classList.remove('toc-link--active'); lastActive.removeAttribute('aria-current'); }
    if (active) {
      active.classList.add('toc-link--active');
      active.setAttribute('aria-current', 'location');
      var toc = document.getElementById('gen-toc');
      if (toc && toc.scrollHeight > toc.clientHeight) {
        var lr = active.getBoundingClientRect(), tr = toc.getBoundingClientRect();
        if (lr.top < tr.top + 40 || lr.bottom > tr.bottom - 40) toc.scrollTop += lr.top - tr.top - tr.height / 3;
      }
    }
    lastActive = active;
    drawerSync();
  }
  scrollHandlers.push(updateSpy);
  updateSpy();

  function goToHash(hash) {
    var target = hash && document.getElementById(hash.slice(1));
    if (!target) return false;
    target.scrollIntoView({ behavior: scrollBehavior, block: 'start' });
    history.replaceState(null, '', hash);
    return true;
  }

  if (tocNav) {
    tocNav.addEventListener('click', function (e) {
      var link = e.target.closest('.toc-link');
      if (link && goToHash(link.getAttribute('href'))) e.preventDefault();
    });
  }

  // ─── Contents drawer ──────────────────────────────────────────────────────
  var toggleBtn = document.getElementById('toc-toggle');
  var drawer, drawerPanel, drawerTocLinks = [], lastFocus = null;

  function buildDrawer() {
    drawer = el('div', { class: 'gen-drawer', id: 'gen-drawer', hidden: '' });
    var sideHeader = document.querySelector('.gen-sidebar-header');
    var sideFiles = document.querySelector('.gen-sidebar-files');
    var problemTitle = sideHeader && sideHeader.querySelector('.gen-sidebar-title');
    var back = sideHeader && sideHeader.querySelector('.gen-sidebar-back');

    var html = '<div class="gen-drawer-backdrop" data-close></div>' +
      '<div class="gen-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="gen-drawer-title" tabindex="-1">' +
        '<div class="gen-drawer-head">' +
          '<h2 id="gen-drawer-title">' + esc(problemTitle ? problemTitle.childNodes[0].textContent.trim() : 'Contents') + '</h2>' +
          '<button type="button" class="gen-drawer-close" data-close aria-label="Close contents">' +
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="gen-drawer-body">';
    if (back) html += '<a class="gen-drawer-back" href="' + esc(back.getAttribute('href')) + '">' + esc(back.textContent.trim()) + '</a>';
    if (sideFiles && sections.length) {
      html += '<div class="gen-drawer-label">Sections</div><div class="gen-drawer-progress"></div><nav class="gen-drawer-files" aria-label="Sections">' +
        sections.map(function (s, i) {
          return '<a href="' + esc(s.href) + '" class="gen-drawer-file' + (s.id === file ? ' is-current' : '') + '"' +
            (s.id === file ? ' aria-current="page"' : '') + ' data-id="' + esc(s.id) + '"><span class="gen-drawer-num">' + (i + 1) + '</span><span>' + esc(s.title) + '</span></a>';
        }).join('') + '</nav>';
    }
    if (tocLinks.length) {
      html += '<div class="gen-drawer-label">On this page</div><nav class="gen-drawer-toc" aria-label="On this page">' +
        tocLinks.map(function (l) {
          return '<a href="' + esc(l.getAttribute('href')) + '" class="gen-drawer-toc-link' + (l.classList.contains('toc-link--sub') ? ' is-sub' : '') + '">' + esc(l.textContent.trim()) + '</a>';
        }).join('') + '</nav>';
    }
    html += '</div></div>';
    drawer.innerHTML = html;
    document.body.appendChild(drawer);
    drawerPanel = drawer.querySelector('.gen-drawer-panel');
    drawerTocLinks = Array.prototype.slice.call(drawer.querySelectorAll('.gen-drawer-toc-link'));

    drawer.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) { closeDrawer(); return; }
      var tl = e.target.closest('.gen-drawer-toc-link');
      if (tl) { e.preventDefault(); closeDrawer(false); goToHash(tl.getAttribute('href')); }
    });
    drawer.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); closeDrawer(); }
      if (e.key === 'Tab') trapFocus(e, drawerPanel);
    });
  }

  function drawerSync() {
    if (!drawer || drawer.hidden) return;
    var i = currentHeadingIndex();
    drawerTocLinks.forEach(function (l, j) { l.classList.toggle('is-active', j === i); });
    var dp = drawer.querySelector('.gen-drawer-progress');
    if (dp && problem) dp.innerHTML = '<div class="gen-rail gen-rail--wide">' + railHtml(progressApi.readList(), file) + '</div>';
    var list = problem ? progressApi.readList() : [];
    drawer.querySelectorAll('.gen-drawer-file').forEach(function (a) {
      a.classList.toggle('is-read', list.indexOf(a.getAttribute('data-id')) !== -1);
    });
  }

  function openDrawer() {
    if (!drawer) buildDrawer();
    lastFocus = document.activeElement;
    drawer.hidden = false;
    document.documentElement.classList.add('gen-drawer-open');
    void drawer.offsetWidth; // apply the closed state first so the panel slides in
    drawer.classList.add('is-open');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'true');
    drawerSync();
    var cur = drawer.querySelector('.gen-drawer-toc-link.is-active') || drawer.querySelector('.gen-drawer-file.is-current');
    if (cur) cur.scrollIntoView({ block: 'center', behavior: 'instant' });
    drawerPanel.focus();
  }

  function closeDrawer(restoreFocus) {
    if (!drawer || drawer.hidden) return;
    drawer.classList.remove('is-open');
    document.documentElement.classList.remove('gen-drawer-open');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
    var done = function () { drawer.hidden = true; };
    if (reduceMotion) done(); else setTimeout(done, 220);
    if (restoreFocus !== false && lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function toggleDrawer() { if (drawer && !drawer.hidden) closeDrawer(); else openDrawer(); }

  if (toggleBtn) {
    toggleBtn.setAttribute('aria-controls', 'gen-drawer');
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-label', 'Open contents');
    toggleBtn.setAttribute('title', 'Contents (T)');
    toggleBtn.addEventListener('click', toggleDrawer);
  }

  function trapFocus(e, container) {
    var f = container.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === container)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // ─── Back to top + time remaining ─────────────────────────────────────────
  if (article) {
    var words = (article.textContent || '').trim().split(/\s+/).length;
    var totalMin = Math.max(1, Math.round(words / 200));
    var dock = el('div', { class: 'gen-dock' });
    dock.innerHTML = '<span class="gen-dock-time" aria-live="off"></span>' +
      '<button type="button" class="gen-dock-top" aria-label="Back to top" title="Back to top">' +
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>';
    document.body.appendChild(dock);
    var timeEl = dock.querySelector('.gen-dock-time');
    dock.querySelector('.gen-dock-top').addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: scrollBehavior });
      var t = document.querySelector('.gen-title') || document.querySelector('main');
      if (t) { t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); }
    });
    var footer = document.querySelector('.lsd-legal-footer');
    scrollHandlers.push(function (f) {
      dock.classList.toggle('is-visible', window.scrollY > 600);
      // Keep the dock above the site footer so it never covers the footer links.
      var base = window.innerWidth <= 768 ? 12 : 20;
      var ft = footer ? footer.getBoundingClientRect().top : Infinity;
      dock.style.bottom = (ft < window.innerHeight ? window.innerHeight - ft + base : base) + 'px';
      var ar = article.getBoundingClientRect();
      var readFrac = ar.height > 0 ? Math.min(1, Math.max(0, (window.innerHeight * 0.5 - ar.top) / ar.height)) : f;
      var left = Math.ceil(totalMin * (1 - readFrac));
      timeEl.textContent = left > 0 ? left + ' min left' : 'Done reading';
    });
  }

  // ─── Code blocks: collapse long ones ──────────────────────────────────────
  if (article) {
    article.querySelectorAll('.code-block').forEach(function (block, n) {
      var code = block.querySelector('code');
      if (!code) return;
      var lines = code.textContent.replace(/\n$/, '').split('\n').length;
      if (lines <= 40) return;
      var pre = block.querySelector('pre');
      var id = 'code-block-' + n;
      pre.id = id;
      block.classList.add('is-collapsible', 'is-collapsed');
      var btn = el('button', { type: 'button', class: 'code-expand', 'aria-expanded': 'false', 'aria-controls': id }, 'Show all ' + lines + ' lines');
      btn.addEventListener('click', function () {
        var collapsed = block.classList.toggle('is-collapsed');
        btn.setAttribute('aria-expanded', String(!collapsed));
        btn.textContent = collapsed ? 'Show all ' + lines + ' lines' : 'Collapse code';
        if (collapsed) {
          var r = block.getBoundingClientRect();
          if (r.top < 0) block.scrollIntoView({ block: 'start', behavior: scrollBehavior });
        }
      });
      block.appendChild(btn);
    });
  }

  // ─── Tables: scroll wrapper, sticky header for tall tables ────────────────
  if (article) {
    article.querySelectorAll('table').forEach(function (t) {
      if (t.parentNode.classList && t.parentNode.classList.contains('table-wrap')) return;
      var wrap = el('div', { class: 'table-wrap', tabindex: '0', role: 'region' });
      var head = t.querySelector('th');
      wrap.setAttribute('aria-label', 'Table' + (head ? ': ' + head.textContent.trim() : ''));
      if (t.rows.length > 14) wrap.classList.add('is-tall');
      t.parentNode.insertBefore(wrap, t);
      wrap.appendChild(t);
    });
  }

  // ─── Blockquote callouts ──────────────────────────────────────────────────
  if (article) {
    var kinds = [
      { re: /^(warning|caution|pitfall|watch out|common mistake)/i, cls: 'callout--warn', label: 'Watch out' },
      { re: /^(tip|pro tip|interview tip|hint)/i, cls: 'callout--tip', label: 'Tip' },
      { re: /^(note|info|remember|key (point|insight|takeaway))/i, cls: 'callout--note', label: 'Note' }
    ];
    article.querySelectorAll('blockquote').forEach(function (bq) {
      bq.classList.add('callout');
      var text = bq.textContent.trim();
      if (/^["“]/.test(text)) { bq.classList.add('callout--quote'); return; }
      for (var i = 0; i < kinds.length; i++) {
        if (kinds[i].re.test(text)) { bq.classList.add(kinds[i].cls); return; }
      }
    });
  }

  // ─── Keyboard shortcuts + help overlay ────────────────────────────────────
  var help;
  function toggleHelp() {
    if (!help) {
      help = el('div', { class: 'gen-help', hidden: '' });
      var rows = [
        ['←', 'Previous part'], ['→', 'Next part'],
        ['J', 'Next heading'], ['K', 'Previous heading'],
        ['T', 'Open or close contents']
      ];
      if (problem) rows.push(['M', 'Mark this part as complete or not done']);
      rows.push(['?', 'Show or hide shortcuts'], ['Esc', 'Close']);
      help.innerHTML = '<div class="gen-drawer-backdrop" data-close></div>' +
        '<div class="gen-help-panel" role="dialog" aria-modal="true" aria-labelledby="gen-help-title" tabindex="-1">' +
          '<div class="gen-drawer-head"><h2 id="gen-help-title">Keyboard shortcuts</h2>' +
          '<button type="button" class="gen-drawer-close" data-close aria-label="Close shortcuts">' +
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>' +
          '<dl class="gen-help-list">' + rows.map(function (r) { return '<div><dt><kbd>' + r[0] + '</kbd></dt><dd>' + r[1] + '</dd></div>'; }).join('') + '</dl>' +
        '</div>';
      document.body.appendChild(help);
      help.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) toggleHelp(); });
      help.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { e.stopPropagation(); toggleHelp(); }
        if (e.key === 'Tab') trapFocus(e, help.querySelector('.gen-help-panel'));
      });
    }
    if (help.hidden) {
      help._last = document.activeElement;
      help.hidden = false;
      help.querySelector('.gen-help-panel').focus();
    } else {
      help.hidden = true;
      if (help._last && help._last.focus) help._last.focus();
    }
  }

  function jumpHeading(dir) {
    if (!headings.length) return;
    var y = 100, target = null;
    if (dir > 0) {
      for (var i = 0; i < headings.length; i++) { if (headings[i].getBoundingClientRect().top > y + 4) { target = headings[i]; break; } }
    } else {
      for (var j = headings.length - 1; j >= 0; j--) { if (headings[j].getBoundingClientRect().top < y - 4) { target = headings[j]; break; } }
    }
    if (target) {
      target.scrollIntoView({ behavior: scrollBehavior, block: 'start' });
      history.replaceState(null, '', '#' + target.id);
    }
  }

  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    var overlayOpen = (drawer && !drawer.hidden) || (help && !help.hidden);
    if (e.key === '?') { e.preventDefault(); if (drawer && !drawer.hidden) closeDrawer(false); toggleHelp(); return; }
    if (overlayOpen) return;
    var key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.shiftKey && key !== '?') return;
    switch (key) {
      case 't': e.preventDefault(); toggleDrawer(); break;
      case 'j': e.preventDefault(); jumpHeading(1); break;
      case 'k': e.preventDefault(); jumpHeading(-1); break;
      case 'm': if (window.__sysdesignToggleComplete) { e.preventDefault(); window.__sysdesignToggleComplete(); } break;
      case 'ArrowLeft': {
        var prev = document.querySelector('.gen-page-prev');
        if (prev) location.href = prev.href;
        break;
      }
      case 'ArrowRight': {
        var nextLink = document.querySelector('.gen-page-next');
        if (nextLink) location.href = nextLink.href;
        break;
      }
    }
  });

  // ─── Related problems ─────────────────────────────────────────────────────
  (function initRelatedProblems() {
    if (!problem) return;
    var related = {
      'twitter': ['facebook-newsfeed', 'instagram', 'reddit-platform', 'rate-limiter'],
      'instagram': ['twitter', 'youtube-netflix', 'cdn-network', 'facebook-newsfeed'],
      'facebook-newsfeed': ['twitter', 'instagram', 'reddit-platform', 'live-comment-system'],
      'reddit-platform': ['facebook-newsfeed', 'twitter', 'live-comment-system', 'distributed-counter'],
      'youtube-netflix': ['instagram', 'cdn-network', 'distributed-file-system', 'live-comment-system'],
      'facebook-messenger': ['team-collaboration', 'live-comment-system', 'video-conferencing', 'rate-limiter'],
      'live-comment-system': ['facebook-messenger', 'video-conferencing', 'distributed-counter', 'rate-limiter'],
      'video-conferencing': ['facebook-messenger', 'live-comment-system', 'cdn-network', 'load-balancer'],
      'team-collaboration': ['facebook-messenger', 'google-docs', 'video-conferencing', 'distributed-locking'],
      'google-docs': ['team-collaboration', 'distributed-locking', 'unique-id-generator', 'key-value-store'],
      'ecommerce-service': ['payment-service', 'shopify-platform', 'food-delivery', 'rate-limiter'],
      'shopify-platform': ['ecommerce-service', 'payment-service', 'cdn-network', 'load-balancer'],
      'payment-service': ['ecommerce-service', 'digital-wallet', 'distributed-locking', 'batch-auditing'],
      'digital-wallet': ['payment-service', 'ecommerce-service', 'distributed-locking', 'unique-id-generator'],
      'food-delivery': ['ecommerce-service', 'uber-backend', 'task-scheduler', 'rate-limiter'],
      'key-value-store': ['web-cache', 'distributed-file-system', 'distributed-locking', 'unique-id-generator'],
      'web-cache': ['key-value-store', 'cdn-network', 'load-balancer', 'rate-limiter'],
      'distributed-file-system': ['key-value-store', 'cdn-network', 'container-orchestration', 'batch-auditing'],
      'cdn-network': ['web-cache', 'load-balancer', 'distributed-file-system', 'youtube-netflix'],
      'load-balancer': ['cdn-network', 'web-cache', 'rate-limiter', 'container-orchestration'],
      'rate-limiter': ['load-balancer', 'web-cache', 'distributed-counter', 'webhook-service'],
      'messaging-system': ['webhook-service', 'task-scheduler', 'distributed-counter', 'facebook-messenger'],
      'distributed-counter': ['rate-limiter', 'unique-id-generator', 'top-k-analysis', 'ad-click-aggregation'],
      'task-scheduler': ['messaging-system', 'webhook-service', 'batch-auditing', 'container-orchestration'],
      'webhook-service': ['messaging-system', 'task-scheduler', 'rate-limiter', 'batch-auditing'],
      'web-analytics': ['ad-click-aggregation', 'monitoring-system', 'log-analysis', 'top-k-analysis'],
      'monitoring-system': ['log-analysis', 'web-analytics', 'distributed-tracing', 'container-orchestration'],
      'log-analysis': ['monitoring-system', 'web-analytics', 'distributed-tracing', 'top-k-analysis'],
      'ad-click-aggregation': ['web-analytics', 'top-k-analysis', 'distributed-counter', 'rate-limiter'],
      'top-k-analysis': ['ad-click-aggregation', 'web-analytics', 'distributed-counter', 'log-analysis'],
      'unique-id-generator': ['distributed-locking', 'distributed-counter', 'key-value-store', 'google-docs'],
      'distributed-locking': ['unique-id-generator', 'resource-allocation', 'payment-service', 'google-docs'],
      'resource-allocation': ['distributed-locking', 'task-scheduler', 'container-orchestration', 'load-balancer'],
      'distributed-tracing': ['monitoring-system', 'log-analysis', 'container-orchestration', 'uber-backend'],
      'batch-auditing': ['task-scheduler', 'webhook-service', 'payment-service', 'log-analysis'],
      'uber-backend': ['food-delivery', 'ticketmaster', 'google-search', 'load-balancer'],
      'ticketmaster': ['uber-backend', 'ecommerce-service', 'distributed-locking', 'rate-limiter'],
      'google-search': ['uber-backend', 'web-analytics', 'cdn-network', 'top-k-analysis'],
      'stock-trading': ['payment-service', 'distributed-locking', 'rate-limiter', 'messaging-system'],
      'container-orchestration': ['load-balancer', 'distributed-file-system', 'task-scheduler', 'monitoring-system']
    };
    var names = { 'youtube-netflix': 'YouTube / Netflix', 'cdn-network': 'CDN Network', 'facebook-newsfeed': 'Facebook News Feed', 'ecommerce-service': 'E-commerce Service', 'top-k-analysis': 'Top-K Analysis', 'unique-id-generator': 'Unique ID Generator' };
    var links = related[problem];
    var pagination = document.querySelector('.gen-pagination');
    if (!links || !pagination) return;
    var humanize = function (slug) {
      return names[slug] || slug.split('-').map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ');
    };
    var progress = {};
    try { progress = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (e) { /* ignore */ }
    var section = el('section', { class: 'related-problems', 'aria-labelledby': 'related-problems-title' });
    section.innerHTML = '<h3 id="related-problems-title">Related problems</h3><div class="related-problems-list">' +
      links.map(function (slug) {
        var n = Array.isArray(progress[slug]) ? progress[slug].length : 0;
        return '<a href="/problems/' + slug + '/01-problem-statement.html">' + esc(humanize(slug)) +
          (n ? '<span class="related-progress">' + n + '/10</span>' : '') + '</a>';
      }).join('') + '</div>';
    pagination.parentNode.insertBefore(section, pagination.nextSibling);
  })();

  // Land on the right heading when arriving with a hash (accounts for the fixed nav via scroll-margin).
  // Lazy content (diagrams, embeds) can shift the target after first paint, so settle again on load
  // unless the reader has already started scrolling.
  if (location.hash && document.getElementById(location.hash.slice(1))) {
    var hashTarget = document.getElementById(location.hash.slice(1));
    var userScrolled = false;
    ['wheel', 'touchstart', 'keydown'].forEach(function (ev) {
      window.addEventListener(ev, function () { userScrolled = true; }, { once: true, passive: true });
    });
    var settle = function () { if (!userScrolled) hashTarget.scrollIntoView({ block: 'start', behavior: 'instant' }); };
    requestAnimationFrame(settle);
    if (document.readyState === 'complete') setTimeout(settle, 50);
    else window.addEventListener('load', function () { setTimeout(settle, 50); });
  }
})();
