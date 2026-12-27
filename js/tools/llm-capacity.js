/* LLM serving calculator. Everything runs in the browser; the only persistence is the
   URL hash so an estimate can be bookmarked or shared. Results are estimates and roofline
   upper bounds computed from the inputs, not measurements. */
(function () {
  'use strict';

  // Approximate, Llama-style shapes for practice. Not vendor specifications.
  var PRESETS = {
    m8: { label: '8B-class', params: 8, active: 8, prec: '2', kvprec: '2', layers: 32, kvheads: 8, headdim: 128, gpus: 1,
      note: 'Fits on one 80 GB GPU with lots of room for KV cache, so a replica is a single GPU and you scale by adding replicas.' },
    m70: { label: '70B-class', params: 70, active: 70, prec: '2', kvprec: '2', layers: 80, kvheads: 8, headdim: 128, gpus: 8,
      note: 'At FP16 the weights take 140 GB, so the model is split across GPUs with tensor parallelism. KV cache, not compute, limits how many users one node serves.' },
    moe400: { label: '400B-class MoE', params: 400, active: 20, prec: '1', kvprec: '1', layers: 48, kvheads: 8, headdim: 128, gpus: 8,
      note: 'Mixture of experts: compute follows the ~20B active parameters, but all 400B must be in memory. FP8 is needed just to fit on one 8-GPU node.' }
  };
  var FIELDS = ['params', 'active', 'prec', 'kvprec', 'layers', 'kvheads', 'headdim', 'gpus', 'mem', 'bw', 'tflops', 'reserve',
    'prompt', 'output', 'batch', 'rps', 'peak', 'eff', 'mfu', 'cachehit', 'price', 'util'];
  var PRESET_FIELDS = ['params', 'active', 'prec', 'kvprec', 'layers', 'kvheads', 'headdim', 'gpus'];
  var PREC_NAME = { '2': 'FP16', '1': 'FP8', '0.5': '4-bit' };

  function $(id) { return document.getElementById(id); }

  function num(n) {
    if (!isFinite(n)) return '—';
    var a = Math.abs(n), s;
    if (a >= 1e12) s = (n / 1e12).toFixed(a >= 1e13 ? 0 : 1) + 'T';
    else if (a >= 1e9) s = (n / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B';
    else if (a >= 1e6) s = (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
    else if (a >= 1e4) s = (n / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K';
    else if (a >= 100) s = Math.round(n).toLocaleString('en-US');
    else if (a >= 10) s = n.toFixed(1).replace(/\.0$/, '');
    else if (a >= 1) s = n.toFixed(2).replace(/0$/, '').replace(/\.0$/, '');
    else if (a === 0) s = '0';
    else s = n.toPrecision(2);
    return s.replace('.0K', 'K').replace('.0M', 'M').replace('.0B', 'B').replace('.0T', 'T');
  }
  function bytes(b) {
    if (!isFinite(b)) return '—';
    var neg = b < 0; b = Math.abs(b);
    var u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'], i = 0;
    while (b >= 1000 && i < u.length - 1) { b /= 1000; i++; }
    var s = (b >= 100 ? Math.round(b) : b >= 10 ? b.toFixed(1) : b.toFixed(2)).toString().replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1');
    return (neg ? '−' : '') + s + ' ' + u[i];
  }
  function ms(sec) {
    if (!isFinite(sec)) return '—';
    if (sec < 1) return (sec * 1000 >= 100 ? Math.round(sec * 1000) : (sec * 1000).toFixed(1).replace(/\.0$/, '')) + ' ms';
    return sec.toFixed(sec >= 10 ? 0 : 1).replace(/\.0$/, '') + ' s';
  }
  function money(x) {
    if (!isFinite(x)) return '—';
    if (x >= 1e6) return '$' + (x / 1e6).toFixed(x >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (x >= 1e4) return '$' + Math.round(x / 1e3) + 'K';
    if (x >= 100) return '$' + Math.round(x).toLocaleString('en-US');
    return '$' + x.toFixed(2);
  }

  function read() {
    var v = {};
    FIELDS.forEach(function (f) {
      var el = $('llm-' + f);
      v[f] = (f === 'prec' || f === 'kvprec') ? el.value : Math.max(0, parseFloat(el.value) || 0);
    });
    v.active = Math.min(v.active || v.params, v.params);
    v.gpus = Math.max(1, Math.round(v.gpus));
    return v;
  }

  function compute(v) {
    var r = {};
    r.bpp = parseFloat(v.prec);
    r.kvb = parseFloat(v.kvprec);
    r.weights = v.params * 1e9 * r.bpp;                       // bytes
    r.hbm = v.mem * 1e9 * v.gpus;                              // bytes
    r.usable = r.hbm * (1 - v.reserve / 100);
    r.reserveB = r.hbm - r.usable;
    r.kvBudget = r.usable - r.weights;                         // may be negative
    r.fits = r.kvBudget > 0;
    r.kvTok = 2 * v.layers * v.kvheads * v.headdim * r.kvb;    // bytes per token
    r.seqLen = v.prompt + v.output;
    r.kvSeq = r.kvTok * r.seqLen;
    r.maxSeqs = r.fits && r.kvSeq > 0 ? Math.floor(r.kvBudget / r.kvSeq) : 0;
    r.batch = Math.max(1, Math.min(v.batch, r.maxSeqs || 1));
    r.batchCapped = v.batch > r.maxSeqs;
    r.kvUsed = Math.min(r.kvBudget, r.batch * r.kvSeq);
    r.aggBw = v.bw * 1e12 * v.gpus;                            // bytes/s
    r.stepTime = r.weights / r.aggBw;                          // s, weights-only roofline
    r.stepsPerSec = 1 / r.stepTime;
    r.rooflineTok = r.stepsPerSec * r.batch;                   // output tokens/s, upper bound
    if (!r.fits) r.rooflineTok = NaN;                          // nothing to serve if the weights do not fit
    r.planTok = r.rooflineTok * v.eff / 100;
    r.tpot = v.eff > 0 ? r.stepTime / (v.eff / 100) : NaN;     // planned per-token latency
    r.kvStep = r.fits ? r.batch * r.kvSeq / 2 : NaN;            // KV bytes read per step (sequences ~half full on average)
    r.stepWithKv = (r.weights + r.kvStep) / r.aggBw;
    r.flopsPerTok = 2 * v.active * 1e9;
    r.prefillGpu = v.tflops * 1e12 * (v.mfu / 100) / r.flopsPerTok;  // prompt tokens/s per GPU
    r.prefillRep = r.prefillGpu * v.gpus;
    r.ttft = v.prompt / r.prefillRep;                          // best case, no queueing
    r.e2e = r.ttft + r.tpot * v.output;
    r.peakRps = v.rps * v.peak;
    r.outDemand = r.peakRps * v.output;                        // output tokens/s at peak
    r.inDemand = r.peakRps * v.prompt;
    r.inEff = r.inDemand * (1 - Math.min(100, v.cachehit) / 100); // prompt tokens that still need prefill
    r.decodeReps = r.planTok > 0 ? r.outDemand / r.planTok : NaN;
    r.prefillReps = r.prefillRep > 0 ? r.inEff / r.prefillRep : NaN;
    // prefill and decode time-share the same GPUs, so their replica-equivalents add up
    r.replicas = Math.ceil(r.decodeReps + r.prefillReps);
    r.prefillShare = r.replicas > 0 ? r.prefillReps / r.replicas : NaN;
    r.totalGpus = r.replicas * v.gpus;
    r.avgOutMonth = v.rps * v.output * 3600 * 730;
    r.repCostHr = v.gpus * v.price;
    r.costFull = r.planTok > 0 ? r.repCostHr / (r.planTok * 3600) * 1e6 : NaN;  // $ per 1M output tokens at 100%
    r.costReal = r.costFull / (Math.max(1, v.util) / 100);
    r.monthly = r.totalGpus * v.price * 730;
    r.blended = r.avgOutMonth > 0 ? r.monthly / r.avgOutMonth * 1e6 : NaN;  // fleet sized for peak, paid 24/7
    return r;
  }

  function line(label, formula, result, unit, key, warn) {
    return '<div class="ws-line' + (key ? ' ws-line--key' : '') + (warn ? ' ws-line--warn' : '') + '"><span class="ws-label">' + label +
      '</span><span class="ws-formula">' + formula + '</span><span class="ws-result" data-k="' + label + '">' +
      result + (unit ? '<small>' + unit + '</small>' : '') + '</span></div>';
  }

  function renderBar(v, r) {
    var total = r.hbm || 1;
    var parts = [
      ['w', 'Weights', Math.min(r.weights, total)],
      ['kv', 'KV cache in use (batch of ' + num(r.batch) + ')', r.fits ? r.kvUsed : 0],
      ['free', 'KV headroom', r.fits ? Math.max(0, r.kvBudget - r.kvUsed) : 0],
      ['res', 'Reserved (activations, runtime)', r.fits ? r.reserveB : Math.max(0, total - Math.min(r.weights, total))]
    ];
    $('llm-hbm-bar').innerHTML = parts.map(function (p) {
      var pct = p[2] / total * 100;
      return pct > 0 ? '<span class="seg seg-' + p[0] + '" style="width:' + pct.toFixed(2) + '%"></span>' : '';
    }).join('') + (r.fits ? '' : '<span class="llm-hbm-over">Weights exceed usable memory by ' + bytes(-r.kvBudget) + '</span>');
    $('llm-hbm-bar').setAttribute('aria-label', 'Of ' + bytes(r.hbm) + ': weights ' + bytes(r.weights) +
      (r.fits ? ', KV cache in use ' + bytes(r.kvUsed) + ', headroom ' + bytes(r.kvBudget - r.kvUsed) + ', reserved ' + bytes(r.reserveB) : ', which does not fit'));
    $('llm-hbm-legend').innerHTML = parts.map(function (p) {
      return '<li><span class="sw sw-' + p[0] + '" aria-hidden="true"></span>' + p[1] + ' <b>' + bytes(p[2]) + '</b></li>';
    }).join('');
    $('llm-hbm-total').textContent = v.gpus + ' × ' + num(v.mem) + ' GB = ' + bytes(r.hbm);
  }

  var last = {};
  function render() {
    var v = read(), r = compute(v);
    var P = PREC_NAME[v.prec] || v.prec, KP = PREC_NAME[v.kvprec] || v.kvprec;
    var h = '';
    h += '<div class="ws-group"><h3>Memory</h3>' +
      line('Weights', num(v.params) + 'B params × ' + r.bpp + ' B (' + P + ')', bytes(r.weights), '', true, !r.fits) +
      line('Usable for KV', bytes(r.hbm) + ' × (1 − ' + v.reserve + '%) − weights', r.fits ? bytes(r.kvBudget) : 'does not fit', '', false, !r.fits) +
      line('KV cache per token', '2 × ' + v.layers + ' layers × ' + v.kvheads + ' KV heads × ' + v.headdim + ' × ' + r.kvb + ' B (' + KP + ')', Math.round(r.kvTok).toLocaleString('en-US') + ' B', '≈ ' + num(r.kvTok / 1024) + ' KiB', true) +
      line('KV per sequence', bytes(r.kvTok) + ' × ' + num(r.seqLen) + ' tokens', bytes(r.kvSeq), '') +
      line('Max concurrent sequences', 'usable KV ÷ KV per sequence', r.fits ? num(r.maxSeqs) : '0', 'seqs', true, !r.fits || r.maxSeqs < 8) +
      '</div>';
    h += '<div class="ws-group"><h3>Decode (memory-bandwidth bound)</h3>' +
      line('Aggregate HBM bandwidth', v.gpus + ' × ' + v.bw + ' TB/s', bytes(r.aggBw), '/s') +
      line('Step time (roofline)', bytes(r.weights) + ' ÷ ' + bytes(r.aggBw) + '/s', ms(r.stepTime), '', false) +
      line('Steps per second', '1 ÷ ' + ms(r.stepTime), num(r.stepsPerSec), 'steps/s') +
      line('Step time incl. KV reads', '(' + bytes(r.weights) + ' + ' + bytes(r.kvStep) + ' KV, half-full sequences) ÷ ' + bytes(r.aggBw) + '/s', ms(r.stepWithKv), isFinite(r.stepWithKv) ? 'why efficiency < 100%' : '') +
      line('Output tokens/s (upper bound)', num(r.stepsPerSec) + ' × batch ' + num(r.batch) + (r.batchCapped ? ' (capped by memory)' : ''), num(r.rooflineTok), 'tok/s', false, r.batchCapped) +
      line('Planned output tokens/s', num(r.rooflineTok) + ' × ' + v.eff + '% efficiency', num(r.planTok), 'tok/s', true) +
      line('Time per output token', ms(r.stepTime) + ' ÷ ' + v.eff + '%', ms(r.tpot), isFinite(r.tpot) ? '≈ ' + num(1 / r.tpot) + ' tok/s per user' : '', true, r.tpot > 0.05) +
      '</div>';
    h += '<div class="ws-group"><h3>Prefill and latency (compute bound)</h3>' +
      line('FLOPs per prompt token', '2 × ' + num(v.active) + 'B active params', num(r.flopsPerTok), 'FLOP') +
      line('Prefill per GPU', num(v.tflops) + ' TFLOPS × ' + v.mfu + '% ÷ ' + num(r.flopsPerTok), num(r.prefillGpu), 'tok/s') +
      line('Prefill per replica', num(r.prefillGpu) + ' × ' + v.gpus + ' GPUs', num(r.prefillRep), 'tok/s') +
      line('TTFT (best case)', num(v.prompt) + ' prompt tokens ÷ ' + num(r.prefillRep) + ' tok/s, no queueing', ms(r.ttft), '', true, r.ttft > 1.5) +
      line('End-to-end (best case)', ms(r.ttft) + ' + ' + ms(r.tpot) + ' × ' + num(v.output) + ' tokens', ms(r.e2e), '') +
      '</div>';
    h += '<div class="ws-group"><h3>Fleet and cost (assumed prices)</h3>' +
      line('Peak output demand', num(v.rps) + ' req/s × ' + v.peak + ' × ' + num(v.output) + ' tokens', num(r.outDemand), 'tok/s') +
      line('Replicas for decode alone', num(r.outDemand) + ' ÷ ' + num(r.planTok) + ' tok/s per replica', num(Math.ceil(r.decodeReps)), 'replicas') +
      line('Prompt tokens to prefill', num(r.inDemand) + ' prompt tok/s × (1 − ' + v.cachehit + '% cached)', num(r.inEff), 'tok/s') +
      line('Replica time for prefill', num(r.inEff) + ' ÷ ' + num(r.prefillRep) + ' tok/s per replica', num(r.prefillReps), 'replicas', false, r.prefillShare > 0.3) +
      line('Replicas at peak', 'decode ' + num(r.decodeReps) + ' + prefill ' + num(r.prefillReps) + ', time-shared', num(r.replicas), 'replicas', true) +
      line('GPUs at peak', num(r.replicas) + ' × ' + v.gpus + ', before redundancy', num(r.totalGpus), 'GPUs', true) +
      line('$ per 1M output tokens, decode only', '(' + v.gpus + ' × $' + v.price + '/h) ÷ (' + num(r.planTok) + ' × 3,600) × 1M', money(r.costFull), '100% busy') +
      line('… at realistic utilisation', money(r.costFull) + ' ÷ ' + v.util + '%', money(r.costReal), v.util + '% busy', true) +
      line('Fleet cost per month', num(r.totalGpus) + ' GPUs × $' + v.price + ' × 730 h', money(r.monthly), '/month', true) +
      line('Blended $ per 1M output tokens', money(r.monthly) + ' ÷ ' + num(r.avgOutMonth) + ' avg output tokens/month', money(r.blended), 'incl. prefill and peak headroom') +
      '</div>';
    var out = $('llm-sheet');
    out.innerHTML = h;
    out.querySelectorAll('.ws-result').forEach(function (el) {
      var k = el.getAttribute('data-k');
      if (last[k] !== undefined && last[k] !== el.textContent) el.classList.add('ws-flash');
      last[k] = el.textContent;
    });
    renderBar(v, r);
    $('llm-summary').textContent = r.fits
      ? 'Weights ' + bytes(r.weights) + ', up to ' + num(r.maxSeqs) + ' concurrent sequences, about ' + num(r.planTok) + ' output tokens per second per replica, ' + num(r.replicas) + ' replicas at peak, ' + money(r.costReal) + ' per million output tokens.'
      : 'The weights do not fit in usable GPU memory.';
    takeaways(v, r);
    writeHash(v);
  }

  function takeaways(v, r) {
    var t = [];
    if (!r.fits) t.push('<strong>The weights do not fit.</strong> Add GPUs per replica (tensor or pipeline parallelism), lower the precision, or reserve less memory.');
    else {
      if (r.maxSeqs < 8) t.push('Only ' + num(r.maxSeqs) + ' sequences fit. With almost no batching, decode wastes most of its bandwidth: shorten contexts, quantize the KV cache or add GPUs.');
      if (r.batchCapped) t.push('Your batch of ' + num(v.batch) + ' does not fit in KV memory, so the calculator uses ' + num(r.batch) + '. Memory, not compute, is the limit here: this is why PagedAttention and KV quantization matter.');
      else t.push('KV cache for this batch uses ' + bytes(r.kvUsed) + ' of ' + bytes(r.kvBudget) + ' available, so ' + num(r.maxSeqs) + ' sequences of ' + num(r.seqLen) + ' tokens could run at once.');
    }
    if (r.tpot > 0.05) t.push('Planned TPOT of ' + ms(r.tpot) + ' is slower than the ~50 ms (20 tokens/s) chat target. Fewer GPUs per step, a smaller model or speculative decoding would help.');
    if (r.ttft > 1.5) t.push('Even with no queueing, prefill of ' + num(v.prompt) + ' tokens takes ' + ms(r.ttft) + '. Prefix caching of shared history is the usual fix.');
    if (r.prefillShare > 0.3) t.push('Prefill takes about ' + Math.round(r.prefillShare * 100) + '% of the fleet\'s GPU time even after ' + v.cachehit + '% prefix-cache hits. Sizing on decode alone would under-provision badly; long prompts are why chunked prefill, disaggregated prefill and decode pools, and aggressive prefix caching exist.');
    t.push('Cost is ' + money(r.costFull) + ' per million output tokens at 100% utilisation, but ' + money(r.costReal) + ' at ' + v.util + '%. Utilisation is the biggest lever on unit cost.');
    var preset = currentPreset();
    var html = '<strong>What these numbers tell an interviewer</strong><ul>' + t.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ul>';
    if (preset) html += '<p style="margin:.6rem 0 0"><strong>' + PRESETS[preset].label + ':</strong> ' + PRESETS[preset].note + '</p>';
    $('llm-takeaways').innerHTML = html;
  }

  function currentPreset() {
    var b = document.querySelector('#llm-form .est-presets button[aria-pressed="true"]');
    return b ? b.getAttribute('data-preset') : null;
  }
  function setPressed(name) {
    document.querySelectorAll('#llm-form .est-presets button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-preset') === name ? 'true' : 'false');
    });
  }
  function apply(p) { PRESET_FIELDS.forEach(function (f) { $('llm-' + f).value = p[f]; }); }

  function writeHash(v) {
    history.replaceState(null, '', '#' + FIELDS.map(function (f) { return f + '=' + encodeURIComponent(v[f]); }).join('&'));
  }
  function readHash() {
    if (!location.hash || location.hash.length < 3) return false;
    var p = {}, ok = false;
    location.hash.slice(1).split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
    });
    FIELDS.forEach(function (f) {
      if (p[f] === undefined) return;
      var el = $('llm-' + f);
      if (el.tagName === 'SELECT' && !el.querySelector('option[value="' + p[f] + '"]')) return;
      if (el.tagName !== 'SELECT' && !isFinite(parseFloat(p[f]))) return;
      el.value = p[f]; ok = true;
    });
    return ok;
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.querySelector('#llm-form .est-presets').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-preset]');
      if (!b) return;
      var name = b.getAttribute('data-preset');
      apply(PRESETS[name]); setPressed(name); render();
    });
    $('llm-form').addEventListener('input', function (e) {
      if (PRESET_FIELDS.indexOf((e.target.id || '').replace('llm-', '')) >= 0) setPressed(null);
      render();
    });
    $('llm-form').addEventListener('change', render);
    $('llm-form').addEventListener('submit', function (e) { e.preventDefault(); });
    $('llm-copy').addEventListener('click', function () {
      var btn = this;
      var done = function () { btn.textContent = 'Link copied'; setTimeout(function () { btn.textContent = 'Copy link to this estimate'; }, 1800); };
      var fallback = function () { btn.textContent = 'Copy the URL from the address bar'; };
      if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(done, fallback); else fallback();
    });
    if (!readHash()) { apply(PRESETS.m70); setPressed('m70'); }
    render();
  });
})();
