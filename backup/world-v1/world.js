import * as THREE from 'three';

// THE FACILITY — BLOCK D
//
// The approved dormitory is one module in a grid of identical, sealed
// dormitory modules standing on the polished floor of a vast concrete hall.
// Ours is the one whose roof has been lifted away for observation. The hall is
// too big to see its walls: colossal columns and a pastel stair core rise into
// a dark ceiling void, lamps far overhead drop shafts of light through a thin
// haze, and everything recedes into atmosphere.
//
// This scene is drawn around the dormitory, never over it: the dormitory keeps
// its projected Cycles render (see projection.js) and is drawn in its own pass.
// Only these surroundings receive the world's lights, fog and vignette.

const GROUND_Y = -0.32;
const MODULE = { width: 10, depth: 8.8, wallHeight: 4.5, plinth: 0.32 };

// Palette sampled from the render so the sister modules read as the same build.
const COLORS = {
  void: new THREE.Color('#161a1f'),
  hazeLow: new THREE.Color('#2a3138'),
  hazeHigh: new THREE.Color('#12161a'),
  ceramic: new THREE.Color('#d9d1c8'),
  teal: new THREE.Color('#2f7d77'),
  plinth: new THREE.Color('#1d2027'),
  steel: new THREE.Color('#25282d'),
  concrete: new THREE.Color('#9a9792'),
  lamp: new THREE.Color('#ffe2c2'),
  coolLamp: new THREE.Color('#dfe9f2'),
  fill: new THREE.Color('#8fa9c2'),
  pastel: ['#d9909f', '#8fc9b4', '#e3cf8c', '#b4a3cf'].map((c) => new THREE.Color(c)),
  ribbon: new THREE.Color('#d65c8c'),
  tracksuit: new THREE.Color('#2f7a61'),
};

export const WORLD_VOID_CSS = '#161a1f';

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
  };
}

function withAtmosphere(material, atmosphere) {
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
        uniform vec3 uHazeLow, uHazeHigh;`)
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
  material.customProgramCacheKey = () => 'facility-atmosphere-v1';
  return material;
}

// --- Small builders ---------------------------------------------------------
function box(w, h, d, material, x, y, z, { cast = true, receive = true } = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

// Box with UVs scaled to world metres, so tiled textures keep a true size.
function worldBox(w, h, d, material, x, y, z, uvMetres = 1, options) {
  const mesh = box(w, h, d, material, x, y, z, options);
  const uv = mesh.geometry.attributes.uv;
  const normal = mesh.geometry.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const sx = ny > 0.5 ? w : nx > 0.5 ? d : w;
    const sy = ny > 0.5 ? d : h;
    uv.setXY(i, uv.getX(i) * sx / uvMetres, uv.getY(i) * sy / uvMetres);
  }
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
    column: loadTexture(loader, '/world/column-albedo.webp'),
    roof: loadTexture(loader, '/world/roof-albedo.webp'),
  };
  for (const key of ['tile', 'column', 'roof', 'grime']) {
    tex[key].wrapS = tex[key].wrapT = THREE.RepeatWrapping;
  }

  // Materials. All of them carry the hall's atmosphere.
  const M = {};
  const standard = (params) => withAtmosphere(new THREE.MeshStandardMaterial(params), atmosphere);
  M.floor = standard({ map: tex.floor, color: '#a7adb2', roughnessMap: tex.floorRough, roughness: 0.6, metalness: 0, envMapIntensity: 0.45 });
  // Large-scale variation so the slabs never visibly repeat.
  const baseFloorCompile = M.floor.onBeforeCompile;
  M.floor.onBeforeCompile = (shader) => {
    baseFloorCompile(shader);
    shader.uniforms.uGrime = { value: tex.grime };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGrime;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float grimeA = texture2D(uGrime, vHazeWorld.xz / 37.0).r;
        float grimeB = texture2D(uGrime, vHazeWorld.xz / 9.0 + 0.37).r;
        diffuseColor.rgb *= 0.78 + 0.32 * grimeA + 0.12 * (grimeB - 0.5);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + 0.2 * (texture2D(uGrime, vHazeWorld.xz / 23.0).r - 0.5), 0.1, 1.0);`);
  };
  M.floor.customProgramCacheKey = () => 'facility-floor-v1';
  M.markings = withAtmosphere(new THREE.MeshStandardMaterial({
    map: tex.markings, transparent: true, roughness: 0.55, metalness: 0, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }), atmosphere);
  M.ceramic = standard({ map: tex.tile, color: COLORS.ceramic, roughness: 0.42, envMapIntensity: 0.6 });
  M.teal = standard({ color: COLORS.teal, roughness: 0.5, envMapIntensity: 0.5 });
  M.plinth = standard({ color: COLORS.plinth, roughness: 0.7 });
  M.roof = standard({ map: tex.roof, color: '#cfd2d4', roughness: 0.8 });
  M.steel = standard({ color: COLORS.steel, roughness: 0.45, metalness: 0.6 });
  M.concrete = standard({ map: tex.column, color: COLORS.concrete, roughness: 0.9 });
  M.ductwork = standard({ color: '#5d6266', roughness: 0.4, metalness: 0.7 });
  M.door = standard({ color: '#2a6e68', roughness: 0.45 });
  M.black = standard({ color: '#0c0d0f', roughness: 0.35, envMapIntensity: 0.8 });
  M.ribbon = standard({ color: COLORS.ribbon, roughness: 0.4 });
  M.pallet = standard({ color: '#6b5a45', roughness: 0.9 });
  M.tracksuit = standard({ color: COLORS.tracksuit, roughness: 0.85 });
  M.white = standard({ color: '#e9e6df', roughness: 0.5 });
  M.pastel = COLORS.pastel.map((color) => standard({ color, roughness: 0.62, envMapIntensity: 0.4 }));
  M.pastelDeep = COLORS.pastel.map((color) => standard({ color: color.clone().multiplyScalar(0.82), roughness: 0.7 }));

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
    }), atmosphere);
  }

  function sealedModule(cx, cz, label) {
    const group = new THREE.Group();
    const { width: w, depth: d, wallHeight: h, plinth: p } = MODULE;
    group.add(box(w, p, d, M.plinth, cx, GROUND_Y, cz));
    group.add(worldBox(w - 0.02, 3.78, d - 0.02, M.ceramic, cx, 0, cz, 2.4));
    // Folded teal crown and skirting, as on Dormitory 01.
    group.add(box(w + 0.06, h - 3.78, d + 0.06, M.teal, cx, 3.78, cz));
    group.add(box(w + 0.03, 0.2, d + 0.03, M.teal, cx, 0, cz, { cast: false }));
    // Roof: membrane, a parapet line, and plant on top.
    const roof = worldBox(w - 0.3, 0.06, d - 0.3, M.roof, cx, h, cz, 4, { cast: false });
    group.add(roof);
    group.add(box(2.2, 0.9, 1.4, M.ductwork, cx - 2.2, h + 0.06, cz - 1.6));
    group.add(box(1.2, 0.6, 1.2, M.ductwork, cx + 2.6, h + 0.06, cz + 1.8));
    group.add(box(6.5, 0.32, 0.32, M.ductwork, cx + 0.2, h + 0.2, cz - 3.4));
    // Door and number on the face towards the aisle the camera looks down.
    group.add(box(1.14, 2.5, 0.08, M.door, cx + 3.2, 0.02, cz - d / 2 - 0.04));
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), numberDecal(label));
    decal.position.set(cx + w / 2 + 0.012, 2.15, cz + 0.4);
    decal.rotation.y = Math.PI / 2;
    group.add(decal);
    const decalFront = decal.clone();
    decalFront.position.set(cx - 1.2, 2.15, cz + d / 2 + 0.012);
    decalFront.rotation.y = 0;
    group.add(decalFront);
    group.add(contactShadow(shadowTexture, w, d, cx, cz, 0.7, 1.1));
    scene.add(group);
    return group;
  }

  const moduleSlots = [
    [-16, 0, '02'], [0, 20, '03'], [-16, 20, '04'], [-16, -20, '05'],
    [16, -20, '06'], [16, 20, '07'], [-32, 0, '08'], [-32, -20, '09'], [-32, 20, '10'],
  ];
  for (const [x, z, label] of moduleSlots) sealedModule(x, z, label);

  // --- Columns: the structural grid of the hall -----------------------------
  function column(x, z) {
    const height = 70;
    const shaft = worldBox(3.2, height, 3.2, M.concrete, x, GROUND_Y + 0.6, z, 2.4);
    scene.add(shaft);
    scene.add(worldBox(4.4, 0.6, 4.4, M.concrete, x, GROUND_Y, z, 2.4));
    scene.add(contactShadow(shadowTexture, 4.4, 4.4, x, z, 0.7, 1.4));
  }
  for (const [x, z] of [[-8, -12], [-32, -12], [-24, 12], [24, -36], [-8, -36], [-56, -12]]) column(x, z);

  // --- Stair core D: the pastel stair tower ---------------------------------
  // A switchback stair in a steel frame, open towards the hall, rising out of
  // sight into the ceiling void. Each storey takes the next colour.
  function stairCore(cx, cz) {
    const group = new THREE.Group();
    const storey = 3.2;
    const levels = 12;
    const half = 3.5;
    const steps = 10;
    const rise = storey / 2 / steps;
    const run = 3.6 / steps;
    const stepGeometry = new THREE.BoxGeometry(run + 0.02, rise, 2.9);
    const perColour = M.pastel.map(() => []);
    for (let level = 0; level < levels; level++) {
      const colour = level % M.pastel.length;
      const y0 = GROUND_Y + level * storey;
      for (let i = 0; i < steps; i++) {
        // Flight A climbs east along the south half, flight B west along the north half.
        perColour[colour].push(new THREE.Matrix4().makeTranslation(cx - 1.8 + run * (i + 0.5), y0 + rise * (i + 0.5), cz + 1.75));
        perColour[colour].push(new THREE.Matrix4().makeTranslation(cx + 1.8 - run * (i + 0.5), y0 + storey / 2 + rise * (i + 0.5), cz - 1.75));
      }
      // Sloped stringers under both flights, so the treads read as solid stairs.
      const slope = Math.atan2(storey / 2, 3.6);
      const flightLength = Math.hypot(3.6, storey / 2);
      const stringerA = box(flightLength, 0.2, 2.9, M.pastelDeep[colour], 0, 0, 0);
      stringerA.position.set(cx, y0 + storey / 4 - 0.12, cz + 1.75);
      stringerA.rotation.z = slope;
      group.add(stringerA);
      const stringerB = box(flightLength, 0.2, 2.9, M.pastelDeep[colour], 0, 0, 0);
      stringerB.position.set(cx, y0 + storey * 0.75 - 0.12, cz - 1.75);
      stringerB.rotation.z = -slope;
      group.add(stringerB);
      // Landings
      group.add(box(1.7, 0.22, 7, M.pastelDeep[colour], cx + 2.65, y0 + storey / 2 - 0.22, cz));
      group.add(box(1.7, 0.22, 7, M.pastelDeep[(colour + 1) % 4], cx - 2.65, y0 + storey - 0.22, cz));
      // Painted back walls (north and west faces), one colour block per storey.
      group.add(box(7, storey, 0.18, M.pastel[(colour + 2) % 4], cx, y0, cz - half, { cast: false }));
      group.add(box(0.18, storey, 7, M.pastel[(colour + 3) % 4], cx - half, y0, cz, { cast: false }));
      // White handrails along the open flight edge and between flights.
      const railA = box(3.8, 0.05, 0.05, M.white, cx, y0 + 0.95 + storey / 4, cz + half - 0.05, { receive: false });
      railA.rotation.z = Math.atan2(storey / 2, 3.6);
      group.add(railA);
      const railMid = box(3.8, 0.05, 0.05, M.white, cx, y0 + 0.95 + storey * 0.75, cz, { receive: false });
      railMid.rotation.z = -Math.atan2(storey / 2, 3.6);
      group.add(railMid);
      group.add(box(0.05, 1.0, 7, M.white, cx + half - 0.05, y0 + storey / 2, cz, { receive: false }));
    }
    perColour.forEach((matrices, colour) => {
      const instanced = new THREE.InstancedMesh(stepGeometry, M.pastel[colour], matrices.length);
      matrices.forEach((matrix, i) => instanced.setMatrixAt(i, matrix));
      instanced.castShadow = instanced.receiveShadow = true;
      group.add(instanced);
    });
    // Steel frame
    for (const [dx, dz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
      group.add(box(0.28, levels * storey, 0.28, M.steel, cx + dx, GROUND_Y, cz + dz));
    }
    for (let level = 1; level <= levels; level++) {
      const y = GROUND_Y + level * storey - 0.3;
      group.add(box(7.2, 0.3, 0.22, M.steel, cx, y, cz + half));
      group.add(box(0.22, 0.3, 7.2, M.steel, cx + half, y, cz));
    }
    group.add(contactShadow(shadowTexture, 7, 7, cx, cz, 0.6, 1.4));
    scene.add(group);
  }
  stairCore(4, -15);

  // --- Story props, quiet and in shadow -------------------------------------
  // Black boxes tied with pink ribbon, waiting on a pallet.
  function ribbonBox(x, y, z, rotation) {
    const group = new THREE.Group();
    group.add(box(2.1, 0.62, 0.78, M.black, 0, 0, 0));
    group.add(box(2.12, 0.64, 0.08, M.ribbon, 0.35, -0.01, 0, { cast: false }));
    group.add(box(0.08, 0.64, 0.8, M.ribbon, 0.35, -0.01, 0, { cast: false }));
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.04, 8, 16), M.ribbon);
    bow.position.set(0.22, 0.66, 0);
    bow.rotation.y = 0.6;
    group.add(bow);
    const bow2 = bow.clone();
    bow2.position.x = 0.48;
    bow2.rotation.y = -0.6;
    group.add(bow2);
    group.position.set(x, y, z);
    group.rotation.y = rotation;
    group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(group);
  }
  // They wait in the pool of light at the aisle crossing, left of Dormitory 01.
  const pallet = [-8.1, 6.9];
  scene.add(box(2.6, 0.16, 2.0, M.pallet, pallet[0], GROUND_Y, pallet[1]));
  ribbonBox(pallet[0], GROUND_Y + 0.16, pallet[1] - 0.45, 0);
  ribbonBox(pallet[0], GROUND_Y + 0.16, pallet[1] + 0.45, 0);
  ribbonBox(pallet[0], GROUND_Y + 0.78, pallet[1], Math.PI / 2 + 0.06);
  scene.add(contactShadow(shadowTexture, 2.6, 2.0, pallet[0], pallet[1], 0.6, 0.6));

  // A laundry cart of folded uniforms, parked by the dormitory.
  const cart = [8.2, -6.4];
  scene.add(box(1.6, 0.06, 0.9, M.steel, cart[0], GROUND_Y + 0.3, cart[1]));
  for (const [dx, dz] of [[-0.75, -0.4], [0.75, -0.4], [-0.75, 0.4], [0.75, 0.4]]) {
    scene.add(box(0.04, 0.9, 0.04, M.steel, cart[0] + dx, GROUND_Y + 0.05, cart[1] + dz));
  }
  for (let i = 0; i < 6; i++) {
    const stack = 3 + (i % 3);
    scene.add(box(0.42, 0.07 * stack, 0.34, M.tracksuit, cart[0] - 0.55 + (i % 3) * 0.52, GROUND_Y + 0.36, cart[1] - 0.2 + Math.floor(i / 3) * 0.42));
  }
  scene.add(contactShadow(shadowTexture, 1.6, 0.9, cart[0], cart[1], 0.5, 0.4));

  // --- Light ----------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(COLORS.fill, '#111214', 0.3);
  scene.add(hemi);
  const rim = new THREE.DirectionalLight(COLORS.fill, 0.28);
  rim.position.set(-30, 26, -40);
  scene.add(rim);
  lamps.push({ light: hemi, base: 0.3, kind: 'ambient' });
  lamps.push({ light: rim, base: 0.28, kind: 'ambient' });

  // Lamps far overhead. Each throws a warm pool; some show their shaft in the haze.
  function lamp({ x, z, height = 26, target = [x, GROUND_Y, z], intensity, angle = 0.32, shadow = 0, shaft = true, delay = 0, color = COLORS.lamp, penumbra = 0.75 }) {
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
        uColor: { value: COLORS.lamp.clone().multiplyScalar(0.26) },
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
      uniforms: { uTime: { value: 0 }, uReveal: { value: 0 }, uPixelRatio: { value: renderer.getPixelRatio() } },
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
          vTwinkle = 0.45 + 0.55 * sin(uTime * (0.6 + seed) + seed * 50.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (1.2 + seed * 1.4) * uPixelRatio;
        }`,
      fragmentShader: /* glsl */ `
        varying float vTwinkle;
        uniform float uReveal;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vTwinkle * uReveal * 0.55;
          gl_FragColor = vec4(vec3(1.0, 0.9, 0.78) * a, 1.0);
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
  lamp({ x: -1.5, z: 2.5, height: 30, target: [0, GROUND_Y, 0], intensity: 2300, angle: 0.33, penumbra: 0.9, shadow: 2048, shaft: false, delay: 0.0 });
  // Aisle lamps that frame it with pools of light, and the stair core.
  // Shafts only where they stand clear of the dormitory on screen.
  lamp({ x: -8.4, z: 7.3, intensity: 1500, angle: 0.12, delay: 0.35 });
  lamp({ x: 12.5, z: -3, intensity: 1500, angle: 0.13, delay: 0.55 });
  lamp({ x: 6.5, z: -9.5, intensity: 1400, angle: 0.13, delay: 0.75 });
  lamp({ x: 7.5, z: 9, intensity: 1100, angle: 0.15, shaft: false, delay: 0.65 });
  lamp({ x: -16, z: 10.5, intensity: 900, angle: 0.15, shaft: false, delay: 1.0 });
  lamp({ x: -8, z: -22, intensity: 1100, angle: 0.16, delay: 1.2 });
  lamp({ x: 0, z: 31, intensity: 700, angle: 0.18, shaft: false, delay: 1.3 });
  // A dim pool across module 03's roof, so the foreground frame has form.
  lamp({ x: 2.5, z: 15.5, intensity: 800, angle: 0.2, shaft: false, delay: 1.1 });
  // Cool wash on the stair core so its pastels hold their colour in the gloom.
  lamp({ x: 15, z: -3, height: 15, target: [4, 6, -15], intensity: 1700, angle: 0.55, penumbra: 1, shaft: false, color: COLORS.coolLamp, delay: 0.9 });
  // Practical lights inside the stair core, one warm wall lamp per landing.
  const practical = withAtmosphere(new THREE.MeshStandardMaterial({ color: '#000', emissive: COLORS.lamp, emissiveIntensity: 3 }), atmosphere);
  for (let level = 0; level < 8; level++) {
    const y = GROUND_Y + level * 3.2 + 2.4;
    scene.add(box(0.5, 0.12, 0.12, practical, 4 - 2.6, y, -15 - 3.38, { cast: false, receive: false }));
    if (level > 2) continue; // light only the lower storeys; the rest are just glowing fittings
    const glow = new THREE.PointLight(COLORS.lamp, 0, 7, 2);
    glow.position.set(4 - 2.6, y - 0.2, -15 - 3.0);
    scene.add(glow);
    lamps.push({ light: glow, base: 10, kind: 'lamp', delay: 1.0 + level * 0.15 });
  }
  // Industrial sconces on module 02's aisle wall, the same fitting as inside Dormitory 01.
  const sconceBody = M.steel;
  for (const z of [-2.2, 2.6]) {
    scene.add(box(0.9, 0.16, 0.22, sconceBody, -10.88, 3.32, z, { receive: false }));
    scene.add(box(0.82, 0.05, 0.16, practical, -10.86, 3.29, z, { cast: false, receive: false }));
    const glow = new THREE.PointLight(COLORS.lamp, 0, 8, 2);
    glow.position.set(-10.4, 3.0, z);
    scene.add(glow);
    lamps.push({ light: glow, base: 7, kind: 'lamp', delay: 0.5 });
  }

  // Environment reflections: a dim hall with rows of lamps overhead, so the
  // polished floor and enamel pick up soft highlights.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#0b0d10');
  const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe2c2').multiplyScalar(3) });
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), panel);
      p.position.set(i * 6, 9, j * 6);
      p.rotation.x = Math.PI / 2;
      envScene.add(p);
    }
  }
  const horizon = new THREE.Mesh(
    new THREE.CylinderGeometry(40, 40, 6, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: '#232a31', side: THREE.BackSide }),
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
