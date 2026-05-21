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
