import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadBlenderLightmaps } from './lightmaps.js';
import { applyRenderProjection, loadRenderTexture } from './projection.js';

export const MODEL_URL = '/models/dormitory-lightmapped.glb';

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
  const renderTexturePromise = loadRenderTexture(renderer);
  renderTexturePromise.catch(() => {}); // Awaited below; avoid an early unhandled rejection.
  const gltf = await loader.loadAsync(MODEL_URL, (event) => {
    if (event.total > 0) onProgress?.(0.35 * event.loaded / event.total, 'Loading dormitory model…');
  });
  const environment = gltf.scene;
  environment.name = MODEL_INSPECTION.sceneName;
  environment.updateMatrixWorld(true);

  await loadBlenderLightmaps(environment, (progress, message) => {
    onProgress?.(0.35 + progress * 0.65, message);
  });

  const projection = applyRenderProjection(renderer, environment, await renderTexturePromise);

  const screen = environment.getObjectByName(MODEL_INSPECTION.television.screenNode);
  const bezel = environment.getObjectByName(MODEL_INSPECTION.television.bodyNode);
  if (!screen || !bezel) {
    console.warn('TV hierarchy lookup did not find both expected GLB nodes.', { screen, bezel });
  }

  scene.add(environment);
  return { gltf, environment, screen, bezel, projection };
}
