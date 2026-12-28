import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadBlenderLightmaps } from './lightmaps.js';
import { applyRenderProjection, loadRenderTexture } from './projection.js';

// REALTIME: the room is lit live (the plain GLB with three.js lights), not with the Cycles bake.
// No projection, no lightmaps, so none of the render-angle smearing can happen.
export const REALTIME = true;
export const MODEL_URL = REALTIME ? '/models/dormitory-realtime.glb' : '/models/dormitory-lightmapped.glb';

export const MODEL_INSPECTION = {
  sceneName: 'SGD_Dormitory',
  nodeCount: 83,
  meshCount: 65,
  cameraCount: 0,
  bounds: { width: 10, depth: 8.8, height: 5.5 },
  television: {
    bodyNode: 'SGD_Media_TelevisionBezel',
    screenNode: 'SGD_Media_TelevisionScreen',
    screenDimensions: { width: 4.48, height: 2.52, thickness: 0.016 },
    screenCenter: { x: -1.02, y: 2.4, z: -4.076 },
    viewingDirection: { x: 0, y: 0, z: 1 },
  },
};

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    // Transparent, like the Cycles render (film transparent): the room sits
    // directly on the page instead of inside a box.
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = false;
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

export function createScene() {
  return new THREE.Scene();
}

export async function loadDormitory(scene, renderer, onProgress) {
  const loader = new GLTFLoader();
  // The Cycles render is only needed for the projection path; real-time mode skips the download.
  const renderTexturePromise = REALTIME ? null : loadRenderTexture(renderer);
  if (renderTexturePromise) renderTexturePromise.catch(() => {});
  const gltf = await loader.loadAsync(MODEL_URL, (event) => {
    if (event.total > 0) onProgress?.(0.35 * event.loaded / event.total, 'Loading dormitory model…');
  });
  const environment = gltf.scene;
  environment.name = MODEL_INSPECTION.sceneName;
  environment.updateMatrixWorld(true);

  let projection;
  if (REALTIME) {
    // Stub with the uniforms the viewer reads; nothing is projected.
    projection = { uniforms: { uRenderStrength: { value: 0 }, uViewDeviation: { value: 0 } } };
    addRealtimeLights(scene);
  } else {
    await loadBlenderLightmaps(environment, (progress, message) => {
      onProgress?.(0.35 + progress * 0.65, message);
    });
    projection = applyRenderProjection(renderer, environment, await renderTexturePromise);
  }

  const screen = environment.getObjectByName(MODEL_INSPECTION.television.screenNode);
  const bezel = environment.getObjectByName(MODEL_INSPECTION.television.bodyNode);
  if (!screen || !bezel) {
    console.warn('TV hierarchy lookup did not find both expected GLB nodes.', { screen, bezel });
  }

  scene.add(environment);
  return { gltf, environment, screen, bezel, projection };
}

// Pink wall-light glow like the reference: small pink point lights up under the ceiling
// strips, falling off fast, so each wall gets a pool of pink instead of one flat wash.
// A very low ambient keeps the corners dark. A faint teal fill keeps the far side readable.
function addRealtimeLights(scene) {
  const ambient = new THREE.HemisphereLight('#2e1f2e', '#0a0a10', 0.35);
  const teal = new THREE.DirectionalLight('#2fb7a6', 0.4);
  teal.position.set(7, 5, -3);
  scene.add(ambient, teal);

  // Stronger teal on the right-hand side of the room.
  const right = new THREE.PointLight('#2fb7a6', 7, 11, 2);
  right.position.set(3.6, 2.6, 2.4);
  scene.add(right);

  const strips = [
    [-2.6, 3.0, -3.4],
    [0.6, 3.0, -3.4],
    [-3.4, 3.0, -0.4],
    [-3.4, 3.0, 2.2],
  ];
  for (const [x, y, z] of strips) {
    const pink = new THREE.PointLight('#ff2d7a', 6, 10, 2);
    pink.position.set(x, y, z);
    scene.add(pink);
  }
}
