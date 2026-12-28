# Dormitory 01 — The Facility (world concept)

This is a separate working copy of the portfolio. It surrounds the approved dormitory with a full environment: *Block D* of a vast concrete facility. Your original project is untouched next to it in `squid-dormitory-portfolio`.

The dormitory opens on the approved Blender Cycles render, at the exact angle and composition it was rendered from, and that render *is* the live 3D scene. Drag to look around (the camera glides back to the approved composition when you let go), scroll or pinch to zoom towards the cursor, and click the wall display to move the camera to the screen. Click a monitor tab to switch sections, or click outside the monitor to return to the room.

## Run locally

Requires Node.js 20.19+ or 22.12+ and npm.

```bash
npm ci
npm run dev
```

Open the URL Vite prints. For a production build, run `npm run build` and then `npm run preview`.

Comparison mode: add `?bake` to the URL (for example `http://localhost:5173/?bake`) to see only the real-time lightmap layer. That is roughly what the site showed before this integration.

## How the Blender render is integrated

**Camera projection mapping.** The Cycles render (`public/renders/dormitory-render.webp`) is projected back onto the original GLB through the exact camera it was rendered from. Every surface the render saw takes its colour straight from the render's pixels, so at rest the canvas reproduces the render: its lighting, AO, shadows, reflections and the AgX Medium High Contrast grade. Because those pixels sit on the real geometry, camera moves get true parallax, and the picture and the interactive meshes can't drift apart.

- **The render's camera.** The image was rendered from the orthographic viewport in `SquidGame_Dormitory.blend`, not from `SGD_Camera_Isometric` (whose framing differs). Its direction is the viewport's stored rotation, refined by fitting the GLB silhouette to the render's alpha channel (IoU 0.9995, interior edges within a pixel). The constants are in `src/renderView.js`.
- **Visibility.** A depth map is rendered once from that camera. Surfaces the render could not see (behind a bunk, under a bed, faces turned away) use the baked-lightmap shading instead, colour-graded per material to match the render (`src/fallbackGrades.js`). These areas only appear once the camera moves away from rest.
- **Seamless start.** The render itself is shown first at the identical size and position, then the live scene takes over underneath it. They are the same pixels, so nothing jumps. The page and canvas are transparent around the room, like the render (film transparent), so the room sits on the page with no box or border.
- **Interaction.** The real GLB meshes stay intact, with their names and hierarchy. The room-view click target is the actual television (`SGD_Media_TelevisionScreen`, `SGD_Media_TelevisionBezel` and the `SGD_Media_Screen*` parts), tested against the whole room so a bunk in front of the TV blocks the click.

## The world around the dormitory

Dormitory 01 is one module in a grid of identical, sealed dormitory modules on the polished floor of a hall too large to see its walls. Ours is the one whose roof has been lifted away for observation.

- **Sister modules** use the dormitory's own build and palette: ceramic tile, the folded teal crown, dark plinth. Each is sealed, roofed and stencilled with its number. Module 02 has the same industrial sconces as the dormitory's interior.
- **Monumental scale** comes from what you can't see: colossal columns and the pastel **Stair Core D** rise into a dark ceiling void, and the hall recedes into haze.
- **Light** comes from practical sources only: lamps far overhead drop warm pools through thin haze, sconces glow on module walls, wall lamps light the stair landings, and a cool wash keeps the pastels legible. The dormitory casts a real shadow onto the hall floor.
- **Story props** sit quietly in the light: black lacquered coffins tied with pink satin ribbon on a timber skid at the aisle crossing, and a linen cart of folded tracksuits on the path from the dormitory door.
- **Stair Core D** is glazed on its two hall-facing sides: a full-height curtain wall with steel mullions, a dark spandrel band at every floor, and a glass door at its foot.
- **Realism.** Every object larger than a few centimetres has bevelled edges, which catch light the way real edges do. Smaller edges stay crisp, because sub-pixel bevels shimmer when the camera moves. Surfaces darken where they meet the floor. Walls carry faint vertical weathering. Tiles and concrete have relief (normal maps). Materials are physically based: clear-coated lacquer, satin, cotton, galvanised steel and glass. Module 02 carries real building services: conduit, an electrical panel and a louvred vent.
- **Reveal.** The page opens on the dormitory alone, then the facility's lamps come up around it in sequence.

The dormitory itself is not re-lit, fogged or graded. It keeps its projected Cycles render, drawn in its own pass after the world, and only the surroundings receive the world's lights, haze and vignette. The TV interaction is unchanged.

`src/world.js` builds the whole environment. Its textures (`public/world/`) were generated procedurally for this project. The floor stencils use the Anton typeface (SIL Open Font License), baked into the images.

## Project files

- `src/world.js`: the facility. Layout, materials, lamps, haze shafts, dust, the reveal and the render passes.
- `public/world/`: floor, tile, concrete and roof textures, floor markings and module number decals.

- `src/renderView.js`: the render's exact camera, and the hero layout shared by the loading still and the live camera.
- `src/projection.js`: the depth pass and the shader patch that projects the render onto the GLB materials.
- `src/fallbackGrades.js`: per-material grade for the lightmap fallback.
- `src/camera.js`: the rest camera and the drag / zoom / glide-back controller.
- `src/scene.js`: loads the GLB, its lightmaps and the render, then applies the projection.
- `src/viewer.js`: render loop (redraws only when the view changes), TV hit test, monitor view and camera move.
- `public/renders/dormitory-render.webp`: the Cycles render, losslessly re-encoded with the colours behind transparent pixels filled in, so filtering leaves no fringes. Its source, `dormitory-cycles.webp`, is kept alongside it.
- `public/models/dormitory-lightmapped.glb` and `public/lightmaps/`: the original model and per-object bakes (the fallback layer).
- `backup/world-v1/world.js`: the first version of the world, before the realism pass.
- `backup/render-integration-before-world/`: `src/`, `index.html` and README as they were before the world was added.

## Re-rendering from Blender

If the scene changes in Blender, re-render from the same orthographic view (or update the constants in `src/renderView.js`). Keep the film transparent, and replace `public/renders/dormitory-render.webp` at the same resolution (2170 × 1697). Extra views for future camera moves can be added the same way: each one needs its own camera constants and depth map.


## The monitor: CUT / SCENE landing page

The monitor is one scrolling landing page shaped like a video-editor timeline. All content is in `src/portfolio.js`; the drawing is in `src/screen.js`.

- **Intro**: full-screen looping video (`public/videos/hero.mp4`) with the CUT / SCENE logo.
- **Scroll** (wheel, drag, arrow keys, Space, Home/End) moves a playhead along a timeline with ruler, timecode, V2/V1 tracks and an audio waveform.
- **10 frames**, big and asymmetric, on two tracks. **Hover** wakes the frame (live preview, name appears); **click** plays it full screen on the monitor (sound, seek, mute, Esc to close). If `full` is a YouTube/Vimeo link, a "WATCH FULL" button appears.

Weight: the hero loads only when the monitor opens; posters load only when a frame is near the screen; one shared `<video>` serves hover and full screen and is emptied when idle.

Prepare media (preview 5–8 s silent, 720p, ≤ 1.5 MB; poster 640x360 WebP):

```bash
ffmpeg -ss 00:00:12 -t 6 -i your-edit.mp4 -vf "scale=-2:720" -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p -an -movflags +faststart public/videos/edit-01.mp4
ffmpeg -ss 00:00:15 -i your-edit.mp4 -frames:v 1 -vf "scale=640:360:force_original_aspect_ratio=increase,crop=640:360" -c:v libwebp -quality 75 public/posters/edit-01.webp
```

The files in `public/videos` and `public/posters` are generated samples (SAMPLE tag; remove `sample: true` per piece). Previews hosted on another domain need CORS headers.


## Neon look

The hall is graded teal-black with a wet floor and pink/teal neon (`src/world.js`). The dormitory interior gets a neon grade in the projection shader (`src/projection.js`): darker, cool shadows, and a pink wash from its four wall sconces. The Blender render itself is untouched; add `?plain` to the URL to see it without the grade.

## Scripts

```bash
npm run dev         # local dev server
npm run build       # production build into dist/
npm run preview     # serve the build locally
npm test            # unit tests (Vitest)
npm run e2e         # browser tests (Playwright, builds and serves the app first)
npm run lighthouse  # performance and accessibility check (Lighthouse CI)
```

Node 20.19+ or 22.12+ is required.

## Tests and CI

- `tests/` holds the Vitest unit tests for the scene data (the 13 scenes, the regular
  videos, the links and the contact details).
- `e2e/` holds the Playwright browser tests.
- `.github/workflows/ci.yml` runs the build, the unit tests, the browser tests and
  Lighthouse on every push to `main` and on every pull request.

Playwright needs its browser once on your machine: `npx playwright install chromium`.
