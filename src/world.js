import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// THE FACILITY — BLOCK D
//
// The approved dormitory is one module in a grid of identical, sealed
// dormitory modules standing on the polished floor of a vast concrete hall.
// Ours is the one whose roof has been lifted away for observation. The hall is
// too big to see its walls: colossal columns and a glazed pastel stair core
// rise into a dark ceiling void, lamps far overhead drop shafts of light
// through a thin haze, and everything recedes into atmosphere.
//
// This scene is drawn around the dormitory, never over it: the dormitory keeps
// its projected Cycles render (see projection.js) and is drawn in its own pass.
// Only these surroundings receive the world's lights, fog and vignette.
//
// Realism notes: nothing here has a perfectly sharp edge (every box is
// bevelled so its edges catch light), surfaces darken where they meet the
// floor, walls carry vertical weathering, tile and concrete have relief, and
// materials are physically based: lacquer, satin, cotton, steel, glass.

const GROUND_Y = -0.32;
const MODULE = { width: 10, depth: 8.8, wallHeight: 4.5, plinth: 0.32 };

// Palette sampled from the render so the sister modules read as the same build.
const COLORS = {
  void: new THREE.Color('#080b0e'),
  hazeLow: new THREE.Color('#131a1c'),
  hazeHigh: new THREE.Color('#06080a'),
  ceramic: new THREE.Color('#d9d1c8'),
  teal: new THREE.Color('#2f7d77'),
  plinth: new THREE.Color('#1d2027'),
  steel: new THREE.Color('#2a2d32'),
  concrete: new THREE.Color('#9a9792'),
  lamp: new THREE.Color('#ff3b8d'),
  neonTeal: new THREE.Color('#22d0b4'),
  coolLamp: new THREE.Color('#ff2a82'),
  fill: new THREE.Color('#1f8c84'),
  pastel: ['#d9909f', '#8fc9b4', '#e3cf8c', '#b4a3cf'].map((c) => new THREE.Color(c)),
  tracksuit: new THREE.Color('#2f7a61'),
};

export const WORLD_VOID_CSS = '#080b0e';

function loadTexture(loader, url, { srgb = true, repeat = null } = {}) {
  const texture = loader.load(url);
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 8;
  if (repeat) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
  }
  return texture;
}

// --- Atmosphere -------------------------------------------------------------
// Depth haze plus a height term: the hall darkens upwards into its ceiling
// void, so tall structures dissolve instead of ending.
function createAtmosphere() {
  return {
    uHazeNear: { value: 50 },
    uHazeFar: { value: 98 },
    uHazeHeightStart: { value: 5 },
    uHazeHeightEnd: { value: 24 },
    uHazeLow: { value: COLORS.hazeLow.clone() },
    uHazeHigh: { value: COLORS.hazeHigh.clone() },
    uGrime: { value: null },
  };
}

// Every hall material goes through here. Options:
//  contactAO  — darken towards the floor (objects sit in their own occlusion)
//  weathering — faint vertical streaks of grime down the surface
function withAtmosphere(material, atmosphere, { contactAO = true, weathering = false } = {}) {
  material.fog = false;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, atmosphere);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHazeWorld;\nvarying float vHazeDepth;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vHazeWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vHazeDepth = -mvPosition.z;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vHazeWorld;
        varying float vHazeDepth;
        uniform float uHazeNear, uHazeFar, uHazeHeightStart, uHazeHeightEnd;
        uniform vec3 uHazeLow, uHazeHigh;
        uniform sampler2D uGrime;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${contactAO ? `diffuseColor.rgb *= mix(0.52, 1.0, smoothstep(0.0, 0.85, vHazeWorld.y - (${GROUND_Y.toFixed(2)})));` : ''}
        ${weathering ? `{
          float streak = texture2D(uGrime, vec2((vHazeWorld.x + vHazeWorld.z) * 0.55, vHazeWorld.y * 0.045)).r;
          float patchy = texture2D(uGrime, vec2(vHazeWorld.x - vHazeWorld.z, vHazeWorld.y) * 0.21).r;
          diffuseColor.rgb *= 0.84 + 0.2 * streak + 0.08 * (patchy - 0.5);
        }` : ''}`)
      .replace('#include <tonemapping_fragment>', `
        {
          float hDepth = smoothstep(uHazeNear, uHazeFar, vHazeDepth);
          float hHeight = smoothstep(uHazeHeightStart, uHazeHeightEnd, vHazeWorld.y);
          vec3 hazeColor = mix(uHazeLow, uHazeHigh, hHeight);
          float haze = clamp(max(hDepth * 0.85, hHeight * 0.96), 0.0, 1.0);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor, haze);
        }
        #include <tonemapping_fragment>`);
  };
  material.customProgramCacheKey = () => `facility-v2-${contactAO ? 'ao' : ''}-${weathering ? 'wx' : ''}`;
  return material;
}

// --- Builders ---------------------------------------------------------------
const geometryCache = new Map();

// Bevelled box. `radius` 0 gives a true box (used only where edges are hidden).
function roundedGeometry(w, h, d, radius, segments) {
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${radius.toFixed(3)}|${segments}`;
  if (!geometryCache.has(key)) {
    geometryCache.set(key, radius > 0
      ? new RoundedBoxGeometry(w, h, d, segments, radius)
      : new THREE.BoxGeometry(w, h, d));
  }
  return geometryCache.get(key);
}

// Bevels narrower than ~2.5 cm are under two pixels at the rest view and
// shimmer as the camera moves, so they are dropped (a crisp edge reads better).
const MIN_BEVEL = 0.025;
function bevel(radius, w, h, d) {
  const r = radius ?? Math.min(0.04, Math.min(w, h, d) * 0.3);
  return r < MIN_BEVEL ? 0 : r;
}

function box(w, h, d, material, x, y, z, { cast = true, receive = true, radius, segments = 1 } = {}) {
  const r = bevel(radius, w, h, d);
  const mesh = new THREE.Mesh(roundedGeometry(w, h, d, r, segments), material);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

// Bevelled box with UVs in world metres, so tiled textures keep a true size.
// Faces come in BoxGeometry order: +x, -x, +y, -y, +z, -z.
function worldBox(w, h, d, material, x, y, z, uvMetres = 1, options = {}) {
  const r = bevel(options.radius, w, h, d);
  const geometry = (r > 0 ? new RoundedBoxGeometry(w, h, d, options.segments ?? 1, r) : new THREE.BoxGeometry(w, h, d));
  const uv = geometry.attributes.uv;
  const perFace = uv.count / 6;
  const scales = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i++) {
    const [su, sv] = scales[Math.floor(i / perFace)];
    uv.setXY(i, uv.getX(i) * su / uvMetres, uv.getY(i) * sv / uvMetres);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = options.cast ?? true;
  mesh.receiveShadow = options.receive ?? true;
  return mesh;
}

// Straight tube between two points (rails, conduit, cart frames).
function tube(a, b, radius, material, { cast = true } = {}) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const length = from.distanceTo(to);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 12, 1), material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  return mesh;
}

function softShadowTexture() {
  // Blurred rounded rectangle: the soft contact darkening under heavy objects.
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  context.filter = 'blur(22px)';
  context.fillStyle = '#000';
  context.fillRect(48, 48, size - 96, size - 96);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

function contactShadow(texture, width, depth, x, z, opacity = 0.65, spread = 1.5) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width + spread * 2, depth + spread * 2),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      alphaMap: texture,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, GROUND_Y + 0.004, z);
  mesh.renderOrder = 1;
  return mesh;
}

// --- The hall ---------------------------------------------------------------
export async function createWorld(renderer) {
  const scene = new THREE.Scene();
  const hazeScene = new THREE.Scene();
  const atmosphere = createAtmosphere();
  const loader = new THREE.TextureLoader();
  const shadowTexture = softShadowTexture();
  const lamps = [];
  const hazeMaterials = [];

  const tex = {
    floor: loadTexture(loader, '/world/floor-albedo.webp', { repeat: [40, 40] }),
    floorRough: loadTexture(loader, '/world/floor-roughness.webp', { srgb: false, repeat: [40, 40] }),
    grime: loadTexture(loader, '/world/grime.webp', { srgb: false }),
    markings: loadTexture(loader, '/world/floor-markings.webp'),
    tile: loadTexture(loader, '/world/tile-albedo.webp'),
    tileNormal: loadTexture(loader, '/world/tile-normal.webp', { srgb: false }),
    column: loadTexture(loader, '/world/column-albedo.webp'),
    columnNormal: loadTexture(loader, '/world/column-normal.webp', { srgb: false }),
    roof: loadTexture(loader, '/world/roof-albedo.webp'),
    wood: loadTexture(loader, '/world/wood-albedo.webp'),
    hazard: loadTexture(loader, '/world/hazard-albedo.webp'),
    fabric: loadTexture(loader, '/world/fabric-albedo.webp'),
  };
  for (const key of ['tile', 'tileNormal', 'column', 'columnNormal', 'roof', 'grime', 'wood', 'hazard', 'fabric']) {
    tex[key].wrapS = tex[key].wrapT = THREE.RepeatWrapping;
  }
  atmosphere.uGrime.value = tex.grime;

  // Materials. All of them carry the hall's atmosphere.
  const M = {};
  const standard = (params, options) => withAtmosphere(new THREE.MeshStandardMaterial(params), atmosphere, options);
  const physical = (params, options) => withAtmosphere(new THREE.MeshPhysicalMaterial(params), atmosphere, options);

  M.floor = physical({ map: tex.floor, color: '#2b3436', roughnessMap: tex.floorRough, roughness: 0.3, metalness: 0, envMapIntensity: 0.9, clearcoat: 0.9, clearcoatRoughness: 0.09 }, { contactAO: false });
  // Large-scale variation so the slabs never visibly repeat.
  const baseFloorCompile = M.floor.onBeforeCompile;
  M.floor.onBeforeCompile = (shader) => {
    baseFloorCompile(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float grimeA = texture2D(uGrime, vHazeWorld.xz / 37.0).r;
        float grimeB = texture2D(uGrime, vHazeWorld.xz / 9.0 + 0.37).r;
        diffuseColor.rgb *= 0.78 + 0.32 * grimeA + 0.12 * (grimeB - 0.5);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + 0.2 * (texture2D(uGrime, vHazeWorld.xz / 23.0).r - 0.5), 0.1, 1.0);`);
  };
  M.floor.customProgramCacheKey = () => 'facility-floor-v2';
  M.markings = withAtmosphere(new THREE.MeshStandardMaterial({
    map: tex.markings, transparent: true, roughness: 0.55, metalness: 0, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }), atmosphere, { contactAO: false });

  M.ceramic = standard({ map: tex.tile, normalMap: tex.tileNormal, normalScale: new THREE.Vector2(0.7, 0.7), color: new THREE.Color('#7d7872'), roughness: 0.36, envMapIntensity: 0.7 }, { weathering: true });
  M.teal = standard({ color: COLORS.teal, roughness: 0.42, envMapIntensity: 0.6 }, { weathering: true });
  M.plinth = standard({ color: COLORS.plinth, roughness: 0.6 });
  M.roof = standard({ map: tex.roof, color: '#cfd2d4', roughness: 0.8 }, { weathering: true });
  M.steel = standard({ color: COLORS.steel, roughness: 0.38, metalness: 0.75 });
  M.galvanised = standard({ color: '#8c9196', roughness: 0.42, metalness: 0.85 });
  M.concrete = standard({ map: tex.column, normalMap: tex.columnNormal, normalScale: new THREE.Vector2(0.9, 0.9), color: COLORS.concrete, roughness: 0.9 }, { weathering: true });
  M.hazard = standard({ map: tex.hazard, roughness: 0.55 }, { weathering: true });
  M.ductwork = standard({ color: '#6a6f74', roughness: 0.35, metalness: 0.8 });
  M.grilleDark = standard({ color: '#121315', roughness: 0.7 });
  M.door = standard({ color: '#2a6e68', roughness: 0.4, envMapIntensity: 0.7 });
  M.signal = standard({ color: '#7d2427', roughness: 0.45 });
  M.white = standard({ color: '#e9e6df', roughness: 0.45 });
  M.wood = standard({ map: tex.wood, color: '#cbb89d', roughness: 0.88 });
  // Black lacquer with a clear coat: the coffins read as polished, not as plastic boxes.
  M.lacquer = physical({ color: '#050506', roughness: 0.55, specularIntensity: 0.25, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.45 });
  // Satin ribbon: soft sheen along the weave.
  M.satin = physical({ color: '#d4508a', roughness: 0.38, sheen: 1, sheenColor: new THREE.Color('#ff9fc6'), sheenRoughness: 0.32, envMapIntensity: 0.8 });
  M.cotton = physical({ map: tex.fabric, color: COLORS.tracksuit, roughness: 0.92, sheen: 0.7, sheenColor: new THREE.Color('#7fd0ac'), sheenRoughness: 0.6 });
  M.piping = standard({ color: '#e8e6e0', roughness: 0.8 });
  M.rubber = standard({ color: '#151515', roughness: 0.75 });
  M.glass = physical({
    color: '#c4d8da', metalness: 0, roughness: 0.04, transparent: true, opacity: 0.2,
    envMapIntensity: 2.4, specularIntensity: 1, side: THREE.DoubleSide, depthWrite: false,
  }, { contactAO: false });
  M.pastel = COLORS.pastel.map((color) => standard({ color, roughness: 0.55, envMapIntensity: 0.45 }, { weathering: true }));
  M.pastelDeep = COLORS.pastel.map((color) => standard({ color: color.clone().multiplyScalar(0.82), roughness: 0.62 }));

  // Floor: one continuous polished slab field, lost in haze at the edges.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), M.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = GROUND_Y;
  floor.receiveShadow = true;
  scene.add(floor);

  const markings = new THREE.Mesh(new THREE.PlaneGeometry(48, 48), M.markings);
  markings.rotation.x = -Math.PI / 2;
  markings.position.y = GROUND_Y + 0.003;
  markings.receiveShadow = true;
  markings.renderOrder = 1;
  scene.add(markings);

  // Our dormitory's own plinth sits on the floor; ground it with contact shade.
  scene.add(contactShadow(shadowTexture, MODULE.width, MODULE.depth, 0, 0, 0.75, 1.1));

  // --- Sister modules: the same build, sealed, roofed and numbered ----------
  const numberTextures = {};
  function numberDecal(label) {
    numberTextures[label] ??= loadTexture(loader, `/world/number-${label}.webp`);
    return withAtmosphere(new THREE.MeshStandardMaterial({
      map: numberTextures[label], transparent: true, roughness: 0.6, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }), atmosphere, { weathering: true });
  }

  // Services on an exterior wall: conduit under the crown dropping into an
  // electrical panel, a louvred vent, pipe clamps. `axis` is the wall's
  // outward normal ('x' or 'z'); `along` runs the conduit along the wall.
  function wallServices(group, plane, axis, from, to, { panelAt, ventAt }) {
    const out = (offset) => plane + offset;
    const point = (along, y, offset) => (axis === 'x' ? [out(offset), y, along] : [along, y, out(offset)]);
    group.add(tube(point(from, 3.56, 0.07), point(to, 3.56, 0.07), 0.035, M.galvanised));
    group.add(tube(point(from, 3.44, 0.07), point(to, 3.44, 0.07), 0.022, M.galvanised));
    for (let s = from + 0.6; s < to; s += 1.2) {
      const [cx, cy, cz] = point(s, 3.5, 0.05);
      group.add(axis === 'x' ? box(0.06, 0.2, 0.05, M.steel, cx, cy - 0.1, cz) : box(0.05, 0.2, 0.06, M.steel, cx, cy - 0.1, cz));
    }
    // Drop into the panel
    group.add(tube(point(panelAt, 3.56, 0.07), point(panelAt, 1.75, 0.07), 0.035, M.galvanised));
    const [px, , pz] = point(panelAt, 0, 0.09);
    const panel = axis === 'x' ? box(0.16, 0.8, 0.6, M.ductwork, px, 1.0, pz, { radius: 0.025, segments: 2 }) : box(0.6, 0.8, 0.16, M.ductwork, px, 1.0, pz, { radius: 0.025, segments: 2 });
    group.add(panel);
    const [lx, , lz] = point(panelAt, 0, 0.18);
    group.add(axis === 'x' ? box(0.03, 0.1, 0.12, M.signal, lx, 1.62, lz) : box(0.12, 0.1, 0.03, M.signal, lx, 1.62, lz));
    // Louvred vent near the top
    const [vx, , vz] = point(ventAt, 0, 0.04);
    group.add(axis === 'x' ? box(0.08, 0.62, 1.02, M.ductwork, vx, 2.55, vz) : box(1.02, 0.62, 0.08, M.ductwork, vx, 2.55, vz));
    const [gx, , gz] = point(ventAt, 0, 0.075);
    group.add(axis === 'x' ? box(0.02, 0.5, 0.9, M.grilleDark, gx, 2.61, gz, { radius: 0 }) : box(0.9, 0.5, 0.02, M.grilleDark, gx, 2.61, gz, { radius: 0 }));
    for (let i = 0; i < 6; i++) {
      const slat = axis === 'x' ? box(0.06, 0.035, 0.92, M.ductwork, gx + 0.02, 2.64 + i * 0.08, gz) : box(0.92, 0.035, 0.06, M.ductwork, gx, 2.64 + i * 0.08, gz + 0.02);
      slat.rotation[axis === 'x' ? 'z' : 'x'] = axis === 'x' ? -0.5 : 0.5;
      group.add(slat);
    }
  }

  function roofPlant(group, cx, cz, h) {
    // Condensing unit with a fan grille
    group.add(box(2.2, 0.85, 1.4, M.ductwork, cx - 2.2, h + 0.08, cz - 1.6, { radius: 0.04, segments: 2 }));
    const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.04, 32), M.grilleDark);
    fan.position.set(cx - 2.2, h + 0.95, cz - 1.6);
    group.add(fan);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.025, 8, 40), M.galvanised);
    rim.rotation.x = Math.PI / 2;
    rim.position.copy(fan.position).y += 0.03;
    group.add(rim);
    // Exhaust cowl and ducting along the roof
    group.add(box(1.0, 0.55, 1.0, M.ductwork, cx + 2.6, h + 0.08, cz + 1.8, { radius: 0.04, segments: 2 }));
    group.add(box(0.7, 0.18, 0.7, M.ductwork, cx + 2.6, h + 0.63, cz + 1.8, { radius: 0.03, segments: 2 }));
    group.add(tube([cx - 3.4, h + 0.34, cz - 3.4], [cx + 3.6, h + 0.34, cz - 3.4], 0.16, M.ductwork));
    // Cable tray on short legs
    group.add(box(6.2, 0.06, 0.32, M.galvanised, cx + 0.4, h + 0.28, cz + 0.4));
    for (let s = -2.6; s <= 3.4; s += 1.5) group.add(box(0.04, 0.24, 0.3, M.steel, cx + s, h + 0.05, cz + 0.4));
  }

  function sealedModule(cx, cz, label, { services = false } = {}) {
    const group = new THREE.Group();
    const { width: w, depth: d, wallHeight: h, plinth: p } = MODULE;
    group.add(box(w, p, d, M.plinth, cx, GROUND_Y, cz, { radius: 0.02 }));
    group.add(worldBox(w - 0.02, 3.78, d - 0.02, M.ceramic, cx, 0, cz, 2.4, { radius: 0.025 }));
    // Folded teal crown and skirting, as on Dormitory 01.
    group.add(box(w + 0.06, h - 3.78, d + 0.06, M.teal, cx, 3.78, cz, { radius: 0.035, segments: 2 }));
    group.add(box(w + 0.03, 0.2, d + 0.03, M.teal, cx, 0, cz, { cast: false, radius: 0.02 }));
    // Roof membrane inside a slim upstand, and plant on top.
    group.add(worldBox(w - 0.3, 0.04, d - 0.3, M.roof, cx, h, cz, 4, { cast: false, radius: 0.01 }));
    for (const [bw, bd, bx, bz] of [[w, 0.1, 0, d / 2 - 0.05], [w, 0.1, 0, -d / 2 + 0.05], [0.1, d, w / 2 - 0.05, 0], [0.1, d, -w / 2 + 0.05, 0]]) {
      group.add(box(bw, 0.14, bd, M.steel, cx + bx, h, cz + bz, { radius: 0.02 }));
    }
    roofPlant(group, cx, cz, h);
    // Door in its frame, with a handle and a sign, on the north face.
    const dz = cz - d / 2;
    group.add(box(1.34, 2.66, 0.1, M.steel, cx + 3.2, 0, dz - 0.03, { radius: 0.02 }));
    group.add(box(1.14, 2.52, 0.08, M.door, cx + 3.2, 0.02, dz - 0.07, { radius: 0.015 }));
    group.add(box(0.04, 0.04, 0.24, M.galvanised, cx + 3.62, 1.05, dz - 0.14, { radius: 0.015 }));
    group.add(box(0.9, 0.26, 0.04, M.plinth, cx + 3.2, 2.85, dz - 0.04, { radius: 0.01 }));
    // Stencilled numbers on the two faces that look into the aisles.
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), numberDecal(label));
    decal.position.set(cx + w / 2 + 0.012, 2.15, cz + 0.4);
    decal.rotation.y = Math.PI / 2;
    group.add(decal);
    const decalFront = decal.clone();
    decalFront.position.set(cx - 1.2, 2.15, cz + d / 2 + 0.012);
    decalFront.rotation.y = 0;
    group.add(decalFront);
    if (services) {
      wallServices(group, cx + w / 2, 'x', cz - 4.1, cz + 4.1, { panelAt: cz - 3.3, ventAt: cz + 3.1 });
      wallServices(group, cz + d / 2, 'z', cx - 4.7, cx + 4.7, { panelAt: cx + 3.6, ventAt: cx - 3.7 });
    }
    group.add(contactShadow(shadowTexture, w, d, cx, cz, 0.7, 1.1));
    scene.add(group);
    return group;
  }

  const moduleSlots = [
    [-16, 0, '02', true], [0, 20, '03', true], [-16, 20, '04'], [-16, -20, '05'],
    [16, -20, '06'], [16, 20, '07'], [-32, 0, '08'], [-32, -20, '09'], [-32, 20, '10'],
  ];
  for (const [x, z, label, services] of moduleSlots) sealedModule(x, z, label, { services });

  // --- Columns: the structural grid of the hall -----------------------------
  function column(x, z) {
    const height = 70;
    scene.add(worldBox(3.2, height, 3.2, M.concrete, x, GROUND_Y + 0.6, z, 2.4, { radius: 0.07, segments: 2 }));
    scene.add(worldBox(4.4, 0.6, 4.4, M.concrete, x, GROUND_Y, z, 2.4, { radius: 0.05, segments: 2 }));
    // Impact guard at the foot of the column: hazard-taped steel collar.
    scene.add(worldBox(3.34, 1.1, 3.34, M.hazard, x, GROUND_Y + 0.6, z, 0.9, { radius: 0.04, segments: 2 }));
    scene.add(contactShadow(shadowTexture, 4.4, 4.4, x, z, 0.7, 1.4));
  }
  for (const [x, z] of [[-8, -12], [-32, -12], [-24, 12], [24, -36], [-8, -36], [-56, -12]]) column(x, z);

  // --- Stair core D: the glazed pastel stair tower --------------------------
  // A switchback stair inside a steel frame, closed on the hall side by a
  // full-height glass curtain wall with mullions and spandrel bands at every
  // floor. Each storey takes the next pastel. Nothing here shares a plane with
  // anything else, so no surface can flicker.
  function stairCore(cx, cz) {
    const group = new THREE.Group();
    const storey = 3.2;
    const levels = 12;
    const half = 3.5;
    const steps = 10;
    const rise = storey / 2 / steps;
    const run = 3.6 / steps;
    // Treads stay crisp boxes: a bevel this small is under a pixel at this
    // distance and only shimmers as the camera moves.
    const stepGeometry = new THREE.BoxGeometry(run + 0.02, rise, 2.8);
    const perColour = M.pastel.map(() => []);
    const height = levels * storey;
    for (let level = 0; level < levels; level++) {
      const colour = level % M.pastel.length;
      const y0 = GROUND_Y + level * storey;
      for (let i = 0; i < steps; i++) {
        // Flight A climbs east along the south half, flight B west along the north half.
        perColour[colour].push(new THREE.Matrix4().makeTranslation(cx - 1.8 + run * (i + 0.5), y0 + rise * (i + 0.5), cz + 1.78));
        perColour[colour].push(new THREE.Matrix4().makeTranslation(cx + 1.8 - run * (i + 0.5), y0 + storey / 2 + rise * (i + 0.5), cz - 1.78));
      }
      // Sloped stringers under both flights, so the treads read as solid stairs.
      const slope = Math.atan2(storey / 2, 3.6);
      const flightLength = Math.hypot(3.6, storey / 2);
      const stringerA = box(flightLength, 0.2, 2.74, M.pastelDeep[colour], 0, 0, 0, { radius: 0.02 });
      // Kept well inside the treads (8 cm below their back edges) so it never
      // surfaces through them.
      stringerA.position.set(cx, y0 + storey / 4 - 0.19, cz + 1.78);
      stringerA.rotation.z = slope;
      group.add(stringerA);
      const stringerB = box(flightLength, 0.2, 2.74, M.pastelDeep[colour], 0, 0, 0, { radius: 0.02 });
      stringerB.position.set(cx, y0 + storey * 0.75 - 0.19, cz - 1.78);
      stringerB.rotation.z = -slope;
      group.add(stringerB);
      // Landings (slab top flush with the last tread)
      group.add(box(1.68, 0.22, 6.84, M.pastelDeep[colour], cx + 2.62, y0 + storey / 2 - 0.22, cz, { radius: 0.02 }));
      group.add(box(1.68, 0.22, 6.84, M.pastelDeep[(colour + 1) % 4], cx - 2.62, y0 + storey - 0.22, cz, { radius: 0.02 }));
      // Painted back walls (north and west), one colour block per storey,
      // stopped a hair short so neighbouring storeys never share a face.
      group.add(box(6.84, storey - 0.004, 0.16, M.pastel[(colour + 2) % 4], cx, y0 + 0.002, cz - half + 0.08, { cast: false, radius: 0.01 }));
      group.add(box(0.16, storey - 0.004, 6.84, M.pastel[(colour + 3) % 4], cx - half + 0.08, y0 + 0.002, cz, { cast: false, radius: 0.01 }));
      // Spine wall between the two flights
      group.add(box(3.62, storey - 0.004, 0.14, M.white, cx, y0 + 0.002, cz, { radius: 0.01 }));
      // Handrails: tube rails on the spine (both sides) and along the glass.
      const railA = [[cx - 1.8, y0 + 0.92, cz + 0.12], [cx + 1.8, y0 + 0.92 + storey / 2, cz + 0.12]];
      const railB = [[cx + 1.8, y0 + storey / 2 + 0.92, cz - 0.12], [cx - 1.8, y0 + storey + 0.92, cz - 0.12]];
      const railOuter = [[cx - 1.8, y0 + 0.92, cz + half - 0.14], [cx + 1.8, y0 + 0.92 + storey / 2, cz + half - 0.14]];
      for (const [a, b] of [railA, railB, railOuter]) group.add(tube(a, b, 0.022, M.galvanised, { cast: false }));
      for (let i = 0; i <= 3; i++) {
        const t = i / 3;
        const x = cx - 1.8 + 3.6 * t;
        const y = y0 + storey / 2 * t;
        group.add(tube([x, y + 0.02, cz + half - 0.14], [x, y + 0.92, cz + half - 0.14], 0.016, M.galvanised, { cast: false }));
      }
    }
    perColour.forEach((matrices, colour) => {
      const instanced = new THREE.InstancedMesh(stepGeometry, M.pastel[colour], matrices.length);
      matrices.forEach((matrix, i) => instanced.setMatrixAt(i, matrix));
      instanced.castShadow = instanced.receiveShadow = true;
      group.add(instanced);
    });
    // Steel frame: corner columns.
    for (const [dx, dz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
      group.add(box(0.3, height, 0.3, M.steel, cx + dx, GROUND_Y, cz + dz, { radius: 0.02 }));
    }
    // Curtain wall on the two hall-facing sides (south and east).
    const glassOffset = half + 0.2;
    const glassSouth = new THREE.Mesh(new THREE.PlaneGeometry(2 * glassOffset, height), M.glass);
    glassSouth.position.set(cx, GROUND_Y + height / 2, cz + glassOffset);
    group.add(glassSouth);
    const glassEast = new THREE.Mesh(new THREE.PlaneGeometry(2 * glassOffset, height), M.glass);
    glassEast.position.set(cx + glassOffset, GROUND_Y + height / 2, cz);
    glassEast.rotation.y = Math.PI / 2;
    group.add(glassEast);
    glassSouth.renderOrder = glassEast.renderOrder = 2;
    // Mullions (vertical) and spandrel bands (at each floor), instanced.
    const mullion = new THREE.BoxGeometry(1, 1, 1);
    const frames = [];
    const frame = (x, y, z, sx, sy, sz) => frames.push(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz)));
    for (let k = 0; k <= 4; k++) {
      const s = -glassOffset + (2 * glassOffset) * (k / 4);
      frame(cx + s, GROUND_Y + height / 2, cz + glassOffset + 0.05, 0.09, height, 0.14);
      frame(cx + glassOffset + 0.05, GROUND_Y + height / 2, cz + s, 0.14, height, 0.09);
    }
    for (let level = 0; level <= levels; level++) {
      // Dark band hiding each slab edge behind the glass.
      const y = GROUND_Y + level * storey - (level === 0 ? -0.2 : 0.22);
      frame(cx, y, cz + glassOffset + 0.06, 2 * glassOffset + 0.1, level === 0 ? 0.4 : 0.5, 0.12);
      frame(cx + glassOffset + 0.06, y, cz, 0.12, level === 0 ? 0.4 : 0.5, 2 * glassOffset + 0.1);
    }
    const frameMesh = new THREE.InstancedMesh(mullion, M.steel, frames.length);
    frames.forEach((matrix, i) => frameMesh.setMatrixAt(i, matrix));
    frameMesh.castShadow = true;
    frameMesh.receiveShadow = true;
    group.add(frameMesh);
    // Entrance: a glazed door in the curtain wall at the foot of the stair.
    group.add(box(1.6, 2.5, 0.16, M.steel, cx - 2.55, GROUND_Y + 0.4, cz + glassOffset + 0.04, { radius: 0.02 }));
    group.add(box(1.36, 2.3, 0.04, M.door, cx - 2.55, GROUND_Y + 0.45, cz + glassOffset + 0.12, { radius: 0.01 }));
    group.add(tube([cx - 2.05, GROUND_Y + 1.0, cz + glassOffset + 0.2], [cx - 2.05, GROUND_Y + 1.8, cz + glassOffset + 0.2], 0.02, M.galvanised));
    // Concrete plinth the core stands on.
    group.add(box(7.9, 0.12, 7.9, M.plinth, cx, GROUND_Y, cz, { radius: 0.03 }));
    group.add(contactShadow(shadowTexture, 7.9, 7.9, cx, cz, 0.6, 1.2));
    scene.add(group);
  }
  stairCore(4, -15);

  // --- Story props, quiet and in light --------------------------------------
  // A timber skid for long loads.
  function skid(x, z, length = 2.4, width = 1.6) {
    const group = new THREE.Group();
    for (const dz of [-width / 2 + 0.06, 0, width / 2 - 0.06]) group.add(box(length, 0.1, 0.1, M.wood, 0, 0, dz, { radius: 0.01 }));
    const boards = 9;
    for (let i = 0; i < boards; i++) {
      const bx = -length / 2 + 0.08 + (length - 0.16) * (i / (boards - 1));
      const board = box(0.14, 0.024, width, M.wood, bx, 0.1, 0, { radius: 0.006 });
      board.rotation.y = (Math.random() - 0.5) * 0.012;
      group.add(board);
    }
    group.position.set(x, GROUND_Y, z);
    scene.add(group);
    return 0.124;
  }

  // Black lacquered coffin tied with pink satin ribbon and a bow.
  function coffin(x, y, z, rotation, { bow = true } = {}) {
    const group = new THREE.Group();
    const L = 2.0;
    const H = 0.56;
    const D = 0.68;
    group.add(box(L, H - 0.12, D, M.lacquer, 0, 0, 0, { radius: 0.03, segments: 3 }));
    group.add(box(L + 0.012, 0.115, D + 0.012, M.lacquer, 0, H - 0.115, 0, { radius: 0.035, segments: 3 }));
    // Ribbon: one band around the width, one along the length, sitting proud.
    const band = 0.075;
    const t = 0.006;
    const bx = 0.38;
    group.add(box(band, t, D + 0.024, M.satin, bx, H, 0, { radius: 0.002 }));
    for (const s of [-1, 1]) group.add(box(band, H + 0.004, t, M.satin, bx, -0.002, s * (D / 2 + 0.009), { radius: 0.002 }));
    group.add(box(L + 0.024, t, band, M.satin, 0, H, 0, { radius: 0.002 }));
    for (const s of [-1, 1]) group.add(box(t, H + 0.004, band, M.satin, s * (L / 2 + 0.009), -0.002, 0, { radius: 0.002 }));
    if (bow) {
      const top = H + t;
      const loopGeometry = new THREE.TorusGeometry(0.13, 0.034, 12, 40);
      for (const s of [-1, 1]) {
        const loop = new THREE.Mesh(loopGeometry, M.satin);
        loop.scale.set(1.3, 0.9, 0.3);
        loop.position.set(bx + s * 0.15, top + 0.1, 0);
        loop.rotation.set(0.25, s * 0.35, s * 0.5);
        loop.castShadow = true;
        group.add(loop);
        // Tails falling across the lid
        const tail = box(0.075, 0.006, 0.36, M.satin, bx + s * 0.1, top, s * 0.16, { radius: 0.002 });
        tail.rotation.y = s * 0.6;
        group.add(tail);
      }
      group.add(box(0.1, 0.075, 0.1, M.satin, bx, top, 0, { radius: 0.03, segments: 2 }));
    }
    group.position.set(x, y, z);
    group.rotation.y = rotation;
    group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(group);
  }

  // They wait in the pool of light at the aisle crossing, left of Dormitory 01.
  const pallet = [-8.1, 6.9];
  const deck = skid(pallet[0], pallet[1]);
  coffin(pallet[0], GROUND_Y + deck, pallet[1] - 0.37, 0.01, { bow: false });
  coffin(pallet[0] + 0.03, GROUND_Y + deck, pallet[1] + 0.37, -0.012, { bow: false });
  coffin(pallet[0] - 0.05, GROUND_Y + deck + 0.575, pallet[1] + 0.02, 0.035);
  scene.add(contactShadow(shadowTexture, 2.4, 1.6, pallet[0], pallet[1], 0.6, 0.5));

  // A linen cart of folded tracksuits, parked on the path from the dormitory door.
  function linenCart(cx, cz) {
    const group = new THREE.Group();
    const L = 1.5;
    const W = 0.8;
    const rails = [0.28, 0.82];
    // Casters
    for (const [dx, dz] of [[-L / 2 + 0.08, -W / 2 + 0.08], [L / 2 - 0.08, -W / 2 + 0.08], [-L / 2 + 0.08, W / 2 - 0.08], [L / 2 - 0.08, W / 2 - 0.08]]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 16), M.rubber);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(dx, 0.055, dz);
      wheel.castShadow = true;
      group.add(wheel);
      group.add(box(0.05, 0.08, 0.07, M.galvanised, dx, 0.08, dz, { radius: 0.01 }));
    }
    // Tubular frame
    const posts = [[-L / 2, -W / 2], [L / 2, -W / 2], [-L / 2, W / 2], [L / 2, W / 2]];
    for (const [px, pz] of posts) group.add(tube([px, 0.14, pz], [px, 0.86, pz], 0.016, M.galvanised));
    for (const y of rails) {
      group.add(tube([-L / 2, y, -W / 2], [L / 2, y, -W / 2], 0.014, M.galvanised));
      group.add(tube([-L / 2, y, W / 2], [L / 2, y, W / 2], 0.014, M.galvanised));
      group.add(tube([-L / 2, y, -W / 2], [-L / 2, y, W / 2], 0.014, M.galvanised));
      group.add(tube([L / 2, y, -W / 2], [L / 2, y, W / 2], 0.014, M.galvanised));
      group.add(box(L - 0.04, 0.012, W - 0.04, M.steel, 0, y - 0.012, 0, { radius: 0.004 }));
    }
    // Push handle
    group.add(tube([-L / 2 - 0.02, 0.86, -W / 2], [-L / 2 - 0.12, 1.02, -W / 2], 0.016, M.galvanised));
    group.add(tube([-L / 2 - 0.02, 0.86, W / 2], [-L / 2 - 0.12, 1.02, W / 2], 0.016, M.galvanised));
    group.add(tube([-L / 2 - 0.12, 1.02, -W / 2], [-L / 2 - 0.12, 1.02, W / 2], 0.018, M.rubber));
    // Folded garments: soft-edged, slightly uneven stacks.
    const garment = new RoundedBoxGeometry(0.4, 0.07, 0.32, 2, 0.03);
    const placements = [];
    const rand = (s) => (Math.sin(s * 91.7) * 43758.5453) % 1;
    let seed = 1;
    for (const [shelf, count] of [[rails[1], 3], [rails[0], 2]]) {
      for (let c = 0; c < count; c++) {
        for (let r = 0; r < 2; r++) {
          const stack = 3 + Math.floor(Math.abs(rand(seed++)) * 3);
          for (let k = 0; k < stack; k++) {
            const jitter = () => rand(seed++) * 0.012;
            placements.push(new THREE.Matrix4().compose(
              new THREE.Vector3(-L / 2 + 0.3 + c * 0.46 + jitter(), shelf + 0.035 + k * 0.068, -0.18 + r * 0.36 + jitter()),
              new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand(seed++) * 0.1, 0)),
              new THREE.Vector3(1, 0.92 + Math.abs(rand(seed++)) * 0.12, 1),
            ));
          }
        }
      }
    }
    const garments = new THREE.InstancedMesh(garment, M.cotton, placements.length);
    placements.forEach((matrix, i) => garments.setMatrixAt(i, matrix));
    garments.castShadow = garments.receiveShadow = true;
    group.add(garments);
    group.position.set(cx, GROUND_Y, cz);
    group.rotation.y = 0.12;
    group.traverse((o) => { if (o.isMesh && o !== garments) o.receiveShadow = true; });
    scene.add(group);
    scene.add(contactShadow(shadowTexture, L, W, cx, cz, 0.55, 0.35));
  }
  linenCart(8.2, -6.4);

  // --- Light ----------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(COLORS.fill, '#12060d', 0.16);
  scene.add(hemi);
  const rim = new THREE.DirectionalLight(COLORS.fill, 0.22);
  rim.position.set(-30, 26, -40);
  scene.add(rim);
  lamps.push({ light: hemi, base: 0.3, kind: 'ambient' });
  lamps.push({ light: rim, base: 0.28, kind: 'ambient' });

  // Lamps far overhead. Each throws a warm pool; some show their shaft in the haze.
  function lamp({ x, z, height = 26, target = [x, GROUND_Y, z], intensity, angle = 0.32, shadow = 0, shaft = true, delay = 0, color = COLORS.neonTeal, penumbra = 0.75 }) {
    const light = new THREE.SpotLight(color, intensity, 0, angle, penumbra, 2);
    light.position.set(x, height, z);
    light.target.position.set(...target);
    if (shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(shadow, shadow);
      light.shadow.bias = -0.00025;
      light.shadow.normalBias = 0.03;
      light.shadow.radius = 4;
      light.shadow.camera.near = height - 12;
      light.shadow.camera.far = height + 8;
      // Include the dormitory's shadow proxy (layer 1) in this light's shadow pass.
      light.shadow.camera.layers.enable(1);
    }
    scene.add(light, light.target);
    lamps.push({ light, base: intensity, kind: 'lamp', delay });
    if (shaft) hazeShaft(light, delay);
    return light;
  }

  // Volumetric shaft: a cone of lit haze, brightest at its core and fading out
  // well before the floor so it reads as air, not geometry.
  function hazeShaft(light, delay) {
    const from = light.position;
    const to = light.target.position;
    const length = from.distanceTo(to);
    const radius = Math.tan(light.angle) * length * 0.95;
    const geometry = new THREE.ConeGeometry(radius, length, 48, 12, true);
    geometry.translate(0, -length / 2, 0);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      uniforms: {
        uColor: { value: light.color.clone().multiplyScalar(0.22) },
        uLength: { value: length },
        uTime: { value: 0 },
        uReveal: { value: 0 },
        uHazeHeightEnd: atmosphere.uHazeHeightEnd,
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        varying vec3 vNormalView;
        varying float vAlong;
        uniform float uLength;
        void main() {
          vAlong = -position.y / uLength;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vWorld;
        varying vec3 vNormalView;
        varying float vAlong;
        uniform vec3 uColor;
        uniform float uTime;
        uniform float uReveal;
        uniform float uHazeHeightEnd;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          float facing = abs(vNormalView.z);
          float core = pow(facing, 3.2);
          float drift = 0.65 + 0.35 * noise(vec2(vWorld.x * 0.35 + vWorld.z * 0.35, vWorld.y * 0.25 - uTime * 0.05));
          // Lit air gathers near the pool on the floor and thins out upwards;
          // above ~9 m it is gone, so the beam never reads as a solid cone.
          float height = vWorld.y + 0.32;
          float lowAir = (1.0 - smoothstep(0.8, 8.0, height)) * smoothstep(0.0, 1.8, height);
          float upperBeam = 0.18 * (1.0 - smoothstep(9.0, 16.0, height));
          float a = core * drift * (lowAir + upperBeam) * uReveal;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
    });
    const cone = new THREE.Mesh(geometry, material);
    cone.position.copy(from);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), from.clone().sub(to).normalize());
    hazeScene.add(cone);
    hazeMaterials.push({ material, delay });

    // Dust motes drifting slowly through the lit air.
    const count = 140;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const t = 0.35 + Math.random() * 0.6;
      const r = Math.sqrt(Math.random()) * radius * t * 0.8;
      const a = Math.random() * Math.PI * 2;
      positions.set([Math.cos(a) * r, -t * length, Math.sin(a) * r], i * 3);
      seeds[i] = Math.random();
    }
    const dust = new THREE.BufferGeometry();
    dust.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    dust.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
    const dustMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uReveal: { value: 0 }, uPixelRatio: { value: renderer.getPixelRatio() }, uTint: { value: light.color.clone() } },
      vertexShader: /* glsl */ `
        attribute float seed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vTwinkle;
        void main() {
          vec3 p = position;
          float t = uTime * (0.04 + seed * 0.05);
          p.x += sin(t * 6.2831 + seed * 40.0) * 0.6;
          p.z += cos(t * 5.1 + seed * 23.0) * 0.6;
          p.y += mod(seed * 9.0 - t * 2.0, 2.0) - 1.0;
          vTwinkle = 0.75 + 0.25 * sin(uTime * (0.25 + seed * 0.3) + seed * 50.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (1.2 + seed * 1.4) * uPixelRatio;
        }`,
      fragmentShader: /* glsl */ `
        varying float vTwinkle;
        uniform float uReveal;
        uniform vec3 uTint;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vTwinkle * uReveal * 0.4;
          gl_FragColor = vec4(uTint * a, 1.0);
        }`,
    });
    const motes = new THREE.Points(dust, dustMaterial);
    motes.position.copy(from);
    motes.quaternion.copy(cone.quaternion);
    motes.frustumCulled = false;
    hazeScene.add(motes);
    hazeMaterials.push({ material: dustMaterial, delay });
  }

  // Key lamp over Dormitory 01 (no visible shaft: it would sit over the room).
  lamp({ x: -1.5, z: 2.5, height: 30, target: [0, GROUND_Y, 0], intensity: 2300, angle: 0.33, penumbra: 0.9, shadow: 2048, shaft: false, delay: 0.0, color: new THREE.Color('#ffc4dc') });
  // Aisle lamps that frame it with pools of light, and the stair core.
  // Shafts only where they stand clear of the dormitory on screen.
  // No visible shaft here: lit air in front of the coffins would wash out their black.
  lamp({ x: -8.4, z: 7.3, intensity: 1100, angle: 0.12, shaft: false, delay: 0.35, color: COLORS.lamp });
  lamp({ x: -12.5, z: 5.5, intensity: 1100, angle: 0.11, delay: 0.45, color: COLORS.neonTeal });
  lamp({ x: 12.5, z: -3, intensity: 1100, angle: 0.13, delay: 0.55, color: COLORS.lamp });
  lamp({ x: 6.5, z: -9.5, intensity: 1400, angle: 0.13, delay: 0.75, color: COLORS.neonTeal });
  lamp({ x: 7.5, z: 9, intensity: 1100, angle: 0.15, shaft: false, delay: 0.65 });
  lamp({ x: -16, z: 10.5, intensity: 900, angle: 0.15, shaft: false, delay: 1.0, color: COLORS.neonTeal });
  lamp({ x: -8, z: -22, intensity: 1100, angle: 0.16, delay: 1.2, color: COLORS.neonTeal });
  lamp({ x: 0, z: 31, intensity: 700, angle: 0.18, shaft: false, delay: 1.3 });
  // A dim pool across module 03's roof, so the foreground frame has form.
  lamp({ x: 2.5, z: 15.5, intensity: 800, angle: 0.2, shaft: false, delay: 1.1 });
  // Cool wash on the stair core so its pastels hold their colour in the gloom.
  lamp({ x: 15, z: -3, height: 15, target: [4, 6, -15], intensity: 1700, angle: 0.55, penumbra: 1, shaft: false, color: COLORS.coolLamp, delay: 0.9 });
  // Practical lights inside the stair core, one warm wall lamp per landing.
  const practical = withAtmosphere(new THREE.MeshStandardMaterial({ color: '#000', emissive: COLORS.lamp, emissiveIntensity: 5 }), atmosphere);
  for (let level = 0; level < 8; level++) {
    const y = GROUND_Y + level * 3.2 + 2.4;
    scene.add(box(0.5, 0.12, 0.12, practical, 4 - 2.6, y, -15 - 3.38, { cast: false, receive: false }));
    if (level > 2) continue; // light only the lower storeys; the rest are just glowing fittings
    const glow = new THREE.PointLight(COLORS.lamp, 0, 7, 2);
    glow.position.set(4 - 2.6, y - 0.2, -15 - 3.0);
    scene.add(glow);
    lamps.push({ light: glow, base: 22, kind: 'lamp', delay: 1.0 + level * 0.15 });
  }
  // Industrial sconces on module 02's aisle wall, the same fitting as inside Dormitory 01.
  const sconceBody = M.steel;
  for (const z of [-2.2, 2.6]) {
    scene.add(box(0.2, 0.15, 0.92, sconceBody, -10.9, 3.02, z, { receive: false, radius: 0.04, segments: 2 }));
    scene.add(box(0.15, 0.04, 0.84, practical, -10.89, 2.99, z, { cast: false, receive: false, radius: 0.015 }));
    const glow = new THREE.PointLight(COLORS.lamp, 0, 6.5, 2);
    glow.position.set(-10.2, 2.8, z);
    scene.add(glow);
    lamps.push({ light: glow, base: 12, kind: 'lamp', delay: 0.5 });
  }

  // Wet-floor reflections. A true mirror would cost a second render of the
  // whole hall, so each neon source gets a soft additive smear on the floor,
  // stretched along the view direction, which is how a reflection reads here.
  function reflection(x, z, { width = 1.4, length = 5, color = COLORS.lamp, strength = 1.5, delay = 0.6 } = {}) {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: color.clone() }, uStrength: { value: strength }, uReveal: { value: 0 }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform vec3 uColor;
        uniform float uStrength, uReveal;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float across = exp(-p.x * p.x * 2.2);
          float along = smoothstep(1.0, 0.0, abs(p.y)) * (0.45 + 0.55 * smoothstep(0.9, -0.6, p.y));
          float a = across * pow(along, 2.2) * uStrength * uReveal;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = -0.81;   // long axis along the camera's ground direction
    mesh.position.set(x, GROUND_Y + 0.025, z);
    hazeScene.add(mesh);
    hazeMaterials.push({ material, delay });
  }
  // Module 02's sconces, the stair-core glass, the lamp pools.
  reflection(-8.6, -1.0, { width: 1.6, length: 8 });
  reflection(-7.8, 3.8, { width: 1.6, length: 8 });
  reflection(7.2, -11.6, { width: 5.5, length: 9, strength: 0.7, color: COLORS.coolLamp, delay: 1.0 });
  reflection(-11.2, 9.4, { width: 1.8, length: 5, color: COLORS.neonTeal, strength: 0.8, delay: 1.0 });
  reflection(8.0, -5.2, { width: 1.8, length: 5, color: COLORS.neonTeal, strength: 0.7, delay: 0.9 });
  reflection(-6.2, 9.2, { width: 1.8, length: 6, strength: 0.7, delay: 0.5 });

  // Environment reflections: a dim hall with rows of lamps overhead, so the
  // polished floor and enamel pick up soft highlights.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#06080a');
  // A softly lit ceiling with a few long strip lights: reflections in glass,
  // lacquer and polished concrete become long, soft highlights rather than a
  // grid of points.
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 120),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#150d13'), side: THREE.DoubleSide }),
  );
  ceiling.position.y = 14;
  ceiling.rotation.x = Math.PI / 2;
  envScene.add(ceiling);
  const strips = [new THREE.Color('#22d0b4'), new THREE.Color('#ff2a82'), new THREE.Color('#22d0b4')].map((c) => new THREE.MeshBasicMaterial({ color: c.multiplyScalar(2.2), side: THREE.DoubleSide }));
  for (const [k, z] of [-14, 0, 14].entries()) {
    const light = new THREE.Mesh(new THREE.PlaneGeometry(60, 1.6), strips[k]);
    light.position.set(0, 13.5, z);
    light.rotation.x = Math.PI / 2;
    envScene.add(light);
  }
  const horizon = new THREE.Mesh(
    new THREE.CylinderGeometry(40, 40, 6, 160, 1, true),
    new THREE.MeshBasicMaterial({ color: '#16282a', side: THREE.BackSide }),
  );
  envScene.add(horizon);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();

  // Shadows are static: render them once, after the dormitory proxy is added.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  // --- Reveal and vignette veil ---------------------------------------------
  // Drawn after the hall and before the dormitory: it fades the hall in from the
  // page colour and darkens the frame edges, without touching the dormitory.
  const veilScene = new THREE.Scene();
  const veilCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const veilMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uColor: { value: COLORS.void.clone() },
      uReveal: { value: 0 },
      uAspect: { value: 1 },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform vec3 uColor;
      uniform float uReveal;
      uniform float uAspect;
      void main() {
        vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
        float vignette = smoothstep(0.42, 1.05, length(p * vec2(0.78, 1.0)));
        float a = max(1.0 - uReveal, vignette * 0.72);
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  veilScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), veilMaterial));

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let revealStart = null;
  const seconds = () => performance.now() / 1000;
  const startedAt = seconds();
  const elapsed = () => seconds() - startedAt;
  const ease = (t) => 1 - Math.pow(1 - THREE.MathUtils.clamp(t, 0, 1), 3);

  function setReveal(elapsed) {
    const duration = reducedMotion ? 0.01 : 2.4;
    veilMaterial.uniforms.uReveal.value = ease(elapsed / (duration * 1.25));
    for (const entry of lamps) {
      const k = ease((elapsed - (entry.delay ?? 0) * (reducedMotion ? 0 : 1)) / duration);
      const target = entry.light ?? entry.object;
      target.intensity = entry.base * k;
    }
    for (const { material, delay } of hazeMaterials) {
      material.uniforms.uReveal.value = ease((elapsed - delay * (reducedMotion ? 0 : 1) - 0.3) / duration);
    }
  }
  setReveal(0);

  return {
    scene,
    hazeScene,
    // Called once the dormitory is loaded: its meshes cast shadows into the
    // hall (through an invisible proxy on layer 1) without being re-lit.
    addShadowCaster(object) {
      object.updateMatrixWorld(true);
      const proxy = object.clone(true);
      proxy.traverse((child) => {
        child.layers.set(1);
        if (child.isMesh) child.castShadow = true;
      });
      scene.add(proxy);
      renderer.shadowMap.needsUpdate = true;
    },
    startReveal() {
      revealStart = elapsed();
    },
    // Haze and dust drift continuously, so the hall needs a frame every tick
    // (unless motion is reduced and the reveal has finished).
    get animating() {
      if (!reducedMotion) return true;
      return revealStart === null || elapsed() - revealStart < 4.5;
    },
    update() {
      const time = elapsed();
      setReveal(revealStart === null ? 0 : time - revealStart);
      for (const { material } of hazeMaterials) material.uniforms.uTime.value = reducedMotion ? 0 : time;
    },
    resize(width, height, pixelRatio) {
      veilMaterial.uniforms.uAspect.value = width / Math.max(height, 1);
      for (const { material } of hazeMaterials) {
        if (material.uniforms.uPixelRatio) material.uniforms.uPixelRatio.value = pixelRatio;
      }
    },
    // Hall, lit haze, veil, then the dormitory (via drawRoom). The haze goes
    // in before the dormitory on purpose: no shaft or mote can ever lie over
    // the approved render, and the shared depth buffer still lets the
    // dormitory hide whatever stands behind it.
    render(camera, drawRoom) {
      renderer.autoClear = false;
      renderer.setClearColor(COLORS.void, 1);
      renderer.clear(true, true, true);
      renderer.render(scene, camera);
      renderer.render(hazeScene, camera);
      renderer.render(veilScene, veilCamera);
      drawRoom();
    },
  };
}
