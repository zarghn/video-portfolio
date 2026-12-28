import * as THREE from 'three';
import { RENDER_DIRECTION, RENDER_VIEW, createRenderCamera } from './renderView.js';
import { GLOBAL_CURVE, MATERIAL_GRADES } from './fallbackGrades.js';

// Projects the approved Cycles render back onto the GLB through the exact
// camera it was rendered from ("camera projection mapping").
//
// Every surface the render saw takes its colour straight from the render, so at
// rest the canvas shows the Cycles pixels: lighting, AO, reflections, the AgX
// Medium High Contrast grade, all of it. Because those pixels sit on the real
// geometry, any camera move gets true parallax and stays aligned.
//
// Where the render could not see a surface (behind a bunk, under a bed, faces
// turned away) the baked-lightmap shading is used instead, so moving the
// camera never shows holes. A depth map rendered once from the render camera
// decides which is which.

export async function loadRenderTexture(renderer) {
  const texture = await new THREE.TextureLoader().loadAsync(RENDER_VIEW.url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

function renderDepthMap(renderer, environment, renderCamera) {
  const target = new THREE.WebGLRenderTarget(RENDER_VIEW.width, RENDER_VIEW.height, {
    depthBuffer: true,
    depthTexture: new THREE.DepthTexture(RENDER_VIEW.width, RENDER_VIEW.height, THREE.FloatType),
  });
  target.depthTexture.minFilter = THREE.NearestFilter;
  target.depthTexture.magFilter = THREE.NearestFilter;

  const depthScene = new THREE.Scene();
  depthScene.overrideMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const parent = environment.parent;
  depthScene.add(environment);

  const previousTarget = renderer.getRenderTarget();
  const previousClearAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(target);
  renderer.setClearAlpha(0);
  renderer.clear(true, true, true);
  renderer.render(depthScene, renderCamera);
  renderer.setRenderTarget(previousTarget);
  renderer.setClearAlpha(previousClearAlpha);

  depthScene.overrideMaterial.dispose();
  if (parent) parent.add(environment);
  return target;
}

const VERTEX_DECLARATIONS = /* glsl */ `
varying vec3 vRenderWorld;
`;

const VERTEX_BODY = /* glsl */ `
vRenderWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

const FRAGMENT_DECLARATIONS = /* glsl */ `
varying vec3 vRenderWorld;
uniform sampler2D uRenderMap;
uniform sampler2D uRenderDepth;
uniform mat4 uRenderViewProjection;
uniform vec3 uRenderDirection;
uniform float uRenderDepthRange;
uniform float uRenderTexel;
uniform float uRenderStrength;
uniform float uViewDeviation;
uniform vec2 uRenderDepthTexel;
uniform vec3 uFallbackCurve0;
uniform vec3 uFallbackCurve1;
uniform vec3 uFallbackCurve2;

vec3 renderLinearToDisplay(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 renderDisplayToLinear(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

// The 8 neighbours plus the 4 pixels two steps out along the axes.
const vec2 DILATION_TAPS[12] = vec2[12](
  vec2(-1.0, -1.0), vec2(0.0, -1.0), vec2(1.0, -1.0),
  vec2(-1.0, 0.0), vec2(1.0, 0.0),
  vec2(-1.0, 1.0), vec2(0.0, 1.0), vec2(1.0, 1.0),
  vec2(2.0, 0.0), vec2(-2.0, 0.0), vec2(0.0, 2.0), vec2(0.0, -2.0)
);
`;

// Inserted after tone mapping: the render already carries Blender's view
// transform, so it must not be tone mapped a second time.
const FRAGMENT_BODY = /* glsl */ `
{
  vec4 renderClip = uRenderViewProjection * vec4(vRenderWorld, 1.0);
  vec3 renderNdc = renderClip.xyz / renderClip.w;
  vec2 renderUv = renderNdc.xy * 0.5 + 0.5;
  float fragmentDepth = renderNdc.z * 0.5 + 0.5;

  vec2 edge = step(vec2(0.0), renderUv) * step(renderUv, vec2(1.0));
  float inside = edge.x * edge.y;

  // Flat face normal, turned towards the viewer.
  vec3 faceNormal = normalize(cross(dFdx(vRenderWorld), dFdy(vRenderWorld)));
  vec3 toViewer = isOrthographic
    ? vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])
    : normalize(cameraPosition - vRenderWorld);
  faceNormal *= sign(dot(faceNormal, toViewer) + 1e-6);

  float renderFacing = dot(faceNormal, uRenderDirection);
  float viewFacing = max(dot(faceNormal, toViewer), 1e-3);

  // Slope-scaled bias: a texel of depth error grows with the grazing angle.
  float slope = sqrt(max(1.0 - renderFacing * renderFacing, 0.0)) / max(renderFacing, 0.05);
  float bias = (0.012 + uRenderTexel * 1.5 * min(slope, 8.0)) / uRenderDepthRange;
  float storedDepth = texture2D(uRenderDepth, renderUv).r;
  float visible = 1.0 - smoothstep(bias, bias * 2.5, fragmentDepth - storedDepth);

  // Anti-aliased render pixels along an occluder's edge are part occluder,
  // part background, but the depth map files them under the background. Once
  // the camera leaves the render angle they would trail behind as ghost lines,
  // so away from rest the nearest depth around the pixel decides. At rest
  // (deviation 0) the plain test keeps every render pixel.
  if (uViewDeviation > 0.0) {
    float nearest = storedDepth;
    for (int i = 0; i < 12; i++) {
      nearest = min(nearest, texture2D(uRenderDepth, renderUv + DILATION_TAPS[i] * uRenderDepthTexel).r);
    }
    // Neighbours up to two texels away on a sloped face sit deeper by up to two
    // texels of slope; allow for that so a face never hides itself.
    float edgeBias = (0.012 + uRenderTexel * 2.6 * min(slope, 8.0)) / uRenderDepthRange;
    float edgeVisible = 1.0 - smoothstep(edgeBias, edgeBias * 2.0, fragmentDepth - nearest);
    visible = min(visible, mix(1.0, edgeVisible, uViewDeviation));
  }

  // 1.0 at the render's own angle; drops only when a face is seen far more
  // squarely than the render saw it, where its pixels would smear.
  float stretch = renderFacing / viewFacing;
  float facing = smoothstep(0.12, 0.34, stretch) * step(0.0, renderFacing);

  vec4 renderColor = texture2D(uRenderMap, renderUv, -0.6);
  float coverage = smoothstep(0.55, 0.98, renderColor.a);
  float weight = inside * visible * facing * coverage * uRenderStrength;

  vec3 bake = renderLinearToDisplay(gl_FragColor.rgb);
  vec3 fallback = renderDisplayToLinear(uFallbackCurve0 + uFallbackCurve1 * bake + uFallbackCurve2 * bake * bake);
  gl_FragColor.rgb = mix(fallback, renderColor.rgb, weight);
}
`;

function fallbackCurve(materialName) {
  const grade = MATERIAL_GRADES[materialName];
  const curve = grade
    ? { c0: grade.lift, c1: grade.gain, c2: [0, 0, 0] }
    : GLOBAL_CURVE;
  return {
    uFallbackCurve0: { value: new THREE.Vector3(...curve.c0) },
    uFallbackCurve1: { value: new THREE.Vector3(...curve.c1) },
    uFallbackCurve2: { value: new THREE.Vector3(...curve.c2) },
  };
}

function patchMaterial(material, uniforms) {
  if (material.userData.renderProjection) return material;
  material.userData.renderProjection = true;
  const grade = fallbackCurve(material.name);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, grade);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_DECLARATIONS}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_DECLARATIONS}`)
      .replace('#include <tonemapping_fragment>', `#include <tonemapping_fragment>\n${FRAGMENT_BODY}`);
  };
  material.customProgramCacheKey = () => 'render-projection-v1';
  material.needsUpdate = true;
  return material;
}

export function applyRenderProjection(renderer, environment, renderTexture) {
  const renderCamera = createRenderCamera();
  environment.updateMatrixWorld(true);
  const depthTarget = renderDepthMap(renderer, environment, renderCamera);

  const viewProjection = new THREE.Matrix4()
    .multiplyMatrices(renderCamera.projectionMatrix, renderCamera.matrixWorldInverse);

  const uniforms = {
    uRenderMap: { value: renderTexture },
    uRenderDepth: { value: depthTarget.depthTexture },
    uRenderViewProjection: { value: viewProjection },
    uRenderDirection: { value: RENDER_DIRECTION.clone() },
    uRenderDepthRange: { value: renderCamera.far - renderCamera.near },
    uRenderTexel: { value: 1 / RENDER_VIEW.pixelsPerUnit },
    uRenderStrength: { value: 1 },
    // 0 at the render angle, 1 once the view has clearly moved away from it.
    uViewDeviation: { value: 0 },
    uRenderDepthTexel: { value: new THREE.Vector2(1 / RENDER_VIEW.width, 1 / RENDER_VIEW.height) },
  };

  let patched = 0;
  environment.traverse((child) => {
    if (!child.isMesh) return;
    child.material = Array.isArray(child.material)
      ? child.material.map((material) => patchMaterial(material, uniforms))
      : patchMaterial(child.material, uniforms);
    patched += 1;
  });

  console.info(`Projected the Cycles render onto ${patched} GLB meshes.`);
  return { uniforms, renderCamera, depthTarget };
}
