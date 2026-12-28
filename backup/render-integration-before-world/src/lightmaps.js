import * as THREE from 'three';

const MANIFEST_URL = '/lightmaps/manifest.json';
const LIGHTMAP_CHANNEL = 1;
const LOAD_BATCH_SIZE = 8;
// Blender wrote these PNGs with an sRGB transfer curve. Three.js light maps
// feed irradiance into Lambert diffuse, whose BRDF contributes a 1 / PI term.
const BLENDER_LIGHTMAP_INTENSITY = Math.PI;

function assignLightmap(node, texture) {
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.channel = LIGHTMAP_CHANNEL;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 2;
  texture.needsUpdate = true;

  let mappedMeshes = 0;
  node.traverse((child) => {
    if (!child.isMesh || !child.geometry?.attributes?.uv1) return;

    const cloneForLightmap = (source) => {
      const material = source.clone();
      material.lightMap = texture;
      material.lightMapIntensity = BLENDER_LIGHTMAP_INTENSITY;
      material.needsUpdate = true;
      return material;
    };

    child.material = Array.isArray(child.material)
      ? child.material.map(cloneForLightmap)
      : cloneForLightmap(child.material);
    mappedMeshes += 1;
  });

  return mappedMeshes;
}

export async function loadBlenderLightmaps(environment, onProgress) {
  const response = await fetch(MANIFEST_URL);
  if (!response.ok) throw new Error(`Lightmap manifest request failed (${response.status}).`);
  const manifest = await response.json();
  const entries = Object.entries(manifest);
  const textureLoader = new THREE.TextureLoader();
  const textures = [];
  let completed = 0;
  let mapped = 0;
  const unwrapped = [];

  for (let start = 0; start < entries.length; start += LOAD_BATCH_SIZE) {
    const batch = entries.slice(start, start + LOAD_BATCH_SIZE);
    const loaded = await Promise.all(batch.map(async ([nodeName, url]) => {
      const node = environment.getObjectByName(nodeName);
      if (!node) throw new Error(`Expected GLB node "${nodeName}" was not found for its Cycles lightmap.`);

      const texture = await textureLoader.loadAsync(url);
      const meshCount = assignLightmap(node, texture);
      if (meshCount === 0) unwrapped.push(nodeName);
      textures.push(texture);
      completed += 1;
      onProgress?.(completed / entries.length, 'Restoring baked Blender lighting…');
      return meshCount;
    }));
    mapped += loaded.reduce((sum, count) => sum + count, 0);
  }

  environment.userData.lightmapTextures = textures;
  environment.userData.lightmappedMeshCount = mapped;
  if (unwrapped.length) {
    console.info('Original emissive/text nodes without a lightmap UV set:', unwrapped);
  }
  console.info(`Applied ${entries.length} Cycles lightmaps to ${mapped} GLB mesh primitives.`);
  return { textures, mappedMeshCount: mapped, skippedNodes: unwrapped };
}
