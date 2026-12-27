/* RAG chunking playground. Splits text with four strategies, renders boundaries and overlap,
   runs a toy BM25 keyword search over the chunks, and sizes vector storage for a corpus.
   Everything runs in the browser; nothing is stored or sent anywhere. Tokens ≈ characters ÷ 4. */
(function () {
  'use strict';

  var CPT = 4; // characters per token (rule of thumb for English)
  var DESC = {
    fixed: 'Cuts every N tokens regardless of meaning, snapping to the nearest space. Simple and predictable, but it splits sentences and facts.',
    sentence: 'Packs whole sentences until the chunk is full, so no sentence is cut. Chunks can still straddle two sections.',
    heading: 'Never crosses a heading: each section is packed by sentences and every chunk carries its heading path as metadata, which helps both retrieval and citations.',
    recursive: 'Tries paragraph breaks first, then line breaks, then sentences, then spaces, and merges the pieces back up to the size limit. A common library default.'
  };
  var STOP = {};
  ('a an and are as at be by can do does for from has have how i if in into is it its of on or our that the their them then there these they this to up was we what when where which who will with within you your').split(' ').forEach(function (w) { STOP[w] = 1; });

  var T = '', chunks = [], strategy = 'fixed', hits = [];

  function $(id) { return document.getElementById(id); }
  function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function tok(chars) { return Math.max(0, Math.round(chars / CPT)); }

  // ─── Units ───
  function trimSpan(s, e) {
    while (s < e && /\s/.test(T[s])) s++;
    while (e > s && /\s/.test(T[e - 1])) e--;
    return [s, e];
  }
  // Sentences, plus every line break as a hard sentence end (headings, list items, paragraphs).
  function sentenceUnits(s, e) {
    var out = [], start = s;
    for (var i = s; i < e; i++) {
      var c = T[i];
      var endHere = c === '\n' || ((c === '.' || c === '!' || c === '?') && (i + 1 >= e || /\s/.test(T[i + 1])));
      if (endHere) {
        var sp = trimSpan(start, i + 1);
        if (sp[1] > sp[0]) out.push({ s: sp[0], e: sp[1] });
        start = i + 1;
      }
    }
    var last = trimSpan(start, e);
    if (last[1] > last[0]) out.push({ s: last[0], e: last[1] });
    return out;
  }

  // Greedy packer shared by sentence, heading-aware and recursive strategies.
  function pack(units, maxC, ovC) {
    var out = [], cur = [];
    function close() {
      if (!cur.length) return;
      out.push({ s: cur[0].s, e: cur[cur.length - 1].e, path: cur[0].path || '' });
    }
    units.forEach(function (u) {
      if (u.hard && cur.length) { close(); cur = []; }
      if (cur.length && (u.e - cur[0].s) > maxC) {
        close();
        var carry = [], tot = 0;
        for (var i = cur.length - 1; i >= 0; i--) {
          var l = cur[i].e - cur[i].s;
          if (tot + l > ovC) break;
          carry.unshift(cur[i]); tot += l;
        }
        if (carry.length === cur.length) carry.shift(); // overlap may not swallow a whole chunk
        if (carry.length && (u.e - carry[0].s) > maxC) carry = []; // overlap that leaves no room is dropped
        cur = carry;
      }
      cur.push(u);
    });
    close();
    return out;
  }

  function fixedChunks(maxC, ovC) {
    var out = [], n = T.length, start = trimSpan(0, n)[0];
    var step = Math.max(CPT, maxC - ovC);
    while (start < n) {
      var end = Math.min(n, start + maxC);
      if (end < n) { // snap back to a space in the last 15% of the window
        var floor = start + Math.floor(maxC * 0.85);
        for (var j = end; j > floor; j--) if (/\s/.test(T[j])) { end = j; break; }
      }
      var sp = trimSpan(start, end);
      if (sp[1] > sp[0]) out.push({ s: sp[0], e: sp[1], path: '' });
      if (end >= n) break;
      var next = Math.max(start + step, end - ovC);
      if (ovC === 0) next = end;
      while (next < n && !/\s/.test(T[next - 1] || ' ')) next++; // start at a word boundary
      if (next <= start) next = end;
      start = next;
    }
    return out;
  }

  function headingUnits() {
    var units = [], path = [], lines = /^(#{1,6})\s+(.+)$/gm, m, marks = [];
    while ((m = lines.exec(T))) marks.push({ at: m.index, level: m[1].length, title: m[2].trim() });
    var bounds = marks.length ? marks : [{ at: 0, level: 1, title: '' }];
    if (bounds[0].at > 0) bounds.unshift({ at: 0, level: 1, title: '' });
    bounds.forEach(function (b, k) {
      if (b.title) { path = path.slice(0, b.level - 1); path[b.level - 1] = b.title; }
      var end = k + 1 < bounds.length ? bounds[k + 1].at : T.length;
      var p = path.filter(Boolean).join(' › ');
      sentenceUnits(b.at, end).forEach(function (u, i) { u.path = p; u.hard = i === 0; units.push(u); });
    });
    return units;
  }

  function recursiveUnits(maxC) {
    var SEPS = [/\n\s*\n/g, /\n/g, /(?<=[.!?])\s+/g, /\s+/g];
    function split(s, e, level) {
      if (e - s <= maxC || level >= SEPS.length) return [{ s: s, e: e }];
      var re = new RegExp(SEPS[level].source, 'g'), seg = T.slice(s, e), pieces = [], last = 0, m;
      while ((m = re.exec(seg))) { if (m.index > last) pieces.push([s + last, s + m.index]); last = m.index + m[0].length; if (!m[0].length) re.lastIndex++; }
      if (last < seg.length) pieces.push([s + last, e]);
      if (pieces.length <= 1) return split(s, e, level + 1);
      var out = [];
      pieces.forEach(function (p) {
        var sp = trimSpan(p[0], p[1]);
        if (sp[1] <= sp[0]) return;
        out = out.concat(sp[1] - sp[0] > maxC ? split(sp[0], sp[1], level + 1) : [{ s: sp[0], e: sp[1] }]);
      });
      return out;
    }
    var all = trimSpan(0, T.length);
    return split(all[0], all[1], 0);
  }

  function makeChunks() {
    var maxC = +$('rag-size').value * CPT, ovC = +$('rag-overlap').value * CPT;
    if (!T.trim()) return [];
    if (strategy === 'fixed') return fixedChunks(maxC, ovC);
    if (strategy === 'sentence') return pack(sentenceUnits(0, T.length), maxC, ovC);
    if (strategy === 'heading') return pack(headingUnits(), maxC, ovC);
    return pack(recursiveUnits(maxC), maxC, ovC);
  }

  // ─── BM25-lite ───
  function terms(s) {
    return (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter(function (w) { return !STOP[w]; }).map(function (w) {
      if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
      if (w.length > 4 && /ing$/.test(w)) return w.slice(0, -3);
      if (w.length > 4 && /ed$/.test(w)) return w.slice(0, -2);
      if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
      return w;
    });
  }
  function search(q) {
    var qt = terms(q);
    if (!qt.length || !chunks.length) return [];
    var docs = chunks.map(function (c) { return terms(T.slice(c.s, c.e) + ' ' + (c.path || '')); });
    var N = docs.length, avg = docs.reduce(function (a, d) { return a + d.length; }, 0) / N, k1 = 1.2, b = 0.75;
    var df = {};
    qt.forEach(function (t) { if (df[t] === undefined) df[t] = docs.filter(function (d) { return d.indexOf(t) >= 0; }).length; });
    return docs.map(function (d, i) {
      var score = 0, matched = [];
      qt.forEach(function (t) {
        var f = d.filter(function (w) { return w === t; }).length;
        if (!f) return;
        if (matched.indexOf(t) < 0) matched.push(t);
        var idf = Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5));
        score += idf * f * (k1 + 1) / (f + k1 * (1 - b + b * d.length / avg));
      });
      return { i: i, score: score, matched: matched };
    }).filter(function (r) { return r.score > 0; }).sort(function (a, b2) { return b2.score - a.score; }).slice(0, 3);
  }

  // ─── Rendering ───
  function endsCleanly(c) {
    var ch = T[c.e - 1], nx = T[c.e];
    return c.e >= T.length || /[.!?:]/.test(ch) || nx === '\n';
  }

  function renderView() {
    var cuts = {};
    cuts[0] = 1; cuts[T.length] = 1;
    chunks.forEach(function (c) { cuts[c.s] = 1; cuts[c.e] = 1; });
    var pts = Object.keys(cuts).map(Number).sort(function (a, b) { return a - b; });
    var starts = {};
    chunks.forEach(function (c, i) { (starts[c.s] = starts[c.s] || []).push(i); });
    var hitSet = {};
    hits.forEach(function (h, rank) { hitSet[h.i] = rank + 1; });
    var html = '';
    for (var k = 0; k < pts.length - 1; k++) {
      var a = pts[k], b = pts[k + 1], cover = [];
      chunks.forEach(function (c, i) { if (c.s <= a && c.e >= b) cover.push(i); });
      if (starts[a]) starts[a].forEach(function (i) { html += '<span class="rag-mark" aria-hidden="true">' + (i + 1) + '</span>'; });
      var text = esc(T.slice(a, b));
      if (!cover.length) { html += '<span class="seg seg-none">' + text + '</span>'; continue; }
      var cls = 'seg ' + (cover[0] % 2 ? 'seg-b' : 'seg-a');
      if (cover.length > 1) cls += ' seg-ov';
      if (cover.some(function (i) { return hitSet[i] === 1; })) cls += ' seg-hit';
      html += '<span class="' + cls + '" data-c="' + cover.join(' ') + '">' + text + '</span>';
    }
    $('rag-view').innerHTML = html;
  }

  function renderList() {
    var hitSet = {};
    hits.forEach(function (h, rank) { hitSet[h.i] = rank + 1; });
    $('rag-list').innerHTML = chunks.map(function (c, i) {
      var prev = chunks[i - 1], ov = prev && prev.e > c.s ? tok(prev.e - c.s) : 0;
      var txt = T.slice(c.s, c.e).replace(/\s+/g, ' ');
      var meta = '<span>' + tok(c.e - c.s) + ' tok</span>' + (ov ? '<span class="ov">overlaps previous by ' + ov + ' tok</span>' : '') +
        (endsCleanly(c) ? '' : '<span class="cut">ends mid-sentence</span>') + (hitSet[i] ? '<span class="hit">match #' + hitSet[i] + '</span>' : '');
      return '<li class="rag-chunk' + (i % 2 ? ' is-b' : ' is-a') + (hitSet[i] ? ' is-hit' : '') + '"><button type="button" data-i="' + i + '" aria-label="Show chunk ' + (i + 1) + ' in the document">' +
        '<span class="n">' + (i + 1) + '</span><span class="body">' + (c.path ? '<span class="path">' + esc(c.path) + '</span>' : '') +
        '<span class="meta">' + meta + '</span><span class="pv">' + esc(txt.length > 170 ? txt.slice(0, 170) + '…' : txt) + '</span></span></button></li>';
    }).join('') || '<li class="rag-empty">Paste some text to see chunks.</li>';
  }

  function renderStats() {
    if (!chunks.length) { $('rag-stats').innerHTML = ''; return; }
    var lens = chunks.map(function (c) { return tok(c.e - c.s); });
    var sum = lens.reduce(function (a, b) { return a + b; }, 0);
    var docTok = tok(trimSpan(0, T.length)[1] - trimSpan(0, T.length)[0]);
    var cut = chunks.filter(function (c) { return !endsCleanly(c); }).length;
    var over = docTok ? Math.max(0, Math.round((sum - docTok) / docTok * 100)) : 0;
    var cells = [
      ['Chunks', chunks.length, 'from ' + docTok.toLocaleString('en-US') + ' tokens'],
      ['Average size', Math.round(sum / chunks.length), 'tokens (' + Math.min.apply(null, lens) + '–' + Math.max.apply(null, lens) + ')'],
      ['Stored twice', over + '%', 'extra tokens from overlap'],
      ['Ends mid-sentence', cut + ' of ' + chunks.length, cut ? 'facts may be split' : 'every chunk ends cleanly']
    ];
    $('rag-stats').innerHTML = cells.map(function (c, k) {
      return '<div class="rag-stat' + (k === 3 && cut ? ' is-warn' : '') + '"><span class="l">' + c[0] + '</span><span class="v">' + c[1] + '</span><span class="s">' + c[2] + '</span></div>';
    }).join('');
  }

  function renderResults() {
    var q = $('rag-q').value.trim();
    if (!q) { $('rag-results').innerHTML = ''; return; }
    if (!hits.length) { $('rag-results').innerHTML = '<li class="rag-empty">No chunk contains these words. Keyword search needs the exact terms; vector search would also catch paraphrases.</li>'; return; }
    var top = hits[0].score;
    $('rag-results').innerHTML = hits.map(function (h, rank) {
      var c = chunks[h.i], txt = T.slice(c.s, c.e).replace(/\s+/g, ' ');
      var re = new RegExp('\\b(' + h.matched.map(function (t) { return t.replace(/[^a-z0-9]/g, ''); }).join('|') + ')[a-z]*', 'gi');
      var pv = esc(txt.length > 260 ? txt.slice(0, 260) + '…' : txt).replace(re, '<mark>$&</mark>');
      return '<li><div class="rr-head"><span class="rr-rank">#' + (rank + 1) + '</span><button type="button" data-i="' + h.i + '">Chunk ' + (h.i + 1) + '</button>' +
        (c.path ? '<span class="path">' + esc(c.path) + '</span>' : '') +
        '<span class="rr-score"><span class="rr-bar" style="width:' + Math.round(h.score / top * 100) + '%"></span>' + h.score.toFixed(2) + '</span></div><p>' + pv + '</p></li>';
    }).join('');
  }

  function run() {
    T = $('rag-text').value.replace(/\r\n?/g, '\n');
    chunks = makeChunks();
    hits = search($('rag-q').value);
    renderStats(); renderView(); renderList(); renderResults();
  }

  function focusChunk(i) {
    var c = chunks[i]; if (!c) return;
    var segs = $('rag-view').querySelectorAll('.seg[data-c]');
    var first = null;
    segs.forEach(function (s) {
      var on = s.getAttribute('data-c').split(' ').indexOf(String(i)) >= 0;
      s.classList.toggle('seg-focus', on);
      if (on && !first) first = s;
    });
    if (first) {
      var view = $('rag-view');
      view.scrollTop = Math.max(0, first.offsetTop - view.offsetTop - 24);
    }
  }

  // ─── Corpus calculator ───
  function bytes(b) {
    var u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'], i = 0;
    while (b >= 1000 && i < u.length - 1) { b /= 1000; i++; }
    return (b >= 100 ? Math.round(b) : b >= 10 ? b.toFixed(1) : b.toFixed(2)).toString().replace(/\.0+$/, '') + ' ' + u[i];
  }
  function num(n) {
    if (!isFinite(n)) return '—';
    var a = Math.abs(n);
    if (a >= 1e12) return (n / 1e12).toFixed(1).replace(/\.0$/, '') + 'T';
    if (a >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
    if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (a >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    if (a >= 100) return Math.round(n).toLocaleString('en-US');
    return (Math.round(n * 10) / 10).toString();
  }
  function line(label, formula, result, unit, key) {
    return '<div class="ws-line' + (key ? ' ws-line--key' : '') + '"><span class="ws-label">' + label + '</span><span class="ws-formula">' + formula +
      '</span><span class="ws-result">' + result + (unit ? '<small>' + unit + '</small>' : '') + '</span></div>';
  }
  function corpus() {
    var v = {};
    ['docs', 'doctok', 'csize', 'coverlap', 'dims', 'pq', 'churn'].forEach(function (k) { v[k] = Math.max(0, parseFloat($('rag-' + k).value) || 0); });
    var size = Math.max(1, v.csize), ov = Math.min(v.coverlap, size - 1);
    var perDoc = v.doctok <= size ? 1 : Math.ceil((v.doctok - ov) / (size - ov));
    var total = v.docs * 1e6 * perDoc;
    var f32 = total * v.dims * 4, i8 = total * v.dims, pq = total * v.pq, links = total * 2 * 16 * 4;
    var changed = v.docs * 1e6 * v.churn / 100, emb = changed * perDoc;
    var dup = v.doctok > 0 ? Math.max(0, (perDoc * size) / v.doctok - 1) : 0;
    $('rag-sheet').innerHTML =
      '<div class="ws-group"><h3>Chunks</h3>' +
      line('Chunks per document', v.doctok <= size ? 'document fits in one chunk' : '⌈(' + num(v.doctok) + ' − ' + ov + ') ÷ (' + size + ' − ' + ov + ')⌉', num(perDoc), '') +
      line('Total chunks', num(v.docs) + 'M docs × ' + perDoc, num(total), 'vectors', true) +
      line('Overlap overhead', perDoc + ' × ' + size + ' ÷ ' + num(v.doctok) + ' − 1', Math.round(dup * 100) + '%', 'more tokens embedded') +
      '</div><div class="ws-group"><h3>Vector storage (raw)</h3>' +
      line('float32', num(total) + ' × ' + v.dims + ' dims × 4 B', bytes(f32), '', true) +
      line('int8 (scalar quantized)', num(total) + ' × ' + v.dims + ' × 1 B', bytes(i8), '') +
      line('Product quantization', num(total) + ' × ' + v.pq + ' B codes', bytes(pq), '', true) +
      line('HNSW graph links (M = 16)', num(total) + ' × 2 × 16 links × 4 B', bytes(links), 'on top of vectors') +
      '</div><div class="ws-group"><h3>Freshness</h3>' +
      line('Re-embeddings per day', num(changed) + ' changed docs × ' + perDoc + ' chunks', num(emb), '/day') +
      line('Embedding rate', num(emb) + ' ÷ 86,400 s', num(emb / 86400), 'chunks/s', true) +
      line('Embedding tokens per day', num(emb) + ' × ' + size + ' tok', num(emb * size), 'tok/day') +
      '</div>';
  }

  document.addEventListener('DOMContentLoaded', function () {
    var debounce;
    function setStrategy(s) {
      strategy = s;
      document.querySelectorAll('#rag-strategy button').forEach(function (b) { b.setAttribute('aria-checked', b.getAttribute('data-s') === s ? 'true' : 'false'); b.tabIndex = b.getAttribute('data-s') === s ? 0 : -1; });
      $('rag-strategy-desc').textContent = DESC[s];
      run();
    }
    $('rag-strategy').addEventListener('click', function (e) { var b = e.target.closest('button[data-s]'); if (b) setStrategy(b.getAttribute('data-s')); });
    $('rag-strategy').addEventListener('keydown', function (e) {
      if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].indexOf(e.key) < 0) return;
      e.preventDefault();
      var order = ['fixed', 'sentence', 'heading', 'recursive'], i = order.indexOf(strategy);
      i = (i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : order.length - 1)) % order.length;
      setStrategy(order[i]);
      document.querySelector('#rag-strategy button[data-s="' + order[i] + '"]').focus();
    });
    function syncSliders() {
      var size = +$('rag-size').value, ov = $('rag-overlap');
      ov.max = Math.max(0, Math.floor(size / 2));
      if (+ov.value > +ov.max) ov.value = ov.max;
      $('rag-size-out').textContent = size;
      $('rag-overlap-out').textContent = ov.value;
    }
    ['rag-size', 'rag-overlap'].forEach(function (id) { $(id).addEventListener('input', function () { syncSliders(); run(); }); });
    $('rag-text').addEventListener('input', function () { clearTimeout(debounce); debounce = setTimeout(run, 200); });
    $('rag-reset').addEventListener('click', function () { $('rag-text').value = $('rag-text').defaultValue; run(); });
    $('rag-q').addEventListener('input', function () { clearTimeout(debounce); debounce = setTimeout(run, 150); });
    document.querySelector('.rag-examples').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-q]'); if (!b) return;
      $('rag-q').value = b.getAttribute('data-q'); run();
      if (hits.length) focusChunk(hits[0].i);
    });
    document.addEventListener('click', function (e) {
      var b = e.target.closest('#rag-list button[data-i], #rag-results button[data-i]');
      if (b) focusChunk(+b.getAttribute('data-i'));
    });
    $('rag-corpus-form').addEventListener('input', corpus);
    $('rag-corpus-form').addEventListener('submit', function (e) { e.preventDefault(); });
    $('rag-link').addEventListener('click', function () { $('rag-csize').value = $('rag-size').value; $('rag-coverlap').value = $('rag-overlap').value; corpus(); });
    syncSliders();
    setStrategy('fixed');
    corpus();
  });
})();
