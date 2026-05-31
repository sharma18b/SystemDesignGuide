/**
 * Generated Page Interactivity
 * - Theme toggle (dark/light)
 * - Reading progress bar
 * - TOC scroll-spy
 * - Copy code button
 * - Keyboard shortcuts
 * - Bookmark (localStorage)
 */

// ─── Theme: Dark Only ─────────────────────────────────────────────────────────
(function initTheme() {
  document.documentElement.setAttribute('data-theme', 'dark');
  document.body.setAttribute('data-theme', 'dark');
})();

// ─── Reading Progress Bar ────────────────────────────────────────────────────
(function initProgress() {
  const bar = document.getElementById('reading-progress-bar');
  if (!bar) return;
  
  window.addEventListener('scroll', () => {
    const scrollTop = window.scrollY;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    const progress = docHeight > 0 ? (scrollTop / docHeight) * 100 : 0;
    bar.style.width = progress + '%';
  }, { passive: true });
})();

// ─── Nav Scroll Effect ───────────────────────────────────────────────────────
(function initNav() {
  const nav = document.getElementById('gen-nav');
  if (!nav) return;
  window.addEventListener('scroll', () => {
    nav.classList.toggle('scrolled', window.scrollY > 10);
  }, { passive: true });
})();

// ─── TOC Scroll Spy ──────────────────────────────────────────────────────────
(function initTOC() {
  const tocNav = document.querySelector('.gen-toc-nav');
  if (!tocNav) return;

  const links = tocNav.querySelectorAll('.toc-link');
  const headings = [];
  links.forEach(link => {
    const id = link.getAttribute('href')?.replace('#', '');
    const el = id && document.getElementById(id);
    if (el) headings.push({ el, link });
  });

  if (headings.length === 0) return;

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        links.forEach(l => l.classList.remove('toc-link--active'));
        const match = headings.find(h => h.el === entry.target);
        if (match) match.link.classList.add('toc-link--active');
      }
    });
  }, { rootMargin: '-80px 0px -70% 0px', threshold: 0 });

  headings.forEach(h => observer.observe(h.el));

  // Smooth scroll on click
  tocNav.addEventListener('click', (e) => {
    const link = e.target.closest('.toc-link');
    if (!link) return;
    e.preventDefault();
    const target = document.querySelector(link.getAttribute('href'));
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  // TOC toggle (mobile)
  const toggleBtn = document.getElementById('toc-toggle');
  const toc = document.getElementById('gen-toc');
  if (toggleBtn && toc) {
    toggleBtn.addEventListener('click', () => {
      toc.classList.toggle('gen-toc--mobile-open');
    });
  }
})();

// ─── Copy Code Button ────────────────────────────────────────────────────────
window.copyCode = function(btn) {
  const codeBlock = btn.closest('.code-block');
  const code = codeBlock?.querySelector('code');
  if (!code) return;

  navigator.clipboard.writeText(code.textContent).then(() => {
    btn.textContent = 'Copied!';
    btn.classList.add('copied');
    setTimeout(() => {
      btn.textContent = 'Copy';
      btn.classList.remove('copied');
    }, 2000);
  });
};

// ─── Keyboard Shortcuts ──────────────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  // Don't trigger if typing in an input
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

  // 't' — toggle TOC
  if (e.key === 't' && !e.ctrlKey && !e.metaKey) {
    const toc = document.getElementById('gen-toc');
    if (toc) toc.classList.toggle('gen-toc--mobile-open');
  }

  // ArrowLeft — previous page
  if (e.key === 'ArrowLeft' && !e.ctrlKey) {
    const prev = document.querySelector('.gen-page-prev');
    if (prev) window.location.href = prev.href;
  }

  // ArrowRight — next page
  if (e.key === 'ArrowRight' && !e.ctrlKey) {
    const next = document.querySelector('.gen-page-next');
    if (next) window.location.href = next.href;
  }
});

// ─── Reading Progress Tracking (localStorage) ────────────────────────────────
(function initReadingTracker() {
  // Detect current problem and file from URL
  const path = window.location.pathname;
  const match = path.match(/\/problems\/([^/]+)\/(\d{2}-[^/.]+)/);
  if (!match) return;

  const problem = match[1];
  const file = match[2];
  const storageKey = 'sysdesign-progress';

  // Load progress
  function getProgress() {
    try {
      return JSON.parse(localStorage.getItem(storageKey)) || {};
    } catch { return {}; }
  }

  // Mark current page as read after 30% scroll
  let marked = false;
  function markAsRead() {
    if (marked) return;
    const progress = getProgress();
    if (!progress[problem]) progress[problem] = [];
    if (!progress[problem].includes(file)) {
      progress[problem].push(file);
      localStorage.setItem(storageKey, JSON.stringify(progress));
    }
    marked = true;
    updateSidebarIndicators();
  }

  window.addEventListener('scroll', () => {
    const scrollTop = window.scrollY;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    if (docHeight > 0 && (scrollTop / docHeight) > 0.3) {
      markAsRead();
    }
  }, { passive: true });

  // Also mark as read if page is short (no scroll needed)
  if (document.documentElement.scrollHeight <= window.innerHeight + 100) {
    setTimeout(markAsRead, 3000);
  }

  // Update sidebar file icons to show read status
  function updateSidebarIndicators() {
    const progress = getProgress();
    const readFiles = progress[problem] || [];
    document.querySelectorAll('.sidebar-file').forEach(link => {
      const href = link.getAttribute('href') || '';
      const fileMatch = href.match(/(\d{2}-[^/.]+)/);
      if (fileMatch && readFiles.includes(fileMatch[1])) {
        const icon = link.querySelector('.sidebar-file-icon');
        if (icon && !link.classList.contains('active')) {
          icon.textContent = '✓';
          icon.style.color = '#4ade80';
        }
      }
    });
  }

  // Show progress count in sidebar header
  function showProgressBadge() {
    const progress = getProgress();
    const readFiles = progress[problem] || [];
    const header = document.querySelector('.gen-sidebar-title');
    if (header && readFiles.length > 0) {
      const badge = document.createElement('span');
      badge.style.cssText = 'font-size:0.7rem;background:rgba(74,222,128,0.15);color:#4ade80;padding:0.2rem 0.5rem;border-radius:6px;margin-left:0.5rem;font-weight:600;';
      badge.textContent = readFiles.length + '/10';
      header.appendChild(badge);
    }
  }

  updateSidebarIndicators();
  showProgressBadge();
})();

// ─── Related Problems (Cross-References) ─────────────────────────────────────
(function initRelatedProblems() {
  const path = window.location.pathname;
  const match = path.match(/\/problems\/([^/]+)\//);
  if (!match) return;

  const current = match[1];

  // Related problems map — curated connections
  const related = {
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

  const links = related[current];
  if (!links || links.length === 0) return;

  function humanize(slug) {
    return slug.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }

  // Insert after the pagination nav
  const pagination = document.querySelector('.gen-pagination');
  if (!pagination) return;

  const section = document.createElement('div');
  section.className = 'related-problems';
  section.innerHTML = `
    <h3 style="font-family:'Poppins',sans-serif;font-size:1rem;font-weight:700;margin-bottom:0.75rem;color:var(--text-primary);">Related Problems</h3>
    <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
      ${links.map(slug => `<a href="/problems/${slug}/01-problem-statement.html" style="padding:0.4rem 0.85rem;border-radius:8px;background:var(--bg-secondary);border:1px solid var(--border-color);color:var(--text-secondary);font-size:0.82rem;font-weight:500;text-decoration:none;transition:all 0.2s;"
        onmouseover="this.style.borderColor='var(--primary)';this.style.color='var(--text-primary)'"
        onmouseout="this.style.borderColor='var(--border-color)';this.style.color='var(--text-secondary)'"
      >${humanize(slug)}</a>`).join('')}
    </div>
  `;
  section.style.cssText = 'margin-top:2rem;padding:1.5rem;border-radius:12px;background:var(--surface);border:1px solid var(--border-color);';

  pagination.parentNode.insertBefore(section, pagination.nextSibling);
})();
