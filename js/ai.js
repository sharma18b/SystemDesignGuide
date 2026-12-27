/* AI track landing page (/ai/).
   - Headline streams in token by token (once; skipped with reduced motion).
   - Token journey: follows one request through tokenize → gateway → router → prefill → decode
     → tool call → MCP server → answer, writing a ledger and totals. Numbers are teaching
     assumptions (see the figcaption), shared with tools/design/ai-plan.md.
   - Learning path and cards read progress from localStorage (read-only):
     'sysdesign-progress' {slug: [sectionIds]} and 'sysdesign-practice' {key: {best, total}}.
   - Concept map filters the problem cards; ?tag=<concept> deep-links a filter.
   Without JS the page shows the finished agent scenario and every card. */
(function () {
  'use strict';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function read(key) { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } }

  /* ─── Headline token stream ─── */
  var title = $('.ai-title');
  if (title && !reduce) {
    var tks = $$('.tk', title);
    title.classList.add('is-streaming');
    tks.forEach(function (t, i) { setTimeout(function () { t.classList.add('is-in'); }, 120 + i * 70); });
    setTimeout(function () { title.classList.remove('is-streaming'); tks.forEach(function (t) { t.classList.remove('is-in'); }); }, 120 + tks.length * 70 + 400);
  }

  /* ─── Token journey ─── */
  var STREAM_MS = 40; // 25 tokens/s
  var SCEN = {
    agent: {
      prompt: ['File', ' a', ' ticket', ' for', ' yesterday', "'s", ' checkout', ' errors'],
      skip: [],
      rows: [
        ['tokenize', 'Tokenize', '8 prompt tokens + 2,006 of history and system prompt', 0.2, ''],
        ['gateway', 'Gateway', '4,812 of 100K tokens/min used, allowed', 2, ''],
        ['router', 'Router', 'default tier → 70B-class model', 1, ''],
        ['prefill', 'Prefill', '2,014 tokens, compute bound', 90, 'is-slow'],
        ['decode', 'Decode', '38-token tool call at 25 tok/s', 1520, 'is-stream', '{"tool":"tickets.create","service":"checkout"}'],
        ['tool', 'Tool call', 'tickets.create(service="checkout")', null, 'is-tool'],
        ['mcp', 'MCP server', '201 Created · 180-token result', 240, 'is-tool'],
        ['answer', 'Answer', 'prefix cached · 120 tokens streamed', 4810, 'is-stream', 'Filed INC-4821 for checkout: 312 errors after the 14:05 deploy.']
      ],
      sum: { ttft: '≈ 0.13 s', total: '≈ 6.7 s', tokens: '2,014 / 158', cost: '≈ $0.00009' },
      live: 'Agent scenario: first token after about 0.13 seconds, 6.7 seconds in total, 158 output tokens, about $0.00009 of GPU time.'
    },
    chat: {
      prompt: ['Why', ' is', ' LLM', ' decode', ' memory', '-', 'bound', '?'],
      skip: ['tool', 'mcp'],
      rows: [
        ['tokenize', 'Tokenize', '8 prompt tokens + 2,006 of history and system prompt', 0.2, ''],
        ['gateway', 'Gateway', '4,812 of 100K tokens/min used, allowed', 2, ''],
        ['router', 'Router', 'default tier → 70B-class model', 1, ''],
        ['prefill', 'Prefill', '2,014 tokens, compute bound', 90, 'is-slow'],
        ['decode', 'Decode', '400 tokens at 25 tok/s, one stream', 16000, 'is-stream', 'Each step reads all 140 GB of weights, so bandwidth sets the pace.'],
        ['answer', 'Answer', 'streamed to the browser over SSE', null, '']
      ],
      sum: { ttft: '≈ 0.13 s', total: '≈ 16.1 s', tokens: '2,014 / 400', cost: '≈ $0.00022' },
      live: 'Chat scenario: first token after about 0.13 seconds, 16.1 seconds in total, 400 output tokens, about $0.00022 of GPU time.'
    }
  };

  var fig = $('.ai-journey');
  if (fig) {
    var ledger = $('#aj-ledger'), tokensEl = $('#aj-tokens'), rail = $('#aj-rail'), replay = $('#aj-replay');
    var sumEl = $('#aj-sum'), live = $('#aj-live'), toggles = $$('.aj-toggle [role="radio"]');
    var timers = [], current = 'agent';
    function clear() { timers.forEach(clearTimeout); timers = []; }
    function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
    function fmt(ms) {
      if (ms === null) return '—';
      if (ms < 1) return ms + ' ms';
      if (ms < 1000) return Math.round(ms) + ' ms';
      return (ms / 1000).toFixed(2) + ' s';
    }
    function buildRows(sc) {
      ledger.innerHTML = '';
      sc.rows.forEach(function (r) {
        var li = document.createElement('li');
        if (r[4]) li.className = r[4];
        li.dataset.stage = r[0];
        li.innerHTML = '<span class="aj-l-s"></span><span class="aj-l-d"></span><span class="aj-l-t"></span>';
        li.children[0].textContent = r[1];
        li.children[1].textContent = r[2];
        li.children[2].textContent = fmt(r[3]);
        ledger.appendChild(li);
      });
      tokensEl.innerHTML = '';
      sc.prompt.forEach(function (t) {
        var s = document.createElement('span'); s.className = 'aj-tok'; s.textContent = t; tokensEl.appendChild(s);
      });
      $$('li', rail).forEach(function (li) {
        li.classList.remove('is-on');
        li.classList.toggle('is-skip', sc.skip.indexOf(li.dataset.stage) >= 0);
      });
      Object.keys(sc.sum).forEach(function (k) { var d = $('[data-k="' + k + '"]', sumEl); if (d) d.textContent = sc.sum[k]; });
    }
    function finalState(sc) {
      buildRows(sc);
      $$('li', rail).forEach(function (li) { if (!li.classList.contains('is-skip')) li.classList.add('is-on'); });
      live.textContent = sc.live;
    }
    function play(name) {
      clear();
      var sc = SCEN[name];
      if (reduce) { finalState(sc); replay.hidden = false; return; }
      buildRows(sc);
      var rows = $$('li', ledger), toks = $$('.aj-tok', tokensEl);
      rows.forEach(function (li) { li.classList.add('is-wait'); });
      toks.forEach(function (t) { t.classList.add('is-wait'); });
      $$('[data-k]', sumEl).forEach(function (d) { d.textContent = '…'; });
      var t = 200;
      toks.forEach(function (tk, i) { later(function () { tk.classList.remove('is-wait'); }, t + i * 70); });
      t += toks.length * 70 + 150;
      sc.rows.forEach(function (r, i) {
        later(function () {
          var li = rows[i];
          li.classList.remove('is-wait'); li.classList.add('is-new');
          var stage = $('[data-stage="' + r[0] + '"]', rail); if (stage) stage.classList.add('is-on');
          if (r[0] === 'decode') { var ttft = $('[data-k="ttft"]', sumEl); if (ttft) ttft.textContent = sc.sum.ttft; }
          if (r[5]) {               // stream the generated text into the description cell
            var d = li.children[1], words = r[5].split(/(\s+)/), j = 0, em = document.createElement('span');
            em.className = 'aj-stream'; d.textContent = ''; d.appendChild(em);
            (function tick() {
              if (j >= words.length) { d.textContent = r[2]; return; }
              var w = document.createElement('i'); w.textContent = words[j++]; em.appendChild(w);
              later(tick, 55);
            })();
          }
        }, t);
        var dwell = r[5] ? Math.min(1700, 400 + r[5].length * 14) : (r[0] === 'prefill' ? 700 : 380);
        t += dwell;
      });
      later(function () {
        Object.keys(sc.sum).forEach(function (k) { var d = $('[data-k="' + k + '"]', sumEl); if (d) d.textContent = sc.sum[k]; });
        live.textContent = sc.live;
        replay.hidden = false;
      }, t + 200);
    }
    toggles.forEach(function (b) {
      b.addEventListener('click', function () {
        current = b.dataset.scenario;
        toggles.forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); });
        play(current);
      });
      b.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        var i = toggles.indexOf(b), n = toggles[(i + (e.key === 'ArrowRight' ? 1 : toggles.length - 1)) % toggles.length];
        n.focus(); n.click();
      });
    });
    replay.addEventListener('click', function () { play(current); });
    // Play once when the panel is first visible
    var playedOnce = false;
    function start() { if (!playedOnce) { playedOnce = true; play('agent'); } }
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { start(); io.disconnect(); } }); }, { threshold: 0.35 });
      io.observe(fig);
    } else { start(); }
  }

  /* ─── Progress on the learning path and cards ─── */
  var prog = read('sysdesign-progress'), prac = read('sysdesign-practice');
  var started = 0, done = 0, steps = $$('.ai-step');
  steps.forEach(function (li) {
    var state = $('[data-state]', li), kind = li.dataset.kind, id = li.dataset.id, q = prac[li.dataset.quiz];
    var parts = [];
    if (kind === 'problem') {
      var n = (prog[id] || []).length;
      if (n) parts.push('<b>' + Math.min(n, 10) + '</b>/10 read');
      if (n >= 10) li.classList.add('is-done'); else if (n) li.classList.add('is-started');
      if (n) started++; if (n >= 10) done++;
    }
    if (q && q.total) {
      parts.push('quiz <b>' + q.best + '</b>/' + q.total);
      if (kind === 'guide') { li.classList.add(q.best / q.total >= 0.7 ? 'is-done' : 'is-started'); started++; if (q.best / q.total >= 0.7) done++; }
    }
    if (state) state.innerHTML = parts.join(' · ');
  });
  var total = $('#ai-path-total');
  if (total && started) total.textContent = done + ' of ' + steps.length + ' steps done · ' + started + ' started';
  $$('[data-prog]').forEach(function (el) {
    var n = (prog[el.dataset.prog] || []).length;
    el.textContent = n >= 10 ? 'Completed' : n ? n + '/10 read' : '';
  });

  /* ─── Concept map filter ─── */
  var map = $('.ai-map');
  if (map) {
    var nodes = $$('.ai-node', map), lines = $$('line', map), cards = $$('.ai-card');
    var ftext = $('#ai-filter-text'), clearBtn = $('#ai-clear'), hub = $('#ai-hub-link');
    var label = function (id) { var n = $('[data-concept="' + id + '"]', map); return n ? n.firstChild.textContent : id; };
    function pick(id, push) {
      var shown = 0;
      nodes.forEach(function (n) { n.setAttribute('aria-pressed', String(n.dataset.concept === id)); n.classList.remove('is-near'); });
      lines.forEach(function (l) {
        var on = !!id && (l.dataset.a === id || l.dataset.b === id);
        l.classList.toggle('is-on', on);
        if (on) { var other = l.dataset.a === id ? l.dataset.b : l.dataset.a; var o = $('[data-concept="' + other + '"]', map); if (o) o.classList.add('is-near'); }
      });
      map.classList.toggle('has-pick', !!id);
      cards.forEach(function (c) {
        var ok = !id || (' ' + c.dataset.tags + ' ').indexOf(' ' + id + ' ') >= 0;
        c.hidden = !ok; if (ok) shown++;
      });
      if (id) {
        ftext.innerHTML = '';
        var b = document.createElement('b'); b.textContent = label(id);
        ftext.append(shown + ' of ' + cards.length + ' problems use ', b);
        if (!shown) ftext.append(' (it shows up in the guides)');
        hub.href = '/problems/?tag=' + encodeURIComponent(id); hub.hidden = false; clearBtn.hidden = false;
      } else {
        ftext.textContent = 'Showing all ' + cards.length + ' problems'; hub.hidden = true; clearBtn.hidden = true;
      }
      if (push && window.history && history.replaceState) {
        var u = new URL(location.href);
        if (id) u.searchParams.set('tag', id); else u.searchParams.delete('tag');
        history.replaceState(null, '', u.pathname + u.search + u.hash);
      }
    }
    nodes.forEach(function (n) {
      n.addEventListener('click', function () { pick(n.getAttribute('aria-pressed') === 'true' ? null : n.dataset.concept, true); });
    });
    clearBtn.addEventListener('click', function () { pick(null, true); });
    var q = new URLSearchParams(location.search).get('tag');
    if (q && $('[data-concept="' + q + '"]', map)) pick(q, false);
  }
})();
