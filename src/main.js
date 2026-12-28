import * as THREE from './three.js';
import { FLOOR_MASK, WORLD_MANIFEST, clamp, lerp, smoothstep, FramePool, ResourceRegistry } from './manifest.js';
import { mulberry32, initEnvironmentMap, ProceduralTextureLibrary } from './textures.js';
import { HollowAudioEngine } from './audio.js';
import { buildHouseWorld } from './world.js';
import { stepElevationZone, zoneToMask, doorLeafPenetrationSq, resolveCircleCollisions, getRoomAt, resolveInteractableTarget } from './physics.js';
import { BreakerMinigame } from './minigame.js';
import { StalkerRig, ShadowApparitionSystem, WindowSilhouetteProp, StalkerAI, HorrorDirector } from './ai.js';

/* ============================================================================
 * SECTION 8: PS2 HUD, VHS CANVAS, INPUT, LIGHTING POOL & MAIN ENGINE BOOTSTRAP
 * ============================================================================ */
(async function initHollowLeaseGame() {
  const loadOverlayEl = document.getElementById('loading-overlay');
  const loadBarFillEl = document.getElementById('load-bar-fill');
  const loadStepTextEl = document.getElementById('load-step-text');
  const setLoadProgress = (frac, label) => {
    if (loadBarFillEl) loadBarFillEl.style.width = `${Math.round(clamp(frac, 0.04, 1) * 100)}%`;
    if (loadStepTextEl && label) loadStepTextEl.textContent = label;
  };
  const glCanvas = document.getElementById('gl-canvas');
  const vhsCanvas = document.getElementById('fx-vhs-canvas');
  const vhsCtx = vhsCanvas.getContext('2d');
  const vignetteEl = document.getElementById('fx-crt-vignette');
  const dangerVigEl = document.getElementById('fx-danger-vignette');
  const chromaEdgeEl = document.getElementById('fx-chroma-edge');
  const scareFaceEl = document.getElementById('fx-scare-face');
  const scareFaceCtx = scareFaceEl.getContext('2d');
  const hudRoot = document.getElementById('hud-root');
  const objectiveEl = document.getElementById('hud-objective');
  const recDotEl = document.getElementById('hud-rec-dot');
  const tapeTimeEl = document.getElementById('hud-tape-time');
  const zoneLabelEl = document.getElementById('hud-zone-label');
  const powerBadgeEl = document.getElementById('hud-power-badge');
  const notesCountEl = document.getElementById('hud-notes-count');
  const battCellsEl = document.getElementById('hud-batt-cells');
  const battTextEl = document.getElementById('hud-batt-text');
  const spareTextEl = document.getElementById('hud-spare-text');
  const stmRowEl = document.getElementById('hud-stm-row');
  const stmFillEl = document.getElementById('stm-fill');
  const stmTextEl = document.getElementById('hud-stm-text');
  const sanFillEl = document.getElementById('san-fill');
  const sanTextEl = document.getElementById('hud-san-text');
  const stealthBadgeEl = document.getElementById('hud-stealth-badge');
  const reticleDotEl = document.getElementById('reticle-dot');
  const promptEl = document.getElementById('hud-prompt');
  const toastEl = document.getElementById('hud-toast');
  const eyelidsEl = document.getElementById('fx-eyelids');
  const breakerStatusTitleEl = document.getElementById('breaker-status-title');
  const relockBannerEl = document.getElementById('hud-relock-banner');
  const hideMaskEl = document.getElementById('hud-hide-mask');
  const hideHintEl = document.getElementById('hud-hide-hint');
  const captionsEl = document.getElementById('hud-captions');
  const breakerOverlayEl = document.getElementById('breaker-overlay');
  const breakerCanvasEl = document.getElementById('breaker-canvas');
  const noteModalEl = document.getElementById('modal-note');
  const noteMetaEl = document.getElementById('note-meta');
  const noteTitleEl = document.getElementById('note-title');
  const noteBodyEl = document.getElementById('note-body');
  const journalModalEl = document.getElementById('modal-journal');
  const journalProgressEl = document.getElementById('journal-progress');
  const journalListEl = document.getElementById('journal-list');
  const journalNoteMetaEl = document.getElementById('journal-note-meta');
  const journalNoteTitleEl = document.getElementById('journal-note-title');
  const journalNoteTextEl = document.getElementById('journal-note-text');
  const btnJournalClose = document.getElementById('btn-journal-close');
  const menuModalEl = document.getElementById('modal-menu');
  const menuKickerEl = document.getElementById('menu-kicker');
  const menuTitleEl = document.getElementById('menu-title');
  const menuDescEl = document.getElementById('menu-desc');
  const menuStatsEl = document.getElementById('menu-stats');
  const statTimeEl = document.getElementById('stat-time');
  const statBestEl = document.getElementById('stat-best');
  const statNotesEl = document.getElementById('stat-notes');
  const statOutagesEl = document.getElementById('stat-outages');
  const statBanishesEl = document.getElementById('stat-banishes');
  const statDrawersEl = document.getElementById('stat-drawers');
  const btnPlay = document.getElementById('btn-play');
  const btnResume = document.getElementById('btn-resume');
  const btnRestart = document.getElementById('btn-restart');
  const btnMenu = document.getElementById('btn-menu');
  const btnSettings = document.getElementById('btn-settings');
  const settingsDrawerEl = document.getElementById('settings-drawer');
  const menuLetterEl = document.getElementById('menu-letter');
  const introOverlayEl = document.getElementById('intro-overlay');
  const introYearEl = document.getElementById('intro-year');
  const introSubtitleEl = document.getElementById('intro-subtitle');
  const introSkipEl = document.getElementById('intro-skip');
  btnSettings.addEventListener('click', () => settingsDrawerEl.classList.toggle('open'));
  const btnNoteClose = document.getElementById('btn-note-close');
  const btnBreakerAbort = document.getElementById('btn-breaker-abort');
  const chips = {
    pantry: document.getElementById('chip-pantry'),
    study: document.getElementById('chip-study'),
    master: document.getElementById('chip-master')
  };

  // Build 10 battery segments once
  const battSegs = [];
  for (let i = 0; i < 10; i++) {
    const d = document.createElement('div');
    d.className = 'batt-cell';
    battCellsEl.appendChild(d);
    battSegs.push(d);
  }

  // Settings & Personal Best Records (persisted in localStorage)
  const SETTINGS_KEY = 'o_aluguel_vazio_1970_settings_v1';
  const RECORDS_KEY = 'o_aluguel_vazio_1970_records_v1';
  const settings = { sens: 1.0, fov: 68, vol: 0.85, vhsMode: 'MED', captions: true, difficulty: 'NORMAL', shadowQuality: 'HIGH' };
  const records = { NORMAL: null, NIGHTMARE: null };
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      if (typeof saved.sens === 'number') settings.sens = clamp(saved.sens, 0.3, 2.2);
      if (typeof saved.fov === 'number') settings.fov = clamp(Math.round(saved.fov), 62, 86);
      if (typeof saved.vol === 'number') settings.vol = clamp(saved.vol, 0, 1);
      if (saved.vhsMode === 'MED' || saved.vhsMode === 'LOW' || saved.vhsMode === 'OFF') settings.vhsMode = saved.vhsMode;
      if (typeof saved.captions === 'boolean') settings.captions = saved.captions;
      if (saved.difficulty === 'NORMAL' || saved.difficulty === 'NIGHTMARE') settings.difficulty = saved.difficulty;
      if (saved.shadowQuality === 'HIGH' || saved.shadowQuality === 'MED' || saved.shadowQuality === 'LOW') settings.shadowQuality = saved.shadowQuality;
    }
    const savedRec = JSON.parse(localStorage.getItem(RECORDS_KEY) || 'null');
    if (savedRec && typeof savedRec === 'object') {
      if (typeof savedRec.NORMAL === 'number') records.NORMAL = savedRec.NORMAL;
      if (typeof savedRec.NIGHTMARE === 'number') records.NIGHTMARE = savedRec.NIGHTMARE;
    }
  } catch {}
  const saveSettings = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {} };
  const saveRecords = () => { try { localStorage.setItem(RECORDS_KEY, JSON.stringify(records)); } catch {} };
  document.getElementById('opt-diff').value = settings.difficulty;
  document.getElementById('opt-shadow').value = settings.shadowQuality;
  document.getElementById('opt-sens').value = settings.sens.toFixed(1);
  document.getElementById('val-sens').textContent = settings.sens.toFixed(1);
  document.getElementById('opt-fov').value = String(settings.fov);
  document.getElementById('val-fov').textContent = String(settings.fov);
  document.getElementById('opt-vol').value = String(Math.round(settings.vol * 100));
  document.getElementById('val-vol').textContent = String(Math.round(settings.vol * 100));
  document.getElementById('opt-vhs').value = settings.vhsMode;
  document.getElementById('opt-cap').value = settings.captions ? 'ON' : 'OFF';

  const applyShadowQuality = () => {
    const q = settings.shadowQuality;
    const spot = world.lights.flashlightSpot;
    const roomPl = world.lights.tungstenPool[0];
    if (q === 'HIGH') {
      spot.castShadow = true;
      if (spot.shadow.mapSize.x !== 1024) { spot.shadow.mapSize.set(1024, 1024); if (spot.shadow.map) { spot.shadow.map.dispose(); spot.shadow.map = null; } }
      roomPl.castShadow = true;
    } else if (q === 'MED') {
      spot.castShadow = true;
      if (spot.shadow.mapSize.x !== 1024) { spot.shadow.mapSize.set(1024, 1024); if (spot.shadow.map) { spot.shadow.map.dispose(); spot.shadow.map = null; } }
      roomPl.castShadow = false;
    } else {
      spot.castShadow = true;
      if (spot.shadow.mapSize.x !== 512) { spot.shadow.mapSize.set(512, 512); if (spot.shadow.map) { spot.shadow.map.dispose(); spot.shadow.map = null; } }
      roomPl.castShadow = false;
    }
  };
  document.getElementById('opt-diff').addEventListener('change', (e) => {
    settings.difficulty = e.target.value;
    if (typeof stalkerAI !== 'undefined') stalkerAI.difficulty = settings.difficulty;
    saveSettings();
  });
  document.getElementById('opt-shadow').addEventListener('change', (e) => {
    settings.shadowQuality = e.target.value;
    if (typeof world !== 'undefined') applyShadowQuality();
    saveSettings();
  });

  document.getElementById('opt-sens').addEventListener('input', (e) => {
    settings.sens = parseFloat(e.target.value);
    document.getElementById('val-sens').textContent = settings.sens.toFixed(1);
    saveSettings();
  });
  document.getElementById('opt-fov').addEventListener('input', (e) => {
    settings.fov = parseInt(e.target.value, 10);
    document.getElementById('val-fov').textContent = String(settings.fov);
    saveSettings();
  });
  document.getElementById('opt-vol').addEventListener('input', (e) => {
    settings.vol = parseInt(e.target.value, 10) / 100;
    document.getElementById('val-vol').textContent = e.target.value;
    audio.setMasterVolume(settings.vol);
    saveSettings();
  });
  document.getElementById('opt-vhs').addEventListener('change', (e) => {
    settings.vhsMode = e.target.value;
    game.lastVigBucket = -1;
    saveSettings();
  });
  document.getElementById('opt-cap').addEventListener('change', (e) => {
    settings.captions = (e.target.value === 'ON');
    if (!settings.captions) captionsEl.innerHTML = '';
    saveSettings();
  });

  // Renderer, Scene, Camera (Antialiased Default Framebuffer — ZERO HalfFloat FBO)
  const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, powerPreference: 'high-performance', stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x04070b);
  scene.fog = new THREE.FogExp2(0x05090e, 0.068);

  const camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.06, 65.0);
  camera.rotation.order = 'YXZ';

  // Procedural PMREM environment + PS2 PBR texture library (async chunked) + World
  setLoadProgress(0.08, 'Gerando iluminação ambiente 1970...');
  await new Promise((r) => requestAnimationFrame(r));
  initEnvironmentMap(renderer, scene);
  const texLib = new ProceduralTextureLibrary(renderer, true);
  await texLib.buildAllAsync((frac, label) => setLoadProgress(0.12 + frac * 0.72, label));
  setLoadProgress(0.90, 'Construindo a Casa nº 742 (4 andares)...');
  await new Promise((r) => requestAnimationFrame(r));
  const world = buildHouseWorld(scene, texLib);
  applyShadowQuality();
  setLoadProgress(1.0, 'Fita pronta!');

  // Flashlight viewmodel + Agent 2 Volumetric Beam Cone Shader & Glowing Lens Disc (ZERO extra lights!)
  const vmGroup = new THREE.Group();
  const vmBody = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.024, 0.020, 0.22, 12)), texLib.materials.metalDark);
  vmBody.rotation.x = Math.PI / 2;
  const vmHead = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.034, 0.025, 0.055, 12)), texLib.materials.brass);
  vmHead.rotation.x = Math.PI / 2; vmHead.position.z = -0.12;
  const vmLensMat = ResourceRegistry.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff5dc }));
  const vmLens = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CircleGeometry(0.028, 12)), vmLensMat);
  vmLens.position.z = -0.149; vmLens.rotation.y = Math.PI;
  const volGeo = ResourceRegistry.trackGeo(new THREE.ConeGeometry(1.55, 6.2, 20, 1, true));
  volGeo.translate(0, -3.1, 0);
  volGeo.rotateX(Math.PI / 2);
  const volMat = ResourceRegistry.trackMat(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uIntensity: { value: 0.0 }, uTime: { value: 0.0 }, uBurn: { value: 0.0 } },
    vertexShader: `varying float vAlong; varying vec3 vNormalV; varying vec3 vViewDir;
      void main() {
        vAlong = clamp(-position.z / 6.2, 0.0, 1.0);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }`,
    fragmentShader: `uniform float uIntensity; uniform float uTime; uniform float uBurn;
      varying float vAlong; varying vec3 vNormalV; varying vec3 vViewDir;
      void main() {
        float fresnel = pow(abs(dot(vNormalV, vViewDir)), 1.65);
        float axial = smoothstep(0.02, 0.14, vAlong) * pow(1.0 - vAlong, 1.85);
        float dust = 0.88 + 0.12 * sin(vAlong * 28.0 - uTime * 2.6);
        vec3 beamCol = mix(vec3(0.96, 0.90, 0.76), vec3(0.62, 0.95, 1.0), uBurn);
        float a = fresnel * axial * dust * uIntensity * (0.095 + 0.055 * uBurn);
        gl_FragColor = vec4(beamCol, a);
      }`
  }));
  const vmVolCone = new THREE.Mesh(volGeo, volMat);
  vmVolCone.position.z = -0.15;
  vmVolCone.visible = false;
  vmGroup.add(vmBody, vmHead, vmLens, vmVolCone);
  vmGroup.position.set(0.24, -0.22, -0.36);
  vmGroup.visible = false;
  camera.add(vmGroup);
  scene.add(camera);

  // Pre-baked 1970s "esfarelado" multi-scale celluloid film grain tiles (zero hot-loop allocs)
  const grainFineCanvas = document.createElement('canvas');
  grainFineCanvas.width = grainFineCanvas.height = 192;
  const gFineCtx = grainFineCanvas.getContext('2d');
  const gFineImg = gFineCtx.createImageData(192, 192);
  const gFineD = gFineImg.data;
  const gRand = mulberry32(5511);
  for (let y = 0; y < 192; y++) {
    for (let x = 0; x < 192; x++) {
      const i = (y * 192 + x) * 4;
      const rRoll = gRand();
      if (rRoll < 0.042) {
        // Dark carbon / emulsion pepper speck
        const v = (10 + gRand() * 26) | 0;
        gFineD[i] = v + 4; gFineD[i + 1] = v + 1; gFineD[i + 2] = v;
        gFineD[i + 3] = (155 + gRand() * 75) | 0;
      } else if (rRoll < 0.072) {
        // Bright dusty silver-halide salt fleck (warm 1970s stock)
        const v = (205 + gRand() * 42) | 0;
        gFineD[i] = Math.min(255, v + 8); gFineD[i + 1] = v; gFineD[i + 2] = Math.max(0, v - 14);
        gFineD[i + 3] = (130 + gRand() * 70) | 0;
      } else {
        // Fine crumbly silver-grain mottle (subtle warm-ash variance)
        const n = (gRand() - 0.5) * 115;
        const v = clamp((118 + n) | 0, 22, 226);
        gFineD[i] = Math.min(255, v + 6); gFineD[i + 1] = Math.min(255, v + 2); gFineD[i + 2] = Math.max(0, v - 8);
        gFineD[i + 3] = (28 + Math.abs(n) * 0.72) | 0;
      }
    }
  }
  gFineCtx.putImageData(gFineImg, 0, 0);
  // Subtle 2x2 micro-clumping pass on fine grain
  gFineCtx.globalAlpha = 0.28;
  gFineCtx.drawImage(grainFineCanvas, 1, 0);
  gFineCtx.globalAlpha = 1;
  const grainFinePattern = vhsCtx.createPattern(grainFineCanvas, 'repeat');

  const grainCoarseCanvas = document.createElement('canvas');
  grainCoarseCanvas.width = grainCoarseCanvas.height = 256;
  const gCoarseCtx = grainCoarseCanvas.getContext('2d');
  const gCoarseRand = mulberry32(9917);
  // Subtle 1970s dark celluloid emulsion texture (NO white snow dots!)
  for (let k = 0; k < 720; k++) {
    const cx = (gCoarseRand() * 255) | 0;
    const cy = (gCoarseRand() * 255) | 0;
    const sz = gCoarseRand() < 0.14 ? 2 : 1;
    const isSalt = gCoarseRand() < 0.18;
    if (isSalt) {
      const a = (0.04 + gCoarseRand() * 0.07).toFixed(2);
      gCoarseCtx.fillStyle = `rgba(186,174,152,${a})`;
    } else {
      const a = (0.10 + gCoarseRand() * 0.18).toFixed(2);
      gCoarseCtx.fillStyle = `rgba(12,10,8,${a})`;
    }
    gCoarseCtx.fillRect(cx, cy, sz, sz);
  }
  // Sparse 1970s celluloid lint & hairline dust fibers
  gCoarseCtx.lineWidth = 0.85;
  for (let k = 0; k < 26; k++) {
    const sx = gCoarseRand() * 256, sy = gCoarseRand() * 256;
    const ang = gCoarseRand() * Math.PI * 2;
    const len = 4 + gCoarseRand() * 8;
    gCoarseCtx.strokeStyle = gCoarseRand() < 0.4 ? 'rgba(228,214,188,0.30)' : 'rgba(18,14,11,0.42)';
    gCoarseCtx.beginPath();
    gCoarseCtx.moveTo(sx, sy);
    gCoarseCtx.quadraticCurveTo(
      sx + Math.cos(ang + 0.4) * len * 0.5,
      sy + Math.sin(ang + 0.4) * len * 0.5,
      sx + Math.cos(ang) * len,
      sy + Math.sin(ang) * len
    );
    gCoarseCtx.stroke();
  }
  const grainCoarsePattern = vhsCtx.createPattern(grainCoarseCanvas, 'repeat');

  // Directional audio captions ring buffer (max 3 rows, visible even during WIRE_REPAIR z-38)
  const activeCaptions = [];
  const SECTORS = ['▲', '◥', '▶', '◢', '▼', '◣', '◀', '◤'];
  function pushCaption(id, text, worldPos, maxDist = 18, isDanger = false) {
    if (!settings.captions || game.mode === 'TITLE' || game.mode === 'GAME_OVER' || game.mode === 'VICTORY') return;
    const dx = worldPos[0] - player.pos.x, dy = worldPos[1] - player.eyeY, dz = worldPos[2] - player.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > maxDist) return;
    const now = performance.now() * 0.001;
    const existing = activeCaptions.find((c) => c.id === id && (now - c.born) < 0.85);
    if (existing) { existing.ttl = 2.4; return; }
    const fwdX = -Math.sin(player.yaw), fwdZ = -Math.cos(player.yaw);
    const rgtX = Math.cos(player.yaw), rgtZ = -Math.sin(player.yaw);
    const hDist = Math.hypot(dx, dz);
    let arrow = '●';
    if (hDist > 0.35) {
      const th = Math.atan2(dx * rgtX + dz * rgtZ, dx * fwdX + dz * fwdZ);
      arrow = SECTORS[((Math.round(th / (Math.PI / 4)) % 8) + 8) % 8];
    }
    // FIX 15: Compare floor-relative elevation so Floor 2 steps (3.5m - 0m = +3.5m) trigger [ACIMA] accurately!
    const dyFloor = worldPos[1] - player.pos.y;
    const elev = dyFloor > 1.80 ? ' [ACIMA]' : (dyFloor < -1.80 ? ' [ABAIXO]' : '');
    activeCaptions.push({ id, label: `[${arrow}]${elev} ${text}`, ttl: 2.5, born: now, danger: isDanger });
    while (activeCaptions.length > 3) activeCaptions.shift();
    renderCaptions();
  }
  function renderCaptions() {
    captionsEl.innerHTML = '';
    for (let i = 0; i < activeCaptions.length; i++) {
      const c = activeCaptions[i];
      const div = document.createElement('div');
      div.className = 'caption-row' + (c.danger ? ' danger' : '');
      div.textContent = c.label;
      captionsEl.appendChild(div);
    }
  }

  // Audio, Entities & Director
  const audio = new HollowAudioEngine(WORLD_MANIFEST, pushCaption);
  audio.setMasterVolume(settings.vol);
  const stalkerRig = new StalkerRig(scene, texLib.materials);
  const stalkerAI = new StalkerAI(world, stalkerRig, audio, scene, texLib.materials.dustSprite);
  stalkerAI.difficulty = settings.difficulty;
  const apparitions = new ShadowApparitionSystem(scene, texLib.materials.dustSprite);
  const winSilhouette = new WindowSilhouetteProp(scene);
  const director = new HorrorDirector(world, audio, apparitions, winSilhouette, stalkerAI);

  // Toast helper
  let toastTimer = 0;
  function showToast(msg, dur = 2.8) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    toastTimer = dur;
  }

  // Core Game & Player State (Dual Breaker, Camera Animations & World Animations)
  const game = {
    mode: 'TITLE',
    // Story Phases: PROLOGUE_ARRIVE -> PROLOGUE_GO_BED -> PROLOGUE_BEDROOM_LIGHT -> SLEEP_333 -> WAKE_RADIO -> RADIO_SCARE -> ESCAPE_NIGHT
    storyPhase: 'PROLOGUE_ARRIVE',
    storyTimer: 0,
    radioScareYawStart: 0,
    radioScareYawTarget: 0,
    scareFaceTimer: 0,
    lockTransitionGuard: null,
    lockTransitionToken: 0,
    victoryTimerId: 0,
    awaitingClickRelock: false,
    powerOnline: true,
    genFixed: { kitchen: false, attic: false },
    activeBreakerPanel: 'breaker_kitchen',
    trippedBreakerId: 'breaker_kitchen',
    powerFlickerTimer: 0,
    outageCount: 0,
    outagesFixed: 0,
    planksRemoved: 0,
    radioOn: false,
    radioFreq: 91.4,
    notesRead: new Set(),
    survivalSeconds: 0,
    vhsPulse: 0,
    crtUpdateAccum: 0,
    grainAccum: 0,
    grainFrame: 0,
    lastVigBucket: -1,
    dangerSmooth: 0,
    scareSplitSmooth: 0,
    visualBeatPhase: 0,
    lastDangerBucket: -1,
    lastChromaBucket: -1,
    viewportDirty: true,
    intro: { timer: 0, phase: 0 }
  };

  const player = {
    pos: new THREE.Vector3(WORLD_MANIFEST.player.spawn.x, 0, WORLD_MANIFEST.player.spawn.z),
    yaw: 0, pitch: 0, floorZone: 'FLOOR_1',
    crouchToggled: false, crouchAlpha: 0, isCrouched: false,
    eyeY: WORLD_MANIFEST.player.standEye,
    smoothEyeY: WORLD_MANIFEST.player.standEye,
    headTopY: WORLD_MANIFEST.player.standTop,
    stamina: 100, staminaRegenDelay: 0, staminaIdleTimer: 2.5, exhausted: false,
    sanity: 100,
    hasFlashlight: false, flashlightOn: false, battery: 100, spareBatteries: 0,
    hasHammer: false,
    keys: { pantry: false, study: false, master: false },
    unlockedLocks: { pantry: false, study: false, master: false },
    stepAccum: 0, headBob: 0, bobWeight: 0, breathPhase: 0, exhaustAlpha: 0,
    mouseDeltaX: 0, mouseDeltaY: 0,
    vmLagYaw: 0, vmLagPitch: 0, vmVelYaw: 0, vmVelPitch: 0, vmSprintAlpha: 0,
    cameraTrauma: 0, strafeRoll: 0,
    isMoving: false, isSprinting: false,
    hiding: { active: false, phase: 'NONE', doorObj: null, t: 0, startPos: new THREE.Vector3(), targetPos: new THREE.Vector3(), savedExit: new THREE.Vector3(), startYaw: 0, startPitch: 0, peekLean: 0 },
    hoverTarget: null
  };

  function addCameraTrauma(amount, worldPos = null, maxDist = 20.0) {
    let atten = 1.0;
    if (worldPos) {
      const d = Math.hypot(worldPos[0] - player.pos.x, worldPos[1] - player.eyeY, worldPos[2] - player.pos.z);
      atten = clamp(1.0 - d / maxDist, 0.0, 1.0);
    }
    player.cameraTrauma = Math.min(1.0, player.cameraTrauma + amount * atten);
  }

  function triggerScareFaceFlash(dur = 0.52) {
    game.scareFaceTimer = Math.max(game.scareFaceTimer, dur);
    if (stalkerRig && stalkerRig.faceCanvas) {
      scareFaceCtx.clearRect(0, 0, 512, 512);
      scareFaceCtx.drawImage(stalkerRig.faceCanvas, 0, 0, 512, 512);
    }
  }

  // Minigame Estilo Among Us para os 2 Geradores (Gerador 1 Cozinha + Gerador 2 Sótão)
  const breakerGame = new BreakerMinigame(breakerCanvasEl, audio, {
    onWrongWire: () => {
      player.sanity = Math.max(10.0, player.sanity - 4.0);
      game.vhsPulse = 1.0;
      addCameraTrauma(0.45);
      if (breakerStatusTitleEl) {
        breakerStatusTitleEl.className = '';
        breakerStatusTitleEl.textContent = 'CURTO-CIRCUITO! COMBINE COR E SÍMBOLO!';
      }
      showToast('CURTO-CIRCUITO! Combine a COR e o SÍMBOLO do fio.', 2.0);
    },
    onPowerRestored: () => {
      if (game.activeBreakerPanel === 'breaker_attic') game.genFixed.attic = true;
      else if (game.activeBreakerPanel === 'breaker_kitchen') game.genFixed.kitchen = true;
      const bothFixed = game.genFixed.kitchen && game.genFixed.attic;
      game.powerOnline = bothFixed;
      game.powerFlickerTimer = 1.35;
      game.outagesFixed += 1;
      texLib.setBreakerLedState(true, game.activeBreakerPanel);
      director.heat = Math.max(0, director.heat - 14.0);
      director.blackoutCooldown = 85;
      breakerOverlayEl.classList.remove('open');
      game.mode = 'PLAYING';
      game.awaitingClickRelock = true;
      relockBannerEl.classList.add('show');
      if (bothFixed) {
        showToast('AMBOS OS GERADORES LIGADOS (2/2)! Energia e trava elétrica liberadas!', 3.6);
      } else {
        const faltando = !game.genFixed.attic ? 'SÓTÃO (escada no fim do 2º andar)' : 'COZINHA';
        showToast(`GERADOR LIGADO (1/2)! Agora repare o Gerador do ${faltando}.`, 4.0);
      }
      updateHudBadges();
    }
  });

  function tripBreaker() {
    if (game.storyPhase !== 'ESCAPE_NIGHT' || !game.powerOnline) return;
    game.powerOnline = false;
    game.outageCount += 1;
    // Surges can knock one generator offline again if player lingers!
    const knockAttic = (game.outageCount % 2 === 0);
    if (knockAttic) game.genFixed.attic = false;
    else game.genFixed.kitchen = false;
    game.trippedBreakerId = knockAttic ? 'breaker_attic' : 'breaker_kitchen';
    game.vhsPulse = 1.0;
    addCameraTrauma(0.32);
    texLib.setBreakerLedState(false, game.trippedBreakerId);
    texLib.updateCrtCanvas(false, -1, 0);
    texLib.materials.crtScreen.emissiveIntensity = 0;
    const dev = knockAttic ? WORLD_MANIFEST.devices.breakerAttic : WORLD_MANIFEST.devices.breakerKitchen;
    audio.playBreakerThrow(false, dev.pos);
    showToast(`QUEDA DE ENERGIA! O ${dev.label} desarmou!`, 3.8);
    updateHudBadges();
  }

  function updateHudBadges() {
    const gDone = (game.genFixed.kitchen ? 1 : 0) + (game.genFixed.attic ? 1 : 0);
    if (game.storyPhase.startsWith('PROLOGUE')) {
      powerBadgeEl.textContent = 'ENERGIA: NORMAL (22:40)';
      powerBadgeEl.className = '';
      const swL = world.lightSwitches.get('switch_living');
      const swK = world.lightSwitches.get('switch_kitchen');
      const swM = world.lightSwitches.get('switch_master');
      const offCount = (!swL.isOn ? 1 : 0) + (!swK.isOn ? 1 : 0);
      if (game.storyPhase === 'PROLOGUE_ARRIVE') {
        objectiveEl.textContent = `APAGUE AS LUZES DO TÉRREO (SALA E COZINHA) ANTES DE SUBIR (${offCount}/2)`;
      } else if (game.storyPhase === 'PROLOGUE_GO_BED') {
        objectiveEl.textContent = 'VÁ ATÉ O QUARTO PRINCIPAL NO 2º ANDAR';
      } else if (game.storyPhase === 'PROLOGUE_BEDROOM_LIGHT') {
        objectiveEl.textContent = swM.isOn
          ? 'APAGUE A LUZ DO QUARTO E DEITE NA CAMA PARA DORMIR'
          : 'DEITE NA CAMA [E] PARA DORMIR';
      }
      chips.pantry.textContent = `LUZES TÉRREO: ${offCount}/2`;
      chips.pantry.className = offCount >= 2 ? 'key-chip unlocked' : 'key-chip';
      chips.study.textContent = swM.isOn ? 'LUZ QUARTO: ACESA' : 'LUZ QUARTO: APAGADA';
      chips.study.className = !swM.isOn ? 'key-chip unlocked' : 'key-chip';
      chips.master.textContent = 'DORMIR NA CAMA';
      chips.master.className = 'key-chip';
    } else if (game.storyPhase === 'WAKE_RADIO' || game.storyPhase === 'RADIO_SCARE') {
      powerBadgeEl.textContent = '03:33 · GERADORES DESLIGADOS';
      powerBadgeEl.className = 'outage';
      objectiveEl.textContent = !player.hasFlashlight
        ? '03:33 — O RÁDIO LIGOU SOZINHO! PEGUE A LANTERNA [E] NO CRIADO-MUDO'
        : '03:33 — O RÁDIO TOCA NO ESCRITÓRIO. VÁ DESLIGAR O RÁDIO [E]';
      chips.pantry.textContent = 'GERADORES: 0/2'; chips.pantry.className = 'key-chip';
      chips.study.textContent = 'MARTELO / TÁBUAS: 0/3'; chips.study.className = 'key-chip';
      chips.master.textContent = 'CHAVE DA PORTA'; chips.master.className = 'key-chip';
    } else {
      if (gDone === 2) {
        powerBadgeEl.textContent = 'GERADORES: 2/2 ONLINE';
        powerBadgeEl.className = '';
      } else {
        powerBadgeEl.textContent = `GERADORES: ${gDone}/2 (COZINHA & SÓTÃO)`;
        powerBadgeEl.className = 'outage';
      }
      chips.pantry.textContent = `GERADORES: ${gDone}/2`;
      chips.pantry.className = gDone === 2 ? 'key-chip unlocked' : (gDone === 1 ? 'key-chip held' : 'key-chip');
      chips.study.textContent = player.hasHammer ? `TÁBUAS: ${game.planksRemoved}/3 (MARTELO OK)` : `MARTELO / TÁBUAS: ${game.planksRemoved}/3`;
      chips.study.className = game.planksRemoved >= 3 ? 'key-chip unlocked' : (player.hasHammer ? 'key-chip held' : 'key-chip');
      chips.master.textContent = player.unlockedLocks.master ? 'PORTA DESTRANCADA' : (player.keys.master ? 'CHAVE NA MÃO!' : 'CHAVE (VASCULHE MÓVEIS)');
      chips.master.className = player.unlockedLocks.master ? 'key-chip unlocked' : (player.keys.master ? 'key-chip held' : 'key-chip');

      if (gDone < 2) objectiveEl.textContent = `LIGUE OS 2 GERADORES (COZINHA E SÓTÃO: ${gDone}/2) E PROCURE O MARTELO E A CHAVE`;
      else if (game.planksRemoved < 3) objectiveEl.textContent = player.hasHammer ? `ARRANQUE AS 3 TÁBUAS DA PORTA DA FRENTE COM O MARTELO (${game.planksRemoved}/3)` : 'PROCURE O MARTELO NOS MÓVEIS PARA ARRANCAR AS TÁBUAS DA PORTA';
      else if (!player.keys.master) objectiveEl.textContent = 'VASCULHE GAVETAS, ARMÁRIOS E BAÚS (INCL. SÓTÃO/PORÃO) PARA ACHAR A CHAVE DA PORTA';
      else objectiveEl.textContent = 'CORRA PARA A PORTA DA FRENTE, DESTRANQUE E FUJA DA CASA!';
    }
    notesCountEl.textContent = `NOTAS LIDAS: ${game.notesRead.size} / ${WORLD_MANIFEST.notes.length}`;
  }

  function requestPointerLockSafe() {
    if (!glCanvas.requestPointerLock) return;
    try {
      const p = glCanvas.requestPointerLock();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (game.mode === 'PLAYING') {
            game.awaitingClickRelock = true;
            relockBannerEl.classList.add('show');
          }
        });
      }
    } catch {
      if (game.mode === 'PLAYING') {
        game.awaitingClickRelock = true;
        relockBannerEl.classList.add('show');
      }
    }
  }

  function exitPointerLockSafe(guardMode) {
    const tok = ++game.lockTransitionToken;
    game.lockTransitionGuard = guardMode;
    if (document.pointerLockElement && document.exitPointerLock) {
      try { document.exitPointerLock(); } catch {}
    }
    const tid = window.setTimeout(() => {
      ResourceRegistry.timers.delete(tid);
      if (game.lockTransitionToken === tok) game.lockTransitionGuard = null;
    }, 220);
    ResourceRegistry.addTimer(tid);
  }

  function showMenu(kind) {
    keysDown.clear();
    player.isMoving = false; player.isSprinting = false; player.hoverTarget = null;
    game.awaitingClickRelock = false;
    if (document.pointerLockElement) exitPointerLockSafe(kind);
    breakerOverlayEl.classList.remove('open');
    noteModalEl.classList.remove('open');
    journalModalEl.classList.remove('open');
    relockBannerEl.classList.remove('show');
    reticleDotEl.className = '';
    promptEl.className = '';
    menuModalEl.classList.remove('hidden');
    menuStatsEl.classList.remove('show');
    menuTitleEl.className = 'menu-title';

    const fmtSec = (sec) => {
      const m = String(Math.floor(sec / 60)).padStart(2, '0');
      const s = String(Math.floor(sec % 60)).padStart(2, '0');
      return `${m}:${s}`;
    };
    statTimeEl.textContent = fmtSec(game.survivalSeconds);
    const curBest = records[settings.difficulty];
    statBestEl.textContent = curBest !== null ? fmtSec(curBest) : '--:--';
    statNotesEl.textContent = `${game.notesRead.size} / ${WORLD_MANIFEST.notes.length}`;
    statOutagesEl.textContent = String(game.outagesFixed);
    statBanishesEl.textContent = String(game.banishCount || 0);
    const searchedCount = world.drawersList.reduce((acc, dr) => acc + (dr.searched ? 1 : 0), 0);
    statDrawersEl.textContent = `${searchedCount} / ${world.drawersList.length}`;

    introOverlayEl.classList.remove('active');
    eyelidsEl.style.opacity = '0';
    if (kind === 'TITLE') {
      game.mode = 'TITLE';
      hudRoot.classList.add('hidden');
      menuLetterEl.classList.remove('hidden');
      menuKickerEl.textContent = '14 DE OUTUBRO DE 1970 · CASA Nº 742, BLACKPINE';
      menuTitleEl.textContent = 'O ALUGUEL VAZIO';
      menuDescEl.textContent = 'Você alugou esta casa antiga de 1970 para morar tranquilo por uns tempos. Na primeira noite, tudo parece acolhedor e normal... até o relógio marcar 03:33 da manhã.';
      btnPlay.style.display = 'inline-block'; btnPlay.textContent = 'ENTRAR NA CASA';
      btnResume.style.display = 'none'; btnRestart.style.display = 'none'; btnMenu.style.display = 'none';
    } else if (kind === 'PAUSED') {
      menuLetterEl.classList.add('hidden');
      game.mode = 'PAUSED';
      audio.setPausedDuck(true);
      menuKickerEl.textContent = 'FITA PAUSADA // 1970';
      menuTitleEl.textContent = 'PAUSADO';
      menuDescEl.textContent = 'Mouse liberado com segurança. Clique em CONTINUAR para voltar para a casa.';
      btnPlay.style.display = 'none'; btnResume.style.display = 'inline-block'; btnRestart.style.display = 'inline-block'; btnMenu.style.display = 'inline-block';
    } else if (kind === 'GAME_OVER') {
      menuLetterEl.classList.add('hidden');
      game.mode = 'GAME_OVER';
      audio.setPausedDuck(true);
      menuKickerEl.textContent = 'CONTRATO ENCERRADO // INQUILINO #12 DESAPARECIDO';
      menuTitleEl.textContent = 'VOCÊ NÃO SOBREVIVEU';
      menuTitleEl.classList.add('death');
      menuDescEl.textContent = 'Sua sanidade colapsou após os ataques da entidade. Fique sempre pronto para puxar a lanterna [F] e apontar direto no rosto dela no segundo em que ela aparecer!';
      menuStatsEl.classList.add('show');
      btnPlay.style.display = 'none'; btnResume.style.display = 'none'; btnRestart.style.display = 'inline-block'; btnMenu.style.display = 'inline-block';
    } else if (kind === 'VICTORY') {
      let isNewRecord = false;
      const diff = settings.difficulty;
      if (records[diff] === null || game.survivalSeconds < records[diff]) {
        records[diff] = Math.round(game.survivalSeconds);
        saveRecords();
        isNewRecord = true;
      }
      statBestEl.textContent = fmtSec(records[diff]);
      menuLetterEl.classList.add('hidden');
      game.mode = 'VICTORY';
      audio.setPausedDuck(true);
      menuKickerEl.textContent = isNewRecord
        ? `NOVO RECORDE (${diff === 'NIGHTMARE' ? 'PESADELO' : 'NORMAL'}) · PORTA ABERTA`
        : `FUGA CONCLUÍDA (${diff === 'NIGHTMARE' ? 'PESADELO' : 'NORMAL'}) · CASA Nº 742`;
      menuTitleEl.textContent = 'VOCÊ ESCAPOU DA CASA';
      menuTitleEl.classList.add('victory');
      menuDescEl.textContent = 'A última tábua cai no chão e a chave gira na fechadura. A porta pesada se abre para a chuva fria de 1970 e você corre para longe da Casa nº 742 sem olhar para trás.';
      menuStatsEl.classList.add('show');
      btnPlay.style.display = 'none'; btnResume.style.display = 'none'; btnRestart.style.display = 'inline-block'; btnMenu.style.display = 'inline-block';
    }
  }

  function softResetState(startImmediately = true) {
    ResourceRegistry.clearAllTimers();
    keysDown.clear();
    game.lockTransitionGuard = null;
    game.lockTransitionToken++;
    game.victoryTimerId = 0;

    player.pos.set(WORLD_MANIFEST.player.spawn.x, WORLD_MANIFEST.player.spawn.y, WORLD_MANIFEST.player.spawn.z);
    player.yaw = WORLD_MANIFEST.player.spawn.yaw; player.pitch = WORLD_MANIFEST.player.spawn.pitch;
    player.floorZone = WORLD_MANIFEST.player.spawn.y >= 3.0 ? 'FLOOR_2' : 'FLOOR_1';
    player.crouchToggled = false; player.crouchAlpha = 0; player.isCrouched = false;
    player.eyeY = player.pos.y + WORLD_MANIFEST.player.standEye;
    player.smoothEyeY = player.eyeY;
    player.headTopY = player.pos.y + WORLD_MANIFEST.player.standTop;
    player.stamina = 100; player.staminaRegenDelay = 0; player.staminaIdleTimer = 2.5; player.exhausted = false;
    player.sanity = 100;
    player.hasFlashlight = false; player.flashlightOn = false; player.battery = 100; player.spareBatteries = 0;
    player.keys.pantry = player.keys.study = player.keys.master = false;
    player.unlockedLocks.pantry = player.unlockedLocks.study = player.unlockedLocks.master = false;
    player.stepAccum = 0; player.headBob = 0; player.bobWeight = 0; player.breathPhase = 0; player.exhaustAlpha = 0;
    player.mouseDeltaX = 0; player.mouseDeltaY = 0;
    player.vmLagYaw = 0; player.vmLagPitch = 0; player.vmVelYaw = 0; player.vmVelPitch = 0; player.vmSprintAlpha = 0;
    player.cameraTrauma = 0; player.strafeRoll = 0;
    player.isMoving = false; player.isSprinting = false; player.hoverTarget = null;
    player.hiding.active = false; player.hiding.phase = 'NONE'; player.hiding.doorObj = null; player.hiding.peekLean = 0;
    vmGroup.visible = false;
    hideMaskEl.classList.remove('active'); hideHintEl.classList.remove('show');
    reticleDotEl.className = ''; promptEl.className = '';
    toastTimer = 0; toastEl.classList.remove('show');
    eyelidsEl.style.opacity = '0';

    game.powerOnline = true; game.trippedBreakerId = 'breaker_kitchen'; game.powerFlickerTimer = 0;
    game.outageCount = 0; game.outagesFixed = 0; game.banishCount = 0;
    game.intro.timer = 0; game.intro.phase = 0; game.intro.wokeRadio = false;
    stalkerAI.difficulty = settings.difficulty;
    journalModalEl.classList.remove('open');
    game.radioOn = false; game.radioFreq = 91.4;
    game.notesRead.clear(); game.survivalSeconds = 0; game.vhsPulse = 0;
    game.crtUpdateAccum = 0; game.lastVigBucket = -1;
    game.dangerSmooth = 0; game.scareSplitSmooth = 0; game.visualBeatPhase = 0;
    game.lastDangerBucket = -1; game.lastChromaBucket = -1;
    dangerVigEl.style.opacity = '0';
    chromaEdgeEl.style.opacity = '0';
    hudRoot.style.textShadow = '';
    game.awaitingClickRelock = false;
    relockBannerEl.classList.remove('show');
    activeCaptions.length = 0; renderCaptions();
    camera.fov = settings.fov; camera.updateProjectionMatrix();

    for (const d of world.doorsList) {
      d.angle = 0; d.targetAngle = 0; d.openRatio = 0; d.isOpen = false;
      d.bolted = !!d.startsBolted;
      if (d.cellarBoltMesh) d.cellarBoltMesh.position.z = d.width * 0.78;
      d.angularVel = 0; d.rattleTimer = 0; d.pinchBlockedThisFrame = false; d.ignoreCollision = false; d.latchedUntil = 0; d.cooldown = 0;
      d.pivot.rotation.y = 0; d.pivot.updateMatrixWorld(true);
    }
    const exitIt = world.interactables.get('D_F1_EXIT');
    if (exitIt) exitIt.enabled = true;
    for (const devId of ['crt_tv', 'study_radio', 'breaker_kitchen', 'breaker_garage', 'breaker_attic', 'laundry_washer', 'garage_gate']) {
      const it = world.interactables.get(devId);
      if (it && it.ref) it.ref.cooldown = 0;
    }
    world.washerObj.running = false;
    world.washerObj.group.position.copy(world.washerObj.basePos);
    world.garageGateObj.lift = 0; world.garageGateObj.vel = 0; world.garageGateObj.heaving = false;
    world.garageGateObj.group.position.y = world.garageGateObj.baseY;
    // Randomly hide the 1 Master Key & 1 Claw Hammer deep inside the 18 searchable drawers/chests (majority EMPTY!)
    const keyCandidates = world.drawersList.filter((d) => d.pool === 'key');
    const hamCandidates = world.drawersList.filter((d) => d.pool === 'hammer');
    const chosenKeyDr = keyCandidates[(Math.random() * keyCandidates.length) | 0] || world.drawersList[world.drawersList.length - 1];
    let chosenHamDr = hamCandidates[(Math.random() * hamCandidates.length) | 0] || world.drawersList[8];
    if (chosenHamDr === chosenKeyDr) chosenHamDr = hamCandidates.find((d) => d !== chosenKeyDr) || world.drawersList[8];

    for (const dr of world.drawersList) {
      dr.slide = 0; dr.vel = 0; dr.targetSlide = 0; dr.isOpen = false; dr.cooldown = 0;
      dr.searched = false; dr.contains = null;
      dr.group.position.set(...dr.basePos);
    }
    chosenKeyDr.contains = 'key_master';
    chosenHamDr.contains = 'hammer';

    if (world.basementPendulum) {
      world.basementPendulum.thetaX = 0.06; world.basementPendulum.thetaZ = 0.04;
      world.basementPendulum.omegaX = 0.18; world.basementPendulum.omegaZ = -0.10;
    }
    world.radioDialMat.emissiveIntensity = 0;
    for (const b of world.exitBoltMeshes) {
      b.mesh.position.x = 1.25 * 0.74;
      b.mat.color.setHex(0x8a2822); b.mat.emissive.setHex(0x4a0e0a);
    }
    game.planksRemoved = 0;
    player.hasHammer = false;
    game.genFixed.kitchen = false; game.genFixed.attic = false;
    game.scareFaceTimer = 0;
    scareFaceEl.style.opacity = '0';
    for (const pl of world.exitPlankMeshes) pl.visible = false;
    for (const sw of world.lightSwitches.values()) {
      sw.isOn = true; sw.toggle.rotation.x = -0.45; sw.ledMat.color.setHex(0xffd27a);
      const it = world.interactables.get(sw.id); if (it) it.enabled = true;
    }
    const bedIt = world.interactables.get('master_bed'); if (bedIt) bedIt.enabled = false;

    for (const w of world.windowsList) {
      w.isOpen = false; w.slide = 0; w.targetSlide = 0; w.cooldown = 0;
      w.sash.position.y = w.baseY; w.sash.updateMatrixWorld(true);
    }
    for (const p of world.paintingsList) {
      p.state = 'HUNG'; p.velY = 0; p.rotX = 0;
      p.group.position.copy(p.basePos); p.group.rotation.set(0, p.rotY, 0);
    }
    for (const pk of world.pickupsMap.values()) {
      pk.collected = false;
      if (pk.hiddenInDrawer) {
        pk.group.visible = false; pk.hitProxy.layers.set(1);
        const it = world.interactables.get(pk.id); if (it) it.enabled = false;
      } else {
        pk.group.visible = true; pk.hitProxy.layers.set(0);
        const it = world.interactables.get(pk.id); if (it) it.enabled = true;
      }
    }
    texLib.setBreakerLedState(true);
    texLib.updateCrtCanvas(false, -1, 0);
    texLib.materials.crtScreen.emissiveIntensity = 0;
    world.lights.tungstenPool[3].color.setHex(0xffaa52);
    world.lights.tungstenPool[3].intensity = 0;
    world.lights.tungstenPool[3].distance = 11.5;
    world.lights.tungstenPool[3].decay = 1.80;
    world.lights.flashlightSpot.intensity = 0;

    breakerGame.reset();
    breakerOverlayEl.classList.remove('open');
    noteModalEl.classList.remove('open');
    director.reset();
    stalkerAI.reset();
    apparitions.reset();
    winSilhouette.reset();
    audio.resetForNewRun();

    if (startImmediately === 'PROLOGUE') {
      // Phase 1: Arriving at the bright, cozy, normal 1970s house — Front Door swings open behind you as you step in!
      game.storyPhase = 'PROLOGUE_ARRIVE';
      game.powerOnline = true;
      player.pos.set(0.00, 0.00, 6.45);
      player.yaw = 0.0; player.pitch = -0.02;
      player.floorZone = 'FLOOR_1';
      director.prevFloorZone = 'FLOOR_1';
      player.eyeY = WORLD_MANIFEST.player.standEye;
      player.smoothEyeY = player.eyeY;
      player.headTopY = WORLD_MANIFEST.player.standTop;
      const exitD = world.doorsMap.get('D_F1_EXIT');
      if (exitD) { exitD.angle = exitD.openAngle * 0.72; exitD.targetAngle = 0; exitD.isOpen = false; exitD.pivot.rotation.y = exitD.angle; }
      audio.playDoor([0, 1.0, 7.5], 'close');
      menuModalEl.classList.add('hidden');
      introOverlayEl.classList.remove('active');
      eyelidsEl.style.opacity = '0';
      hudRoot.classList.remove('hidden');
      game.mode = 'PLAYING';
      requestPointerLockSafe();
      updateHudBadges();
      showToast('Você entrou na casa nova (1970). Apague as luzes da Sala e da Cozinha antes de subir!', 4.6);
    } else if (startImmediately) {
      // Quick Restart jumps straight to 03:33 AM Nightmare!
      enterNightmare0333(true);
    } else {
      game.storyPhase = 'PROLOGUE_ARRIVE';
      updateHudBadges();
      showMenu('TITLE');
    }
  }

  function enterNightmare0333(directRestart = false) {
    game.storyPhase = directRestart ? 'ESCAPE_NIGHT' : 'WAKE_RADIO';
    game.powerOnline = false;
    game.genFixed.kitchen = false; game.genFixed.attic = false;
    texLib.setBreakerLedState(false, 'breaker_kitchen');
    texLib.setBreakerLedState(false, 'breaker_attic');
    texLib.setBreakerLedState(true, 'breaker_garage');
    // Board up the Front Exit Door with 3 heavy wooden planks!
    for (const pl of world.exitPlankMeshes) pl.visible = true;
    for (const sw of world.lightSwitches.values()) {
      sw.isOn = false; sw.toggle.rotation.x = 0.45; sw.ledMat.color.setHex(0x282420);
      const it = world.interactables.get(sw.id); if (it) it.enabled = false;
    }
    const bedIt = world.interactables.get('master_bed'); if (bedIt) bedIt.enabled = false;
    player.pos.set(-5.45, 3.50, 0.30);
    player.yaw = 1.28; player.pitch = -0.14;
    player.floorZone = 'FLOOR_2';
    director.prevFloorZone = 'FLOOR_2';
    player.eyeY = 3.50 + WORLD_MANIFEST.player.standEye;
    player.smoothEyeY = player.eyeY;
    player.headTopY = 3.50 + WORLD_MANIFEST.player.standTop;
    const w5 = world.windowsList.find((w) => w.id === 'W5_MASTER_W');
    if (w5) { w5.isOpen = true; w5.targetSlide = w5.maxSlide; }
    game.radioOn = true; game.radioFreq = 91.4;
    game.survivalSeconds = 0;
    menuModalEl.classList.add('hidden');
    introOverlayEl.classList.remove('active');
    eyelidsEl.style.opacity = '0';
    hudRoot.classList.remove('hidden');
    game.mode = 'PLAYING';
    if (directRestart) {
      director.stage = 1; director.heat = 22;
      requestPointerLockSafe();
      showToast('03:33 — Pegue a Lanterna [E], ligue os 2 Geradores (Cozinha e Sótão), ache o Martelo e a Chave!', 4.8);
    } else {
      game.awaitingClickRelock = true; relockBannerEl.classList.add('show');
      audio.playRadioRelayClick(WORLD_MANIFEST.devices.radio.pos, true);
      showToast('03:33 — O rádio ligou sozinho no Escritório... Pegue a Lanterna [E] e vá desligar.', 4.8);
    }
    updateHudBadges();
  }

  function finishIntroCutscene(fromSkip = false) {
    if (game.mode !== 'INTRO_CUTSCENE') return;
    introOverlayEl.classList.remove('active');
    introYearEl.style.opacity = '0';
    introSubtitleEl.style.opacity = '0';
    introSkipEl.style.opacity = '0';
    eyelidsEl.style.opacity = '0';
    enterNightmare0333(false);
    if (fromSkip) requestPointerLockSafe();
  }

  function abortOrPauseBreaker() {
    if (breakerGame.completing) {
      breakerGame.completing = false;
      breakerGame.hooks.onPowerRestored();
      showMenu('PAUSED');
      return;
    }
    breakerGame.abortDrag();
    breakerOverlayEl.classList.remove('open');
    showMenu('PAUSED');
  }

  const keysDown = new Set();
  const handleAppDeactivate = () => {
    keysDown.clear();
    if (game.mode === 'WIRE_REPAIR') abortOrPauseBreaker();
    else if (game.mode === 'PLAYING') showMenu('PAUSED');
  };
  window.addEventListener('blur', handleAppDeactivate);
  document.addEventListener('visibilitychange', () => { if (document.hidden) handleAppDeactivate(); });

  document.addEventListener('pointerlockchange', () => {
    const locked = (document.pointerLockElement === glCanvas);
    if (locked) {
      game.awaitingClickRelock = false;
      relockBannerEl.classList.remove('show');
    } else {
      keysDown.clear();
      const wasGuarded = !!game.lockTransitionGuard;
      game.lockTransitionGuard = null;
      game.lockTransitionToken++;
      if (game.mode === 'PLAYING' && !wasGuarded) showMenu('PAUSED');
    }
  });
  document.addEventListener('pointerlockerror', () => {
    if (game.mode === 'PLAYING') {
      game.awaitingClickRelock = true;
      relockBannerEl.classList.add('show');
    }
  });

  glCanvas.addEventListener('click', () => {
    audio.unlockFromGesture();
    if (game.mode === 'PLAYING' && document.pointerLockElement !== glCanvas) {
      requestPointerLockSafe();
    }
  });

  document.addEventListener('mousemove', (e) => {
    if (game.mode !== 'PLAYING' || document.pointerLockElement !== glCanvas) return;
    if (game.storyPhase === 'RADIO_SCARE') return;
    if (player.hiding.phase === 'ENTERING' || player.hiding.phase === 'EXITING') return;
    const dx = clamp(e.movementX || 0, -120, 120);
    const dy = clamp(e.movementY || 0, -120, 120);
    const s = 0.0021 * settings.sens;
    player.yaw -= dx * s;
    player.pitch -= dy * s;
    player.mouseDeltaX += dx * s;
    player.mouseDeltaY += dy * s;
    if (player.hiding.active && player.hiding.doorObj) {
      const hy = player.hiding.doorObj.hideYaw;
      let diff = player.yaw - hy;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      player.yaw = hy + clamp(diff, -0.52, 0.52);
      player.pitch = clamp(player.pitch, -0.38, 0.38);
    } else {
      player.pitch = clamp(player.pitch, -1.4835, 1.4835);
    }
  });

  window.addEventListener('wheel', (e) => {
    if (game.mode !== 'PLAYING' || player.hiding.phase !== 'NONE') return;
    if (player.hoverTarget && player.hoverTarget.entry.type === 'radio') {
      tuneRadio(e.deltaY > 0 ? -0.4 : 0.4);
    }
  }, { passive: true });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (audio.ctx && audio.ctx.state === 'suspended') audio.unlockFromGesture();
    const code = e.code;
    if (game.mode === 'INTRO_CUTSCENE') {
      if ((code === 'Space' || code === 'Escape' || code === 'Enter') && game.intro.timer >= 2.0) {
        e.preventDefault();
        finishIntroCutscene(true);
      }
      return;
    }
    if (code === 'Escape') {
      if (game.mode === 'WIRE_REPAIR') { e.preventDefault(); abortOrPauseBreaker(); }
      else if (game.mode === 'NOTE') { e.preventDefault(); closeNoteModal(false); }
      else if (game.mode === 'JOURNAL') { e.preventDefault(); closeJournalModal(false); }
      else if (game.mode === 'PLAYING' && document.pointerLockElement !== glCanvas) { e.preventDefault(); showMenu('PAUSED'); }
      return;
    }
    if (game.mode === 'NOTE') {
      if (code === 'KeyE') { e.preventDefault(); closeNoteModal(false); }
      return;
    }
    if (game.mode === 'JOURNAL') {
      if (code === 'Tab' || code === 'KeyJ') { e.preventDefault(); closeJournalModal(false); }
      return;
    }
    if (game.mode !== 'PLAYING' || game.storyPhase === 'RADIO_SCARE') return;
    if ((code === 'Tab' || code === 'KeyJ') && player.hiding.phase === 'NONE') {
      e.preventDefault();
      openJournalModal();
      return;
    }

    keysDown.add(code);
    if (code === 'KeyC' && player.hiding.phase === 'NONE') { player.crouchToggled = !player.crouchToggled; audio.playClothRustle(0.14); }
    else if (code === 'KeyF') { toggleFlashlight(); }
    else if (code === 'KeyR') { reloadBattery(); }
    else if (code === 'KeyE') { handleInteractPress(); }
  });

  window.addEventListener('keyup', (e) => { keysDown.delete(e.code); });

  btnPlay.addEventListener('click', () => { audio.unlockFromGesture(); softResetState('PROLOGUE'); });
  btnResume.addEventListener('click', () => {
    audio.unlockFromGesture();
    menuModalEl.classList.add('hidden');
    hudRoot.classList.remove('hidden');
    game.mode = 'PLAYING';
    audio.setPausedDuck(false);
    requestPointerLockSafe();
  });
  btnRestart.addEventListener('click', () => { audio.unlockFromGesture(); softResetState(true); });
  btnMenu.addEventListener('click', () => { audio.unlockFromGesture(); softResetState(false); });
  btnNoteClose.addEventListener('click', () => closeNoteModal(true));
  btnJournalClose.addEventListener('click', () => closeJournalModal(true));
  btnBreakerAbort.addEventListener('click', () => abortOrPauseBreaker());

  function openJournalModal() {
    keysDown.clear();
    player.isMoving = false; player.isSprinting = false; player.hoverTarget = null;
    game.awaitingClickRelock = false; relockBannerEl.classList.remove('show');
    audio.playNoteRustle();

    const gDone = (game.genFixed.kitchen ? 1 : 0) + (game.genFixed.attic ? 1 : 0);
    const searchedCount = world.drawersList.reduce((acc, dr) => acc + (dr.searched ? 1 : 0), 0);
    const pills = [
      [`GERADORES: ${gDone}/2`, gDone >= 2],
      [`MARTELO: ${player.hasHammer ? 'OK' : 'FALTA'}`, player.hasHammer],
      [`TÁBUAS: ${game.planksRemoved}/3`, game.planksRemoved >= 3],
      [`CHAVE MESTRA: ${player.keys.master ? 'OK' : 'FALTA'}`, player.keys.master],
      [`MÓVEIS: ${searchedCount}/${world.drawersList.length}`, searchedCount >= world.drawersList.length],
      [`ENTIDADES BANIDAS: ${game.banishCount || 0}`, (game.banishCount || 0) > 0]
    ];
    journalProgressEl.innerHTML = '';
    for (const [label, ok] of pills) {
      const sp = document.createElement('span');
      sp.className = ok ? 'journal-pill ok' : 'journal-pill';
      sp.textContent = label;
      journalProgressEl.appendChild(sp);
    }

    journalListEl.innerHTML = '';
    let firstUnlocked = null;
    const selectNote = (nt, btnEl) => {
      for (const ch of journalListEl.children) ch.classList.remove('active');
      if (btnEl) btnEl.classList.add('active');
      journalNoteMetaEl.textContent = nt.meta;
      journalNoteTitleEl.textContent = nt.title;
      journalNoteTextEl.textContent = nt.body;
    };
    WORLD_MANIFEST.notes.forEach((nt, idx) => {
      const unlocked = game.notesRead.has(nt.id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = unlocked ? 'journal-item' : 'journal-item locked';
      b.textContent = unlocked ? `#${idx + 1} · ${nt.title}` : `#${idx + 1} · ??? (Não encontrada)`;
      if (unlocked) {
        if (!firstUnlocked) firstUnlocked = { nt, b };
        b.addEventListener('click', () => { audio.playNoteRustle(); selectNote(nt, b); });
      }
      journalListEl.appendChild(b);
    });
    if (firstUnlocked) {
      selectNote(firstUnlocked.nt, firstUnlocked.b);
    } else {
      journalNoteMetaEl.textContent = 'NENHUMA NOTA COLETADA AINDA';
      journalNoteTitleEl.textContent = 'Arquivo do Inquilino';
      journalNoteTextEl.textContent = 'Explore a Casa nº 742 (Hall, Sala, Cozinha, Jantar, Lavanderia, Garagem, Porão e 2º Andar) para coletar as 9 notas e relê-las aqui.';
    }

    journalModalEl.classList.add('open');
    game.mode = 'JOURNAL';
    exitPointerLockSafe('JOURNAL');
  }

  function closeJournalModal(fromClick) {
    journalModalEl.classList.remove('open');
    game.mode = 'PLAYING';
    if (fromClick) requestPointerLockSafe();
    else { game.awaitingClickRelock = true; relockBannerEl.classList.add('show'); }
  }

  function closeNoteModal(fromClick) {
    noteModalEl.classList.remove('open');
    game.mode = 'PLAYING';
    if (fromClick) requestPointerLockSafe();
    else { game.awaitingClickRelock = true; relockBannerEl.classList.add('show'); }
  }

  function toggleFlashlight() {
    if (!player.hasFlashlight) {
      showToast('Você ainda não pegou a lanterna — ela está no criado-mudo do Quarto Principal.', 2.6);
      return;
    }
    if (!player.flashlightOn && player.battery <= 0) {
      if (player.spareBatteries > 0) {
        player.spareBatteries -= 1; player.battery = 65.0;
        audio.playBatteryReload();
        showToast('Pilha reserva recarregada automaticamente (+65%)', 2.0);
      } else {
        audio.playFlashlightClick(false);
        showToast('Bateria da lanterna acabou! Procure pilhas na Cozinha, Banheiro, Garagem ou Porão.', 2.6);
        return;
      }
    }
    player.flashlightOn = !player.flashlightOn;
    audio.playFlashlightClick(player.flashlightOn);
  }

  function reloadBattery() {
    if (!player.hasFlashlight) return;
    if (player.spareBatteries <= 0) { showToast('Sem pilhas reservas no inventário.', 1.8); return; }
    if (player.battery >= 90) { showToast('A bateria da lanterna já está quase cheia.', 1.6); return; }
    player.spareBatteries -= 1;
    player.battery = Math.min(100, player.battery + 65.0);
    audio.playBatteryReload();
    showToast(`Pilha trocada (+65%) · Restam: ${player.spareBatteries}`, 2.0);
  }

  function tuneRadio(deltaMHz) {
    game.radioOn = true;
    game.radioFreq = Math.round(clamp(game.radioFreq + deltaMHz, 88.0, 108.0) * 10) / 10;
    const clues = {
      91.4: '91.4 MHz: "...estática forte e música country antiga ecoando pela casa..."',
      96.8: '96.8 MHz: "...repare o Gerador da Cozinha e o Gerador do Sótão..."',
      101.6: '101.6 MHz: "...ache o martelo nos móveis para arrancar as 3 tábuas da porta..."',
      106.2: '106.2 MHz: "...a chave da porta principal está escondida em um baú ou gaveta..."'
    };
    for (const [f, msg] of Object.entries(clues)) {
      if (Math.abs(game.radioFreq - parseFloat(f)) <= 0.25) { showToast(msg, 3.4); return true; }
    }
    return false;
  }

  function startClosetEnter(doorObj) {
    if (player.hiding.phase !== 'NONE') return;
    player.crouchToggled = false; player.isCrouched = false;
    player.isMoving = false; player.isSprinting = false; player.hoverTarget = null;
    player.hiding.phase = 'ENTERING'; player.hiding.doorObj = doorObj; player.hiding.t = 0;
    player.hiding.startPos.copy(player.pos);
    player.hiding.targetPos.set(...doorObj.interiorPos);
    player.hiding.savedExit.set(...doorObj.safeExitPos);
    player.hiding.startYaw = player.yaw; player.hiding.startPitch = player.pitch;
    doorObj.ignoreCollision = true;
    doorObj.targetAngle = doorObj.openAngle;
    audio.playDoor(doorObj.center, 'open');
  }

  function startClosetExit() {
    if (player.hiding.phase !== 'HIDDEN' || !player.hiding.doorObj) return;
    const doorObj = player.hiding.doorObj;
    player.hiding.phase = 'EXITING'; player.hiding.active = false; player.hiding.t = 0; player.hiding.peekLean = 0;
    player.hiding.startPos.copy(player.pos);
    player.hiding.targetPos.copy(player.hiding.savedExit);
    doorObj.ignoreCollision = true;
    doorObj.targetAngle = doorObj.openAngle;
    hideMaskEl.classList.remove('active'); hideHintEl.classList.remove('show');
    audio.playDoor(doorObj.center, 'open');
  }

  function forceExitClosetImmediate() {
    if (!player.hiding.doorObj) return;
    const d = player.hiding.doorObj;
    player.pos.copy(player.hiding.savedExit);
    player.hiding.active = false; player.hiding.phase = 'NONE'; player.hiding.doorObj = null; player.hiding.peekLean = 0;
    player.crouchToggled = false; player.isCrouched = false; player.crouchAlpha = 0;
    player.eyeY = player.pos.y + WORLD_MANIFEST.player.standEye;
    player.smoothEyeY = player.eyeY;
    player.headTopY = player.pos.y + WORLD_MANIFEST.player.standTop;
    d.ignoreCollision = false;
    hideMaskEl.classList.remove('active'); hideHintEl.classList.remove('show');
  }

  function handleInteractPress() {
    if (player.hiding.phase === 'HIDDEN') { startClosetExit(); return; }
    if (player.hiding.phase !== 'NONE' || !player.hoverTarget) return;
    const { entry } = player.hoverTarget;
    const nowSec = performance.now() * 0.001;

    if (entry.type === 'light_switch') {
      const sw = entry.ref;
      sw.isOn = !sw.isOn;
      sw.toggle.rotation.x = sw.isOn ? -0.45 : 0.45;
      sw.ledMat.color.setHex(sw.isOn ? 0xffd27a : 0x282420);
      audio.playFlashlightClick(sw.isOn);
      const swL = world.lightSwitches.get('switch_living');
      const swK = world.lightSwitches.get('switch_kitchen');
      const swM = world.lightSwitches.get('switch_master');
      if (game.storyPhase === 'PROLOGUE_ARRIVE' && !swL.isOn && !swK.isOn) {
        game.storyPhase = 'PROLOGUE_GO_BED';
        const bedIt = world.interactables.get('master_bed'); if (bedIt) bedIt.enabled = true;
        showToast('Luzes do térreo apagadas! Agora vá até o Quarto Principal no 2º andar.', 3.8);
      } else if (sw.id === 'switch_master' && !sw.isOn && (game.storyPhase === 'PROLOGUE_GO_BED' || game.storyPhase === 'PROLOGUE_BEDROOM_LIGHT')) {
        game.storyPhase = 'PROLOGUE_BEDROOM_LIGHT';
        const bedIt = world.interactables.get('master_bed'); if (bedIt) bedIt.enabled = true;
        showToast('Luz do quarto apagada. Interaja com a cama [E] para dormir.', 3.4);
      }
      updateHudBadges();
    } else if (entry.type === 'bed_sleep') {
      const swM = world.lightSwitches.get('switch_master');
      if (swM && swM.isOn) {
        showToast('Apague a luz do quarto no interruptor [E] antes de dormir!', 2.8);
        return;
      }
      // Transition into Black Screen -> 03:33 AM -> Haunted Radio Wake-up!
      keysDown.clear(); player.isMoving = false; player.isSprinting = false; player.hoverTarget = null;
      game.mode = 'INTRO_CUTSCENE';
      game.storyPhase = 'SLEEP_333';
      game.intro.timer = 0;
      game.intro.wokeRadio = false;
      hudRoot.classList.add('hidden');
      eyelidsEl.style.opacity = '1';
      introOverlayEl.classList.add('active');
      introYearEl.textContent = '03:33';
      introYearEl.style.opacity = '0';
      introSubtitleEl.textContent = '';
      introSubtitleEl.style.opacity = '0';
      introSkipEl.style.opacity = '0';
      exitPointerLockSafe('INTRO_CUTSCENE');
    } else if (entry.type === 'pickup') {
      const pk = entry.ref;
      if (pk.collected) return;
      pk.collected = true; pk.group.visible = false; entry.enabled = false;
      pk.hitProxy.layers.set(1);
      if (pk.type === 'flashlight') {
        player.hasFlashlight = true; player.flashlightOn = true; vmGroup.visible = true;
        audio.playFlashlightClick(true);
        showToast('Lanterna obtida! Aperte [F] para ligar/desligar rapidamente.', 3.2);
        updateHudBadges();
      } else if (pk.type === 'hammer') {
        player.hasHammer = true;
        audio.playPickup(true);
        showToast('MARTELO DE UNHA ENCONTRADO! Use na Porta da Frente para arrancar as 3 tábuas!', 3.8);
        updateHudBadges();
      } else if (pk.type === 'key') {
        player.keys.master = true;
        audio.playPickup(true);
        showToast('CHAVE DA PORTA PRINCIPAL ENCONTRADA!', 3.8);
        updateHudBadges();
      } else if (pk.type === 'battery') {
        player.spareBatteries = Math.min(4, player.spareBatteries + 1);
        audio.playPickup(false);
        showToast(`Pilha reserva coletada (+65% com [R]) · Guardadas: ${player.spareBatteries}`, 2.6);
      }
    } else if (entry.type === 'note') {
      const nt = entry.ref;
      game.notesRead.add(nt.id);
      updateHudBadges();
      audio.playNoteRustle();
      keysDown.clear();
      player.isMoving = false; player.isSprinting = false; player.hoverTarget = null;
      game.awaitingClickRelock = false; relockBannerEl.classList.remove('show');
      noteMetaEl.textContent = nt.meta; noteTitleEl.textContent = nt.title; noteBodyEl.textContent = nt.body;
      noteModalEl.classList.add('open');
      game.mode = 'NOTE';
      exitPointerLockSafe('NOTE');
    } else if (entry.type === 'door') {
      const d = entry.ref;
      if (d.cooldown > nowSec) return;
      d.cooldown = nowSec + 0.25;
      if (d.bolted) {
        d.bolted = false;
        d.rattleTimer = 0.22;
        if (d.cellarBoltMesh) d.cellarBoltMesh.position.z = d.width * 0.62;
        audio.playCellarDoor(d.center, true);
        showToast('Tranca de ferro do Porão aberta — aperte [E] novamente para abrir a porta.', 2.6);
        return;
      }
      if (d.latchedUntil > nowSec) {
        d.rattleTimer = 0.34;
        audio.playDoor(d.center, 'locked');
        showToast('Algo está segurando a porta pelo outro lado... aguarde!', 2.0);
        return;
      }
      d.isOpen = !d.isOpen;
      d.targetAngle = d.isOpen ? d.openAngle : 0;
      if (d.isCellar) audio.playCellarDoor(d.center, false);
      else audio.playDoor(d.center, d.isOpen ? 'open' : 'close');
      if (game.storyPhase === 'ESCAPE_NIGHT') stalkerAI.alertNoise(d.center[0], d.center[1], d.center[2], d.isCellar ? 10.5 : 7.0, director.stage);
    } else if (entry.type === 'closet') {
      startClosetEnter(entry.ref);
    } else if (entry.type === 'drawer') {
      const dr = entry.ref;
      if (dr.cooldown > nowSec) return;
      dr.cooldown = nowSec + 0.32;
      dr.isOpen = !dr.isOpen;
      dr.targetSlide = dr.isOpen ? dr.maxTravel : 0;
      audio.playDrawerSlide(dr.basePos, dr.mat === 'metalRust');
      if (dr.isOpen && !dr.searched) {
        dr.searched = true;
        if (dr.contains) {
          const pk = world.pickupsMap.get(dr.contains);
          if (pk && !pk.collected) {
            const ox = dr.basePos[0] + dr.slideDir[0] * (dr.maxTravel * 0.85);
            const oy = dr.basePos[1] + dr.size[1] * 0.5 + 0.03;
            const oz = dr.basePos[2] + dr.slideDir[2] * (dr.maxTravel * 0.85);
            pk.group.position.set(ox, oy, oz);
            pk.group.visible = true;
            pk.hitProxy.layers.set(0);
            const pit = world.interactables.get(pk.id); if (pit) pit.enabled = true;
            audio.playPickup(true);
            showToast(`Algo brilhou dentro de ${dr.name}! Pegue com [E]!`, 3.4);
          }
        } else {
          showToast(`${dr.name}: vazio... nada aqui dentro.`, 2.0);
        }
      }
    } else if (entry.type === 'washer') {
      const wo = entry.ref;
      if (wo.cooldown > nowSec) return;
      wo.cooldown = nowSec + 0.45;
      if (!game.powerOnline) { showToast('A máquina de lavar está sem energia.', 2.0); return; }
      wo.running = !wo.running;
      audio.playFlashlightClick(wo.running);
      if (wo.running) {
        showToast('Máquina de lavar chacoalhando alto na Lavanderia!', 2.4);
        if (game.storyPhase === 'ESCAPE_NIGHT') stalkerAI.alertNoise(wo.basePos.x, wo.basePos.y, wo.basePos.z, 17.0, director.stage);
      } else {
        showToast('Máquina de lavar desligada.', 1.8);
      }
    } else if (entry.type === 'garage_gate') {
      const gg = entry.ref;
      if (gg.cooldown > nowSec) return;
      gg.cooldown = nowSec + 0.65;
      gg.heaving = true; gg.timer = 0; gg.vel = 0.72;
      audio.playGarageGateRattle(WORLD_MANIFEST.devices.garageGate.pos);
      addCameraTrauma(0.26, WORLD_MANIFEST.devices.garageGate.pos);
      showToast('O portão basculante da garagem está enferrujado e trancado por fora.', 2.6);
    } else if (entry.type === 'exit_door') {
      const d = entry.ref;
      if (d.cooldown > nowSec) return;
      d.cooldown = nowSec + 0.40;
      if (game.storyPhase.startsWith('PROLOGUE')) {
        showToast('Você acabou de chegar. Apague as luzes do térreo e vá dormir no quarto primeiro.', 2.6);
        return;
      }
      // Step 1: Pry off the 3 nailed wooden planks using the Hammer!
      if (game.planksRemoved < 3) {
        if (!player.hasHammer) {
          d.rattleTimer = 0.28;
          audio.playDoor(d.center, 'locked');
          showToast(`A porta foi PREGADA com ${3 - game.planksRemoved} tábuas! Procure o MARTELO nos móveis!`, 3.2);
          return;
        }
        const plank = world.exitPlankMeshes[game.planksRemoved];
        if (plank) plank.visible = false;
        game.planksRemoved += 1;
        audio.playCellarDoor(d.center, true);
        addCameraTrauma(0.32, d.center);
        updateHudBadges();
        showToast(game.planksRemoved < 3 ? `Tábua arrancada com o martelo (${game.planksRemoved}/3)!` : 'Todas as 3 tábuas foram arrancadas!', 2.6);
        return;
      }
      // Step 2: Both Generators (Kitchen + Attic) must be ONLINE!
      if (!game.genFixed.kitchen || !game.genFixed.attic) {
        d.rattleTimer = 0.28;
        audio.playDoor(d.center, 'locked');
        const falt = (!game.genFixed.kitchen && !game.genFixed.attic) ? 'Cozinha e Sótão' : (!game.genFixed.attic ? 'Sótão' : 'Cozinha');
        showToast(`Trava elétrica sem energia! Ligue o(s) gerador(es): ${falt}.`, 3.2);
        return;
      }
      // Step 3: Unlock with the Single Well-Hidden Master Key!
      if (!player.keys.master) {
        d.rattleTimer = 0.28;
        audio.playDoor(d.center, 'locked');
        showToast('Falta a CHAVE DA PORTA PRINCIPAL! Vasculhe gavetas, armários e baús (inclusive no Sótão e Porão).', 3.4);
        return;
      }
      player.unlockedLocks.master = true;
      const bm = world.exitBoltMeshes[0];
      if (bm) { bm.mesh.position.x = 1.25 * 0.56; bm.mat.color.setHex(0xd8b154); bm.mat.emissive.setHex(0x4a380c); }
      audio.playLockTumbler(d.center);
      updateHudBadges();
      d.isOpen = true; d.targetAngle = d.openAngle; d.ignoreCollision = true; d.cooldown = Infinity;
      entry.enabled = false;
      keysDown.clear(); player.isMoving = false; player.isSprinting = false; player.hoverTarget = null;
      game.mode = 'ESCAPING';
      audio.playDoor(d.center, 'open');
      exitPointerLockSafe('VICTORY');
      game.victoryTimerId = window.setTimeout(() => {
        ResourceRegistry.timers.delete(game.victoryTimerId);
        game.victoryTimerId = 0;
        if (game.mode === 'ESCAPING') showMenu('VICTORY');
      }, 700);
      ResourceRegistry.addTimer(game.victoryTimerId);
    } else if (entry.type === 'window') {
      const w = entry.ref;
      if (w.cooldown > nowSec) return;
      w.cooldown = nowSec + 0.30;
      w.isOpen = !w.isOpen;
      w.targetSlide = w.isOpen ? w.maxSlide : 0;
      audio.playWindow([w.x, w.y, w.z], false);
      showToast(w.isOpen ? 'Janela aberta — vento frio da noite entra.' : 'Janela fechada.', 1.8);
    } else if (entry.type === 'crt') {
      if (entry.ref.cooldown > nowSec) return;
      entry.ref.cooldown = nowSec + 0.45;
      if (!game.powerOnline) { showToast('A TV está sem energia.', 1.8); return; }
      director.crtOn = !director.crtOn;
      if (!director.crtOn) {
        director.heat = Math.max(0, director.heat - 4.0);
        texLib.updateCrtCanvas(false, -1, nowSec);
        texLib.materials.crtScreen.emissiveIntensity = 0;
      } else {
        director.crtAnomalyIdx = (director.crtAnomalyIdx + 1) % 4;
        texLib.updateCrtCanvas(true, director.crtAnomalyIdx, nowSec);
      }
      audio.playFlashlightClick(director.crtOn);
    } else if (entry.type === 'radio') {
      if (entry.ref.cooldown > nowSec) return;
      entry.ref.cooldown = nowSec + 0.30;
      if (game.storyPhase === 'WAKE_RADIO') {
        // SCRIPTED 03:33 FIRST JUMPSCARE: Turn off radio -> instant screech -> look behind -> terrifying monster looms & vanishes!
        game.radioOn = false;
        audio.playRadioRelayClick(WORLD_MANIFEST.devices.radio.pos, false);
        game.storyPhase = 'RADIO_SCARE';
        game.storyTimer = 0;
        game.radioScareYawStart = player.yaw;
        game.radioScareYawTarget = player.yaw + Math.PI;
        keysDown.clear(); player.isMoving = false; player.isSprinting = false;
        // Place terrifying pale-faced entity right behind player in the Study!
        const bx = player.pos.x + Math.sin(player.yaw) * 2.15;
        const bz = player.pos.z + Math.cos(player.yaw) * 2.15;
        stalkerAI.pos.set(clamp(bx, 3.1, 7.2), 3.50, clamp(bz, -0.4, 6.2));
        stalkerAI.yaw = Math.atan2(player.pos.x - stalkerAI.pos.x, player.pos.z - stalkerAI.pos.z);
        stalkerAI.rig.root.position.copy(stalkerAI.pos);
        stalkerAI.rig.root.rotation.y = stalkerAI.yaw;
        stalkerAI.rig.root.visible = true;
        stalkerAI.active = true;
        stalkerAI.scareLightColor = 0xff1e14;
        stalkerAI.scareLightIntensity = 5.4;
        stalkerAI.jumpscareLightPos.set(stalkerAI.pos.x + Math.sin(stalkerAI.yaw) * 0.45, stalkerAI.pos.y + 1.85, stalkerAI.pos.z + Math.cos(stalkerAI.yaw) * 0.45);
        audio.playHorrorSting(1.0);
        triggerScareFaceFlash(0.42);
        addCameraTrauma(0.95);
        game.vhsPulse = 1.0;
        showToast('O QUE ERA AQUILO?!', 2.4);
        return;
      }
      if (!game.radioOn) {
        game.radioOn = true;
        audio.playRadioRelayClick(WORLD_MANIFEST.devices.radio.pos, true);
        const showedClue = tuneRadio(0);
        if (!showedClue) showToast(`Rádio AM LIGADO (${game.radioFreq.toFixed(1)} MHz)`, 2.4);
      } else {
        const stations = WORLD_MANIFEST.devices.radio.stations;
        const idx = stations.findIndex((f) => Math.abs(f - game.radioFreq) < 0.3);
        if (idx === stations.length - 1) {
          game.radioOn = false;
          audio.playRadioRelayClick(WORLD_MANIFEST.devices.radio.pos, false);
          showToast('Rádio AM desligado.', 1.8);
        } else {
          game.radioFreq = stations[(idx + 1) % stations.length];
          tuneRadio(0);
        }
      }
    } else if (entry.type === 'breaker') {
      if (entry.ref.cooldown > nowSec) return;
      entry.ref.cooldown = nowSec + 0.35;
      const panelId = entry.ref.id;
      if (game.storyPhase.startsWith('PROLOGUE')) {
        showToast('Os geradores estão funcionando perfeitamente agora.', 2.2);
        return;
      }
      if (stalkerAI.active) {
        showToast('A entidade está aqui! Afaste-a com a lanterna [F] antes de mexer no gerador!', 2.4);
        return;
      }
      const isAttic = panelId === 'breaker_attic';
      const isKitchen = panelId === 'breaker_kitchen';
      if (!isAttic && !isKitchen) {
        showToast('Sub-painel auxiliar intacto — repare o Gerador da Cozinha e o Gerador do Sótão!', 2.8);
        return;
      }
      if ((isAttic && game.genFixed.attic) || (isKitchen && game.genFixed.kitchen)) {
        audio.playWireSnap(true);
        showToast(isAttic ? 'Gerador do Sótão já está LIGADO!' : 'Gerador da Cozinha já está LIGADO!', 2.0);
        return;
      }
      const dev = isAttic ? WORLD_MANIFEST.devices.breakerAttic : WORLD_MANIFEST.devices.breakerKitchen;
      game.activeBreakerPanel = panelId;
      // Among Us Style Escalation: Generator 1 (Kitchen) = Tier 2 (4 wires + 3 breakers), Generator 2 (Attic) = Tier 3 (5 wires + 4 breakers + short decoy!)
      breakerGame.generateBoard(isAttic ? 3 : 2);
      keysDown.clear(); player.isMoving = false; player.isSprinting = false; player.hoverTarget = null;
      game.awaitingClickRelock = false; relockBannerEl.classList.remove('show');
      player.pos.set(...dev.standPos);
      player.yaw = dev.standYaw; player.pitch = -0.05;
      player.smoothEyeY = player.eyeY;
      game.mode = 'WIRE_REPAIR';
      breakerOverlayEl.classList.add('open');
      audio.playDoor(dev.pos, 'open');
      exitPointerLockSafe('WIRE_REPAIR');
    }
  }

  function formatPromptFor(hover) {
    if (!hover) return '';
    const { entry } = hover;
    if (entry.type === 'light_switch') return `[E] ${entry.ref.isOn ? 'Apagar' : 'Acender'} ${entry.ref.label}`;
    if (entry.type === 'bed_sleep') return '[E] Deitar na cama para dormir';
    if (entry.type === 'pickup') return `[E] Pegar ${entry.ref.label}`;
    if (entry.type === 'note') return `[E] Ler "${entry.ref.title}"`;
    if (entry.type === 'door') {
      if (entry.ref.bolted) return '[E] Abrir tranca de ferro do Porão';
      return `[E] ${entry.ref.isOpen ? 'Fechar' : 'Abrir'} porta`;
    }
    if (entry.type === 'closet') return '[E] Esconder-se no armário';
    if (entry.type === 'drawer') return `[E] ${entry.ref.isOpen ? 'Fechar' : 'Vasculhar'} ${entry.ref.name}`;
    if (entry.type === 'washer') return `[E] ${entry.ref.running ? 'Parar' : 'Ligar'} Máquina de Lavar`;
    if (entry.type === 'garage_gate') return '[E] Testar Portão da Garagem';
    if (entry.type === 'window') return `[E] ${entry.ref.isOpen ? 'Fechar' : 'Abrir'} Janela`;
    if (entry.type === 'crt') return `[E] ${director.crtOn ? 'Desligar' : 'Ligar'} TV de Tubo`;
    if (entry.type === 'radio') {
      if (game.storyPhase === 'WAKE_RADIO') return '[E] DESLIGAR O RÁDIO AM';
      return `[E] ${game.radioOn ? 'Mudar estação / Desligar' : 'Ligar'} Rádio AM (${game.radioFreq.toFixed(1)} MHz)`;
    }
    if (entry.type === 'breaker') {
      if (entry.ref.id === 'breaker_attic') return game.genFixed.attic ? '[E] Gerador do Sótão (LIGADO)' : '[E] REPARAR GERADOR DO SÓTÃO (AMONG US)';
      if (entry.ref.id === 'breaker_kitchen') return game.genFixed.kitchen ? '[E] Gerador da Cozinha (LIGADO)' : '[E] REPARAR GERADOR DA COZINHA (AMONG US)';
      return '[E] Sub-Painel da Garagem (Intacto)';
    }
    if (entry.type === 'exit_door') {
      if (game.storyPhase.startsWith('PROLOGUE')) return '[E] Porta da Frente (Trancada para a noite)';
      if (game.planksRemoved < 3) {
        return player.hasHammer
          ? `[E] Arrancar tábua com o Martelo (${game.planksRemoved}/3)`
          : `[E] Porta pregada (${3 - game.planksRemoved} tábuas) — Precisa do Martelo`;
      }
      if (!game.genFixed.kitchen || !game.genFixed.attic) return '[E] Trava Elétrica — Ligue os 2 Geradores (Cozinha e Sótão)';
      return player.keys.master ? '[E] Destrancar com a Chave e FUGIR!' : '[E] Porta Trancada — Encontre a Chave da Porta';
    }
    return '';
  }

  window.addEventListener('resize', () => { game.viewportDirty = true; });
  function syncViewport() {
    if (!game.viewportDirty) return;
    game.viewportDirty = false;
    const w = Math.max(1, window.innerWidth | 0);
    const h = Math.max(1, window.innerHeight | 0);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    vhsCanvas.width = Math.max(1, (w * 0.5) | 0);
    vhsCanvas.height = Math.max(1, (h * 0.5) | 0);
  }

  // Strict 7-Light GPU Pool Update + Voltage-Sag / Fluorescent Ballast Flicker + Swinging Bulb Sync
  const sortedFix = [...world.fixtureMeshes];
  let _sortPx = 0, _sortPy = 1.6, _sortPz = 0, _sortFloor = 0;
  function compareFixtureDist(a, b) {
    const offA = (a._swMul !== undefined && a._swMul <= 0.01) ? 80.0 : 0.0;
    const offB = (b._swMul !== undefined && b._swMul <= 0.01) ? 80.0 : 0.0;
    const fa = (a.floor !== _sortFloor) ? 9.5 : 0;
    const fb = (b.floor !== _sortFloor) ? 9.5 : 0;
    const da = Math.hypot(a.posVec.x - _sortPx, (a.posVec.y - _sortPy) * 2.1, a.posVec.z - _sortPz) + fa + offA;
    const db = Math.hypot(b.posVec.x - _sortPx, (b.posVec.y - _sortPy) * 2.1, b.posVec.z - _sortPz) + fb + offB;
    return da - db;
  }
  function updateLightingAndFX(dt, nowSec) {
    const { hemiLight, moonDirLight, flashlightSpot, tungstenPool } = world.lights;
    const flash = director.lightningFlash;

    // Animation Agent 1: Multi-stage power restoration surge & fluorescent ballast stutter
    let powerRestoreFlicker = 1.0;
    if (game.powerFlickerTimer > 0) {
      game.powerFlickerTimer = Math.max(0, game.powerFlickerTimer - dt);
      const p = 1.0 - game.powerFlickerTimer / 1.35;
      powerRestoreFlicker = p < 0.35
        ? ((Math.sin(nowSec * 64) > 0.2) ? 0.65 : 0.08)
        : (p < 0.72 ? ((Math.sin(nowSec * 42) > -0.25) ? 1.15 : 0.22) : 1.0);
    }

    const isPrologueBright = game.storyPhase.startsWith('PROLOGUE');
    const swL = world.lightSwitches.get('switch_living');
    const swK = world.lightSwitches.get('switch_kitchen');
    const swM = world.lightSwitches.get('switch_master');
    const gridMul = isPrologueBright ? 1.0 : (game.powerOnline ? powerRestoreFlicker : ((game.genFixed.kitchen || game.genFixed.attic) ? 0.35 : 0.0));
    for (let i = 0; i < world.fixtureMeshes.length; i++) {
      const fx = world.fixtureMeshes[i];
      let roomSw = 1.0;
      if (isPrologueBright) {
        if (fx.id === 'L_LIVING' && swL && !swL.isOn) roomSw = 0.0;
        if ((fx.id === 'L_KITCHEN' || fx.id === 'L_DINING') && swK && !swK.isOn) roomSw = 0.0;
        if (fx.id === 'L_MASTER' && swM && !swM.isOn) roomSw = 0.0;
      } else {
        if (fx.floor === 2 && !game.genFixed.attic) roomSw = 0.0;
        if (fx.floor <= 0 && !game.genFixed.kitchen) roomSw = 0.0;
      }
      fx._swMul = roomSw;
      const lit = (gridMul * fx.dipMul * roomSw) > 0.25;
      if (fx.type === 'fluorescent') fx.bulb.material = lit ? texLib.materials.fluorOn : texLib.materials.bulbOff;
      else fx.bulb.material = lit ? texLib.materials.bulbOn : texLib.materials.bulbOff;
      if (fx.halo) {
        fx.halo.visible = lit;
        fx.halo.material.opacity = lit ? clamp(0.36 * gridMul * fx.dipMul, 0.05, 0.45) : 0;
      }
    }
    if (world.emberSprite) {
      const ePulse = 0.62 + 0.26 * Math.sin(nowSec * 9.3) + 0.12 * Math.sin(nowSec * 23.1);
      world.emberSprite.material.opacity = ePulse;
      world.emberSprite.scale.set(0.92 + 0.08 * ePulse, 0.65 + 0.08 * ePulse, 1);
    }

    // Sort fixtures with hoisted zero-alloc comparator & strict floor isolation
    _sortPx = player.pos.x; _sortPy = player.eyeY; _sortPz = player.pos.z;
    const pFloor = player.pos.y < -1.5 ? -1 : (player.pos.y >= 6.4 ? 2 : (player.pos.y >= 2.8 ? 1 : 0));
    _sortFloor = pFloor;
    sortedFix.sort(compareFixtureDist);

    const scareGlow = stalkerAI.active && stalkerAI.scareLightIntensity > 0.05;
    const crtGlow = !scareGlow && (director.crtOn && game.powerOnline && Math.hypot(-8.35 - player.pos.x, 2.80 - player.pos.z) < 13.5 && pFloor === 0);
    const fixtureSlots = (scareGlow || crtGlow) ? 3 : 4;
    for (let i = 0; i < fixtureSlots; i++) {
      const fx = sortedFix[i], pl = tungstenPool[i];
      const crossSlabBlock = !fx || (Math.abs(pFloor - fx.floor) > 1) || (pFloor === -1 && fx.floor !== -1) || (pFloor === 2 && fx.floor !== 2);
      if (gridMul <= 0.01 || crossSlabBlock || (fx._swMul !== undefined && fx._swMul <= 0.01)) { pl.intensity = 0; continue; }
      pl.position.copy(fx.posVec);
      let osc = 0.94 + 0.04 * Math.sin(nowSec * 17.3 + fx.phase) + 0.02 * Math.sin(nowSec * 41.1 + fx.phase);
      if (fx.type === 'fluorescent') {
        const stutter = Math.sin(nowSec * 53.0 + fx.phase) * Math.sin(nowSec * 19.7 + fx.phase);
        if (stutter > 0.86) osc *= 0.25;
      }
      const dip = (fx.unstable && director.stage >= 1 && Math.sin(nowSec * 4.2 + fx.phase) > 0.92) ? 0.20 : 1.0;
      pl.color.setHex(fx.color);
      // Controlled dark 1970s falloff: Flashlight remains hero light while rooms stay readable (no black mud)
      const proMul = isPrologueBright ? 1.85 : 0.72;
      pl.intensity = fx.intensity * proMul * osc * dip * fx.dipMul * gridMul * (fx._swMul !== undefined ? fx._swMul : 1.0);
      pl.distance = fx.floor === -1 ? 8.8 : 10.8;
      pl.decay = 1.92;
    }

    const s3 = tungstenPool[3];
    if (scareGlow) {
      s3.position.copy(stalkerAI.jumpscareLightPos);
      s3.color.setHex(stalkerAI.scareLightColor);
      s3.intensity = stalkerAI.scareLightIntensity;
      s3.distance = 5.2; s3.decay = 1.85;
    } else if (crtGlow) {
      s3.position.set(-7.65, 1.02, 2.80);
      s3.color.setHex(0x80c6ff);
      s3.intensity = 1.65 + 0.35 * Math.sin(nowSec * 36);
      s3.distance = 7.2; s3.decay = 1.85;
    }

    // Agent 2: HERO 1970s TUNGSTEN FLASHLIGHT (high readable contrast against deep shadow floor)
    const lightActive = player.hasFlashlight && player.flashlightOn && player.battery > 0;
    if (lightActive) {
      let flick = 1.0;
      if (player.battery < 20.0) {
        const low = 1.0 - player.battery / 20.0;
        const w = 0.5 * Math.sin(nowSec * 23) + 0.3 * Math.sin(nowSec * 57.3) + 0.2 * Math.sin(nowSec * 113.7);
        flick = (w > 0.85 - 0.55 * low) ? 0.18 : (1.0 - 0.22 * low);
      }
      flashlightSpot.intensity = 7.4 * flick;
      flashlightSpot.distance = 23.5;
      flashlightSpot.angle = 0.43;
      flashlightSpot.penumbra = 0.48;
      flashlightSpot.decay = 1.45;
      flashlightSpot.position.copy(camera.position);
      const dir = FramePool.v3[0];
      camera.getWorldDirection(dir);
      const right = FramePool.v3[1].set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
      const up = FramePool.v3[2].set(0, 1, 0);
      dir.addScaledVector(right, clamp(player.vmLagYaw * 0.42, -0.14, 0.14));
      dir.addScaledVector(up, clamp(player.vmLagPitch * 0.42, -0.12, 0.12));
      dir.normalize();
      flashlightSpot.target.position.copy(camera.position).addScaledVector(dir, 6.0);
      flashlightSpot.target.updateMatrixWorld();

      vmVolCone.visible = true;
      const burnMix = stalkerAI.isBurning ? clamp(0.35 + stalkerAI.banishProgress * 0.65, 0, 1) : 0.0;
      volMat.uniforms.uIntensity.value = flick * (1.0 + burnMix * 0.45);
      volMat.uniforms.uTime.value = nowSec;
      volMat.uniforms.uBurn.value = burnMix;
      vmLensMat.color.setHex(burnMix > 0.1 ? 0x9ef6ff : 0xfff5dc);
    } else {
      flashlightSpot.intensity = 0;
      vmVolCone.visible = false;
      volMat.uniforms.uIntensity.value = 0;
      vmLensMat.color.setHex(0x1b1e22);
    }

    // Subtle metallic key/battery glint in true darkness so objectives remain discoverable
    texLib.materials.keyGlow.emissiveIntensity = 0.55 + 0.22 * Math.sin(nowSec * 3.4);
    texLib.materials.battBody.emissiveIntensity = 0.32 + 0.12 * Math.sin(nowSec * 2.8);

    // Controlled 1970s Celluloid Shadow Falloff (dark & atmospheric, never unreadable black mud)
    const baseDepth = clamp((-player.pos.y - 0.2) / 2.6, 0, 1);
    const extVis = 1.0 - 0.90 * baseDepth;
    const baseHemi = isPrologueBright ? 0.68 : (game.powerOnline ? lerp(0.155, 0.042, baseDepth) : lerp(0.055, 0.024, baseDepth));
    hemiLight.intensity = baseHemi + flash * 0.34 * extVis;
    scene.environmentIntensity = (isPrologueBright ? 0.88 : (game.powerOnline ? lerp(0.32, 0.12, baseDepth) : lerp(0.14, 0.075, baseDepth))) + flash * 0.24 * extVis;
    moonDirLight.intensity = (0.36 + flash * 4.5) * extVis;
    FramePool.colA.setHex(0x4a7496); FramePool.colB.setHex(0xd8eeff);
    moonDirLight.color.copy(FramePool.colA).lerp(FramePool.colB, flash * extVis);
    FramePool.colA.setHex(baseDepth > 0.5 ? 0x030507 : 0x060b11); FramePool.colB.setHex(0x1a2d40);
    scene.fog.color.copy(FramePool.colA).lerp(FramePool.colB, flash * 0.80 * extVis);
    scene.fog.density = (0.064 + 0.020 * baseDepth) - flash * 0.016 * extVis - (lightActive ? 0.006 : 0);
    renderer.toneMappingExposure = 1.08 + flash * 0.18 * extVis;

    world.radioDialMat.emissiveIntensity = game.radioOn ? 1.25 : 0.0;
    if (director.crtOn && game.powerOnline) {
      game.crtUpdateAccum += dt;
      if (game.crtUpdateAccum >= 1 / 18) {
        game.crtUpdateAccum %= (1 / 18);
        texLib.updateCrtCanvas(true, director.crtAnomalyIdx, nowSec);
      }
      texLib.materials.crtScreen.emissiveIntensity = 1.75 + 0.20 * Math.sin(nowSec * 31);
    } else {
      texLib.materials.crtScreen.emissiveIntensity = 0;
    }

    const { rainMesh, rainPos, rainCount, respawnRain, dustPoints, dustArr, dustCount } = world.fx;
    for (let i = 0; i < rainCount; i++) {
      const rx = (rainPos[i * 3] -= 2.4 * dt);
      const ry = (rainPos[i * 3 + 1] -= 15.5 * dt);
      const rz = (rainPos[i * 3 + 2] += 1.2 * dt);
      if (ry < -0.5 || (rx > -9.2 && rx < 16.8 && rz > -7.7 && rz < 7.7)) respawnRain(i, false);
      FramePool.m4[0].makeTranslation(rainPos[i * 3], rainPos[i * 3 + 1], rainPos[i * 3 + 2]);
      rainMesh.setMatrixAt(i, FramePool.m4[0]);
    }
    rainMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < dustCount; i++) {
      dustArr[i * 3] += Math.sin(nowSec * 0.4 + i) * 0.04 * dt;
      dustArr[i * 3 + 1] += 0.032 * dt;
      if (i % 5 === 0) { if (dustArr[i * 3 + 1] > -0.45) dustArr[i * 3 + 1] = -2.95; }
      else if (i % 5 === 1) { if (dustArr[i * 3 + 1] > 3.05) dustArr[i * 3 + 1] = 0.25; }
      else { if (dustArr[i * 3 + 1] > 6.5) dustArr[i * 3 + 1] = 0.25; }
    }
    dustPoints.geometry.attributes.position.needsUpdate = true;
    const clkAngle = director.clockReverseTimer > 0 ? (nowSec * 4.2) : -(nowSec * (Math.PI * 2 / 60));
    world.clockHand.rotation.z = clkAngle;
    if (world.clockHourPivot) world.clockHourPivot.rotation.z = clkAngle / 12.0 - 1.72;
  }

  const domCache = {
    recOn: -1, tapeSec: -1, zone: '', filled: -1, battLow: -1, battTxt: '', spareTxt: '',
    stmW: '', stmCls: '', stmTxt: '', stmOp: '', sanW: '', sanCls: '', sanTxt: '',
    retActive: -1, promptTxt: '', stealthTxt: '', stealthCls: ''
  };
  function updateHudAndVhs(dtGrain, dtSim, nowSec, combinedStress, aiInfo = null) {
    const recOn = (Math.floor(nowSec * 2) & 1);
    if (recOn !== domCache.recOn) { domCache.recOn = recOn; recDotEl.className = recOn ? 'rec-dot' : 'rec-dot off'; }
    const baseClk = game.storyPhase.startsWith('PROLOGUE') ? 81600 : 12780; // 22:40:00 no Prólogo -> 03:33:00 no Pesadelo!
    const tapeSec = baseClk + Math.floor(game.survivalSeconds);
    if (tapeSec !== domCache.tapeSec) {
      domCache.tapeSec = tapeSec;
      const hh = String(Math.floor(tapeSec / 3600) % 24).padStart(2, '0');
      const mm = String(Math.floor((tapeSec % 3600) / 60)).padStart(2, '0');
      const ss = String(tapeSec % 60).padStart(2, '0');
      tapeTimeEl.textContent = `${hh}:${mm}:${ss}`;
    }

    const rm = getRoomAt(player.pos.x, player.pos.y, player.pos.z);
    const zTxt = player.hiding.active ? `${rm.label} (ESCONDIDO)` : rm.label;
    if (zTxt !== domCache.zone) { domCache.zone = zTxt; zoneLabelEl.textContent = zTxt; }

    const filled = player.hasFlashlight ? Math.ceil(player.battery / 10) : 0;
    const battLow = player.battery < 20 ? 1 : 0;
    if (filled !== domCache.filled || battLow !== domCache.battLow) {
      domCache.filled = filled; domCache.battLow = battLow;
      for (let i = 0; i < 10; i++) battSegs[i].className = i < filled ? (battLow ? 'batt-cell low' : 'batt-cell on') : 'batt-cell';
    }
    const bTxt = !player.hasFlashlight ? 'SEM LANTERNA' : `${Math.ceil(player.battery)}%${player.flashlightOn ? ' LIG' : ' DESL'}`;
    if (bTxt !== domCache.battTxt) { domCache.battTxt = bTxt; battTextEl.textContent = bTxt; }
    const spTxt = player.spareBatteries > 0 ? `[R] x${player.spareBatteries}` : '';
    if (spTxt !== domCache.spareTxt) { domCache.spareTxt = spTxt; spareTextEl.textContent = spTxt; }

    const stmW = `${clamp(player.stamina, 0, 100).toFixed(0)}%`;
    if (stmW !== domCache.stmW) { domCache.stmW = stmW; stmFillEl.style.width = stmW; }
    const stmCls = player.exhausted ? 'bar-fill exhausted' : 'bar-fill';
    if (stmCls !== domCache.stmCls) { domCache.stmCls = stmCls; stmFillEl.className = stmCls; }
    const stmTxt = player.exhausted ? 'EXAUSTO' : `${Math.round(player.stamina)}%`;
    if (stmTxt !== domCache.stmTxt) { domCache.stmTxt = stmTxt; stmTextEl.textContent = stmTxt; }
    const stmOp = (player.staminaIdleTimer > 2.2 && !player.exhausted) ? '0.28' : '0.95';
    if (stmOp !== domCache.stmOp) { domCache.stmOp = stmOp; stmRowEl.style.opacity = stmOp; }

    const bpm = Math.round(audio.heartbeatBpm || (62 + 102 * combinedStress));
    const sanW = `${clamp(player.sanity, 0, 100).toFixed(0)}%`;
    if (sanW !== domCache.sanW) { domCache.sanW = sanW; sanFillEl.style.width = sanW; }
    const sanCls = player.sanity < 30 ? 'bar-fill crit' : (player.sanity < 62 ? 'bar-fill warn' : 'bar-fill');
    if (sanCls !== domCache.sanCls) { domCache.sanCls = sanCls; sanFillEl.className = sanCls; }
    const sanTxt = `${Math.round(player.sanity)}% · ${bpm} BPM`;
    if (sanTxt !== domCache.sanTxt) { domCache.sanTxt = sanTxt; sanTextEl.textContent = sanTxt; }

    let stLabel = 'FURTIVIDADE: NORMAL · [J] DIÁRIO';
    let stCls = '';
    if (player.hiding.active) {
      stLabel = player.flashlightOn ? 'ALERTA: LANTERNA ACESA NO ARMÁRIO!' : 'ESCONDIDO (SEGURO) · [J] DIÁRIO';
      stCls = player.flashlightOn ? 'loud' : 'quiet';
    } else if (player.isSprinting) {
      stLabel = 'RUÍDO ALTO (CORRENDO) · [J] DIÁRIO';
      stCls = 'loud';
    } else if (player.isCrouched) {
      stLabel = player.flashlightOn ? 'AGACHADO (LUZ VISÍVEL) · [J] DIÁRIO' : 'FURTIVO (SILENCIOSO) · [J] DIÁRIO';
      stCls = player.flashlightOn ? '' : 'quiet';
    }
    if (stLabel !== domCache.stealthTxt || stCls !== domCache.stealthCls) {
      domCache.stealthTxt = stLabel; domCache.stealthCls = stCls;
      stealthBadgeEl.textContent = stLabel;
      stealthBadgeEl.className = stCls;
    }

    const showPrompt = (game.mode === 'PLAYING' && player.hiding.phase === 'NONE' && !!player.hoverTarget) ? 1 : 0;
    const pTxt = showPrompt ? formatPromptFor(player.hoverTarget) : '';
    if (showPrompt !== domCache.retActive || pTxt !== domCache.promptTxt) {
      domCache.retActive = showPrompt; domCache.promptTxt = pTxt;
      reticleDotEl.className = showPrompt ? 'active' : '';
      promptEl.textContent = pTxt; promptEl.className = showPrompt ? 'show' : '';
    }

    // Diegetic flashlight counterplay only (loading bar completely removed per Part 3!)

    if (dtSim > 0) {
      if (toastTimer > 0) { toastTimer -= dtSim; if (toastTimer <= 0) toastEl.classList.remove('show'); }
      if (activeCaptions.length > 0) {
        let dirty = false;
        for (let i = activeCaptions.length - 1; i >= 0; i--) {
          activeCaptions[i].ttl -= dtSim;
          if (activeCaptions[i].ttl <= 0) { activeCaptions.splice(i, 1); dirty = true; }
        }
        if (dirty) renderCaptions();
      }
    }

    const D = clamp(combinedStress, 0, 1);
    const bucket = Math.round(D * 32);
    if (bucket !== game.lastVigBucket) {
      game.lastVigBucket = bucket;
      // Restrained edge vignette: clear central field, gentle peripheral framing
      const r0 = Math.round((0.54 - 0.10 * D) * 100);
      const rMid = Math.round((0.80 - 0.06 * D) * 100);
      const aMid = (0.09 + 0.13 * D).toFixed(2);
      const aEdge = clamp(0.34 + 0.18 * D, 0.34, 0.52).toFixed(2);
      const aScan = (settings.vhsMode === 'OFF' ? 0 : (settings.vhsMode === 'LOW' ? 0.014 : 0.024 + 0.026 * D)).toFixed(3);
      vignetteEl.style.backgroundImage =
        `radial-gradient(ellipse at center, rgba(0,0,0,0) ${r0}%, rgba(0,0,0,${aMid}) ${rMid}%, rgba(0,0,0,${aEdge}) 100%), ` +
        `repeating-linear-gradient(to bottom, transparent 0px, transparent 3px, rgba(0,0,0,${aScan}) 4px, rgba(0,0,0,${aScan}) 5px)`;
    }

    // Progressive organic crimson danger vignette + audio-synced heartbeat pulse
    const activePlay = (game.mode === 'PLAYING' || game.mode === 'WIRE_REPAIR' || game.mode === 'JUMPSCARE');
    const lowSanity = smoothstep(0.16, 0.90, 1.0 - player.sanity / 100.0);
    const aiThreat = aiInfo ? clamp(aiInfo.threat, 0, 1) : 0;
    const scareActive = (aiInfo && aiInfo.showCounter) ? 1.0 : 0.0;
    const strikeActive = (game.mode === 'JUMPSCARE' || stalkerAI.state === 'SCARE_STRIKE') ? 1.0 : 0.0;
    const targetDanger = activePlay
      ? clamp(Math.max(lowSanity * 0.84, aiThreat * 0.95, scareActive * 0.78, strikeActive), 0, 1)
      : (game.mode === 'GAME_OVER' ? 0.42 : 0.0);
    const dRate = targetDanger > game.dangerSmooth ? 7.5 : 2.8;
    game.dangerSmooth += (targetDanger - game.dangerSmooth) * (1 - Math.exp(-dtGrain * dRate));

    // Chromatic edge split ONLY during active scares / entity danger / shock pulses
    const targetSplit = activePlay
      ? clamp(Math.max(scareActive * (aiInfo.isBurning ? 0.50 : 0.85), strikeActive, game.vhsPulse * 0.75, aiThreat > 0.55 ? ((aiThreat - 0.55) / 0.45) * 0.60 : 0), 0, 1)
      : 0.0;
    const sRate = targetSplit > game.scareSplitSmooth ? 14.0 : 4.5;
    game.scareSplitSmooth += (targetSplit - game.scareSplitSmooth) * (1 - Math.exp(-dtGrain * sRate));

    const beatPeriod = 60 / Math.max(60, bpm);
    let beatU;
    if (audio.heartbeatStress > 0.22 && activePlay) {
      beatU = clamp(audio.heartbeatPhase / beatPeriod, 0, 1);
      game.visualBeatPhase = beatU;
    } else {
      game.visualBeatPhase = (game.visualBeatPhase + dtGrain / beatPeriod) % 1.0;
      beatU = game.visualBeatPhase;
    }
    const lub = Math.exp(-Math.pow((beatU - 0.05) / 0.065, 2));
    const dub = 0.62 * Math.exp(-Math.pow((beatU - 0.22) / 0.075, 2));
    const beatPulse = Math.max(lub, dub);

    const dangerOp = game.dangerSmooth > 0.01 ? clamp(game.dangerSmooth * (0.58 + 0.42 * beatPulse), 0, 0.96) : 0;
    const dangerBucket = Math.round(dangerOp * 200);
    if (dangerBucket !== game.lastDangerBucket) {
      game.lastDangerBucket = dangerBucket;
      if (dangerBucket <= 0) {
        dangerVigEl.style.opacity = '0';
      } else {
        const dScale = (1.032 - 0.036 * game.dangerSmooth * beatPulse).toFixed(4);
        dangerVigEl.style.opacity = (dangerBucket / 200).toFixed(3);
        dangerVigEl.style.transform = `scale(${dScale})`;
      }
    }

    const chromaBucket = game.scareSplitSmooth > 0.015 ? Math.round(game.scareSplitSmooth * 60) : 0;
    if (chromaBucket !== game.lastChromaBucket) {
      game.lastChromaBucket = chromaBucket;
      if (chromaBucket <= 0) {
        chromaEdgeEl.style.opacity = '0';
        hudRoot.style.textShadow = '';
      } else {
        const s = chromaBucket / 60;
        const px = (1.2 + 3.8 * s).toFixed(2);
        const blur = (14 + 24 * s).toFixed(1);
        const spread = (-2 - 4 * s).toFixed(1);
        const aR = (0.14 + 0.26 * s).toFixed(3);
        const aC = (0.11 + 0.22 * s).toFixed(3);
        chromaEdgeEl.style.opacity = '1';
        chromaEdgeEl.style.boxShadow =
          `inset ${px}px 0 ${blur}px ${spread}px rgba(235,34,24,${aR}), ` +
          `inset -${px}px 0 ${blur}px ${spread}px rgba(42,198,255,${aC})`;
        const hPx = (0.7 + 1.8 * s).toFixed(2);
        hudRoot.style.textShadow =
          `1px 1px 2px rgba(0,0,0,0.92), -${hPx}px 0 0 rgba(255,54,44,${(0.28 + 0.42 * s).toFixed(2)}), ${hPx}px 0 0 rgba(62,196,255,${(0.22 + 0.36 * s).toFixed(2)})`;
      }
    }

    if (game.scareFaceTimer > 0) {
      game.scareFaceTimer = Math.max(0, game.scareFaceTimer - dtGrain);
      const sf = clamp(game.scareFaceTimer / 0.42, 0, 1);
      const jx = (Math.random() - 0.5) * 28, jy = (Math.random() - 0.5) * 22;
      const sc = 1.08 + (1 - sf) * 0.24;
      scareFaceEl.style.opacity = String(clamp(sf * 1.15, 0, 0.96).toFixed(2));
      scareFaceEl.style.transform = `translate(${jx.toFixed(1)}px, ${jy.toFixed(1)}px) scale(${sc.toFixed(3)})`;
    } else if (scareFaceEl.style.opacity !== '0') {
      scareFaceEl.style.opacity = '0';
    }
    game.vhsPulse *= Math.exp(-dtGrain * 4.2);
    game.grainAccum += dtGrain;
    if (game.grainAccum >= 1 / 24) {
      game.grainAccum %= (1 / 24);
      game.grainFrame = (game.grainFrame + 1) & 1023;
      const w = vhsCanvas.width, h = vhsCanvas.height;
      vhsCtx.clearRect(0, 0, w, h);
      if (settings.vhsMode !== 'OFF' && grainFinePattern && grainCoarsePattern) {
        const scale = settings.vhsMode === 'LOW' ? 0.45 : 1.0;
        const f = game.grainFrame;
        const sx = (f & 1) ? -1 : 1;
        const sy = (f & 2) ? -1 : 1;
        // Layer 1: Fine 1970s silver-halide salt-and-pepper grain (192x192 tile, zero-alloc DOMMatrix)
        FramePool.grainMatrix.a = sx; FramePool.grainMatrix.b = 0;
        FramePool.grainMatrix.c = 0; FramePool.grainMatrix.d = sy;
        FramePool.grainMatrix.e = (f * 53) % 192;
        FramePool.grainMatrix.f = (f * 97) % 192;
        grainFinePattern.setTransform(FramePool.grainMatrix);
        vhsCtx.globalAlpha = scale * (0.075 + 0.10 * D + 0.09 * game.vhsPulse);
        vhsCtx.fillStyle = grainFinePattern;
        vhsCtx.fillRect(0, 0, w, h);

        // Layer 2: Subtle dark celluloid emulsion texture (clean readability, zero snow)
        FramePool.grainMatrixB.a = -sx; FramePool.grainMatrixB.b = 0;
        FramePool.grainMatrixB.c = 0; FramePool.grainMatrixB.d = sy;
        FramePool.grainMatrixB.e = (f * 109 + 41) % 256;
        FramePool.grainMatrixB.f = (f * 163 + 83) % 256;
        grainCoarsePattern.setTransform(FramePool.grainMatrixB);
        vhsCtx.globalAlpha = scale * (0.09 + 0.14 * D + 0.12 * game.vhsPulse);
        vhsCtx.fillStyle = grainCoarsePattern;
        vhsCtx.fillRect(0, 0, w, h);

        // Occasional 1970s vertical emulsion hair-scratch & splice dust during high stress/shock
        if (D > 0.35 || game.vhsPulse > 0.12) {
          const xScratch = ((f * 131 + ((nowSec * 37) | 0)) % w) | 0;
          const yStart = ((f * 71) % Math.max(1, h - 40)) | 0;
          const hScratch = 24 + ((f * 19 + game.vhsPulse * 60) % Math.max(24, h * 0.45)) | 0;
          vhsCtx.globalAlpha = scale * (0.09 + 0.18 * game.vhsPulse + 0.08 * D);
          vhsCtx.fillStyle = (f & 4) ? '#d9ccb4' : '#14100c';
          vhsCtx.fillRect(xScratch, yStart, 1, hScratch);
        }

        // Subtle peripheral chromatic dust ticks ONLY during active scares/danger
        if (game.scareSplitSmooth > 0.08) {
          const edgeSplit = 2 + ((game.scareSplitSmooth * 6) | 0);
          const yBand = ((f * 89 + ((nowSec * 120) | 0)) % h) | 0;
          vhsCtx.globalAlpha = 0.16 * game.scareSplitSmooth;
          vhsCtx.fillStyle = 'rgba(235,44,34,0.65)';
          vhsCtx.fillRect(0, yBand, Math.max(6, (w * 0.08) | 0), 2);
          vhsCtx.fillStyle = 'rgba(48,205,255,0.60)';
          vhsCtx.fillRect(w - Math.max(6, (w * 0.08) | 0) - edgeSplit, (yBand + 3) % h, Math.max(6, (w * 0.08) | 0), 2);
        }
        vhsCtx.globalAlpha = 1;
      }
    }
  }

  const directorState = {
    mode: 'TITLE', floorZone: 'FLOOR_1', powerOnline: true, keysCount: 0, hasFlashlight: false,
    battery: 100, spareBatteries: 0, playerPos: player.pos, playerYaw: 0, eyeY: 1.62,
    isMoving: false, isSprinting: false, isCrouched: false, isHiding: false
  };
  const directorHooks = {
    getMode: () => game.mode,
    onToast: (m, d = 3.2) => showToast(m, d),
    onTrauma: (amt, pos) => addCameraTrauma(amt, pos),
    onTripBreaker: () => tripBreaker(),
    onAutoRecoverPower: () => {
      game.powerOnline = true; game.powerFlickerTimer = 1.25;
      texLib.setBreakerLedState(true);
      audio.playBreakerThrow(true);
      showToast('Relé auxiliar religado — a luz volta piscando.', 3.0);
      updateHudBadges();
    },
    onCrtBoot: (msg) => {
      texLib.updateCrtCanvas(true, director.crtAnomalyIdx, performance.now() * 0.001);
      audio.playHorrorSting(0.30);
      showToast(msg || 'A TV da Sala de Estar ligou sozinha com estática...', 2.8);
    },
    onCrtOff: () => {
      texLib.updateCrtCanvas(false, -1, performance.now() * 0.001);
      texLib.materials.crtScreen.emissiveIntensity = 0;
      audio.playFlashlightClick(false);
    },
    onAutoTuneRadio: () => {
      game.radioOn = true;
      const st = WORLD_MANIFEST.devices.radio.stations;
      game.radioFreq = st[(Math.random() * st.length) | 0];
      audio.playRadioRelayClick(WORLD_MANIFEST.devices.radio.pos, true);
      showToast('O rádio AM de 1970 ligou sozinho no Escritório...', 2.8);
    }
  };
  const stalkerHooks = {
    onToast: (m, d = 2.8) => showToast(m, d),
    onTrauma: (amt, pos) => addCameraTrauma(amt, pos),
    onBanishSuccess: () => {
      game.banishCount = (game.banishCount || 0) + 1;
      player.sanity = Math.min(100, player.sanity + 12.0);
      director.heat = Math.max(0, director.heat - 16.0);
      game.vhsPulse = 0.85;
      addCameraTrauma(0.35);
      showToast('ENTIDADE DISSIPADA PELA LANTERNA! (+12% Sanidade)', 2.8);
    },
    onScareStrike: () => {
      keysDown.clear();
      player.isMoving = false; player.isSprinting = false; player.hoverTarget = null;
      if (game.mode === 'WIRE_REPAIR') {
        breakerGame.abortDrag();
        breakerOverlayEl.classList.remove('open');
      }
      game.mode = 'JUMPSCARE';
      const dmg = settings.difficulty === 'NIGHTMARE' ? 38.0 : 30.0;
      player.sanity = Math.max(0, player.sanity - dmg);
      game.vhsPulse = 1.0;
      triggerScareFaceFlash(0.55);
      addCameraTrauma(1.0);
      showToast(player.sanity <= 0 ? 'Sua sanidade colapsou!' : `TARDE DEMAIS! PUXE A LANTERNA [F] MAIS RÁPIDO! (-${dmg}% Sanidade)`, 3.0);
    },
    onScareStrikeFinished: () => {
      if (player.sanity <= 0) {
        showMenu('GAME_OVER');
      } else {
        game.mode = 'PLAYING';
        if (document.pointerLockElement !== glCanvas) {
          game.awaitingClickRelock = true;
          relockBannerEl.classList.add('show');
        }
      }
    }
  };
  const onApparitionBanish = () => {
    audio.playFlashlightClick(true);
    game.vhsPulse = 0.65;
    addCameraTrauma(0.24);
    showToast('Aparição sombria dissipada pela lanterna.', 2.0);
  };
  const onWinSilhouetteSlam = (win) => {
    if (!win.isOpen) return;
    win.isOpen = false; win.targetSlide = 0;
    audio.playWindow([win.x, win.y, win.z], true);
    addCameraTrauma(0.42, [win.x, win.y, win.z]);
    game.vhsPulse = 0.85;
  };
  const audioState = {
    mode: 'TITLE', playerPos: player.pos, eyeY: 1.62, playerYaw: 0, playerPitch: 0,
    isHiding: false, peekLean: 0, closetCrackMix: 0,
    windows: world.windowsList, openWindowsCount: 0,
    doorsMap: world.doorsMap, crtOn: false, radioOn: false, radioFreq: 91.4,
    washerOn: false, powerOnline: true, stalkerActive: false, stalkerPos: stalkerAI.pos,
    stalkerThreat: 0, combinedStress: 0, exhaustion: 0, silenceCut: false
  };
  const idleAiInfo = { threat: 0, dist: 99, los: false, closetCrackMix: 0 };
  const _stepPosArr = [0, 0, 0];

  let prevMs = performance.now();
  function tick(nowMs) {
    ResourceRegistry.rafId = requestAnimationFrame(tick);
    syncViewport();

    const rawDt = Math.max(0, (nowMs - prevMs) * 0.001);
    prevMs = nowMs;
    const dt = Math.min(rawDt, 0.05);
    const nowSec = nowMs * 0.001;

    const dtPlayer = (game.mode === 'PLAYING' && game.storyPhase !== 'RADIO_SCARE') ? dt : 0;
    const dtWorld = (game.mode === 'PLAYING' || game.mode === 'WIRE_REPAIR' || game.mode === 'JUMPSCARE') ? dt : 0;
    const dtSim = (game.mode === 'TITLE' || game.mode === 'ESCAPING') ? dt : dtWorld;

    if (dtPlayer === 0) { player.isMoving = false; player.isSprinting = false; }

    if (game.mode === 'TITLE') {
      // Atmospheric 1970s Main Menu: slow moody drift in dimly lit Living Room corner showing fireplace embers, CRT & rain window
      camera.position.set(-4.20 + Math.sin(nowSec * 0.16) * 0.35, 1.48 + Math.sin(nowSec * 0.28) * 0.04, 4.65 + Math.cos(nowSec * 0.14) * 0.25);
      camera.rotation.set(-0.03, 0.72 + Math.sin(nowSec * 0.12) * 0.12, 0, 'YXZ');
      if (Math.abs(camera.fov - settings.fov) > 0.05) { camera.fov = settings.fov; camera.updateProjectionMatrix(); }
      camera.updateMatrixWorld(true);
      updateLightingAndFX(dt, nowSec);
      updateHudAndVhs(dt, dt, nowSec, 0.16);
      renderer.render(scene, camera);
      return;
    }

    if (game.mode === 'INTRO_CUTSCENE') {
      const it = game.intro;
      it.timer += dt;
      if (it.timer >= 1.6) introSkipEl.style.opacity = '1';
      eyelidsEl.style.opacity = '1';
      if (it.timer < 1.3) {
        introYearEl.style.opacity = '0';
        introSubtitleEl.textContent = 'Você apaga as luzes e pega no sono...';
        introSubtitleEl.style.opacity = '1';
      } else if (it.timer < 3.6) {
        introYearEl.textContent = '03:33';
        introYearEl.style.opacity = '1';
        introSubtitleEl.textContent = 'O silêncio da casa é quebrado por um chiado no Escritório...';
        introSubtitleEl.style.opacity = '1';
        if (!it.wokeRadio && it.timer >= 2.2) {
          it.wokeRadio = true;
          game.radioOn = true; game.radioFreq = 91.4;
          audio.playRadioRelayClick(WORLD_MANIFEST.devices.radio.pos, true);
        }
      } else {
        finishIntroCutscene(false);
      }
      audioState.mode = 'PLAYING'; audioState.eyeY = 5.1;
      audioState.radioOn = game.radioOn; audioState.radioFreq = game.radioFreq;
      audioState.powerOnline = false; audioState.combinedStress = 0.20;
      audioState.silenceCut = (it.timer >= 0.8 && it.timer < 2.1);
      audio.update(dt, audioState);
      updateHudAndVhs(dt, dt, nowSec, 0.14);
      renderer.render(scene, camera);
      return;
    }

    /* ========================================================================
     * ANIMATION AGENT 1: DOORS (SPRING+RATTLE), GATE, DRAWERS, PENDULUM, CLOTH
     * ======================================================================== */
    const dtDoors = (dtWorld > 0 || game.mode === 'ESCAPING') ? dt : 0;
    if (dtDoors > 0) {
      if (game.mode === 'PLAYING' || game.mode === 'WIRE_REPAIR') game.survivalSeconds += dtWorld;
      const pMask = zoneToMask(player.floorZone);
      const rSq = WORLD_MANIFEST.player.radius * WORLD_MANIFEST.player.radius;

      // 1. Smooth spring-damped doors + locked rattle + anti-pinch OBB guard
      for (let i = 0; i < world.doorsList.length; i++) {
        const d = world.doorsList[i];
        if (d.rattleTimer > 0) {
          d.rattleTimer = Math.max(0, d.rattleTimer - dtDoors);
          d.pivot.rotation.y = d.angle + Math.sin(nowSec * 68) * 0.032 * (d.rattleTimer / 0.34);
          d.pivot.updateMatrixWorld(true);
        }
        const diff = d.targetAngle - d.angle;
        if (Math.abs(diff) > 0.002 || Math.abs(d.angularVel) > 0.008) {
          const prevAngle = d.angle;
          const k = d.isCellar ? 18.0 : 34.0;
          const damp = d.isCellar ? 7.8 : 10.6;
          d.angularVel += (diff * k - d.angularVel * damp) * dtDoors;
          const candAngle = clamp(prevAngle + d.angularVel * dtDoors, Math.min(0, d.openAngle) - 0.05, Math.max(0, d.openAngle) + 0.05);
          let blocked = false;
          if (player.hiding.phase === 'NONE' && !d.ignoreCollision && (d.floorMask & pMask) !== 0) {
            const oldD2 = doorLeafPenetrationSq(player.pos.x, player.pos.z, WORLD_MANIFEST.player.radius, d, prevAngle);
            const newD2 = doorLeafPenetrationSq(player.pos.x, player.pos.z, WORLD_MANIFEST.player.radius, d, candAngle);
            if (newD2 < rSq && newD2 < oldD2) blocked = true;
          }
          if (blocked) {
            d.angularVel = 0;
          } else {
            d.angle = candAngle;
            d.pivot.rotation.y = d.angle;
            d.pivot.updateMatrixWorld(true);
            d.openRatio = Math.abs(d.openAngle) > 0.01 ? clamp(Math.abs(d.angle / d.openAngle), 0, 1) : 0;
          }
        } else if (d.angle !== d.targetAngle) {
          d.angle = d.targetAngle; d.angularVel = 0;
          d.pivot.rotation.y = d.angle; d.pivot.updateMatrixWorld(true);
          d.openRatio = Math.abs(d.openAngle) > 0.01 ? clamp(Math.abs(d.angle / d.openAngle), 0, 1) : 0;
        }
      }

      // 2. Smooth sliding windows
      for (let i = 0; i < world.windowsList.length; i++) {
        const w = world.windowsList[i];
        const diff = w.targetSlide - w.slide;
        if (Math.abs(diff) > 0.002) {
          w.slide += Math.sign(diff) * Math.min(Math.abs(diff), dtDoors * 2.5);
          w.sash.position.y = w.baseY + w.slide;
          w.sash.updateMatrixWorld(true);
        } else if (w.slide !== w.targetSlide) {
          w.slide = w.targetSlide; w.sash.position.y = w.baseY + w.slide; w.sash.updateMatrixWorld(true);
        }
      }

      // 3. Interactive Drawers (spring-damped slide with subtle stop bounce)
      for (let i = 0; i < world.drawersList.length; i++) {
        const dr = world.drawersList[i];
        const diff = dr.targetSlide - dr.slide;
        if (Math.abs(diff) > 0.001 || Math.abs(dr.vel) > 0.005) {
          dr.vel += (diff * 46.0 - dr.vel * 12.2) * dtDoors;
          dr.slide = clamp(dr.slide + dr.vel * dtDoors, 0, dr.maxTravel + 0.02);
          dr.group.position.set(
            dr.basePos[0] + dr.slideDir[0] * dr.slide,
            dr.basePos[1],
            dr.basePos[2] + dr.slideDir[2] * dr.slide
          );
        }
      }

      // 4. Locked Garage Overhead Gate Heave & Clunk Animation
      const gg = world.garageGateObj;
      if (gg.heaving) {
        gg.timer += dtDoors;
        gg.vel += (-gg.lift * 95.0 - gg.vel * 11.0) * dtDoors;
        gg.lift = Math.max(0, gg.lift + gg.vel * dtDoors);
        if (gg.lift === 0 && gg.vel < 0) gg.vel = -gg.vel * 0.35;
        gg.group.position.y = gg.baseY + gg.lift;
        gg.group.position.z = 7.42 + Math.sin(nowSec * 75) * 0.008 * Math.max(0, 1 - gg.timer * 2.2);
        if (gg.timer > 0.58 && gg.lift < 0.002 && Math.abs(gg.vel) < 0.02) {
          gg.heaving = false; gg.lift = 0; gg.vel = 0;
          gg.group.position.y = gg.baseY; gg.group.position.z = 7.42;
        }
      }

      // 5. Laundry Washing Machine Unbalanced Vibration
      const wo = world.washerObj;
      if (wo.running && game.powerOnline) {
        wo.group.position.set(
          wo.basePos.x + Math.sin(nowSec * 46) * 0.007,
          wo.basePos.y + Math.abs(Math.sin(nowSec * 23)) * 0.005,
          wo.basePos.z + Math.cos(nowSec * 39) * 0.007
        );
      } else {
        wo.group.position.copy(wo.basePos);
      }

      // 6. Basement Hanging Bulb Real 2-Axis Damped Pendulum + Live PointLight Sync!
      const bp = world.basementPendulum;
      if (bp) {
        const subSteps = 2, h = dtDoors / subSteps;
        const gOverL = 9.81 / bp.cordLen;
        for (let s = 0; s < subSteps; s++) {
          const driveX = 0.08 * Math.sin(nowSec * 1.15);
          const driveZ = 0.05 * Math.cos(nowSec * 0.88);
          bp.omegaX += (-gOverL * Math.sin(bp.thetaX) - 0.24 * bp.omegaX + driveX) * h;
          bp.omegaZ += (-gOverL * Math.sin(bp.thetaZ) - 0.24 * bp.omegaZ + driveZ) * h;
          bp.thetaX = clamp(bp.thetaX + bp.omegaX * h, -0.58, 0.58);
          bp.thetaZ = clamp(bp.thetaZ + bp.omegaZ * h, -0.58, 0.58);
        }
        bp.pivot.rotation.set(bp.thetaX, 0, bp.thetaZ);
        const cosZ = Math.cos(bp.thetaZ);
        bp.posVec.set(
          bp.anchor[0] + Math.sin(bp.thetaZ) * bp.cordLen,
          bp.anchor[1] - Math.cos(bp.thetaX) * cosZ * bp.cordLen,
          bp.anchor[2] - Math.sin(bp.thetaX) * cosZ * bp.cordLen
        );
      }

      // 7. Window Curtains & Laundry Clothesline Multi-Sine Breeze Sway
      for (let i = 0; i < world.curtainsList.length; i++) {
        const c = world.curtainsList[i];
        const amp = c.baseAmp * (c.winRef && c.winRef.isOpen ? 4.2 : 1.0) * (1.0 + director.lightningFlash * 0.8);
        c.pivot.rotation.x = Math.sin(nowSec * 2.1 + c.phase) * amp + Math.sin(nowSec * 4.7 + c.phase * 1.7) * amp * 0.45;
        c.pivot.rotation.z = Math.cos(nowSec * 1.6 + c.phase) * amp * 0.5;
      }
    }

    /* ========================================================================
     * PLAYER KINEMATICS, DUAL STAIRS, COLLISION & FLASHLIGHT
     * ======================================================================== */
    if (dtPlayer > 0) {
      if (player.hiding.phase === 'ENTERING' || player.hiding.phase === 'EXITING') {
        player.hiding.t = Math.min(1, player.hiding.t + dtPlayer / 0.38);
        const s = smoothstep(0, 1, player.hiding.t);
        player.pos.lerpVectors(player.hiding.startPos, player.hiding.targetPos, s);
        player.crouchAlpha += (0 - player.crouchAlpha) * (1 - Math.exp(-12 * dtPlayer));
        player.eyeY = player.pos.y + lerp(WORLD_MANIFEST.player.standEye, WORLD_MANIFEST.player.crouchEye, player.crouchAlpha);
        player.smoothEyeY = player.eyeY;
        player.headTopY = player.pos.y + lerp(WORLD_MANIFEST.player.standTop, WORLD_MANIFEST.player.crouchTop, player.crouchAlpha);
        if (player.hiding.phase === 'ENTERING' && player.hiding.doorObj) {
          let dYaw = player.hiding.doorObj.hideYaw - player.hiding.startYaw;
          while (dYaw > Math.PI) dYaw -= Math.PI * 2;
          while (dYaw < -Math.PI) dYaw += Math.PI * 2;
          player.yaw = player.hiding.startYaw + dYaw * s;
          player.pitch = lerp(player.hiding.startPitch, 0, s);
        }
        if (player.hiding.t >= 1) {
          const d = player.hiding.doorObj;
          if (player.hiding.phase === 'ENTERING') {
            player.hiding.phase = 'HIDDEN'; player.hiding.active = true;
            player.yaw = d.hideYaw; player.pitch = 0; player.crouchAlpha = 0;
            player.eyeY = player.pos.y + WORLD_MANIFEST.player.standEye;
            player.smoothEyeY = player.eyeY;
            player.headTopY = player.pos.y + WORLD_MANIFEST.player.standTop;
            d.targetAngle = 0; d.isOpen = false;
            hideMaskEl.classList.add('active'); hideHintEl.classList.add('show');
            audio.playDoor(d.center, 'close');
          } else {
            player.hiding.phase = 'NONE'; player.hiding.active = false;
            d.targetAngle = 0; d.isOpen = false; d.ignoreCollision = false;
            player.hiding.doorObj = null;
          }
        }
      } else if (player.hiding.phase === 'HIDDEN') {
        player.isMoving = false; player.isSprinting = false;
        const wantPeek = keysDown.has('KeyW') || keysDown.has('ArrowUp');
        player.hiding.peekLean += ((wantPeek ? 1 : 0) - player.hiding.peekLean) * (1 - Math.exp(-10 * dtPlayer));
        player.stamina = Math.min(100, player.stamina + 18 * dtPlayer);
        if (player.exhausted && player.stamina >= 25) player.exhausted = false;
      } else {
        let ix = 0, iz = 0;
        if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) iz += 1;
        if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) iz -= 1;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) ix += 1;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) ix -= 1;
        const ilen = Math.hypot(ix, iz);
        player.isMoving = ilen > 0.01;
        if (ilen > 0) { ix /= ilen; iz /= ilen; }
        player.strafeRoll += ((-ix * 0.022) - player.strafeRoll) * (1 - Math.exp(-8.5 * dtPlayer));

        player.isCrouched = player.crouchToggled;
        player.crouchAlpha += ((player.isCrouched ? 1 : 0) - player.crouchAlpha) * (1 - Math.exp(-12 * dtPlayer));
        const eyeOff = lerp(WORLD_MANIFEST.player.standEye, WORLD_MANIFEST.player.crouchEye, player.crouchAlpha);
        const topOff = lerp(WORLD_MANIFEST.player.standTop, WORLD_MANIFEST.player.crouchTop, player.crouchAlpha);

        const shift = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
        const canSprint = shift && !player.isCrouched && player.crouchAlpha < 0.25 && !player.exhausted && player.stamina > 0 && player.isMoving;
        player.isSprinting = canSprint;
        let speed;
        if (canSprint) {
          speed = WORLD_MANIFEST.player.sprintSpeed;
          player.stamina = Math.max(0, player.stamina - 16.0 * dtPlayer);
          player.staminaRegenDelay = 0.40; player.staminaIdleTimer = 0;
          if (player.stamina <= 0) player.exhausted = true;
        } else {
          speed = lerp(WORLD_MANIFEST.player.walkSpeed, WORLD_MANIFEST.player.crouchSpeed, player.crouchAlpha);
          player.staminaRegenDelay = Math.max(0, player.staminaRegenDelay - dtPlayer);
          if (player.staminaRegenDelay <= 0) {
            const rate = (!player.isMoving || player.isCrouched) ? 24.0 : 17.0;
            player.stamina = Math.min(100, player.stamina + rate * dtPlayer);
            if (player.exhausted && player.stamina >= 22.0) player.exhausted = false;
          }
          if (player.stamina >= 99.5) player.staminaIdleTimer += dtPlayer;
          else player.staminaIdleTimer = 0;
        }

        const fwdX = -Math.sin(player.yaw), fwdZ = -Math.cos(player.yaw);
        const rgtX = Math.cos(player.yaw), rgtZ = -Math.sin(player.yaw);
        const vx = (fwdX * iz + rgtX * ix) * speed;
        const vz = (fwdZ * iz + rgtZ * ix) * speed;

        const nSteps = Math.max(1, Math.ceil((speed * dtPlayer) / 0.16));
        const subDt = dtPlayer / nSteps;
        for (let s = 0; s < nSteps; s++) {
          player.pos.x += vx * subDt;
          player.pos.z += vz * subDt;
          resolveCircleCollisions(player.pos, player.pos.y, player.pos.y + topOff, player.floorZone, WORLD_MANIFEST.player.radius, world.colliders, world.doorsList);
          const ez = stepElevationZone(player.pos.x, player.pos.z, player.pos.y, player.floorZone);
          player.floorZone = ez.zone;
          player.pos.y = ez.y;
        }
        player.eyeY = player.pos.y + eyeOff;
        player.headTopY = player.pos.y + topOff;

        // Animation Agent 2: Smooth exponential stair elevation damping (fast & responsive, zero vertical step snap!)
        const stairLerpRate = (player.floorZone === 'STAIRWELL' || player.floorZone === 'CELLAR_STAIR' || player.floorZone === 'ATTIC_STAIR') ? 13.5 : 18.0;
        player.smoothEyeY += (player.eyeY - player.smoothEyeY) * (1 - Math.exp(-stairLerpRate * dtPlayer));
        if (Math.abs(player.eyeY - player.smoothEyeY) > 1.2) player.smoothEyeY = player.eyeY;

        // Multi-gait Lissajous headbob & stride-locked surface footsteps
        const bobTarget = player.isMoving ? 1.0 : 0.0;
        player.bobWeight += (bobTarget - player.bobWeight) * (1 - Math.exp(-10.0 * dtPlayer));
        if (player.isMoving) {
          const gaitFreq = canSprint ? 11.4 : (player.isCrouched ? 5.2 : 8.2);
          player.headBob += dtPlayer * gaitFreq;
          const stride = canSprint ? 0.31 : (player.isCrouched ? 0.68 : 0.48);
          player.stepAccum += dtPlayer;
          if (player.stepAccum >= stride) {
            player.stepAccum = 0;
            const rm = getRoomAt(player.pos.x, player.pos.y, player.pos.z);
            _stepPosArr[0] = player.pos.x; _stepPosArr[1] = player.pos.y; _stepPosArr[2] = player.pos.z;
            audio.playFootstep(_stepPosArr, canSprint ? 'sprint' : (player.isCrouched ? 'crouch' : 'walk'), rm.surface, false);
            if (canSprint) stalkerAI.alertNoise(player.pos.x, player.pos.y, player.pos.z, 12.0, director.stage);
          }
        }
        // Exhausted heavy breathing sway
        const wantExh = (player.exhausted || player.stamina < 28) ? 1.0 : 0.0;
        player.exhaustAlpha += (wantExh - player.exhaustAlpha) * (1 - Math.exp(-3.5 * dtPlayer));
        player.breathPhase += dtPlayer * (2.6 + 2.4 * player.exhaustAlpha);
      }

      if (player.hasFlashlight && player.flashlightOn) {
        player.battery = Math.max(0, player.battery - 0.42 * dtPlayer);
        if (player.battery <= 0) {
          player.flashlightOn = false;
          audio.playFlashlightClick(false);
          showToast(player.spareBatteries > 0 ? 'Bateria acabou! Aperte [R] ou [F] para trocar a pilha.' : 'Bateria da lanterna acabou!', 2.8);
        }
      }
    }

    /* ========================================================================
     * ANIMATION AGENT 2: CAMERA HEADBOB, FLASHLIGHT INERTIA & TRAUMA SHAKE
     * ======================================================================== */
    const preStress = 1.0 - player.sanity / 100.0;
    if (dtSim > 0) {
      player.cameraTrauma = Math.max(0, player.cameraTrauma - 1.45 * dtSim);
      // Critically-damped flashlight turn lag spring (zeta=1.0, omega=15)
      const targetLagY = clamp(player.mouseDeltaX * 1.15, -0.22, 0.22);
      const targetLagP = clamp(player.mouseDeltaY * 1.15, -0.18, 0.18);
      player.mouseDeltaX = 0; player.mouseDeltaY = 0;
      const wSpring = 15.0, cSpring = 26.0;
      player.vmVelYaw += ((targetLagY - player.vmLagYaw) * wSpring * wSpring - player.vmVelYaw * cSpring) * Math.min(dtSim, 0.033);
      player.vmVelPitch += ((targetLagP - player.vmLagPitch) * wSpring * wSpring - player.vmVelPitch * cSpring) * Math.min(dtSim, 0.033);
      player.vmLagYaw = clamp(player.vmLagYaw + player.vmVelYaw * Math.min(dtSim, 0.033), -0.24, 0.24);
      player.vmLagPitch = clamp(player.vmLagPitch + player.vmVelPitch * Math.min(dtSim, 0.033), -0.20, 0.20);
      player.vmSprintAlpha += ((player.isSprinting ? 1.0 : 0.0) - player.vmSprintAlpha) * (1 - Math.exp(-9.0 * dtSim));
    }

    if (game.mode === 'JUMPSCARE' || game.mode === 'GAME_OVER') {
      camera.position.set(player.pos.x, player.eyeY, player.pos.z);
      const lookTarget = FramePool.v3[4].set(stalkerAI.pos.x, stalkerAI.pos.y + 1.88, stalkerAI.pos.z);
      camera.lookAt(lookTarget);
      if (game.mode === 'JUMPSCARE') camera.rotation.z += Math.sin(nowSec * 62) * 0.075;
      camera.fov = lerp(settings.fov, 56, clamp(stalkerAI.jumpscareTimer / 0.45, 0, 1));
      camera.updateProjectionMatrix();
    } else {
      const gaitAmpY = player.isSprinting ? 0.052 : (player.isCrouched ? 0.016 : 0.030);
      const gaitAmpX = player.isSprinting ? 0.034 : (player.isCrouched ? 0.012 : 0.020);
      const bobMult = (game.mode === 'PLAYING' && player.hiding.phase === 'NONE') ? player.bobWeight : 0;
      const bobY = Math.sin(player.headBob * 2.0) * gaitAmpY * bobMult + Math.sin(player.breathPhase) * 0.014 * player.exhaustAlpha;
      const bobX = Math.cos(player.headBob) * gaitAmpX * bobMult;
      const bobRoll = Math.cos(player.headBob) * (player.isSprinting ? 0.016 : 0.007) * bobMult;

      // Quadratic trauma shake + low-sanity micro-tremor
      const shake = player.cameraTrauma * player.cameraTrauma;
      const dreadTremor = preStress > 0.45 ? (preStress - 0.45) * 0.012 : 0;
      const shakeP = (Math.sin(nowSec * 47.3) * 0.035 + Math.cos(nowSec * 83.1) * 0.02) * shake + Math.sin(nowSec * 31.7) * dreadTremor;
      const shakeY = (Math.cos(nowSec * 53.7) * 0.032 + Math.sin(nowSec * 71.9) * 0.018) * shake + Math.cos(nowSec * 27.3) * dreadTremor;
      const shakeR = Math.sin(nowSec * 61.1) * 0.045 * shake;

      const peekFwd = player.hiding.active ? player.hiding.peekLean * 0.18 : 0;
      const rgtX = Math.cos(player.yaw), rgtZ = -Math.sin(player.yaw);
      camera.position.set(
        player.pos.x - Math.sin(player.yaw) * peekFwd + rgtX * bobX,
        player.smoothEyeY + bobY,
        player.pos.z - Math.cos(player.yaw) * peekFwd + rgtZ * bobX
      );
      const roll = bobRoll + player.strafeRoll + preStress * 0.018 * Math.sin(nowSec * 1.9) + shakeR;
      const finalPitch = clamp(player.pitch + shakeP, -1.4835, 1.4835);
      camera.rotation.set(finalPitch, player.yaw + shakeY, roll, 'YXZ');

      const targetFov = settings.fov + preStress * 4.2 * (0.5 + 0.5 * Math.sin(nowSec * 2.8)) + (player.isSprinting ? 2.5 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
      if (player.hasFlashlight) {
        const handTremorX = preStress > 0.35 ? Math.sin(nowSec * 38.0) * 0.005 * preStress : 0;
        const handTremorY = preStress > 0.35 ? Math.cos(nowSec * 44.0) * 0.005 * preStress : 0;
        vmGroup.position.set(
          0.24 + Math.cos(player.headBob) * 0.016 * bobMult - player.vmLagYaw * 0.12 + handTremorX,
          -0.22 + bobY * 0.42 - player.vmSprintAlpha * 0.045 + player.vmLagPitch * 0.10 + handTremorY,
          -0.36 + player.vmSprintAlpha * 0.03
        );
        vmGroup.rotation.set(
          -player.vmLagPitch * 0.65 - player.vmSprintAlpha * 0.14,
          -player.vmLagYaw * 0.72,
          bobRoll * 1.6
        );
      }
    }
    camera.updateMatrixWorld(true);

    let openWinCount = 0;
    for (let i = 0; i < world.windowsList.length; i++) if (world.windowsList[i].isOpen) openWinCount++;

    // Story progression helpers (entering Master Bedroom during prologue & 03:33 Radio Look-Behind Scare!)
    if (game.mode === 'PLAYING' && game.storyPhase === 'PROLOGUE_GO_BED') {
      const curRm = getRoomAt(player.pos.x, player.pos.y, player.pos.z);
      if (curRm.id === 'MASTER') {
        game.storyPhase = 'PROLOGUE_BEDROOM_LIGHT';
        updateHudBadges();
        showToast('Apague a luz do quarto no interruptor [E] e deite na cama para dormir.', 3.6);
      }
    }
    if (game.mode === 'PLAYING' && game.storyPhase === 'RADIO_SCARE') {
      game.storyTimer += dt;
      // Whip player camera backward to stare directly at the entity behind them, then vanish in smoke!
      const whip = smoothstep(0.0, 0.34, game.storyTimer);
      player.yaw = lerp(game.radioScareYawStart, game.radioScareYawTarget, whip);
      player.pitch = lerp(player.pitch, 0.04, whip);
      stalkerAI.rig.animate(dt, 0, 'SCARE_STRIKE', nowSec, true, 0);
      if (game.storyTimer >= 1.15 && stalkerAI.rig.root.visible) {
        stalkerAI.triggerBanishBurst();
        stalkerAI.rig.root.visible = false;
        stalkerAI.active = false;
        stalkerAI.scareLightIntensity = 0;
        audio.playWhisper([stalkerAI.pos.x, stalkerAI.pos.y + 1.8, stalkerAI.pos.z]);
        showToast('ELE SUMIU! A porta da frente foi pregada... Ligue os 2 Geradores, ache o Martelo e a Chave!', 5.0);
      }
      if (game.storyTimer >= 1.55) {
        game.storyPhase = 'ESCAPE_NIGHT';
        director.stage = 1; director.heat = 24;
        stalkerAI.state = 'COOLDOWN'; stalkerAI.cooldownTimer = 18.0;
        updateHudBadges();
      }
    }

    let aiInfo = idleAiInfo;
    if (dtWorld > 0 && game.storyPhase === 'ESCAPE_NIGHT') {
      if (game.mode !== 'JUMPSCARE') {
        directorState.mode = game.mode;
        directorState.floorZone = player.floorZone;
        directorState.powerOnline = game.powerOnline;
        directorState.keysCount = (game.genFixed.kitchen ? 1 : 0) + (game.genFixed.attic ? 1 : 0) + (player.hasHammer ? 1 : 0) + (player.keys.master ? 1 : 0);
        directorState.hasFlashlight = player.hasFlashlight;
        directorState.battery = player.battery;
        directorState.spareBatteries = player.spareBatteries;
        directorState.playerYaw = player.yaw;
        directorState.eyeY = player.eyeY;
        directorState.isMoving = player.isMoving;
        directorState.isSprinting = player.isSprinting;
        directorState.isCrouched = player.isCrouched;
        directorState.isHiding = player.hiding.active;
        director.update(dtWorld, nowSec, directorState, directorHooks);
      }

      aiInfo = stalkerAI.update(dtWorld, nowSec, director.stage, !game.powerOnline, player, camera, stalkerHooks, game.mode);

      let staringApp = false;
      if (game.mode !== 'JUMPSCARE' && player.sanity > 0) {
        staringApp = apparitions.update(dtWorld, camera, player, world.losBlockers, onApparitionBanish);
        winSilhouette.update(dtWorld, onWinSilhouetteSlam);

        let drain = 0;
        if (!game.powerOnline) drain += player.flashlightOn ? 0.25 : 0.95;
        if (player.pos.y < -1.5 && !player.flashlightOn) drain += 0.28;
        if (staringApp) drain += 2.4;
        if (openWinCount > 0) drain += 0.22 * openWinCount;
        if (aiInfo.showCounter && !aiInfo.isBurning) drain += 1.6;
        if (!aiInfo.showCounter && !staringApp && (game.powerOnline || player.flashlightOn)) drain -= (player.hiding.active ? 2.0 : 1.4);
        const minSan = (game.mode === 'WIRE_REPAIR') ? 10.0 : 5.0; // Only failed scare strikes drop sanity to 0!
        player.sanity = clamp(player.sanity - drain * dtWorld, minSan, 100.0);
      }
    }

    const stress = 1.0 - player.sanity / 100.0;
    const combinedStress = game.storyPhase.startsWith('PROLOGUE') ? 0.0 : clamp(Math.max(stress * 0.85, aiInfo.threat), 0, 1);

    if (game.mode === 'PLAYING' && player.hiding.phase === 'NONE') {
      player.hoverTarget = resolveInteractableTarget(camera, player.isCrouched, world.raycastTargets, world.interactables);
    } else {
      player.hoverTarget = null;
    }

    if (game.mode === 'WIRE_REPAIR') breakerGame.updateAndRender(dtWorld, nowSec);

    audioState.mode = game.mode; audioState.eyeY = player.eyeY;
    audioState.playerYaw = player.yaw; audioState.playerPitch = player.pitch;
    audioState.isHiding = player.hiding.active; audioState.peekLean = player.hiding.peekLean;
    audioState.closetCrackMix = aiInfo.closetCrackMix;
    audioState.openWindowsCount = openWinCount;
    audioState.crtOn = director.crtOn; audioState.radioOn = game.radioOn; audioState.radioFreq = game.radioFreq;
    audioState.washerOn = world.washerObj.running;
    audioState.powerOnline = game.powerOnline; audioState.genFixed = game.genFixed; audioState.stalkerActive = stalkerAI.active;
    audioState.stalkerThreat = aiInfo.threat; audioState.combinedStress = combinedStress;
    audioState.exhaustion = player.exhaustAlpha;
    audioState.silenceCut = (stalkerAI.state === 'SCARE_CONFRONT' || stalkerAI.state === 'SCARE_STRIKE');
    if (dtSim > 0) audio.update(dtSim, audioState);

    updateLightingAndFX(dtSim, nowSec);
    updateHudAndVhs(dt, dtSim, nowSec, combinedStress, aiInfo);
    renderer.render(scene, camera);
  }

  window.addEventListener('beforeunload', () => {
    audio.hardDispose();
    ResourceRegistry.disposeAll(renderer, scene);
  });

  window.__HOLLOW_QA__ = {
    getState: () => ({
      mode: game.mode,
      lightsInScene: scene.children.filter((c) => c.isLight).length,
      shadowLights: scene.children.filter((c) => c.isLight && c.castShadow).length,
      playerPos: [player.pos.x, player.pos.y, player.pos.z],
      floorZone: player.floorZone,
      room: getRoomAt(player.pos.x, player.pos.y, player.pos.z).id,
      hasFlashlight: player.hasFlashlight,
      flashlightOn: player.flashlightOn,
      battery: player.battery,
      spareBatteries: player.spareBatteries,
      sanity: player.sanity,
      stamina: player.stamina,
      powerOnline: game.powerOnline,
      trippedBreakerId: game.trippedBreakerId,
      outageCount: game.outageCount,
      keys: { ...player.keys },
      unlockedLocks: { ...player.unlockedLocks },
      hiding: player.hiding.active,
      stalkerState: stalkerAI.state,
      stalkerPos: [stalkerAI.pos.x, stalkerAI.pos.y, stalkerAI.pos.z],
      directorStage: director.stage,
      notesRead: game.notesRead.size,
      banishCount: game.banishCount || 0,
      difficulty: settings.difficulty,
      shadowQuality: settings.shadowQuality,
      batchedBoxesMerged: world.batchedBoxesMerged || 0,
      sceneMeshes: (() => { let c = 0; scene.traverse((o) => { if (o.isMesh) c++; }); return c; })(),
      activeAudioSources: audio.countPhysicalSources()
    }),
    stepElevationZone,
    tripBreaker,
    triggerScare: () => stalkerAI.triggerScareManifestation(player, camera, Math.max(1, director.stage), stalkerHooks, true),
    triggerStairCrt: () => director.triggerStairCrtSequence(directorHooks),
    softResetState,
    world,
    player,
    director,
    stalkerAI,
    breakerGame
  };

  showMenu('TITLE');
  updateHudBadges();
  if (loadOverlayEl) {
    loadOverlayEl.classList.add('done');
    window.setTimeout(() => { loadOverlayEl.style.display = 'none'; }, 500);
  }
  ResourceRegistry.rafId = requestAnimationFrame(tick);
})();
