import { createViewer } from './viewer.js';
import { placeHeroImage } from './renderView.js';
import './style.css';
import { mountContact } from './contact.js';

const experience = document.querySelector('#experience');
const canvas = document.querySelector('#scene-canvas');
const still = document.querySelector('#hero-still');
const loadingScreen = document.querySelector('#loading-screen');
const loadingStatus = document.querySelector('#loading-status');
const errorScreen = document.querySelector('#error-screen');
const errorMessage = document.querySelector('#error-message');
const retryButton = document.querySelector('#retry-button');

let viewer;
let loading = false;

// The Cycles render is shown first, at exactly the size and position the live
// scene will draw it. When the 3D scene is ready it takes over underneath and
// the still dissolves away; the two are the same pixels, so nothing jumps.
function layoutStill() {
  placeHeroImage(still, experience.clientWidth, experience.clientHeight);
}
layoutStill();
window.addEventListener('resize', layoutStill);

const stillShown = new Promise((resolve) => {
  const reveal = () => {
    document.body.classList.add('is-still-ready');
    // Let the entrance settle before the hand-over.
    window.setTimeout(resolve, 1500);
  };
  if (still.complete && still.naturalWidth) reveal();
  else {
    still.addEventListener('load', reveal, { once: true });
    still.addEventListener('error', () => resolve(), { once: true });
  }
});

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

async function startExperience() {
  if (loading) return;
  loading = true;
  errorScreen.hidden = true;
  loadingScreen.hidden = false;
  loadingStatus.textContent = 'Preparing dormitory…';

  try {
    viewer ??= await createViewer(canvas, (progress, message) => {
      loadingStatus.textContent = message || `Loading environment · ${Math.round(progress * 100)}%`;
    });
    viewer.setActive(true);
    await nextFrame();
    await nextFrame();
    await stillShown;
    document.body.classList.add('is-live');
    viewer.revealWorld();
    loadingScreen.classList.add('is-leaving');
    window.setTimeout(() => { loadingScreen.hidden = true; }, 700);
  } catch (error) {
    console.error('Unable to load dormitory:', error);
    loadingScreen.hidden = true;
    errorScreen.hidden = false;
    errorMessage.textContent = 'The dormitory model could not be loaded. Check public/models/dormitory-realtime.glb.';
  } finally {
    loading = false;
  }
}

retryButton.addEventListener('click', startExperience);
mountContact();
startExperience();
