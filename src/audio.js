import * as THREE from './three.js';
import { clamp, lerp } from './manifest.js';

/* ============================================================================
 * SECTION 4: HYBRID WEB AUDIO API + VERIFIED CORS WIKIMEDIA ENGINE
 * ============================================================================ */
// CEO Mandate #7: Synchronous RBJ 2-pole biquad filter for pre-baked noise buffers
function applyBiquadInPlace(arr, type, freq, Q, fs) {
  const w0 = 2 * Math.PI * clamp(freq, 20, fs * 0.45) / fs;
  const cosW = Math.cos(w0), sinW = Math.sin(w0);
  const alpha = sinW / (2 * Math.max(0.1, Q));
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lowpass') {
    b0 = (1 - cosW) * 0.5; b1 = 1 - cosW; b2 = b0;
    a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cosW) * 0.5; b1 = -(1 + cosW); b2 = b0;
    a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha;
  } else {
    b0 = alpha; b1 = 0; b2 = -alpha;
    a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < arr.length; i++) {
    const x0 = arr[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    arr[i] = y0;
  }
}

function segmentsIntersect2D(ax, az, bx, bz, cx, cz, dx, dz) {
  // Fast 2D AABB overlap rejection prevents collinear non-overlapping false positives
  if (Math.max(ax, bx) < Math.min(cx, dx) || Math.max(cx, dx) < Math.min(ax, bx) ||
      Math.max(az, bz) < Math.min(cz, dz) || Math.max(cz, dz) < Math.min(az, bz)) {
    return false;
  }
  const d1 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx);
  const d2 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  if ((d1 > 0 && d2 > 0) || (d1 < 0 && d2 < 0)) return false;
  const d3 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  const d4 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
  if ((d3 > 0 && d4 > 0) || (d3 < 0 && d4 < 0)) return false;
  return true;
}

class HollowAudioEngine {
  constructor(manifest, onCaption) {
    this.manifest = manifest;
    this.onCaption = onCaption || (() => {});
    this.ctx = null;
    this.isReady = false;
    this.isDisposed = false;
    this.epoch = 0;
    this.masterVolume = 0.85;
    this.isPausedDucked = false;
    this.activeVoices = new Set();
    this.MAX_TOTAL_SOURCES = 24;
    this.decodedAssets = new Map();
    this.buffers = {};
    this.loops = {};
    this.hrtfPanners = {};
    this.hrtfPannerList = [];
    this.transientPanners = [];
    this.pendingControllers = new Set();
    this.timers = new Set();
    this.solidWalls = { '-1': [], '0': [], '1': [], '2': [] };
    this.doorSegs = { '-1': [], '0': [], '1': [], '2': [] };
    this.occTimer = 0;
    this.windPhase = 0;
    this.heartbeatPhase = 0;
    this.heartbeatBpm = 62;
    this.heartbeatStress = 0;
    this.clockAccum = 0;
    this.dripAccum = 1.8;
    this.baseDripAccum = 1.4;
    this.pipeClankAccum = 9.0;
    this.breathAccum = 2.5;
    this.silenceHoldTimer = 0;
    this.playerPos = new THREE.Vector3();
    this.playerYaw = 0;
    this.buildOcclusionSegments();
  }

  buildOcclusionSegments() {
    // 3-Level finite partition segments excluding open doorways
    this.solidWalls['-1'] = [
      [-5.00, -7.50, -5.00, -1.95], [-2.80, -7.50, -2.80, -1.95],
      [1.40, -2.15, 2.60, -2.15], [1.40, -0.65, 2.60, -0.65]
    ];
    this.solidWalls['0'] = [
      [-2.60, 4.82, -2.60, 7.50], [-2.60, -5.60, -2.60, 3.58], [-2.60, -7.50, -2.60, -6.80],
      [-9.00, -1.50, -2.60, -1.50], [-5.00, -7.50, -5.00, -1.50],
      [-2.60, 2.50, -0.85, 2.50], [0.85, 2.50, 2.60, 2.50],
      [2.60, 5.22, 2.60, 7.50], [2.60, -0.55, 2.60, 3.98], [2.60, -7.50, 2.60, -1.85],
      [9.00, -7.50, 9.00, -4.80], [9.00, -3.60, 9.00, 4.00], [9.00, 5.20, 9.00, 7.50],
      [9.00, -1.50, 10.65, -1.50], [11.85, -1.50, 13.80, -1.50],
      [-0.10, -4.80, -0.10, 1.00]
    ];
    this.solidWalls['1'] = [
      [-2.60, 3.22, -2.60, 7.50], [-2.60, -7.50, -2.60, 1.98],
      [-9.00, -1.00, -2.60, -1.00],
      [2.60, 3.22, 2.60, 7.50], [2.60, -2.80, 2.60, 1.98], [2.60, -7.50, 2.60, -4.00],
      [2.60, -1.00, 9.00, -1.00],
      [-9.00, 5.50, -7.20, 5.50], [-7.20, 5.50, -7.20, 5.80], [-7.20, 7.00, -7.20, 7.50],
      [7.30, 5.50, 9.00, 5.50], [7.30, 5.50, 7.30, 5.80], [7.30, 7.00, 7.30, 7.50]
    ];
    for (const d of this.manifest.doors) {
      if (d.isExit) continue;
      const hw = d.width * 0.5;
      const seg = Math.abs(d.baseDir[0]) > 0.5
        ? [d.center[0] - hw, d.center[2], d.center[0] + hw, d.center[2]]
        : [d.center[0], d.center[2] - hw, d.center[0], d.center[2] + hw];
      const key = String(d.floor);
      if (this.doorSegs[key]) this.doorSegs[key].push({ id: d.id, seg });
    }
  }

  unlockFromGesture() {
    if (this.isDisposed) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.buildGraph();
        this.buildBuffers();
        this.startPersistentLoops();
        this.hydrateWikimediaAssets();
        this.isReady = true;
      } catch (err) {
        console.warn('[HollowAudioEngine] Audio initialization unavailable:', err);
        if (this.ctx) { try { this.ctx.close().catch(() => {}); } catch {} }
        this.ctx = null;
        this.isReady = false;
        return;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMasterVolume(v) {
    this.masterVolume = clamp(v, 0, 1);
    if (this.masterGain && this.ctx) {
      const target = this.isPausedDucked ? this.masterVolume * 0.14 : this.masterVolume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  setPausedDuck(isPaused) {
    this.isPausedDucked = !!isPaused;
    if (!this.masterGain || !this.ctx) return;
    const target = this.isPausedDucked ? this.masterVolume * 0.14 : this.masterVolume;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.06);
  }

  makePanner(isHrtf, refDist = 1.6, maxDist = 20.0, rolloff = 1.40) {
    const p = this.ctx.createPanner();
    try { p.panningModel = isHrtf ? 'HRTF' : 'equalpower'; } catch { p.panningModel = 'equalpower'; }
    p.distanceModel = 'inverse';
    p.refDistance = refDist;
    p.maxDistance = maxDist;
    p.rolloffFactor = rolloff;
    p.coneInnerAngle = 360;
    return p;
  }

  buildGraph() {
    const ctx = this.ctx;
    this.ambientBus = ctx.createGain(); this.ambientBus.gain.value = 0.72;
    this.worldSfxBus = ctx.createGain(); this.worldSfxBus.gain.value = 0.86;
    this.worldVoiceBus = ctx.createGain(); this.worldVoiceBus.gain.value = 0.90;
    this.playerSfxBus = ctx.createGain(); this.playerSfxBus.gain.value = 0.90;
    this.uiBus = ctx.createGain(); this.uiBus.gain.value = 0.78;

    this.worldMuffleFilter = ctx.createBiquadFilter();
    this.worldMuffleFilter.type = 'lowpass';
    this.worldMuffleFilter.frequency.value = 20000;
    this.worldMuffleFilter.Q.value = 0.707;

    this.closetWorldTrim = ctx.createGain();
    this.closetWorldTrim.gain.value = 1.0;

    // House dark stereo reverb
    this.reverbSend = ctx.createGain(); this.reverbSend.gain.value = 0.24;
    this.reverbNode = ctx.createConvolver();
    this.reverbReturn = ctx.createGain(); this.reverbReturn.gain.value = 0.22;

    // Audio Agent 1: Basement Metallic Pipe Echo network (0 physical sources, feedback <= 0.40)
    this.basementEchoSend = ctx.createGain(); this.basementEchoSend.gain.value = 0.0001;
    this.pipeDelayA = ctx.createDelay(0.25); this.pipeDelayA.delayTime.value = 0.047;
    this.pipeDelayB = ctx.createDelay(0.25); this.pipeDelayB.delayTime.value = 0.089;
    this.pipeBpf = ctx.createBiquadFilter(); this.pipeBpf.type = 'bandpass'; this.pipeBpf.frequency.value = 740; this.pipeBpf.Q.value = 1.9;
    this.pipeFeedback = ctx.createGain(); this.pipeFeedback.gain.value = 0.38;
    this.pipeReturn = ctx.createGain(); this.pipeReturn.gain.value = 0.32;
    this.basementEchoSend.connect(this.pipeDelayA);
    this.pipeDelayA.connect(this.pipeBpf);
    this.pipeBpf.connect(this.pipeFeedback);
    this.pipeFeedback.connect(this.pipeDelayA);
    this.pipeBpf.connect(this.pipeDelayB);
    this.pipeDelayB.connect(this.pipeReturn);
    this.pipeReturn.connect(this.worldMuffleFilter);

    // Audio Agent 2: Garage & Basement Concrete Slapback bus (0 physical sources)
    this.concreteSlapSend = ctx.createGain(); this.concreteSlapSend.gain.value = 0.28;
    this.concreteDelay = ctx.createDelay(0.10); this.concreteDelay.delayTime.value = 0.032;
    this.concreteHpf = ctx.createBiquadFilter(); this.concreteHpf.type = 'bandpass'; this.concreteHpf.frequency.value = 1250; this.concreteHpf.Q.value = 0.9;
    this.concreteSlapSend.connect(this.concreteDelay);
    this.concreteDelay.connect(this.concreteHpf);
    this.concreteHpf.connect(this.worldMuffleFilter);

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;

    this.masterComp = ctx.createDynamicsCompressor();
    this.masterComp.threshold.value = -7;
    this.masterComp.knee.value = 6;
    this.masterComp.ratio.value = 14;
    this.masterComp.attack.value = 0.002;
    this.masterComp.release.value = 0.14;

    this.safetyClip = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 511.5) - 1;
      curve[i] = Math.tanh(x * 1.15) * 0.96;
    }
    this.safetyClip.curve = curve;
    this.safetyClip.oversample = '2x';

    this.ambientBus.connect(this.worldMuffleFilter);
    this.worldSfxBus.connect(this.worldMuffleFilter);
    this.worldVoiceBus.connect(this.worldMuffleFilter);
    this.worldSfxBus.connect(this.reverbSend);
    this.worldVoiceBus.connect(this.reverbSend);
    this.worldSfxBus.connect(this.basementEchoSend);
    this.worldVoiceBus.connect(this.basementEchoSend);
    this.reverbSend.connect(this.reverbNode);
    this.reverbNode.connect(this.reverbReturn);
    this.reverbReturn.connect(this.worldMuffleFilter);

    this.worldMuffleFilter.connect(this.closetWorldTrim);
    this.closetWorldTrim.connect(this.masterGain);
    this.playerSfxBus.connect(this.masterGain);
    this.uiBus.connect(this.masterGain);

    this.masterGain.connect(this.masterComp);
    this.masterComp.connect(this.safetyClip);
    this.safetyClip.connect(ctx.destination);

    // Strictly 6 persistent HRTF panners: stalker, winRain, winWind + 3 room emitters (crtTv, studyRadio, utilityAux)
    // utilityAux dynamically tracks the closest active utility source (Kitchen Breaker / Garage Ballast / Laundry Washer)!
    const hrtfNames = ['stalker', 'winRain', 'winWind', 'crtTv', 'studyRadio', 'utilityAux'];
    for (const key of hrtfNames) {
      const pan = this.makePanner(true, 1.5, 22.0, 1.35);
      const occFilter = ctx.createBiquadFilter();
      occFilter.type = 'lowpass'; occFilter.frequency.value = 18000; occFilter.Q.value = 0.707;
      const occGain = ctx.createGain(); occGain.gain.value = 1.0;
      pan.connect(occFilter); occFilter.connect(occGain);
      occGain.connect(key === 'stalker' ? this.worldVoiceBus : this.worldSfxBus);
      this.hrtfPanners[key] = { pan, occFilter, occGain, pos: new THREE.Vector3() };
    }
    // Squad B (Music Agent 2): 1970s Dusty Wooden Tabletop AM Radio Speaker DSP Chain -> studyRadio HRTF panner
    this.radioHpf = ctx.createBiquadFilter(); this.radioHpf.type = 'highpass'; this.radioHpf.frequency.value = 380; this.radioHpf.Q.value = 0.8;
    this.radioLpf = ctx.createBiquadFilter(); this.radioLpf.type = 'lowpass'; this.radioLpf.frequency.value = 2850; this.radioLpf.Q.value = 1.1;
    this.radioHonk = ctx.createBiquadFilter(); this.radioHonk.type = 'peaking'; this.radioHonk.frequency.value = 1420; this.radioHonk.Q.value = 2.4; this.radioHonk.gain.value = 5.5;
    this.radioTube = ctx.createWaveShaper();
    const rCurve = new Float32Array(512);
    for (let i = 0; i < 512; i++) {
      const x = (i / 255.5) - 1.0;
      rCurve[i] = Math.tanh(x * 1.9 + 0.14 * x * x) * 0.88;
    }
    this.radioTube.curve = rCurve;
    this.radioDcHpf = ctx.createBiquadFilter(); this.radioDcHpf.type = 'highpass'; this.radioDcHpf.frequency.value = 65; this.radioDcHpf.Q.value = 0.707;
    this.radioHpf.connect(this.radioLpf);
    this.radioLpf.connect(this.radioHonk);
    this.radioHonk.connect(this.radioTube);
    this.radioTube.connect(this.radioDcHpf);
    this.radioDcHpf.connect(this.hrtfPanners.studyRadio.pan);

    this.setPannerPos('crtTv', ...this.manifest.devices.crtTv.pos);
    this.setPannerPos('studyRadio', ...this.manifest.devices.radio.pos);
    this.setPannerPos('utilityAux', ...this.manifest.devices.breakerKitchen.pos);
    this.hrtfPannerList = Object.values(this.hrtfPanners);

    // 8 pooled equalpower transient panners
    for (let i = 0; i < 8; i++) {
      const pan = this.makePanner(false, 1.5, 24.0, 1.3);
      pan.connect(this.worldSfxBus);
      this.transientPanners.push({ pan, inUse: false });
    }
  }

  setPannerPos(key, x, y, z) {
    const slot = this.hrtfPanners[key];
    if (!slot || !this.ctx) return;
    slot.pos.set(x, y, z);
    const now = this.ctx.currentTime;
    if (slot.pan.positionX) {
      slot.pan.positionX.setTargetAtTime(x, now, 0.04);
      slot.pan.positionY.setTargetAtTime(y, now, 0.04);
      slot.pan.positionZ.setTargetAtTime(z, now, 0.04);
    } else {
      slot.pan.setPosition(x, y, z);
    }
  }

  buildBuffers() {
    const ctx = this.ctx, fs = ctx.sampleRate;
    const mk = (sec) => ctx.createBuffer(1, Math.floor(sec * fs), fs);
    const crossfadeLoop = (arr, fadeMs = 35) => {
      const n = Math.min(Math.floor((fadeMs * 0.001) * fs), (arr.length >> 2));
      if (n < 8) return;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const a = Math.sin(t * Math.PI * 0.5);
        const b = Math.cos(t * Math.PI * 0.5);
        arr[i] = arr[i] * a + arr[arr.length - n + i] * b;
      }
    };

    const bWhite = mk(3.0), dW = bWhite.getChannelData(0);
    for (let i = 0; i < dW.length; i++) dW[i] = Math.random() * 2 - 1;
    this.buffers.white = bWhite;

    const bPink = mk(4.0), dP = bPink.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, pk = 0.001;
    for (let i = 0; i < dP.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
      const val = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
      b6 = w * 0.115926;
      dP[i] = val;
      if (Math.abs(val) > pk) pk = Math.abs(val);
    }
    for (let i = 0; i < dP.length; i++) dP[i] = (dP[i] / pk) * 0.85;
    this.buffers.pink = bPink;

    const bBrown = mk(4.0), dBr = bBrown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < dBr.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      dBr[i] = clamp(last * 3.5, -1, 1);
    }
    crossfadeLoop(dBr, 45);
    this.buffers.brown = bBrown;

    // Pre-baked single-source bufRainBed
    const bRain = mk(4.0), dR = bRain.getChannelData(0);
    const tmpP = new Float32Array(dR.length), tmpW = new Float32Array(dR.length);
    for (let i = 0; i < dR.length; i++) { tmpP[i] = dP[i % dP.length]; tmpW[i] = dW[i % dW.length]; }
    applyBiquadInPlace(tmpP, 'bandpass', 920, 0.75, fs);
    applyBiquadInPlace(tmpW, 'bandpass', 4200, 0.70, fs);
    for (let i = 0; i < dR.length; i++) dR[i] = clamp(0.24 * tmpP[i] + 0.075 * tmpW[i], -0.9, 0.9);
    crossfadeLoop(dR, 40);
    this.buffers.rainBed = bRain;

    // Pre-baked periodic Poisson droplet bufWindowRain
    const bWin = mk(2.5), dWin = bWin.getChannelData(0);
    for (let i = 0; i < dWin.length; i++) dWin[i] = dP[i % dP.length] * 0.065;
    applyBiquadInPlace(dWin, 'bandpass', 2600, 0.85, fs);
    const dropCount = 95, dropSamples = Math.floor(0.005 * fs);
    for (let k = 0; k < dropCount; k++) {
      const idx0 = (Math.random() * dWin.length) | 0;
      const fk = 2100 + Math.random() * 3100;
      const ak = 0.24 + Math.random() * 0.40;
      for (let m = 0; m < dropSamples; m++) {
        const env = Math.exp(-m / (0.0011 * fs)) * (1 - Math.exp(-m / (0.00025 * fs)));
        const idx = (idx0 + m) % dWin.length;
        dWin[idx] = clamp(dWin[idx] + ak * env * Math.sin(2 * Math.PI * fk * m / fs), -0.95, 0.95);
      }
    }
    this.buffers.windowRain = bWin;

    // Pre-baked single-source bufCrtStatic
    const bCrt = mk(2.0), dC = bCrt.getChannelData(0);
    const cW = new Float32Array(dC.length), cP = new Float32Array(dC.length);
    for (let i = 0; i < dC.length; i++) { cW[i] = dW[i % dW.length]; cP[i] = dP[i % dP.length]; }
    applyBiquadInPlace(cW, 'bandpass', 2300, 0.9, fs);
    applyBiquadInPlace(cP, 'lowpass', 460, 0.8, fs);
    for (let i = 0; i < dC.length; i++) {
      dC[i] = clamp(0.24 * cW[i] + 0.16 * cP[i] + 0.045 * Math.sin(2 * Math.PI * 120 * i / fs), -0.9, 0.9);
    }
    crossfadeLoop(dC, 30);
    this.buffers.crtStatic = bCrt;

    // Audio Agent 1: Pre-baked 2.0s Garage Electrical Ballast Hum (120/240/360/480Hz + lamination buzz)
    const bBal = mk(2.0), dBal = bBal.getChannelData(0);
    for (let i = 0; i < dBal.length; i++) {
      const t = i / fs;
      const mod = 1.0 + 0.14 * Math.sin(2 * Math.PI * 7 * t) + 0.08 * Math.sin(2 * Math.PI * 17 * t);
      const hum = 0.52 * Math.sin(2 * Math.PI * 120 * t) + 0.34 * Math.sin(2 * Math.PI * 240 * t) +
                  0.14 * Math.sin(2 * Math.PI * 360 * t) + 0.06 * Math.sin(2 * Math.PI * 480 * t);
      dBal[i] = clamp(hum * mod * 0.42 + dP[i % dP.length] * 0.04, -0.9, 0.9);
    }
    this.buffers.garageBallast = bBal;

    // Audio Agent 1: Pre-baked 2.4s Unbalanced Washing Machine Cycle (6 revolutions + water slosh)
    const bWash = mk(2.4), dWa = bWash.getChannelData(0);
    const slosh = new Float32Array(dWa.length);
    for (let i = 0; i < slosh.length; i++) slosh[i] = dP[i % dP.length];
    applyBiquadInPlace(slosh, 'bandpass', 620, 1.2, fs);
    const weights = [1.0, 0.68, 0.94, 0.62, 1.08, 0.74];
    const revLen = Math.floor(0.40 * fs);
    for (let i = 0; i < dWa.length; i++) {
      const rev = Math.floor(i / revLen) % 6;
      const local = (i % revLen) / fs;
      const env = Math.exp(-local * 14.0);
      const thump = weights[rev] * env * (Math.sin(2 * Math.PI * (54 - 24 * Math.min(1, local * 8)) * local) * 0.55 + Math.sin(2 * Math.PI * 215 * local) * 0.24 * Math.exp(-local * 26));
      const slEnv = 0.35 + 0.65 * Math.sin(Math.PI * ((local + 0.20) % 0.40) / 0.40);
      dWa[i] = clamp(thump + slosh[i] * slEnv * 0.48, -0.92, 0.92);
    }
    crossfadeLoop(dWa, 30);
    this.buffers.washerCycle = bWash;

    // Squad B (Music Agent 1 & 2): Pre-baked 15.0s 1970s Haunted American Country Waltz (64 BPM, Dm -> Gm -> A7 -> Dm)
    // Features twangy pitch-glided pedal steel guitar, muted upright bass plucks, ghostly distant humming & dusty vinyl crackle!
    const bCountry = mk(15.0), dCo = bCountry.getChannelData(0);
    const chordsC = [
      { bass: 73.42, steel: [293.66, 349.23, 440.00], hum: 293.66, slideFrom: 277.18 }, // Dm
      { bass: 98.00, steel: [293.66, 392.00, 466.16], hum: 349.23, slideFrom: 329.63 }, // Gm
      { bass: 110.00, steel: [277.18, 329.63, 440.00], hum: 329.63, slideFrom: 311.13 }, // A7
      { bass: 73.42, steel: [293.66, 349.23, 440.00], hum: 261.63, slideFrom: 293.66 }, // Dm
      { bass: 87.31, steel: [261.63, 349.23, 440.00], hum: 349.23, slideFrom: 329.63 }, // F
      { bass: 110.00, steel: [277.18, 329.63, 392.00], hum: 277.18, slideFrom: 293.66 }  // A7 (unresolved)
    ];
    const barSecC = 2.50;
    let phSteel = 0, phHum = 0, phBass = 0;
    for (let i = 0; i < dCo.length; i++) {
      const t = i / fs;
      const bar = Math.floor(t / barSecC) % chordsC.length;
      const bt = t - Math.floor(t / barSecC) * barSecC;
      const ch = chordsC[bar];
      // Vintage tape wow & flutter (0.35 Hz + 2.7 Hz)
      const wow = 1.0 + 0.0075 * Math.sin(2 * Math.PI * 0.35 * t) + 0.0025 * Math.sin(2 * Math.PI * 2.7 * t);
      // Waltz bass on beat 1 (bt=0) & muted strum on beats 2,3
      const bassEnv = Math.exp(-bt * 3.4);
      phBass += (2 * Math.PI * ch.bass * wow) / fs;
      const bassSig = Math.sin(phBass) * 0.34 * bassEnv;
      // Pedal-steel weeping pitch glide into melody note with vibrato
      const glide = 1.0 - Math.exp(-bt * 2.6);
      const steelF = (ch.slideFrom + (ch.steel[1] - ch.slideFrom) * glide) * wow * (1.0 + 0.008 * Math.sin(2 * Math.PI * 5.2 * t));
      phSteel += (2 * Math.PI * steelF) / fs;
      const steelEnv = Math.min(1.0, bt * 4.5) * Math.exp(-bt * 0.62);
      const steelSig = (Math.sin(phSteel) * 0.52 + Math.sin(phSteel * 2.0) * 0.28 + Math.sin(phSteel * 3.0) * 0.14) * 0.24 * steelEnv;
      // Soft chord pad + eerie distant vocal-formant humming
      const humF = ch.hum * wow * (1.0 + 0.005 * Math.sin(2 * Math.PI * 4.4 * t));
      phHum += (2 * Math.PI * humF) / fs;
      const humEnv = Math.sin(Math.PI * clamp(bt / barSecC, 0, 1)) * 0.22;
      const humSig = (Math.sin(phHum) * 0.65 + Math.sin(phHum * 2.0) * 0.25 + Math.sin(phHum * 3.0) * 0.10) * humEnv;
      // Dusty 1970s vinyl hiss + occasional crackle pop
      let crackle = dP[i % dP.length] * 0.065;
      if (((i * 2654435761) >>> 0) % 6800 === 0) crackle += (Math.random() * 2 - 1) * 0.42;
      dCo[i] = clamp(bassSig + steelSig + humSig + crackle, -0.92, 0.92);
    }
    applyBiquadInPlace(dCo, 'bandpass', 1150, 0.72, fs);
    crossfadeLoop(dCo, 50);
    this.buffers.radioCountry = bCountry;

    // Squad B (Music Agent 3): Pre-baked 14.0s Macabre 1960s/70s Parlor Organ & Music-Box Ballad (Am -> Am(maj7) -> Fmaj7 -> E7b9)
    const bOld = mk(14.0), dOl = bOld.getChannelData(0);
    const chordsO = [
      [220.00, 261.63, 329.63, 440.00], // Am
      [220.00, 261.63, 329.63, 415.30], // Am(maj7) - unsettling Hitchcock harmony
      [174.61, 220.00, 261.63, 329.63], // Fmaj7
      [164.81, 207.65, 246.94, 349.23]  // E7b9 - eerie diminished tension
    ];
    const barSecO = 3.50;
    const phOrg = [0, 0, 0, 0];
    let phMb = 0;
    for (let i = 0; i < dOl.length; i++) {
      const t = i / fs;
      const bar = Math.floor(t / barSecO) % chordsO.length;
      const bt = t - Math.floor(t / barSecO) * barSecO;
      const ch = chordsO[bar];
      const wow = 1.0 + 0.010 * Math.sin(2 * Math.PI * 0.28 * t) + 0.004 * Math.sin(2 * Math.PI * 3.1 * t);
      let org = 0;
      for (let k = 0; k < 4; k++) {
        const f = ch[k] * wow * (1.0 + (k === 3 ? -0.004 : 0.002));
        phOrg[k] += (2 * Math.PI * f) / fs;
        org += (Math.sin(phOrg[k]) * 0.65 + Math.sin(phOrg[k] * 2.0) * 0.22) * 0.14;
      }
      // Sparse detuned music-box plinks on 1/2 bar beats
      const mbIdx = Math.floor(bt / 0.875) % 4;
      const mbLocal = bt - Math.floor(bt / 0.875) * 0.875;
      const mbF = ch[mbIdx] * 2.0 * wow;
      phMb += (2 * Math.PI * mbF) / fs;
      const mbSig = Math.sin(phMb) * Math.exp(-mbLocal * 4.8) * 0.16;
      let crackle = dP[i % dP.length] * 0.075;
      if (((i * 1597334677) >>> 0) % 5400 === 0) crackle += (Math.random() * 2 - 1) * 0.45;
      dOl[i] = clamp(org * (0.75 + 0.25 * Math.sin(2 * Math.PI * 1.6 * t)) + mbSig + crackle, -0.92, 0.92);
    }
    applyBiquadInPlace(dOl, 'bandpass', 1050, 0.78, fs);
    crossfadeLoop(dOl, 50);
    this.buffers.radioOldies = bOld;

    // Dark house stereo reverb IR (1.45s)
    const irLen = Math.floor(1.45 * fs);
    const irBuf = ctx.createBuffer(2, irLen, fs);
    const earlyMs = [11, 19, 27, 38, 51, 67], earlyG = [0.65, -0.52, 0.44, -0.36, 0.28, -0.22];
    const lpAlpha = 1 - Math.exp(-2 * Math.PI * 3200 / fs);
    for (let ch = 0; ch < 2; ch++) {
      const chD = irBuf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < irLen; i++) {
        const decay = Math.exp(-i / (0.21 * fs));
        const n = (Math.random() * 2 - 1) * decay * 0.28;
        lp += (n - lp) * lpAlpha;
        chD[i] = lp;
      }
      for (let e = 0; e < earlyMs.length; e++) {
        const idx = Math.floor((earlyMs[e] + ch * 2.5) * fs * 0.001);
        if (idx < irLen) chD[idx] += earlyG[e] * 0.55;
      }
    }
    this.reverbNode.buffer = irBuf;
  }

  hydrateWikimediaAssets() {
    const startEpoch = this.epoch;
    for (const [key, url] of Object.entries(this.manifest.audioUrls)) {
      const ctrl = new AbortController();
      this.pendingControllers.add(ctrl);
      const tid = window.setTimeout(() => ctrl.abort(), 5000);
      this.timers.add(tid);
      fetch(url, { mode: 'cors', credentials: 'omit', signal: ctrl.signal })
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((arr) => (arr && this.ctx && !this.isDisposed && this.epoch === startEpoch ? this.ctx.decodeAudioData(arr) : null))
        .then((buf) => {
          if (buf && !this.isDisposed && this.epoch === startEpoch) {
            this.decodedAssets.set(key, buf);
            if (key === 'wind_storm') this.swapLoopBuffer('windBed', buf);
            if (key === 'wind_gust') this.swapLoopBuffer('winWind', buf);
            if (key === 'horror_drone') this.swapLoopBuffer('horrorDrone', buf);
          }
        })
        .catch(() => {})
        .finally(() => {
          clearTimeout(tid);
          this.timers.delete(tid);
          this.pendingControllers.delete(ctrl);
        });
    }
  }

  swapLoopBuffer(loopName, audioBuf) {
    const l = this.loops[loopName];
    if (!l || !this.ctx || this.isDisposed) return;
    try { l.src.stop(); l.src.disconnect(); } catch {}
    const ns = this.ctx.createBufferSource();
    ns.buffer = audioBuf;
    ns.loop = true;
    ns.connect(l.inNode);
    ns.start();
    l.src = ns;
    l.voice.sources = [ns];
  }

  startPersistentLoops() {
    const ctx = this.ctx;
    const mkLoop = (name, buf, dest, initialGain, priority, filterSpec = null) => {
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const g = ctx.createGain(); g.gain.value = initialGain;
      let inNode = g;
      let flt = null;
      if (filterSpec) {
        flt = ctx.createBiquadFilter();
        flt.type = filterSpec.type; flt.frequency.value = filterSpec.freq; flt.Q.value = filterSpec.Q || 1;
        flt.connect(g);
        inNode = flt;
      }
      src.connect(inNode);
      g.connect(dest);
      src.start();
      const voice = { id: name, priority, birthTime: ctx.currentTime, sources: [src], gainNode: g, persistent: true, dying: false };
      this.activeVoices.add(voice);
      // Store AudioParam in .gain and GainNode in .gainNode so setTargetAtTime ALWAYS targets an AudioParam!
      this.loops[name] = { src, gainNode: g, gain: g.gain, filter: flt, inNode, voice };
    };

    // 11 persistent sources total (leaving 13 transient headroom inside MAX_TOTAL_SOURCES = 24!)
    mkLoop('rainBed', this.buffers.rainBed, this.ambientBus, 0.34, 2);
    mkLoop('windBed', this.buffers.brown, this.ambientBus, 0.055, 2, { type: 'lowpass', freq: 210, Q: 0.55 });
    mkLoop('basementDamp', this.buffers.brown, this.ambientBus, 0.0001, 2, { type: 'lowpass', freq: 175, Q: 1.4 });
    mkLoop('winRain', this.buffers.windowRain, this.hrtfPanners.winRain.pan, 0.24, 2, { type: 'lowpass', freq: 5200, Q: 0.7 });
    mkLoop('winWind', this.buffers.brown, this.hrtfPanners.winWind.pan, 0.035, 2, { type: 'lowpass', freq: 260, Q: 0.65 });
    mkLoop('crtStatic', this.buffers.crtStatic, this.hrtfPanners.crtTv.pan, 0.0001, 3);
    mkLoop('radioNoise', this.buffers.pink, this.radioHpf, 0.0001, 3, { type: 'bandpass', freq: 1280, Q: 1.3 });
    mkLoop('radioCountry', this.buffers.radioCountry, this.radioHpf, 0.0001, 2);
    mkLoop('radioOldies', this.buffers.radioOldies, this.radioHpf, 0.0001, 2);
    mkLoop('horrorDrone', this.buffers.brown, this.hrtfPanners.stalker.pan, 0.0001, 1, { type: 'lowpass', freq: 420, Q: 1.2 });
    mkLoop('garageBallast', this.buffers.garageBallast, this.hrtfPanners.utilityAux.pan, 0.0001, 3);
    mkLoop('washerCycle', this.buffers.washerCycle, this.hrtfPanners.utilityAux.pan, 0.0001, 2);

    const rOsc = ctx.createOscillator(); rOsc.type = 'sine'; rOsc.frequency.value = 900;
    const rGain = ctx.createGain(); rGain.gain.value = 0.0001;
    rOsc.connect(rGain); rGain.connect(this.radioHpf); rOsc.start();
    const rVoice = { id: 'radioTone', priority: 3, birthTime: ctx.currentTime, sources: [rOsc], gainNode: rGain, persistent: true, dying: false };
    this.activeVoices.add(rVoice);
    this.loops.radioTone = { src: rOsc, gainNode: rGain, gain: rGain.gain, voice: rVoice };
  }

  countPhysicalSources(includeDying = true) {
    let n = 0;
    for (const v of this.activeVoices) {
      if (!includeDying && v.dying) continue;
      n += v.sources.length;
    }
    return n;
  }

  releaseVoice(v) {
    if (!this.activeVoices.has(v)) return;
    if (v.cleanupTid) { clearTimeout(v.cleanupTid); this.timers.delete(v.cleanupTid); v.cleanupTid = 0; }
    this.activeVoices.delete(v);
    if (v.pannerIdx >= 0 && this.transientPanners[v.pannerIdx]) this.transientPanners[v.pannerIdx].inUse = false;
    for (const s of v.sources) { try { s.stop(); } catch {} try { s.disconnect(); } catch {} }
    try { v.gainNode.disconnect(); } catch {}
  }

  admitSources(needed, priority) {
    if (!this.ctx || this.isDisposed || this.ctx.state !== 'running') return false;
    const now = this.ctx.currentTime;
    while (this.countPhysicalSources(false) + needed > this.MAX_TOTAL_SOURCES - 4 ||
           this.countPhysicalSources(true) + needed > this.MAX_TOTAL_SOURCES) {
      let best = null, bestScore = -1e9;
      for (const v of this.activeVoices) {
        if (v.persistent || v.dying || v.priority < priority) continue;
        const score = v.priority * 100 + (now - v.birthTime) * 5;
        if (score > bestScore) { bestScore = score; best = v; }
      }
      if (best) { this.stealVoice(best, now); continue; }
      let oldestDying = null;
      for (const v of this.activeVoices) {
        if (v.dying && (!oldestDying || v.birthTime < oldestDying.birthTime)) oldestDying = v;
      }
      if (oldestDying) { this.releaseVoice(oldestDying); continue; }
      if (priority >= 2) return false;
      break;
    }
    return true;
  }

  stealVoice(v, now) {
    if (v.dying) return;
    v.dying = true;
    const g = v.gainNode.gain;
    try {
      if (typeof g.cancelAndHoldAtTime === 'function') {
        g.cancelAndHoldAtTime(now);
      } else {
        const held = Math.max(0.0001, v.peakGain ? v.peakGain * Math.exp(-(now - v.birthTime) * 3.5) : 0.05);
        g.cancelScheduledValues(now);
        g.setValueAtTime(held, now);
      }
      g.linearRampToValueAtTime(0.0001, now + 0.015);
    } catch {}
    for (const s of v.sources) { try { s.stop(now + 0.018); } catch {} }
    if (v.cleanupTid) { clearTimeout(v.cleanupTid); this.timers.delete(v.cleanupTid); }
    const tid = window.setTimeout(() => this.releaseVoice(v), 24);
    v.cleanupTid = tid;
    this.timers.add(tid);
  }

  acquireTransientPanner(pos) {
    for (let i = 0; i < this.transientPanners.length; i++) {
      const slot = this.transientPanners[i];
      if (!slot.inUse) {
        slot.inUse = true;
        if (slot.pan.positionX) {
          slot.pan.positionX.setValueAtTime(pos[0], this.ctx.currentTime);
          slot.pan.positionY.setValueAtTime(pos[1], this.ctx.currentTime);
          slot.pan.positionZ.setValueAtTime(pos[2], this.ctx.currentTime);
        } else {
          slot.pan.setPosition(pos[0], pos[1], pos[2]);
        }
        return i;
      }
    }
    return -1;
  }

  registerVoice(sources, gainNode, priority, durationSec, pannerIdx = -1, peakGain = 0.4) {
    const now = this.ctx.currentTime;
    const v = { id: 'os', priority, birthTime: now, sources, gainNode, persistent: false, dying: false, pannerIdx, peakGain, cleanupTid: 0 };
    this.activeVoices.add(v);
    const tid = window.setTimeout(() => this.releaseVoice(v), Math.ceil((durationSec + 0.06) * 1000));
    v.cleanupTid = tid;
    this.timers.add(tid);
    return v;
  }

  computeOcclusion(ex, ey, ez, doorsMap) {
    const px = this.playerPos.x, py = this.playerPos.y + 1.5, pz = this.playerPos.z;
    const pFloor = py < -0.10 ? -1 : (py < 3.20 ? 0 : (py < 6.40 ? 1 : 2));
    const eFloor = ey < -0.10 ? -1 : (ey < 3.20 ? 0 : (ey < 6.40 ? 1 : 2));
    let wallHits = 0, closedDoorHits = 0;
    const key = pFloor === -1 ? '-1' : (pFloor === 0 ? '0' : (pFloor === 1 ? '1' : '2'));
    const segs = this.solidWalls[key] || [];
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (segmentsIntersect2D(px, pz, ex, ez, s[0], s[1], s[2], s[3])) wallHits++;
    }
    const dSegs = this.doorSegs[key] || [];
    for (let i = 0; i < dSegs.length; i++) {
      const d = dSegs[i];
      const doorObj = doorsMap.get(d.id);
      if (doorObj && doorObj.openRatio < 0.12) {
        if (segmentsIntersect2D(px, pz, ex, ez, d.seg[0], d.seg[1], d.seg[2], d.seg[3])) closedDoorHits++;
      }
    }
    if (pFloor === eFloor) {
      return clamp(wallHits * 0.25 + closedDoorHits * 0.16, 0, 1);
    }
    if (Math.abs(pFloor - eFloor) >= 2) {
      return clamp(0.88 + wallHits * 0.08 + closedDoorHits * 0.06, 0, 1);
    }
    const inMainStair = (x, z) => (x >= -2.70 && x <= 0.10 && z >= -5.00 && z <= 1.20);
    const inCellarStair = (x, z) => (x >= -5.10 && x <= -2.60 && z >= -6.40 && z <= -1.40);
    const inAtticStair = (x, z) => (x >= -1.10 && x <= 1.10 && z >= 2.40 && z <= 6.80);
    const lo = Math.min(pFloor, eFloor), hi = Math.max(pFloor, eFloor);
    let openShaft = false;
    if (lo === -1 && hi === 0) openShaft = inCellarStair(px, pz) || inCellarStair(ex, ez);
    else if (lo === 0 && hi === 1) openShaft = inMainStair(px, pz) || inMainStair(ex, ez);
    else if (lo === 1 && hi === 2) openShaft = inAtticStair(px, pz) || inAtticStair(ex, ez);
    const floorOcc = openShaft ? 0.25 : 1.0;
    return clamp(floorOcc * 0.68 + wallHits * 0.16 + closedDoorHits * 0.12, 0, 1);
  }

  update(dt, state) {
    if (!this.isReady || !this.ctx || this.isDisposed || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.playerPos.copy(state.playerPos);
    this.playerYaw = state.playerYaw;

    // Listener transform
    const L = this.ctx.listener;
    const fx = -Math.sin(state.playerYaw) * Math.cos(state.playerPitch);
    const fy = Math.sin(state.playerPitch);
    const fz = -Math.cos(state.playerYaw) * Math.cos(state.playerPitch);
    if (L.positionX) {
      L.positionX.setTargetAtTime(state.playerPos.x, now, 0.02);
      L.positionY.setTargetAtTime(state.eyeY, now, 0.02);
      L.positionZ.setTargetAtTime(state.playerPos.z, now, 0.02);
      L.forwardX.setTargetAtTime(fx, now, 0.02);
      L.forwardY.setTargetAtTime(fy, now, 0.02);
      L.forwardZ.setTargetAtTime(fz, now, 0.02);
      L.upX.setTargetAtTime(0, now, 0.02);
      L.upY.setTargetAtTime(1, now, 0.02);
      L.upZ.setTargetAtTime(0, now, 0.02);
    } else {
      L.setPosition(state.playerPos.x, state.eyeY, state.playerPos.z);
      L.setOrientation(fx, fy, fz, 0, 1, 0);
    }

    // Closet lowpass filter (420 Hz Q=0.85)
    const hiding = state.isHiding;
    const openMix = clamp(state.peekLean * 0.55 + state.closetCrackMix * 0.12, 0, 0.60);
    const targetFc = hiding ? 420.0 * Math.pow(20000.0 / 420.0, openMix) : 20000.0;
    this.worldMuffleFilter.frequency.setTargetAtTime(targetFc, now, 0.09);
    this.worldMuffleFilter.Q.setTargetAtTime(hiding ? 0.85 : 0.707, now, 0.09);
    this.closetWorldTrim.gain.setTargetAtTime(hiding ? 0.68 : 1.0, now, 0.09);

    // 15 Hz occlusion, 3-level basement echo, 9-window storm beds & room-specific ambient modulation
    this.occTimer += dt;
    this.windPhase += dt;
    if (this.occTimer >= 0.066) {
      this.occTimer = 0;
      const baseDepth = clamp((-state.playerPos.y - 0.15) / 2.8, 0, 1);
      const extDamp = 1.0 - 0.78 * baseDepth;

      // Basement pipe echo & subterranean damp drone
      this.basementEchoSend.gain.setTargetAtTime(0.0001 + 0.34 * baseDepth, now, 0.14);
      this.loops.basementDamp.gain.setTargetAtTime(0.0001 + 0.18 * baseDepth, now, 0.18);
      this.loops.rainBed.gain.setTargetAtTime(0.34 * extDamp, now, 0.16);

      const wMod = 0.5 + 0.5 * Math.sin(this.windPhase * 0.46) * Math.cos(this.windPhase * 0.74);
      this.loops.windBed.filter.frequency.setTargetAtTime(310 + 180 * wMod, now, 0.15);
      this.loops.windBed.gain.setTargetAtTime((0.09 + 0.10 * wMod + state.openWindowsCount * 0.04) * extDamp, now, 0.15);

      const pFloor = state.eyeY < -0.10 ? -1 : (state.eyeY >= 6.40 ? 2 : (state.eyeY >= 3.20 ? 1 : 0));
      let b1 = null, w1 = 0, d1 = 99, b2 = null, w2 = 0, openBoost = 1.0;
      for (let i = 0; i < state.windows.length; i++) {
        const win = state.windows[i];
        const floorPen = (win.floor !== pFloor) ? 5.2 : 0.0;
        const dist = Math.hypot(win.x - state.playerPos.x, win.y - state.eyeY, win.z - state.playerPos.z) + floorPen;
        if (win.isOpen && win.floor === pFloor && dist < 8.5) {
          openBoost = Math.max(openBoost, 2.1 - dist * 0.12);
        }
        const wt = (win.isOpen ? 2.4 : 1.0) / (dist * dist + 0.5);
        if (wt > w1) {
          if (b1 && b1.floor === win.floor && Math.hypot(win.x - b1.x, win.z - b1.z) < 8.5) {
            b2 = b1; w2 = w1;
          } else {
            b2 = null; w2 = 0;
          }
          b1 = win; w1 = wt; d1 = dist;
        } else if (wt > w2 && b1 && win.floor === b1.floor && Math.hypot(win.x - b1.x, win.z - b1.z) < 8.5) {
          b2 = win; w2 = wt;
        }
      }
      if (b1) {
        const wSum = w1 + (b2 ? w2 : 0);
        const wx = (b1.x * w1 + (b2 ? b2.x * w2 : 0)) / wSum;
        const wy = (b1.y * w1 + (b2 ? b2.y * w2 : 0)) / wSum;
        const wz = (b1.z * w1 + (b2 ? b2.z * w2 : 0)) / wSum;
        this.setPannerPos('winRain', wx, wy, wz);
        this.setPannerPos('winWind', wx, wy, wz);
        const prox = clamp(2.4 / (d1 + 1.0), 0.14, 1.0) * openBoost * extDamp;
        this.loops.winRain.gain.setTargetAtTime(clamp(0.24 * prox, 0.015, 0.60), now, 0.09);
        this.loops.winWind.gain.setTargetAtTime(clamp((0.06 + 0.16 * wMod) * prox, 0.01, 0.44), now, 0.09);
        this.loops.winWind.filter.frequency.setTargetAtTime(420 + 210 * wMod, now, 0.12);
      }

      // Utility HRTF Panner dynamic 3D routing (Laundry Washer > Attic Generator > Garage Ballast > Kitchen Generator)
      const wp = this.manifest.devices.washer.pos;
      const gp = this.manifest.devices.breakerGarage.pos;
      const kp = this.manifest.devices.breakerKitchen.pos;
      const ap = this.manifest.devices.breakerAttic.pos;
      const dWash = Math.hypot(wp[0] - state.playerPos.x, wp[1] - state.eyeY, wp[2] - state.playerPos.z);
      const dGar = Math.hypot(gp[0] - state.playerPos.x, gp[1] - state.eyeY, gp[2] - state.playerPos.z);
      const dKit = Math.hypot(kp[0] - state.playerPos.x, kp[1] - state.eyeY, kp[2] - state.playerPos.z);
      const dAtt = Math.hypot(ap[0] - state.playerPos.x, ap[1] - state.eyeY, ap[2] - state.playerPos.z);
      if (state.washerOn && state.powerOnline && dWash < 14.0) {
        this.setPannerPos('utilityAux', wp[0], wp[1], wp[2]);
        this.loops.washerCycle.gain.setTargetAtTime(0.32, now, 0.09);
        this.loops.garageBallast.gain.setTargetAtTime(0.0001, now, 0.09);
      } else if (state.powerOnline || (state.genFixed && (state.genFixed.kitchen || state.genFixed.attic))) {
        const atticOn = state.powerOnline || (state.genFixed && state.genFixed.attic);
        const kitchenOn = state.powerOnline || (state.genFixed && state.genFixed.kitchen);
        if (atticOn && dAtt < dKit && dAtt < dGar) {
          this.setPannerPos('utilityAux', ap[0], ap[1], ap[2]);
          this.loops.garageBallast.gain.setTargetAtTime(0.11, now, 0.12);
        } else if (state.powerOnline && dGar < dKit) {
          this.setPannerPos('utilityAux', 12.80, 3.10, 2.80);
          this.loops.garageBallast.gain.setTargetAtTime(0.14, now, 0.12);
        } else if (kitchenOn) {
          this.setPannerPos('utilityAux', kp[0], kp[1], kp[2]);
          this.loops.garageBallast.gain.setTargetAtTime(0.085, now, 0.12);
        } else {
          this.loops.garageBallast.gain.setTargetAtTime(0.0001, now, 0.12);
        }
        this.loops.washerCycle.gain.setTargetAtTime(0.0001, now, 0.09);
      } else {
        this.loops.washerCycle.gain.setTargetAtTime(0.0001, now, 0.09);
        this.loops.garageBallast.gain.setTargetAtTime(0.0001, now, 0.09);
      }

      // CRT TV, Study Radio & Stalker drone gains
      const crtGain = (state.crtOn && state.powerOnline) ? 0.28 : 0.0001;
      this.loops.crtStatic.gain.setTargetAtTime(crtGain, now, 0.08);

      // Haunted 1970s AM Radio runs on internal batteries / paranormal power even during blackouts!
      if (state.radioOn && !state.silenceCut) {
        let dNear = 99, nearIdx = 0;
        const stations = this.manifest.devices.radio.stations;
        for (let i = 0; i < stations.length; i++) {
          const d = Math.abs(state.radioFreq - stations[i]);
          if (d < dNear) { dNear = d; nearIdx = i; }
        }
        const clarity = 1.0 - clamp(dNear / 0.55, 0, 1);
        const staticG = 0.08 + 0.28 * (1.0 - clarity);
        this.loops.radioNoise.gain.setTargetAtTime(staticG, now, 0.06);
        const toneG = (dNear > 0.02 && dNear < 1.8) ? 0.06 * (1 - dNear / 1.8) : 0.0001;
        this.loops.radioTone.src.frequency.setTargetAtTime(clamp(dNear * 1850, 55, 3100), now, 0.05);
        this.loops.radioTone.gain.setTargetAtTime(toneG, now, 0.05);
        // Music Agent 4: Sanity & entity-proximity haunted tape slow-down/pitch-sag!
        const sag = 1.0 - clamp(state.combinedStress * 0.20, 0, 0.22);
        const isCountry = (nearIdx === 0 || nearIdx === 2);
        this.loops.radioCountry.src.playbackRate.setTargetAtTime(sag, now, 0.14);
        this.loops.radioOldies.src.playbackRate.setTargetAtTime(sag, now, 0.14);
        this.loops.radioCountry.gain.setTargetAtTime(isCountry ? Math.max(0.0001, 0.44 * clarity) : 0.0001, now, 0.08);
        this.loops.radioOldies.gain.setTargetAtTime(!isCountry ? Math.max(0.0001, 0.44 * clarity) : 0.0001, now, 0.08);
      } else {
        this.loops.radioNoise.gain.setTargetAtTime(0.0001, now, 0.05);
        this.loops.radioTone.gain.setTargetAtTime(0.0001, now, 0.05);
        this.loops.radioCountry.gain.setTargetAtTime(0.0001, now, 0.05);
        this.loops.radioOldies.gain.setTargetAtTime(0.0001, now, 0.05);
      }

      this.setPannerPos('stalker', state.stalkerPos.x, state.stalkerPos.y + 1.55, state.stalkerPos.z);
      const droneG = state.stalkerActive ? clamp(state.stalkerThreat * 0.34, 0.0001, 0.36) : 0.0001;
      this.loops.horrorDrone.gain.setTargetAtTime(droneG, now, 0.10);

      for (let i = 0; i < this.hrtfPannerList.length; i++) {
        const slot = this.hrtfPannerList[i];
        const occ = this.computeOcclusion(slot.pos.x, slot.pos.y, slot.pos.z, state.doorsMap);
        const fc = 18000 * Math.pow(650 / 18000, occ);
        slot.occFilter.frequency.setTargetAtTime(fc, now, 0.07);
        slot.occGain.gain.setTargetAtTime(1.0 - 0.54 * occ, now, 0.07);
      }
    }

    // Heartbeat (62..164 BPM) + stressed breathing / sprint exhaustion panting (SFX Agent 2)
    this.heartbeatStress = state.combinedStress;
    this.heartbeatBpm = 62 + 102 * Math.pow(this.heartbeatStress, 1.25);
    const activePlay = (state.mode === 'PLAYING' || state.mode === 'WIRE_REPAIR' || state.mode === 'JUMPSCARE');
    if (this.heartbeatStress > 0.20 && activePlay) {
      const period = 60 / this.heartbeatBpm;
      this.heartbeatPhase += dt;
      if (this.heartbeatPhase >= period) {
        this.heartbeatPhase %= period;
        this.playHeartbeatPulse(clamp((this.heartbeatStress - 0.20) / 0.80, 0.08, 1.0), period);
      }
    }
    if (activePlay && (state.exhaustion > 0.15 || this.heartbeatStress > 0.42)) {
      this.breathAccum -= dt;
      if (this.breathAccum <= 0) {
        const intensity = clamp(Math.max(state.exhaustion * 0.9, (this.heartbeatStress - 0.35) * 0.85), 0.12, 1.0);
        this.breathAccum = lerp(2.15, 0.92, intensity);
        this.playBreathCycle(intensity);
      }
    }

    // Diegetic Wall Clock, Bathroom Drip, Basement Puddle Drip & Metallic Pipe Groan
    if (state.mode === 'PLAYING' || state.mode === 'WIRE_REPAIR') {
      this.clockAccum += dt;
      if (this.clockAccum >= 1.0) {
        this.clockAccum -= 1.0;
        const cp = this.manifest.devices.clock.pos;
        if (Math.hypot(cp[0] - state.playerPos.x, cp[1] - state.eyeY, cp[2] - state.playerPos.z) < 9.5) {
          this.playClockTick(cp);
        }
      }
      this.dripAccum -= dt;
      if (this.dripAccum <= 0) {
        this.dripAccum = 2.6 + Math.random() * 2.2;
        const dp = this.manifest.devices.drip.pos;
        if (Math.hypot(dp[0] - state.playerPos.x, dp[1] - state.eyeY, dp[2] - state.playerPos.z) < 9.5) {
          this.playWaterDrip(dp, false);
        }
      }
      this.baseDripAccum -= dt;
      if (this.baseDripAccum <= 0) {
        this.baseDripAccum = 1.7 + Math.random() * 1.9;
        const bp = this.manifest.devices.basementDrip.pos;
        if (state.playerPos.y < -0.5 && Math.hypot(bp[0] - state.playerPos.x, bp[2] - state.playerPos.z) < 12.0) {
          this.playWaterDrip(bp, true);
        }
      }
      this.pipeClankAccum -= dt;
      if (this.pipeClankAccum <= 0) {
        this.pipeClankAccum = 10.0 + Math.random() * 11.0;
        if (state.playerPos.y < -0.6) {
          this.playPipeClank([-2.4 + Math.random() * 4.0, -0.45, -4.5 + Math.random() * 6.0]);
        }
      }
    }
  }

  playHeartbeatPulse(intensity, period) {
    if (!this.isReady || !this.admitSources(2, 1)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(1.0, now);
    g.connect(this.playerSfxBus);
    const o1 = ctx.createOscillator(); o1.type = 'sine';
    o1.frequency.setValueAtTime(56, now); o1.frequency.exponentialRampToValueAtTime(30, now + 0.085);
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(0.45 * intensity, now + 0.015);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    o1.connect(g1); g1.connect(g); o1.start(now); o1.stop(now + 0.12);

    const t2 = now + clamp(period * 0.18, 0.11, 0.21);
    const o2 = ctx.createOscillator(); o2.type = 'sine';
    o2.frequency.setValueAtTime(66, t2); o2.frequency.exponentialRampToValueAtTime(34, t2 + 0.075);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t2);
    g2.gain.linearRampToValueAtTime(0.32 * intensity, t2 + 0.012);
    g2.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.095);
    o2.connect(g2); g2.connect(g); o2.start(t2); o2.stop(t2 + 0.11);
    g.gain.setValueAtTime(1.0, now);
    this.registerVoice([o1, o2], g, 1, 0.34, -1, 0.45 * intensity);
  }

  // Audio Agent 2: Distinct multi-surface footsteps (wood / tile / concrete + slapback echo)
  playFootstep(pos, speedMode, surface = 'wood', isStalker = false, useTransient = false) {
    if (isStalker) this.onCaption('stalker_step', 'PASSOS PESADOS', pos, 18, true);
    if (!this.isReady || !this.admitSources(2, isStalker ? 1 : 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    let pIdx = -1;
    let dest = this.playerSfxBus;
    if (useTransient) {
      pIdx = this.acquireTransientPanner(pos);
      dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    } else if (isStalker) {
      dest = this.hrtfPanners.stalker.pan;
    }
    const vol = isStalker ? 0.58 : (speedMode === 'sprint' ? 0.35 : (speedMode === 'crouch' ? 0.10 : 0.22));
    const pitchJ = 0.88 + Math.random() * 0.24;

    const g = ctx.createGain(); g.gain.value = 1; g.connect(dest);
    if (surface === 'concrete' && !isStalker) g.connect(this.concreteSlapSend);

    const osc = ctx.createOscillator();
    const ns = ctx.createBufferSource();
    ns.buffer = surface === 'concrete' ? this.buffers.white : this.buffers.pink;
    const bpf = ctx.createBiquadFilter(); bpf.type = 'bandpass';

    let fStart = 118, fEnd = 42, nFreq = 760, nQ = 1.8, nDur = 0.08, nMul = 0.65;
    if (surface === 'tile') {
      osc.type = 'sine';
      fStart = 245; fEnd = 78; nFreq = 2950; nQ = 2.6; nDur = 0.048; nMul = 0.72;
    } else if (surface === 'concrete') {
      osc.type = 'triangle';
      fStart = 152; fEnd = 52; nFreq = 1650; nQ = 1.1; nDur = 0.072; nMul = 0.88;
    } else if (surface === 'carpet') {
      osc.type = 'sine';
      fStart = 78; fEnd = 30; nFreq = 420; nQ = 1.1; nDur = 0.095; nMul = 0.42;
    } else {
      osc.type = 'triangle';
      fStart = 116; fEnd = 40; nFreq = 680; nQ = 1.9; nDur = 0.088; nMul = 0.60;
    }
    if (isStalker) { fStart *= 0.62; fEnd = 26; nFreq *= 0.75; }

    osc.frequency.setValueAtTime(fStart * pitchJ, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, fEnd * pitchJ), now + 0.095);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, now); og.gain.linearRampToValueAtTime(vol, now + 0.004); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    osc.connect(og); og.connect(g); osc.start(now); osc.stop(now + 0.12);

    bpf.frequency.value = nFreq * pitchJ; bpf.Q.value = nQ;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now); ng.gain.linearRampToValueAtTime(vol * nMul, now + 0.004); ng.gain.exponentialRampToValueAtTime(0.0001, now + nDur);
    ns.connect(bpf); bpf.connect(ng); ng.connect(g);
    ns.start(now, Math.random() * 2.2, nDur + 0.015);
    this.registerVoice([osc, ns], g, isStalker ? 1 : 2, 0.14, pIdx, vol);
  }

  playDoor(pos, kind = 'open') {
    if (kind === 'slam') this.onCaption('door_slam', 'PORTA BATE COM FORÇA', pos, 20, true);
    else if (kind === 'creak') this.onCaption('door_creak', 'PORTA RANGE', pos, 15, false);
    if (!this.isReady || !this.admitSources(2, kind === 'slam' ? 1 : 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(dest);
    const sources = [];
    let dur = 0.45;
    if (kind === 'slam') {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(110, now); o.frequency.exponentialRampToValueAtTime(28, now + 0.22);
      const og = ctx.createGain(); og.gain.setValueAtTime(0.82, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
      o.connect(og); og.connect(g); o.start(now); o.stop(now + 0.28); sources.push(o);
      const n = ctx.createBufferSource(); n.buffer = this.buffers.pink;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200;
      const ng = ctx.createGain(); ng.gain.setValueAtTime(0.68, now); ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      n.connect(lp); lp.connect(ng); ng.connect(g); n.start(now, 0, 0.26); sources.push(n);
    } else if (kind === 'locked') {
      const o = ctx.createOscillator(); o.type = 'square';
      o.frequency.setValueAtTime(220, now); o.frequency.setValueAtTime(160, now + 0.06);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      const og = ctx.createGain(); og.gain.setValueAtTime(0.28, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      o.connect(lp); lp.connect(og); og.connect(g); o.start(now); o.stop(now + 0.18); sources.push(o);
      dur = 0.22;
    } else {
      // Deep, warm wooden door hinge creak + soft wooden frame thump (NO sharp pistol-snap!)
      const isClose = kind === 'close';
      const o = ctx.createOscillator(); o.type = 'triangle';
      const f0 = isClose ? 175 : 128, f1 = isClose ? 112 : 186;
      o.frequency.setValueAtTime(f0, now);
      o.frequency.exponentialRampToValueAtTime(f1 * 0.92, now + 0.16);
      o.frequency.exponentialRampToValueAtTime(f1, now + 0.38);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 1.8;
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, now);
      og.gain.linearRampToValueAtTime(0.14, now + 0.06);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);
      o.connect(lp); lp.connect(og); og.connect(g); o.start(now); o.stop(now + 0.46); sources.push(o);
      // Soft wooden latch / jamb settle thump
      const th = ctx.createOscillator(); th.type = 'sine';
      const thAt = isClose ? now + 0.24 : now + 0.02;
      th.frequency.setValueAtTime(isClose ? 92 : 118, thAt);
      th.frequency.exponentialRampToValueAtTime(38, thAt + 0.11);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, thAt);
      tg.gain.linearRampToValueAtTime(isClose ? 0.28 : 0.14, thAt + 0.015);
      tg.gain.exponentialRampToValueAtTime(0.0001, thAt + 0.13);
      th.connect(tg); tg.connect(g); th.start(thAt); th.stop(thAt + 0.14); sources.push(th);
      dur = 0.48;
    }
    this.registerVoice(sources, g, kind === 'slam' ? 1 : 2, dur, pIdx, 0.5);
  }

  // Audio Agent 2: Heavy Cellar Door iron bolt slide & deep groan
  playCellarDoor(pos, unboltOnly = false) {
    this.onCaption('cellar_door', unboltOnly ? 'TRANCA DE FERRO ARRASTA' : 'PORTA DO PORÃO RANGE', pos, 18, false);
    if (!this.isReady || !this.admitSources(2, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(dest);
    const oDur = unboltOnly ? 0.28 : 0.68;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(unboltOnly ? 320 : 125, now);
    o.frequency.exponentialRampToValueAtTime(unboltOnly ? 110 : 58, now + (unboltOnly ? 0.22 : 0.62));
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = unboltOnly ? 1450 : 340; bp.Q.value = 4.2;
    const og = ctx.createGain(); og.gain.setValueAtTime(0.0001, now); og.gain.linearRampToValueAtTime(0.38, now + 0.006); og.gain.exponentialRampToValueAtTime(0.0001, now + (unboltOnly ? 0.26 : 0.66));
    o.connect(bp); bp.connect(og); og.connect(g); o.start(now); o.stop(now + oDur);
    const n = ctx.createBufferSource(); n.buffer = this.buffers.pink;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 780;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0.0001, now); ng.gain.linearRampToValueAtTime(0.32, now + 0.006); ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    n.connect(lp); lp.connect(ng); ng.connect(g); n.start(now, 0, 0.34);
    this.registerVoice([o, n], g, 2, unboltOnly ? 0.36 : 0.70, pIdx, 0.42);
  }

  // Audio Agent 2: Garage Overhead Steel Gate metallic rattle & clunk
  playGarageGateRattle(pos) {
    this.onCaption('garage_gate', 'PORTÃO DA GARAGEM SACODE', pos, 22, true);
    if (!this.isReady || !this.admitSources(2, 1)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(dest);
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(165, now); o.frequency.exponentialRampToValueAtTime(52, now + 0.48);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 920; bp.Q.value = 5.0;
    const og = ctx.createGain(); og.gain.setValueAtTime(0.55, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    o.connect(bp); bp.connect(og); og.connect(g); o.start(now); o.stop(now + 0.54);
    const n = ctx.createBufferSource(); n.buffer = this.buffers.white;
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2100; hp.Q.value = 2.4;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0.42, now); ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    n.connect(hp); hp.connect(ng); ng.connect(g); n.start(now, 0, 0.38);
    this.registerVoice([o, n], g, 1, 0.56, pIdx, 0.55);
  }

  // Audio Agent 2: Sliding drawer track scrape
  playDrawerSlide(pos, isMetal = false) {
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.24, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    g.connect(dest);
    const n = ctx.createBufferSource(); n.buffer = isMetal ? this.buffers.white : this.buffers.pink;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = isMetal ? 1900 : 620; bp.Q.value = 2.2;
    n.connect(bp); bp.connect(g); n.start(now, Math.random(), 0.30);
    this.registerVoice([n], g, 2, 0.32, pIdx, 0.24);
  }

  // Audio Agent 1: Basement overhead metallic pipe groan/clank
  playPipeClank(pos) {
    this.onCaption('pipe_clank', 'CANOS DO PORÃO ESTALAM', pos, 16, false);
    if (!this.isReady || !this.admitSources(1, 3)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    if (pIdx < 0) return;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.26, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.82);
    g.connect(this.transientPanners[pIdx].pan);
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(420 + Math.random() * 140, now);
    o.frequency.exponentialRampToValueAtTime(210, now + 0.72);
    o.connect(g); o.start(now); o.stop(now + 0.85);
    this.registerVoice([o], g, 3, 0.88, pIdx, 0.26);
  }

  playWindow(pos, isSlam = false) {
    if (isSlam) this.onCaption('win_slam', 'JANELA BATE', pos, 20, true);
    if (!this.isReady || !this.admitSources(2, isSlam ? 1 : 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(dest);
    const n = ctx.createBufferSource(); n.buffer = this.buffers.pink;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = isSlam ? 520 : 1200; bp.Q.value = 1.6;
    const ng = ctx.createGain();
    const dur = isSlam ? 0.28 : 0.36;
    ng.gain.setValueAtTime(isSlam ? 0.72 : 0.25, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    n.connect(bp); bp.connect(ng); ng.connect(g); n.start(now, Math.random() * 2, dur + 0.02);
    const sources = [n];
    if (isSlam) {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(140, now); o.frequency.exponentialRampToValueAtTime(38, now + 0.22);
      const og = ctx.createGain(); og.gain.setValueAtTime(0.65, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      o.connect(og); og.connect(g); o.start(now); o.stop(now + 0.25); sources.push(o);
    }
    this.registerVoice(sources, g, isSlam ? 1 : 2, dur + 0.05, pIdx, 0.5);
  }

  playThunder(pos) {
    this.onCaption('thunder', 'TROVÃO LÁ FORA', pos, 32, false);
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(dest);
    const thBuf = this.decodedAssets.get('thunder');
    const sources = [];
    let dur = 2.9;
    if (thBuf) {
      const s = ctx.createBufferSource(); s.buffer = thBuf;
      const off = thBuf.duration > 3.6 ? Math.random() * (thBuf.duration - 3.5) : 0;
      const len = Math.min(3.3, Math.max(0.2, thBuf.duration - off));
      dur = len;
      const sg = ctx.createGain(); sg.gain.setValueAtTime(0.0001, now); sg.gain.linearRampToValueAtTime(0.55, now + 0.012); sg.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.15, len - 0.04));
      s.connect(sg); sg.connect(g); s.start(now, off, len);
      sources.push(s);
    } else {
      const n = ctx.createBufferSource(); n.buffer = this.buffers.brown;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(420, now); lp.frequency.exponentialRampToValueAtTime(75, now + 2.6);
      const ng = ctx.createGain(); ng.gain.setValueAtTime(0.0001, now); ng.gain.linearRampToValueAtTime(0.75, now + 0.015); ng.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
      n.connect(lp); lp.connect(ng); ng.connect(g); n.start(now, 0, 2.9); sources.push(n);
    }
    this.registerVoice(sources, g, 2, dur + 0.06, pIdx, 0.65);
  }

  playBanishCrackle(progress = 0.5) {
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.18 + 0.14 * progress, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    g.connect(this.playerSfxBus);
    const n = ctx.createBufferSource(); n.buffer = this.buffers.white;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = 1800 + progress * 1600; bp.Q.value = 3.2;
    n.connect(bp); bp.connect(g); n.start(now, Math.random() * 1.5, 0.095);
    this.registerVoice([n], g, 2, 0.11, -1, 0.28);
  }

  playClockTick(pos) {
    if (!this.isReady || !this.admitSources(1, 3)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    if (pIdx < 0) return;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.13, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    g.connect(this.transientPanners[pIdx].pan);
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(1650 + (Math.random() < 0.5 ? 180 : 0), now);
    o.connect(g); o.start(now); o.stop(now + 0.032);
    this.registerVoice([o], g, 3, 0.05, pIdx, 0.13);
  }

  playWaterDrip(pos, isBasementPuddle = false) {
    if (!this.isReady || !this.admitSources(1, 3)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    if (pIdx < 0) return;
    const g = ctx.createGain();
    g.gain.setValueAtTime(isBasementPuddle ? 0.22 : 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (isBasementPuddle ? 0.12 : 0.09));
    g.connect(this.transientPanners[pIdx].pan);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(isBasementPuddle ? 880 : 1180, now);
    o.frequency.exponentialRampToValueAtTime(isBasementPuddle ? 1950 : 2250, now + 0.08);
    o.connect(g); o.start(now); o.stop(now + 0.13);
    this.registerVoice([o], g, 3, 0.14, pIdx, 0.20);
  }

  playFloorCreak(pos) {
    this.onCaption('creak', 'ASSOALHO RANGE', pos, 15, false);
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.18, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    g.connect(dest);
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(155 + Math.random() * 45, now);
    o.frequency.linearRampToValueAtTime(98, now + 0.38);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 390; bp.Q.value = 6.5;
    o.connect(bp); bp.connect(g); o.start(now); o.stop(now + 0.44);
    this.registerVoice([o], g, 2, 0.46, pIdx, 0.18);
  }

  playWhisper(pos) {
    this.onCaption('whisper', 'SUSSURROS DISTORCIDOS', pos, 16, true);
    if (!this.isReady || !this.admitSources(1, 1)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldVoiceBus;
    const n = ctx.createBufferSource(); n.buffer = this.buffers.pink;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.25);
    g.gain.linearRampToValueAtTime(0.18, now + 0.72);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);
    g.connect(dest);
    for (const freq of [720, 1420, 2650]) {
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(freq, now); f.Q.value = 6.2;
      f.frequency.linearRampToValueAtTime(freq * (0.85 + Math.random() * 0.3), now + 1.1);
      n.connect(f); f.connect(g);
    }
    n.start(now, Math.random() * 2, 1.4);
    this.registerVoice([n], g, 1, 1.45, pIdx, 0.32);
  }

  playPaintingDrop(pos) {
    this.onCaption('painting_drop', 'QUADRO CAI NO CHÃO', pos, 18, true);
    if (!this.isReady || !this.admitSources(2, 1)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(dest);
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(160, now); o.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    const og = ctx.createGain(); og.gain.setValueAtTime(0.65, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.20);
    o.connect(og); og.connect(g); o.start(now); o.stop(now + 0.22);
    const n = ctx.createBufferSource(); n.buffer = this.buffers.white;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2100;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0.32, now); ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    n.connect(hp); hp.connect(ng); ng.connect(g); n.start(now, 0, 0.20);
    this.registerVoice([o, n], g, 1, 0.25, pIdx, 0.65);
  }

  playFlashlightClick(isOn) {
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.28, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    g.connect(this.playerSfxBus);
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(isOn ? 1850 : 1280, now); o.frequency.exponentialRampToValueAtTime(420, now + 0.035);
    o.connect(g); o.start(now); o.stop(now + 0.048);
    this.registerVoice([o], g, 2, 0.06, -1, 0.28);
  }

  playBatteryReload() {
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.26, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    g.connect(this.playerSfxBus);
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(640, now); o.frequency.setValueAtTime(1120, now + 0.07);
    o.connect(g); o.start(now); o.stop(now + 0.19);
    this.registerVoice([o], g, 2, 0.20, -1, 0.26);
  }

  playPickup(isKey = false) {
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.25, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    g.connect(this.uiBus);
    const o = ctx.createOscillator(); o.type = isKey ? 'sine' : 'triangle';
    o.frequency.setValueAtTime(isKey ? 2400 : 720, now);
    o.frequency.exponentialRampToValueAtTime(isKey ? 3200 : 1080, now + 0.14);
    o.connect(g); o.start(now); o.stop(now + 0.25);
    this.registerVoice([o], g, 2, 0.26, -1, 0.25);
  }

  playClothRustle(vol = 0.14) {
    if (!this.isReady || !this.admitSources(1, 3)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    g.connect(this.playerSfxBus);
    const n = ctx.createBufferSource(); n.buffer = this.buffers.pink;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1450; bp.Q.value = 1.2;
    n.connect(bp); bp.connect(g); n.start(now, Math.random() * 2, 0.20);
    this.registerVoice([n], g, 3, 0.22, -1, vol);
  }

  playBreathCycle(intensity = 0.5) {
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const dur = lerp(0.55, 0.34, intensity);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.11 * intensity, now + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    g.connect(this.playerSfxBus);
    const n = ctx.createBufferSource(); n.buffer = this.buffers.pink;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.setValueAtTime(920, now); bp.frequency.linearRampToValueAtTime(640, now + dur); bp.Q.value = 2.6;
    n.connect(bp); bp.connect(g); n.start(now, Math.random() * 2, dur + 0.03);
    this.registerVoice([n], g, 2, dur + 0.06, -1, 0.11 * intensity);
  }

  // SFX Agent 3: Hollow 3-tap knock inside drywall (verified Wikimedia buffer + procedural fallback!)
  playWallKnock(pos) {
    this.onCaption('wall_knock', 'BATIDAS DENTRO DA PAREDE', pos, 20, true);
    if (!this.isReady || !this.admitSources(1, 1)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(dest);
    const knBuf = this.decodedAssets.get('wall_knock');
    if (knBuf) {
      const s = ctx.createBufferSource(); s.buffer = knBuf;
      s.playbackRate.value = 0.88 + Math.random() * 0.14;
      const len = Math.min(1.4, Math.max(0.15, knBuf.duration));
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
      const sg = ctx.createGain(); sg.gain.setValueAtTime(0.0001, now); sg.gain.linearRampToValueAtTime(0.62, now + 0.006); sg.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.12, len - 0.04));
      s.connect(lp); lp.connect(sg); sg.connect(g); s.start(now, 0, len);
      this.registerVoice([s], g, 1, len + 0.05, pIdx, 0.62);
      return;
    }
    const o = ctx.createOscillator(); o.type = 'triangle';
    const og = ctx.createGain(); og.gain.setValueAtTime(0.0001, now);
    for (let k = 0; k < 3; k++) {
      const tk = now + k * 0.24;
      o.frequency.setValueAtTime(168 - k * 10, tk);
      o.frequency.exponentialRampToValueAtTime(64, tk + 0.08);
      og.gain.setValueAtTime(0.0001, tk);
      og.gain.linearRampToValueAtTime(0.55, tk + 0.005);
      og.gain.exponentialRampToValueAtTime(0.0001, tk + 0.12);
    }
    o.connect(og); og.connect(g); o.start(now); o.stop(now + 0.90);
    this.registerVoice([o], g, 1, 0.95, pIdx, 0.55);
  }

  // SFX Agent 3: Scratching behind plaster wall
  playPlasterScratch(pos) {
    this.onCaption('scratch', 'ARRANHÕES ATRÁS DA PAREDE', pos, 16, true);
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, now);
    for (let k = 0; k < 4; k++) {
      const tk = now + k * 0.22;
      g.gain.setValueAtTime(0.0001, tk);
      g.gain.linearRampToValueAtTime(0.26, tk + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, tk + 0.18);
    }
    g.connect(dest);
    const n = ctx.createBufferSource(); n.buffer = this.buffers.white;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2850; bp.Q.value = 4.2;
    n.connect(bp); bp.connect(g); n.start(now, Math.random(), 0.95);
    this.registerVoice([n], g, 2, 1.0, pIdx, 0.26);
  }

  // SFX Agent 3: Window glass tapping / vibration (verified Wikimedia buffer + procedural fallback!)
  playGlassTap(pos) {
    this.onCaption('glass_tap', 'BATIDAS NO VIDRO DA JANELA', pos, 18, true);
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(dest);
    const gtBuf = this.decodedAssets.get('glass_tap');
    if (gtBuf) {
      const s = ctx.createBufferSource(); s.buffer = gtBuf;
      const len = Math.min(1.0, Math.max(0.15, gtBuf.duration));
      const sg = ctx.createGain(); sg.gain.setValueAtTime(0.0001, now); sg.gain.linearRampToValueAtTime(0.42, now + 0.005); sg.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.12, len - 0.04));
      s.connect(sg); sg.connect(g); s.start(now, 0, len);
      this.registerVoice([s], g, 2, len + 0.05, pIdx, 0.42);
      return;
    }
    const o = ctx.createOscillator(); o.type = 'sine';
    const og = ctx.createGain(); og.gain.setValueAtTime(0.0001, now);
    for (let k = 0; k < 3; k++) {
      const tk = now + k * 0.19;
      o.frequency.setValueAtTime(2480 + k * 90, tk);
      og.gain.setValueAtTime(0.0001, tk);
      og.gain.linearRampToValueAtTime(0.24, tk + 0.004);
      og.gain.exponentialRampToValueAtTime(0.0001, tk + 0.06);
    }
    o.connect(og); og.connect(g); o.start(now); o.stop(now + 0.70);
    this.registerVoice([o], g, 2, 0.74, pIdx, 0.24);
  }

  playLockTumbler(pos) {
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.playerSfxBus;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.32, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    g.connect(dest);
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(980, now); o.frequency.setValueAtTime(1480, now + 0.045); o.frequency.setValueAtTime(640, now + 0.095);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 2.0;
    o.connect(bp); bp.connect(g); o.start(now); o.stop(now + 0.17);
    this.registerVoice([o], g, 2, 0.19, pIdx, 0.32);
  }

  playRadioRelayClick(pos, turningOn = true) {
    if (turningOn) this.onCaption('radio_on', 'RÁDIO AM DE 1970 LIGA SOZINHO', pos, 24, false);
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const pIdx = this.acquireTransientPanner(pos);
    const dest = pIdx >= 0 ? this.transientPanners[pIdx].pan : this.worldSfxBus;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.34, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    g.connect(dest);
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(turningOn ? 1120 : 740, now); o.frequency.exponentialRampToValueAtTime(220, now + 0.05);
    o.connect(g); o.start(now); o.stop(now + 0.09);
    this.registerVoice([o], g, 2, 0.11, pIdx, 0.34);
  }

  playNoteRustle() {
    if (!this.isReady || !this.admitSources(1, 2)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.22, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    g.connect(this.uiBus);
    const n = ctx.createBufferSource(); n.buffer = this.buffers.white;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 1.4;
    n.connect(bp); bp.connect(g); n.start(now, Math.random(), 0.17);
    this.registerVoice([n], g, 2, 0.18, -1, 0.22);
  }

  playWireSnap(isCorrect) {
    if (!this.isReady || !this.admitSources(2, 1)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(this.uiBus);
    const sources = [];
    if (isCorrect) {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(1420, now); o.frequency.exponentialRampToValueAtTime(620, now + 0.04);
      const og = ctx.createGain(); og.gain.setValueAtTime(0.28, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      o.connect(og); og.connect(g); o.start(now); o.stop(now + 0.065); sources.push(o);
    } else {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(145, now);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 2.0;
      const og = ctx.createGain(); og.gain.setValueAtTime(0.42, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      o.connect(bp); bp.connect(og); og.connect(g); o.start(now); o.stop(now + 0.15); sources.push(o);
      const n = ctx.createBufferSource(); n.buffer = this.buffers.white;
      const ng = ctx.createGain(); ng.gain.setValueAtTime(0.32, now); ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      n.connect(ng); ng.connect(g); n.start(now, 0, 0.13); sources.push(n);
    }
    this.registerVoice(sources, g, 1, 0.18, -1, 0.35);
  }

  playBreakerThrow(powerOn, panelPos = null) {
    const pos = panelPos || this.manifest.devices.breakerKitchen.pos;
    this.onCaption('breaker', powerOn ? 'ENERGIA RESTAURADA' : 'DISJUNTOR DESARMOU — SEM ENERGIA', pos, 30, !powerOn);
    if (!this.isReady || !this.admitSources(1, 0)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(this.playerSfxBus);
    const dur = powerOn ? 0.38 : 0.92;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(powerOn ? 58 : 130, now);
    o.frequency.exponentialRampToValueAtTime(powerOn ? 120 : 28, now + (powerOn ? 0.25 : 0.85));
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const og = ctx.createGain(); og.gain.setValueAtTime(0.0001, now); og.gain.linearRampToValueAtTime(0.45, now + 0.008); og.gain.exponentialRampToValueAtTime(0.0001, now + (powerOn ? 0.35 : 0.90));
    o.connect(lp); lp.connect(og); og.connect(g); o.start(now); o.stop(now + dur);
    this.registerVoice([o], g, 0, dur + 0.03, -1, 0.45);
  }

  playHorrorSting(intensity = 1.0) {
    const amt = Math.max(0.05, intensity);
    const needed = amt >= 0.85 ? 3 : 2;
    if (!this.isReady || !this.admitSources(needed, 0)) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const g = ctx.createGain(); g.gain.value = 1; g.connect(this.playerSfxBus);
    const o1 = ctx.createOscillator(); o1.type = 'sine';
    o1.frequency.setValueAtTime(76, now); o1.frequency.exponentialRampToValueAtTime(24, now + 0.65);
    const g1 = ctx.createGain(); g1.gain.setValueAtTime(0.0001, now); g1.gain.linearRampToValueAtTime(0.68 * amt, now + 0.006); g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
    o1.connect(g1); g1.connect(g); o1.start(now); o1.stop(now + 0.75);

    const droneBuf = this.decodedAssets.get('horror_drone');
    let src2;
    if (droneBuf) {
      src2 = ctx.createBufferSource(); src2.buffer = droneBuf; src2.playbackRate.value = 1.45;
      const off = droneBuf.duration > 1.6 ? 0.4 : 0;
      const len = Math.min(1.2, Math.max(0.15, droneBuf.duration - off));
      const g2 = ctx.createGain(); g2.gain.setValueAtTime(0.0001, now); g2.gain.linearRampToValueAtTime(0.50 * amt, now + 0.008); g2.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.12, len - 0.04));
      src2.connect(g2); g2.connect(g); src2.start(now, off, len);
    } else {
      src2 = ctx.createOscillator(); src2.type = 'sawtooth';
      src2.frequency.setValueAtTime(233, now); src2.frequency.exponentialRampToValueAtTime(118, now + 0.95);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1150; bp.Q.value = 3.2;
      const g2 = ctx.createGain(); g2.gain.setValueAtTime(0.0001, now); g2.gain.linearRampToValueAtTime(0.40 * amt, now + 0.008); g2.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
      src2.connect(bp); bp.connect(g2); g2.connect(g); src2.start(now); src2.stop(now + 1.05);
    }
    // Sharp dissonant metallic horror screech harmonic on intense jumpscares
    if (amt >= 0.85) {
      const sc = ctx.createOscillator(); sc.type = 'sawtooth';
      sc.frequency.setValueAtTime(1180, now); sc.frequency.exponentialRampToValueAtTime(640, now + 0.34);
      const sbp = ctx.createBiquadFilter(); sbp.type = 'bandpass'; sbp.frequency.value = 1850; sbp.Q.value = 2.6;
      const sg = ctx.createGain(); sg.gain.setValueAtTime(0.0001, now); sg.gain.linearRampToValueAtTime(0.35 * amt, now + 0.006); sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      sc.connect(sbp); sbp.connect(sg); sg.connect(g); sc.start(now); sc.stop(now + 0.44);
      this.registerVoice([o1, src2, sc], g, 0, 1.25, -1, 0.80 * amt);
    } else {
      this.registerVoice([o1, src2], g, 0, 1.25, -1, 0.70 * amt);
    }
  }

  resetForNewRun() {
    this.heartbeatPhase = 0; this.heartbeatBpm = 62; this.heartbeatStress = 0;
    this.occTimer = 0; this.windPhase = 0; this.breathAccum = 2.5;
    this.clockAccum = 0; this.dripAccum = 2.0; this.baseDripAccum = 1.4; this.pipeClankAccum = 9.0;
    if (!this.ctx || this.isDisposed) return;
    const now = this.ctx.currentTime;
    for (const v of Array.from(this.activeVoices)) {
      if (!v.persistent) this.stealVoice(v, now);
    }
    this.worldMuffleFilter.frequency.setTargetAtTime(20000, now, 0.03);
    this.worldMuffleFilter.Q.setTargetAtTime(0.707, now, 0.03);
    this.closetWorldTrim.gain.setTargetAtTime(1.0, now, 0.03);
    this.basementEchoSend.gain.setTargetAtTime(0.0001, now, 0.04);
    for (let i = 0; i < this.hrtfPannerList.length; i++) {
      this.hrtfPannerList[i].occFilter.frequency.setTargetAtTime(18000, now, 0.03);
      this.hrtfPannerList[i].occGain.gain.setTargetAtTime(1.0, now, 0.03);
    }
    if (this.loops.crtStatic) this.loops.crtStatic.gain.setTargetAtTime(0.0001, now, 0.03);
    if (this.loops.radioNoise) this.loops.radioNoise.gain.setTargetAtTime(0.0001, now, 0.03);
    if (this.loops.radioTone) this.loops.radioTone.gain.setTargetAtTime(0.0001, now, 0.03);
    if (this.loops.radioCountry) {
      this.loops.radioCountry.gain.setTargetAtTime(0.0001, now, 0.03);
      this.loops.radioCountry.src.playbackRate.setTargetAtTime(1.0, now, 0.04);
    }
    if (this.loops.radioOldies) {
      this.loops.radioOldies.gain.setTargetAtTime(0.0001, now, 0.03);
      this.loops.radioOldies.src.playbackRate.setTargetAtTime(1.0, now, 0.04);
    }
    if (this.loops.horrorDrone) this.loops.horrorDrone.gain.setTargetAtTime(0.0001, now, 0.03);
    if (this.loops.basementDamp) this.loops.basementDamp.gain.setTargetAtTime(0.0001, now, 0.04);
    if (this.loops.washerCycle) this.loops.washerCycle.gain.setTargetAtTime(0.0001, now, 0.04);
    if (this.loops.garageBallast) this.loops.garageBallast.gain.setTargetAtTime(0.0001, now, 0.05);
    this.setPausedDuck(false);
  }

  hardDispose() {
    this.isDisposed = true;
    this.isReady = false;
    this.epoch++;
    for (const ctrl of this.pendingControllers) { try { ctrl.abort(); } catch {} }
    this.pendingControllers.clear();
    for (const tid of this.timers) clearTimeout(tid);
    this.timers.clear();
    for (const v of this.activeVoices) {
      for (const s of v.sources) { try { s.stop(); s.disconnect(); } catch {} }
    }
    this.activeVoices.clear();
    if (this.reverbNode) { try { this.reverbNode.buffer = null; } catch {} }
    this.decodedAssets.clear();
    this.buffers = {};
    this.loops = {};
    this.hrtfPanners = {};
    this.hrtfPannerList = [];
    this.transientPanners = [];
    if (this.ctx) {
      try { const p = this.ctx.close(); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch {}
      this.ctx = null;
    }
  }
}


export { applyBiquadInPlace, segmentsIntersect2D, HollowAudioEngine };
