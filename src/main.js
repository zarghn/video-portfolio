import { createViewer } from './viewer.js';
import './style.css';
import { mountContact } from './contact.js';

const experience = document.querySelector('#experience');
const canvas = document.querySelector('#scene-canvas');
const loadingScreen = document.querySelector('#loading-screen');
const loadingStatus = document.querySelector('#loading-status');
const errorScreen = document.querySelector('#error-screen');
const errorMessage = document.querySelector('#error-message');
const retryButton = document.querySelector('#retry-button');

let viewer;
let loading = false;

// Keep the intro up for a moment so it never just flashes by.
const introShown = new Promise((resolve) => window.setTimeout(resolve, 1200));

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
    await introShown;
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
