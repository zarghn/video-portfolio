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
uniform vec3 uRealKeyDir;
uniform vec3 uRealKey;
uniform vec3 uRealAmbient;
uniform float uRealStrength;
uniform vec3 uFallbackCurve1;
uniform vec3 uFallbackCurve2;
uniform float uNeon;
uniform vec3 uSconces[4];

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
  // Off the render angle, average the test over a few neighbouring depth
  // texels so the visible/hidden border is soft instead of blocky.
  if (uViewDeviation > 0.0) {
    float soft = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = (vec2(float(i & 1), float(i >> 1)) * 2.0 - 1.0) * 1.5 * uRenderDepthTexel;
      float d = texture2D(uRenderDepth, renderUv + o).r;
      soft += 1.0 - smoothstep(bias, bias * 2.5, fragmentDepth - d);
    }
    visible = mix(visible, 0.5 * visible + 0.5 * (soft * 0.25), uViewDeviation);
  }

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

  // Off the render angle, make the render/fallback choice firm: a soft 0..1 blend
  // shows both layers at once and reads as transparent ghosts.
  visible = mix(visible, smoothstep(0.3, 0.7, visible), uViewDeviation);

  // 1.0 at the render's own angle; drops only when a face is seen far more
  // squarely than the render saw it, where its pixels would smear.
  float stretch = renderFacing / viewFacing;
  float facing = smoothstep(0.12, 0.34, stretch) * step(0.0, renderFacing);

  // Keep the render sharp at every angle: a growing mip bias made the whole room go soft.
  vec4 renderColor = texture2D(uRenderMap, renderUv, -0.6);
  float coverage = smoothstep(0.55, 0.98, renderColor.a);
  float weight = inside * visible * facing * coverage * uRenderStrength;

  vec3 bake = renderLinearToDisplay(gl_FragColor.rgb);
  vec3 fallback = renderDisplayToLinear(uFallbackCurve0 + uFallbackCurve1 * bake + uFallbackCurve2 * bake * bake);
  gl_FragColor.rgb = mix(fallback, renderColor.rgb, weight);

  // Where the render cannot see a surface, the baked light is a guess and can read too dark.
  // Light the same material in real time and lift those pixels toward it (never darker).
  vec3 worldNormal = normalize(inverseTransformDirection(normal, viewMatrix));
  vec3 realLit = diffuseColor.rgb * (uRealAmbient + uRealKey * max(dot(worldNormal, normalize(uRealKeyDir)), 0.0));
  float lift = uRealStrength * (1.0 - weight);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, max(gl_FragColor.rgb, realLit), lift);

  // Neon grade: the room sits in the dim hall, lit by its four wall sconces.
  // Applied to the final colour, so the render and its fallback match.
  if (uNeon > 0.0) {
    vec3 c = gl_FragColor.rgb;
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    float lum = dot(c, LUMA);
    float teal = smoothstep(0.02, 0.14, c.g - c.r);
    // Cream out of the walls: clean white surfaces to be lit in colour.
    c = mix(mix(vec3(lum), c, 0.35), c, teal);
    lum = dot(c, LUMA);
    float shaped = pow(max(lum, 1e-4), 1.05);
    vec3 surface = c * (shaped / max(lum, 1e-4));

    float spill = 0.0;  // broad pink light from all four sconces
    float near = 0.0;   // hot core right at each fitting
    float tube = 0.0;
    for (int i = 0; i < 4; i++) {
      vec3 d = vRenderWorld - uSconces[i];
      vec3 sq = d * vec3(1.0, 1.8, 1.0);
      spill += exp(-dot(sq, sq) / 6.0);
      near += exp(-dot(sq, sq) / 1.8);
      vec3 q = abs(d) - vec3(0.4, 0.07, 0.4);
      tube += 1.0 - smoothstep(0.0, 0.06, length(max(q, 0.0)));
    }
    spill = min(spill, 1.35);
    near = min(near, 1.0);
    // Cool dim ambient plus a deep pink-crimson light: lit white goes pink,
    // unlit surfaces stay dark grey-teal.
    vec3 ambient = vec3(0.12, 0.14, 0.16);
    vec3 pink = vec3(0.62, 0.02, 0.15);
    vec3 graded = surface * (ambient * (1.0 - clamp(spill, 0.0, 1.0) * 0.85) + pink * pow(spill, 1.15));
    graded += vec3(0.3, 0.0, 0.04) * near * (0.3 + 0.7 * min(lum * 2.5, 1.0));
    // The teal trim, door and plinth stay rich teal.
    // Teal door and trim: flatten the speckle (render noise, baked-light grain).
    float tealLum = max(dot(c, LUMA), 1e-4);
    vec3 tealSmooth = c * clamp(mix(1.0, 0.16 / tealLum, 0.75), 0.4, 2.2);
    graded = mix(graded, tealSmooth * vec3(0.5, 1.0, 0.92) * 0.8, teal * 0.9);
    graded += vec3(1.2, 0.12, 0.42) * min(tube, 1.0);
    graded = mix(vec3(dot(graded, LUMA)), graded, 1.12);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, graded, uNeon);
  }
}
`;

function fallbackCurve(materialName) {
  const grade = MATERIAL_GRADES[materialName];
  const curve = grade
    ? { c0: grade.lift, c1: grade.gain, c2: [0, 0, 0] }
    : GLOBAL_CURVE;
  return {
    uFallbackCurve0: { value: new THREE.Vector3(...curve.c0) },
    uRealKeyDir: { value: new THREE.Vector3(-0.5, 0.8, 0.4).normalize() },
    uRealKey: { value: new THREE.Vector3(0.45, 0.42, 0.4) },
    uRealAmbient: { value: new THREE.Vector3(0.2, 0.2, 0.22) },
    uRealStrength: { value: 0.8 },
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
      // Baked light is noisy at high zoom; sample it a couple of mips softer.
      .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('texture2D( lightMap, vLightMapUv )', 'texture2D( lightMap, vLightMapUv, 2.2 )'))
      .replace('#include <tonemapping_fragment>', `#include <tonemapping_fragment>\n${FRAGMENT_BODY}`);
  };
  material.customProgramCacheKey = () => 'render-projection-v4-soft';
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
    uNeon: { value: new URLSearchParams(window.location.search).has('plain') ? 0 : 1 },
    uSconces: { value: [[-3.82, 3.6, -4.0], [1.92, 3.6, -4.0], [-4.6, 3.6, -1.95], [-4.6, 3.6, 2.2]].map((v) => new THREE.Vector3(...v)) },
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
