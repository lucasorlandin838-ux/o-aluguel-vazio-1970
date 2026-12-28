import * as THREE from './three.js';
import { clamp, lerp, smoothstep, ResourceRegistry } from './manifest.js';

/* ============================================================================
 * SECTION 3: PS2 / RENDERWARE PROCEDURAL PBR TEXTURES, PMREM & WORLD UVs
 * ============================================================================ */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildTileableFbmLUT(seed = 1337) {
  const rand = mulberry32(seed);
  const grid = new Float32Array(256 * 256);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const samplePeriodic = (nx, ny, freq) => {
    const px = ((nx * freq) % freq + freq) % freq;
    const py = ((ny * freq) % freq + freq) % freq;
    const x0 = Math.floor(px) % freq, y0 = Math.floor(py) % freq;
    const x1 = (x0 + 1) % freq, y1 = (y0 + 1) % freq;
    const tx = px - Math.floor(px), ty = py - Math.floor(py);
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const v00 = grid[((y0 & 255) << 8) + (x0 & 255)];
    const v10 = grid[((y0 & 255) << 8) + (x1 & 255)];
    const v01 = grid[((y1 & 255) << 8) + (x0 & 255)];
    const v11 = grid[((y1 & 255) << 8) + (x1 & 255)];
    return (v00 * (1 - sx) + v10 * sx) * (1 - sy) + (v01 * (1 - sx) + v11 * sx) * sy;
  };
  const fbm = new Float32Array(256 * 256);
  const freqs = [4, 8, 16, 32, 64];
  const amps = [0.50, 0.25, 0.125, 0.0625, 0.03125];
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      let sum = 0;
      for (let o = 0; o < 5; o++) sum += samplePeriodic(x / 256, y / 256, freqs[o]) * amps[o];
      fbm[(y << 8) + x] = sum / 0.96875;
    }
  }
  return fbm;
}

function buildTileableWorleyLUT(seed = 7331) {
  const rand = mulberry32(seed);
  const CELLS = 16, CELL_SZ = 16;
  const px = new Float32Array(CELLS * CELLS);
  const py = new Float32Array(CELLS * CELLS);
  for (let cy = 0; cy < CELLS; cy++) {
    for (let cx = 0; cx < CELLS; cx++) {
      const idx = cy * CELLS + cx;
      px[idx] = cx + 0.15 + 0.70 * rand();
      py[idx] = cy + 0.15 + 0.70 * rand();
    }
  }
  const f1 = new Float32Array(256 * 256);
  const f2 = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) {
    const gy = (y + 0.5) / CELL_SZ;
    const cy0 = Math.floor(gy);
    for (let x = 0; x < 256; x++) {
      const gx = (x + 0.5) / CELL_SZ;
      const cx0 = Math.floor(gx);
      let d1 = 1e9, d2 = 1e9;
      for (let oy = -1; oy <= 1; oy++) {
        const wcy = ((cy0 + oy) % CELLS + CELLS) % CELLS;
        for (let ox = -1; ox <= 1; ox++) {
          const wcx = ((cx0 + ox) % CELLS + CELLS) % CELLS;
          const idx = wcy * CELLS + wcx;
          let dx = px[idx] - gx;
          if (cx0 + ox < 0) dx -= CELLS; else if (cx0 + ox >= CELLS) dx += CELLS;
          let dy = py[idx] - gy;
          if (cy0 + oy < 0) dy -= CELLS; else if (cy0 + oy >= CELLS) dy += CELLS;
          const d = Math.hypot(dx, dy);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
        }
      }
      const outIdx = (y << 8) + x;
      f1[outIdx] = Math.min(1, d1 / 1.15);
      f2[outIdx] = Math.min(1, d2 / 1.15);
    }
  }
  return { f1, f2 };
}

function sampleLUT(lut, u, v) {
  const fu = ((u % 256) + 256) % 256;
  const fv = ((v % 256) + 256) % 256;
  const x0 = Math.floor(fu) & 255, y0 = Math.floor(fv) & 255;
  const x1 = (x0 + 1) & 255, y1 = (y0 + 1) & 255;
  const tx = fu - Math.floor(fu), ty = fv - Math.floor(fv);
  const i00 = (y0 << 8) + x0, i10 = (y0 << 8) + x1;
  const i01 = (y1 << 8) + x0, i11 = (y1 << 8) + x1;
  return (lut[i00] * (1 - tx) + lut[i10] * tx) * (1 - ty)
       + (lut[i01] * (1 - tx) + lut[i11] * tx) * ty;
}

// CEO Mandate #5: World-offset + horizontal soffit safe planar UV baker (materials always keep repeat 1,1)
function applyWorldPlanarUVs(geometry, opts) {
  const pos = geometry.attributes.position;
  let norm = geometry.attributes.normal;
  if (!norm) { geometry.computeVertexNormals(); norm = geometry.attributes.normal; }
  let uv = geometry.attributes.uv;
  if (!uv) {
    uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
    geometry.setAttribute('uv', uv);
  }
  const ox = opts.ox || 0, oy = opts.oy || 0, oz = opts.oz || 0;
  const tileW = opts.tileW || 3.2, tileH = opts.tileH || 3.2;
  const baseY = opts.floorBaseY || 0.0;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + ox, wy = pos.getY(i) + oy, wz = pos.getZ(i) + oz;
    const nx = Math.abs(norm.getX(i)), ny = Math.abs(norm.getY(i)), nz = Math.abs(norm.getZ(i));
    let u = 0, v = 0;
    if (opts.mode === 'FLOOR') {
      u = wx / tileW; v = wz / tileH;
    } else if (opts.mode === 'EXTERIOR') {
      if (ny > 0.5) { u = wx / tileW; v = wz / tileH; }
      else { u = ((nx > nz) ? wz : wx) / tileW; v = wy / tileH; }
    } else if (opts.mode === 'SLAB_RIM') {
      if (ny > 0.5) { u = wx / tileW; v = wz / tileH; }
      else { u = ((nx > nz) ? wz : wx) / tileW; v = (wy - (opts.floorBaseY !== undefined ? baseY : 3.20)) / tileH; }
    } else {
      if (ny > 0.5) {
        u = wx / tileW; v = wz / tileH;
      } else {
        const horiz = (nx > nz) ? wz : wx;
        u = horiz / tileW;
        v = (wy - baseY) / tileH;
      }
    }
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geometry;
}

function initEnvironmentMap(renderer, scene) {
  const sz = 64;
  const faceDirs = [
    (u, v) => [1, -v, -u], (u, v) => [-1, -v, u],
    (u, v) => [u, 1, v],   (u, v) => [u, -1, -v],
    (u, v) => [u, -v, 1],  (u, v) => [-u, -v, -1]
  ];
  const canvases = faceDirs.map((fn) => {
    const c = document.createElement('canvas');
    c.width = sz; c.height = sz;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(sz, sz);
    const d = img.data;
    for (let y = 0; y < sz; y++) {
      for (let x = 0; x < sz; x++) {
        const u = ((x + 0.5) / sz) * 2 - 1;
        const v = ((y + 0.5) / sz) * 2 - 1;
        const [rx, ry, rz] = fn(u, v);
        const inv = 1 / Math.hypot(rx, ry, rz);
        const dx = rx * inv, dy = ry * inv, dz = rz * inv;
        const t = clamp(dy * 0.5 + 0.5, 0, 1);
        let r = lerp(16, 44, t), g = lerp(13, 38, t), b = lerp(12, 54, t);
        // Moonlight window specular patches
        if (Math.abs(dy) < 0.36 && (Math.abs(dz) > 0.72 || Math.abs(dx) > 0.78)) {
          const lobe = Math.pow(Math.max(Math.abs(dz), Math.abs(dx)), 3) * (1 - Math.abs(dy) / 0.36);
          r += 46 * lobe; g += 78 * lobe; b += 110 * lobe;
        }
        // Subtle warm ceiling amber bounce
        if (dy > 0.55) {
          const w = (dy - 0.55) / 0.45;
          r += 38 * w; g += 22 * w; b += 8 * w;
        }
        const i = (y * sz + x) * 4;
        d[i] = clamp(r | 0, 0, 255); d[i + 1] = clamp(g | 0, 0, 255); d[i + 2] = clamp(b | 0, 0, 255); d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  });
  const cubeTex = new THREE.CubeTexture(canvases);
  cubeTex.colorSpace = THREE.SRGBColorSpace;
  cubeTex.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromCubemap(cubeTex);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.62;
  cubeTex.dispose();
  pmrem.dispose();
  ResourceRegistry.trackRT(envRT);
}

class ProceduralTextureLibrary {
  constructor(renderer, deferBuild = false) {
    this.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.fbm = buildTileableFbmLUT(1337);
    this.worley = buildTileableWorleyLUT(7331);
    this.materials = {};
    this.crtCanvas = null;
    this.crtCtx = null;
    this.crtImg = null;
    this.crtU32 = null;
    this.crtTex = null;
    this.breakerLeds = {};
    if (!deferBuild) this.buildAll();
  }

  makeTex(canvas, isSRGB, repeat = true) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = this.maxAniso;
    tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.repeat.set(1, 1);
    ResourceRegistry.trackTex(tex);
    return tex;
  }

  // Diffuse keeps full resolution (512/256), while bump & roughness bake at <=256 (~50% VRAM savings!)
  bakeTriplet(size, pixelFn, repeat = true) {
    const auxSize = Math.min(256, size);
    const auxShift = size === 512 && auxSize === 256 ? 1 : 0;
    const cD = document.createElement('canvas'); cD.width = cD.height = size;
    const cB = document.createElement('canvas'); cB.width = cB.height = auxSize;
    const cR = document.createElement('canvas'); cR.width = cR.height = auxSize;
    const ctxD = cD.getContext('2d'), ctxB = cB.getContext('2d'), ctxR = cR.getContext('2d');
    const imgD = ctxD.createImageData(size, size);
    const imgB = ctxB.createImageData(auxSize, auxSize);
    const imgR = ctxR.createImageData(auxSize, auxSize);
    const dD = imgD.data, dB = imgB.data, dR = imgR.data;
    const out = { r: 0, g: 0, b: 0, h: 0.5, rough: 0.7 };
    for (let y = 0; y < size; y++) {
      const writeAuxY = !auxShift || ((y & 1) === 0);
      const ayRow = (y >> auxShift) * auxSize;
      for (let x = 0; x < size; x++) {
        pixelFn(x, y, out);
        const i = (y * size + x) * 4;
        dD[i] = clamp(out.r | 0, 0, 255); dD[i + 1] = clamp(out.g | 0, 0, 255); dD[i + 2] = clamp(out.b | 0, 0, 255); dD[i + 3] = 255;
        if (writeAuxY && (!auxShift || ((x & 1) === 0))) {
          const ai = (ayRow + (x >> auxShift)) * 4;
          const hv = clamp((out.h * 255) | 0, 0, 255);
          dB[ai] = dB[ai + 1] = dB[ai + 2] = hv; dB[ai + 3] = 255;
          const rv = clamp((out.rough * 255) | 0, 0, 255);
          dR[ai] = dR[ai + 1] = dR[ai + 2] = rv; dR[ai + 3] = 255;
        }
      }
    }
    ctxD.putImageData(imgD, 0, 0); ctxB.putImageData(imgB, 0, 0); ctxR.putImageData(imgR, 0, 0);
    return {
      map: this.makeTex(cD, true, repeat),
      bumpMap: this.makeTex(cB, false, repeat),
      roughnessMap: this.makeTex(cR, false, repeat)
    };
  }

  // Squad C (Texture Agent 1): 5 Distinct Cohesive 1970s Wall Sets (Zero room-to-room repetition!)
  // variant: 'bluePlaster' | 'blueWeathered' | 'peelingPlaster' | 'dampStained' | 'agedGrime'
  build1970sWall(variant) {
    const fbm = this.fbm, w = this.worley;
    const cfg = {
      bluePlaster:    { rgb: [84, 106, 118], trim: [68, 52, 38], peel: 0.00, damp: 0.14, grime: 0.18, scuff: 0.12 },
      blueWeathered:  { rgb: [92, 102, 110], trim: [62, 48, 36], peel: 0.12, damp: 0.18, grime: 0.24, scuff: 0.34 },
      peelingPlaster: { rgb: [78, 94, 100],  trim: [56, 44, 34], peel: 0.44, damp: 0.24, grime: 0.30, scuff: 0.28 },
      dampStained:    { rgb: [88, 108, 106], trim: [58, 52, 44], peel: 0.22, damp: 0.72, grime: 0.34, scuff: 0.20 },
      agedGrime:      { rgb: [70, 78, 82],   trim: [48, 38, 30], peel: 0.18, damp: 0.36, grime: 0.56, scuff: 0.42 }
    }[variant];

    const maps = this.bakeTriplet(512, (x, y, o) => {
      const nLow = sampleLUT(fbm, x * 0.5, y * 0.5);
      const nMid = sampleLUT(fbm, x * 1.0, y * 1.0);
      const nHi = sampleLUT(fbm, x * 2.0, y * 2.0);
      // Crown molding (y <= 14)
      if (y <= 14) {
        const prof = Math.sin((y / 14) * Math.PI);
        const shade = (0.82 + 0.24 * prof) * (1 - 0.18 * cfg.grime * nLow);
        o.r = cfg.trim[0] * shade; o.g = cfg.trim[1] * shade; o.b = cfg.trim[2] * shade;
        o.h = 0.74 + 0.20 * prof; o.rough = 0.56;
        return;
      }
      // Molded 1970s Baseboard / Rodape (y >= 486)
      if (y >= 486) {
        const lip = y < 491 ? 1.16 : (y < 494 ? 0.74 : 1.0);
        const dirt = smoothstep(492, 511, y) * (0.65 + 0.45 * nLow) * (0.55 + cfg.grime);
        const scuff = smoothstep(0.66, 0.86, nHi) * cfg.scuff * 0.30;
        o.r = cfg.trim[0] * lip * (0.84 - 0.32 * dirt + scuff);
        o.g = cfg.trim[1] * lip * (0.84 - 0.32 * dirt + scuff);
        o.b = cfg.trim[2] * lip * (0.84 - 0.32 * dirt + scuff);
        o.h = (y < 491 ? 0.86 : 0.72) - 0.16 * dirt;
        o.rough = clamp(0.48 + 0.36 * dirt, 0.42, 0.96);
        return;
      }
      // Subtle 1970s faded chair-rail band on weathered/aged rooms (y 332..344)
      if ((variant === 'blueWeathered' || variant === 'agedGrime') && y >= 332 && y <= 344) {
        const prof = Math.sin(((y - 332) / 12) * Math.PI);
        const wear = 0.85 + 0.22 * prof - 0.14 * nLow;
        o.r = cfg.trim[0] * wear; o.g = cfg.trim[1] * wear; o.b = cfg.trim[2] * wear;
        o.h = 0.76 + 0.16 * prof; o.rough = 0.54 + 0.18 * nMid;
        return;
      }

      // Main 1970s painted plaster body: subtle vertical brush/roller marks + dust fade
      const brush = 0.94 + 0.12 * sampleLUT(fbm, x * 2.5, y * 0.45);
      const sunFade = 0.92 + 0.14 * (1.0 - y / 512) * nLow;
      const edge = sampleLUT(w.f2, x * 1.2, y * 1.2) - sampleLUT(w.f1, x * 1.2, y * 1.2);
      const crack = smoothstep(0.024, 0.0, edge) * (0.25 + 0.45 * cfg.peel);
      const scuffPatch = smoothstep(0.62, 0.84, sampleLUT(fbm, x * 0.75 + 37, y * 0.75 + 91)) * cfg.scuff;

      let r = cfg.rgb[0] * brush * sunFade * (0.86 + 0.24 * nLow) * (1 - 0.28 * crack);
      let g = cfg.rgb[1] * brush * sunFade * (0.86 + 0.24 * nLow) * (1 - 0.28 * crack);
      let b = cfg.rgb[2] * brush * sunFade * (0.86 + 0.24 * nLow) * (1 - 0.28 * crack);
      let h = 0.56 + 0.08 * nHi - 0.26 * crack;
      let rough = clamp(0.76 + 0.16 * nMid + 0.12 * crack - 0.10 * scuffPatch, 0.54, 0.96);

      // Subtle light scuffs / dust darkening
      if (scuffPatch > 0.02) {
        r = lerp(r, r * 0.76 + 14, scuffPatch);
        g = lerp(g, g * 0.76 + 14, scuffPatch);
        b = lerp(b, b * 0.74 + 12, scuffPatch);
      }

      // Peeling plaster / chipped paint exposing raw concrete/lath beneath (Set 3 + light hints in others)
      if (cfg.peel > 0.05) {
        const pThresh = 0.74 - cfg.peel * 0.30;
        const pField = nLow * 0.75 + nMid * 0.25 - 0.08 * Math.sin((x / 512) * Math.PI * 6);
        if (pField > pThresh) {
          const p = smoothstep(pThresh, pThresh + 0.06, pField);
          const lath = ((y & 15) < 3) ? 0.72 : 1.0;
          const raw = (124 + 28 * nHi) * lath * (0.82 + 0.22 * nMid);
          r = lerp(r, raw * 0.98, p); g = lerp(g, raw * 0.92, p); b = lerp(b, raw * 0.82, p);
          h = lerp(h, 0.28 + 0.12 * lath, p); rough = lerp(rough, 0.94, p);
        }
      }

      // Water-stained / damp lower wall edges & vertical mineral streaks (Set 4 + subtle floor moisture)
      const dampBand = smoothstep(320, 486, y) * (0.55 + 0.65 * sampleLUT(fbm, x * 1.0, y * 0.5)) * cfg.damp;
      const streak = smoothstep(0.68, 0.86, sampleLUT(fbm, x * 2.0, y * 0.35)) * smoothstep(140, 486, y) * cfg.damp * 0.45;
      const wet = clamp(dampBand + streak, 0, 0.85);
      if (wet > 0.01) {
        r = lerp(r, 42, wet * 0.62); g = lerp(g, 48, wet * 0.58); b = lerp(b, 40, wet * 0.60);
        rough = lerp(rough, 0.38, wet * 0.55);
      }

      // General grime darkening near ceiling/baseboard seams
      const seamGrime = (smoothstep(60, 14, y) * 0.22 + smoothstep(430, 486, y) * 0.38) * cfg.grime;
      r *= (1 - seamGrime); g *= (1 - seamGrime); b *= (1 - seamGrime);

      o.r = r; o.g = g; o.b = b; o.h = h; o.rough = rough;
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.024, roughness: 1.0, metalness: 0.03
    }));
  }

  buildOakFloor() {
    const fbm = this.fbm;
    const knots = [[88, 32], [290, 96], [420, 224], [150, 352], [360, 480]];
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const plankIdx = y >> 6;
      const ly = y & 63;
      const seamY = (ly < 2 || ly > 61);
      const buttX = ((x + plankIdx * 197) & 511);
      const seamX = (buttX < 2);
      const plankShade = 0.82 + ((plankIdx * 53) % 19) * 0.018;
      const nGrain = sampleLUT(fbm, x * 0.5, y * 2.0);
      const nWear = sampleLUT(fbm, x * 0.5, y * 0.5);
      let g = 0.5 + 0.5 * Math.sin((ly - 32 + nGrain * 18) * (Math.PI * 8 / 64));
      let knotDark = 0;
      for (let k = 0; k < knots.length; k++) {
        const dx = ((x - knots[k][0] + 768) % 512) - 256;
        const dy = ((y - knots[k][1] + 768) % 512) - 256;
        const kd = Math.hypot(dx * 0.55, dy * 1.35);
        if (kd < 14) knotDark = Math.max(knotDark, 1 - kd / 14);
      }
      const nearSeam = (ly < 6 || ly > 57 || buttX < 5) ? 0.82 : 1.0;
      if (seamY || seamX) {
        o.r = 20; o.g = 15; o.b = 10; o.h = 0.10; o.rough = 0.96;
      } else {
        const scuffWear = smoothstep(0.66, 0.88, nWear) * 0.14;
        const tone = plankShade * nearSeam * (0.74 + 0.28 * g) * (1 - 0.48 * knotDark) * (0.84 + 0.24 * nWear);
        o.r = (106 + 24 * scuffWear) * tone; o.g = (74 + 18 * scuffWear) * tone; o.b = (47 + 12 * scuffWear) * tone;
        o.h = 0.56 + 0.09 * g - 0.18 * knotDark - (1 - nearSeam) * 0.12;
        o.rough = clamp(0.42 + 0.38 * nWear + 0.18 * knotDark - 0.08 * scuffWear, 0.32, 0.94);
      }
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.020, roughness: 1.0, metalness: 0.03
    }));
  }

  buildKitchenLinoleum() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const tx = x >> 6, ty = y >> 6;
      const lx = x & 63, ly = y & 63;
      const grout = (lx < 2 || ly < 2);
      const checker = (tx + ty) & 1;
      const n = sampleLUT(fbm, x * 1.0, y * 1.0);
      const scuff = sampleLUT(fbm, x * 0.5, y * 0.5);
      if (grout) {
        o.r = 46; o.g = 44; o.b = 38; o.h = 0.22; o.rough = 0.92;
      } else {
        const base = checker ? [136, 130, 112] : [68, 72, 66];
        const m = 0.82 + 0.28 * n - 0.16 * smoothstep(0.62, 0.85, scuff);
        o.r = base[0] * m; o.g = base[1] * m; o.b = base[2] * m;
        o.h = 0.62 + 0.04 * n;
        o.rough = clamp(0.32 + 0.42 * scuff, 0.26, 0.86);
      }
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.012, roughness: 1.0, metalness: 0.04
    }));
  }

  buildPlasterCeiling() {
    const fbm = this.fbm, w = this.worley;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const n = sampleLUT(fbm, x * 0.5, y * 0.5);
      const n2 = sampleLUT(fbm, x * 1.5, y * 1.5);
      const edge = sampleLUT(w.f2, x * 1.0, y * 1.0) - sampleLUT(w.f1, x * 1.0, y * 1.0);
      const crack = smoothstep(0.032, 0.0, edge) * 0.55;
      const stain = 0.78 + 0.28 * n - 0.26 * crack;
      o.r = (146 + 18 * n2) * stain; o.g = (140 + 16 * n2) * stain; o.b = (128 + 14 * n2) * stain;
      o.h = 0.62 + 0.08 * n2 - 0.35 * crack;
      o.rough = clamp(0.80 + 0.16 * n + 0.1 * crack, 0.76, 0.98);
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.016, roughness: 1.0, metalness: 0.0
    }));
  }

  buildWaterLeakDecal() {
    const fbm = this.fbm;
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(512, 512);
    const d = img.data;
    for (let y = 0; y < 512; y++) {
      for (let x = 0; x < 512; x++) {
        const dist = Math.hypot(x - 256, y - 256) / 220;
        const warp = dist + 0.22 * (sampleLUT(fbm, x * 0.5, y * 0.5) - 0.5);
        const ring = smoothstep(0.95, 0.76, warp) * (0.45 + 0.55 * Math.exp(-Math.pow((warp - 0.72) * 8, 2)));
        const inner = smoothstep(0.75, 0.15, warp) * 0.52;
        const alpha = clamp(Math.max(ring, inner), 0, 0.82);
        const i = (y * 512 + x) * 4;
        d[i] = 74; d[i + 1] = 56; d[i + 2] = 36; d[i + 3] = (alpha * 255) | 0;
      }
    }
    ctx.putImageData(img, 0, 0);
    const map = this.makeTex(c, true, false);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      map, transparent: true, depthWrite: false, roughness: 0.68, metalness: 0.02,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }));
  }

  buildBathTile() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const row = y >> 5;
      const sx = (x + (row & 1) * 32) & 63;
      const sy = y & 31;
      const grout = (sx < 3 || sy < 3);
      const grime = sampleLUT(fbm, x * 0.5, y * 0.5);
      if (grout) {
        const mold = 0.65 + 0.35 * grime;
        o.r = 58 * mold; o.g = 64 * mold; o.b = 54 * mold; o.h = 0.24; o.rough = 0.94;
      } else {
        const damp = 0.84 + 0.20 * grime;
        o.r = 122 * damp; o.g = 148 * damp; o.b = 140 * damp;
        o.h = 0.68; o.rough = clamp(0.20 + 0.42 * grime, 0.18, 0.78);
      }
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.018, roughness: 1.0, metalness: 0.06
    }));
  }

  buildExteriorSiding() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const ly = y & 31;
      const lap = ly / 32;
      const shadow = ly < 4 ? 0.45 : (0.78 + 0.22 * lap);
      const n = sampleLUT(fbm, x * 1.0, y * 0.5);
      const wood = sampleLUT(fbm, x * 2.0, y * 0.5);
      const base = [64, 72, 76];
      o.r = base[0] * shadow * (0.85 + 0.25 * n);
      o.g = base[1] * shadow * (0.85 + 0.25 * n);
      o.b = base[2] * shadow * (0.85 + 0.25 * n);
      o.h = ly < 4 ? 0.20 : 0.42 + 0.45 * lap + 0.08 * wood;
      o.rough = clamp(0.55 + 0.35 * n, 0.44, 0.94);
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.032, roughness: 1.0, metalness: 0.03
    }));
  }

  buildMahoganyDoor(isSlat = false) {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const grain = 0.80 + 0.26 * sampleLUT(fbm, x * 2.0, y * 0.5);
      let r = 82 * grain, g = 46 * grain, b = 30 * grain, h = 0.58, rough = 0.46;
      if (isSlat) {
        const inSlats = (x > 64 && x < 448 && ((y > 54 && y < 245) || (y > 275 && y < 462)));
        if (inSlats) {
          const sl = y % 16;
          if (sl < 5) { r *= 0.32; g *= 0.32; b *= 0.32; h = 0.18; rough = 0.88; }
          else { const tilt = (sl - 5) / 11; r *= (0.75 + 0.35 * tilt); g *= (0.75 + 0.35 * tilt); b *= (0.75 + 0.35 * tilt); h = 0.42 + 0.36 * tilt; }
        }
      } else {
        const panels = [
          [70, 232, 46, 175], [280, 442, 46, 175],
          [70, 232, 206, 335], [280, 442, 206, 335],
          [70, 232, 366, 472], [280, 442, 366, 472]
        ];
        for (let p = 0; p < panels.length; p++) {
          const [x0, x1, y0, y1] = panels[p];
          if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
            const edge = Math.min(x - x0, x1 - x, y - y0, y1 - y);
            if (edge < 12) { r *= 0.65; g *= 0.65; b *= 0.65; h = 0.32; rough = 0.68; }
            else { r *= 0.92; g *= 0.92; b *= 0.92; h = 0.66; rough = 0.42; }
          }
        }
      }
      // Texture Agent 4: subtle edge wear & hand-smudge grime near doorknob area
      const edgeDist = Math.min(x, 511 - x, y, 511 - y);
      if (edgeDist < 10) {
        const chip = smoothstep(10, 0, edgeDist) * sampleLUT(fbm, x * 2.0, y * 2.0) * 0.35;
        r = lerp(r, 118, chip); g = lerp(g, 92, chip); b = lerp(b, 66, chip); rough = lerp(rough, 0.88, chip);
      }
      const dKnob = Math.hypot(x - 430, y - 285);
      if (dKnob < 54) {
        const smudge = smoothstep(54, 6, dKnob) * 0.30;
        r *= (1 - smudge); g *= (1 - smudge); b *= (1 - smudge); rough = lerp(rough, 0.28, smudge);
      }
      o.r = r; o.g = g; o.b = b; o.h = h; o.rough = rough;
    }, false);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.026, roughness: 1.0, metalness: 0.05
    }));
  }

  buildBreakerBoxMat(key = 'breaker_kitchen', accentHex = '#c49418') {
    if (!this._breakerBaseMaps) {
      const fbm = this.fbm;
      this._breakerBaseMaps = this.bakeTriplet(512, (x, y, o) => {
        const n = sampleLUT(fbm, x * 1.0, y * 1.0);
        const n2 = sampleLUT(fbm, x * 2.0, y * 2.0);
        const border = (x < 18 || x > 494 || y < 18 || y > 494);
        const stripe = (y > 410 && y < 462 && x > 44 && x < 468);
        const rustEdge = smoothstep(0.64, 0.84, n2) * smoothstep(70, 0, Math.min(x, 511 - x, y, 511 - y));
        let r = 82 + 22 * n, g = 90 + 22 * n, b = 94 + 22 * n, h = 0.56, rough = 0.42 + 0.36 * n;
        if (rustEdge > 0.02) {
          r = lerp(r, 98, rustEdge); g = lerp(g, 48, rustEdge); b = lerp(b, 26, rustEdge);
          rough = lerp(rough, 0.92, rustEdge); h -= 0.08 * rustEdge;
        }
        if (border) { r *= 0.68; g *= 0.68; b *= 0.68; h = 0.78; }
        if (stripe) {
          const diag = ((x + y) >> 4) & 1;
          r = diag ? 196 : 24; g = diag ? 148 : 24; b = diag ? 24 : 24; rough = 0.62;
        }
        o.r = r; o.g = g; o.b = b; o.h = h; o.rough = rough;
      }, false);
    }
    const ec = document.createElement('canvas');
    ec.width = ec.height = 128;
    const ectx = ec.getContext('2d');
    const etex = this.makeTex(ec, true, false);
    etex.generateMipmaps = false;
    etex.minFilter = THREE.LinearFilter;
    this.breakerLeds[key] = { canvas: ec, ctx: ectx, tex: etex, accent: accentHex };
    this.setBreakerLedState(true, key);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...this._breakerBaseMaps, emissiveMap: etex, emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 1.5, bumpScale: 0.016, metalness: 0.76, roughness: 1.0, envMapIntensity: 1.2
    }));
  }

  setBreakerLedState(online, targetKey = null) {
    const keys = targetKey ? [targetKey] : Object.keys(this.breakerLeds);
    for (let i = 0; i < keys.length; i++) {
      const slot = this.breakerLeds[keys[i]];
      if (!slot) continue;
      const ctx = slot.ctx;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = online ? '#1c0505' : '#ff2a1a';
      ctx.beginPath(); ctx.arc(90, 30, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = online ? '#28ff64' : '#051c0c';
      ctx.beginPath(); ctx.arc(103, 30, 5, 0, Math.PI * 2); ctx.fill();
      slot.tex.needsUpdate = true;
    }
  }

  /* --- TEXTURE UPGRADE AGENT 1: NEW ARCHITECTURAL PBR SURFACES --- */
  buildGarageConcrete() {
    const fbm = this.fbm, w = this.worley;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const nLow = sampleLUT(fbm, x * 0.5, y * 0.5);
      const nMid = sampleLUT(fbm, x * 1.0, y * 1.0);
      const nHi = sampleLUT(fbm, x * 2.0, y * 2.0);
      const joint = (x < 3 || x > 509 || y < 3 || y > 509 || Math.abs(x - 256) < 2 || Math.abs(y - 256) < 2);
      const edge = sampleLUT(w.f2, x * 1.0, y * 1.0) - sampleLUT(w.f1, x * 1.0, y * 1.0);
      const crack = smoothstep(0.026, 0.0, edge) * 0.72;
      const oilPatch = smoothstep(0.66, 0.82, sampleLUT(fbm, x * 0.5 + 73, y * 0.5 + 149));
      const scuff = smoothstep(0.58, 0.78, sampleLUT(fbm, x * 0.25, y * 1.5)) * 0.14;
      let base = (92 + 26 * nLow + 14 * nHi) * (1 - 0.34 * crack - scuff);
      let r = base * 0.98, g = base * 0.99, b = base * 0.96;
      let h = 0.54 + 0.10 * nMid - 0.36 * crack;
      let rough = clamp(0.76 + 0.18 * nMid + 0.10 * crack, 0.65, 0.96);
      if (oilPatch > 0.02) {
        r = lerp(r, 26, oilPatch * 0.72); g = lerp(g, 28, oilPatch * 0.70); b = lerp(b, 24, oilPatch * 0.68);
        rough = lerp(rough, 0.22, oilPatch);
      }
      if (joint) { r *= 0.42; g *= 0.42; b *= 0.42; h = 0.14; rough = 0.95; }
      o.r = r; o.g = g; o.b = b; o.h = h; o.rough = rough;
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.024, roughness: 1.0, metalness: 0.06
    }));
  }

  buildGarageWall() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const row = y >> 5;
      const bx = (x + (row & 1) * 64) & 127;
      const by = y & 31;
      const mortar = (bx < 4 || by < 4);
      const nLow = sampleLUT(fbm, x * 0.5, y * 0.5);
      const nHi = sampleLUT(fbm, x * 2.0, y * 2.0);
      const tidemark = smoothstep(370, 511, y) * (0.45 + 0.55 * nLow);
      const blockVar = 0.90 + (((row * 29 + (((x + (row & 1) * 64) >> 7) & 3) * 17) % 13) * 0.015);
      if (mortar) {
        const m = (66 + 16 * nHi) * (1 - 0.32 * tidemark);
        o.r = m; o.g = m * 0.98; o.b = m * 0.92; o.h = 0.24; o.rough = 0.95;
      } else {
        const c = (114 + 24 * nHi) * blockVar * (0.86 + 0.22 * nLow) * (1 - 0.36 * tidemark);
        o.r = c * 0.96; o.g = c * 0.98; o.b = c * 0.94;
        o.h = 0.62 + 0.14 * nHi;
        o.rough = clamp(0.84 + 0.12 * nLow - 0.16 * tidemark, 0.58, 0.98);
      }
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.028, roughness: 1.0, metalness: 0.03
    }));
  }

  buildBasementWall() {
    const fbm = this.fbm, w = this.worley;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const row = y >> 4;
      const bx = (x + (row & 1) * 32) & 63;
      const by = y & 15;
      const mortar = (bx < 3 || by < 3);
      const nLow = sampleLUT(fbm, x * 0.5, y * 0.5);
      const nHi = sampleLUT(fbm, x * 2.0, y * 2.0);
      const brickTint = ((row * 37 + (((x + (row & 1) * 32) >> 6) & 7) * 23) % 17) / 17;
      let r, g, b, h, rough;
      if (mortar) {
        r = 46 + 14 * nHi; g = 45 + 13 * nHi; b = 40 + 12 * nHi; h = 0.20; rough = 0.95;
      } else {
        r = (86 + 26 * brickTint + 18 * nHi) * (0.80 + 0.24 * nLow);
        g = (52 + 16 * brickTint + 12 * nHi) * (0.80 + 0.24 * nLow);
        b = (42 + 12 * brickTint + 10 * nHi) * (0.80 + 0.24 * nLow);
        h = 0.64 + 0.12 * nHi; rough = 0.86 + 0.10 * nLow;
      }
      // Peeling damp lime plaster patch in upper/mid areas
      const plasterField = nLow - 0.18 * smoothstep(340, 511, y);
      if (plasterField > 0.52) {
        const p = smoothstep(0.52, 0.60, plasterField);
        const cr = smoothstep(0.035, 0.0, sampleLUT(w.f2, x * 1.5, y * 1.5) - sampleLUT(w.f1, x * 1.5, y * 1.5));
        const pv = (104 + 24 * nHi) * (1 - 0.35 * cr);
        r = lerp(r, pv * 0.92, p); g = lerp(g, pv * 0.94, p); b = lerp(b, pv * 0.86, p);
        h = lerp(h, 0.76 - 0.25 * cr, p); rough = lerp(rough, 0.90, p);
      }
      // Creeping dark green-black mold near bottom & damp streaks
      const dampRise = smoothstep(260, 511, y) * (0.55 + 0.65 * sampleLUT(fbm, x * 1.0, y * 0.5));
      const mold = smoothstep(0.42, 0.82, dampRise);
      if (mold > 0.01) {
        r = lerp(r, 24, mold * 0.78); g = lerp(g, 36, mold * 0.74); b = lerp(b, 26, mold * 0.76);
        rough = lerp(rough, 0.38, mold * 0.65); // damp sheen
      }
      // White mineral efflorescence streaks
      const salt = smoothstep(0.74, 0.88, sampleLUT(fbm, x * 1.5, y * 0.5)) * smoothstep(460, 120, y) * 0.35;
      r = lerp(r, 172, salt); g = lerp(g, 174, salt); b = lerp(b, 166, salt);
      o.r = r; o.g = g; o.b = b; o.h = h; o.rough = clamp(rough, 0.32, 0.98);
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.032, roughness: 1.0, metalness: 0.04
    }));
  }

  buildLaundryTile() {
    const fbm = this.fbm, w = this.worley;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const tx = x >> 6, ty = y >> 6;
      const lx = x & 63, ly = y & 63;
      const grout = (lx < 3 || ly < 3);
      const n = sampleLUT(fbm, x * 1.0, y * 1.0);
      const grime = sampleLUT(fbm, x * 0.5, y * 0.5);
      const crack = smoothstep(0.022, 0.0, sampleLUT(w.f2, x * 1.0, y * 1.0) - sampleLUT(w.f1, x * 1.0, y * 1.0)) * 0.45;
      if (grout) {
        o.r = 68 + 18 * grime; o.g = 66 + 16 * grime; o.b = 52 + 12 * grime; o.h = 0.20; o.rough = 0.95;
      } else {
        const alt = ((tx + ty) & 1);
        const base = alt ? [146, 152, 144] : [116, 130, 126];
        const wear = (0.86 + 0.20 * n - 0.22 * crack) * (1 - 0.16 * smoothstep(0.60, 0.86, grime));
        o.r = base[0] * wear; o.g = base[1] * wear; o.b = base[2] * wear;
        o.h = 0.66 - 0.28 * crack;
        o.rough = clamp(0.28 + 0.40 * grime + 0.22 * crack, 0.22, 0.88);
      }
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.018, roughness: 1.0, metalness: 0.05
    }));
  }

  /* --- TEXTURE UPGRADE AGENT 2: PROPS, RUST, CARDBOARD, TARP, GATE & WEAR --- */
  buildMetalRust() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(256, (x, y, o) => {
      const n1 = sampleLUT(fbm, x * 1.0, y * 1.0);
      const n2 = sampleLUT(fbm, x * 2.0, y * 2.0);
      const rust = smoothstep(0.44, 0.70, n1 * 0.72 + n2 * 0.35);
      const rSteel = 54 + 24 * n2, gSteel = 58 + 24 * n2, bSteel = 62 + 24 * n2;
      const rOx = 112 + 38 * n2, gOx = 52 + 20 * n2, bOx = 24 + 12 * n2;
      o.r = lerp(rSteel, rOx, rust); o.g = lerp(gSteel, gOx, rust); o.b = lerp(bSteel, bOx, rust);
      o.h = 0.62 - 0.22 * rust + 0.10 * n2;
      o.rough = clamp(lerp(0.38, 0.92, rust), 0.32, 0.96);
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.026, roughness: 1.0, metalness: 0.68, envMapIntensity: 1.1
    }));
  }

  buildCardboardMat() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(256, (x, y, o) => {
      const n = sampleLUT(fbm, x * 1.5, y * 1.5);
      const rib = 0.5 + 0.5 * Math.sin(x * 0.75);
      const tape = (Math.abs(y - 128) < 12);
      const dampBot = smoothstep(198, 255, y) * (0.6 + 0.4 * n);
      let r = (134 + 18 * n + 8 * rib) * (1 - 0.32 * dampBot);
      let g = (104 + 15 * n + 6 * rib) * (1 - 0.34 * dampBot);
      let b = (68 + 12 * n + 4 * rib) * (1 - 0.36 * dampBot);
      let h = 0.52 + 0.08 * rib, rough = 0.88 - 0.14 * dampBot;
      if (tape) { r = lerp(r, 152, 0.62); g = lerp(g, 132, 0.62); b = lerp(b, 96, 0.62); h = 0.64; rough = 0.42; }
      o.r = r; o.g = g; o.b = b; o.h = h; o.rough = rough;
    }, false);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.015, roughness: 1.0, metalness: 0.02
    }));
  }

  buildCarTarpMat() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(256, (x, y, o) => {
      const weave = 0.92 + 0.08 * (((x ^ y) & 2) ? 1 : 0);
      const fold = 0.5 + 0.5 * Math.sin((x / 256) * Math.PI * 8 + sampleLUT(fbm, x * 0.5, y * 0.5) * 6.0);
      const dust = sampleLUT(fbm, x * 1.0, y * 1.0);
      const seam = (Math.abs(x - 128) < 2) ? 0.72 : 1.0;
      const m = weave * seam * (0.76 + 0.30 * fold);
      o.r = (76 + 34 * dust) * m; o.g = (84 + 34 * dust) * m; o.b = (78 + 30 * dust) * m;
      o.h = 0.45 + 0.32 * fold;
      o.rough = clamp(0.84 + 0.14 * dust, 0.76, 0.98);
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.032, roughness: 1.0, metalness: 0.04, side: THREE.DoubleSide
    }));
  }

  buildGarageDoorMat() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const panelY = y & 63;
      const rib = (panelY < 5 || panelY > 60) ? 0.45 : (panelY > 14 && panelY < 48 ? 1.06 : 0.92);
      const n = sampleLUT(fbm, x * 1.0, y * 1.0);
      const rustBot = smoothstep(380, 511, y) * smoothstep(0.40, 0.75, n);
      let r = (128 + 20 * n) * rib, g = (130 + 20 * n) * rib, b = (124 + 18 * n) * rib;
      let h = panelY < 5 ? 0.22 : (panelY > 14 && panelY < 48 ? 0.68 : 0.54);
      let rough = 0.52 + 0.28 * n;
      if (rustBot > 0.02) {
        r = lerp(r, 98, rustBot); g = lerp(g, 52, rustBot); b = lerp(b, 30, rustBot);
        rough = lerp(rough, 0.94, rustBot);
      }
      o.r = r; o.g = g; o.b = b; o.h = h; o.rough = rough;
    }, false);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.028, roughness: 1.0, metalness: 0.52, envMapIntensity: 1.1
    }));
  }

  buildApplianceEnamelMat() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(256, (x, y, o) => {
      const n = sampleLUT(fbm, x * 1.0, y * 1.0);
      const panelStrip = (y < 46);
      const grime = smoothstep(185, 255, y) * (0.45 + 0.55 * n);
      let r = (196 - 24 * grime + 10 * n), g = (194 - 26 * grime + 10 * n), b = (182 - 30 * grime + 8 * n);
      let h = 0.60, rough = 0.30 + 0.34 * grime;
      if (panelStrip) { r = 68; g = 74; b = 76; h = 0.72; rough = 0.44; }
      o.r = r; o.g = g; o.b = b; o.h = h; o.rough = rough;
    }, false);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.012, roughness: 1.0, metalness: 0.34, envMapIntensity: 1.15
    }));
  }

  buildCellarDoorMat() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(512, (x, y, o) => {
      const plank = (x & 63) < 3;
      const grain = 0.78 + 0.28 * sampleLUT(fbm, x * 2.0, y * 0.5);
      const brace = (Math.abs(y - 110) < 22 || Math.abs(y - 390) < 22);
      const ironBand = (Math.abs(y - 110) < 8 || Math.abs(y - 390) < 8) && x < 240;
      const damp = smoothstep(370, 511, y) * 0.30;
      let r = 56 * grain * (1 - damp), g = 42 * grain * (1 - damp), b = 30 * grain * (1 - damp);
      let h = plank ? 0.22 : 0.56, rough = 0.72;
      if (brace) { r *= 0.88; g *= 0.88; b *= 0.88; h = 0.74; }
      if (ironBand) {
        const n = sampleLUT(fbm, x * 1.5, y * 1.5);
        r = 52 + 38 * n; g = 36 + 18 * n; b = 28 + 10 * n; h = 0.88; rough = 0.62;
      }
      o.r = r; o.g = g; o.b = b; o.h = h; o.rough = rough;
    }, false);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.032, roughness: 1.0, metalness: 0.14
    }));
  }

  buildWorkbenchWoodMat() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(256, (x, y, o) => {
      const n = sampleLUT(fbm, x * 0.5, y * 2.0);
      const oil = smoothstep(0.58, 0.82, sampleLUT(fbm, x * 0.5 + 41, y * 0.5 + 88));
      const plank = (y & 63) < 2;
      let r = (108 + 22 * n) * (1 - 0.55 * oil), g = (78 + 16 * n) * (1 - 0.58 * oil), b = (48 + 10 * n) * (1 - 0.60 * oil);
      let h = plank ? 0.20 : 0.58 + 0.08 * n;
      let rough = clamp(0.68 - 0.34 * oil, 0.28, 0.90);
      o.r = r; o.g = g; o.b = b; o.h = h; o.rough = rough;
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.020, roughness: 1.0, metalness: 0.05
    }));
  }

  buildWaterPuddleMat() {
    const fbm = this.fbm;
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const dist = Math.hypot(x - 128, y - 128) / 108;
        const warp = dist + 0.26 * (sampleLUT(fbm, x * 1.0, y * 1.0) - 0.5);
        const alpha = smoothstep(0.95, 0.42, warp) * 0.72;
        const i = (y * 256 + x) * 4;
        img.data[i] = 18; img.data[i + 1] = 26; img.data[i + 2] = 28; img.data[i + 3] = (alpha * 255) | 0;
      }
    }
    ctx.putImageData(img, 0, 0);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      map: this.makeTex(c, true, false), transparent: true, depthWrite: false,
      roughness: 0.08, metalness: 0.35, envMapIntensity: 1.5,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
  }

  buildCurtainMat() {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(256, (x, y, o) => {
      const pleat = 0.5 + 0.5 * Math.sin((x / 256) * Math.PI * 18);
      const weave = 0.92 + 0.08 * ((x + y) & 1);
      const grime = smoothstep(180, 255, y) * 0.28;
      const n = sampleLUT(fbm, x * 1.0, y * 1.0);
      const m = weave * (0.76 + 0.28 * pleat) * (1 - grime);
      o.r = (118 + 16 * n) * m; o.g = (108 + 14 * n) * m; o.b = (92 + 12 * n) * m;
      o.h = 0.40 + 0.36 * pleat; o.rough = 0.92;
    }, true);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.024, roughness: 1.0, metalness: 0.0, side: THREE.DoubleSide
    }));
  }

  buildVintageRugMat(primaryRGB, borderRGB) {
    const fbm = this.fbm;
    const maps = this.bakeTriplet(256, (x, y, o) => {
      const n = sampleLUT(fbm, x * 1.5, y * 1.5);
      const wear = sampleLUT(fbm, x * 0.5, y * 0.5);
      const weave = 0.90 + 0.10 * (((x >> 1) + (y >> 1)) & 1);
      const edge = Math.min(x, 255 - x, y, 255 - y);
      const isOuter = edge < 18 || (edge > 24 && edge < 34);
      const diamond = Math.abs((x % 32) - 16) + Math.abs((y % 32) - 16);
      const motif = diamond < 10 ? 1.0 : 0.0;
      let r = primaryRGB[0], g = primaryRGB[1], b = primaryRGB[2];
      if (isOuter || motif > 0.5) {
        r = lerp(r, borderRGB[0], isOuter ? 0.85 : 0.55);
        g = lerp(g, borderRGB[1], isOuter ? 0.85 : 0.55);
        b = lerp(b, borderRGB[2], isOuter ? 0.85 : 0.55);
      }
      const shade = weave * (0.78 + 0.26 * n) * (0.82 + 0.22 * wear);
      o.r = r * shade; o.g = g * shade; o.b = b * shade;
      o.h = 0.46 + 0.18 * weave + 0.08 * motif;
      o.rough = clamp(0.88 + 0.10 * n, 0.82, 0.98);
    }, false);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      ...maps, bumpScale: 0.022, roughness: 1.0, metalness: 0.02
    }));
  }

  buildGlowHaloTex(innerCol, midCol) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, innerCol);
    g.addColorStop(0.28, midCol);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    return this.makeTex(c, true, false);
  }

  buildCrackedMirror() {
    const fbm = this.fbm;
    const cD = document.createElement('canvas'); cD.width = cD.height = 512;
    const cB = document.createElement('canvas'); cB.width = cB.height = 512;
    const cR = document.createElement('canvas'); cR.width = cR.height = 512;
    const ctxD = cD.getContext('2d'), ctxB = cB.getContext('2d'), ctxR = cR.getContext('2d');
    ctxD.fillStyle = '#adbcc0'; ctxD.fillRect(0, 0, 512, 512);
    ctxB.fillStyle = '#a0a0a0'; ctxB.fillRect(0, 0, 512, 512);
    ctxR.fillStyle = '#141414'; ctxR.fillRect(0, 0, 512, 512);
    // Perimeter desilvering rot
    const imgD = ctxD.getImageData(0, 0, 512, 512), imgR = ctxR.getImageData(0, 0, 512, 512);
    for (let y = 0; y < 512; y++) {
      for (let x = 0; x < 512; x++) {
        const edge = Math.min(x, 511 - x, y, 511 - y);
        const rot = smoothstep(54, 6, edge + (sampleLUT(fbm, x * 0.5, y * 0.5) - 0.5) * 44);
        if (rot > 0.01) {
          const i = (y * 512 + x) * 4;
          imgD.data[i] = lerp(imgD.data[i], 46, rot) | 0;
          imgD.data[i + 1] = lerp(imgD.data[i + 1], 42, rot) | 0;
          imgD.data[i + 2] = lerp(imgD.data[i + 2], 32, rot) | 0;
          const rv = lerp(20, 224, rot) | 0;
          imgR.data[i] = imgR.data[i + 1] = imgR.data[i + 2] = rv;
        }
      }
    }
    ctxD.putImageData(imgD, 0, 0); ctxR.putImageData(imgR, 0, 0);
    // Radial impact spiderweb at (318, 202) — deterministic per-layer PRNG so Diffuse/Bump/Roughness align 1:1
    const cx = 318, cy = 202;
    for (const [ctx, col, w] of [[ctxD, '#1b2124', 2.2], [ctxB, '#101010', 3.2], [ctxR, '#e0e0e0', 3.0]]) {
      const rand = mulberry32(909);
      ctx.strokeStyle = col; ctx.lineWidth = w;
      for (let k = 0; k < 14; k++) {
        const ang = (k / 14) * Math.PI * 2 + (rand() - 0.5) * 0.25;
        const len = 90 + rand() * 210;
        ctx.beginPath(); ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(ang) * len * 0.5 + (rand() - 0.5) * 14, cy + Math.sin(ang) * len * 0.5 + (rand() - 0.5) * 14);
        ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
        ctx.stroke();
      }
      ctx.lineWidth = w * 0.7;
      for (let r = 24; r <= 120; r += 30) {
        ctx.beginPath();
        for (let k = 0; k <= 14; k++) {
          const a = (k / 14) * Math.PI * 2;
          const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      map: this.makeTex(cD, true, false),
      bumpMap: this.makeTex(cB, false, false),
      roughnessMap: this.makeTex(cR, false, false),
      bumpScale: 0.030, metalness: 0.92, roughness: 1.0, envMapIntensity: 1.35
    }));
  }

  buildPaintingMat(idx) {
    const w = this.worley;
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const ctx = c.getContext('2d');
    // Ornate weathered frame
    ctx.fillStyle = '#2d2014'; ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#6c5128'; ctx.lineWidth = 14; ctx.strokeRect(22, 22, 468, 468);
    ctx.strokeStyle = '#18100a'; ctx.lineWidth = 6; ctx.strokeRect(42, 42, 428, 428);
    ctx.save(); ctx.beginPath(); ctx.rect(44, 44, 424, 424); ctx.clip();
    if (idx === 0) {
      // The Hollow Landlord (somber Victorian portrait)
      const g = ctx.createRadialGradient(256, 200, 30, 256, 256, 260);
      g.addColorStop(0, '#4d4131'); g.addColorStop(1, '#120f0c');
      ctx.fillStyle = g; ctx.fillRect(44, 44, 424, 424);
      ctx.fillStyle = '#181619'; ctx.beginPath(); ctx.ellipse(256, 430, 145, 130, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#9a8b74'; ctx.beginPath(); ctx.ellipse(256, 215, 62, 82, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1a1412'; ctx.beginPath(); ctx.ellipse(234, 202, 11, 7, 0, 0, Math.PI * 2); ctx.ellipse(278, 202, 11, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d4d0c5'; ctx.fillRect(233, 200, 3, 3); ctx.fillRect(277, 200, 3, 3);
      ctx.strokeStyle = '#2a1d17'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(234, 254); ctx.lineTo(278, 252); ctx.stroke();
    } else if (idx === 1) {
      // Storm Over Blackpine Ridge
      const g = ctx.createLinearGradient(0, 44, 0, 468);
      g.addColorStop(0, '#182430'); g.addColorStop(0.55, '#3b4e5a'); g.addColorStop(1, '#0e1416');
      ctx.fillStyle = g; ctx.fillRect(44, 44, 424, 424);
      ctx.fillStyle = '#cfdbe0'; ctx.beginPath(); ctx.arc(345, 132, 26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0e1514';
      for (let x = 50; x < 465; x += 26) {
        const h = 110 + ((x * 37) % 85);
        ctx.beginPath(); ctx.moveTo(x, 468); ctx.lineTo(x + 14, 468 - h); ctx.lineTo(x + 28, 468); ctx.fill();
      }
      ctx.fillStyle = '#1d1c1e'; ctx.fillRect(190, 275, 115, 95);
      ctx.fillStyle = '#e5a445'; ctx.fillRect(216, 305, 16, 22); ctx.fillRect(264, 305, 16, 22);
    } else if (idx === 2) {
      // The Red Parlor Chair
      ctx.fillStyle = '#1e1916'; ctx.fillRect(44, 44, 424, 424);
      ctx.fillStyle = '#332820'; ctx.fillRect(44, 355, 424, 113);
      ctx.fillStyle = '#6e1e1c'; ctx.fillRect(175, 175, 156, 138);
      ctx.fillStyle = '#8a2824'; ctx.fillRect(156, 290, 194, 46);
      ctx.fillStyle = '#24160e'; ctx.fillRect(170, 336, 18, 72); ctx.fillRect(318, 336, 18, 72);
    } else if (idx === 3) {
      // Drowned Stairwell
      ctx.fillStyle = '#131b1f'; ctx.fillRect(44, 44, 424, 424);
      for (let s = 0; s < 10; s++) {
        ctx.fillStyle = `rgb(${28 + s * 6},${34 + s * 5},${38 + s * 4})`;
        ctx.fillRect(72 + s * 18, 430 - s * 34, 360 - s * 22, 26);
      }
      ctx.fillStyle = '#070a0c'; ctx.beginPath(); ctx.ellipse(275, 165, 22, 54, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      // Three Locks, No Key
      ctx.fillStyle = '#191410'; ctx.fillRect(44, 44, 424, 424);
      ctx.fillStyle = '#3f2818'; ctx.fillRect(140, 82, 232, 368);
      ctx.strokeStyle = '#9c7c40'; ctx.lineWidth = 8;
      for (const yy of [165, 255, 345]) {
        ctx.strokeRect(212, yy - 18, 88, 36);
        ctx.fillStyle = '#0a0806'; ctx.beginPath(); ctx.arc(256, yy, 7, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
    // Apply real Worley oil craquelure across inner canvas
    const img = ctx.getImageData(0, 0, 512, 512);
    const d = img.data;
    for (let y = 44; y < 468; y++) {
      for (let x = 44; x < 468; x++) {
        const edge = sampleLUT(w.f2, x * 1.5, y * 1.5) - sampleLUT(w.f1, x * 1.5, y * 1.5);
        const crack = smoothstep(0.042, 0.0, edge);
        if (crack > 0.02) {
          const i = (y * 512 + x) * 4;
          const mul = 1 - 0.30 * crack;
          d[i] = (d[i] * mul) | 0; d[i + 1] = (d[i + 1] * mul) | 0; d[i + 2] = (d[i + 2] * mul) | 0;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      map: this.makeTex(c, true, false), roughness: 0.56, metalness: 0.06
    }));
  }

  buildCrtScreenMat() {
    this.crtCanvas = document.createElement('canvas');
    this.crtCanvas.width = this.crtCanvas.height = 256;
    this.crtCtx = this.crtCanvas.getContext('2d');
    this.crtImg = this.crtCtx.createImageData(256, 256);
    this.crtU32 = new Uint32Array(this.crtImg.data.buffer);
    this.crtTex = this.makeTex(this.crtCanvas, true, false);
    this.crtTex.generateMipmaps = false;
    this.crtTex.minFilter = THREE.LinearFilter;
    this.updateCrtCanvas(false, 0, 0);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      color: 0x111518, map: this.crtTex, emissiveMap: this.crtTex,
      emissive: new THREE.Color(0xdaf0ff), emissiveIntensity: 0.0,
      roughness: 0.16, metalness: 0.12
    }));
  }

  updateCrtCanvas(isOn, anomalyIdx, nowSec) {
    const ctx = this.crtCtx;
    if (!isOn) {
      ctx.fillStyle = '#090c0e';
      ctx.fillRect(0, 0, 256, 256);
      this.crtTex.needsUpdate = true;
      return;
    }
    const u32 = this.crtU32;
    let seed = ((nowSec * 1000) | 0) ^ 0x5bd1e995;
    for (let i = 0; i < u32.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const scan = ((i >> 8) & 1) ? 0.80 : 1.0;
      const v = (((seed >>> 24) * 0.78 + 42) * scan) | 0;
      u32[i] = (255 << 24) | (Math.min(255, v + 18) << 16) | (Math.min(255, v + 6) << 8) | v;
    }
    ctx.putImageData(this.crtImg, 0, 0);
    // Horizontal tracking roll bar
    const barY = ((nowSec * 90) % 256) | 0;
    ctx.fillStyle = 'rgba(220,245,255,0.24)';
    ctx.fillRect(0, barY, 256, 14);
    const messages = ['ALUGUEL VENCIDO', 'OLHE A ESCADA', 'APAGUE A LUZ', '2 GERADORES · CHAVE'];
    if (anomalyIdx >= 0 && Math.sin(nowSec * 6.5) > -0.35) {
      ctx.fillStyle = 'rgba(8,12,16,0.72)';
      ctx.fillRect(14, 96, 228, 64);
      ctx.fillStyle = '#eef8ff';
      ctx.font = 'bold 18px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(messages[anomalyIdx % messages.length], 128, 134);
    }
    this.crtTex.needsUpdate = true;
  }

  buildWindowGlassMat() {
    const fbm = this.fbm;
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const streak = sampleLUT(fbm, x * 2.0, y * 0.5);
        const grime = smoothstep(0.18, 0.0, Math.min(x, 255 - x, y, 255 - y) / 256);
        const i = (y * 256 + x) * 4;
        img.data[i] = (92 + 48 * streak) | 0;
        img.data[i + 1] = (122 + 52 * streak) | 0;
        img.data[i + 2] = (146 + 56 * streak) | 0;
        img.data[i + 3] = clamp(((0.24 + 0.22 * streak + 0.28 * grime) * 255) | 0, 40, 210);
      }
    }
    ctx.putImageData(img, 0, 0);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      map: this.makeTex(c, true, false), transparent: true, opacity: 0.46, depthWrite: false,
      roughness: 0.22, metalness: 0.14, envMapIntensity: 1.2, side: THREE.DoubleSide
    }));
  }

  buildDecalGrimeMat() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    // Canvas y=0 is top of plane, y=255 is floor-wall baseboard joint (darkest at floor!)
    g.addColorStop(0, 'rgba(10,9,7,0.0)');
    g.addColorStop(0.5, 'rgba(10,9,7,0.22)');
    g.addColorStop(1, 'rgba(8,7,6,0.58)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    return ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
      map: this.makeTex(c, true, false), transparent: true, depthWrite: false, roughness: 0.94,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
  }

  buildStalkerMats() {
    const fbm = this.fbm, w = this.worley;
    const skin = this.bakeTriplet(256, (x, y, o) => {
      const n = sampleLUT(fbm, x * 1.0, y * 1.0);
      const vein = smoothstep(0.06, 0.0, sampleLUT(w.f2, x * 1.0, y * 1.0) - sampleLUT(w.f1, x * 1.0, y * 1.0));
      o.r = lerp(84 + 26 * n, 42, vein);
      o.g = lerp(79 + 24 * n, 34, vein);
      o.b = lerp(74 + 22 * n, 32, vein);
      o.h = 0.56 - 0.18 * vein; o.rough = 0.72 + 0.16 * n;
    }, true);
    const coat = this.bakeTriplet(256, (x, y, o) => {
      const weave = 0.85 + 0.15 * Math.sin((x / 256) * Math.PI * 32);
      const n = sampleLUT(fbm, x * 1.0, y * 1.0);
      const mud = smoothstep(180, 255, y);
      o.r = lerp(24 * weave, 46, mud) * (0.8 + 0.3 * n);
      o.g = lerp(26 * weave, 38, mud) * (0.8 + 0.3 * n);
      o.b = lerp(30 * weave, 30, mud) * (0.8 + 0.3 * n);
      o.h = 0.5 + 0.14 * n; o.rough = 0.88;
    }, true);
    return {
      skin: ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ ...skin, bumpScale: 0.02, roughness: 1.0, metalness: 0.05 })),
      coat: ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ ...coat, bumpScale: 0.025, roughness: 1.0, metalness: 0.04, side: THREE.DoubleSide })),
      eye: ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x1a0303, emissive: 0xff2418, emissiveIntensity: 0.75, roughness: 0.2 }))
    };
  }

  buildDustSpriteTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,244,218,0.85)');
    g.addColorStop(0.5, 'rgba(220,210,185,0.28)');
    g.addColorStop(1, 'rgba(200,200,190,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return this.makeTex(c, true, false);
  }

  _getBuildTasks() {
    return [
      ['Paredes 1970...', () => {
        this.materials.wallBluePlaster = this.build1970sWall('bluePlaster');
        this.materials.wallBlueWeathered = this.build1970sWall('blueWeathered');
        this.materials.wallPeelingPlaster = this.build1970sWall('peelingPlaster');
        this.materials.wallDampStained = this.build1970sWall('dampStained');
        this.materials.wallAgedGrime = this.build1970sWall('agedGrime');
        this.materials.wallFoyer = this.materials.wallBluePlaster;
        this.materials.wallMaster = this.materials.wallPeelingPlaster;
        this.materials.wallStudy = this.materials.wallBlueWeathered;
      }],
      ['Assoalhos e revestimentos...', () => {
        this.materials.floorOak = this.buildOakFloor();
        this.materials.floorLino = this.buildKitchenLinoleum();
        this.materials.ceilPlaster = this.buildPlasterCeiling();
        this.materials.ceilWater = this.buildWaterLeakDecal();
        this.materials.tileBath = this.buildBathTile();
        this.materials.extSiding = this.buildExteriorSiding();
      }],
      ['Portas e painéis elétricos...', () => {
        this.materials.doorMahogany = this.buildMahoganyDoor(false);
        this.materials.doorSlat = this.buildMahoganyDoor(true);
        this.materials.doorCellar = this.buildCellarDoorMat();
        this.materials.breakerKitchen = this.buildBreakerBoxMat('breaker_kitchen', '#c49418');
        this.materials.breakerGarage = this.buildBreakerBoxMat('breaker_garage', '#d86428');
        this.materials.breakerAttic = this.buildBreakerBoxMat('breaker_attic', '#e04832');
      }],
      ['Quadros, espelho e TV CRT...', () => {
        this.materials.mirrorCracked = this.buildCrackedMirror();
        this.materials.paintings = [0, 1, 2, 3, 4].map((i) => this.buildPaintingMat(i));
        this.materials.crtScreen = this.buildCrtScreenMat();
        this.materials.windowGlass = this.buildWindowGlassMat();
        this.materials.decalGrime = this.buildDecalGrimeMat();
        this.materials.stalker = this.buildStalkerMats();
        this.materials.dustSprite = this.buildDustSpriteTex();
      }],
      ['Porão, garagem e lavanderia...', () => {
        this.materials.floorConcrete = this.buildGarageConcrete();
        this.materials.wallGarage = this.buildGarageWall();
        this.materials.wallBasement = this.buildBasementWall();
        this.materials.tileLaundry = this.buildLaundryTile();
        this.materials.metalRust = this.buildMetalRust();
        this.materials.cardboard = this.buildCardboardMat();
        this.materials.carTarp = this.buildCarTarpMat();
        this.materials.garageDoor = this.buildGarageDoorMat();
        this.materials.applianceEnamel = this.buildApplianceEnamelMat();
        this.materials.woodWorkbench = this.buildWorkbenchWoodMat();
      }],
      ['Tecidos, tapetes e acabamentos...', () => {
        this.materials.waterPuddle = this.buildWaterPuddleMat();
        this.materials.curtainCloth = this.buildCurtainMat();
        this.materials.rugCrimson = this.buildVintageRugMat([92, 34, 32], [156, 126, 74]);
        this.materials.rugSlate = this.buildVintageRugMat([48, 62, 66], [128, 114, 86]);
        this.materials.haloWarmTex = this.buildGlowHaloTex('rgba(255,224,162,0.92)', 'rgba(255,164,74,0.32)');
        this.materials.haloCoolTex = this.buildGlowHaloTex('rgba(210,242,255,0.88)', 'rgba(128,200,235,0.28)');
        this.materials.haloEmberTex = this.buildGlowHaloTex('rgba(255,148,54,0.95)', 'rgba(220,56,18,0.34)');
        this.materials.plantLeaf = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x2a3b26, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide }));
        this.materials.terracotta = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x7a422b, roughness: 0.84, metalness: 0.03 }));
        this.materials.lampShade = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xc2ab7e, emissive: 0x422a10, emissiveIntensity: 0.45, roughness: 0.74, side: THREE.DoubleSide }));
        this.materials.lampGreen = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x1d5e3a, emissive: 0x0c341c, emissiveIntensity: 0.55, roughness: 0.28, metalness: 0.12, side: THREE.DoubleSide }));
        this.materials.emberWood = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x1d1412, emissive: 0xff4612, emissiveIntensity: 1.4, roughness: 0.88 }));
        this.materials.valveRed = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x9c2620, roughness: 0.48, metalness: 0.45 }));
        const woodBump = this.materials.floorOak.bumpMap;
        const fabricBump = this.materials.curtainCloth.bumpMap;
        this.materials.woodDark = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x3f2b1d, bumpMap: woodBump, bumpScale: 0.014, roughness: 0.54, metalness: 0.05, envMapIntensity: 1.0 }));
        this.materials.woodWarm = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x66462c, bumpMap: woodBump, bumpScale: 0.014, roughness: 0.48, metalness: 0.05, envMapIntensity: 1.05 }));
        this.materials.fabricSofa = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x58322c, bumpMap: fabricBump, bumpScale: 0.018, roughness: 0.90, metalness: 0.0 }));
        this.materials.fabricBed = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b4a56, bumpMap: fabricBump, bumpScale: 0.018, roughness: 0.88, metalness: 0.0 }));
        this.materials.pillow = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xc9c2b2, roughness: 0.86, metalness: 0.0 }));
        this.materials.brick = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x5e3429, roughness: 0.88, metalness: 0.02 }));
        this.materials.porcelain = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xc8cfc9, roughness: 0.24, metalness: 0.08, envMapIntensity: 1.1 }));
        this.materials.metalDark = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x32383e, roughness: 0.42, metalness: 0.78, envMapIntensity: 1.15 }));
        this.materials.brass = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xd8b154, roughness: 0.30, metalness: 0.88, envMapIntensity: 1.25 }));
        this.materials.paper = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xe6dbc0, roughness: 0.88, metalness: 0.0, emissive: 0x241f14, emissiveIntensity: 0.18 }));
        this.materials.fridge = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xbcb7a5, roughness: 0.36, metalness: 0.25 }));
        this.materials.plasticCrt = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.48, metalness: 0.15 }));
        this.materials.bulbOff = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x555248, roughness: 0.35, metalness: 0.1 }));
        this.materials.bulbOn = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xffe4a8, emissive: 0xffb354, emissiveIntensity: 2.2, roughness: 0.2 }));
        this.materials.fluorOn = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xdcf4ff, emissive: 0x9cd8f5, emissiveIntensity: 2.0, roughness: 0.18 }));
        this.materials.keyGlow = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xedd072, emissive: 0x8a6418, emissiveIntensity: 0.42, roughness: 0.26, metalness: 0.90 }));
        this.materials.battBody = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x224c38, emissive: 0x103824, emissiveIntensity: 0.28, roughness: 0.38, metalness: 0.35 }));
        this.materials.detergentBlue = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x2c6496, roughness: 0.38, metalness: 0.05 }));
        this.materials.detergentYellow = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xc29e2e, roughness: 0.42, metalness: 0.05 }));
        this.materials.jerryRed = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x962a22, roughness: 0.48, metalness: 0.22 }));
        this.materials.clothSheet = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0xb5b8b0, roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide }));
        this.materials.clothShirt = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x4b5c6e, roughness: 0.90, metalness: 0.0, side: THREE.DoubleSide }));
        this.fbm = null;
        this.worley = null;
      }]
    ];
  }

  buildAll() {
    for (const [, fn] of this._getBuildTasks()) fn();
  }

  async buildAllAsync(onProgress) {
    const tasks = this._getBuildTasks();
    for (let i = 0; i < tasks.length; i++) {
      const [label, fn] = tasks[i];
      if (onProgress) onProgress(i / tasks.length, label);
      await new Promise((r) => requestAnimationFrame(r));
      fn();
    }
    if (onProgress) onProgress(1, 'Montando a Casa nº 742...');
  }
}


export { mulberry32, buildTileableFbmLUT, buildTileableWorleyLUT, sampleLUT, applyWorldPlanarUVs, initEnvironmentMap, ProceduralTextureLibrary };
