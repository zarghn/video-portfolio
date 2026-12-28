// Everything the monitor shows lives here. Edit this file, drop the matching
// files into /public, and the screen updates — no other code needs touching.

export const BRAND = {
  logoLeft: 'CUT',
  logoRight: 'SCENE',
  name: 'ZAHRA QORBANY',
  role: 'VIDEO EDITOR',
};

// Opening loop, full screen behind the logo. 6–10 s, silent, 720p, ≤ 2 MB.
// Only downloaded when the monitor is opened.
export const HERO = {
  video: '/videos/hero.mp4',
  poster: '/posters/hero.webp',
};

// ── THE 10 FRAMES ────────────────────────────────────────────────────────────
// Exactly the pieces you are proudest of. Order = order on the timeline.
//
//   poster  : still shown before hover. WebP, 640×360, ~30–60 KB.
//   preview : 5–8 s silent loop, 720p, ≤ 1.5 MB. Downloaded only on hover/click.
//   full    : what plays full screen on click. A direct video file (.mp4/.webm)
//             plays on the monitor itself; a YouTube/Vimeo link plays the
//             preview there and shows a "WATCH FULL ↗" button. '' = preview only.
//   sample  : true shows a small SAMPLE tag. Delete it once the piece is real.
//   vertical: true for 9:16 pieces (1080×1920). They get a tall frame on the timeline.
// Pieces (by number 01–10) shown in story format (9:16) with their YouTube link.

// YouTube Shorts for each piece, in timeline order (01 … 10).
const YOUTUBE_SHORTS = [
  'https://www.youtube.com/shorts/CIpuIiAQ01M',
  'https://www.youtube.com/shorts/fmFmBmAlirQ',
  'https://www.youtube.com/shorts/MdqBJxZcN8E',
  'https://www.youtube.com/shorts/ZxVV-bR09LE',
  'https://www.youtube.com/shorts/axmz001OPVs',
  'https://www.youtube.com/shorts/h5Y6SSzQQc8',
  'https://www.youtube.com/shorts/wsCcSLcfnjw',
  'https://www.youtube.com/shorts/V76J60KrmBU',
  'https://www.youtube.com/shorts/6FUwucuWDso',
  'https://www.youtube.com/shorts/nQ-021RRMjw',
];

// YouTube's own still for a Short (shown on the timeline before a viewer clicks).
function videoIdOf(url) {
  const m = (url || '').match(/(?:shorts\/|youtu\.be\/|[?&]v=)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : '';
}
function thumbnailOf(url) {
  const id = videoIdOf(url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
}

const PIECES = [
  ['', '', ''],
  ['', '', ''],
  ['', '', ''],
  ['', '', ''],
  ['', '', ''],
  ['', '', ''],
  ['', '', ''],
  ['', '', ''],
  ['', '', ''],
  ['', '', ''],
].map(([title, role, tools], i) => {
  const n = String(i + 1).padStart(2, '0');
  return {
    id: `edit-${n}`,
    title,
    role,
    tools,
    // Still = the YouTube Short's own thumbnail; hover/preview clip is off until real clips exist.
    // Only the story pieces show their Short; the other frames stay empty until their videos arrive.
    // Preview = the Short's own YouTube thumbnail.
    poster: thumbnailOf(YOUTUBE_SHORTS[i] ?? ''),
    preview: '',
    full: '',
    url: YOUTUBE_SHORTS[i] ?? '',
    vertical: true,
    wide: false,
    sample: false,
  };
});

// Cinematic placeholders, dropped between the pieces. Fill them in later:
// replace the poster/title/url, then set placeholder: false.
// Horizontal (16:9) regular videos.
const HORIZONTAL_VIDEOS = [
  'https://youtu.be/DTI9mWhotQI',
  'https://youtu.be/SnxZs91btm0',
  'https://youtu.be/X535Q5oCu7Y',
];
const CINEMATIC_TBD = HORIZONTAL_VIDEOS.map((url, i) => ({
  id: `video-h${i + 1}`,
  title: '',
  role: '',
  tools: '',
  poster: thumbnailOf(url),
  preview: '',
  full: '',
  url,
  vertical: false,
  wide: true,
  sample: false,
  placeholder: !url,
}));

// Slots (in the final timeline) where the placeholders go: after pieces 3, 6 and 9.
const TBD_AFTER = [3, 6, 9];
const withPlaceholders = (pieces) => {
  const out = [];
  pieces.forEach((piece, i) => {
    out.push(piece);
    const slot = TBD_AFTER.indexOf(i + 1);
    if (slot >= 0) out.push(CINEMATIC_TBD[slot]);
  });
  return out;
};

// Frame code (the green tag) and kind (shown beside it) for each scene, in timeline order 01–13.
const SCENE_TAGS = [
  { code: '001', kind: 'MOTION' },
  { code: '201', kind: 'REEL' },
  { code: '067', kind: 'REEL' },
  { code: '218', kind: 'BLENDER' },
  { code: '199', kind: 'REEL' },
  { code: '212', kind: 'REEL' },
  { code: '101', kind: 'MOTION' },
  { code: '240', kind: 'BLENDER' },
  { code: '011', kind: 'STORY MOTION' },
  { code: '120', kind: 'MOTION' },
  { code: '456', kind: 'REEL' },
  { code: '201', kind: 'BLENDER' },
  { code: '067', kind: 'REEL' },
];

export const EDITS = withPlaceholders(PIECES).map((edit, i) => ({ ...edit, ...SCENE_TAGS[i] }));

export const OUTRO = {
  title: 'END OF CUT',
  line: 'Thanks for watching, player.',
  contact: 'Zahraghorbanian204@gmail.com',
};
