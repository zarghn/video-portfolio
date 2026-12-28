// Plays a YouTube Short inside the site, in a 9:16 player over the page.
// Clicking a frame on the monitor calls openShort(url); Esc or the backdrop closes it.

function embedIdOf(url) {
  const m = url.match(/(?:shorts\/|youtu\.be\/|[?&]v=)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}
function shortEmbedUrl(url) {
  const id = embedIdOf(url);
  return id ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1` : null;
}

let overlay = null;

export function openShort(url) {
  const src = shortEmbedUrl(url);
  if (!src) { window.open(url, '_blank', 'noopener'); return; }
  closeShort();

  overlay = document.createElement('div');
  Object.assign(overlay.style, {
    position: 'fixed', inset: '0', zIndex: '50',
    background: 'rgba(4, 6, 8, 0.86)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  });
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeShort(); });

  const frame = document.createElement('iframe');
  frame.src = src;
  frame.allow = 'autoplay; encrypted-media; picture-in-picture';
  frame.allowFullscreen = true;
  // Shorts play 9:16; regular videos play 16:9. Both sized to fit the window.
  const portrait = /\/shorts\//.test(url);
  Object.assign(frame.style, portrait
    ? { height: 'min(88vh, calc(88vw * 16 / 9))', aspectRatio: '9 / 16' }
    : { width: 'min(88vw, calc(88vh * 16 / 9))', aspectRatio: '16 / 9' });
  Object.assign(frame.style, { border: '0', background: '#000', boxShadow: '0 0 0 1px rgba(239,232,214,.35)' });

  const close = document.createElement('button');
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close');
  Object.assign(close.style, {
    position: 'absolute', top: '16px', right: '20px', background: 'none', border: '0',
    color: '#efe8d6', font: '300 36px/1 monospace', cursor: 'pointer',
  });
  close.addEventListener('click', closeShort);

  // Fallback: if the embed is blocked (YouTube lets owners turn embedding off), this still opens the Short.
  const watch = document.createElement('a');
  watch.href = url;
  watch.target = '_blank';
  watch.rel = 'noopener';
  watch.textContent = 'Watch on YouTube ↗';
  Object.assign(watch.style, {
    position: 'absolute', bottom: '18px', left: '50%', transform: 'translateX(-50%)',
    color: '#efe8d6', font: '500 13px/1 monospace', letterSpacing: '0.18em',
    textDecoration: 'none', border: '1px solid rgba(239,232,214,.6)', padding: '10px 16px',
    background: 'rgba(8,12,14,.7)', whiteSpace: 'nowrap',
  });

  overlay.append(frame, close, watch);
  document.body.appendChild(overlay);
  document.addEventListener('keydown', onKey);
}

function onKey(e) { if (e.key === 'Escape') closeShort(); }

export function closeShort() {
  if (!overlay) return;
  overlay.remove();
  overlay = null;
  document.removeEventListener('keydown', onKey);
}
