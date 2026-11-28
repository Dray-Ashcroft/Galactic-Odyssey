/**
 * main.js
 * ------------------------------------------------------------------
 * Composition root. This file's only job is to:
 *   1. Set up the Three.js renderer and a fixed-timestep-free
 *      animation loop (via THREE.Clock).
 *   2. Instantiate every core module and wire them together through
 *      constructor injection (nobody reaches for a global singleton).
 *   3. Translate "ui:*" intent events into actual state/controller
 *      calls — this is the one place UI intent becomes simulation
 *      change, keeping UIManager itself free of simulation logic.
 *
 * No scientific or scene-specific logic belongs in this file.
 */
import { SURREAL_TIME } from './utils/surreal.js';
import * as THREE from 'three';

import { EventBus } from './core/EventBus.js';
import { SimulationState } from './core/SimulationState.js';
import { CameraManager } from './core/CameraManager.js';
import { SceneManager } from './core/SceneManager.js';
import { CosmicTimeController } from './core/CosmicTimeController.js';
import { EpochStateMachine } from './core/EpochStateMachine.js';
import { UIManager } from './core/UIManager.js';
import { EPOCHS } from './data/epochs.js';
import { preloadModel } from './utils/modelLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const BLOOM_STRENGTH = 0.6;
const BLOOM_RADIUS = 0.3;
const BLOOM_THRESHOLD = 0.82;
import { EPOCH_MODELS } from './data/epochModels.js';
import { StoryOverlay } from './core/StoryOverlay.js';
import { CreditsCard } from './core/CreditsCard.js';

function bootstrap() {
  const canvas = document.getElementById('scene-canvas');
  const viewport = document.getElementById('viewport');

  // --- Renderer -----------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(viewport.clientWidth, viewport.clientHeight);

  // --- Post-processing: bloom ------------------------------------------
  // One shared glow pass for every epoch, so stars, flashes, the Sun and
  // hot plasma all glow the same way. Threshold keeps dim structure
  // (dark matter, faint gas) out of the bloom. Phones render the bloom
  // at reduced resolution.
  const narrowScreen = window.innerWidth < 640;
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(Math.min(window.devicePixelRatio, narrowScreen ? 1.25 : 2));
  composer.setSize(viewport.clientWidth, viewport.clientHeight);
  let renderPass = null; // created once the camera exists (below)
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(viewport.clientWidth, viewport.clientHeight),
    BLOOM_STRENGTH,
    BLOOM_RADIUS,
    BLOOM_THRESHOLD
  );

  // --- Core modules ---------------------------------------------------
  const eventBus = new EventBus();
  const simulationState = new SimulationState(eventBus);
  const cameraManager = new CameraManager(viewport);
  const sceneManager = new SceneManager();
  const cosmicTimeController = new CosmicTimeController({ eventBus, simulationState });
  const stateMachine = new EpochStateMachine({
    eventBus,
    simulationState,
    sceneManager,
    cameraManager,
    cosmicTimeController,
  });
  const uiManager = new UIManager(eventBus); // eslint-disable-line no-unused-vars
  const storyOverlay = new StoryOverlay(eventBus); // eslint-disable-line no-unused-vars
  const creditsCard = new CreditsCard({ eventBus, state: simulationState }); // eslint-disable-line no-unused-vars

  renderPass = new RenderPass(sceneManager.scene, cameraManager.camera);
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  // Cinematic finish (after tone/colour conversion): a soft vignette and
  // very faint moving film grain, so frames read as filmed rather than
  // drawn. Kept subtle; phones get slightly less grain.
  const filmPass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: narrowScreen ? 0.025 : 0.035 }, uVignette: { value: 0.42 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uTime, uGrain, uVignette;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 7.13) * 43758.5453); }
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        vec2 d = vUv - 0.5;
        float v = 1.0 - uVignette * smoothstep(0.25, 0.85, length(d) * 1.25);
        float g = (hash(vUv * vec2(1920.0, 1080.0)) - 0.5) * uGrain;
        gl_FragColor = vec4(c.rgb * v + g, c.a);
      }
    `,
  });
  composer.addPass(filmPass);
  const renderFrame = () => {
    filmPass.uniforms.uTime.value = (performance.now() / 1000) % 100;
    SURREAL_TIME.value = (performance.now() / 1000) % 1000;
    composer.render();
  };

  // --- Translate UI intent events into state/controller changes -------
  eventBus.on('ui:play-toggle', () => {
    simulationState.set({ isPlaying: !simulationState.isPlaying });
  });
  // A scene may ask to stop the clock (e.g. First Stars on a tap, so
  // students can keep exploring before the epoch moves on).
  eventBus.on('scene:request-pause', () => {
    if (simulationState.isPlaying) simulationState.set({ isPlaying: false });
  });
  eventBus.on('ui:speed-change', ({ speed }) => {
    simulationState.set({ playbackSpeed: speed });
  });
  eventBus.on('ui:next-epoch', () => stateMachine.next());
  eventBus.on('ui:prev-epoch', () => stateMachine.previous());
  eventBus.on('ui:seek-epoch', ({ index }) => stateMachine.goToEpoch(index));

  // --- Epoch crossfade ---------------------------------------------------
  // 'epoch:will-change' fires synchronously BEFORE the old scene exits,
  // so render its final frame once more, copy it to an overlay canvas
  // (in the same task, while the WebGL drawing buffer is still valid),
  // then fade that frozen frame out over the new scene.
  const transitionCanvas = document.getElementById('transition-canvas');
  const transitionCtx = transitionCanvas.getContext('2d');
  eventBus.on('epoch:will-change', ({ fromIndex, toIndex }) => {
    if (fromIndex === toIndex || fromIndex == null || fromIndex < 0) return;
    renderFrame();
    transitionCanvas.width = canvas.width;
    transitionCanvas.height = canvas.height;
    transitionCtx.drawImage(canvas, 0, 0);
    transitionCanvas.classList.remove('is-fading');
    transitionCanvas.style.opacity = '1';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      transitionCanvas.classList.add('is-fading');
      transitionCanvas.style.opacity = '0';
    }));
  });

  // --- Resize -----------------------------------------------------------
  window.addEventListener('resize', () => {
    renderer.setSize(viewport.clientWidth, viewport.clientHeight);
    composer.setSize(viewport.clientWidth, viewport.clientHeight);
    bloomPass.resolution.set(viewport.clientWidth, viewport.clientHeight);
    cameraManager.onResize();
  });

  // --- Generic canvas tap detection --------------------------------------
  // Raw input, not a UI-widget intent — deliberately NOT scene-specific
  // logic (no raycasting, no knowledge of what's clickable happens here).
  // Any scene MAY subscribe to "input:canvas-tap" and do its own picking
  // with context.camera; most scenes ignore it entirely. 'click' (not
  // 'pointerdown') so this fires identically for mouse clicks and touch
  // taps without a separate mobile code path.
  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    eventBus.emit('input:canvas-tap', { ndcX, ndcY });
  });

  // --- Warm the GLB cache for the current and next epoch only ----------
  const warmModels = (index) => {
    for (const i of [index, index + 1]) {
      const epoch = EPOCHS[i];
      if (epoch) for (const url of EPOCH_MODELS[epoch.id] ?? []) preloadModel(url);
    }
  };
  eventBus.on('epoch:will-change', ({ toIndex }) => warmModels(toIndex));
  warmModels(0);

  // --- Kick off at the first epoch, paused, so the user presses Play --
  stateMachine.goToEpoch(0);
  simulationState.set({ isPlaying: false });

  // --- Animation loop -----------------------------------------------
  const clock = new THREE.Clock();
  function tick() {
    const deltaTime = clock.getDelta();
    cosmicTimeController.update(deltaTime);
    sceneManager.update(deltaTime, {
      epoch: EPOCHS[simulationState.currentEpochIndex],
      state: simulationState.snapshot(),
      camera: cameraManager.camera,
      eventBus,
    });
    renderFrame();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

bootstrap();
