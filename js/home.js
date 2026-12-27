/**
 * Home page behaviour
 * - Latency ledger: request packet travels the read path once per run, writing per-hop latency
 *   into a ledger and a 15 ms budget bar (static final state without JS / with reduced motion)
 * - "Pick up where you left off" + per-category / per-path progress from localStorage
 *   (reads 'sysdesign-progress' written by /js/generated-page.js; never writes it)
 */
(function () {
  'use strict';

  var SECTIONS = [
    '01-problem-statement', '02-scale-constraints', '03-architecture', '04-database-design',
    '05-api-design', '06-scaling-considerations', '07-tradeoffs-alternatives',
    '08-variations-followups', '09-security-privacy', '10-interview-tips'
  ];
  var SECTION_TITLES = {
    '01-problem-statement': 'Problem statement', '02-scale-constraints': 'Scale & constraints',
    '03-architecture': 'Architecture', '04-database-design': 'Database design',
    '05-api-design': 'API design', '06-scaling-considerations': 'Scaling',
    '07-tradeoffs-alternatives': 'Trade-offs', '08-variations-followups': 'Variations & follow-ups',
    '09-security-privacy': 'Security & privacy', '10-interview-tips': 'Interview tips'
  };
  var NAMES = {
    'ad-click-aggregation': 'Ad Click Aggregation', 'batch-auditing': 'Batch Auditing',
    'cdn-network': 'CDN Network', 'container-orchestration': 'Container Orchestration',
    'digital-wallet': 'Digital Wallet', 'distributed-counter': 'Distributed Counter',
    'distributed-file-system': 'Distributed File System', 'distributed-locking': 'Distributed Locking',
    'distributed-tracing': 'Distributed Tracing', 'ecommerce-service': 'E-commerce Service',
    'facebook-messenger': 'Facebook Messenger', 'facebook-newsfeed': 'Facebook News Feed',
    'food-delivery': 'Food Delivery', 'google-docs': 'Google Docs', 'google-search': 'Google Search',
    'instagram': 'Instagram', 'key-value-store': 'Key-Value Store',
    'live-comment-system': 'Live Comment System', 'load-balancer': 'Load Balancer',
    'log-analysis': 'Log Analysis', 'messaging-system': 'Messaging System',
    'monitoring-system': 'Monitoring System', 'payment-service': 'Payment Service',
    'rate-limiter': 'Rate Limiter', 'reddit-platform': 'Reddit', 'resource-allocation': 'Resource Allocation',
    'shopify-platform': 'Shopify Platform', 'stock-trading': 'Stock Trading',
    'task-scheduler': 'Task Scheduler', 'team-collaboration': 'Team Collaboration',
    'ticketmaster': 'Ticketmaster', 'top-k-analysis': 'Top-K Analysis', 'twitter': 'Twitter',
    'uber-backend': 'Uber Backend', 'unique-id-generator': 'Unique ID Generator',
    'video-conferencing': 'Video Conferencing', 'web-analytics': 'Web Analytics',
    'web-cache': 'Web Cache', 'webhook-service': 'Webhook Service', 'youtube-netflix': 'YouTube / Netflix',
    'llm-chat-assistant': 'LLM Chat Assistant', 'llm-gateway': 'LLM Gateway',
    'rag-enterprise-search': 'RAG Enterprise Search', 'vector-database': 'Vector Database',
    'llm-inference-platform': 'LLM Inference Platform', 'ai-evals-observability': 'AI Evals & Observability',
    'ai-coding-agent': 'AI Coding Agent', 'mcp-tool-platform': 'MCP Tool Platform'
  };
  var CATEGORIES = {
    'social-feeds': ['facebook-newsfeed', 'instagram', 'reddit-platform', 'twitter', 'youtube-netflix'],
    'messaging': ['facebook-messenger', 'google-docs', 'live-comment-system', 'team-collaboration', 'video-conferencing'],
    'ecommerce': ['digital-wallet', 'ecommerce-service', 'food-delivery', 'payment-service', 'shopify-platform'],
    'infrastructure': ['cdn-network', 'distributed-file-system', 'key-value-store', 'load-balancer', 'web-cache'],
    'events-queues': ['distributed-counter', 'messaging-system', 'rate-limiter', 'task-scheduler', 'webhook-service'],
    'data-analytics': ['ad-click-aggregation', 'log-analysis', 'monitoring-system', 'top-k-analysis', 'web-analytics'],
    'coordination': ['batch-auditing', 'distributed-locking', 'distributed-tracing', 'resource-allocation', 'unique-id-generator'],
    'advanced': ['container-orchestration', 'google-search', 'stock-trading', 'ticketmaster', 'uber-backend'],
    'ai-agentic': ['llm-chat-assistant', 'llm-gateway', 'rag-enterprise-search', 'vector-database',
                   'llm-inference-platform', 'ai-evals-observability', 'ai-coding-agent', 'mcp-tool-platform']
  };

  /* ─── Signature: latency ledger ───
     One packet travels the read path once per run. Each hop it reaches writes a ledger row and a
     budget-bar segment (fixed 15 ms scale), so a miss visibly costs ~2.6x a hit.
     Without JS the HTML already shows the final cache-hit state. */
  (function initDiagram() {
    var fig = document.getElementById('h-diagram');
    if (!fig) return;
    var ledger = document.getElementById('h-ledger');
    var budget = document.getElementById('h-budget');
    var caption = document.getElementById('h-diagram-caption');
    var live = document.getElementById('h-diagram-live');
    var replay = document.getElementById('h-replay');
    var buttons = fig.querySelectorAll('.h-toggle [data-mode]');
    var svgs = fig.querySelectorAll('.h-svg');
    var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    var mqTall = window.matchMedia('(max-width: 720px)');
    var SCALE_MS = 15;

    var HOPS = {
      hit: [
        { node: 'lb', label: 'Load balancer', ms: 1 },
        { node: 'api', label: 'API service', ms: 3 },
        { node: 'cache', label: 'Cache hit', ms: 0.5 }
      ],
      miss: [
        { node: 'lb', label: 'Load balancer', ms: 1 },
        { node: 'api', label: 'API service', ms: 3 },
        { node: 'cache', label: 'Cache miss', ms: 0.5, slow: true },
        { node: 'db', label: 'Database', ms: 8, slow: true }
      ]
    };
    var TOTAL = { hit: '≈ 5 ms', miss: '≈ 13 ms' };
    var CAPTION = {
      hit: 'The database never sees this read.',
      miss: 'One miss costs about 2.6× the hit, which is why hit rate matters.'
    };
    var SUMMARY = {
      hit: 'Cache hit: load balancer 1 ms, API service 3 ms, cache 0.5 ms. Total about 5 ms.',
      miss: 'Cache miss: load balancer 1 ms, API service 3 ms, cache miss 0.5 ms, database 8 ms. Total about 13 ms.'
    };
    // Where each hop "arrives" on its route, per layout (SVG user units)
    var STOPS = {
      wide: { lb: [150, 145], api: [290, 145], cache: [430, 70], db: [470, 190] },
      tall: { lb: [80, 86], api: [80, 162], cache: [80, 238], db: [190, 262] }
    };

    var mode = 'hit';
    var runId = 0;

    function activeSvg() { return mqTall.matches ? svgs[1] : svgs[0]; }
    function layout() { return mqTall.matches ? 'tall' : 'wide'; }
    function fmt(ms) { return ms.toFixed(1) + ' ms'; }
    // log-ish: 0.5 ms -> 350 ms of travel, 8 ms -> 900 ms
    function travelMs(ms) {
      var t = Math.log(ms / 0.5) / Math.log(16);
      return 350 + 550 * Math.max(0, Math.min(1, t));
    }
    function lengthAt(path, pt) {
      var total = path.getTotalLength(), best = 0, bestD = Infinity;
      for (var l = 0; l <= total; l += 1) {
        var p = path.getPointAtLength(l), d = (p.x - pt[0]) * (p.x - pt[0]) + (p.y - pt[1]) * (p.y - pt[1]);
        if (d < bestD) { bestD = d; best = l; }
      }
      return best;
    }

    function row(label, value, cls) {
      var li = document.createElement('li');
      if (cls) li.className = cls;
      var a = document.createElement('span'); a.textContent = label;
      var b = document.createElement('span'); b.textContent = value;
      li.appendChild(a); li.appendChild(b);
      return li;
    }
    function seg(hop) {
      var sp = document.createElement('span');
      if (hop.slow) sp.className = 'slow';
      sp.style.width = '0%';
      budget.appendChild(sp);
      return sp;
    }

    // Static parts of a mode: toggle state, dimmed nodes, caption
    function applyMode() {
      fig.setAttribute('data-mode', mode);
      buttons.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-mode') === mode)); });
      svgs.forEach(function (svg) {
        svg.querySelectorAll('[data-off]').forEach(function (el) {
          el.classList.toggle('off', el.getAttribute('data-off') === mode);
        });
        svg.querySelectorAll('.node, .wire').forEach(function (el) { el.classList.remove('active', 'done', 'slow', 'lit'); });
      });
      caption.firstChild.nodeValue = CAPTION[mode];
    }

    function markHop(svg, hop, isLast) {
      svg.querySelectorAll('.node.active').forEach(function (n) { n.classList.remove('active'); n.classList.add('done'); });
      var node = svg.querySelector('.node[data-node="' + hop.node + '"]');
      var wire = svg.querySelector('.wire[data-to="' + hop.node + '"]');
      if (wire) wire.classList.add('lit');
      if (node) { node.classList.add('active'); if (hop.slow) node.classList.add('slow'); }
      if (isLast && node) node.classList.add('active');
    }

    function finalState() {
      ledger.innerHTML = '';
      budget.innerHTML = '';
      HOPS[mode].forEach(function (hop, i) {
        ledger.appendChild(row(hop.label, fmt(hop.ms), hop.slow ? 'slow' : ''));
        seg(hop).style.width = (hop.ms / SCALE_MS * 100) + '%';
        svgs.forEach(function (svg) { markHop(svg, hop, i === HOPS[mode].length - 1); });
      });
      ledger.appendChild(row('Total', TOTAL[mode], 'total'));
      svgs.forEach(function (svg) {
        var last = HOPS[mode][HOPS[mode].length - 1];
        var pt = STOPS[svg === svgs[1] ? 'tall' : 'wide'][last.node];
        var pk = svg.querySelector('.packet');
        pk.setAttribute('cx', pt[0]); pk.setAttribute('cy', pt[1]);
        pk.classList.toggle('slow', !!last.slow);
      });
      live.textContent = SUMMARY[mode];
    }

    function run() {
      var id = ++runId;
      applyMode();
      if (mqReduce.matches) { finalState(); return; }
      var svg = activeSvg();
      var other = svg === svgs[0] ? svgs[1] : svgs[0];
      var path = svg.querySelector('.route[data-route="' + mode + '"]');
      var pk = svg.querySelector('.packet');
      var hops = HOPS[mode];
      var stops = STOPS[layout()];
      var lens = hops.map(function (h) { return lengthAt(path, stops[h.node]); });

      ledger.innerHTML = '';
      budget.innerHTML = '';
      live.textContent = '';
      pk.classList.remove('slow');
      var start = path.getPointAtLength(0);
      pk.setAttribute('cx', start.x); pk.setAttribute('cy', start.y);
      pk.setAttribute('r', 6);

      var hopIndex = 0, from = 0, t0 = null;
      function step(ts) {
        if (id !== runId) return;
        if (t0 === null) t0 = ts;
        var hop = hops[hopIndex];
        var dur = travelMs(hop.ms);
        var k = Math.min(1, (ts - t0) / dur);
        var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        var p = path.getPointAtLength(from + (lens[hopIndex] - from) * e);
        pk.setAttribute('cx', p.x); pk.setAttribute('cy', p.y);
        if (k < 1) { requestAnimationFrame(step); return; }
        // arrived at this hop: write ledger row and budget segment
        var isLast = hopIndex === hops.length - 1;
        markHop(svg, hop, isLast);
        markHop(other, hop, isLast);
        if (hop.slow) pk.classList.add('slow');
        var li = row(hop.label, fmt(hop.ms), (hop.slow ? 'slow ' : '') + 'enter');
        ledger.appendChild(li);
        requestAnimationFrame(function () { li.classList.remove('enter'); });
        var sp = seg(hop);
        requestAnimationFrame(function () { sp.style.width = (hop.ms / SCALE_MS * 100) + '%'; });
        from = lens[hopIndex]; hopIndex++; t0 = null;
        if (!isLast) { requestAnimationFrame(step); return; }
        var tot = row('Total', TOTAL[mode], 'total enter');
        ledger.appendChild(tot);
        requestAnimationFrame(function () { tot.classList.remove('enter'); });
        live.textContent = SUMMARY[mode];
        pulse(pk, id);
        // keep the hidden layout in the same final state, in case the viewport changes
        var opt = other.querySelector('.packet'), last = STOPS[other === svgs[1] ? 'tall' : 'wide'][hop.node];
        opt.setAttribute('cx', last[0]); opt.setAttribute('cy', last[1]);
        opt.classList.toggle('slow', !!hop.slow);
      }
      requestAnimationFrame(step);
    }

    function pulse(pk, id) {
      var t0 = null;
      function f(ts) {
        if (id !== runId) return;
        if (t0 === null) t0 = ts;
        var k = Math.min(1, (ts - t0) / 400);
        pk.setAttribute('r', 6 + 1.5 * Math.sin(Math.PI * k));
        if (k < 1) requestAnimationFrame(f); else pk.setAttribute('r', 6);
      }
      requestAnimationFrame(f);
    }

    buttons.forEach(function (b) {
      b.addEventListener('click', function () { mode = b.getAttribute('data-mode'); run(); });
    });
    replay.hidden = false;
    replay.addEventListener('click', run);
    var onChange = function () { runId++; applyMode(); finalState(); };
    if (mqTall.addEventListener) mqTall.addEventListener('change', onChange);
    if (mqReduce.addEventListener) mqReduce.addEventListener('change', onChange);

    applyMode();
    finalState();
    if (!mqReduce.matches) setTimeout(function () { if (runId === 0) run(); }, 600);
  })();

  /* ─── Progress ─── */
  var progress = {};
  try { progress = JSON.parse(localStorage.getItem('sysdesign-progress')) || {}; } catch (e) { progress = {}; }

  function readCount(slug) {
    var list = Array.isArray(progress[slug]) ? progress[slug] : [];
    return SECTIONS.filter(function (s) { return list.indexOf(s) !== -1; }).length;
  }
  function nextUnread(slug) {
    var list = Array.isArray(progress[slug]) ? progress[slug] : [];
    for (var i = 0; i < SECTIONS.length; i++) if (list.indexOf(SECTIONS[i]) === -1) return SECTIONS[i];
    return null;
  }

  var started = Object.keys(NAMES).filter(function (s) { return readCount(s) > 0; });
  var sectionsRead = started.reduce(function (n, s) { return n + readCount(s); }, 0);

  // Per-category counts on category cards and path steps
  document.querySelectorAll('[data-category]').forEach(function (el) {
    var slugs = CATEGORIES[el.getAttribute('data-category')] || [];
    var n = slugs.filter(function (s) { return readCount(s) > 0; }).length;
    var done = slugs.filter(function (s) { return readCount(s) === SECTIONS.length; }).length;
    var out = el.querySelector('[data-progress]');
    if (!out || n === 0) return;
    out.textContent = done === slugs.length ? 'All ' + slugs.length + ' read' : n + ' of ' + slugs.length + ' started';
    out.classList.add('done');
  });

  // Continue card: the started problem with the most progress that isn't finished yet
  var card = document.getElementById('h-continue');
  if (!card || started.length === 0) return;

  var unfinished = started.filter(function (s) { return readCount(s) < SECTIONS.length; });
  var pick = unfinished.sort(function (a, b) { return readCount(b) - readCount(a); })[0];
  var title = document.getElementById('h-continue-title');
  var meta = document.getElementById('h-continue-meta');
  var track = document.getElementById('h-continue-track');
  function fillTrack(slug) {
    var list = slug && Array.isArray(progress[slug]) ? progress[slug] : [];
    var next = slug ? nextUnread(slug) : null;
    track.querySelectorAll('span').forEach(function (cell, i) {
      var done = slug ? list.indexOf(SECTIONS[i]) !== -1 : true;
      cell.classList.toggle('read', done);
      cell.classList.toggle('next', !done && SECTIONS[i] === next);
    });
  }
  var link = document.getElementById('h-continue-link');
  var label = document.getElementById('h-continue-label');

  var nProblems = Object.keys(NAMES).length;
  var totals = started.length + ' of ' + nProblems + ' problems started · ' + sectionsRead + ' of ' + (nProblems * 10) + ' sections read';
  if (pick) {
    var n = readCount(pick);
    var next = nextUnread(pick);
    title.textContent = NAMES[pick];
    fillTrack(pick);
    track.setAttribute('aria-valuenow', String(n));
    meta.textContent = n + ' of 10 sections read · ' + totals;
    link.href = '/problems/' + pick + '/' + next + '.html';
    link.textContent = 'Continue: ' + SECTION_TITLES[next] + ' →';
  } else {
    label.textContent = 'Nice work';
    title.textContent = 'You have finished every problem you started';
    fillTrack(null);
    track.setAttribute('aria-valuenow', '10');
    meta.textContent = totals;
    link.href = '/problems/';
    link.textContent = 'Pick a new problem →';
  }
  card.hidden = false;
})();
