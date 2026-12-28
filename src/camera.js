import * as THREE from 'three';
import {
  RENDER_AZIMUTH,
  RENDER_CENTER,
  RENDER_ELEVATION,
  heroLayout,
  viewDirection,
} from './renderView.js';

// The rest pose is the exact orthographic view the Cycles render was made
// from, framed so the render fills the page at the same size as the loading
// still. Drag, pinch and scroll move away from it; released, the camera
// glides back, so the approved composition is always where the scene settles.

// Far enough back that the foreground of the hall is never clipped.
const CAMERA_DISTANCE = 60;
const MAX_YAW = THREE.MathUtils.degToRad(3.5);
const MAX_PITCH = THREE.MathUtils.degToRad(2);
const POINTER_DRIFT = THREE.MathUtils.degToRad(0.3);
const MIN_ZOOM = 1;
const MAX_ZOOM = 1.12;
const RETURN_DELAY = 1400;

export function createCamera() {
  // Same clip range as before: the monitor camera in viewer.js inherits it and
  // works close to the screen.
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 180);
  camera.position.copy(RENDER_CENTER).addScaledVector(viewDirection(RENDER_AZIMUTH, RENDER_ELEVATION), CAMERA_DISTANCE);
  camera.lookAt(RENDER_CENTER);
  return camera;
}

export function resizeCamera(camera, width, height) {
  const { unitsPerPixel } = heroLayout(width, height);
  camera.left = -width / 2 * unitsPerPixel;
  camera.right = width / 2 * unitsPerPixel;
  camera.top = height / 2 * unitsPerPixel;
  camera.bottom = -height / 2 * unitsPerPixel;
  camera.updateProjectionMatrix();
}

function damp(current, target, lambda, dt) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

// Soft limit: follows the hand near the centre and resists towards the edge.
function rubberBand(value, limit) {
  return limit * Math.tanh(value / limit);
}

export function createExplorationControls(camera, element) {
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const target = RENDER_CENTER.clone();
  const pan = new THREE.Vector2();
  const panGoal = new THREE.Vector2();
  const state = { yaw: 0, pitch: 0, zoom: 1 };
  const goal = { yaw: 0, pitch: 0, zoom: 1 };
  const drift = { x: 0, y: 0, goalX: 0, goalY: 0 };
  const pointers = new Map();
  let dragYaw = 0;
  let dragPitch = 0;
  let pinchDistance = 0;
  let lastInput = 0;
  let lastTime = performance.now();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const direction = new THREE.Vector3();

  const controls = {
    enabled: true,
    target,
    update,
    dispose,
    // True while the view is still settling or being handled.
    get isMoving() {
      return pointers.size > 0
        || Math.abs(state.yaw - goal.yaw) > 1e-5
        || Math.abs(state.pitch - goal.pitch) > 1e-5
        || Math.abs(state.zoom - goal.zoom) > 1e-5;
    },
  };

  function panLimit() {
    // How far the view may slide when zoomed in: keeps the room on screen.
    const extent = (camera.right - camera.left) * 0.5;
    return extent * (1 - 1 / goal.zoom);
  }

  function zoomAt(factor, clientX, clientY) {
    const previous = goal.zoom;
    goal.zoom = THREE.MathUtils.clamp(goal.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (goal.zoom === previous) return;
    // Keep the point under the cursor where it is.
    const bounds = element.getBoundingClientRect();
    const nx = (clientX - bounds.left) / bounds.width - 0.5;
    const ny = 0.5 - (clientY - bounds.top) / bounds.height;
    const worldX = nx * (camera.right - camera.left);
    const worldY = ny * (camera.top - camera.bottom);
    panGoal.x += worldX * (1 / previous - 1 / goal.zoom);
    panGoal.y += worldY * (1 / previous - 1 / goal.zoom);
    clampPan();
    lastInput = performance.now();
  }

  function clampPan() {
    const limit = panLimit();
    panGoal.x = THREE.MathUtils.clamp(panGoal.x, -limit, limit);
    panGoal.y = THREE.MathUtils.clamp(panGoal.y, -limit * 0.8, limit * 0.8);
  }

  function onPointerDown(event) {
    if (!controls.enabled) return;
    element.setPointerCapture?.(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
    }
    lastInput = performance.now();
    element.style.cursor = 'grabbing';
  }

  function onPointerMove(event) {
    if (event.pointerType === 'mouse' && pointers.size === 0) {
      const bounds = element.getBoundingClientRect();
      drift.goalX = ((event.clientX - bounds.left) / bounds.width - 0.5) * 2;
      drift.goalY = ((event.clientY - bounds.top) / bounds.height - 0.5) * 2;
    }
    const previous = pointers.get(event.pointerId);
    if (!previous || !controls.enabled) return;
    const current = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, current);

    if (pointers.size === 1) {
      const scale = 1 / Math.max(element.clientHeight, 1);
      dragYaw -= (current.x - previous.x) * scale * 0.9;
      dragPitch += (current.y - previous.y) * scale * 0.6;
      goal.yaw = rubberBand(dragYaw, MAX_YAW);
      goal.pitch = rubberBand(dragPitch, MAX_PITCH);
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDistance > 0) zoomAt(distance / pinchDistance, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinchDistance = distance;
    }
    lastInput = performance.now();
  }

  function onPointerUp(event) {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinchDistance = 0;
    if (pointers.size === 0) element.style.cursor = '';
    lastInput = performance.now();
  }

  function onPointerLeave() {
    drift.goalX = 0;
    drift.goalY = 0;
  }

  function onWheel(event) {
    if (!controls.enabled) return;
    event.preventDefault();
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    zoomAt(Math.exp(-delta * 0.0011), event.clientX, event.clientY);
  }

  function update() {
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    // After the hand lets go, glide back to the approved composition.
    if (pointers.size === 0 && now - lastInput > RETURN_DELAY) {
      dragYaw = damp(dragYaw, 0, 2.2, dt);
      dragPitch = damp(dragPitch, 0, 2.2, dt);
      goal.yaw = rubberBand(dragYaw, MAX_YAW);
      goal.pitch = rubberBand(dragPitch, MAX_PITCH);
    }

    const response = reducedMotion ? 30 : 5.5;
    state.yaw = damp(state.yaw, goal.yaw, response, dt);
    state.pitch = damp(state.pitch, goal.pitch, response, dt);
    state.zoom = damp(state.zoom, goal.zoom, response, dt);
    clampPan();
    pan.x = damp(pan.x, panGoal.x, response, dt);
    pan.y = damp(pan.y, panGoal.y, response, dt);

    const driftAmount = reducedMotion ? 0 : POINTER_DRIFT;
    drift.x = damp(drift.x, drift.goalX, 1.6, dt);
    drift.y = damp(drift.y, drift.goalY, 1.6, dt);

    const azimuth = RENDER_AZIMUTH + state.yaw - drift.x * driftAmount;
    const elevation = RENDER_ELEVATION + state.pitch + drift.y * driftAmount * 0.6;
    viewDirection(azimuth, elevation, direction);

    right.crossVectors(camera.up, direction).normalize();
    up.crossVectors(direction, right);
    target.copy(RENDER_CENTER).addScaledVector(right, pan.x).addScaledVector(up, pan.y);
    camera.position.copy(target).addScaledVector(direction, CAMERA_DISTANCE);
    camera.lookAt(target);
    if (camera.zoom !== state.zoom) {
      camera.zoom = state.zoom;
      camera.updateProjectionMatrix();
    }
  }

  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('pointermove', onPointerMove);
  element.addEventListener('pointerup', onPointerUp);
  element.addEventListener('pointercancel', onPointerUp);
  element.addEventListener('pointerleave', onPointerLeave);
  element.addEventListener('wheel', onWheel, { passive: false });

  function dispose() {
    element.removeEventListener('pointerdown', onPointerDown);
    element.removeEventListener('pointermove', onPointerMove);
    element.removeEventListener('pointerup', onPointerUp);
    element.removeEventListener('pointercancel', onPointerUp);
    element.removeEventListener('pointerleave', onPointerLeave);
    element.removeEventListener('wheel', onWheel);
  }

  update();
  return controls;
}
