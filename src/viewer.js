import * as THREE from 'three';
import { createCamera, createExplorationControls, resizeCamera } from './camera.js';
import { createRenderer, createScene, loadDormitory } from './scene.js';
import { RENDER_DIRECTION } from './renderView.js';
import { createWorld } from './world.js';
import { createPortfolioScreen, SCREEN_WIDTH, SCREEN_HEIGHT } from './screen.js';

export async function createViewer(canvasElement, onProgress) {
  const renderer = createRenderer(canvasElement);
  const scene = createScene();
  const camera = createCamera();
  const monitorCamera = new THREE.PerspectiveCamera(45, 1, camera.near, camera.far);
  const controls = createExplorationControls(camera, canvasElement);
  let loaded;

  let world;
  try {
    [loaded, world] = await Promise.all([loadDormitory(scene, renderer, onProgress), createWorld(renderer)]);
  } catch (error) {
    controls.dispose();
    renderer.dispose();
    throw error;
  }

  const projectionUniforms = loaded.projection.uniforms;
  // The dormitory casts its shadow onto the hall floor without being re-lit.
  world.addShadowCaster(loaded.environment);
  // ?bake shows only the real-time lightmap layer, for side-by-side checks.
  const bakeOnly = new URLSearchParams(window.location.search).has('bake');
  if (bakeOnly) projectionUniforms.uRenderStrength.value = 0;
  const screen = loaded.screen;
  if (!screen.geometry.boundingBox) screen.geometry.computeBoundingBox();
  const displayCenter = screen.geometry.boundingBox.getCenter(new THREE.Vector3());
  screen.localToWorld(displayCenter);
  let forceRender = true;

  const poster = ['Caption', 'GlowAccents', 'GuardHood', 'GuardMask', 'Symbols', 'Title']
        .map(part => loaded.environment.getObjectByName('SGD_Media_Screen' + part)).filter(Boolean);

  // The screen module owns the canvas; any change to it (hover, tab, video
  // frame) re-uploads the texture and asks for one more render.
  const portfolio = createPortfolioScreen({
    onChange() {
      screenTexture.needsUpdate = true;
      forceRender = true;
    },
  });
  const screenCanvas = portfolio.canvas;
  const screenTexture = new THREE.CanvasTexture(screenCanvas);
  screenTexture.colorSpace = THREE.SRGBColorSpace;
  screenTexture.flipY = true;
  screenTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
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

  // "CLICK TO PLAY": a flat label on the monitor face, parallel to the screen, shown until the first open.
  // "CLICK TO PLAY" on the monitor: a bigger label with a light sweep, grain and a
  // pulsing frame, so it reads as something to press. Redrawn at ~12 fps while visible.
  const HINT_W = 1024, HINT_H = 256;
  const hintCanvas = document.createElement('canvas');
  hintCanvas.width = HINT_W; hintCanvas.height = HINT_H;
  const hintCtx = hintCanvas.getContext('2d');
  const hintTexture = new THREE.CanvasTexture(hintCanvas);
  hintTexture.colorSpace = THREE.SRGBColorSpace;
  const hintLabel = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 0.65),
    new THREE.MeshBasicMaterial({ map: hintTexture, transparent: true, depthWrite: false, toneMapped: false }),
  );
  hintLabel.name = 'PortfolioClickHint';
  // In front of the monitor face (display sits at +0.031).
  hintLabel.position.set(displayCenter.x, displayCenter.y - 0.78, displayCenter.z + 0.04);
  hintLabel.renderOrder = 3;
  scene.add(hintLabel);
  let hintLast = 0;

  function drawHint(now) {
    const g = hintCtx;
    const t = now / 1000;
    g.clearRect(0, 0, HINT_W, HINT_H);
    g.fillStyle = 'rgba(8, 10, 14, 0.72)';
    g.fillRect(0, 0, HINT_W, HINT_H);
    // light sweep moving across
    const sweepX = ((t * 260) % (HINT_W + 400)) - 200;
    const grad = g.createLinearGradient(sweepX - 160, 0, sweepX + 160, 0);
    grad.addColorStop(0, 'rgba(255, 45, 122, 0)');
    grad.addColorStop(0.5, 'rgba(255, 45, 122, 0.28)');
    grad.addColorStop(1, 'rgba(255, 45, 122, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, HINT_W, HINT_H);
    // grain
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(239, 232, 214, ${Math.random() * 0.12})`;
      g.fillRect(Math.random() * HINT_W, Math.random() * HINT_H, 2, 2);
    }
    // pulsing frame
    g.strokeStyle = `rgba(239, 232, 214, ${0.6 + 0.4 * Math.sin(t * 3)})`;
    g.lineWidth = 6;
    g.strokeRect(10, 10, HINT_W - 20, HINT_H - 20);
    // pink corner ticks
    g.strokeStyle = '#ff2d7a';
    for (const [x, y, dx, dy] of [[10, 10, 1, 1], [HINT_W - 10, 10, -1, 1], [10, HINT_H - 10, 1, -1], [HINT_W - 10, HINT_H - 10, -1, -1]]) {
      g.beginPath(); g.moveTo(x, y + dy * 46); g.lineTo(x, y); g.lineTo(x + dx * 46, y); g.stroke();
    }
    // recording dot + text
    g.fillStyle = `rgba(255, 45, 122, ${0.5 + 0.5 * Math.sin(t * 6)})`;
    g.beginPath(); g.arc(96, HINT_H / 2, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#efe8d6';
    g.font = '600 96px monospace';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText('CLICK TO PLAY', 140, HINT_H / 2 + 6);
    g.font = '500 30px monospace';
    g.fillStyle = 'rgba(239, 232, 214, 0.7)';
    g.fillText('▶  OPEN THE REEL', 142, HINT_H / 2 + 84);
    hintTexture.needsUpdate = true;
  }

  function updateHint(now) {
    hintLabel.visible = !(viewProgress > 0 || portfolio.isHintDone());
    const contactEl = document.getElementById('contact');
    if (contactEl) contactEl.classList.toggle('is-away', viewProgress > 0.02);
    if (hintLabel.visible && now - hintLast > 80) {
      hintLast = now;
      drawHint(now);
      forceRender = true;
    }
  }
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
  portfolio.draw();
  screenTexture.needsUpdate = true;

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerStart = null;
  let screenOpen = false;
  let transitioning = false;
  let frame = 0;
  // Draw only when the picture can change: a still camera re-renders nothing.
  const lastView = new THREE.Matrix4();
  const lastProjection = new THREE.Matrix4();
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
    world.resize(width, height, renderer.getPixelRatio());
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
    portfolio.setActive(true);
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
    document.querySelector('#interaction-hint').textContent = 'SCROLL TO MOVE THE TIMELINE · HOVER A FRAME · CLICK TO PLAY · ESC TO RETURN';
  }

  function closeScreen() {
    if (!screenOpen || transitioning) return;
    screenOpen = false;
    showPortfolio(false);
    portfolio.setActive(false);
    forceRender = true;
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
      if (screenOpen && !portfolio.escape()) closeScreen();
      return;
    }
    if (!screenOpen) {
      openScreen();
      return;
    }

    const result = portfolio.click(hit.uv.x * SCREEN_WIDTH, (1 - hit.uv.y) * SCREEN_HEIGHT);
    if (result && result.url) window.open(result.url, '_blank', 'noopener');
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
        const hit = updatePointer(pending);
        // Inside the monitor, only things that are clickable get the hand.
        const overControl = hit && screenOpen ? portfolio.hover(hit.uv.x * SCREEN_WIDTH, (1 - hit.uv.y) * SCREEN_HEIGHT) : false;
        if (!hit && screenOpen) portfolio.hover(-1, -1);
        canvasElement.style.cursor = screenOpen ? (overControl ? 'pointer' : 'grab') : (hit ? 'pointer' : 'grab');
      });
    }
    hoverEvent = event;
  }

  function render() {
    if (controls.enabled) controls.update();
    // The camera's move to the monitor leaves the render's angle far behind, and the
    // projected render smears there. Fade the render out while the monitor is open
    // (or opening) and back in when the room is shown again; the baked light covers it.
    if (!bakeOnly) {
      const target = viewProgress > 0 ? 0 : 1;
      projectionUniforms.uRenderStrength.value += (target - projectionUniforms.uRenderStrength.value) * 0.12;
    }
    const activeCamera = viewProgress > 0 ? monitorCamera : camera;
    activeCamera.updateMatrixWorld();
    world.update();
    const changed = forceRender || transitioning || world.animating
      || !lastView.equals(activeCamera.matrixWorld)
      || !lastProjection.equals(activeCamera.projectionMatrix);
    if (changed) {
      // How far the view has turned from the render's own angle (see projection.js).
      activeCamera.getWorldDirection(viewDirection).negate();
      const angle = Math.acos(THREE.MathUtils.clamp(viewDirection.dot(RENDER_DIRECTION), -1, 1));
      projectionUniforms.uViewDeviation.value = THREE.MathUtils.smoothstep(angle, 0.003, 0.035);
      world.render(activeCamera, () => renderer.render(scene, activeCamera));
      lastView.copy(activeCamera.matrixWorld);
      lastProjection.copy(activeCamera.projectionMatrix);
      forceRender = false;
    }
    updateHint(performance.now());
    frame = requestAnimationFrame(render);
  }

  // On the monitor the wheel moves the timeline playhead; dragging does too.
  canvasElement.addEventListener('wheel', (event) => {
    if (!screenOpen || transitioning) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : 1;
    portfolio.scrollBy((event.deltaY + event.deltaX) * unit * 2);
  }, { passive: false });
  let dragLast = null;
  canvasElement.addEventListener('pointerdown', (event) => { dragLast = { x: event.clientX, y: event.clientY }; });
  canvasElement.addEventListener('pointermove', (event) => {
    if (!dragLast || !screenOpen || transitioning || !event.buttons) return;
    portfolio.scrollBy(-((event.clientX - dragLast.x) + (event.clientY - dragLast.y)) * 1.5);
    dragLast = { x: event.clientX, y: event.clientY };
  });
  window.addEventListener('keydown', (event) => {
    if (!screenOpen || transitioning) return;
    if (event.code === 'Escape') { if (!portfolio.escape()) closeScreen(); return; }
    if (portfolio.key(event.code)) event.preventDefault();
  });
  canvasElement.addEventListener('pointerdown', onPointerDown);
  canvasElement.addEventListener('pointerup', onPointerUp);
  canvasElement.addEventListener('pointermove', onPointerMove);
  canvasElement.addEventListener('pointercancel', () => { pointerStart = null; });
  canvasElement.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    // Lights in the hall come up after the hand-over from the still.
    revealWorld() {
      world.startReveal();
    },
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
