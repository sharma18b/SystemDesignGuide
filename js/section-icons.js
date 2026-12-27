/*
 * Section chips: one line-icon per problem section, plus a chip builder.
 * window.LSDSection = { icon(slug), label(slug), short(slug), num(slug), deep(slug), chip(slug, opts) }
 * Static pages can inline the same markup; practice.js calls chip() when it renders.
 */
(function () {
  'use strict';
  var A = ' fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
  var P = {
    '01': '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2.6"/><path d="M8 1v1.6M8 13.4V15"/>',
    '02': '<path d="M2.5 13.5h11"/><path d="M4 13.5v-3M8 13.5V7M12 13.5V3.5"/><path d="M10.5 3.5H12v1.5"/>',
    '03': '<rect x="1.5" y="2" width="5" height="3.6" rx="1"/><rect x="9.5" y="2" width="5" height="3.6" rx="1"/><rect x="5.5" y="10.4" width="5" height="3.6" rx="1"/><path d="M4 5.6v2h8v-2M8 7.6v2.8"/>',
    '04': '<ellipse cx="8" cy="3.6" rx="5" ry="2"/><path d="M3 3.6v8.8c0 1.1 2.2 2 5 2s5-.9 5-2V3.6"/><path d="M3 8c0 1.1 2.2 2 5 2s5-.9 5-2"/>',
    '05': '<path d="M2 5.5h10.5M10 3l2.5 2.5L10 8"/><path d="M14 10.5H3.5M6 8l-2.5 2.5L6 13"/>',
    '06': '<path d="M9.5 1.8h4.7v4.7M14.2 1.8L9 7"/><path d="M6.5 14.2H1.8V9.5M1.8 14.2L7 9"/>',
    '07': '<path d="M8 2v12M5 14h6M2.5 4.5h11"/><path d="M2.5 4.5L.9 9h3.2zM13.5 4.5L11.9 9h3.2z"/>',
    '08': '<circle cx="4" cy="3" r="1.6"/><circle cx="4" cy="13" r="1.6"/><circle cx="12" cy="5.5" r="1.6"/><path d="M4 4.6v6.8M12 7.1c0 3-8 1.8-8 4.3"/>',
    '09': '<path d="M8 1.5l5.2 2v4.1c0 3.4-2.2 5.7-5.2 6.9-3-1.2-5.2-3.5-5.2-6.9V3.5z"/><path d="M5.7 8l1.6 1.6 3-3.1"/>',
    '10': '<path d="M8 1.6a4.4 4.4 0 0 0-2.6 8V11.4h5.2V9.6A4.4 4.4 0 0 0 8 1.6z"/><path d="M6.2 14.2h3.6"/>'
  };
  var LABEL = {
    '01': 'Problem statement', '02': 'Scale & constraints', '03': 'Architecture', '04': 'Database design',
    '05': 'API design', '06': 'Scaling', '07': 'Trade-offs', '08': 'Variations',
    '09': 'Security & privacy', '10': 'Interview tips'
  };
  var SHORT = {
    '01': 'Problem', '02': 'Scale', '03': 'Architecture', '04': 'Database', '05': 'APIs',
    '06': 'Scaling', '07': 'Trade-offs', '08': 'Variations', '09': 'Security', '10': 'Tips'
  };
  var DEEP = { '06': 1, '07': 1, '09': 1 };
  var AI = ['llm-chat-assistant', 'llm-gateway', 'rag-enterprise-search', 'vector-database',
    'llm-inference-platform', 'ai-evals-observability', 'ai-coding-agent', 'mcp-tool-platform'];

  function key(s) { var k = String(s || '').slice(0, 2); return P[k] ? k : null; }
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function icon(s) {
    var k = key(s);
    return k ? '<svg class="sx-svg" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"' + A + '>' + P[k] + '</svg>' : '';
  }
  /* chip(slug, {href, label: 'full'|'short'|string, after: '↗', tag: 'a'|'span', cls}) -> HTML string */
  function chip(s, o) {
    o = o || {};
    var k = key(s); if (!k) return '';
    var text = o.label === 'short' ? SHORT[k] : (o.label && o.label !== 'full' ? o.label : LABEL[k]);
    var tag = o.href ? 'a' : (o.tag || 'span');
    var cls = 'sx-chip' + (DEEP[k] ? ' sx-chip--deep' : '') + (o.cls ? ' ' + o.cls : '');
    return '<' + tag + ' class="' + cls + '" data-sec="' + k + '"' + (o.href ? ' href="' + esc(o.href) + '"' : '') + '>' +
      '<span class="sx-ico">' + icon(k) + '</span><span class="sx-num" aria-hidden="true">' + k + '</span>' +
      '<span class="sx-sr">Section ' + (+k) + ': </span><span class="sx-label">' + esc(text) + '</span>' +
      (o.after ? '<span class="sx-after" aria-hidden="true">' + esc(o.after) + '</span>' : '') + '</' + tag + '>';
  }

  // AI-track pages get the lavender accent.
  var m = location.pathname.match(/\/problems\/([^/]+)\//);
  if ((m && AI.indexOf(m[1]) >= 0) || /^\/ai\//.test(location.pathname)) document.documentElement.classList.add('lsd-ai');

  window.LSDSection = {
    icon: icon, chip: chip, deep: function (s) { return !!DEEP[key(s)]; },
    label: function (s) { var k = key(s); return k ? LABEL[k] : ''; },
    short: function (s) { var k = key(s); return k ? SHORT[k] : ''; },
    num: function (s) { var k = key(s); return k ? +k : 0; }
  };
})();
