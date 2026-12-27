/* Home page sections (package B).
   Reads reading progress (read-only) to light up learning-path steps and the
   per-problem dots on category cards, recomputes path hours from
   /data/problems.json, and points "Random problem" at a random problem.
   home.js separately writes the "n of 5 started" text into [data-progress]. */
(function () {
  'use strict';

  var progress = {};
  try { progress = JSON.parse(localStorage.getItem('sysdesign-progress')) || {}; } catch (e) { progress = {}; }
  function read(slug) { var l = progress[slug]; return Array.isArray(l) ? l.length : 0; }
  function slugsOf(el) { return (el.getAttribute('data-slugs') || '').split(/\s+/).filter(Boolean); }

  // Learning-path steps: a category step is "on" once any of its problems has been started.
  document.querySelectorAll('.hs-step[data-slugs]').forEach(function (step) {
    if (slugsOf(step).some(function (s) { return read(s) > 0; })) step.classList.add('is-on');
  });

  // Category cards: one dot per problem, filled when started, green when all 10 sections are read.
  document.querySelectorAll('.hs-cat[data-slugs]').forEach(function (card) {
    var dots = card.querySelectorAll('.hs-dots i');
    slugsOf(card).forEach(function (s, i) {
      if (!dots[i]) return;
      var n = read(s);
      if (n >= 10) dots[i].classList.add('full');
      else if (n > 0) dots[i].classList.add('on');
    });
  });

  // Random problem: pick from every problem linked in the category cards.
  var all = [];
  document.querySelectorAll('.hs-cat[data-slugs]').forEach(function (c) { all = all.concat(slugsOf(c)); });
  document.querySelectorAll('[data-random-problem]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (!all.length) return;
      e.preventDefault();
      var unread = all.filter(function (s) { return read(s) < 10; });
      var from = unread.length ? unread : all;
      window.location.href = '/problems/' + from[Math.floor(Math.random() * from.length)] + '/';
    });
  });

  // Path hours: sum the problems' study time plus the fundamentals' read time.
  if (!window.fetch) return;
  fetch('/data/problems.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (data) {
    if (!data || !data.problems) return;
    var hours = {};
    data.problems.forEach(function (p) {
      var m = /([\d.]+)/.exec(p.studyTime || '');
      if (m) hours[p.slug] = parseFloat(m[1]);
    });
    document.querySelectorAll('.hs-path').forEach(function (path) {
      var total = 0;
      path.querySelectorAll('.hs-step').forEach(function (step) {
        slugsOf(step).forEach(function (s) { total += hours[s] || 0; });
        total += (parseFloat(step.getAttribute('data-fund-min')) || 0) / 60;
      });
      var out = path.querySelector('[data-path-hours]');
      if (out && total > 0) out.textContent = String(Math.round(total));
    });
  }).catch(function () { /* keep the static figures */ });
})();
