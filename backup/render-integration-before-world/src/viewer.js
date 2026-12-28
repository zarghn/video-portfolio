import * as THREE from 'three';
import { createCamera, createExplorationControls, resizeCamera } from './camera.js';
import { createRenderer, createScene, loadDormitory } from './scene.js';
import { RENDER_DIRECTION } from './renderView.js';

const SCREEN_WIDTH = 1600;
const SCREEN_HEIGHT = 900;

function drawPortfolioScreen(canvas, page) {
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
  context.fillStyle = '#0c1828';
  context.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
  context.strokeStyle = 'rgba(204, 225, 233, .46)';
  context.lineWidth = 2;
  context.strokeRect(40, 40, SCREEN_WIDTH - 80, SCREEN_HEIGHT - 80);

  context.fillStyle = '#b1c6c6';
  context.font = '500 22px Arial';
  context.letterSpacing = '5px';
  context.fillText('ZAHRA QORBANY  /  CREATIVE DEVELOPER', 323, 108);
  context.letterSpacing = '0px';

  context.fillStyle = '#f1f0eb';
  context.font = '500 62px Arial';
  context.fillText(page === 'work' ? 'Selected work' : page === 'about' ? 'About Zahra' : 'Contact', 323, 197);

  const nav = [
    { name: 'WORK', x: 323, key: 'work' },
    { name: 'ABOUT', x: 453, key: 'about' },
    { name: 'CONTACT', x: 598, key: 'contact' },
  ];
  context.font = '500 23px Arial';
  nav.forEach(({ name, x, key }) => {
    const active = page === key;
    context.fillStyle = active ? '#f5f1ed' : '#b4c6c9';
    context.fillText(name, x, 262);
    if (active) {
      context.fillStyle = '#ed5b91';
      context.fillRect(x, 281, 82, 4);
    }
  });
  context.fillStyle = 'rgba(216, 228, 230, .2)';
  context.fillRect(323, 294, 954, 2);

  if (page === 'work') {
    const projects = [
      ['01  /  BRAND IDENTITY · 2020', 'Arad Holding', 'Identity, stationery and investment catalog'],
      ['02  /  BRAND IDENTITY · 2023', 'Dubai Trip', 'Logo and visual identity for a travel brand'],
      ['03  /  BRAND IDENTITY · 2022—24', 'Homa Shoes', 'Visual identity, packaging and brand guidelines'],
      ['04  /  PERSONAL BRAND · 2024', 'Honarban Studio', 'Identity direction and visual language'],
    ];
    const cardWidth = 954;
    const cardHeight = 104;
    projects.forEach((project, index) => {
      const x = 323;
      const y = 326 + index * 122;
      context.fillStyle = '#132235';
      context.fillRect(x, y, cardWidth, cardHeight);
      context.strokeStyle = 'rgba(204, 225, 233, .24)';
      context.strokeRect(x, y, cardWidth, cardHeight);
      context.fillStyle = '#b4c6c9';
      context.font = '500 17px Arial';
      context.fillText(project[0], x + 26, y + 32);
      context.fillStyle = '#f1f0eb';
      context.font = '500 30px Arial';
      context.fillText(project[1], x + 26, y + 76);
      context.fillStyle = '#d1dada';
      context.font = '20px Arial';
      context.fillText(project[2], x + 440, y + 72);
    });
  } else {
    const lines = page === 'about'
      ? ['I engineer digital experiences through code, interaction,', 'and creative technology.', '', 'FULL-STACK ENGINEERING  ·  CREATIVE TECHNOLOGY', 'COMPUTER ENGINEERING  ·  2023—PRESENT']
      : ['Project inquiries and collaborations', 'can be added here.'];
    context.fillStyle = '#f1f0eb';
    context.font = '34px Arial';
    lines.forEach((line, index) => context.fillText(line, 323, 390 + index * 64));
  }

  context.fillStyle = '#91a5a9';
  context.font = '500 17px Arial';
  context.fillText('FIELD NOTES  /  2026', 323, 844);
  context.textAlign = 'right';
  context.fillText('CLICK WORK  ·  ABOUT  ·  CONTACT', 1514, 844);
  context.textAlign = 'left';
}

export async function createViewer(canvasElement, onProgress) {
  const renderer = createRenderer(canvasElement);
  const scene = createScene();
  const camera = createCamera();
  const monitorCamera = new THREE.PerspectiveCamera(45, 1, camera.near, camera.far);
  const controls = createExplorationControls(camera, canvasElement);
  let loaded;

  try {
    loaded = await loadDormitory(scene, renderer, onProgress);
  } catch (error) {
    controls.dispose();
    renderer.dispose();
    throw error;
  }

  const projectionUniforms = loaded.projection.uniforms;
  // ?bake shows only the real-time lightmap layer, for side-by-side checks.
  if (new URLSearchParams(window.location.search).has('bake')) projectionUniforms.uRenderStrength.value = 0;
  const screen = loaded.screen;
  if (!screen.geometry.boundingBox) screen.geometry.computeBoundingBox();
  const displayCenter = screen.geometry.boundingBox.getCenter(new THREE.Vector3());
  screen.localToWorld(displayCenter);
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = SCREEN_WIDTH;
  screenCanvas.height = SCREEN_HEIGHT;
  const screenTexture = new THREE.CanvasTexture(screenCanvas);
  screenTexture.colorSpace = THREE.SRGBColorSpace;
  screenTexture.flipY = true;
  screenTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const poster = ['Caption', 'GlowAccents', 'GuardHood', 'GuardMask', 'Symbols', 'Title']
        .map(part => loaded.environment.getObjectByName('SGD_Media_Screen' + part)).filter(Boolean);

  // The real television meshes from the GLB are the click target in the room
  // view. They keep their names and hierarchy for later camera work.
  const television = [loaded.screen, loaded.bezel, ...poster].filter(Boolean);
  const televisionMeshes = new Set();
  for (const part of television) part.traverse((child) => { if (child.isMesh) televisionMeshes.add(child); });

  const display = new THREE.Mesh(
    new THREE.PlaneGeometry(4.48, 2.52),
    new THREE.MeshBasicMaterial({ map: screenTexture, side: THREE.DoubleSide, toneMapped: false }),
  );
  display.name = 'PortfolioDisplaySurface';
  display.position.set(displayCenter.x, displayCenter.y, displayCenter.z + 0.031);
  display.renderOrder = 2;
  scene.add(display);
  const monitorTarget = display.position.clone();
  const monitorNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(display.quaternion);
  // The lens stays in the aisle. Perspective keeps the bunks outside the
  // rays to the display even though they are still in front of the camera.
  const monitorDistance = 3.65;
  const monitorPosition = monitorTarget.clone().addScaledVector(monitorNormal, monitorDistance);
  function showPortfolio(visible) {
    display.visible = visible;
    for (const part of poster) part.visible = !visible;
  }
  showPortfolio(false);
  drawPortfolioScreen(screenCanvas, 'work');
  screenTexture.needsUpdate = true;

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerStart = null;
  let screenOpen = false;
  let transitioning = false;
  let focusedPage = 'work';
  let frame = 0;
  // Draw only when the picture can change: a still camera re-renders nothing.
  const lastView = new THREE.Matrix4();
  const lastProjection = new THREE.Matrix4();
  let forceRender = true;
  const viewDirection = new THREE.Vector3();
  let active = false;
  let viewProgress = 0;
  const aim = new THREE.Vector3();
  const overviewProjection = new THREE.Matrix4();
  const cameraPath = new THREE.CubicBezierCurve3();

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvasElement;
    if (!width || !height) return;
    resizeCamera(camera, width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    renderer.setSize(width, height, false);
    if (viewProgress > 0) frameMonitor(viewProgress);
    forceRender = true;
  }

  function frameMonitor(progress) {
    cameraPath.getPoint(progress, monitorCamera.position);
    aim.lerpVectors(controls.target, monitorTarget, progress);
    monitorCamera.lookAt(aim);

    const height = camera.top - camera.bottom;
    const width = camera.right - camera.left;
    const aspect = width / height;
    const targetHeight = Math.max(2.52 / 0.77, 4.48 / (aspect * 0.86));
    const viewHeight = THREE.MathUtils.lerp(height / camera.zoom, targetHeight, progress);
    const distance = monitorCamera.position.distanceTo(aim);
    monitorCamera.aspect = aspect;
    monitorCamera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(viewHeight / (2 * distance)));
    monitorCamera.updateProjectionMatrix();

    // Blend the lenses at equal framing on the aim point. This preserves the
    // Blender overview on entry and brings in perspective before the dolly
    // reaches the beds, so their apparent movement follows camera parallax.
    const perspective = THREE.MathUtils.smoothstep(progress, 0, 0.65);
    if (perspective === 1) return;
    const near = camera.near;
    const far = camera.far;
    const halfWidth = viewHeight * aspect / 2;
    const halfHeight = viewHeight / 2;
    overviewProjection.makeOrthographic(-halfWidth, halfWidth, halfHeight, -halfHeight, near, far);
    const projection = monitorCamera.projectionMatrix.elements;
    for (let i = 0; i < projection.length; i++) {
      projection[i] = THREE.MathUtils.lerp(overviewProjection.elements[i], projection[i] / distance, perspective);
    }
    monitorCamera.projectionMatrixInverse.copy(monitorCamera.projectionMatrix).invert();
  }

  function animateView(open) {
    transitioning = true;
    controls.enabled = false;
    const startedAt = performance.now();
    const duration = 3000;

    return new Promise((resolve) => {
      function move(now) {
        const progress = Math.min(1, (now - startedAt) / duration);
        const eased = progress * progress * (3 - 2 * progress);
        viewProgress = open ? eased : 1 - eased;
        if (viewProgress > 0) frameMonitor(viewProgress);
        if (progress < 1) requestAnimationFrame(move);
        else {
          transitioning = false;
          controls.enabled = !screenOpen;
          resolve();
        }
      }
      requestAnimationFrame(move);
    });
  }

  async function openScreen() {
    if (screenOpen || transitioning) return;
    screenOpen = true;
    const aisleEntry = monitorTarget.clone().addScaledVector(monitorNormal, 7);
    aisleEntry.y += 3.1;
    cameraPath.v0.copy(camera.position);
    cameraPath.v1.lerpVectors(camera.position, aisleEntry, 0.36);
    cameraPath.v1.y = Math.max(cameraPath.v1.y, aisleEntry.y);
    cameraPath.v2.copy(aisleEntry);
    cameraPath.v3.copy(monitorPosition);
    await animateView(true);
    showPortfolio(true);
    forceRender = true;
    document.querySelector('#view-mode').textContent = 'FOCUS / PORTFOLIO DISPLAY';
    document.querySelector('#interaction-hint').textContent = 'CLICK THE SCREEN TABS TO NAVIGATE · CLICK OUTSIDE TO RETURN';
  }

  function closeScreen() {
    if (!screenOpen || transitioning) return;
    screenOpen = false;
    showPortfolio(false);
    forceRender = true;
    focusedPage = 'work';
    drawPortfolioScreen(screenCanvas, focusedPage);
    screenTexture.needsUpdate = true;
    document.querySelector('#view-mode').textContent = 'LIVE ENVIRONMENT';
    document.querySelector('#interaction-hint').textContent = 'DRAG TO ORBIT · SCROLL TO ZOOM · CLICK THE DISPLAY';
    animateView(false);
  }

  function updatePointer(event) {
    const bounds = canvasElement.getBoundingClientRect();
    pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
    if (screenOpen) {
      raycaster.setFromCamera(pointer, monitorCamera);
      return raycaster.intersectObject(display, true)[0];
    }
    raycaster.setFromCamera(pointer, camera);
    // Nearest surface first, so a bunk in front of the TV blocks the click.
    const first = raycaster.intersectObject(loaded.environment, true)[0];
    return first && televisionMeshes.has(first.object) ? first : undefined;
  }

  function onPointerDown(event) {
    pointerStart = { x: event.clientX, y: event.clientY };
  }

  function onPointerUp(event) {
    if (!pointerStart || transitioning) {
      pointerStart = null;
      return;
    }
    const distance = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y);
    pointerStart = null;
    if (distance > 6) return;
    const hit = updatePointer(event);
    if (!hit) {
      if (screenOpen) closeScreen();
      return;
    }
    if (!screenOpen) {
      openScreen();
      return;
    }

    const uv = hit.uv;
    const normalizedY = 1 - uv.y;
    const navY = normalizedY > 0.25 && normalizedY < 0.36;
    if (!navY) return;
    const screenX = uv.x * SCREEN_WIDTH;
    const nextPage = screenX >= 310 && screenX < 435
      ? 'work'
      : screenX >= 440 && screenX < 580
        ? 'about'
        : screenX >= 585 && screenX < 755
          ? 'contact'
          : null;
    if (!nextPage || nextPage === focusedPage) return;
    focusedPage = nextPage;
    drawPortfolioScreen(screenCanvas, focusedPage);
    screenTexture.needsUpdate = true;
    forceRender = true;
  }

  // Hover is tested at most once per frame; the room ray test is not free.
  let hoverEvent = null;
  function onPointerMove(event) {
    if (pointerStart || transitioning) return;
    if (!hoverEvent) {
      requestAnimationFrame(() => {
        const pending = hoverEvent;
        hoverEvent = null;
        if (!pending || pointerStart || transitioning) return;
        canvasElement.style.cursor = updatePointer(pending) ? 'pointer' : 'grab';
      });
    }
    hoverEvent = event;
  }

  function render() {
    if (controls.enabled) controls.update();
    const activeCamera = viewProgress > 0 ? monitorCamera : camera;
    activeCamera.updateMatrixWorld();
    const changed = forceRender || transitioning
      || !lastView.equals(activeCamera.matrixWorld)
      || !lastProjection.equals(activeCamera.projectionMatrix);
    if (changed) {
      // How far the view has turned from the render's own angle (see projection.js).
      activeCamera.getWorldDirection(viewDirection).negate();
      const angle = Math.acos(THREE.MathUtils.clamp(viewDirection.dot(RENDER_DIRECTION), -1, 1));
      projectionUniforms.uViewDeviation.value = THREE.MathUtils.smoothstep(angle, 0.003, 0.035);
      renderer.render(scene, activeCamera);
      lastView.copy(activeCamera.matrixWorld);
      lastProjection.copy(activeCamera.projectionMatrix);
      forceRender = false;
    }
    frame = requestAnimationFrame(render);
  }

  canvasElement.addEventListener('pointerdown', onPointerDown);
  canvasElement.addEventListener('pointerup', onPointerUp);
  canvasElement.addEventListener('pointermove', onPointerMove);
  canvasElement.addEventListener('pointercancel', () => { pointerStart = null; });
  canvasElement.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    setActive(value) {
      if (active === value) return;
      active = value;
      if (active) {
        resize();
        window.addEventListener('resize', resize);
        render();
      } else {
        window.removeEventListener('resize', resize);
        cancelAnimationFrame(frame);
      }
    },
  };
}
