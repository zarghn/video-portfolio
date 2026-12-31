// Contact panel, styled as a Squid Game player card: always visible on the page,
// and it slides away while the monitor is open. Edit the values below to change it.
export const CONTACT = {
  email: 'Zahraghorbanian204@gmail.com',
  youtube: 'https://www.youtube.com/@ZahraQorbany',
  phone: '+989058104747',
};

export function mountContact() {
  const style = document.createElement('style');
  style.textContent = `
    #contact {
      position: fixed; right: 28px; bottom: 60px; z-index: 20; width: 310px;
      color: #efe8d6; font: 500 12px/1.4 "DM Mono", ui-monospace, monospace; letter-spacing: 0.08em;
      background: #0b0d10;
      border: 2px solid #ff2d7a;
      box-shadow: 6px 6px 0 #1a7f66, 0 18px 50px rgba(0,0,0,.55);
      animation: contact-in .8s cubic-bezier(.2,.7,.2,1) backwards;
      transition: opacity .35s ease, transform .35s ease;
    }
    #contact.is-away { opacity: 0; transform: translateX(30px); pointer-events: none; }
    @keyframes contact-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: none; } }
    #contact .top {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 10px 14px; background: #ff2d7a; color: #0b0d10;
      font-weight: 600; letter-spacing: 0.22em; font-size: 11px;
    }
    #contact .shapes { display: flex; gap: 6px; font-size: 13px; line-height: 1; }
    #contact .list { padding: 6px 0 4px; }
    #contact a.row {
      display: grid; grid-template-columns: 46px 1fr 18px; align-items: center; gap: 12px;
      padding: 11px 14px; color: #efe8d6; text-decoration: none;
      border-top: 1px solid rgba(239,232,214,.12); transition: background .2s ease, color .2s ease;
    }
    #contact a.row:first-child { border-top: 0; }
    #contact .chip {
      display: grid; place-items: center; height: 30px; background: #1a7f66; color: #efe8d6;
      font-weight: 600; font-size: 13px; letter-spacing: 0.05em;
    }
    #contact .txt { display: grid; gap: 2px; min-width: 0; }
    #contact .label { font-size: 9.5px; letter-spacing: 0.22em; color: rgba(239,232,214,.55); }
    #contact .value { word-break: break-all; }
    #contact .arrow { color: #ff2d7a; font-size: 15px; transition: transform .2s ease; }
    #contact a.row:hover, #contact a.row:focus-visible { background: rgba(255,45,122,.12); outline: none; }
    #contact a.row:hover .arrow { transform: translateX(4px); }
    #contact a.row:hover .chip { background: #ff2d7a; color: #0b0d10; }
    #player {
      position: fixed; left: 22px; bottom: 48px; z-index: 20; width: 140px; aspect-ratio: 1; pointer-events: none;
      animation: contact-in .8s cubic-bezier(.2,.7,.2,1) backwards;
      transition: opacity .35s ease, transform .35s ease;
    }
    #player.is-away { opacity: 0; transform: translateX(-30px); }
    #player img { display: block; width: 100%; height: 100%; }
    #player svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible;
      fill: none; stroke: #ff5c9c; stroke-width: 1.6;
      filter: drop-shadow(0 0 3px #ff2d7a) drop-shadow(0 0 10px #ff2d7a);
      animation: halo-flicker 3.2s linear infinite; }
    @keyframes halo-flicker {
      0%, 18%, 22%, 25%, 57%, 100% { opacity: 1; }
      20%, 24% { opacity: .2; }
      55% { opacity: .45; }
    }
    @media (max-width: 700px) { #player { left: 14px; top: 46px; bottom: auto; width: 92px; } }
    @media (max-height: 500px) { #player { width: 96px; } }
    @media (prefers-reduced-motion: reduce) { #player, #player svg { animation: none; } }
    @media (max-width: 640px) {
      #contact { right: 12px; left: 12px; width: auto; bottom: calc(44px + env(safe-area-inset-bottom, 0px)); }
      #contact .top { padding: 7px 12px; }
      #contact a.row { padding: 7px 12px; }
    }
    @media (min-width: 900px) and (min-height: 501px) {
      #player { bottom: 48px; width: 168px; }
      #contact { bottom: 48px; width: 290px; height: 168px; display: flex; flex-direction: column; }
      #contact .top { padding: 7px 12px; }
      #contact .list { flex: 1; display: grid; grid-template-rows: repeat(3, 1fr); padding: 0; }
      #contact a.row { grid-template-columns: 30px 1fr 12px; gap: 10px; padding: 0 12px; min-height: 0; }
      #contact .chip { height: 26px; font-size: 11px; }
      #contact .txt { gap: 0; }
      #contact .label { font-size: 8.5px; letter-spacing: .16em; white-space: nowrap; }
      #contact .value { font-size: 10.5px; letter-spacing: 0; white-space: nowrap; }
      #contact .arrow { font-size: 12px; }
    }
  `;
  document.head.appendChild(style);

  const panel = document.createElement('nav');
  panel.id = 'contact';
  panel.setAttribute('aria-label', 'Contact');

  const top = document.createElement('div');
  top.className = 'top';
  const title = document.createElement('span');
  title.textContent = 'PLAYER REGISTRATION';
  const shapes = document.createElement('span');
  shapes.className = 'shapes';
  shapes.textContent = '○ △ □';
  top.append(title, shapes);
  panel.appendChild(top);

  const list = document.createElement('div');
  list.className = 'list';
  const rows = [
    ['01', 'EMAIL', `mailto:${CONTACT.email}`, CONTACT.email],
    ['02', 'YOUTUBE · ALL VIDEOS', CONTACT.youtube, 'youtu.be/SnxZs91btm0'],
    ['03', 'PHONE', `tel:${CONTACT.phone}`, CONTACT.phone],
  ];
  for (const [num, label, href, text] of rows) {
    const a = document.createElement('a');
    a.className = 'row';
    a.href = href;
    if (href.startsWith('http')) { a.target = '_blank'; a.rel = 'noopener'; }

    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = num;

    const txt = document.createElement('span');
    txt.className = 'txt';
    const l = document.createElement('span');
    l.className = 'label';
    l.textContent = label;
    const v = document.createElement('span');
    v.className = 'value';
    v.textContent = text;
    txt.append(l, v);

    const arrow = document.createElement('span');
    arrow.className = 'arrow';
    arrow.textContent = '→';

    a.append(chip, txt, arrow);
    list.appendChild(a);
  }
  panel.appendChild(list);
  document.body.appendChild(panel);

  const player = document.createElement('div');
  player.id = 'player';
  player.innerHTML = '<img src="/player-067.webp" alt="Player 067" width="360" height="360">'
    + '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 .6 99.4 50 50 99.4 .6 50Z"/></svg>';
  document.body.appendChild(player);
}
