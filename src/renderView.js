import * as THREE from 'three';

// The approved Cycles render and the exact view it was rendered from.
//
// The image was rendered from the orthographic "User Orthographic" viewport of
// SquidGame_Dormitory.blend (not from SGD_Camera_Isometric, whose framing is
// different). The direction below is that viewport's stored rotation, refined
// by fitting the GLB silhouette to the render's alpha (IoU 0.9995). Interior
// edges (TV, bunks, bench) line up to within a pixel.
export const RENDER_VIEW = {
  url: '/renders/dormitory-hero.webp',
  width: 2170,
  height: 1697,
  pixelsPerUnit: 162.11788338222402,
  azimuthDeg: 46.406699206975645,
  elevationDeg: 27.193714285396965,
  // World point (Three.js axes) and the render pixel it lands on.
  pivot: new THREE.Vector3(0, 2.09, 0),
  pivotPixel: { x: 1085.1532330291425, y: 849.0280152118485 },
};

export function viewDirection(azimuth, elevation, target = new THREE.Vector3()) {
  return target.set(
    Math.cos(elevation) * Math.sin(azimuth),
    Math.sin(elevation),
    Math.cos(elevation) * Math.cos(azimuth),
  );
}

export const RENDER_AZIMUTH = THREE.MathUtils.degToRad(RENDER_VIEW.azimuthDeg);
export const RENDER_ELEVATION = THREE.MathUtils.degToRad(RENDER_VIEW.elevationDeg);
export const RENDER_DIRECTION = viewDirection(RENDER_AZIMUTH, RENDER_ELEVATION);

// World point that sits at the centre of the render image. The hero camera
// looks at it, so the page centre is the image centre.
export const RENDER_CENTER = (() => {
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), RENDER_DIRECTION).normalize();
  const up = new THREE.Vector3().crossVectors(RENDER_DIRECTION, right);
  const s = RENDER_VIEW.pixelsPerUnit;
  return RENDER_VIEW.pivot.clone()
    .addScaledVector(right, (RENDER_VIEW.width / 2 - RENDER_VIEW.pivotPixel.x) / s)
    .addScaledVector(up, -(RENDER_VIEW.height / 2 - RENDER_VIEW.pivotPixel.y) / s);
})();

const CAMERA_DISTANCE = 30;

// An orthographic camera whose frustum is exactly the render image.
export function createRenderCamera() {
  const s = RENDER_VIEW.pixelsPerUnit;
  const { x: px, y: py } = RENDER_VIEW.pivotPixel;
  const camera = new THREE.OrthographicCamera(
    -px / s,
    (RENDER_VIEW.width - px) / s,
    py / s,
    -(RENDER_VIEW.height - py) / s,
    CAMERA_DISTANCE - 16,
    CAMERA_DISTANCE + 16,
  );
  camera.position.copy(RENDER_VIEW.pivot).addScaledVector(RENDER_DIRECTION, CAMERA_DISTANCE);
  camera.lookAt(RENDER_VIEW.pivot);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return camera;
}

// Where the render sits on the page at rest, in CSS pixels. The loading still
// and the live canvas both use this, so the hand-over between them is exact.
export function heroLayout(viewportWidth, viewportHeight) {
  // The dormitory stays the centrepiece but leaves room for the hall around
  // it: about 70% of the frame height on wide screens.
  const narrow = viewportWidth < 700;
  const widthShare = narrow ? 0.94 : 0.8;
  const heightShare = narrow ? 0.62 : 0.7;
  const scale = Math.min(
    (viewportWidth * widthShare) / RENDER_VIEW.width,
    (viewportHeight * heightShare) / RENDER_VIEW.height,
  );
  const width = RENDER_VIEW.width * scale;
  const height = RENDER_VIEW.height * scale;
  return {
    scale,
    width,
    height,
    left: (viewportWidth - width) / 2,
    top: (viewportHeight - height) / 2,
    // World units per CSS pixel for the orthographic hero camera.
    unitsPerPixel: 1 / (RENDER_VIEW.pixelsPerUnit * scale),
  };
}

export function placeHeroImage(image, viewportWidth, viewportHeight) {
  const { width, height, left, top } = heroLayout(viewportWidth, viewportHeight);
  image.style.width = `${width}px`;
  image.style.height = `${height}px`;
  image.style.left = `${left}px`;
  image.style.top = `${top}px`;
}
