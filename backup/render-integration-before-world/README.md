# Dormitory 01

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

## Project files

- `src/renderView.js`: the render's exact camera, and the hero layout shared by the loading still and the live camera.
- `src/projection.js`: the depth pass and the shader patch that projects the render onto the GLB materials.
- `src/fallbackGrades.js`: per-material grade for the lightmap fallback.
- `src/camera.js`: the rest camera and the drag / zoom / glide-back controller.
- `src/scene.js`: loads the GLB, its lightmaps and the render, then applies the projection.
- `src/viewer.js`: render loop (redraws only when the view changes), TV hit test, monitor view and camera move.
- `public/renders/dormitory-render.webp`: the Cycles render, losslessly re-encoded with the colours behind transparent pixels filled in, so filtering leaves no fringes. Its source, `dormitory-cycles.webp`, is kept alongside it.
- `public/models/dormitory-lightmapped.glb` and `public/lightmaps/`: the original model and per-object bakes (the fallback layer).
- `backup/stage01-before-render-integration/`: the previous `src/`, `index.html` and README.

## Re-rendering from Blender

If the scene changes in Blender, re-render from the same orthographic view (or update the constants in `src/renderView.js`). Keep the film transparent, and replace `public/renders/dormitory-render.webp` at the same resolution (2170 × 1697). Extra views for future camera moves can be added the same way: each one needs its own camera constants and depth map.
