/**
 * Practice quizzes for problem and fundamentals pages.
 * Data: /data/practice/<slug>.json (problems) or /data/practice/fundamentals-<topic>.json
 * Schema: {slug, title, questions:[{id, type: mcq|multi|numeric|open, section, q, options?, answer?, answers?,
 *          tolerance?, unit?, explain?, hints?}]}
 * Results: localStorage 'sysdesign-practice' = {"<slug>": {best, total, answered: {id: bool}, updated}}
 *
 * Visual language: see tools/design/visual-spec.md (Package C). Signatures: the answer track
 * (one cell per question, coloured by outcome) and the estimate ruler for numeric questions.
 */
(function () {
  'use strict';

  var STORE = 'sysdesign-practice';
  var path = window.location.pathname;
  var m = path.match(/\/problems\/([^/]+)\/(\d{2}-[^/.]+)(?:\.html)?$/);
  var f = path.match(/\/fundamentals\/([^/.]+)(?:\.html)?$/);
  var mode, slug, section, dataUrl;

  if (m) {
    slug = m[1]; section = m[2];
    mode = section === '10-interview-tips' ? 'full' : 'section';
    dataUrl = '/data/practice/' + slug + '.json';
  } else if (f && f[1] !== 'index') {
    slug = 'fundamentals-' + f[1]; mode = 'full';
    dataUrl = '/data/practice/' + slug + '.json';
  } else {
    return;
  }

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ─── Storage (format unchanged) ────────────────────────────────────────────
  function load() {
    try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; }
  }
  function record(id, correct) {
    try {
      var all = load();
      var s = all[slug] || { best: 0, total: 0, answered: {} };
      s.answered = s.answered || {};
      s.answered[id] = !!correct;
      s.updated = new Date().toISOString();
      all[slug] = s;
      localStorage.setItem(STORE, JSON.stringify(all));
    } catch (e) { /* storage unavailable */ }
  }
  function recordScore(score, total) {
    try {
      var all = load();
      var s = all[slug] || { best: 0, total: total, answered: {} };
      s.total = total;
      s.best = Math.max(s.best || 0, score);
      s.updated = new Date().toISOString();
      all[slug] = s;
      localStorage.setItem(STORE, JSON.stringify(all));
    } catch (e) { /* storage unavailable */ }
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────
  var uid = 0;
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function parseNumber(str) {
    if (!str) return NaN;
    var s = String(str).trim().toLowerCase().replace(/,/g, '').replace(/\s+/g, '');
    var mm = s.match(/^(-?\d*\.?\d+)(e-?\d+)?([kmbt]|thousand|million|billion|trillion)?$/) ||
             s.match(/^(-?\d*\.?\d+)(e-?\d+)?([kmbt]|thousand|million|billion|trillion)?/);
    if (!mm) return NaN;
    var v = parseFloat(mm[1] + (mm[2] || ''));
    var mult = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9, t: 1e12, trillion: 1e12 }[mm[3]] || 1;
    return v * mult;
  }
  // Compact, interview-style number: 5,787 · 58k · 5.8M
  function fmt(n) {
    var a = Math.abs(n);
    function p(x) { return String(+x.toPrecision(a >= 1e3 && x < 10 ? 2 : 3)); }
    if (a >= 1e12) return p(n / 1e12) + 'T';
    if (a >= 1e9) return p(n / 1e9) + 'B';
    if (a >= 1e6) return p(n / 1e6) + 'M';
    if (a >= 1e4) return p(n / 1e3) + 'k';
    if (a >= 1) return Number(n.toPrecision(4)).toLocaleString('en-US');
    return String(+n.toPrecision(2));
  }
  function fmtTick(n) {
    var a = Math.abs(n);
    function p(x) { return String(+x.toPrecision(2)); }
    if (a >= 1e12) return p(n / 1e12) + 'T';
    if (a >= 1e9) return p(n / 1e9) + 'B';
    if (a >= 1e6) return p(n / 1e6) + 'M';
    if (a >= 1e3) return p(n / 1e3) + 'k';
    return p(n);
  }
  var LETTERS = 'ABCDEFGH';
  var TYPE = {
    mcq: { label: 'Choose one', tone: 'signal', short: 'Choose one', mins: 0.5 },
    multi: { label: 'Choose all', tone: 'signal', short: 'Choose all', mins: 0.75 },
    numeric: { label: 'Estimate', tone: 'amber', short: 'Estimate', mins: 1 },
    open: { label: 'Interview prompt', tone: 'chalk', short: 'Interview', mins: 2 }
  };
  var SECTION_LABEL = {
    '01-problem-statement': 'Problem statement', '02-scale-constraints': 'Scale & constraints', '03-architecture': 'Architecture',
    '04-database-design': 'Database design', '05-api-design': 'API design', '06-scaling-considerations': 'Scaling',
    '07-tradeoffs-alternatives': 'Trade-offs', '08-variations-followups': 'Variations', '09-security-privacy': 'Security & privacy',
    '10-interview-tips': 'Interview tips'
  };
  function sectionNum(s) { return parseInt(String(s).slice(0, 2), 10); }
  function sectionName(s) { return SECTION_LABEL[s] ? ('0' + sectionNum(s)).slice(-2) + ' ' + SECTION_LABEL[s] : null; }
  // Section chip ([icon 03 Architecture]) from /js/section-icons.js; plain text if that script is missing.
  function secChip(s, o) {
    o = o || {};
    var L = window.LSDSection;
    if (L && SECTION_LABEL[s]) {
      var w = document.createElement('span');
      w.innerHTML = L.chip(s, { href: o.href, label: SECTION_LABEL[s], after: o.after, cls: 'sx-chip--sm' + (o.cls ? ' ' + o.cls : '') });
      return w.firstChild;
    }
    var name = sectionName(s);
    return name ? el(o.href ? 'a' : 'span', { class: o.cls || 'pq-section', href: o.href || null, text: name + (o.after ? ' ' + o.after : '') }) : null;
  }
  function sectionHref(s) { return m && SECTION_LABEL[s] ? '/problems/' + slug + '/' + s + '.html' : null; }
  function letterList(idx) {
    var ls = idx.map(function (i) { return LETTERS[i]; });
    return ls.length <= 1 ? ls.join('') : ls.slice(0, -1).join(', ') + ' and ' + ls[ls.length - 1];
  }
  var STATUS = {
    pass: { glyph: '✓', label: 'Correct', aria: 'correct' },
    miss: { glyph: '✗', label: 'Missed', aria: 'missed' },
    partial: { glyph: '◐', label: 'Partial', aria: 'partial' }
  };

  function loadFonts() {
    if (document.getElementById('lsd-quiz-fonts')) return;
    document.head.appendChild(el('link', {
      id: 'lsd-quiz-fonts', rel: 'stylesheet',
      href: 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&family=JetBrains+Mono:wght@400;500;600&display=swap'
    }));
  }

  // ─── Estimate ruler (numeric signature) ────────────────────────────────────
  // Log10 scale from answer/100 to answer×100; tolerance band, answer line, guess dot.
  function renderRuler(answer, tol, guess) {
    var a = Math.abs(answer) || 1;
    var lo = Math.log10(a) - 2, hi = Math.log10(a) + 2;
    function pos(v) { return Math.max(0, Math.min(100, (Math.log10(v) - lo) / (hi - lo) * 100)); }
    var ruler = el('div', { class: 'pq-ruler', 'aria-hidden': 'true' });
    var track = el('div', { class: 'pq-ruler-track' });
    ruler.appendChild(track);
    for (var k = -2; k <= 2; k++) {
      var v = a * Math.pow(10, k);
      // The middle decade is the answer itself; its value is printed by the answer marker instead.
      var t = el('span', { class: 'pq-ruler-tick' + (k % 2 ? ' pq-ruler-tick--odd' : '') + (k === 0 ? ' pq-ruler-tick--mid' : ''), style: 'left:' + pos(v) + '%' },
        [k === 0 ? null : el('span', { class: 'pq-ruler-ticklabel', text: fmtTick(v) })]);
      track.appendChild(t);
    }
    var bl = pos(a * Math.max(1 - tol, 0.0001)), br = pos(a * (1 + tol));
    track.appendChild(el('span', { class: 'pq-ruler-band', style: 'left:' + bl + '%;width:' + Math.max(br - bl, 0.6) + '%' }));
    track.appendChild(el('span', { class: 'pq-ruler-answer', style: 'left:' + pos(a) + '%' },
      [el('span', { class: 'pq-ruler-answerlabel' }, [fmt(answer), el('span', { class: 'pq-ruler-bandlabel', text: '±' + Math.round(tol * 100) + '%' })])]));
    if (typeof guess === 'number' && isFinite(guess)) {
      var g = Math.abs(guess) || a / 1e6;
      var inside = Math.abs(guess - answer) <= Math.abs(answer) * tol;
      var raw = (Math.log10(g) - lo) / (hi - lo) * 100;
      var clampLabel = raw > 100 ? '→ 100×+' : raw < 0 ? '← ÷100+' : null;
      var p = pos(g);
      var dot = el('span', { class: 'pq-ruler-guess ' + (inside ? 'is-in' : 'is-out') + (clampLabel ? ' is-clamped' : ''), style: 'left:' + p + '%' },
        [el('span', { class: 'pq-ruler-guesslabel' + (p > 82 ? ' is-right' : p < 18 ? ' is-left' : ''), text: clampLabel ? clampLabel + ' your ' + fmt(guess) : 'your ' + fmt(guess) })]);
      track.appendChild(dot);
    }
    return ruler;
  }

  // ─── Question renderers ────────────────────────────────────────────────────
  // Each returns the card and calls onDone(q, 'pass'|'miss'|'partial') once answered.
  function renderQuestion(q, idx, ctx, onDone) {
    var qid = 'pq-' + (++uid);
    var info = TYPE[q.type] || { label: q.type, tone: 'chalk', mins: 1 };
    var statusEl = el('span', { class: 'pq-status' });
    var secName = mode === 'full' ? sectionName(q.section) : null;
    var secHref = mode === 'full' ? sectionHref(q.section) : null;
    var meta = el('div', { class: 'pq-meta' }, [
      el('span', { class: 'pq-key', text: 'Q' + (idx + 1) }),
      el('span', { class: 'pq-type pq-tone--' + info.tone, text: info.label }),
      statusEl,
      secName ? secChip(q.section, { href: secHref, after: secHref ? '↗' : null, cls: 'pq-section' }) : null
    ]);
    var title = el('p', { class: 'pq-q', id: qid + '-label' }, [q.q]);
    var body = el('div', { class: 'pq-body' });
    var feedback = el('div', { class: 'pq-feedback', role: 'status', 'aria-live': 'polite' });
    var card = el('div', { class: 'pq-card pq-card--' + q.type, role: 'group', 'aria-labelledby': qid + '-label', id: 'pq-card-' + (idx + 1) }, [meta, title, body, feedback]);
    var done = false;
    var hint = el('p', { class: 'pq-nudge', role: 'status', 'aria-live': 'polite' });

    function finish(state) {
      if (done) return; done = true;
      card.classList.add('is-answered', 'is-' + state);
      var st = STATUS[state];
      statusEl.textContent = st.glyph + ' ' + st.label;
      statusEl.className = 'pq-status pq-status--' + state;
      onDone(q, state);
    }
    function showFeedback(state, verdictText, explainNode) {
      feedback.innerHTML = '';
      var panel = el('div', { class: 'pq-fb pq-fb--' + state }, [
        el('p', { class: 'pq-verdict', text: verdictText }),
        explainNode,
        (mode === 'full' && sectionHref(q.section))
          ? el('p', { class: 'pq-review' }, ['Review ', secChip(q.section, { href: sectionHref(q.section), after: '→' })])
          : null
      ]);
      feedback.appendChild(panel);
    }
    function explainP(text) { return text ? el('p', { class: 'pq-explain', text: text }) : null; }

    if (q.type === 'mcq' || q.type === 'multi') {
      var multi = q.type === 'multi';
      var correctSet = multi ? (q.answers || []) : [q.answer];
      var inputs = [], rows = [];
      var list = el('div', { class: 'pq-options', role: multi ? 'group' : 'radiogroup', 'aria-labelledby': qid + '-label' });
      var lastKeyNav = 0;
      q.options.forEach(function (opt, oi) {
        var inp = el('input', { type: multi ? 'checkbox' : 'radio', name: qid, value: String(oi), id: qid + '-o' + oi, class: 'pq-sr' });
        var tag = el('span', { class: 'pq-tag' });
        var row = el('label', { class: 'pq-option', for: qid + '-o' + oi }, [
          inp,
          el('span', { class: 'pq-badge', 'aria-hidden': 'true', text: LETTERS[oi] || String(oi + 1) }),
          el('span', { class: 'pq-option-text', text: opt }),
          tag
        ]);
        row._tag = tag;
        if (correctSet.indexOf(oi) >= 0) row.classList.add('is-key'); // used by print styles only
        inputs.push(inp); rows.push(row);
        list.appendChild(row);
        inp.addEventListener('change', function () {
          row.classList.toggle('is-selected', inp.checked);
          if (!multi) {
            rows.forEach(function (r, i) { r.classList.toggle('is-selected', inputs[i].checked); });
            // Arrow keys move selection without answering; Enter or a click/number key answers.
            if (Date.now() - lastKeyNav < 80) { hint.textContent = 'Press Enter to check ' + LETTERS[oi] + '.'; return; }
            check();
          }
        });
      });
      list.addEventListener('keydown', function (e) {
        if (/^Arrow/.test(e.key)) lastKeyNav = Date.now();
      });
      body.appendChild(list);
      var actions = null;
      if (multi) {
        var mhint = null;
        if (!ctx.multiHintShown) { ctx.multiHintShown = true; mhint = el('span', { class: 'pq-keyhint', 'aria-hidden': 'true', text: 'Keys ' + LETTERS[0] + '–' + LETTERS[q.options.length - 1] + ' toggle · Enter checks' }); }
        actions = el('div', { class: 'pq-actions' }, [
          el('button', { type: 'button', class: 'pq-btn pq-btn--primary', text: 'Check answer', onclick: check }),
          mhint
        ]);
        body.appendChild(actions);
      } else {
        if (!ctx.keyhintShown) {
          ctx.keyhintShown = true;
          body.appendChild(el('p', { class: 'pq-keyhint pq-keyhint--solo', 'aria-hidden': 'true', text: 'Tip: press ' + LETTERS[0] + '–' + LETTERS[q.options.length - 1] + ' or 1–' + q.options.length + ' to answer' }));
        }
      }
      body.appendChild(hint);

      card.addEventListener('keydown', function (e) {
        if (done || e.ctrlKey || e.metaKey || e.altKey) return;
        var t = e.target;
        if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type === 'text'))) return;
        var k = e.key.toUpperCase(), i = -1;
        if (/^[1-8]$/.test(k)) i = +k - 1;
        else if (k.length === 1 && LETTERS.indexOf(k) >= 0) i = LETTERS.indexOf(k);
        if (i >= 0 && i < inputs.length) {
          e.preventDefault(); e.stopPropagation();
          inputs[i].focus();
          if (multi) { inputs[i].checked = !inputs[i].checked; rows[i].classList.toggle('is-selected', inputs[i].checked); }
          else { inputs[i].checked = true; rows.forEach(function (r, j) { r.classList.toggle('is-selected', j === i); }); check(); }
        } else if (e.key === 'Enter') {
          e.preventDefault(); check();
        }
      });

      function check() {
        if (done) return;
        var chosen = inputs.filter(function (i) { return i.checked; }).map(function (i) { return +i.value; });
        if (!chosen.length) { hint.textContent = multi ? 'Select at least one option, then check.' : 'Pick an option first.'; return; }
        hint.textContent = '';
        var ok = chosen.length === correctSet.length && chosen.every(function (c) { return correctSet.indexOf(c) >= 0; });
        inputs.forEach(function (inp, i) {
          var row = rows[i], isAns = correctSet.indexOf(i) >= 0, picked = inp.checked;
          inp.disabled = true;
          row.classList.remove('is-selected');
          if (isAns && picked) { row.classList.add('is-correct'); row._tag.textContent = 'Correct'; }
          else if (isAns) { row.classList.add('is-missed'); row._tag.textContent = 'Answer'; }
          else if (picked) { row.classList.add('is-wrong'); row._tag.textContent = 'Your answer'; }
          else row.classList.add('is-dim');
        });
        if (actions) actions.remove();
        var kh = body.querySelector('.pq-keyhint--solo'); if (kh) kh.remove();
        var verdict = ok ? 'Correct.' : 'Not quite. The answer ' + (correctSet.length > 1 ? 'is ' + letterList(correctSet) + '.' : 'is ' + letterList(correctSet) + '.');
        showFeedback(ok ? 'pass' : 'miss', verdict, explainP(q.explain));
        finish(ok ? 'pass' : 'miss');
      }
    } else if (q.type === 'numeric') {
      var tol = typeof q.tolerance === 'number' ? q.tolerance : 0.25;
      var inp = el('input', { type: 'text', inputmode: 'decimal', class: 'pq-input', id: qid + '-n', 'aria-labelledby': qid + '-label', 'aria-describedby': q.unit ? qid + '-unit' : null, placeholder: 'e.g. 6k or 5.8e3', autocomplete: 'off', spellcheck: 'false' });
      var field = el('div', { class: 'pq-field' }, [inp, q.unit ? el('span', { class: 'pq-unit', id: qid + '-unit', text: q.unit }) : null]);
      var nbtn = el('button', { type: 'button', class: 'pq-btn pq-btn--primary', text: 'Check estimate' });
      var reveal = el('button', { type: 'button', class: 'pq-btn pq-btn--ghost', text: 'Show answer' });
      var nactions = el('div', { class: 'pq-actions pq-actions--inline' }, [nbtn, reveal]);
      body.appendChild(el('div', { class: 'pq-numeric' }, [field, nactions]));
      body.appendChild(hint);
      function verdict(val, gaveUp) {
        if (done) return;
        var ok = !gaveUp && Math.abs(val - q.answer) <= Math.abs(q.answer) * tol;
        inp.disabled = true;
        nactions.remove();
        hint.textContent = '';
        var unit = q.unit ? ' ' + q.unit : '';
        var text;
        if (gaveUp) text = 'The answer is ' + fmt(q.answer) + unit + '.';
        else if (ok) {
          var pct = Math.round(Math.abs(val - q.answer) / Math.abs(q.answer) * 100);
          text = pct === 0 ? 'Spot on: ' + fmt(q.answer) + unit + '.' : 'Within ' + pct + '% of the answer (' + fmt(q.answer) + unit + ').';
        } else {
          var low = val < q.answer;
          var ratio = val > 0 ? (low ? q.answer / val : val / q.answer) : Infinity;
          var off = !isFinite(ratio) ? 'by more than 100×' : ratio >= 2 ? 'by ' + (+ratio.toPrecision(2)) + '×' : 'by ' + Math.round((ratio - 1) * 100) + '%';
          text = 'Off ' + off + ' (too ' + (low ? 'low' : 'high') + '). The answer is ' + fmt(q.answer) + unit + '.';
        }
        var bodyNodes = el('div', { class: 'pq-fb-body' }, [
          renderRuler(q.answer, tol, gaveUp ? null : val),
          q.explain ? el('pre', { class: 'pq-math', text: q.explain }) : null
        ]);
        showFeedback(gaveUp ? 'partial' : ok ? 'pass' : 'miss', text, bodyNodes);
        finish(ok ? 'pass' : 'miss');
      }
      nbtn.addEventListener('click', function () {
        var v = parseNumber(inp.value);
        if (isNaN(v)) { hint.textContent = 'Enter a number, e.g. 120000, 1.2e5 or 120k.'; inp.focus(); return; }
        verdict(v, false);
      });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); nbtn.click(); } });
      reveal.addEventListener('click', function () { verdict(NaN, true); });
    } else if (q.type === 'open') {
      var hints = q.hints || [];
      var shown = 0;
      var steps = [el('li', { class: 'pq-step is-current', text: '① Draft' }), el('li', { class: 'pq-step', text: '② Hints' }), el('li', { class: 'pq-step', text: '③ Model answer' })];
      var stepper = el('ol', { class: 'pq-stepper', 'aria-label': 'Steps' }, steps);
      function setStep(n, allDone) {
        steps.forEach(function (s, i) {
          s.classList.toggle('is-done', allDone || i < n);
          s.classList.toggle('is-current', !allDone && i === n);
          if (!allDone && i === n) s.setAttribute('aria-current', 'step'); else s.removeAttribute('aria-current');
        });
      }
      setStep(0);
      var area = el('textarea', { class: 'pq-textarea', rows: '5', 'aria-labelledby': qid + '-label', placeholder: 'Outline your answer: components first, then the trade-off.' });
      var hintList = el('div', { class: 'pq-hints' });
      var hbtn = el('button', { type: 'button', class: 'pq-btn pq-btn--ghost', text: hints.length ? 'Show a hint (' + hints.length + ')' : 'No hints for this one' });
      if (!hints.length) hbtn.disabled = true;
      var abtn = el('button', { type: 'button', class: 'pq-btn pq-btn--primary', text: 'Reveal model answer' });
      var oactions = el('div', { class: 'pq-actions' }, [hbtn, abtn]);
      var model = el('div', { class: 'pq-model', hidden: true });
      var grade = el('div', { class: 'pq-grade', hidden: true, role: 'group', 'aria-label': 'Grade your answer' });
      body.appendChild(stepper);
      body.appendChild(area);
      body.appendChild(hintList);
      body.appendChild(oactions);
      body.appendChild(model);
      body.appendChild(grade);
      hbtn.addEventListener('click', function () {
        if (shown < hints.length) {
          shown++;
          hintList.appendChild(el('div', { class: 'pq-hint' }, [
            el('span', { class: 'pq-hint-label', text: 'Hint ' + shown }), el('span', { class: 'pq-hint-text', text: hints[shown - 1] })]));
          setStep(1);
        }
        hbtn.textContent = shown < hints.length ? 'Next hint (' + (hints.length - shown) + ' left)' : 'All hints shown';
        if (shown >= hints.length) hbtn.disabled = true;
      });
      abtn.addEventListener('click', function () {
        if (!model.hidden) return;
        model.hidden = false;
        abtn.remove();
        setStep(2);
        model.appendChild(el('p', { class: 'pq-model-label', text: 'Model answer' }));
        String(q.answer || '').split(/\n\n+/).forEach(function (para) { model.appendChild(el('p', { text: para })); });
        grade.hidden = false;
        grade.appendChild(el('span', { class: 'pq-grade-label', text: 'Compare with your draft. How did you do?' }));
        var gbtns = el('div', { class: 'pq-grade-btns' });
        grade.appendChild(gbtns);
        [['Got it', 'pass'], ['Partially', 'partial'], ['Missed it', 'miss']].forEach(function (g) {
          gbtns.appendChild(el('button', { type: 'button', class: 'pq-btn pq-btn--grade pq-grade--' + g[1], text: g[0], onclick: function () {
            Array.prototype.forEach.call(gbtns.querySelectorAll('button'), function (b) { b.disabled = true; b.setAttribute('aria-pressed', 'false'); });
            this.classList.add('is-chosen'); this.setAttribute('aria-pressed', 'true');
            oactions.remove();
            setStep(3, true);
            finish(g[1]);
          } }));
        });
        gbtns.firstChild.focus({ preventScroll: true });
      });
    }
    return card;
  }

  // ─── Answer track (signature) ──────────────────────────────────────────────
  function Track(total, opts) {
    opts = opts || {};
    var cells = [];
    var row = el('div', { class: 'pq-track' + (opts.large ? ' pq-track--lg' : ''), role: 'list', 'aria-label': 'Question results' });
    for (var i = 0; i < total; i++) {
      var c = opts.links
        ? el('a', { class: 'pq-cell', href: '#pq-card-' + (i + 1), role: 'listitem', 'aria-label': 'Question ' + (i + 1) + ': unanswered' })
        : el('span', { class: 'pq-cell', role: 'listitem', 'aria-label': 'Question ' + (i + 1) + ': unanswered' });
      cells.push(c); row.appendChild(c);
    }
    return {
      node: row,
      set: function (i, state) {
        var c = cells[i]; if (!c) return;
        c.classList.remove('is-pass', 'is-miss', 'is-partial');
        if (state) c.classList.add('is-' + state);
        c.setAttribute('aria-label', 'Question ' + (i + 1) + ': ' + (state ? STATUS[state].aria : 'unanswered'));
      },
      current: function (i) { cells.forEach(function (c, j) { c.classList.toggle('is-current', j === i); if (j === i) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current'); }); }
    };
  }

  // ─── Mounting ──────────────────────────────────────────────────────────────
  function mount(data) {
    var all = (data && data.questions) || [];
    var qs = mode === 'full' ? all : all.filter(function (q) { return q.section === section; });
    if (!qs.length) return;
    var article = document.querySelector('.gen-article');
    if (!article) return;
    loadFonts();

    var isFull = mode === 'full';
    var mins = Math.max(1, Math.ceil(qs.reduce(function (s, q) { return s + ((TYPE[q.type] || {}).mins || 1); }, 0)));
    var wrap = el('section', { class: 'practice' + (isFull ? ' practice--full' : ' practice--section'), id: isFull ? 'practice' : 'check-understanding', 'aria-labelledby': 'practice-title' });
    var eyebrow = el('p', { class: 'practice-eyebrow', text: isFull
      ? 'Practice · ' + qs.length + ' questions · ~' + mins + ' min'
      : 'Check · ' + qs.length + (qs.length === 1 ? ' question' : ' questions') });
    var heading = el('h2', { id: 'practice-title', class: 'practice-title', text: isFull ? 'Practice quiz' : 'Check your understanding' });
    var sub = el('p', { class: 'practice-sub', text: isFull
      ? 'On ' + (data.title || 'this topic') + '. Answers are checked as you go, and results stay in this browser.'
      : 'Quick retrieval practice on this section before you move on.' });
    var tools = el('div', { class: 'practice-tools' });
    var head = el('div', { class: 'practice-head' }, [el('div', { class: 'practice-headtext' }, [eyebrow, heading, sub]), tools]);
    var list = el('div', { class: 'practice-list' });
    var strip = el('div', { class: 'practice-strip' + (isFull ? ' practice-strip--sticky' : '') });
    var countEl = el('span', { class: 'practice-count', 'aria-live': 'polite' });
    wrap.appendChild(head);
    wrap.appendChild(strip);
    wrap.appendChild(list);

    var prevBest = (load()[slug] || {});
    var bestChip = null;
    if (isFull) {
      if (prevBest.total) {
        bestChip = el('span', { class: 'practice-best', text: 'Best ' + prevBest.best + '/' + prevBest.total });
        tools.appendChild(bestChip);
      }
      tools.appendChild(el('button', { type: 'button', class: 'pq-btn pq-btn--ghost pq-btn--small', 'aria-label': 'Shuffle questions', onclick: function () { build(shuffle(qs), false); } },
        [el('span', { class: 'pq-ico', 'aria-hidden': 'true', text: '⤨' }), 'Shuffle']));
      tools.appendChild(el('button', { type: 'button', class: 'pq-btn pq-btn--ghost pq-btn--small', 'aria-label': 'Reset quiz', onclick: function () { build(qs, false); } },
        [el('span', { class: 'pq-ico', 'aria-hidden': 'true', text: '↺' }), 'Reset']));
    }

    var state, track, observer;
    function build(order, subset) {
      list.innerHTML = '';
      strip.innerHTML = '';
      if (observer) observer.disconnect();
      state = { order: order, subset: !!subset, results: new Array(order.length), answered: 0, pass: 0, partial: 0, total: order.length };
      track = Track(order.length, { links: true });
      strip.appendChild(track.node);
      strip.appendChild(countEl);
      updateCount();
      var cards = [];
      order.forEach(function (q, i) {
        var card = renderQuestion(q, i, state, function (qq, res) {
          state.results[i] = res;
          state.answered++;
          if (res === 'pass') state.pass++;
          if (res === 'partial') state.partial++;
          record(qq.id, res === 'pass');
          track.set(i, res);
          updateCount();
          if (isFull && state.answered === state.total) finishQuiz();
        });
        cards.push(card);
        list.appendChild(card);
      });
      if ('IntersectionObserver' in window) {
        observer = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) { if (en.isIntersecting) track.current(cards.indexOf(en.target)); });
        }, { rootMargin: '-35% 0px -55% 0px' });
        cards.forEach(function (c) { observer.observe(c); });
      }
    }
    function updateCount() {
      countEl.textContent = state.answered + ' / ' + state.total + ' · ' + state.pass + ' correct';
    }
    function verdictLabel(pct) {
      return pct >= 0.9 ? 'Interview-ready' : pct >= 0.7 ? 'Solid, polish the gaps' : pct >= 0.4 ? 'Review, then retry' : 'Start with the reading';
    }
    function finishQuiz() {
      var newBest = false;
      if (!state.subset) {
        newBest = !prevBest.total || state.pass > (prevBest.best || 0);
        recordScore(state.pass, state.total);
        prevBest = load()[slug] || prevBest;
        if (bestChip) bestChip.textContent = 'Best ' + prevBest.best + '/' + prevBest.total;
        else if (prevBest.total) { bestChip = el('span', { class: 'practice-best', text: 'Best ' + prevBest.best + '/' + prevBest.total }); tools.insertBefore(bestChip, tools.firstChild); }
      }
      var pct = state.total ? state.pass / state.total : 0;
      var order = state.order, results = state.results;

      var scoreBlock = el('div', { class: 'ps-score' }, [
        el('p', { class: 'ps-num' }, [String(state.pass), el('span', { class: 'ps-den', text: '/' + state.total })]),
        el('p', { class: 'ps-verdict' + (state.subset ? '' : pct >= 0.9 ? ' is-pass' : pct >= 0.7 ? '' : ' is-amber'), text: state.subset ? 'Retry of missed questions' : verdictLabel(pct) }),
        state.partial ? el('p', { class: 'ps-partial', text: '+' + state.partial + ' partial' }) : null,
        newBest && !state.subset ? el('span', { class: 'ps-newbest', text: 'New best' }) : null
      ]);

      var bigTrack = Track(order.length, { large: true });
      results.forEach(function (r, i) { bigTrack.set(i, r); });

      var right = el('div', { class: 'ps-detail' }, [el('p', { class: 'ps-label', text: 'Answer track' }), bigTrack.node]);

      // By section, weakest first
      var bySec = {};
      order.forEach(function (q, i) {
        if (!q.section || !SECTION_LABEL[q.section]) return;
        (bySec[q.section] = bySec[q.section] || []).push(results[i]);
      });
      var secs = Object.keys(bySec).map(function (s) {
        var r = bySec[s], score = r.filter(function (x) { return x === 'pass'; }).length + 0.5 * r.filter(function (x) { return x === 'partial'; }).length;
        return { s: s, r: r, ratio: score / r.length };
      }).sort(function (a, b) { return a.ratio - b.ratio || sectionNum(a.s) - sectionNum(b.s); }).slice(0, 4);
      if (secs.length && m) {
        var secList = el('ul', { class: 'ps-sections' });
        secs.forEach(function (x) {
          var mini = el('span', { class: 'ps-mini', 'aria-hidden': 'true' });
          x.r.forEach(function (r) { mini.appendChild(el('span', { class: 'pq-cell is-' + r })); });
          var passN = x.r.filter(function (r) { return r === 'pass'; }).length;
          secList.appendChild(el('li', null, [
            el('span', { class: 'ps-secname' }, [secChip(x.s)]),
            mini,
            el('span', { class: 'pq-sr', text: passN + ' of ' + x.r.length + ' correct' }),
            el('a', { class: 'ps-reread', href: sectionHref(x.s), text: 'Reread →' })
          ]));
        });
        right.appendChild(el('p', { class: 'ps-label', text: 'By section, weakest first' }));
        right.appendChild(secList);
      }
      // By type
      var byType = {};
      order.forEach(function (q, i) {
        var t = byType[q.type] = byType[q.type] || { pass: 0, n: 0 };
        t.n++; if (results[i] === 'pass') t.pass++;
      });
      var typeParts = ['mcq', 'multi', 'numeric', 'open'].filter(function (t) { return byType[t]; }).map(function (t) {
        return TYPE[t].short + ' ' + byType[t].pass + '/' + byType[t].n + (t === 'open' ? ' (self-graded)' : '');
      });
      right.appendChild(el('p', { class: 'ps-label', text: 'By type' }));
      right.appendChild(el('p', { class: 'ps-types', text: typeParts.join(' · ') }));

      var missedQs = order.filter(function (q, i) { return results[i] !== 'pass'; });
      var actions = el('div', { class: 'ps-actions' }, [
        missedQs.length ? el('button', { type: 'button', class: 'pq-btn pq-btn--primary', text: 'Retry missed only (' + missedQs.length + ')', onclick: function () { build(missedQs, true); scrollTop(); } }) : null,
        el('button', { type: 'button', class: 'pq-btn pq-btn--ghost', text: 'Retry all', onclick: function () { build(qs, false); scrollTop(); } }),
        el('button', { type: 'button', class: 'pq-btn pq-btn--ghost', text: 'Shuffle', onclick: function () { build(shuffle(qs), false); scrollTop(); } })
      ]);

      var summary = el('div', { class: 'practice-summary', role: 'status', tabindex: '-1', 'aria-label': 'Results: ' + state.pass + ' of ' + state.total + ' correct' }, [
        el('div', { class: 'ps-grid' }, [scoreBlock, right]),
        actions
      ]);
      list.appendChild(summary);
    }
    function scrollTop() {
      wrap.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }

    if (!isFull && m) {
      wrap.appendChild(el('a', { class: 'practice-more', href: '/problems/' + slug + '/10-interview-tips.html#practice', text: 'Take the full ' + all.length + '-question quiz →' }));
    }
    build(qs, false);
    article.parentNode.insertBefore(wrap, article.nextSibling);

    // Add to the page TOC if present
    var toc = document.querySelector('.gen-toc-nav');
    if (toc) toc.appendChild(el('a', { href: '#' + wrap.id, class: 'toc-link', text: heading.textContent }));
    if (window.location.hash === '#' + wrap.id) setTimeout(function () { wrap.scrollIntoView(); }, 50);
  }

  function start() {
    if (!window.fetch) return;
    fetch(dataUrl, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) mount(d); })
      .catch(function () { /* no practice data for this page */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
