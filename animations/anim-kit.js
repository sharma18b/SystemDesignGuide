/*
 * anim-kit.js — shared controls for the concept animations.
 *
 * Load it as the FIRST script in <head> (classic, not deferred). It runs every
 * animation on a virtual clock so that any page gets the same controls:
 *   play / pause, step forward, step back (when the page supports it), reset, speed.
 *
 * How: requestAnimationFrame, setTimeout/setInterval, performance.now and Date.now
 * are routed through a virtual clock that only advances while playing. CSS / Web
 * Animations are paused and sped up with the same clock.
 *
 * Page hooks (all optional), set on window before or after load:
 *   window.animCaption = () => 'one-line description of what is happening now'
 *   AnimKit.register({ stepForward(), stepBack(), canStepBack(), reset(), stepped: true })
 *     - stepped pages drive their own discrete steps; the kit calls these instead of
 *       advancing the clock.
 *
 * Keyboard: Space = play/pause, → = step forward, ← = step back, R = reset.
 * Respects prefers-reduced-motion (starts paused).
 * Works inside <iframe sandbox="allow-scripts"> (no storage APIs used).
 */
(function () {
  'use strict';

  var W = window;
  var realRAF = W.requestAnimationFrame.bind(W);
  var realSetTimeout = W.setTimeout.bind(W);
  var realSetInterval = W.setInterval.bind(W);
  var realPerfNow = performance.now.bind(performance);
  var realDateNow = Date.now;

  var reduced = false;
  try { reduced = W.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  var FRAME = 1000 / 60;
  var vt = realPerfNow();
  var dateOffset = realDateNow() - vt;
  var speed = 1;
  var playing = !reduced;
  var rafQ = [];
  var timers = new Map();
  var nextId = 1;
  var hooks = null;
  var listeners = [];

  // ── Virtual clock ───────────────────────────────────────────────────────────
  W.requestAnimationFrame = function (cb) {
    var id = nextId++;
    rafQ.push({ id: id, cb: cb });
    return id;
  };
  W.cancelAnimationFrame = function (id) {
    rafQ = rafQ.filter(function (r) { return r.id !== id; });
  };
  function addTimer(cb, ms, args, repeat) {
    if (typeof cb !== 'function') return realSetTimeout(cb, ms);
    var id = nextId++;
    var d = Math.max(0, Number(ms) || 0);
    timers.set(id, { cb: cb, args: args, due: vt + d, interval: repeat ? Math.max(4, d) : 0 });
    return id;
  }
  W.setTimeout = function (cb, ms) { return addTimer(cb, ms, [].slice.call(arguments, 2), false); };
  W.setInterval = function (cb, ms) { return addTimer(cb, ms, [].slice.call(arguments, 2), true); };
  W.clearTimeout = W.clearInterval = function (id) { timers.delete(id); };
  performance.now = function () { return vt; };
  Date.now = function () { return Math.floor(vt + dateOffset); };

  function runTimers() {
    for (var guard = 0; guard < 500; guard++) {
      var nextKey = null, next = null;
      timers.forEach(function (t, id) {
        if (t.due <= vt && (!next || t.due < next.due)) { next = t; nextKey = id; }
      });
      if (!next) return;
      if (next.interval) {
        next.due += next.interval;
        if (next.due <= vt - 1000) next.due = vt + next.interval; // don't replay a long backlog
      } else {
        timers.delete(nextKey);
      }
      try { next.cb.apply(W, next.args); } catch (e) { console.error(e); }
    }
  }
  function frame() {
    vt += FRAME;
    runTimers();
    var q = rafQ; rafQ = [];
    for (var i = 0; i < q.length; i++) {
      try { q[i].cb(vt); } catch (e) { console.error(e); }
    }
  }

  // Advance by elapsed real time, so speed is the same on 60 Hz and 120 Hz screens.
  // A timer fallback keeps the clock moving where frames are throttled.
  var acc = 0, tick = 0, lastReal = realPerfNow();
  function pump() {
    var now = realPerfNow();
    var dt = Math.min(now - lastReal, 250);
    lastReal = now;
    if (!playing) return;
    acc += (dt / FRAME) * speed;
    var n = 0;
    while (acc >= 1 && n < 16) { frame(); acc -= 1; n++; }
    if (acc > 16) acc = 0;
    if (++tick % 20 === 0) syncCssAnimations();
  }
  function loop() { pump(); realRAF(loop); }
  realRAF(loop);
  realSetInterval(function () { if (realPerfNow() - lastReal > 100) pump(); }, 50);

  function cssAnimations() {
    try { return document.getAnimations ? document.getAnimations() : []; } catch (e) { return []; }
  }
  function syncCssAnimations() {
    cssAnimations().forEach(function (a) {
      try {
        if (a.playbackRate !== speed) a.playbackRate = speed;
        if (playing && a.playState === 'paused' && !a._kitUserPaused) a.play();
        if (!playing && a.playState === 'running') a.pause();
      } catch (e) {}
    });
  }

  // ── Public API ──────────────────────────────────────────────────────────────
  function emit() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); render(); }

  var AnimKit = {
    isPlaying: function () { return playing; },
    play: function () { playing = true; syncCssAnimations(); emit(); },
    pause: function () { playing = false; syncCssAnimations(); emit(); },
    toggle: function () { playing ? AnimKit.pause() : AnimKit.play(); },
    setSpeed: function (s) { speed = s; syncCssAnimations(); emit(); },
    getSpeed: function () { return speed; },
    stepForward: function () {
      if (hooks && hooks.stepped && hooks.stepForward) { AnimKit.pause(); hooks.stepForward(); emit(); return; }
      if (playing) AnimKit.pause();
      for (var i = 0; i < 30; i++) frame();  // half a second of virtual time
      cssAnimations().forEach(function (a) { try { a.currentTime = (a.currentTime || 0) + 500; } catch (e) {} });
      emit();
    },
    stepBack: function () {
      if (hooks && hooks.stepBack && (!hooks.canStepBack || hooks.canStepBack())) {
        AnimKit.pause(); hooks.stepBack(); emit();
      }
    },
    canStepBack: function () { return !!(hooks && hooks.stepBack && (!hooks.canStepBack || hooks.canStepBack())); },
    reset: function () {
      if (hooks && hooks.reset) { hooks.reset(); emit(); return; }
      try { W.location.reload(); } catch (e) {}
    },
    register: function (h) { hooks = h; emit(); },
    onChange: function (f) { listeners.push(f); },
    refreshCaption: function () { updateCaption(true); }
  };
  W.AnimKit = AnimKit;

  // ── Control bar ─────────────────────────────────────────────────────────────
  var bar, playBtn, backBtn, fwdBtn, resetBtn, speedSel, captionEl, lastCaption = null;

  var CSS = '' +
    '.ak-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px;width:100%;box-sizing:border-box;align-self:center;padding:6px 8px;' +
    'background:#0f172a;border:1px solid #334155;border-radius:8px;font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#cbd5e1;flex-shrink:0}' +
    '.ak-caption{flex:1 1 220px;min-width:0;color:#e2e8f0;font-size:12px;line-height:1.35}' +
    '.ak-caption b{color:#a5b4fc;font-weight:600;margin-right:4px}' +
    '.ak-ctrls{display:flex;align-items:center;gap:4px;flex-shrink:0}' +
    '.ak-btn{min-width:30px;height:28px;padding:0 8px;border:1px solid #334155;border-radius:6px;background:#1e293b;color:#e2e8f0;' +
    'font:inherit;font-size:13px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}' +
    '.ak-btn:hover:not(:disabled){background:#334155}' +
    '.ak-btn:disabled{opacity:.4;cursor:not-allowed}' +
    '.ak-btn.ak-play{background:#4f46e5;border-color:#6366f1;color:#fff;min-width:64px}' +
    '.ak-btn.ak-play:hover{background:#6366f1}' +
    '.ak-btn:focus-visible,.ak-speed:focus-visible{outline:2px solid #a5b4fc;outline-offset:2px}' +
    '.ak-speed{height:28px;border:1px solid #334155;border-radius:6px;background:#1e293b;color:#e2e8f0;font:inherit;font-size:12px;padding:0 4px}' +
    '.ak-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}' +
    '.ak-bar.ak-fixed{position:fixed;left:6px;right:6px;bottom:6px;margin:0;z-index:50;box-shadow:0 -6px 18px rgba(2,6,23,.6)}' +
    'html.ak-framed body{padding:6px!important;justify-content:flex-start!important}' +
    'html.ak-framed .ak-bar{margin-top:6px}' +
    'body{flex-direction:column}' +
    'body>.lsd-legal-footer{align-self:stretch;width:100%}' +
    '@media (max-width:480px){.ak-bar{gap:6px;padding:5px 6px}.ak-caption{flex-basis:100%;font-size:11px}.ak-ctrls{width:100%;justify-content:space-between}}';

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }

  function hideBuiltInPauseButtons() {
    var btns = document.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (bar && bar.contains(b)) continue;
      var t = (b.textContent || '').replace(/[^\w ]/g, '').trim();
      if (/^(Pause|Play|Resume)$/i.test(t)) b.style.display = 'none';
    }
  }

  function build() {
    var style = el('style'); style.textContent = CSS; document.head.appendChild(style);
    var host = document.querySelector('[data-anim-controls]') || document.querySelector('.container') || document.body;

    bar = el('div', { 'class': 'ak-bar', role: 'group', 'aria-label': 'Animation controls' });
    captionEl = el('div', { 'class': 'ak-caption', 'aria-live': 'polite', 'aria-atomic': 'true' });
    var ctrls = el('div', { 'class': 'ak-ctrls' });
    backBtn = el('button', { type: 'button', 'class': 'ak-btn', 'aria-label': 'Step back', title: 'Step back (←)' }, '⏮');
    playBtn = el('button', { type: 'button', 'class': 'ak-btn ak-play', 'aria-label': 'Pause', title: 'Play / pause (Space)' }, '⏸ Pause');
    fwdBtn = el('button', { type: 'button', 'class': 'ak-btn', 'aria-label': 'Step forward', title: 'Step forward (→)' }, '⏭');
    resetBtn = el('button', { type: 'button', 'class': 'ak-btn', 'aria-label': 'Reset', title: 'Reset (R)' }, '↺');
    var speedLabel = el('label', { 'class': 'ak-sr', 'for': 'ak-speed' }, 'Speed');
    speedSel = el('select', { 'class': 'ak-speed', id: 'ak-speed', title: 'Speed' });
    [['0.5', '0.5×'], ['1', '1×'], ['2', '2×'], ['4', '4×']].forEach(function (o) {
      var opt = el('option', { value: o[0] }, o[1]);
      if (o[0] === '1') opt.selected = true;
      speedSel.appendChild(opt);
    });

    backBtn.addEventListener('click', AnimKit.stepBack);
    playBtn.addEventListener('click', AnimKit.toggle);
    fwdBtn.addEventListener('click', AnimKit.stepForward);
    resetBtn.addEventListener('click', AnimKit.reset);
    speedSel.addEventListener('change', function () { AnimKit.setSpeed(parseFloat(speedSel.value)); });

    ctrls.appendChild(backBtn); ctrls.appendChild(playBtn); ctrls.appendChild(fwdBtn);
    ctrls.appendChild(resetBtn); ctrls.appendChild(speedLabel); ctrls.appendChild(speedSel);
    bar.appendChild(captionEl); bar.appendChild(ctrls);
    if (host === document.body) host.appendChild(bar);
    else host.parentNode.insertBefore(bar, host.nextSibling);

    hideBuiltInPauseButtons();

    // Using one of the page's own controls while paused resumes playback,
    // so the action the learner asked for actually happens.
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button, input, select');
      if (!b || bar.contains(b)) return;
      if (!playing && !(hooks && hooks.stepped)) AnimKit.play();
    }, true);

    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      if (/INPUT|SELECT|TEXTAREA/.test(tag) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ' && tag !== 'BUTTON') { e.preventDefault(); AnimKit.toggle(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); AnimKit.stepForward(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); AnimKit.stepBack(); }
      else if (e.key === 'r' || e.key === 'R') { AnimKit.reset(); }
    });

    // Keep the controls reachable: if the animation doesn't fit the viewport (small
    // screens, 520px embeds), pin the bar to the bottom and let the content scroll.
    var framed = false;
    try { framed = W.self !== W.top; } catch (e) { framed = true; }
    if (framed) document.documentElement.classList.add('ak-framed');
    // The bar sits right under the animation box (the box's own layout is untouched).
    // If it would end up below the fold, pin it to the bottom of the viewport.
    function fit() {
      bar.classList.remove('ak-fixed');
      document.body.style.paddingBottom = '';
      bar.style.maxWidth = '';
      var hw = host !== document.body ? host.getBoundingClientRect().width : 0;
      if (hw > 240) bar.style.maxWidth = hw + 'px';
      if (bar.getBoundingClientRect().bottom > W.innerHeight + 4) {
        bar.style.maxWidth = '';
        bar.classList.add('ak-fixed');
        document.body.style.setProperty('padding-bottom', (bar.offsetHeight + 12) + 'px', 'important');
      }
    }
    fit();
    W.addEventListener('resize', fit);
    realSetTimeout(fit, 300);
    W.addEventListener('load', fit);

    if (!playing) syncCssAnimations();
    render();
    realSetInterval(function () {
      updateCaption(false);
      backBtn.disabled = !AnimKit.canStepBack();
      fwdBtn.disabled = !!(hooks && hooks.stepped && hooks.canStepForward && !hooks.canStepForward());
    }, 400);
    updateCaption(true);
  }

  function render() {
    if (!bar) return;
    var stepped = hooks && hooks.stepped;
    playBtn.textContent = playing ? '⏸ Pause' : '▶ Play';
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    backBtn.disabled = !AnimKit.canStepBack();
    backBtn.style.display = (hooks && hooks.stepBack) ? '' : 'none';
    fwdBtn.disabled = !!(stepped && hooks.canStepForward && !hooks.canStepForward());
    updateCaption(true);
  }

  function updateCaption(force) {
    if (!captionEl) return;
    var text = '';
    try { text = typeof W.animCaption === 'function' ? String(W.animCaption() || '') : ''; } catch (e) { text = ''; }
    if (!playing && !text) text = 'Paused. Press play or step forward.';
    if (!force && text === lastCaption) return;
    lastCaption = text;
    captionEl.innerHTML = '';
    captionEl.appendChild(el('b', {}, playing ? 'Now:' : 'Paused:'));
    captionEl.appendChild(document.createTextNode(text));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
