import { openShort } from './shortPlayer.js';
import { BRAND, HERO, EDITS, OUTRO } from './portfolio.js';

export const SCREEN_WIDTH = 1600;
export const SCREEN_HEIGHT = 900;

// The monitor is ONE landing page drawn on a 1600×900 canvas (the TV texture).
// It is shaped like a video-editor timeline: the page is a long horizontal
// strip, the wheel moves the playhead along it, and the ten projects are clips
// on two video tracks.
//
// Weight rules for video:
//  - the hero loop only starts when the monitor is opened;
//  - posters load only when a frame is near the screen;
//  - ONE shared <video> serves hover previews and the full-screen player, and it
//    has no src until a frame is hovered for a moment;
//  - everything is paused and emptied when the monitor closes or the tab hides.

const W = SCREEN_WIDTH;
const H = SCREEN_HEIGHT;
const PLAYHEAD = W / 2;
let playX = PLAYHEAD;          // where the playhead is drawn; slides right at the very end
const RULER_H = 64;
const GUTTER = 64;            // track-label column
const PX_PER_SECOND = 250;

// Squid-Game-ish palette.
const INK = '#080c0e';
const PANEL = '#0d1417';
const CREAM = '#efe8d6';
const PINK = '#ed1b76';
const TEAL = '#0e8a7a';
const GREEN = '#1f7a5a';
const MONO = '"DM Mono", monospace';
const CYAN = '#19e6c8';
const HEAVY = '900 {s}px "Arial Black", Impact, Arial, sans-serif';

const PLAYER_NUMBERS = ['456', '001', '067', '218', '199', '212', '101', '240', '011', '120'];

// Big, asymmetric frames. [width, height, vertical nudge]; lanes alternate.
const SIZES = [
  [720, 405, 0], [520, 390, 26], [620, 349, 54], [470, 420, 0], [760, 428, 18],
  [540, 304, 70], [660, 371, 0], [500, 375, 40], [700, 394, 10], [580, 418, 0],
];
const FIRST_X = 1850;
const frames = [];
{
  let x = FIRST_X;
  EDITS.forEach((edit, i) => {
    const [sw, sh, nudge] = SIZES[i % SIZES.length];
    // Vertical (1080x1920 / 9:16) pieces get a tall frame; set vertical: true in portfolio.js.
    // Horizontal pieces are drawn larger (16:9); vertical ones are 9:16.
    const wide = !!edit.wide;
    const vertical = !wide && !!edit.vertical;
    const h = wide ? 428 : vertical ? 420 : sh;
    const w = wide ? 760 : vertical ? Math.round(h * 9 / 16) : sw;
    const top = i % 2 === 0;
    const y = top ? 112 + nudge : 796 - h - nudge;
    frames.push({ i, x, y, w, h, top, player: EDITS[i]?.code ?? PLAYER_NUMBERS[i % PLAYER_NUMBERS.length] });
    x += w * 0.62 + 190;
  });
}
const lastEnd = Math.max(...frames.map((f) => f.x + f.w));
const OUTRO_X = lastEnd + 260;
const MAX_SCROLL = OUTRO_X - 260;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const noise = (n) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };
const isFile = (url) => /\.(mp4|webm|mov)(\?|$)/i.test(url || '');
const pad = (n, l = 2) => String(n).padStart(l, '0');

function timecode(worldX) {
  const total = Math.max(0, worldX) / PX_PER_SECOND;
  const s = Math.floor(total);
  const f = Math.floor((total - s) * 30);
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(f)}`;
}

export function createPortfolioScreen({ onChange }) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  let active = false;
  let scroll = 0;
  let target = 0;
  let pointer = null;            // {x, y} in screen pixels
  let hover = -1;                // frame under the pointer
  let hoverUi = null;            // hovered control in full-screen mode
  let mode = 'timeline';         // 'timeline' | 'full'
  let hintDone = false;          // the CLICK hint goes away after the first full-screen open
  let lastDrawAt = 0;
  let fullIndex = -1;
  let dirty = true;
  let frameRequest = 0;
  let lastTick = 0;
  let uiRegions = [];
  const hoverAmount = EDITS.map(() => 0);
  let time = 0;                  // seconds since the monitor opened
  let vSigned = 0;               // smoothed scroll velocity, px/s
  let speed = 0;                 // |velocity|
  let lastMove = 0;              // last time the page was moving
  let liveWant = -1;             // frame whose preview should be playing
  let cutFlash = 0;              // 1 → 0 flash when a clip start passes the playhead
  let cutLabel = 0;
  let fullT = 0;                 // full-screen open transition 0 → 1

  // Film grain and scanlines are tiny canvases used as repeating patterns.
  const grainCanvas = document.createElement('canvas');
  grainCanvas.width = grainCanvas.height = 192;
  {
    const g = grainCanvas.getContext('2d');
    const img = g.createImageData(192, 192);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
  const lineCanvas = document.createElement('canvas');
  lineCanvas.width = 4; lineCanvas.height = 3;
  {
    const g = lineCanvas.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,1)';
    g.fillRect(0, 0, 4, 1);
  }
  let grainPattern = null;
  let linePattern = null;

  // ── images ────────────────────────────────────────────────────────────────
  const makeImage = (url, fallback = '') => {
    const item = { img: null, ready: false, requested: false, url, fallback };
    item.load = () => {
      if (!url || item.requested) return;
      item.requested = true;
      item.img = new Image();
      item.img.decoding = 'async';
      // Remote thumbnails: ask for CORS so the canvas is not tainted; if the host refuses, the image just fails.
      if (/^https?:/.test(url)) item.img.crossOrigin = 'anonymous';
      item.img.onload = () => { item.ready = true; need(); };
      // If a thumbnail cannot be loaded, show a cinematic card instead of an empty frame.
      item.img.onerror = () => {
        if (item.fallback && item.img.src.indexOf(item.fallback) === -1) { item.img.crossOrigin = null; item.img.src = item.fallback; }
      };
      item.img.src = url;
    };
    return item;
  };
  const heroPoster = makeImage(HERO.poster);
  // Cinematic cards rotate under pieces whose thumbnail cannot be loaded.
  const CARDS = ['/posters/tbd-01.webp', '/posters/tbd-02.webp', '/posters/tbd-03.webp'];
  const posters = EDITS.map((edit, i) => makeImage(edit.poster, ''));

  // ── videos ────────────────────────────────────────────────────────────────
  function makeVideo() {
    const video = document.createElement('video');
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'none';
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    let token = 0;
    const pump = () => {
      const mine = ++token;
      const step = () => {
        if (mine !== token || video.paused) return;
        need();
        if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(step);
        else requestAnimationFrame(step);
      };
      step();
    };
    video.addEventListener('playing', pump);
    video.addEventListener('pause', () => { token++; });
    video.addEventListener('error', () => { video.dataset.failed = '1'; need(); });
    return video;
  }
  const heroVideo = makeVideo();
  const clipVideo = makeVideo();   // shared: hover preview + full-screen player
  let clipIndex = -1;              // which frame the clip video holds
  let clipTimer = 0;
  const videoReady = (video) => video.readyState >= 2 && video.videoWidth > 0 && !video.paused;

  function startHero() {
    if (!heroVideo.getAttribute('src')) { heroVideo.preload = 'auto'; heroVideo.src = HERO.video; }
    heroVideo.play().catch(() => {});
  }
  function stopHero() {
    heroVideo.pause();
    heroVideo.removeAttribute('src');
    heroVideo.preload = 'none';
    heroVideo.load();
    delete heroVideo.dataset.failed;
  }
  function loadClip(index, withSound) {
    const edit = EDITS[index];
    clipIndex = index;
    delete clipVideo.dataset.failed;
    const src = withSound && isFile(edit.full) ? edit.full : edit.preview;
    if (!src) return;
    clipVideo.preload = 'auto';
    if (clipVideo.getAttribute('src') !== src) clipVideo.src = src;
    clipVideo.muted = !withSound;
    const started = clipVideo.play();
    if (started && started.catch) {
      started.catch(() => {
        // Sound can be blocked by the browser; fall back to muted playback.
        if (clipIndex !== index) return;
        clipVideo.muted = true;
        clipVideo.play().catch(() => {});
      });
    }
  }
  function stopClip() {
    clearTimeout(clipTimer);
    clipVideo.pause();
    clipVideo.removeAttribute('src');
    clipVideo.preload = 'none';
    clipVideo.muted = true;
    clipVideo.load();
    clipIndex = -1;
  }
  function pauseAll() { heroVideo.pause(); clipVideo.pause(); }

  document.addEventListener('visibilitychange', () => {
    if (!active) return;
    if (document.hidden) pauseAll();
    else { syncHero(); if (clipIndex >= 0) clipVideo.play().catch(() => {}); }
  });

  // The hero only plays while it is on screen.
  function syncHero() {
    const visible = scroll < W && mode === 'timeline';
    if (visible && heroVideo.paused && heroVideo.getAttribute('src')) heroVideo.play().catch(() => {});
    if (!visible && !heroVideo.paused) heroVideo.pause();
  }

  // ── redraw scheduling ─────────────────────────────────────────────────────
  function need() {
    dirty = true;
    if (active && !frameRequest) frameRequest = requestAnimationFrame(tick);
  }
  function updateHover() {
    if (mode !== 'timeline') return;
    const next = pointer ? frameAt(pointer.x, pointer.y) : -1;
    if (next !== hover) hover = next;
  }

  function playheadFrame() {
    const p = scroll + playX;
    let best = -1;
    let bestDist = Infinity;
    frames.forEach((f) => {
      if (p < f.x || p > f.x + f.w) return;
      const d = Math.abs(f.x + f.w / 2 - p);
      if (d < bestDist) { bestDist = d; best = f.i; }
    });
    return best;
  }

  // Which preview should be playing: the frame under the pointer, otherwise
  // the one under the playhead once the page has stopped moving.
  function updateLive() {
    if (mode !== 'timeline') return;
    let want = hover;
    if (want < 0 && time - lastMove > 0.35) want = playheadFrame();
    if (want === liveWant) return;
    liveWant = want;
    clearTimeout(clipTimer);
    if (want < 0) { stopClip(); return; }
    clipTimer = setTimeout(() => {
      if (active && mode === 'timeline' && liveWant === want) loadClip(want, false);
    }, 260);
  }

  function tick(now) {
    frameRequest = 0;
    if (!active) return;
    // Cap the monitor at 30 fps: each redraw re-uploads the 1600x900 texture and
    // re-renders the room, which is what made the whole scene lag.
    if (lastDrawAt && now - lastDrawAt < 1000 / 30) { frameRequest = requestAnimationFrame(tick); return; }
    lastDrawAt = now;
    const dt = Math.min(0.05, (now - (lastTick || now)) / 1000);
    lastTick = now;
    time += dt;
    const before = scroll;

    if (mode === 'timeline') {
      const diff = target - scroll;
      if (Math.abs(diff) > 0.4) scroll += diff * (1 - Math.exp(-dt * 8));
      else scroll = target;
    }
    const vel = dt > 0 ? (scroll - before) / dt : 0;
    vSigned += (vel - vSigned) * (1 - Math.exp(-dt * 9));
    speed = Math.abs(vSigned);
    if (Math.abs(vel) > 25) lastMove = time;
    if (scroll !== before) syncHero();

    // A clip's first frame passing under the playhead is a cut.
    const pBefore = before + playX;
    const pAfter = scroll + playX;
    frames.forEach((f) => { if ((f.x - pBefore) * (f.x - pAfter) < 0) { cutFlash = 1; cutLabel = f.i; } });
    cutFlash = Math.max(0, cutFlash - dt * 3.2);

    updateHover();
    updateLive();
    EDITS.forEach((_, i) => {
      const goal = liveWant === i && mode === 'timeline' ? 1 : 0;
      hoverAmount[i] += (goal - hoverAmount[i]) * (1 - Math.exp(-dt * 10));
      if (Math.abs(goal - hoverAmount[i]) < 0.01) hoverAmount[i] = goal;
    });
    fullT = mode === 'full' ? Math.min(1, fullT + dt * 3.5) : 0;

    draw();
    onChange();
    // Always animating while the monitor is on: grain, reticle, hero effects.
    frameRequest = requestAnimationFrame(tick);
  }

  // ── hit testing ───────────────────────────────────────────────────────────
  function frameAt(x, y) {
    for (let k = frames.length - 1; k >= 0; k--) {
      const f = frames[k];
      const fx = f.x - scroll;
      if (x >= fx && x <= fx + f.w && y >= f.y - 26 && y <= f.y + f.h && x > GUTTER * chromeAlpha() && y > RULER_H * chromeAlpha()) return f.i;
    }
    return -1;
  }
  function chromeAlpha() { return smooth(160, 760, scroll); }

  function regionAt(x, y) {
    for (let k = uiRegions.length - 1; k >= 0; k--) {
      const r = uiRegions[k];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
    }
    return null;
  }

  // ── drawing helpers ───────────────────────────────────────────────────────
  function drawCover(source, sw, sh, x, y, w, h) {
    const scale = Math.max(w / sw, h / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(source, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
  }
  function drawContain(source, sw, sh, x, y, w, h) {
    const scale = Math.min(w / sw, h / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.drawImage(source, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }
  function placeholder(x, y, w, h) {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#12302b');
    g.addColorStop(1, '#0a1114');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }
  function glyph(kind, cx, cy, r, color, lw = 3) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    if (kind === 0) ctx.arc(cx, cy, r, 0, Math.PI * 2);
    else if (kind === 1) { ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 1.05, cy + r * 0.8); ctx.lineTo(cx - r * 1.05, cy + r * 0.8); ctx.closePath(); }
    else ctx.rect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8);
    ctx.stroke();
  }
  function text(str, x, y, font, color, align = 'left', spacing = 0) {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.letterSpacing = `${spacing}px`;
    ctx.fillText(str, x, y);
    ctx.letterSpacing = '0px';
    ctx.textAlign = 'left';
  }
  function corners(x, y, w, h, len, color, lw) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (const [px, py, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
      ctx.moveTo(px + dx * len, py); ctx.lineTo(px, py); ctx.lineTo(px, py + dy * len);
    }
    ctx.stroke();
  }
  function scanlines(x, y, w, h, alpha) {
    ctx.fillStyle = `rgba(0,0,0,${alpha})`;
    for (let yy = y; yy < y + h; yy += 4) ctx.fillRect(x, yy, w, 1.5);
  }

  // ── hero (the first clip on the timeline) ─────────────────────────────────
  function logoLine(lx, ly, offset, color, composite) {
    const font = HEAVY.replace('{s}', '168');
    ctx.globalCompositeOperation = composite;
    ctx.font = font;
    ctx.letterSpacing = '-3px';
    const a = ctx.measureText(BRAND.logoLeft).width;
    const slash = ctx.measureText(' / ').width;
    const b = ctx.measureText(BRAND.logoRight).width;
    const start = lx - (a + slash + b) / 2 + offset;
    ctx.fillStyle = color;
    ctx.fillText(BRAND.logoLeft, start, ly);
    ctx.fillStyle = color === CREAM ? PINK : color;
    ctx.fillText(' / ', start + a, ly);
    ctx.fillStyle = color;
    ctx.fillText(BRAND.logoRight, start + a + slash, ly);
    ctx.letterSpacing = '0px';
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawHero() {
    const x = -scroll;
    if (x + W < 0) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(Math.max(0, x), 0, W, H);
    ctx.clip();

    if (videoReady(heroVideo)) drawCover(heroVideo, heroVideo.videoWidth, heroVideo.videoHeight, x, 0, W, H);
    else {
      heroPoster.load();
      if (heroPoster.ready) drawCover(heroPoster.img, heroPoster.img.naturalWidth, heroPoster.img.naturalHeight, x, 0, W, H);
      else placeholder(x, 0, W, H);
    }
    ctx.fillStyle = 'rgba(4, 8, 9, .5)';
    ctx.fillRect(x, 0, W, H);

    // Slow pink/teal light sweeping across the picture.
    const sweep = ctx.createLinearGradient(x + ((time * 90) % (W * 1.6)) - W * 0.3, 0, x + ((time * 90) % (W * 1.6)) + W * 0.1, H);
    sweep.addColorStop(0, 'rgba(237,27,118,0)');
    sweep.addColorStop(0.5, 'rgba(237,27,118,.10)');
    sweep.addColorStop(1, 'rgba(237,27,118,0)');
    ctx.fillStyle = sweep;
    ctx.fillRect(x, 0, W, H);

    // Giant slow-turning guard symbols.
    [[0.16, 0.78, 150, 0, PINK, 0.28, 0.16], [0.86, 0.2, 130, 1, CYAN, 0.2, -0.12], [0.76, 0.84, 90, 2, CREAM, 0.14, 0.2]].forEach(([fx, fy, r, kind, color, alpha, spin]) => {
      ctx.save();
      ctx.globalAlpha = alpha * (1 - smooth(0, 700, scroll));
      ctx.translate(x + W * fx - scroll * 0.2, H * fy);
      ctx.rotate(time * spin);
      glyph(kind, 0, 0, r, color, 5);
      ctx.restore();
    });

    // Drifting embers.
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 70; i++) {
      const px = noise(i * 3.1) * W + Math.sin(time * 0.4 + i) * 24 - scroll * (0.15 + noise(i * 5.3) * 0.5);
      const py = H - ((time * (14 + noise(i * 7.7) * 46) + noise(i * 11.3) * H) % H);
      const r = 1 + noise(i * 2.2) * 2.2;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(25,230,200,.55)' : 'rgba(237,27,118,.6)';
      ctx.fillRect(x + px, py, r, r);
    }
    ctx.globalCompositeOperation = 'source-over';

    const vignette = ctx.createRadialGradient(x + W / 2, H / 2, H * 0.28, x + W / 2, H / 2, W * 0.62);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,.78)');
    ctx.fillStyle = vignette;
    ctx.fillRect(x, 0, W, H);

    // Viewfinder with a running timecode.
    corners(x + 40, 40, W - 80, H - 80, 46, 'rgba(239,232,214,.85)', 3);
    ctx.fillStyle = PINK;
    ctx.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(time * 3));
    ctx.beginPath(); ctx.arc(x + 92, 94, 9, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    text('REC', x + 112, 101, `500 22px ${MONO}`, CREAM, 'left', 4);
    text(timecode(time * PX_PER_SECOND), x + 190, 101, `500 22px ${MONO}`, 'rgba(239,232,214,.7)', 'left', 2);
    text(`${BRAND.role}  ·  DORMITORY 01`, x + W - 76, 101, `500 18px ${MONO}`, 'rgba(239,232,214,.8)', 'right', 4);

    // Player patch, bottom left.
    const fadeUi = 1 - smooth(0, 500, scroll);
    ctx.globalAlpha = fadeUi;
    ctx.fillStyle = GREEN;
    ctx.fillRect(x + 90, H - 168, 168, 74);
    ctx.strokeStyle = CREAM; ctx.lineWidth = 3;
    ctx.strokeRect(x + 96, H - 162, 156, 62);
    text('456', x + 174, H - 114, HEAVY.replace('{s}', '44'), CREAM, 'center', 2);
    text('PLAYER', x + 90, H - 70, `500 16px ${MONO}`, 'rgba(239,232,214,.75)', 'left', 6);
    ctx.globalAlpha = 1;

    // Logo: slams in, then holds with a faint RGB split and an occasional glitch.
    const fade = 1 - smooth(0, 700, scroll);
    if (fade > 0.01) {
      ctx.globalAlpha = fade;
      const lx = W / 2 - scroll * 0.55;
      const ly = 430;
      const land = smooth(0.7, 1.45, time);
      const cycle = (time % 4.6);
      const glitch = cycle < 0.18 ? 1 : 0;
      const split = (1 - land) * 26 + 2.2 + glitch * 12;
      ctx.save();
      ctx.translate(lx, ly - 60);
      const scale = 1 + (1 - land) * 0.5;
      ctx.scale(scale, scale);
      ctx.translate(-lx, -(ly - 60));
      ctx.globalAlpha = fade * land;
      logoLine(lx, ly, -split, 'rgba(237,27,118,.9)', 'lighter');
      logoLine(lx, ly, split, 'rgba(25,230,200,.85)', 'lighter');
      if (glitch) {
        for (let k = 0; k < 4; k++) {
          ctx.save();
          ctx.beginPath(); ctx.rect(lx - 700, ly - 150 + k * 52, 1400, 30);
          ctx.clip();
          logoLine(lx, ly, Math.sin(time * 90 + k * 2.1) * 30, CREAM, 'source-over');
          ctx.restore();
        }
      } else logoLine(lx, ly, 0, CREAM, 'source-over');
      ctx.restore();

      ctx.globalAlpha = fade * smooth(1.2, 1.9, time);
      [0, 1, 2].forEach((k) => {
        const bounce = Math.sin(time * 2 + k * 1.2) * 4;
        glyph(k, lx + (k - 1) * 120, 516 + bounce, 30, k === 0 ? PINK : CREAM, 5);
      });

      // Credits typed out letter by letter.
      const credit = `EDITS BY ${BRAND.name}  —  ${EDITS.length} SELECTED CUTS`;
      const typed = credit.slice(0, Math.max(0, Math.floor((time - 1.6) * 34)));
      ctx.globalAlpha = fade;
      text(typed + (Math.floor(time * 2.5) % 2 && typed.length < credit.length ? '▌' : ''), lx, 604, `500 22px ${MONO}`, CREAM, 'center', 7);

      // Scroll prompt, pulsing, with the arrow sliding.
      const pulse = 0.75 + 0.25 * Math.sin(time * 3.2);
      ctx.globalAlpha = fade * smooth(2.0, 2.6, time) * pulse;
      ctx.fillStyle = PINK;
      ctx.fillRect(lx - 150, 700, 300, 54);
      text('SCROLL TO CUT', lx - 14, 735, `500 20px ${MONO}`, INK, 'center', 5);
      const slide = (time * 22) % 14;
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.moveTo(lx + 96 + slide, 716); ctx.lineTo(lx + 120 + slide, 727); ctx.lineTo(lx + 96 + slide, 738); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ── timeline world ────────────────────────────────────────────────────────
  function drawWorldBackground() {
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, W, H);
    const a = chromeAlpha();
    ctx.fillStyle = 'rgba(14,138,122,.07)';
    ctx.fillRect(0, 100, W, 346);
    ctx.fillStyle = 'rgba(237,27,118,.06)';
    ctx.fillRect(0, 454, W, 346);
    ctx.fillStyle = 'rgba(239,232,214,.04)';
    ctx.fillRect(0, 806, W, 74);
    ctx.fillStyle = `rgba(239,232,214,${0.06 * a})`;
    const first = Math.floor(scroll / PX_PER_SECOND) * PX_PER_SECOND;
    for (let wx = first; wx < scroll + W + PX_PER_SECOND; wx += PX_PER_SECOND) ctx.fillRect(wx - scroll, 100, 1, 780);
    if (a < 0.02) return;

    ctx.save();
    ctx.globalAlpha = a;
    // Giant outlined numbers drifting slower than the clips (parallax depth).
    ctx.lineWidth = 3;
    ctx.font = HEAVY.replace('{s}', '420');
    ctx.letterSpacing = '-8px';
    frames.forEach((f) => {
      const gx = (f.x + f.w / 2 - scroll - W / 2) * 0.5 + W / 2;
      if (gx < -450 || gx > W + 450) return;
      ctx.strokeStyle = f.top ? 'rgba(14,138,122,.34)' : 'rgba(237,27,118,.3)';
      ctx.textAlign = 'center';
      ctx.strokeText(pad(f.i + 1), gx, 640);
    });
    ctx.textAlign = 'left';
    ctx.letterSpacing = '0px';
    // Slow guard symbols floating far behind.
    for (let i = 0; i < 9; i++) {
      const wx = 2100 + i * 820;
      const gx = (wx - scroll) * 0.35 + 300;
      if (gx < -150 || gx > W + 150) continue;
      ctx.save();
      ctx.translate(gx, 190 + noise(i * 4.3) * 520);
      ctx.rotate(time * (0.12 + noise(i) * 0.1) * (i % 2 ? -1 : 1));
      ctx.globalAlpha = a * 0.22;
      glyph(i % 3, 0, 0, 56 + noise(i * 2.7) * 40, i % 2 ? CYAN : PINK, 3);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawFrame(f) {
    const edit = EDITS[f.i];
    const x = f.x - scroll;
    if (x > W + 80 || x + f.w < -80) return;
    if (Math.abs(x + f.w / 2 - W / 2) < W * 1.6) posters[f.i].load();
    const amt = hoverAmount[f.i];
    const lane = f.top ? TEAL : PINK;
    const lift = amt * 12;
    const y = f.y - lift;

    // Clips arrive from the right: fade in and slide into their track.
    const arrive = smooth(W + 60, W * 0.68, x);
    if (arrive < 0.01) return;
    ctx.save();
    ctx.globalAlpha = arrive;
    ctx.translate(0, (1 - arrive) * (f.top ? -80 : 80));

    // Speed: clips lean into the motion.
    const cx = x + f.w / 2;
    const cy = y + f.h / 2;
    const skew = clamp(vSigned * 0.00011, -0.11, 0.11);
    ctx.translate(cx, cy);
    ctx.transform(1, 0, skew, 1, 0, 0);
    ctx.translate(-cx, -cy);

    // Glow under a live clip.
    if (amt > 0.02) {
      ctx.shadowColor = 'rgba(237,27,118,.75)';
      ctx.shadowBlur = 38 * amt;
      ctx.fillStyle = '#000';
      ctx.fillRect(x, y, f.w, f.h);
      ctx.shadowBlur = 0;
    }

    // Clip header bar.
    ctx.fillStyle = lane;
    ctx.fillRect(x, y - 26, f.w, 26);
    text(`${f.top ? 'V2' : 'V1'}  ·  ${pad(f.i + 1)}`, x + 12, y - 8, `500 15px ${MONO}`, INK, 'left', 3);
    text(`${pad(Math.round(f.w / PX_PER_SECOND * 10) / 10 | 0)}s`, x + f.w - 12, y - 8, `500 15px ${MONO}`, INK, 'right', 2);

    // Picture: poster, or the live preview.
    const live = liveWant === f.i && clipIndex === f.i && mode === 'timeline' && videoReady(clipVideo);
    if (live) drawCover(clipVideo, clipVideo.videoWidth, clipVideo.videoHeight, x, y, f.w, f.h);
    else if (posters[f.i].ready) drawCover(posters[f.i].img, posters[f.i].img.naturalWidth, posters[f.i].img.naturalHeight, x, y, f.w, f.h);
    else placeholder(x, y, f.w, f.h);

    ctx.fillStyle = `rgba(4, 14, 14, ${0.5 * (1 - amt)})`;
    ctx.fillRect(x, y, f.w, f.h);
    scanlines(x, y, f.w, f.h, 0.16 * (1 - amt));

    // A bright bar sweeping over a live clip, like a scanner.
    if (amt > 0.3) {
      const sy = y + ((time * 0.7 + f.i * 0.37) % 1) * f.h;
      const bar = ctx.createLinearGradient(0, sy - 30, 0, sy + 30);
      bar.addColorStop(0, 'rgba(237,27,118,0)');
      bar.addColorStop(0.5, `rgba(255,120,175,${0.28 * amt})`);
      bar.addColorStop(1, 'rgba(237,27,118,0)');
      ctx.fillStyle = bar;
      ctx.fillRect(x, Math.max(y, sy - 30), f.w, Math.min(60, y + f.h - Math.max(y, sy - 30)));
    }

    // Name, revealed when the clip wakes.
    if (amt > 0.02) {
      const shade = ctx.createLinearGradient(0, y + f.h * 0.4, 0, y + f.h);
      shade.addColorStop(0, 'rgba(0,0,0,0)');
      shade.addColorStop(1, `rgba(0,0,0,${0.88 * amt})`);
      ctx.fillStyle = shade;
      ctx.fillRect(x, y + f.h * 0.4, f.w, f.h * 0.6);
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, f.w, f.h); ctx.clip();
      ctx.globalAlpha = arrive * amt;
      const slide = (1 - amt) * 34;
      ctx.fillStyle = PINK;
      ctx.fillRect(x + 22, y + f.h - 100 + slide, 8, 68);
      const name = edit.title.toUpperCase();
      const size = f.w > 600 ? '46' : '36';
      text(name, x + 45, y + f.h - 54 + slide, HEAVY.replace('{s}', size), 'rgba(25,230,200,.7)', 'left', -1);
      text(name, x + 43, y + f.h - 56 + slide, HEAVY.replace('{s}', size), CREAM, 'left', -1);
      text(`${edit.role}  ·  ${edit.tools}`.toUpperCase(), x + 45, y + f.h - 26 + slide, `500 15px ${MONO}`, 'rgba(239,232,214,.88)', 'left', 2);
      ctx.restore();
    }

    // Player patch and glyph.
    const px = x + 18;
    const py = y + 18;
    ctx.fillStyle = GREEN;
    ctx.fillRect(px, py, 92, 44);
    ctx.strokeStyle = CREAM;
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 3, py + 3, 86, 38);
    text(f.player, px + 46, py + 31, `500 24px ${MONO}`, CREAM, 'center', 2);
    if (edit.kind) text(edit.kind, px, py + 66, `500 15px ${MONO}`, amt > 0.5 ? PINK : 'rgba(239,232,214,.9)', 'left', 3);
    glyph(f.i % 3, x + f.w - 38, y + 40, 15, amt > 0.5 ? PINK : CREAM, 3);
    if (edit.sample) text('SAMPLE', x + f.w - 18, y + f.h - 14, `500 13px ${MONO}`, 'rgba(239,232,214,.7)', 'right', 3);

    // Lock-on brackets close in on a live clip.
    const gap = (1 - amt) * 20;
    corners(x - gap, y - gap, f.w + gap * 2, f.h + gap * 2, 22 + (1 - amt) * 16, amt > 0.5 ? PINK : 'rgba(239,232,214,.7)', 3);
    ctx.strokeStyle = amt > 0.5 ? PINK : 'rgba(239,232,214,.18)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, f.w, f.h);

    // Motion: the outline splits into pink and teal when the page moves fast.
    if (speed > 120) {
      const d = Math.min(speed * 0.011, 10);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(237,27,118,.75)';
      ctx.strokeRect(x - d, y, f.w, f.h);
      ctx.strokeStyle = 'rgba(25,230,200,.65)';
      ctx.strokeRect(x + d, y, f.w, f.h);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
  }

  function drawOutro() {
    const x = OUTRO_X - scroll;
    if (x > W + 100 || x + 1400 < 0) return;
    [0, 1, 2].forEach((k) => glyph(k, x + 90 + k * 116, 300, 36, k === 0 ? PINK : CREAM, 6));
    text(OUTRO.title, x + 40, 470, HEAVY.replace('{s}', '120'), CREAM, 'left', -2);
    ctx.fillStyle = PINK;
    ctx.fillRect(x + 40, 500, 220, 8);
    text(OUTRO.line.toUpperCase(), x + 40, 560, `500 22px ${MONO}`, CREAM, 'left', 5);
    text(OUTRO.contact, x + 40, 620, `500 28px ${MONO}`, PINK, 'left', 2);
    text(`${BRAND.name}  ·  ${BRAND.role}`, x + 40, 680, `500 17px ${MONO}`, 'rgba(239,232,214,.6)', 'left', 4);
  }

  // The editor interface laid over the world: ruler, playhead, tracks, audio.
  function drawChrome() {
    const a = chromeAlpha();
    if (a < 0.01) return;
    ctx.save();
    ctx.globalAlpha = a;

    // Audio strip with a waveform; played part (left of the playhead) is pink.
    ctx.fillStyle = 'rgba(6,10,12,.9)';
    ctx.fillRect(0, 806, W, 94);
    const mid = 852;
    for (let sx = GUTTER + 6; sx < W; sx += 6) {
      const wx = Math.floor((sx + scroll) / 6);
      const env = 0.55 + 0.45 * Math.sin(wx * 0.045);
      const amp = (6 + noise(wx * 1.7) * 30) * env * (1 + Math.min(speed / 700, 1.2) + 0.12 * Math.sin(time * 6 + wx * 0.2));
      ctx.fillStyle = sx < playX ? PINK : 'rgba(14,138,122,.85)';
      ctx.fillRect(sx, mid - amp / 2, 3, amp);
    }

    // Left label column.
    ctx.fillStyle = 'rgba(6,10,12,.94)';
    ctx.fillRect(0, RULER_H, GUTTER, H - RULER_H);
    ctx.fillStyle = 'rgba(239,232,214,.18)';
    ctx.fillRect(GUTTER - 1, RULER_H, 1, H - RULER_H);
    [['V2', 275, TEAL], ['V1', 627, PINK], ['A1', 852, CREAM]].forEach(([label, ly, color]) => {
      ctx.fillStyle = color;
      ctx.fillRect(10, ly - 20, 44, 40);
      text(label, 32, ly + 7, `500 20px ${MONO}`, INK, 'center', 1);
    });

    // Ruler.
    ctx.fillStyle = 'rgba(6,10,12,.96)';
    ctx.fillRect(0, 0, W, RULER_H);
    ctx.fillStyle = 'rgba(239,232,214,.22)';
    ctx.fillRect(0, RULER_H - 1, W, 1);
    ctx.save();
    ctx.beginPath(); ctx.rect(250, 0, W - 250 - 250, RULER_H); ctx.clip();
    const step = PX_PER_SECOND / 5;
    const start = Math.floor(scroll / step) * step;
    for (let wx = start; wx < scroll + W + step; wx += step) {
      const sx = wx - scroll;
      const major = Math.round(wx / step) % 5 === 0;
      ctx.fillStyle = major ? CREAM : 'rgba(239,232,214,.4)';
      ctx.fillRect(sx, major ? 30 : 44, 1.5, major ? 28 : 14);
      if (major) text(timecode(wx).slice(3, 8), sx + 6, 24, `500 14px ${MONO}`, 'rgba(239,232,214,.75)', 'left', 1);
    }
    ctx.restore();

    // Timecode box (left) and scene counter (right).
    ctx.fillStyle = PANEL;
    ctx.fillRect(0, 0, 250, RULER_H - 1);
    ctx.fillStyle = PINK;
    ctx.beginPath(); ctx.moveTo(18, 20); ctx.lineTo(18, 44); ctx.lineTo(38, 32); ctx.closePath(); ctx.fill();
    text(timecode(scroll + playX), 52, 43, `500 26px ${MONO}`, CREAM, 'left', 1);
    ctx.fillStyle = PANEL;
    ctx.fillRect(W - 250, 0, 250, RULER_H - 1);
    let nearest = 0;
    let best = Infinity;
    frames.forEach((f) => { const d = Math.abs(f.x + f.w / 2 - (scroll + playX)); if (d < best) { best = d; nearest = f.i; } });
    const inFrames = scroll + playX > FIRST_X - 200;
    text(inFrames ? `SCENE ${pad(nearest + 1)} / ${pad(EDITS.length)}` : 'INTRO', W - 24, 41, `500 20px ${MONO}`, CREAM, 'right', 3);
    glyph(1, W - 222, 32, 9, PINK, 2.5);

    // Clip starts are marked on the ruler.
    frames.forEach((f) => {
      const sx = f.x - scroll;
      if (sx < 250 || sx > W - 250) return;
      ctx.fillStyle = f.top ? TEAL : PINK;
      ctx.beginPath(); ctx.moveTo(sx - 6, 18); ctx.lineTo(sx + 6, 18); ctx.lineTo(sx, 30); ctx.closePath(); ctx.fill();
    });

    // Red light / green light: green while you move, red when you stop.
    const moving = speed > 40;
    const blink = moving ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(time * 4));
    ctx.fillStyle = moving ? '#22d36f' : PINK;
    ctx.globalAlpha = a * blink;
    ctx.beginPath(); ctx.arc(W - 232, 100, 8, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = a;
    text(moving ? 'GREEN LIGHT' : 'RED LIGHT', W - 24, 106, `500 17px ${MONO}`, moving ? '#22d36f' : PINK, 'right', 4);

    // A cut: the playhead flashes when a clip begins under it.
    if (cutFlash > 0.01) {
      ctx.fillStyle = `rgba(255,255,255,${0.55 * cutFlash})`;
      ctx.fillRect(playX - 3 - cutFlash * 14, RULER_H, 6 + cutFlash * 28, H - RULER_H);
      text(`CUT  ${pad(cutLabel + 1)}`, playX + 18 + (1 - cutFlash) * 10, 124, `500 20px ${MONO}`, PINK, 'left', 6);
    }

    // Playhead: a triangle head and a line.
    ctx.shadowColor = 'rgba(237,27,118,.9)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = PINK;
    ctx.fillRect(playX - 1, RULER_H, 2, H - RULER_H);
    ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(playX - 13, RULER_H - 24); ctx.lineTo(playX + 13, RULER_H - 24); ctx.lineTo(playX, RULER_H + 2); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawFullscreen() {
    uiRegions = [];
    ctx.save();
    const ease = 1 - Math.pow(1 - fullT, 3);
    ctx.globalAlpha = Math.min(1, 0.25 + ease);
    ctx.translate(W / 2, H / 2);
    ctx.scale(0.9 + 0.1 * ease, 0.9 + 0.1 * ease);
    ctx.translate(-W / 2, -H / 2);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const edit = EDITS[fullIndex];
    if (videoReady(clipVideo) && clipIndex === fullIndex) drawContain(clipVideo, clipVideo.videoWidth, clipVideo.videoHeight, 0, 0, W, H);
    else {
      const p = posters[fullIndex];
      p.load();
      if (p.ready) drawContain(p.img, p.img.naturalWidth, p.img.naturalHeight, 0, 0, W, H);
      const failed = clipVideo.dataset.failed;
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(0, 0, W, H);
      text(failed ? 'VIDEO UNAVAILABLE' : 'LOADING…', W / 2, H / 2 + 8, `500 26px ${MONO}`, CREAM, 'center', 8);
    }
    scanlines(0, 0, W, H, 0.07);

    // Top bar.
    const top = ctx.createLinearGradient(0, 0, 0, 150);
    top.addColorStop(0, 'rgba(0,0,0,.8)'); top.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = top; ctx.fillRect(0, 0, W, 150);
    glyph(fullIndex % 3, 74, 66, 18, PINK, 4);
    text(`${pad(fullIndex + 1)} / ${pad(EDITS.length)}`, 112, 74, `500 22px ${MONO}`, CREAM, 'left', 4);
    const hoveredClose = hoverUi === 'close';
    ctx.fillStyle = hoveredClose ? '#ff4d96' : PINK;
    ctx.fillRect(W - 270, 40, 210, 52);
    text('✕  CLOSE', W - 165, 74, `500 20px ${MONO}`, INK, 'center', 4);
    uiRegions.push({ id: 'close', x: W - 270, y: 40, w: 210, h: 52 });

    // Bottom bar.
    const bottom = ctx.createLinearGradient(0, H - 260, 0, H);
    bottom.addColorStop(0, 'rgba(0,0,0,0)'); bottom.addColorStop(1, 'rgba(0,0,0,.85)');
    ctx.fillStyle = bottom; ctx.fillRect(0, H - 260, W, 260);
    ctx.fillStyle = PINK; ctx.fillRect(74, H - 188, 8, 70);
    text(edit.title.toUpperCase(), 100, H - 138, HEAVY.replace('{s}', '52'), CREAM, 'left', -1);
    text(`${edit.role}  ·  ${edit.tools}`.toUpperCase(), 100, H - 104, `500 18px ${MONO}`, 'rgba(239,232,214,.85)', 'left', 3);

    let bx = W - 74;
    const button = (id, label, width, primary) => {
      bx -= width;
      const hot = hoverUi === id;
      ctx.fillStyle = primary ? (hot ? '#ff4d96' : PINK) : (hot ? 'rgba(239,232,214,.22)' : 'rgba(239,232,214,.1)');
      ctx.fillRect(bx, H - 160, width, 50);
      ctx.strokeStyle = primary ? PINK : 'rgba(239,232,214,.5)';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, H - 160, width, 50);
      text(label, bx + width / 2, H - 128, `500 17px ${MONO}`, primary ? INK : CREAM, 'center', 3);
      uiRegions.push({ id, x: bx, y: H - 160, w: width, h: 50 });
      bx -= 16;
    };
    if (edit.full && !isFile(edit.full)) button('link', 'WATCH FULL  ↗', 230, true);
    button('mute', clipVideo.muted ? 'SOUND  OFF' : 'SOUND  ON', 190, false);

    // Seek bar.
    const bar = { x: 74, y: H - 68, w: W - 148, h: 10 };
    ctx.fillStyle = 'rgba(239,232,214,.22)';
    ctx.fillRect(bar.x, bar.y, bar.w, 4);
    const progress = clipVideo.duration > 0 ? clipVideo.currentTime / clipVideo.duration : 0;
    ctx.fillStyle = PINK;
    ctx.fillRect(bar.x, bar.y, bar.w * progress, 4);
    ctx.beginPath(); ctx.arc(bar.x + bar.w * progress, bar.y + 2, 9, 0, Math.PI * 2); ctx.fill();
    uiRegions.push({ id: 'seek', x: bar.x, y: bar.y - 16, w: bar.w, h: 40 });
    text(`${timecode(clipVideo.currentTime * PX_PER_SECOND).slice(3)}`, 74, H - 30, `500 15px ${MONO}`, 'rgba(239,232,214,.7)', 'left', 2);
    text('CLICK PICTURE TO PAUSE  ·  ESC TO CLOSE', W - 74, H - 30, `500 15px ${MONO}`, 'rgba(239,232,214,.5)', 'right', 3);
    ctx.restore();
    if (fullT < 1) { ctx.fillStyle = `rgba(255,255,255,${0.5 * (1 - fullT) ** 2})`; ctx.fillRect(0, 0, W, H); }
  }

  // Finishing layer: reticle, vignette, scanlines, grain, and the TV switching on.
  function drawOverlays() {
    if (mode === 'timeline' && pointer) {
      const lock = hover >= 0;
      const r = lock ? 20 : 15 + Math.sin(time * 4) * 1.5;
      ctx.save();
      ctx.translate(pointer.x, pointer.y);
      ctx.rotate(time * (lock ? 1.8 : 0.6));
      ctx.strokeStyle = lock ? PINK : 'rgba(239,232,214,.85)';
      ctx.lineWidth = 2.5;
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        ctx.arc(0, 0, r, k * Math.PI / 2 + 0.25, k * Math.PI / 2 + Math.PI / 2 - 0.25);
        ctx.stroke();
      }
      ctx.rotate(-time * (lock ? 1.8 : 0.6));
      ctx.fillStyle = lock ? PINK : CREAM;
      ctx.beginPath(); ctx.arc(0, 0, lock ? 3.5 : 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    const vignette = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, W * 0.66);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,.5)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);

    if (!linePattern) linePattern = ctx.createPattern(lineCanvas, 'repeat');
    if (!grainPattern) grainPattern = ctx.createPattern(grainCanvas, 'repeat');
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = linePattern;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 0.075;
    ctx.globalCompositeOperation = 'overlay';
    ctx.translate(Math.floor(Math.random() * 192), Math.floor(Math.random() * 192));
    ctx.fillStyle = grainPattern;
    ctx.fillRect(-192, -192, W + 384, H + 384);
    ctx.restore();

    // TV switching on: a white line opens into the picture.
    if (time < 1.0) {
      const p = smooth(0, 0.8, time);
      const bandH = Math.max(3, H * p * p);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, (H - bandH) / 2);
      ctx.fillRect(0, (H + bandH) / 2, W, (H - bandH) / 2);
      if (p < 1) {
        ctx.fillStyle = `rgba(255,255,255,${1 - p})`;
        ctx.fillRect(0, H / 2 - 2, W, 4);
      }
    }
  }

  function draw() {
    // Near the end the playhead drifts right, so the outro text is not under it.
    playX = PLAYHEAD + W * 0.3 * smooth(MAX_SCROLL - 520, MAX_SCROLL, scroll);
    if (mode === 'full') { drawFullscreen(); drawOverlays(); return; }
    uiRegions = [];
    drawWorldBackground();
    drawHero();
    frames.forEach((f) => { if (f.i !== liveWant) drawFrame(f); });
    if (liveWant >= 0) drawFrame(frames[liveWant]);
    drawOutro();
    drawChrome();
    drawOverlays();
  }

  // ── public API ────────────────────────────────────────────────────────────
  function openFull(index) {
    mode = 'full';
    fullIndex = index;
    hover = index;
    liveWant = index;
    fullT = 0;
    clearTimeout(clipTimer);
    heroVideo.pause();
    loadClip(index, true);
    need();
  }

  function closeFull() {
    if (mode !== 'full') return false;
    mode = 'timeline';
    stopClip();
    hoverUi = null;
    hover = -1;
    liveWant = -1;
    syncHero();
    updateHover();
    need();
    return true;
  }

  return {
    canvas,
    isHintDone: () => hintDone,
    draw,
    // Pointer position on the screen in canvas pixels; (-1,-1) = left the display.
    // Returns true when the pointer is over something clickable.
    hover(x, y) {
      pointer = x < 0 ? null : { x, y };
      if (mode === 'full') {
        const region = pointer ? regionAt(x, y) : null;
        const next = region ? region.id : null;
        if (next !== hoverUi) { hoverUi = next; need(); }
        return true;
      }
      updateHover();
      return hover >= 0;
    },
    // Returns { url } when the click should open a link.
    click(x, y) {
      if (mode === 'full') {
        const region = regionAt(x, y);
        if (!region) {
          if (clipVideo.paused) clipVideo.play().catch(() => {}); else clipVideo.pause();
          need();
          return null;
        }
        if (region.id === 'close') closeFull();
        else if (region.id === 'mute') { clipVideo.muted = !clipVideo.muted; need(); }
        else if (region.id === 'link') return { url: EDITS[fullIndex].full };
        else if (region.id === 'seek' && clipVideo.duration > 0) {
          clipVideo.currentTime = clamp((x - 74) / (W - 148), 0, 1) * clipVideo.duration;
          need();
        }
        return null;
      }
      const index = frameAt(x, y);
      // A piece with a YouTube link opens on YouTube; the rest open in the monitor.
      if (index >= 0) {
        const url = EDITS[index]?.url;
        if (url) openShort(url);
        else openFull(index);
      }
      return null;
    },
    // Wheel / drag / keys all end up here. Positive = move the playhead forward.
    scrollBy(amount) {
      if (mode !== 'timeline') return;
      target = clamp(target + amount, 0, MAX_SCROLL);
      need();
    },
    key(code) {
      if (mode === 'full') {
        if (code === 'Space') { if (clipVideo.paused) clipVideo.play().catch(() => {}); else clipVideo.pause(); need(); return true; }
        return false;
      }
      const moves = { ArrowRight: 380, ArrowDown: 380, PageDown: 760, Space: 760, ArrowLeft: -380, ArrowUp: -380, PageUp: -760 };
      if (code in moves) { this.scrollBy(moves[code]); return true; }
      if (code === 'Home') { target = 0; need(); return true; }
      if (code === 'End') { target = MAX_SCROLL; need(); return true; }
      return false;
    },
    // Esc / click outside: closes the full-screen video first. True if it did.
    escape() { return closeFull(); },
    setActive(value) {
      if (active === value) return;
      active = value;
      if (value) {
        document.fonts?.load(`500 20px ${MONO}`).then(() => need()).catch(() => {});
        startHero();
        need();
      } else {
        mode = 'timeline';
        stopClip();
        stopHero();
        scroll = 0; target = 0; hover = -1; liveWant = -1; hoverUi = null; pointer = null; time = 0; fullT = 0; cutFlash = 0; speed = 0; vSigned = 0;
        hoverAmount.fill(0);
        draw();
        onChange();
      }
    },
  };
}
