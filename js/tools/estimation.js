/* Back-of-envelope estimation calculator. Everything runs in the browser; the
   only persistence is the URL hash so an estimate can be bookmarked or shared. */
(function () {
  'use strict';

  var PRESETS = {
    twitter: { label: 'Twitter', dau: 200, writes: 2.5, ratio: 100, size: 1, sizeUnit: 'KB', years: 5, repl: 3, peak: 3, perServer: 2000,
      note: 'Tweets are small, but a 100:1 read ratio makes the read path, timelines and cache, the real design problem.' },
    youtube: { label: 'YouTube', dau: 800, writes: 0.0006, ratio: 8000, size: 50, sizeUnit: 'MB', years: 10, repl: 3, peak: 2, perServer: 500,
      note: 'Writes are rare but large (about 50 MB per video for the rendition most people watch). Egress dominates, so a CDN is not optional.' },
    shortener: { label: 'URL shortener', dau: 100, writes: 1, ratio: 10, size: 500, sizeUnit: 'B', years: 5, repl: 3, peak: 2, perServer: 5000,
      note: 'Tiny records and modest QPS: the whole dataset fits on a handful of machines, so keep the design simple.' },
    chat: { label: 'Chat', dau: 500, writes: 40, ratio: 2, size: 100, sizeUnit: 'B', years: 5, repl: 3, peak: 3, perServer: 10000,
      note: 'High write QPS of small messages. Connection count and fan-out drive the design more than storage does.' },
    llmchat: { label: 'LLM chat (tokens)', dau: 50, writes: 8, ratio: 1, size: 2, sizeUnit: 'KB', years: 1, repl: 3, peak: 3, perServer: 2000,
      note: '400M messages a day is only about 14K messages/s at peak and under a petabyte a year with 3 replicas: modest by these measures. The real cost is tokens. 400 output tokens per message is about 5.6M output tokens/s at peak, which needs thousands of GPUs. Size that part with the <a href="/tools/llm-capacity.html">LLM serving calculator</a>.' }
  };
  var UNIT = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9 };
  var FIELDS = ['dau', 'writes', 'ratio', 'size', 'sizeUnit', 'years', 'repl', 'peak', 'perServer'];
  var DAY = 86400;

  function $(id) { return document.getElementById(id); }

  function num(n) {
    if (!isFinite(n)) return '—';
    var a = Math.abs(n), s;
    if (a >= 1e12) s = (n / 1e12).toFixed(a >= 1e13 ? 0 : 1) + 'T';
    else if (a >= 1e9) s = (n / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B';
    else if (a >= 1e6) s = (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
    else if (a >= 1e4) s = (n / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K';
    else if (a >= 100) s = Math.round(n).toLocaleString('en-US');
    else if (a >= 1) s = n.toFixed(1).replace(/\.0$/, '');
    else if (a === 0) s = '0';
    else s = n.toPrecision(2);
    return s.replace('.0K', 'K').replace('.0M', 'M').replace('.0B', 'B').replace('.0T', 'T');
  }
  function bytes(b) {
    if (!isFinite(b)) return '—';
    var u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'], i = 0;
    while (Math.abs(b) >= 1000 && i < u.length - 1) { b /= 1000; i++; }
    return (b >= 100 ? Math.round(b) : b >= 10 ? b.toFixed(1) : b.toFixed(2)).toString().replace(/\.0+$/, '') + ' ' + u[i];
  }
  function bits(bytesPerSec) {
    var b = bytesPerSec * 8, u = ['bps', 'Kbps', 'Mbps', 'Gbps', 'Tbps', 'Pbps'], i = 0;
    while (b >= 1000 && i < u.length - 1) { b /= 1000; i++; }
    return (b >= 100 ? Math.round(b) : b.toFixed(1)).toString().replace(/\.0$/, '') + ' ' + u[i];
  }

  function read() {
    var v = {};
    FIELDS.forEach(function (f) {
      var el = $('est-' + f);
      v[f] = f === 'sizeUnit' ? el.value : Math.max(0, parseFloat(el.value) || 0);
    });
    return v;
  }

  function compute(v) {
    var users = v.dau * 1e6;
    var size = v.size * UNIT[v.sizeUnit];
    var writesDay = users * v.writes;
    var readsDay = writesDay * v.ratio;
    var wqps = writesDay / DAY, rqps = readsDay / DAY;
    var peakTotal = (wqps + rqps) * v.peak;
    var storeDay = writesDay * size;
    var storeTotal = storeDay * 365 * v.years * v.repl;
    var ingress = wqps * size, egress = rqps * size;
    var cache = readsDay * size * 0.2;
    var servers = v.perServer > 0 ? Math.ceil(peakTotal / v.perServer) : NaN;
    return { users: users, size: size, writesDay: writesDay, readsDay: readsDay, wqps: wqps, rqps: rqps,
      peakW: wqps * v.peak, peakR: rqps * v.peak, peakTotal: peakTotal, storeDay: storeDay,
      storeYear: storeDay * 365, storeTotal: storeTotal, ingress: ingress, egress: egress,
      peakEgress: egress * v.peak, cache: cache, servers: servers };
  }

  function line(label, formula, result, unit, key) {
    return '<div class="ws-line' + (key ? ' ws-line--key' : '') + '"><span class="ws-label">' + label +
      '</span><span class="ws-formula">' + formula + '</span><span class="ws-result" data-k="' + label + '">' +
      result + (unit ? '<small>' + unit + '</small>' : '') + '</span></div>';
  }

  var last = {};
  function render() {
    var v = read(), r = compute(v);
    var sz = v.size + ' ' + v.sizeUnit;
    var html = '';
    html += '<div class="ws-group"><h3>Traffic</h3>' +
      line('Writes per day', num(r.users) + ' users × ' + v.writes + ' writes', num(r.writesDay), '/day') +
      line('Reads per day', num(r.writesDay) + ' × ' + v.ratio + ' reads per write', num(r.readsDay), '/day') +
      line('Write QPS (avg)', num(r.writesDay) + ' ÷ 86,400 s', num(r.wqps), 'QPS', true) +
      line('Read QPS (avg)', num(r.readsDay) + ' ÷ 86,400 s', num(r.rqps), 'QPS', true) +
      line('Peak QPS (total)', '(' + num(r.wqps) + ' + ' + num(r.rqps) + ') × ' + v.peak + ' peak factor', num(r.peakTotal), 'QPS', true) +
      '</div>';
    html += '<div class="ws-group"><h3>Storage</h3>' +
      line('New data per day', num(r.writesDay) + ' × ' + sz, bytes(r.storeDay), '') +
      line('New data per year', bytes(r.storeDay) + ' × 365', bytes(r.storeYear), '') +
      line('Total stored', bytes(r.storeYear) + ' × ' + v.years + ' yr × ' + v.repl + ' replicas', bytes(r.storeTotal), '', true) +
      '</div>';
    html += '<div class="ws-group"><h3>Bandwidth</h3>' +
      line('Ingress (avg)', num(r.wqps) + ' QPS × ' + sz, bytes(r.ingress), '/s · ' + bits(r.ingress)) +
      line('Egress (avg)', num(r.rqps) + ' QPS × ' + sz, bytes(r.egress), '/s · ' + bits(r.egress)) +
      line('Egress (peak)', bytes(r.egress) + '/s × ' + v.peak, bytes(r.peakEgress), '/s · ' + bits(r.peakEgress), true) +
      '</div>';
    html += '<div class="ws-group"><h3>Memory &amp; servers</h3>' +
      line('Cache (80/20 rule)', 'upper bound: 20% × ' + num(r.readsDay) + ' reads × ' + sz, bytes(r.cache), '', true) +
      line('App servers at peak', num(r.peakTotal) + ' ÷ ' + num(v.perServer) + ' QPS per server', isFinite(r.servers) ? num(r.servers) : '—', 'servers', true) +
      '</div>';
    var out = $('est-sheet');
    out.innerHTML = html;
    // briefly highlight values that changed since the last render
    out.querySelectorAll('.ws-result').forEach(function (el) {
      var k = el.getAttribute('data-k');
      if (last[k] !== undefined && last[k] !== el.textContent) el.classList.add('ws-flash');
      last[k] = el.textContent;
    });
    $('est-summary').textContent = 'Peak ' + num(r.peakTotal) + ' QPS, ' + bytes(r.storeTotal) + ' stored, ' +
      bytes(r.cache) + ' cache, about ' + (isFinite(r.servers) ? num(r.servers) : 'unknown') + ' servers.';
    takeaways(v, r);
    writeHash(v);
  }

  function takeaways(v, r) {
    var t = [];
    if (r.peakTotal < 1000) t.push('Under 1K peak QPS: a single well-provisioned database with a replica is enough. Say so, then design for growth.');
    else if (r.peakTotal < 50000) t.push('Thousands of QPS: a stateless app tier behind a load balancer plus a read-through cache handles this comfortably.');
    else t.push('Tens of thousands of QPS or more: plan for sharding, multiple cache tiers and regional deployments.');
    if (v.ratio >= 10) t.push('Read-heavy (' + v.ratio + ':1): optimise the read path with caching, denormalised views or precomputed results.');
    else if (v.ratio <= 2) t.push('Write-heavy: favour append-friendly storage (LSM-tree databases, logs) and partition writes evenly.');
    if (r.storeTotal > 1e15) t.push('Petabyte scale: use object storage with tiering (hot, warm, cold) and never a single relational database.');
    else if (r.storeTotal < 1e12) t.push('Under a terabyte in total: the dataset fits on one machine. Sharding is for throughput, not capacity.');
    if (r.cache > 10e12) t.push('A hot set of ' + bytes(r.cache) + ' is CDN-scale, not RAM-scale: keep metadata and small objects in memory and serve large objects from CDN edge disks. The 80/20 formula also counts repeat reads, so it overestimates for large objects.');
    else if (r.cache < 256e9 && r.cache > 0) t.push('The hot set (' + bytes(r.cache) + ') fits in the RAM of a small cache cluster.');
    if (r.peakEgress > 1e10) t.push('Peak egress above 80 Gbps: serve content from a CDN close to users.');
    var preset = currentPreset();
    var html = '<strong>What these numbers tell an interviewer</strong><ul>' + t.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ul>';
    if (preset) html += '<p style="margin:.6rem 0 0"><strong>' + PRESETS[preset].label + ':</strong> ' + PRESETS[preset].note + '</p>';
    $('est-takeaways').innerHTML = html;
  }

  function currentPreset() {
    var b = document.querySelector('.est-presets button[aria-pressed="true"]');
    return b ? b.getAttribute('data-preset') : null;
  }

  function apply(p) {
    FIELDS.forEach(function (f) { $('est-' + f).value = p[f]; });
  }

  function setPressed(name) {
    document.querySelectorAll('.est-presets button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-preset') === name ? 'true' : 'false');
    });
  }

  function writeHash(v) {
    var q = FIELDS.map(function (f) { return f + '=' + encodeURIComponent(v[f]); }).join('&');
    history.replaceState(null, '', '#' + q);
  }
  function readHash() {
    if (!location.hash || location.hash.length < 3) return false;
    var p = {};
    location.hash.slice(1).split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
    });
    var ok = false;
    FIELDS.forEach(function (f) {
      if (p[f] === undefined) return;
      if (f === 'sizeUnit' && !UNIT[p[f]]) return;
      $('est-' + f).value = p[f]; ok = true;
    });
    return ok;
  }

  document.addEventListener('DOMContentLoaded', function () {
    var presetBox = document.querySelector('.est-presets');
    presetBox.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-preset]');
      if (!b) return;
      var name = b.getAttribute('data-preset');
      apply(PRESETS[name]);
      setPressed(name);
      render();
    });
    document.getElementById('est-form').addEventListener('input', function () { setPressed(null); render(); });
    document.getElementById('est-form').addEventListener('submit', function (e) { e.preventDefault(); });
    $('est-copy').addEventListener('click', function () {
      var btn = this;
      var done = function () { btn.textContent = 'Link copied'; setTimeout(function () { btn.textContent = 'Copy link to this estimate'; }, 1800); };
      var fallback = function () { btn.textContent = 'Copy the URL from the address bar'; };
      if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(done, fallback);
      else fallback();
    });
    if (!readHash()) { apply(PRESETS.twitter); setPressed('twitter'); }
    render();
  });
})();
