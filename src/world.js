import * as THREE from './three.js';
import { FLOOR_MASK, WORLD_MANIFEST, lerp, FramePool, ResourceRegistry } from './manifest.js';
import { mulberry32, applyWorldPlanarUVs } from './textures.js';

/* ============================================================================
 * SECTION 5: 3-LEVEL EXPANDED HOUSE GEOMETRY (CORE + LAUNDRY + GARAGE + BASEMENT)
 * ============================================================================ */
function buildHouseWorld(scene, texLib) {
  const mats = texLib.materials;
  const colliders = [];
  const raycastTargets = [];
  const losBlockers = [];
  const interactables = new Map();
  const doorsMap = new Map();
  const doorsList = [];
  const windowsList = [];
  const drawersList = [];
  const curtainsList = [];
  const paintingsList = [];
  const pickupsMap = new Map();
  const fixtureMeshes = [];
  const exitBoltMeshes = [];
  const exitPlankMeshes = [];
  const lightSwitches = new Map();
  const sharedProxyMat = ResourceRegistry.trackMat(new THREE.MeshBasicMaterial({ visible: false }));

  // Zero-dependency static box batching: merges non-interactive boxes per (material, shadow, raycast, los) bucket
  const staticBatchBuckets = new Map();
  const mergeBoxGeos = (geos) => {
    let totalVerts = 0, totalIdx = 0;
    for (let i = 0; i < geos.length; i++) {
      totalVerts += geos[i].attributes.position.count;
      totalIdx += geos[i].index.count;
    }
    const posArr = new Float32Array(totalVerts * 3);
    const normArr = new Float32Array(totalVerts * 3);
    const uvArr = new Float32Array(totalVerts * 2);
    const idxArr = totalVerts > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);
    let vOff = 0, iOff = 0;
    for (let i = 0; i < geos.length; i++) {
      const g = geos[i];
      const vc = g.attributes.position.count;
      posArr.set(g.attributes.position.array, vOff * 3);
      normArr.set(g.attributes.normal.array, vOff * 3);
      uvArr.set(g.attributes.uv.array, vOff * 2);
      const srcIdx = g.index.array;
      for (let k = 0; k < srcIdx.length; k++) idxArr[iOff + k] = srcIdx[k] + vOff;
      vOff += vc;
      iOff += srcIdx.length;
      g.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    merged.setIndex(new THREE.BufferAttribute(idxArr, 1));
    merged.computeBoundingSphere();
    return ResourceRegistry.trackGeo(merged);
  };

  const addBox = (minX, maxX, minY, maxY, minZ, maxZ, mat, opts = {}) => {
    const w = Math.max(0.01, maxX - minX);
    const h = Math.max(0.01, maxY - minY);
    const d = Math.max(0.01, maxZ - minZ);
    const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
    const castSh = opts.castShadow !== undefined ? !!opts.castShadow : !!opts.losBlock;
    const recvSh = opts.receiveShadow !== false;
    const rc = opts.raycast !== false;
    const lb = !!opts.losBlock;

    if (opts.colliderMask) {
      colliders.push({
        id: opts.id || 'box', floorMask: opts.colliderMask, enabled: true,
        minX, maxX, minY, maxY, minZ, maxZ
      });
    }

    const geo = new THREE.BoxGeometry(w, h, d);
    if (opts.uvMode) {
      applyWorldPlanarUVs(geo, {
        mode: opts.uvMode, ox: cx, oy: cy, oz: cz,
        floorBaseY: opts.floorBaseY || 0, tileW: opts.tileW || 3.2, tileH: opts.tileH || 3.2
      });
    }

    if (!opts.noBatch) {
      geo.translate(cx, cy, cz);
      const key = `${mat.uuid}|${castSh ? 1 : 0}|${recvSh ? 1 : 0}|${rc ? 1 : 0}|${lb ? 1 : 0}`;
      let bucket = staticBatchBuckets.get(key);
      if (!bucket) {
        bucket = { mat, castSh, recvSh, rc, lb, geos: [] };
        staticBatchBuckets.set(key, bucket);
      }
      bucket.geos.push(geo);
      return null;
    }

    ResourceRegistry.trackGeo(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = castSh;
    mesh.receiveShadow = recvSh;
    scene.add(mesh);
    if (rc) raycastTargets.push(mesh);
    if (lb) losBlockers.push(mesh);
    return mesh;
  };

  const buildWallWithOpenings = (axis, fixedCoord, spanMin, spanMax, yMin, yMax, thickness, mat, uvOpts, openings, floorMask) => {
    const ht = thickness * 0.5;
    const sorted = [...openings].sort((a, b) => a.sMin - b.sMin);
    let cursor = spanMin;
    const pushSeg = (s0, s1, ya, yb, addCol) => {
      if (s1 - s0 < 0.02 || yb - ya < 0.02) return;
      if (axis === 'X') {
        addBox(fixedCoord - ht, fixedCoord + ht, ya, yb, s0, s1, mat, {
          uvMode: uvOpts.mode, floorBaseY: uvOpts.floorBaseY, tileW: uvOpts.tileW, tileH: uvOpts.tileH,
          losBlock: true, colliderMask: addCol ? floorMask : 0
        });
      } else {
        addBox(s0, s1, ya, yb, fixedCoord - ht, fixedCoord + ht, mat, {
          uvMode: uvOpts.mode, floorBaseY: uvOpts.floorBaseY, tileW: uvOpts.tileW, tileH: uvOpts.tileH,
          losBlock: true, colliderMask: addCol ? floorMask : 0
        });
      }
    };
    for (const op of sorted) {
      pushSeg(cursor, op.sMin, yMin, yMax, true);
      pushSeg(op.sMin, op.sMax, yMin, op.yMin, op.solidBelow !== false);
      pushSeg(op.sMin, op.sMax, op.yMax, yMax, false);
      cursor = op.sMax;
    }
    pushSeg(cursor, spanMax, yMin, yMax, true);
  };

  /* ==========================================================================
   * 1. FLOORS, SLABS & CEILINGS (BASEMENT Y=-3.20, F1 Y=0.00, F2 Y=3.50)
   * ========================================================================== */
  // Floor 1 Main Slab (Y[-0.20..0.00]) split cleanly around Cellar Stair cutout X[-5.00,-2.80], Z[-5.70,-1.60]!
  addBox(-9.00, -5.00, -0.20, 0.00, -7.50, 7.50, mats.floorOak, { uvMode: 'FLOOR', tileW: 1.6, tileH: 1.6, losBlock: true });
  addBox(-5.00, -2.80, -0.20, 0.00, -7.50, -5.70, mats.floorConcrete, { uvMode: 'FLOOR', tileW: 2.2, tileH: 2.2, losBlock: true });
  addBox(-5.00, -2.80, -0.20, 0.00, -1.60, 7.50, mats.floorOak, { uvMode: 'FLOOR', tileW: 1.6, tileH: 1.6, losBlock: true });
  addBox(-2.80, 2.60, -0.20, 0.00, -7.50, 7.50, mats.floorOak, { uvMode: 'FLOOR', tileW: 1.6, tileH: 1.6, losBlock: true });
  // Kitchen linoleum (Z[-7.50,+1.50]) + Dining oak (Z[+1.50,+7.50])
  addBox(2.60, 9.00, -0.20, 0.00, -7.50, 1.50, mats.floorLino, { uvMode: 'FLOOR', tileW: 2.4, tileH: 2.4, losBlock: true });
  addBox(2.60, 9.00, -0.20, 0.00, 1.50, 7.50, mats.floorOak, { uvMode: 'FLOOR', tileW: 1.6, tileH: 1.6, losBlock: true });
  // Laundry ceramic tile floor (X[+9.00,+13.80], Z[-7.50,-1.50])
  addBox(9.00, 13.80, -0.20, 0.00, -7.50, -1.50, mats.tileLaundry, { uvMode: 'FLOOR', tileW: 1.8, tileH: 1.8, losBlock: true });
  // Garage cracked concrete floor (X[+9.00,+16.60], Z[-1.50,+7.50])
  addBox(9.00, 16.60, -0.20, 0.00, -1.50, 7.50, mats.floorConcrete, { uvMode: 'FLOOR', tileW: 2.6, tileH: 2.6, losBlock: true });

  // Basement Concrete Floor (Y[-3.40..-3.20]) over X[-9.00,+2.60], Z[-7.50,+3.00]
  addBox(-9.00, 2.60, -3.40, -3.20, -7.50, 3.00, mats.floorConcrete, { uvMode: 'FLOOR', tileW: 2.4, tileH: 2.4, losBlock: true });
  // Basement reflective damp water puddles
  const puddle1 = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(2.4, 1.9)), mats.waterPuddle);
  puddle1.rotation.x = -Math.PI / 2; puddle1.position.set(-5.80, -3.192, 0.60); scene.add(puddle1);
  const puddle2 = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(1.7, 1.4)), mats.waterPuddle);
  puddle2.rotation.x = -Math.PI / 2; puddle2.position.set(-1.10, -3.192, -3.80); scene.add(puddle2);

  // Floor 2 Slab (Y[3.20..3.50]) split around Main Stairwell cutout X[-2.60,-0.10], Z[-4.80,+1.20]
  addBox(-9.00, -2.60, 3.20, 3.50, -7.50, 7.50, mats.floorOak, { uvMode: 'SLAB_RIM', tileW: 1.6, tileH: 1.6, losBlock: true });
  addBox(2.60, 9.00, 3.20, 3.50, -1.00, 7.50, mats.floorOak, { uvMode: 'SLAB_RIM', tileW: 1.6, tileH: 1.6, losBlock: true });
  addBox(2.60, 9.00, 3.20, 3.50, -7.50, -1.00, mats.tileBath, { uvMode: 'SLAB_RIM', tileW: 1.6, tileH: 1.6, losBlock: true });
  addBox(-2.60, 2.60, 3.20, 3.50, -7.50, -4.80, mats.floorOak, { uvMode: 'SLAB_RIM', tileW: 1.6, tileH: 1.6, losBlock: true });
  addBox(-2.60, 2.60, 3.20, 3.50, 1.20, 7.50, mats.floorOak, { uvMode: 'SLAB_RIM', tileW: 1.6, tileH: 1.6, losBlock: true });
  addBox(-0.10, 2.60, 3.20, 3.50, -4.80, 1.20, mats.floorOak, { uvMode: 'SLAB_RIM', tileW: 1.6, tileH: 1.6, losBlock: true });

  // Ceilings (F1 Core + Laundry + Garage + F2 Plaster Underside & Attic Floor Slab)
  const addCeil = (x0, x1, y, z0, z1, mat = mats.ceilPlaster) => addBox(x0, x1, y, y + 0.04, z0, z1, mat, { uvMode: 'FLOOR', tileW: 3.2, tileH: 3.2, losBlock: true });
  addCeil(-9.00, -2.60, 3.16, -7.50, 7.50);
  addCeil(2.60, 9.00, 3.16, -7.50, 7.50);
  addCeil(-2.60, 2.60, 3.16, -7.50, -4.80);
  addCeil(-2.60, 2.60, 3.16, 1.20, 7.50);
  addCeil(-0.10, 2.60, 3.16, -4.80, 1.20);
  // Laundry roof (Y=3.20) & Garage high industrial roof (Y=3.40) — non-overlapping at Z=-1.50
  addBox(9.00, 13.95, 3.18, 3.42, -7.65, -1.52, mats.ceilPlaster, { uvMode: 'FLOOR', tileW: 3.2, tileH: 3.2, losBlock: true });
  addBox(9.00, 16.75, 3.38, 3.65, -1.50, 7.65, mats.floorConcrete, { uvMode: 'FLOOR', tileW: 3.2, tileH: 3.2, losBlock: true });
  // Floor 2 Plaster Ceiling underside (Y=6.66..6.70) + Attic Oak Floor Slab (Y=6.70..7.00) split cleanly around Attic Stairwell Cutout!
  addCeil(-9.00, -0.95, 6.66, -7.50, 7.50);
  addCeil(0.95, 9.00, 6.66, -7.50, 7.50);
  addCeil(-0.95, 0.95, 6.66, -7.50, 2.65);
  addCeil(-0.95, 0.95, 6.66, 6.55, 7.50);
  addBox(-9.15, -0.95, 6.70, 7.00, -7.65, 7.65, mats.floorOak, { uvMode: 'FLOOR', tileW: 2.0, tileH: 2.0, losBlock: true });
  addBox(0.95, 9.15, 6.70, 7.00, -7.65, 7.65, mats.floorOak, { uvMode: 'FLOOR', tileW: 2.0, tileH: 2.0, losBlock: true });
  addBox(-0.95, 0.95, 6.70, 7.00, -7.65, 2.65, mats.floorOak, { uvMode: 'FLOOR', tileW: 2.0, tileH: 2.0, losBlock: true });
  addBox(-0.95, 0.95, 6.70, 7.00, 6.55, 7.65, mats.floorOak, { uvMode: 'FLOOR', tileW: 2.0, tileH: 2.0, losBlock: true });

  /* ==========================================================================
   * 1B. NEW 4TH LEVEL: O SÓTÃO (ATTIC, Y=7.00..9.85) + WOODEN ATTIC STAIRCASE
   * ========================================================================== */
  const ast = WORLD_MANIFEST.atticStair;
  const aTreadD = ast.run / ast.steps, aRiserH = ast.rise / ast.steps;
  for (let i = 0; i < ast.steps; i++) {
    const z0 = ast.zBot - i * aTreadD;
    const z1 = z0 - aTreadD;
    const yTop = 3.50 + (i + 1) * aRiserH;
    addBox(ast.minX + 0.04, ast.maxX - 0.04, yTop - 0.09, yTop, z1, z0, mats.woodWorkbench, {
      uvMode: 'FLOOR', tileW: 1.4, tileH: 1.4, losBlock: true
    });
  }
  const aLen = Math.hypot(ast.run, ast.rise);
  const aPitch = Math.atan2(ast.rise, ast.run);
  for (const sx of [ast.minX + 0.02, ast.maxX - 0.02]) {
    const strg = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.08, 0.22, aLen)), mats.woodDark);
    strg.position.set(sx, 3.50 + ast.rise * 0.5 - 0.06, (ast.zBot + ast.zTop) * 0.5);
    strg.rotation.x = aPitch; scene.add(strg);
    const aRail = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.036, 0.036, aLen, 8)), mats.woodDark);
    aRail.position.set(sx, 3.50 + ast.rise * 0.5 + 0.88, (ast.zBot + ast.zTop) * 0.5);
    aRail.rotation.x = Math.PI * 0.5 + aPitch; scene.add(aRail);
  }
  colliders.push(
    { id: 'W_ATTIC_STAIR_W', floorMask: FLOOR_MASK.ATTIC_STAIR | FLOOR_MASK.FLOOR_2, enabled: true, minX: -1.04, maxX: -0.84, minY: 3.5, maxY: 9.8, minZ: 2.60, maxZ: 6.55 },
    { id: 'W_ATTIC_STAIR_E', floorMask: FLOOR_MASK.ATTIC_STAIR | FLOOR_MASK.FLOOR_2, enabled: true, minX: 0.84, maxX: 1.04, minY: 3.5, maxY: 9.8, minZ: 2.60, maxZ: 6.55 },
    { id: 'W_F2_ATTIC_UNDER', floorMask: FLOOR_MASK.FLOOR_2, enabled: true, minX: -0.92, maxX: 0.92, minY: 3.5, maxY: 6.7, minZ: 2.68, maxZ: 5.75 }
  );
  const attPostGeo = ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.032, 0.036, 0.94, 8));
  for (const rx of [-0.96, 0.96]) {
    const r = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 3.92, 8)), mats.woodDark);
    r.rotation.x = Math.PI / 2; r.position.set(rx, 7.94, 4.60); scene.add(r);
    for (const pz of [2.72, 4.00, 5.28, 6.52]) {
      const post = new THREE.Mesh(attPostGeo, mats.woodDark);
      post.position.set(rx, 7.47, pz); scene.add(post);
    }
  }
  const rAttS = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.96, 8)), mats.woodDark);
  rAttS.rotation.z = Math.PI / 2; rAttS.position.set(0, 7.94, 6.56); scene.add(rAttS);
  const midPostS = new THREE.Mesh(attPostGeo, mats.woodDark);
  midPostS.position.set(0, 7.47, 6.56); scene.add(midPostS);
  colliders.push(
    { id: 'W_ATTIC_RAIL_W', floorMask: FLOOR_MASK.ATTIC, enabled: true, minX: -1.06, maxX: -0.90, minY: 7.0, maxY: 9.0, minZ: 2.65, maxZ: 6.65 },
    { id: 'W_ATTIC_RAIL_E', floorMask: FLOOR_MASK.ATTIC, enabled: true, minX: 0.90, maxX: 1.06, minY: 7.0, maxY: 9.0, minZ: 2.65, maxZ: 6.65 },
    { id: 'W_ATTIC_RAIL_S', floorMask: FLOOR_MASK.ATTIC, enabled: true, minX: -1.06, maxX: 1.06, minY: 7.0, maxY: 9.0, minZ: 6.50, maxZ: 6.68 }
  );

  // Refined Attic Enclosure: knee side walls flush under pitched roof + true pitched triangular Gable walls w/ real circular window cutout!
  addBox(-6.16, -5.96, 7.00, 8.62, -6.30, 7.10, mats.wallAgedGrime, { uvMode: 'WALL', floorBaseY: 7.0, tileW: 3.2, tileH: 2.8, losBlock: true, colliderMask: FLOOR_MASK.ATTIC });
  addBox(5.96, 6.16, 7.00, 8.62, -6.30, 7.10, mats.wallAgedGrime, { uvMode: 'WALL', floorBaseY: 7.0, tileW: 3.2, tileH: 2.8, losBlock: true, colliderMask: FLOOR_MASK.ATTIC });
  const buildGableWall = (zFront, withWindowHole) => {
    const sh = new THREE.Shape();
    sh.moveTo(-6.12, 7.00);
    sh.lineTo(6.12, 7.00);
    sh.lineTo(6.12, 8.62);
    sh.lineTo(0.0, 9.94);
    sh.lineTo(-6.12, 8.62);
    sh.closePath();
    if (withWindowHole) {
      const hole = new THREE.Path();
      hole.absarc(0.0, 8.65, 0.43, 0, Math.PI * 2, true);
      sh.holes.push(hole);
    }
    const geo = ResourceRegistry.trackGeo(new THREE.ExtrudeGeometry(sh, { depth: 0.20, bevelEnabled: false, curveSegments: 16 }));
    applyWorldPlanarUVs(geo, { mode: 'WALL', ox: 0, oy: 0, oz: zFront, floorBaseY: 7.0, tileW: 3.2, tileH: 3.0 });
    const mesh = new THREE.Mesh(geo, mats.wallPeelingPlaster);
    mesh.position.z = zFront;
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
    raycastTargets.push(mesh);
    losBlockers.push(mesh);
  };
  buildGableWall(-6.36, true);
  buildGableWall(6.96, false);
  colliders.push(
    { id: 'W_ATTIC_N', floorMask: FLOOR_MASK.ATTIC, enabled: true, minX: -6.16, maxX: 6.16, minY: 7.0, maxY: 10.0, minZ: -6.38, maxZ: -6.16 },
    { id: 'W_ATTIC_S', floorMask: FLOOR_MASK.ATTIC, enabled: true, minX: -6.16, maxX: 6.16, minY: 7.0, maxY: 10.0, minZ: 6.96, maxZ: 7.18 }
  );
  const roofSlopeGeo = ResourceRegistry.trackGeo(new THREE.BoxGeometry(6.35, 0.14, 13.6));
  const roofW = new THREE.Mesh(roofSlopeGeo, mats.woodDark);
  roofW.position.set(-3.04, 9.24, 0.40); roofW.rotation.z = 0.22; roofW.castShadow = true; roofW.receiveShadow = true; scene.add(roofW);
  const roofE = new THREE.Mesh(roofSlopeGeo, mats.woodDark);
  roofE.position.set(3.04, 9.24, 0.40); roofE.rotation.z = -0.22; roofE.castShadow = true; roofE.receiveShadow = true; scene.add(roofE);
  addBox(-0.14, 0.14, 9.62, 9.88, -6.20, 7.00, mats.woodDark, { raycast: false });
  // Lowered structural tie-beams sitting cleanly below the pitched roof eaves (zero poke-through!)
  for (const bz of [-4.8, -2.6, -0.4, 1.8, 4.0, 6.0]) {
    addBox(-5.94, 5.94, 8.46, 8.58, bz - 0.08, bz + 0.08, mats.woodDark, { raycast: false });
  }
  const gableFrame = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.46, 0.05, 8, 18)), mats.woodDark);
  gableFrame.position.set(0.0, 8.65, -6.24); scene.add(gableFrame);
  const gableGlass = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CircleGeometry(0.43, 18)), mats.windowGlass);
  gableGlass.position.set(0.0, 8.65, -6.26); scene.add(gableGlass);

  // Attic Props + Gerador #2 (Gerador do Sótão)
  addBox(-5.10, -4.05, 7.00, 7.50, 0.35, 1.45, mats.woodDark, { colliderMask: FLOOR_MASK.ATTIC, raycast: false });
  addBox(1.05, 2.15, 7.00, 7.50, -5.58, -4.85, mats.woodDark, { colliderMask: FLOOR_MASK.ATTIC, raycast: false });
  addBox(4.30, 5.15, 7.00, 7.82, -1.25, -0.35, mats.woodDark, { colliderMask: FLOOR_MASK.ATTIC, raycast: false });
  addBox(-5.65, -4.65, 7.00, 7.68, 3.20, 4.15, mats.cardboard, { colliderMask: FLOOR_MASK.ATTIC });
  addBox(-5.50, -4.75, 7.68, 8.22, 3.30, 4.05, mats.cardboard);
  addBox(3.90, 5.55, 7.00, 7.75, 2.40, 3.65, mats.carTarp, { colliderMask: FLOOR_MASK.ATTIC });
  addBox(-3.60, -2.55, 7.00, 7.64, -5.85, -4.95, mats.cardboard, { colliderMask: FLOOR_MASK.ATTIC });
  addBox(-3.40, -2.65, 7.64, 8.15, -5.75, -5.05, mats.woodWorkbench);
  const breakerAtticMesh = addBox(-5.94, -5.76, 7.82, 8.48, -3.55, -2.85, mats.breakerAttic, { noBatch: true });
  breakerAtticMesh.userData.interactId = 'breaker_attic';
  addBox(-5.94, -5.66, 7.00, 7.85, -3.58, -2.82, mats.metalRust, { colliderMask: FLOOR_MASK.ATTIC });
  interactables.set('breaker_attic', { id: 'breaker_attic', type: 'breaker', ref: { id: 'breaker_attic', mesh: breakerAtticMesh, cooldown: 0 }, range: 2.45, enabled: true });
  // Kitchen ceiling water stain under upstairs bathroom
  const leakMesh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(3.8, 3.6)), mats.ceilWater);
  leakMesh.rotation.x = Math.PI / 2; leakMesh.position.set(5.60, 3.172, -4.20); scene.add(leakMesh);

  /* ==========================================================================
   * 2. EXTERIOR SHELL (CORE + LAUNDRY + GARAGE + BASEMENT FOUNDATION)
   * ========================================================================== */
  // West Exterior Wall (X = -9.00): Living Room uses Set 2 (Weathered Blue-Gray), Master uses Set 3 (Peeling Plaster)
  buildWallWithOpenings('X', -9.04, -7.50, 7.50, 0.00, 3.20, 0.16, mats.wallBlueWeathered, { mode: 'WALL', floorBaseY: 0, tileW: 3.4, tileH: 3.2 }, [
    { sMin: 4.05, sMax: 5.55, yMin: 0.92, yMax: 2.38, solidBelow: true }
  ], FLOOR_MASK.FLOOR_1);
  buildWallWithOpenings('X', -9.04, -7.50, 7.50, 3.20, 6.70, 0.16, mats.wallPeelingPlaster, { mode: 'WALL', floorBaseY: 3.50, tileW: 3.5, tileH: 3.2 }, [
    { sMin: 2.45, sMax: 3.95, yMin: 4.42, yMax: 5.88, solidBelow: true }
  ], FLOOR_MASK.FLOOR_2);

  // Core East Wall (X = +9.00): Kitchen/Dining uses Set 4 (Damp Stained) + Set 1 (Blue Plaster); Study uses Set 2; Bath uses Tile + Damp upper
  buildWallWithOpenings('X', 9.00, -7.50, 1.50, 0.00, 3.20, 0.18, mats.wallDampStained, { mode: 'WALL', floorBaseY: 0, tileW: 3.3, tileH: 3.2 }, [
    { sMin: -4.80, sMax: -3.60, yMin: 0.00, yMax: 2.35, solidBelow: false }
  ], FLOOR_MASK.FLOOR_1);
  buildWallWithOpenings('X', 9.00, 1.50, 7.50, 0.00, 3.20, 0.18, mats.wallBluePlaster, { mode: 'WALL', floorBaseY: 0, tileW: 3.4, tileH: 3.2 }, [
    { sMin: 4.00, sMax: 5.20, yMin: 0.00, yMax: 2.35, solidBelow: false }
  ], FLOOR_MASK.FLOOR_1);
  buildWallWithOpenings('X', 9.04, -1.00, 7.50, 3.20, 6.70, 0.16, mats.wallBlueWeathered, { mode: 'WALL', floorBaseY: 3.50, tileW: 3.4, tileH: 3.2 }, [
    { sMin: 2.45, sMax: 3.95, yMin: 4.42, yMax: 5.88, solidBelow: true }
  ], FLOOR_MASK.FLOOR_2);
  buildWallWithOpenings('X', 9.04, -7.50, -1.00, 3.20, 6.70, 0.16, mats.tileBath, { mode: 'WALL', floorBaseY: 3.50, tileW: 1.6, tileH: 1.6 }, [], FLOOR_MASK.FLOOR_2);

  // Core North Exterior Wall (Z = -7.50): Hall uses Set 5 (Aged Grime), Kitchen uses Set 4 (Damp Stained), F2 Hall uses Set 3 (Peeling)
  buildWallWithOpenings('Z', -7.54, -9.00, 2.60, 0.00, 3.20, 0.16, mats.wallAgedGrime, { mode: 'WALL', floorBaseY: 0, tileW: 3.6, tileH: 3.2 }, [], FLOOR_MASK.FLOOR_1);
  buildWallWithOpenings('Z', -7.54, 2.60, 9.00, 0.00, 3.20, 0.16, mats.wallDampStained, { mode: 'WALL', floorBaseY: 0, tileW: 3.3, tileH: 3.2 }, [
    { sMin: 5.05, sMax: 6.55, yMin: 1.02, yMax: 2.38, solidBelow: true }
  ], FLOOR_MASK.FLOOR_1);
  buildWallWithOpenings('Z', -7.54, -9.00, 2.60, 3.20, 6.70, 0.16, mats.wallPeelingPlaster, { mode: 'WALL', floorBaseY: 3.50, tileW: 3.5, tileH: 3.2 }, [], FLOOR_MASK.FLOOR_2);
  buildWallWithOpenings('Z', -7.54, 2.60, 9.00, 3.20, 6.70, 0.16, mats.tileBath, { mode: 'WALL', floorBaseY: 3.50, tileW: 1.6, tileH: 1.6 }, [
    { sMin: 4.82, sMax: 5.98, yMin: 4.62, yMax: 5.78, solidBelow: true }
  ], FLOOR_MASK.FLOOR_2);

  // Core South Exterior Wall (Z = +7.50): Living Set 2, Foyer/Dining Set 1, Master Set 3, F2 Hall Set 5, Study Set 2
  buildWallWithOpenings('Z', 7.54, -9.00, -2.60, 0.00, 3.20, 0.16, mats.wallBlueWeathered, { mode: 'WALL', floorBaseY: 0, tileW: 3.4, tileH: 3.2 }, [
    { sMin: -5.95, sMax: -4.45, yMin: 0.92, yMax: 2.38, solidBelow: true }
  ], FLOOR_MASK.FLOOR_1);
  buildWallWithOpenings('Z', 7.54, -2.60, 9.00, 0.00, 3.20, 0.16, mats.wallBluePlaster, { mode: 'WALL', floorBaseY: 0, tileW: 3.5, tileH: 3.2 }, [
    { sMin: -0.625, sMax: 0.625, yMin: 0.00, yMax: 2.38, solidBelow: false },
    { sMin: 5.05, sMax: 6.55, yMin: 0.92, yMax: 2.38, solidBelow: true }
  ], FLOOR_MASK.FLOOR_1);
  buildWallWithOpenings('Z', 7.54, -9.00, -2.60, 3.20, 6.70, 0.16, mats.wallPeelingPlaster, { mode: 'WALL', floorBaseY: 3.50, tileW: 3.5, tileH: 3.2 }, [], FLOOR_MASK.FLOOR_2);
  buildWallWithOpenings('Z', 7.54, -2.60, 2.60, 3.20, 6.70, 0.16, mats.wallAgedGrime, { mode: 'WALL', floorBaseY: 3.50, tileW: 3.6, tileH: 3.2 }, [], FLOOR_MASK.FLOOR_2);
  buildWallWithOpenings('Z', 7.54, 2.60, 9.00, 3.20, 6.70, 0.16, mats.wallBlueWeathered, { mode: 'WALL', floorBaseY: 3.50, tileW: 3.4, tileH: 3.2 }, [], FLOOR_MASK.FLOOR_2);

  // LAUNDRY ANNEX WALLS: Set 4 Damp Stained Plaster above lower utility tile splashback!
  buildWallWithOpenings('Z', -7.54, 9.00, 13.80, 0.00, 3.20, 0.16, mats.wallDampStained, { mode: 'WALL', floorBaseY: 0, tileW: 3.2, tileH: 3.2 }, [
    { sMin: 10.75, sMax: 12.05, yMin: 1.07, yMax: 2.33, solidBelow: true }
  ], FLOOR_MASK.FLOOR_1);
  addBox(13.74, 13.92, 0.00, 3.20, -7.50, -1.50, mats.wallDampStained, { uvMode: 'WALL', floorBaseY: 0, tileW: 3.2, tileH: 3.2, losBlock: true, colliderMask: FLOOR_MASK.FLOOR_1 });
  // Laundry / Garage Partition Wall at Z = -1.50 (tileH=3.4 matches wall height -> zero ceiling tidemark wrap!)
  buildWallWithOpenings('Z', -1.50, 9.00, 16.60, 0.00, 3.40, 0.18, mats.wallGarage, { mode: 'WALL', floorBaseY: 0, tileW: 2.6, tileH: 3.4 }, [
    { sMin: 10.65, sMax: 11.85, yMin: 0.00, yMax: 2.35, solidBelow: false }
  ], FLOOR_MASK.FLOOR_1);

  // GARAGE EXTERIOR WALLS (X[+9.00,+16.60], Z[-1.50,+7.50], Y[0..3.40])
  buildWallWithOpenings('X', 16.64, -1.50, 7.50, 0.00, 3.40, 0.18, mats.wallGarage, { mode: 'WALL', floorBaseY: 0, tileW: 2.6, tileH: 3.4 }, [
    { sMin: 4.10, sMax: 5.50, yMin: 1.22, yMax: 2.38, solidBelow: true }
  ], FLOOR_MASK.FLOOR_1);
  // Garage South Wall with Overhead Roll-Up Gate Recess X[10.50..15.10], Y[0..2.55]
  buildWallWithOpenings('Z', 7.54, 9.00, 16.60, 0.00, 3.40, 0.18, mats.wallGarage, { mode: 'WALL', floorBaseY: 0, tileW: 2.6, tileH: 3.4 }, [
    { sMin: 10.50, sMax: 15.10, yMin: 0.00, yMax: 2.55, solidBelow: false }
  ], FLOOR_MASK.FLOOR_1);

  // BASEMENT FOUNDATION WALLS (tileH=3.15 matches 3.05m wall height -> mold stays cleanly at floor!)
  addBox(-9.18, -8.98, -3.20, -0.15, -7.60, 3.10, mats.wallBasement, { uvMode: 'WALL', floorBaseY: -3.20, tileW: 2.6, tileH: 3.15, losBlock: true, colliderMask: FLOOR_MASK.BASEMENT });
  addBox(2.58, 2.78, -3.20, -0.15, -7.60, 3.10, mats.wallBasement, { uvMode: 'WALL', floorBaseY: -3.20, tileW: 2.6, tileH: 3.15, losBlock: true, colliderMask: FLOOR_MASK.BASEMENT });
  addBox(-9.10, 2.70, -3.20, -0.15, -7.68, -7.48, mats.wallBasement, { uvMode: 'WALL', floorBaseY: -3.20, tileW: 2.6, tileH: 3.15, losBlock: true, colliderMask: FLOOR_MASK.BASEMENT });
  addBox(-9.10, 2.70, -3.20, -0.15, 2.98, 3.18, mats.wallBasement, { uvMode: 'WALL', floorBaseY: -3.20, tileW: 2.6, tileH: 3.15, losBlock: true, colliderMask: FLOOR_MASK.BASEMENT });
  // Basement Hideout Iron Boiler Locker Walls (exact flush jambs Z[-1.98] and Z[-0.82] -> zero side gaps!)
  addBox(1.40, 2.60, -3.20, -0.20, -2.14, -1.98, mats.metalRust, { uvMode: 'WALL', floorBaseY: -3.20, tileW: 1.6, tileH: 1.6, losBlock: true, colliderMask: FLOOR_MASK.BASEMENT });
  addBox(1.40, 2.60, -3.20, -0.20, -0.82, -0.66, mats.metalRust, { uvMode: 'WALL', floorBaseY: -3.20, tileW: 1.6, tileH: 1.6, losBlock: true, colliderMask: FLOOR_MASK.BASEMENT });
  addBox(1.36, 1.48, -1.00, -0.20, -2.14, -0.66, mats.metalRust, { uvMode: 'WALL', floorBaseY: -3.20, tileW: 1.6, tileH: 1.6, losBlock: true });

  // Safety Envelope Colliders (zero out-of-bounds tunneling across all 3 levels!)
  colliders.push(
    { id: 'W_EXT_F1_W', floorMask: FLOOR_MASK.FLOOR_1, enabled: true, minX: -9.20, maxX: -9.00, minY: 0, maxY: 3.3, minZ: -7.70, maxZ: 7.70 },
    { id: 'W_EXT_F1_N', floorMask: FLOOR_MASK.FLOOR_1, enabled: true, minX: -9.20, maxX: 14.00, minY: 0, maxY: 3.3, minZ: -7.70, maxZ: -7.50 },
    { id: 'W_EXT_F1_SL', floorMask: FLOOR_MASK.FLOOR_1, enabled: true, minX: -9.20, maxX: -0.625, minY: 0, maxY: 3.3, minZ: 7.50, maxZ: 7.70 },
    { id: 'W_EXT_F1_SR', floorMask: FLOOR_MASK.FLOOR_1, enabled: true, minX: 0.625, maxX: 16.80, minY: 0, maxY: 3.4, minZ: 7.50, maxZ: 7.70 },
    { id: 'W_EXT_F2_W', floorMask: FLOOR_MASK.FLOOR_2, enabled: true, minX: -9.20, maxX: -9.00, minY: 3.5, maxY: 6.7, minZ: -7.70, maxZ: 7.70 },
    { id: 'W_EXT_F2_E', floorMask: FLOOR_MASK.FLOOR_2, enabled: true, minX: 9.00, maxX: 9.20, minY: 3.5, maxY: 6.7, minZ: -7.70, maxZ: 7.70 },
    { id: 'W_EXT_F2_N', floorMask: FLOOR_MASK.FLOOR_2, enabled: true, minX: -9.20, maxX: 9.20, minY: 3.5, maxY: 6.7, minZ: -7.70, maxZ: -7.50 },
    { id: 'W_EXT_F2_S', floorMask: FLOOR_MASK.FLOOR_2, enabled: true, minX: -9.20, maxX: 9.20, minY: 3.5, maxY: 6.7, minZ: 7.50, maxZ: 7.70 }
  );

  /* ==========================================================================
   * 3. FLOOR 1 INTERIOR WALLS, MAIN STAIRCASE & STEEP CELLAR STAIRCASE
   * ========================================================================== */
  // West Hall Partition X = -2.60: Back Hall uses Set 5 (Aged Grime), Foyer/Living uses Set 2 (Weathered Blue)
  buildWallWithOpenings('X', -2.60, -7.50, 2.50, 0.00, 3.20, 0.18, mats.wallAgedGrime, { mode: 'WALL', floorBaseY: 0, tileW: 3.6, tileH: 3.2 }, [
    { sMin: -6.80, sMax: -5.60, yMin: 0.00, yMax: 2.32, solidBelow: false }
  ], FLOOR_MASK.FLOOR_1);
  buildWallWithOpenings('X', -2.60, 2.50, 7.50, 0.00, 3.20, 0.18, mats.wallBlueWeathered, { mode: 'WALL', floorBaseY: 0, tileW: 3.4, tileH: 3.2 }, [
    { sMin: 3.58, sMax: 4.82, yMin: 0.00, yMax: 2.35, solidBelow: false }
  ], FLOOR_MASK.FLOOR_1);
  // Foyer / BackHall Archway at Z = +2.50 (Set 1 Blue Plaster)
  buildWallWithOpenings('Z', 2.50, -2.60, 2.60, 0.00, 3.20, 0.18, mats.wallBluePlaster, { mode: 'WALL', floorBaseY: 0, tileW: 3.5, tileH: 3.2 }, [
    { sMin: -0.85, sMax: 0.85, yMin: 0.00, yMax: 2.55, solidBelow: false }
  ], FLOOR_MASK.FLOOR_1);
  // East Hall Partition X = +2.60: Back Hall/Kitchen uses Set 5 (Aged Grime), Foyer/Dining uses Set 1 (Blue Plaster)
  buildWallWithOpenings('X', 2.60, -7.50, 2.50, 0.00, 3.20, 0.18, mats.wallAgedGrime, { mode: 'WALL', floorBaseY: 0, tileW: 3.6, tileH: 3.2 }, [
    { sMin: -1.85, sMax: -0.55, yMin: 0.00, yMax: 2.35, solidBelow: false }
  ], FLOOR_MASK.FLOOR_1);
  buildWallWithOpenings('X', 2.60, 2.50, 7.50, 0.00, 3.20, 0.18, mats.wallBluePlaster, { mode: 'WALL', floorBaseY: 0, tileW: 3.4, tileH: 3.2 }, [
    { sMin: 3.98, sMax: 5.22, yMin: 0.00, yMax: 2.35, solidBelow: false }
  ], FLOOR_MASK.FLOOR_1);
  // Living Room / Cellar Stairwell South Divider (Set 2 Weathered Blue)
  addBox(-9.00, -2.60, 0.00, 3.20, -1.59, -1.41, mats.wallBlueWeathered, { uvMode: 'WALL', floorBaseY: 0, tileW: 3.4, tileH: 3.2, losBlock: true, colliderMask: FLOOR_MASK.FLOOR_1 });
  // Cellar Stairwell West Wall on F1 (X = -5.04, Z[-7.50,-1.50], sealing unused F1 NW pocket)
  addBox(-5.14, -4.96, 0.00, 3.20, -7.50, -1.50, mats.wallBasement, { uvMode: 'WALL', floorBaseY: 0, tileW: 2.6, tileH: 3.25, losBlock: true, colliderMask: FLOOR_MASK.FLOOR_1 | FLOOR_MASK.CELLAR_STAIR });
  // Exterior eaves perimeter fascia (4 rim strips outside walls so Attic oak floor & stairwell cutout stay completely open!)
  addBox(-9.18, -9.00, 6.72, 7.00, -7.68, 7.68, mats.extSiding, { uvMode: 'EXTERIOR', tileW: 2.4, tileH: 2.4, raycast: false });
  addBox(9.00, 9.18, 6.72, 7.00, -7.68, 7.68, mats.extSiding, { uvMode: 'EXTERIOR', tileW: 2.4, tileH: 2.4, raycast: false });
  addBox(-9.00, 9.00, 6.72, 7.00, -7.68, -7.50, mats.extSiding, { uvMode: 'EXTERIOR', tileW: 2.4, tileH: 2.4, raycast: false });
  addBox(-9.00, 9.00, 6.72, 7.00, 7.50, 7.68, mats.extSiding, { uvMode: 'EXTERIOR', tileW: 2.4, tileH: 2.4, raycast: false });

  // MAIN FLOOR 1 <-> FLOOR 2 WOODEN STAIRCASE (14 STEPS, X[-2.60,-0.10], Z[+1.00..-4.80])
  const st = WORLD_MANIFEST.stairwell;
  const treadD = st.run / st.steps, riserH = st.rise / st.steps;
  // Under-stair enclosure STOPS cleanly at Z=-4.80 so Rear Hall Z[-7.50,-4.80] is 2.70m wide open to Cellar Door!
  for (let i = 0; i < st.steps; i++) {
    const zStart = st.zBot - i * treadD;
    const zEnd = zStart - treadD;
    const yTop = (i + 1) * riserH;
    addBox(st.minX + 0.09, st.maxX - 0.04, Math.max(0, yTop - riserH - 0.08), yTop, zEnd, zStart, mats.floorOak, {
      uvMode: 'WALL', floorBaseY: 0, tileW: 1.6, tileH: 1.6, losBlock: true
    });
    addBox(-0.12, -0.02, 0.00, Math.min(3.20, yTop), zEnd, zStart, mats.wallFoyer, { uvMode: 'WALL', floorBaseY: 0, losBlock: true });
  }
  addBox(st.minX + 0.09, -0.02, 0.00, 3.20, -4.86, -4.74, mats.wallFoyer, { uvMode: 'WALL', floorBaseY: 0, losBlock: true, colliderMask: FLOOR_MASK.FLOOR_1 });
  colliders.push(
    { id: 'W_F1_UNDERSTAIR_E', floorMask: FLOOR_MASK.FLOOR_1, enabled: true, minX: -0.14, maxX: 0.00, minY: 0.0, maxY: 3.2, minZ: -4.85, maxZ: 0.98 },
    { id: 'W_F1_UNDERSTAIR_S', floorMask: FLOOR_MASK.FLOOR_1, enabled: true, minX: -2.60, maxX: -0.08, minY: 0.0, maxY: 2.8, minZ: -4.85, maxZ: 0.05 }
  );
  // Sculpted Turned Baluster Geometry & Spherical Newel Caps (Agent 3: eliminating boxy posts!)
  const balPts = [
    new THREE.Vector2(0.032, 0.0), new THREE.Vector2(0.028, 0.14), new THREE.Vector2(0.017, 0.30),
    new THREE.Vector2(0.030, 0.48), new THREE.Vector2(0.016, 0.68), new THREE.Vector2(0.026, 0.86), new THREE.Vector2(0.030, 0.94)
  ];
  const turnedBalGeo = ResourceRegistry.trackGeo(new THREE.LatheGeometry(balPts, 10));
  const finialGeo = ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.068, 12, 10));
  const newelShaftGeo = ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.052, 0.062, 1.06, 10));

  // Staircase cylindrical handrail + turned balusters + sculpted newel posts
  const railLen = Math.hypot(st.run, st.rise);
  const railPitch = Math.atan2(st.rise, st.run);
  const railMesh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.042, 0.042, railLen, 10)), mats.woodDark);
  railMesh.position.set(-0.14, st.rise * 0.5 + 0.94, (st.zBot + st.zTop) * 0.5);
  railMesh.rotation.x = Math.PI * 0.5 + railPitch;
  scene.add(railMesh);
  for (let p = 0; p <= 8; p++) {
    const f = p / 8;
    const pz = lerp(st.zBot, st.zTop, f), py = f * st.rise;
    const b = new THREE.Mesh(turnedBalGeo, mats.woodDark);
    b.position.set(-0.14, py, pz); scene.add(b);
  }
  for (const [nx, ny, nz] of [[-0.14, 0.0, 1.02], [-0.05, 3.50, 1.23], [-2.52, 3.50, 1.23], [-0.05, 3.50, -4.78]]) {
    const np = new THREE.Mesh(newelShaftGeo, mats.woodDark); np.position.set(nx, ny + 0.53, nz);
    const nf = new THREE.Mesh(finialGeo, mats.woodWarm); nf.position.set(nx, ny + 1.12, nz);
    scene.add(np, nf);
  }
  colliders.push(
    { id: 'W_STAIR_W', floorMask: FLOOR_MASK.STAIR, enabled: true, minX: -2.78, maxX: -2.51, minY: 0, maxY: 6.7, minZ: -4.90, maxZ: 1.25 },
    { id: 'W_STAIR_E', floorMask: FLOOR_MASK.STAIR, enabled: true, minX: -0.12, maxX: 0.08, minY: 0, maxY: 6.7, minZ: -4.90, maxZ: 1.25 }
  );
  // Floor 2 Rounded Guardrails + Turned Balusters
  const f2RailE = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 6.10, 10)), mats.woodDark);
  f2RailE.rotation.x = Math.PI / 2; f2RailE.position.set(-0.05, 4.48, -1.77); scene.add(f2RailE);
  const f2RailS = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 2.55, 10)), mats.woodDark);
  f2RailS.rotation.z = Math.PI / 2; f2RailS.position.set(-1.30, 4.48, 1.23); scene.add(f2RailS);
  for (let z = -4.55; z <= 1.05; z += 0.42) {
    const b = new THREE.Mesh(turnedBalGeo, mats.woodDark); b.position.set(-0.05, 3.50, z); scene.add(b);
  }
  for (let x = -2.35; x <= -0.25; x += 0.42) {
    const b = new THREE.Mesh(turnedBalGeo, mats.woodDark); b.position.set(x, 3.50, 1.23); scene.add(b);
  }

  // Curved Arched Foyer-to-BackHall Portal (pilasters + curved torus arch + keystone!)
  const pilGeo = ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.085, 0.095, 2.15, 12));
  for (const sx of [-0.88, 0.88]) {
    const pil = new THREE.Mesh(pilGeo, mats.woodDark); pil.position.set(sx, 1.08, 2.50); scene.add(pil);
    const cap = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.12, 0.09, 0.12, 12)), mats.woodWarm);
    cap.position.set(sx, 2.16, 2.50); scene.add(cap);
  }
  const archTorus = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.88, 0.075, 10, 20, Math.PI)), mats.woodDark);
  archTorus.position.set(0.0, 2.16, 2.50); scene.add(archTorus);

  // Exposed Timber Ceiling Beams (Living Room & Dining Room) + Vintage Patterned Rugs
  for (const bz of [0.80, 3.20, 5.60]) {
    addBox(-8.96, -2.64, 2.98, 3.18, bz - 0.11, bz + 0.11, mats.woodDark, { raycast: false });
  }
  for (const bz of [2.60, 5.40]) {
    addBox(2.64, 8.96, 2.98, 3.18, bz - 0.11, bz + 0.11, mats.woodDark, { raycast: false });
  }
  const addRug = (x, y, z, w, d, mat) => {
    const rm = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(w, d)), mat);
    rm.rotation.x = -Math.PI / 2; rm.position.set(x, y + 0.006, z); rm.receiveShadow = true; scene.add(rm);
  };
  addRug(0.00, 0.00, 4.90, 2.30, 3.60, mats.rugCrimson);
  addRug(-6.20, 0.00, 2.80, 3.60, 4.40, mats.rugCrimson);
  addRug(5.95, 0.00, 4.10, 3.60, 3.40, mats.rugSlate);
  addRug(0.00, 3.50, 4.20, 1.80, 4.60, mats.rugCrimson);
  addRug(-5.60, 3.50, 3.20, 3.20, 2.80, mats.rugSlate);
  addRug(5.40, 3.50, 2.80, 3.00, 2.60, mats.rugSlate);
  colliders.push(
    { id: 'W_F2_RAIL_E', floorMask: FLOOR_MASK.FLOOR_2, enabled: true, minX: -0.12, maxX: 0.04, minY: 3.5, maxY: 5.5, minZ: -4.82, maxZ: 1.30 },
    { id: 'W_F2_RAIL_S', floorMask: FLOOR_MASK.FLOOR_2, enabled: true, minX: -2.65, maxX: 0.04, minY: 3.5, maxY: 5.5, minZ: 1.14, maxZ: 1.30 }
  );

  // STEEP CELLAR STAIRCASE (15 CONCRETE/TIMBER STEPS, X[-5.00,-2.80], Z[-5.70 -> -1.60], Y[0.00 -> -3.20])
  const cst = WORLD_MANIFEST.cellarStair;
  const cTreadD = cst.run / cst.steps, cRiserH = cst.rise / cst.steps;
  for (let i = 0; i < cst.steps; i++) {
    const zStart = cst.zTop + i * cTreadD;
    const zEnd = zStart + cTreadD;
    const yTop = -(i + 1) * cRiserH;
    addBox(cst.minX + 0.04, cst.maxX - 0.04, yTop - 0.14, yTop, zStart, zEnd, mats.floorConcrete, {
      uvMode: 'FLOOR', tileW: 1.8, tileH: 1.8, losBlock: true
    });
  }
  // Steep iron pipe handrail along West cellar stair edge (X = -4.88)
  const cRailLen = Math.hypot(cst.run, cst.rise);
  const cRailPitch = Math.atan2(cst.rise, cst.run);
  const cRail = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.026, 0.026, cRailLen, 8)), mats.metalRust);
  cRail.position.set(-4.86, -cst.rise * 0.5 + 0.92, (cst.zTop + cst.zBot) * 0.5);
  cRail.rotation.x = Math.PI * 0.5 + cRailPitch;
  scene.add(cRail);
  // Stepped masonry under-stair enclosure strictly BENEATH each cellar step (100% open shaft above treads!)
  addBox(-5.00, -2.80, -3.20, -0.20, -7.50, -5.70, mats.wallBasement, { uvMode: 'WALL', floorBaseY: -3.20, tileW: 2.6, tileH: 3.15, losBlock: true, colliderMask: FLOOR_MASK.BASEMENT });
  for (let i = 0; i < cst.steps - 1; i++) {
    const zStart = cst.zTop + i * cTreadD;
    const zEnd = zStart + cTreadD;
    const ySoffit = -(i + 1) * cRiserH - 0.14;
    if (ySoffit > -3.14) {
      addBox(cst.minX + 0.02, cst.maxX - 0.02, -3.20, ySoffit, zStart, zEnd, mats.wallBasement, {
        uvMode: 'WALL', floorBaseY: -3.20, tileW: 2.6, tileH: 3.15, losBlock: true
      });
    }
  }
  // Basement under-stair collider + low side entry curbs (prevents corner snap when entering cellar stairs from side!)
  colliders.push(
    { id: 'W_BASE_UNDERSTAIR', floorMask: FLOOR_MASK.BASEMENT, enabled: true, minX: -5.02, maxX: -2.78, minY: -3.20, maxY: -0.20, minZ: -7.50, maxZ: -2.15 },
    { id: 'W_BASE_CURB_W', floorMask: FLOOR_MASK.BASEMENT, enabled: true, minX: -5.18, maxX: -4.96, minY: -3.20, maxY: -1.60, minZ: -2.18, maxZ: -1.54 },
    { id: 'W_BASE_CURB_E', floorMask: FLOOR_MASK.BASEMENT, enabled: true, minX: -2.82, maxX: -2.60, minY: -3.20, maxY: -1.60, minZ: -2.18, maxZ: -1.54 },
    { id: 'W_CSTAIR_W', floorMask: FLOOR_MASK.CELLAR_STAIR, enabled: true, minX: -5.20, maxX: -4.96, minY: -3.3, maxY: 3.2, minZ: -5.85, maxZ: -1.50 },
    { id: 'W_CSTAIR_E', floorMask: FLOOR_MASK.CELLAR_STAIR, enabled: true, minX: -2.82, maxX: -2.56, minY: -3.3, maxY: 3.2, minZ: -5.85, maxZ: -1.50 }
  );

  /* ==========================================================================
   * 4. FLOOR 2 INTERIOR WALLS & CLOSETS (EXPANDED 18m x 15m)
   * ========================================================================== */
  buildWallWithOpenings('X', -2.60, -7.50, 7.50, 3.50, 6.70, 0.18, mats.wallFoyer, { mode: 'WALL', floorBaseY: 3.50 }, [
    { sMin: 1.98, sMax: 3.22, yMin: 3.50, yMax: 5.85, solidBelow: false }
  ], FLOOR_MASK.FLOOR_2);
  addBox(-9.00, -2.60, 3.50, 6.70, -1.09, -0.91, mats.wallMaster, { uvMode: 'WALL', floorBaseY: 3.50, losBlock: true, colliderMask: FLOOR_MASK.FLOOR_2 });
  buildWallWithOpenings('X', 2.60, -7.50, 7.50, 3.50, 6.70, 0.18, mats.wallFoyer, { mode: 'WALL', floorBaseY: 3.50 }, [
    { sMin: -4.00, sMax: -2.80, yMin: 3.50, yMax: 5.85, solidBelow: false },
    { sMin: 1.98, sMax: 3.22, yMin: 3.50, yMax: 5.85, solidBelow: false }
  ], FLOOR_MASK.FLOOR_2);
  addBox(2.60, 9.00, 3.50, 6.70, -1.09, -0.91, mats.wallStudy, { uvMode: 'WALL', floorBaseY: 3.50, losBlock: true, colliderMask: FLOOR_MASK.FLOOR_2 });
  // Master Closet (X[-9.00,-7.20], Z[+5.50,+7.50])
  addBox(-9.00, -7.28, 3.50, 6.70, 5.42, 5.58, mats.wallMaster, { uvMode: 'WALL', floorBaseY: 3.50, losBlock: true, colliderMask: FLOOR_MASK.FLOOR_2 });
  buildWallWithOpenings('X', -7.20, 5.42, 7.50, 3.50, 6.70, 0.16, mats.wallMaster, { mode: 'WALL', floorBaseY: 3.50 }, [
    { sMin: 5.80, sMax: 7.00, yMin: 3.50, yMax: 5.75, solidBelow: false }
  ], FLOOR_MASK.FLOOR_2);
  // Study Wardrobe (X[+7.30,+9.00], Z[+5.50,+7.50])
  addBox(7.38, 9.00, 3.50, 6.70, 5.42, 5.58, mats.wallStudy, { uvMode: 'WALL', floorBaseY: 3.50, losBlock: true, colliderMask: FLOOR_MASK.FLOOR_2 });
  buildWallWithOpenings('X', 7.30, 5.42, 7.50, 3.50, 6.70, 0.16, mats.wallStudy, { mode: 'WALL', floorBaseY: 3.50 }, [
    { sMin: 5.80, sMax: 7.00, yMin: 3.50, yMax: 5.75, solidBelow: false }
  ], FLOOR_MASK.FLOOR_2);

  // Ambient-occlusion baseboard grime strips across Ground, Annexes, Basement & Floor 2
  const addGrime = (x, y, z, w, rotY) => {
    const m = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(w, 0.40)), mats.decalGrime);
    m.position.set(x, y + 0.20, z); m.rotation.y = rotY; scene.add(m);
  };
  addGrime(-2.50, 0, 6.0, 2.5, Math.PI / 2); addGrime(2.50, 0, 6.2, 2.2, -Math.PI / 2);
  addGrime(-5.8, 0, -1.40, 6.0, 0); addGrime(5.8, 0, -7.42, 6.0, 0);
  addGrime(11.4, 0, -7.42, 4.4, 0); addGrime(16.50, 0, 2.0, 6.5, -Math.PI / 2);
  addGrime(-3.2, -3.20, 2.94, 11.0, Math.PI); addGrime(-8.92, -3.20, -2.2, 9.5, Math.PI / 2);
  addGrime(0, 3.5, -7.42, 5.0, 0); addGrime(-2.50, 3.5, 5.2, 3.5, Math.PI / 2);

  // Squad C (Texture Agent 5): Vintage 1970s light switches & wall outlets grounding wall geometry
  const plateGeo = ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.08, 0.12, 0.015));
  const addWallPlate = (x, y, z, rotY) => {
    const p = new THREE.Mesh(plateGeo, mats.paper);
    p.position.set(x, y, z); p.rotation.y = rotY; scene.add(p);
  };
  addWallPlate(-2.50, 1.28, 5.10, Math.PI / 2); addWallPlate(2.50, 1.28, 3.70, -Math.PI / 2);
  addWallPlate(8.90, 0.42, -5.40, -Math.PI / 2); addWallPlate(9.10, 1.28, -3.40, Math.PI / 2);
  addWallPlate(9.10, 1.28, 3.75, Math.PI / 2); addWallPlate(-2.50, 4.78, 3.45, Math.PI / 2);
  addWallPlate(2.50, 4.78, 3.45, -Math.PI / 2); addWallPlate(2.70, 4.78, -2.55, Math.PI / 2);

  /* ==========================================================================
   * 5. ALL 14 HINGED DOORS (WITH SPRING-DAMPED SWING + RATTLE STATE)
   * ========================================================================== */
  for (const d of WORLD_MANIFEST.doors) {
    // Agent 3: 3-piece molded doorway casing/trim framing every door opening
    const trimMat = (d.isCellar || d.mat === 'rust') ? mats.metalRust : mats.woodDark;
    const alongXFrame = Math.abs(d.baseDir[0]) > 0.5;
    const fW = d.width + 0.16, fH = d.height + 0.08;
    const frameGrp = new THREE.Group();
    frameGrp.position.set(d.center[0], d.center[1], d.center[2]);
    if (!alongXFrame) frameGrp.rotation.y = Math.PI / 2;
    const jambGeo = ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.08, fH, 0.24));
    const lintelGeo = ResourceRegistry.trackGeo(new THREE.BoxGeometry(fW + 0.12, 0.10, 0.26));
    const jL = new THREE.Mesh(jambGeo, trimMat); jL.position.set(-d.width * 0.5 - 0.04, fH * 0.5, 0);
    const jR = new THREE.Mesh(jambGeo, trimMat); jR.position.set(d.width * 0.5 + 0.04, fH * 0.5, 0);
    const lin = new THREE.Mesh(lintelGeo, trimMat); lin.position.set(0, d.height + 0.05, 0);
    frameGrp.add(jL, jR, lin);
    scene.add(frameGrp);

    const pivot = new THREE.Group();
    pivot.position.set(d.hinge[0], d.hinge[1], d.hinge[2]);
    scene.add(pivot);

    const thick = d.isCellar ? 0.08 : 0.06;
    const alongX = Math.abs(d.baseDir[0]) > 0.5;
    const leafGeo = ResourceRegistry.trackGeo(alongX
      ? new THREE.BoxGeometry(d.width, d.height, thick)
      : new THREE.BoxGeometry(thick, d.height, d.width));
    const leafMat = d.mat === 'slat' ? mats.doorSlat : (d.mat === 'cellar' ? mats.doorCellar : (d.mat === 'rust' ? mats.metalRust : mats.doorMahogany));
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    leaf.position.set(d.baseDir[0] * d.width * 0.5, d.height * 0.5, d.baseDir[1] * d.width * 0.5);
    leaf.castShadow = true; leaf.receiveShadow = true;
    leaf.userData.interactId = d.id;
    pivot.add(leaf);
    raycastTargets.push(leaf);
    losBlockers.push(leaf);

    const knobGeo = ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.036, 10, 8));
    const kDist = d.width - 0.14;
    const knobMat = (d.isCellar || d.mat === 'rust') ? mats.metalRust : mats.brass;
    for (const side of [-1, 1]) {
      const knob = new THREE.Mesh(knobGeo, knobMat);
      if (alongX) knob.position.set(d.baseDir[0] * kDist, 1.02, side * (thick * 0.5 + 0.028));
      else knob.position.set(side * (thick * 0.5 + 0.028), 1.02, d.baseDir[1] * kDist);
      knob.userData.interactId = d.id;
      pivot.add(knob);
    }

    // Iron bolt bar on Heavy Cellar Door
    let cellarBoltMesh = null;
    if (d.startsBolted) {
      cellarBoltMesh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.05, 0.06, 0.28)), mats.metalRust);
      cellarBoltMesh.position.set(0.06, 1.32, d.width * 0.78);
      cellarBoltMesh.userData.interactId = d.id;
      pivot.add(cellarBoltMesh);
    }

    if (d.isExit) {
      const boltMat = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({
        color: 0x8a2822, emissive: 0x4a0e0a, emissiveIntensity: 0.6, roughness: 0.4, metalness: 0.75
      }));
      const bolt = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.26, 0.065, 0.048)), boltMat);
      bolt.position.set(d.width * 0.74, 1.24, -0.05);
      bolt.userData.interactId = d.id;
      pivot.add(bolt);
      exitBoltMeshes.push({ mesh: bolt, mat: boltMat, slot: 'master' });
      const plankSpecs = [
        { y: 1.72, rz: 0.09 },
        { y: 1.04, rz: -0.05 },
        { y: 0.56, rz: 0.08 }
      ];
      for (let k = 0; k < 3; k++) {
        const pGrp = new THREE.Group();
        pGrp.position.set(d.width * 0.50, plankSpecs[k].y, -0.065);
        pGrp.rotation.z = plankSpecs[k].rz;
        const plank = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(d.width + 0.14, 0.14, 0.036)), mats.woodWorkbench);
        plank.userData.interactId = d.id;
        pGrp.add(plank);
        for (const nx of [-0.52, -0.44, 0.44, 0.52]) {
          const nail = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.025, 6)), mats.metalRust);
          nail.rotation.x = Math.PI / 2; nail.position.set(nx, (nx < 0 ? 0.02 : -0.02), -0.02);
          nail.userData.interactId = d.id; pGrp.add(nail);
        }
        pGrp.visible = false;
        pivot.add(pGrp);
        raycastTargets.push(plank);
        exitPlankMeshes.push(pGrp);
      }
    }

    const doorObj = {
      ...d, pivot, leaf, cellarBoltMesh,
      bolted: !!d.startsBolted,
      angle: 0, targetAngle: 0, openRatio: 0, isOpen: false,
      angularVel: 0, rattleTimer: 0, pinchBlockedThisFrame: false, ignoreCollision: false,
      latchedUntil: 0, cooldown: 0
    };
    doorsMap.set(d.id, doorObj);
    doorsList.push(doorObj);
    interactables.set(d.id, {
      id: d.id, type: d.isExit ? 'exit_door' : (d.isCloset ? 'closet' : 'door'),
      ref: doorObj, range: 2.35, enabled: true
    });
  }

  /* ==========================================================================
   * 6. ALL 9 SLIDING SASH WINDOWS + ANIMATED WINDOW CURTAINS
   * ========================================================================== */
  for (const w of WORLD_MANIFEST.windows) {
    const grp = new THREE.Group();
    grp.position.set(w.x, w.y, w.z);
    if (w.wall === 'W') grp.rotation.y = Math.PI / 2;
    else if (w.wall === 'E') grp.rotation.y = -Math.PI / 2;
    else if (w.wall === 'S') grp.rotation.y = Math.PI;
    scene.add(grp);

    const sill = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(w.w + 0.14, 0.07, 0.24)), mats.woodDark);
    sill.position.set(0, -w.h * 0.5, 0); grp.add(sill);
    const head = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(w.w + 0.14, 0.07, 0.22)), mats.woodDark);
    head.position.set(0, w.h * 0.5, 0); grp.add(head);
    for (const sx of [-1, 1]) {
      const jamb = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.06, w.h, 0.20)), mats.woodDark);
      jamb.position.set(sx * (w.w * 0.5), 0, 0); grp.add(jamb);
    }
    const upperGlass = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(w.w - 0.08, w.h * 0.48)), mats.windowGlass);
    upperGlass.position.set(0, w.h * 0.24, -0.02); upperGlass.userData.interactId = w.id; grp.add(upperGlass);
    const sash = new THREE.Group();
    sash.position.set(0, -w.h * 0.24, 0.02);
    const sashGlass = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(w.w - 0.08, w.h * 0.48)), mats.windowGlass);
    sashGlass.userData.interactId = w.id; sash.add(sashGlass);
    const sashBar = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(w.w - 0.04, 0.045, 0.04)), mats.woodDark);
    sashBar.position.set(0, w.h * 0.24, 0); sashBar.userData.interactId = w.id; sash.add(sashBar);
    grp.add(sash);

    const winProxy = new THREE.Mesh(
      ResourceRegistry.trackGeo(new THREE.BoxGeometry(w.w, w.h, 0.14)),
      ResourceRegistry.trackMat(new THREE.MeshBasicMaterial({ visible: false }))
    );
    winProxy.userData.interactId = w.id; grp.add(winProxy);
    raycastTargets.push(winProxy, sashGlass, upperGlass, sashBar);

    const winObj = { ...w, group: grp, sash, baseY: -w.h * 0.24, maxSlide: w.h * 0.38, isOpen: false, slide: 0, targetSlide: 0, cooldown: 0 };
    windowsList.push(winObj);
    interactables.set(w.id, { id: w.id, type: 'window', ref: winObj, range: 2.35, enabled: true });

    // Animation Agent 1: Flanking Curtain Panels that sway when window opens or during gusts
    if (w.hasCurtain) {
      const rod = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, w.w + 0.54, 8)), mats.brass);
      rod.rotation.z = Math.PI / 2; rod.position.set(0, w.h * 0.5 + 0.10, 0.14); grp.add(rod);
      for (const side of [-1, 1]) {
        const cPiv = new THREE.Group();
        cPiv.position.set(side * (w.w * 0.5 + 0.08), w.h * 0.5 + 0.08, 0.14);
        const cloth = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(0.36, w.h + 0.24)), mats.curtainCloth);
        cloth.position.y = -(w.h + 0.24) * 0.5;
        cPiv.add(cloth);
        grp.add(cPiv);
        curtainsList.push({ pivot: cPiv, winRef: winObj, phase: w.x * 0.7 + side * 1.4, baseAmp: 0.025 });
      }
    }
  }

  /* ==========================================================================
   * 7. FURNITURE, NEW ROOMS PROPS, INTERACTIVE DRAWERS & GARAGE GATE
   * ========================================================================== */
  for (const f of WORLD_MANIFEST.furniture) {
    colliders.push({ id: f.id, floorMask: f.floorMask, enabled: true, minX: f.minX, maxX: f.maxX, minY: f.minY, maxY: f.maxY, minZ: f.minZ, maxZ: f.maxZ });
  }

  // Reusable sculpted prop helpers (zero boxy silhouettes!)
  const legGeo = ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.032, 0.022, 0.72, 10));
  const shortLegGeo = ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.028, 0.020, 0.39, 10));
  const potPts = [new THREE.Vector2(0.11, 0), new THREE.Vector2(0.16, 0.22), new THREE.Vector2(0.18, 0.34), new THREE.Vector2(0.15, 0.36)];
  const potGeo = ResourceRegistry.trackGeo(new THREE.LatheGeometry(potPts, 12));
  const addPottedPlant = (px, py, pz) => {
    const pg = new THREE.Group(); pg.position.set(px, py, pz);
    pg.add(new THREE.Mesh(potGeo, mats.terracotta));
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const leaf = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.ConeGeometry(0.08, 0.42, 5)), mats.plantLeaf);
      leaf.position.set(Math.cos(a) * 0.10, 0.44 + (k % 2) * 0.06, Math.sin(a) * 0.10);
      leaf.rotation.set(Math.sin(a) * 0.58, a, -Math.cos(a) * 0.58);
      pg.add(leaf);
    }
    scene.add(pg);
  };
  const addCandle = (cx, cy, cz, lit = false) => {
    const base = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.042, 0.058, 0.03, 10)), mats.brass);
    base.position.set(cx, cy + 0.015, cz);
    const wax = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.018, 0.020, 0.16, 8)), mats.paper);
    wax.position.set(cx, cy + 0.10, cz);
    scene.add(base, wax);
    if (lit) {
      const fl = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.018, 6, 6)), mats.bulbOn);
      fl.scale.set(0.7, 1.5, 0.7); fl.position.set(cx, cy + 0.20, cz); scene.add(fl);
    }
  };
  const addDiningChair = (cx, cy, cz, rotY) => {
    const ch = new THREE.Group(); ch.position.set(cx, cy, cz); ch.rotation.y = rotY;
    const seat = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.22, 0.21, 0.045, 12)), mats.woodWarm);
    seat.position.y = 0.46; ch.add(seat);
    for (const [lx, lz] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]]) {
      const lg = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.018, 0.014, 0.46, 8)), mats.woodDark);
      lg.position.set(lx, 0.23, lz); ch.add(lg);
    }
    for (const sx of [-0.13, 0, 0.13]) {
      const sp = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.44, 8)), mats.woodDark);
      sp.position.set(sx, 0.68, -0.17); ch.add(sp);
    }
    // Backrest top rail sits flush across the back spindles (Z=-0.17, NEVER jutting forward into the table!)
    const backTop = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.36, 10)), mats.woodWarm);
    backTop.rotation.z = Math.PI / 2; backTop.position.set(0, 0.90, -0.17); ch.add(backTop);
    scene.add(ch);
  };

  // Foyer: Sculpted console table with turned legs, table lamp, coat rack with curved hooks & potted plant
  addBox(1.72, 2.48, 0.72, 0.78, 5.05, 6.35, mats.woodWarm);
  for (const [lx, lz] of [[1.80, 5.13], [2.40, 5.13], [1.80, 6.27], [2.40, 6.27]]) {
    const lg = new THREE.Mesh(legGeo, mats.woodDark); lg.position.set(lx, 0.36, lz); scene.add(lg);
  }
  // Ornate Foyer table lamp (unlit prop silhouette)
  const fLampBase = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.LatheGeometry([new THREE.Vector2(0.08, 0), new THREE.Vector2(0.05, 0.12), new THREE.Vector2(0.09, 0.24), new THREE.Vector2(0.03, 0.36)], 12)), mats.brass);
  fLampBase.position.set(2.12, 0.78, 6.12);
  const fLampShade = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.10, 0.18, 0.20, 14, 1, true)), mats.lampShade);
  fLampShade.position.set(2.12, 1.18, 6.12);
  scene.add(fLampBase, fLampShade);
  // Turned Coat Rack with curved brass hooks & tripod base
  const crPole = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.032, 0.048, 1.82, 10)), mats.woodDark);
  crPole.position.set(2.15, 0.91, 2.90); scene.add(crPole);
  const crBase = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.ConeGeometry(0.24, 0.16, 12)), mats.woodDark);
  crBase.position.set(2.15, 0.08, 2.90); scene.add(crBase);
  for (let h = 0; h < 4; h++) {
    const a = h * Math.PI * 0.5 + 0.4;
    const hook = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.08, 0.012, 6, 10, Math.PI * 0.85)), mats.brass);
    hook.position.set(2.15 + Math.cos(a) * 0.06, 1.72, 2.90 + Math.sin(a) * 0.06);
    hook.rotation.y = -a; scene.add(hook);
  }
  addPottedPlant(-2.15, 0.00, 6.85);

  // Living Room: Sculpted Zenith CRT TV w/ rabbit-ear V-antennas, turned-leg coffee table w/ mug & books, plush rolled-arm sofa, brick fireplace w/ glowing embers!
  addBox(-8.94, -7.95, 0.0, 0.60, 2.15, 3.45, mats.woodDark);
  const crtCabinet = addBox(-8.72, -8.06, 0.60, 1.18, 2.46, 3.14, mats.plasticCrt, { noBatch: true });
  crtCabinet.userData.interactId = 'crt_tv';
  // Sculpted 1970s Rectangular Recessed CRT Bezel Frame + Rotary Channel Dials + Speaker Louvers + Rabbit-Ear Antennas (ZERO torus clipping!)
  const crtBezelGrp = new THREE.Group();
  const bzT = addBox(-8.07, -8.02, 1.11, 1.16, 2.48, 3.00, mats.metalDark, { noBatch: true });
  const bzB = addBox(-8.07, -8.02, 0.64, 0.69, 2.48, 3.00, mats.metalDark, { noBatch: true });
  const bzL = addBox(-8.07, -8.02, 0.69, 1.11, 2.48, 2.52, mats.metalDark, { noBatch: true });
  const bzR = addBox(-8.07, -8.02, 0.69, 1.11, 2.96, 3.00, mats.metalDark, { noBatch: true });
  for (const bm of [bzT, bzB, bzL, bzR]) bm.userData.interactId = 'crt_tv';
  // Rotary VHF/UHF knobs & speaker panel on right bezel strip (Z[3.00..3.12])
  for (const ky of [1.04, 0.94]) {
    const knob = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.022, 0.025, 0.032, 10)), mats.brass);
    knob.rotation.z = Math.PI / 2; knob.position.set(-8.045, ky, 3.065);
    knob.userData.interactId = 'crt_tv'; crtBezelGrp.add(knob);
  }
  for (let s = 0; s < 4; s++) {
    const vent = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.014, 0.012, 0.09)), mats.metalDark);
    vent.position.set(-8.055, 0.72 + s * 0.036, 3.065); crtBezelGrp.add(vent);
  }
  scene.add(crtBezelGrp);
  for (const s of [-1, 1]) {
    const ant = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.005, 0.008, 0.48, 6)), mats.metalDark);
    ant.position.set(-8.40, 1.38, 2.80 + s * 0.14); ant.rotation.x = s * 0.48; scene.add(ant);
  }
  const crtScreen = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(0.44, 0.41)), mats.crtScreen);
  crtScreen.position.set(-8.052, 0.90, 2.74); crtScreen.rotation.y = Math.PI / 2;
  crtScreen.userData.interactId = 'crt_tv';
  scene.add(crtScreen); raycastTargets.push(crtScreen);
  interactables.set('crt_tv', { id: 'crt_tv', type: 'crt', ref: { mesh: crtScreen, cooldown: 0 }, range: 2.35, enabled: true });

  // Coffee table with turned cylindrical legs + ceramic mug & stack of books
  addBox(-6.95, -6.25, 0.39, 0.45, 2.15, 3.45, mats.woodWarm);
  for (const [lx, lz] of [[-6.87, 2.23], [-6.33, 2.23], [-6.87, 3.37], [-6.33, 3.37]]) {
    const lg = new THREE.Mesh(shortLegGeo, mats.woodDark); lg.position.set(lx, 0.195, lz); scene.add(lg);
  }
  const mug = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.042, 0.036, 0.09, 10)), mats.porcelain);
  mug.position.set(-6.48, 0.495, 2.38); scene.add(mug);
  const book1 = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.22, 0.035, 0.16)), mats.fabricSofa);
  book1.position.set(-6.62, 0.468, 3.16); book1.rotation.y = 0.25; scene.add(book1);

  // Plush Rolled-Arm Sofa with rounded cushions & angled throw pillows
  addBox(-5.48, -4.74, 0.14, 0.34, 1.48, 4.02, mats.woodDark);
  for (let c = 0; c < 3; c++) {
    const cz = 1.88 + c * 0.86;
    const seatCush = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.82, 12)), mats.fabricSofa);
    seatCush.rotation.x = Math.PI / 2; seatCush.scale.set(1.05, 1.0, 0.38); seatCush.position.set(-5.16, 0.42, cz);
    const backCush = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.82, 12)), mats.fabricSofa);
    backCush.rotation.x = Math.PI / 2; backCush.scale.set(0.68, 1.0, 1.12); backCush.position.set(-4.82, 0.72, cz);
    scene.add(seatCush, backCush);
  }
  for (const az of [1.46, 4.04]) {
    const armRoll = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.88, 12)), mats.fabricSofa);
    armRoll.rotation.z = Math.PI / 2; armRoll.position.set(-5.10, 0.56, az); scene.add(armRoll);
    addBox(-5.52, -4.68, 0.14, 0.56, az - 0.11, az + 0.11, mats.fabricSofa);
  }
  const throwP = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.20, 10, 8)), mats.pillow);
  throwP.scale.set(0.55, 0.95, 1.15); throwP.position.set(-5.05, 0.62, 1.72); throwP.rotation.set(0.18, 0.35, 0.22); scene.add(throwP);

  // Sculpted Brick Fireplace with non-overlapping hearth, charred ember logs, pulsing ember glow sprite & mantel candlesticks
  addBox(-7.80, -6.10, 0.12, 2.15, 6.96, 7.45, mats.brick, { losBlock: true });
  addBox(-7.96, -5.94, 0.0, 0.12, 6.72, 7.45, mats.floorConcrete);
  addBox(-7.94, -5.96, 1.36, 1.48, 6.82, 7.45, mats.woodDark);
  addBox(-7.40, -6.50, 0.12, 1.02, 6.94, 7.10, mats.plasticCrt);
  for (const [lx, rz] of [[-7.08, 0.28], [-6.82, -0.32]]) {
    const log = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 0.56, 8)), mats.emberWood);
    log.rotation.z = Math.PI / 2 + rz; log.position.set(lx, 0.20, 6.96); scene.add(log);
  }
  const emberSpriteMat = ResourceRegistry.trackMat(new THREE.SpriteMaterial({ map: mats.haloEmberTex, color: 0xff7030, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }));
  const emberSprite = new THREE.Sprite(emberSpriteMat);
  emberSprite.scale.set(0.95, 0.68, 1); emberSprite.position.set(-6.95, 0.32, 6.88); scene.add(emberSprite);
  addCandle(-7.58, 1.48, 7.06, true);
  addCandle(-6.32, 1.48, 7.06, false);
  addPottedPlant(-8.45, 0.00, 6.85);

  // Living Bookshelf with visible colorful book rows (protruding front-flush on shelf face!)
  addBox(-7.90, -5.80, 0.0, 2.15, -1.42, -0.96, mats.woodDark, { losBlock: true });
  for (const by of [0.46, 0.96, 1.46]) {
    addBox(-7.76, -6.92, by, by + 0.26, -0.96, -0.88, mats.fabricSofa, { raycast: false });
    addBox(-6.75, -5.96, by, by + 0.24, -0.96, -0.89, mats.fabricBed, { raycast: false });
  }
  // Wall Clock with painted vintage 1970s dial, brass bezel & EXACT center-pivoted hands (never crooked/off-axis!)
  const clockGrp = new THREE.Group();
  clockGrp.position.set(WORLD_MANIFEST.devices.clock.pos[0], WORLD_MANIFEST.devices.clock.pos[1], -1.39);
  const clockBack = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.245, 0.245, 0.04, 24)), mats.woodDark);
  clockBack.rotation.x = Math.PI / 2; clockGrp.add(clockBack);
  const clockRim = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.24, 0.028, 10, 24)), mats.woodDark);
  clockRim.position.z = 0.018; clockGrp.add(clockRim);
  const cDialCan = document.createElement('canvas'); cDialCan.width = cDialCan.height = 256;
  const cdCtx = cDialCan.getContext('2d');
  cdCtx.fillStyle = '#ddd2b5'; cdCtx.fillRect(0, 0, 256, 256);
  cdCtx.strokeStyle = '#3a3022'; cdCtx.lineWidth = 5;
  cdCtx.beginPath(); cdCtx.arc(128, 128, 118, 0, Math.PI * 2); cdCtx.stroke();
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2 - Math.PI / 2;
    const r0 = h % 3 === 0 ? 86 : 96, r1 = 110;
    cdCtx.lineWidth = h % 3 === 0 ? 6 : 3;
    cdCtx.beginPath(); cdCtx.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
    cdCtx.lineTo(128 + Math.cos(a) * r1, 128 + Math.sin(a) * r1); cdCtx.stroke();
  }
  const cDialTex = ResourceRegistry.trackTex(new THREE.CanvasTexture(cDialCan));
  cDialTex.colorSpace = THREE.SRGBColorSpace;
  const clockFace = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CircleGeometry(0.225, 24)), ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ map: cDialTex, roughness: 0.72 })));
  clockFace.position.z = 0.024; clockGrp.add(clockFace);
  // True center-axis pivot groups so hands ALWAYS spin straight around the brass hub!
  const clockHourPivot = new THREE.Group(); clockHourPivot.position.set(0, 0, 0.030);
  const clockHourMesh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.016, 0.11, 0.008)), mats.metalDark);
  clockHourMesh.position.y = 0.048; clockHourPivot.add(clockHourMesh);
  const clockHand = new THREE.Group(); clockHand.position.set(0, 0, 0.036);
  const clockMinMesh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.011, 0.165, 0.008)), mats.metalDark);
  clockMinMesh.position.y = 0.072; clockHand.add(clockMinMesh);
  const clockHub = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.016, 10)), mats.brass);
  clockHub.rotation.x = Math.PI / 2; clockHub.position.z = 0.038;
  clockGrp.add(clockHourPivot, clockHand, clockHub);
  scene.add(clockGrp);

  // Kitchen & Expanded Dining Room (gooseneck faucet, pot, plates, 4 sculpted chairs & shaded pendant!)
  addBox(2.72, 8.94, 0.0, 0.86, -7.45, -6.55, mats.woodWarm);
  addBox(2.72, 8.94, 0.86, 0.90, -7.45, -6.53, mats.porcelain);
  addBox(5.15, 5.95, 0.88, 0.92, -7.25, -6.70, mats.metalDark);
  // Curved chrome kitchen gooseneck faucet + metallic stockpot
  const kTap = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.11, 0.016, 8, 12, Math.PI)), mats.brass);
  kTap.rotation.y = Math.PI / 2; kTap.position.set(5.55, 1.08, -7.26); scene.add(kTap);
  const potM = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.14, 0.13, 0.18, 12)), mats.metalDark);
  potM.position.set(3.85, 0.99, -6.96); scene.add(potM);
  const bottleM = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.025, 0.048, 0.28, 10)), mats.detergentBlue);
  bottleM.position.set(7.40, 1.04, -6.95); scene.add(bottleM);
  addBox(5.10, 6.40, 0.0, 0.86, -4.10, -2.40, mats.woodDark);
  addBox(5.08, 6.42, 0.86, 0.90, -4.12, -2.38, mats.porcelain);
  // Detailed 1970s Kitchen Stove/Oven recessed into North counter (X[3.15..4.05])
  addBox(3.16, 4.04, 0.0, 0.88, -7.42, -6.54, mats.applianceEnamel, { raycast: false });
  addBox(3.22, 3.98, 0.16, 0.72, -6.54, -6.50, mats.plasticCrt, { raycast: false }); // Oven glass window
  const ovenHandle = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.62, 8)), mats.brass);
  ovenHandle.rotation.z = Math.PI / 2; ovenHandle.position.set(3.60, 0.78, -6.48); scene.add(ovenHandle);
  const burnerGeo = ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.095, 0.014, 6, 14));
  for (const [bx, bz] of [[3.38, -7.18], [3.82, -7.18], [3.38, -6.78], [3.82, -6.78]]) {
    const bn = new THREE.Mesh(burnerGeo, mats.metalDark); bn.rotation.x = Math.PI / 2; bn.position.set(bx, 0.908, bz); scene.add(bn);
  }
  addBox(3.16, 4.04, 0.90, 1.12, -7.44, -7.34, mats.applianceEnamel, { raycast: false }); // Control backsplash
  // Detailed 1970s Two-Door Refrigerator with split freezer seam & vertical chrome handles
  addBox(8.02, 8.94, 0.0, 2.08, -0.30, 0.65, mats.fridge, { losBlock: true });
  addBox(7.98, 8.03, 1.44, 1.47, -0.28, 0.63, mats.metalDark, { raycast: false }); // Freezer/Fridge door gap
  const frH1 = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 8)), mats.brass);
  frH1.position.set(7.97, 1.72, -0.18);
  const frH2 = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.56, 8)), mats.brass);
  frH2.position.set(7.97, 1.04, -0.18);
  scene.add(frH1, frH2);
  // Dining Table with turned legs, 4 tucked sculpted chairs, plates & candelabra
  addBox(4.85, 7.05, 0.72, 0.78, 3.00, 5.20, mats.woodWarm);
  for (const [lx, lz] of [[4.96, 3.12], [6.94, 3.12], [4.96, 5.08], [6.94, 5.08]]) {
    const lg = new THREE.Mesh(legGeo, mats.woodDark); lg.position.set(lx, 0.36, lz); scene.add(lg);
  }
  addDiningChair(5.45, 0.00, 2.68, 0); addDiningChair(6.45, 0.00, 2.68, 0);
  addDiningChair(5.45, 0.00, 5.52, Math.PI); addDiningChair(6.45, 0.00, 5.52, Math.PI);
  for (const [px, pz] of [[5.45, 3.55], [6.45, 4.65]]) {
    const pl = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.13, 0.10, 0.018, 14)), mats.porcelain);
    pl.position.set(px, 0.79, pz); scene.add(pl);
  }
  addCandle(5.95, 0.78, 3.45, true);
  addBox(3.10, 4.90, 0.0, 2.05, 6.92, 7.45, mats.woodDark, { losBlock: true });
  const breakerKitchenMesh = addBox(8.78, 8.92, 1.12, 1.78, -2.10, -1.50, mats.breakerKitchen, { noBatch: true });
  breakerKitchenMesh.userData.interactId = 'breaker_kitchen';
  interactables.set('breaker_kitchen', { id: 'breaker_kitchen', type: 'breaker', ref: { id: 'breaker_kitchen', mesh: breakerKitchenMesh, cooldown: 0 }, range: 2.35, enabled: true });

  // NEW ROOM 1: LAUNDRY ROOM (Lavanderia)
  const washerGroup = new THREE.Group();
  washerGroup.position.set(13.16, 0.48, -6.55);
  const washerBody = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(1.08, 0.96, 0.96)), mats.applianceEnamel);
  washerBody.userData.interactId = 'laundry_washer';
  const washerDoorRing = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.24, 0.045, 10, 18)), mats.metalDark);
  washerDoorRing.rotation.y = Math.PI / 2; washerDoorRing.position.set(-0.545, -0.04, 0); washerDoorRing.userData.interactId = 'laundry_washer';
  const washerGlass = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CircleGeometry(0.22, 16)), mats.windowGlass);
  washerGlass.rotation.y = -Math.PI / 2; washerGlass.position.set(-0.55, -0.04, 0); washerGlass.userData.interactId = 'laundry_washer';
  washerGroup.add(washerBody, washerDoorRing, washerGlass);
  scene.add(washerGroup);
  raycastTargets.push(washerBody, washerDoorRing, washerGlass);
  const washerObj = { group: washerGroup, basePos: new THREE.Vector3(13.16, 0.48, -6.55), running: false, cooldown: 0 };
  interactables.set('laundry_washer', { id: 'laundry_washer', type: 'washer', ref: washerObj, range: 2.35, enabled: true });
  addBox(12.60, 13.72, 0.0, 0.96, -5.95, -4.95, mats.applianceEnamel);
  const dryerRing = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.22, 0.036, 8, 16)), mats.metalDark);
  dryerRing.rotation.y = Math.PI / 2; dryerRing.position.set(12.58, 0.44, -5.45); scene.add(dryerRing);
  // Utility Sink (Tanque) + curved gooseneck tap
  addBox(9.25, 10.35, 0.54, 0.92, -7.42, -6.68, mats.porcelain);
  addBox(9.35, 10.25, 0.88, 0.93, -7.32, -6.78, mats.metalDark);
  for (const [lx, lz] of [[9.34, -7.32], [10.26, -7.32], [9.34, -6.76], [10.26, -6.76]]) {
    const leg = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.54, 8)), mats.metalRust);
    leg.position.set(lx, 0.27, lz); scene.add(leg);
  }
  const lTap = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.09, 0.015, 8, 12, Math.PI)), mats.brass);
  lTap.rotation.y = Math.PI / 2; lTap.position.set(9.80, 1.05, -7.30); scene.add(lTap);
  // Cleaning Shelves + cylindrical detergent bottles & round wicker laundry hamper
  addBox(12.95, 13.72, 0.0, 2.00, -3.90, -3.82, mats.metalRust);
  addBox(12.95, 13.72, 0.0, 2.00, -2.18, -2.10, mats.metalRust);
  for (const sy of [0.55, 1.12, 1.65]) addBox(12.95, 13.72, sy, sy + 0.04, -3.90, -2.10, mats.woodWarm);
  for (const [bz, matB, hB] of [[-3.55, mats.detergentBlue, 0.28], [-3.05, mats.detergentYellow, 0.32], [-2.60, mats.porcelain, 0.24]]) {
    const jug = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.08, 0.11, hB, 10)), matB);
    jug.position.set(13.26, 1.16 + hB * 0.5, bz); scene.add(jug);
  }
  addBox(13.10, 13.48, 0.59, 0.92, -2.95, -2.35, mats.cardboard);
  const hamper = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.30, 0.24, 0.54, 14)), mats.woodWarm);
  hamper.position.set(9.62, 0.27, -2.12); scene.add(hamper);
  const clothPile = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.26, 10, 8)), mats.clothShirt);
  clothPile.scale.set(1.0, 0.45, 1.0); clothPile.position.set(9.62, 0.54, -2.12); scene.add(clothPile);
  const lineMesh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 4.10, 6)), mats.metalDark);
  lineMesh.rotation.z = Math.PI / 2; lineMesh.position.set(11.30, 2.38, -4.45); scene.add(lineMesh);
  const laundryWinRef = windowsList.find((w) => w.id === 'W8_LAUNDRY_N') || windowsList[0];
  for (let g = 0; g < 3; g++) {
    const piv = new THREE.Group();
    piv.position.set(10.15 + g * 1.15, 2.38, -4.45);
    const hG = g === 1 ? 0.92 : 0.68;
    const cloth = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(0.56, hG)), g === 1 ? mats.clothSheet : mats.clothShirt);
    cloth.position.y = -hG * 0.5; piv.add(cloth); scene.add(piv);
    curtainsList.push({ pivot: piv, winRef: laundryWinRef, phase: g * 2.1, baseAmp: 0.045 });
  }

  // NEW ROOM 2: ATTACHED GARAGE (sculpted 1984 sedan under pleated tarp, coiled hose, oil drums, tools, dual breaker!)
  const garageGateGrp = new THREE.Group();
  garageGateGrp.position.set(12.80, 1.28, 7.42);
  const gatePanel = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(4.56, 2.54, 0.08)), mats.garageDoor);
  gatePanel.userData.interactId = 'garage_gate';
  const gateHandle = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.10, 0.022, 8, 12, Math.PI)), mats.metalRust);
  gateHandle.position.set(0, -0.82, -0.04); gateHandle.userData.interactId = 'garage_gate';
  garageGateGrp.add(gatePanel, gateHandle);
  scene.add(garageGateGrp);
  raycastTargets.push(gatePanel, gateHandle);
  losBlockers.push(gatePanel);
  addBox(10.42, 10.52, 0.0, 2.65, 7.30, 7.48, mats.metalRust, { raycast: false });
  addBox(15.08, 15.18, 0.0, 2.65, 7.30, 7.48, mats.metalRust, { raycast: false });
  const garageGateObj = { group: garageGateGrp, baseY: 1.28, lift: 0, vel: 0, heaving: false, timer: 0, cooldown: 0 };
  interactables.set('garage_gate', { id: 'garage_gate', type: 'garage_gate', ref: garageGateObj, range: 2.50, enabled: true });

  const breakerGarageMesh = addBox(9.08, 9.22, 1.12, 1.78, 0.80, 1.40, mats.breakerGarage, { noBatch: true });
  breakerGarageMesh.userData.interactId = 'breaker_garage';
  interactables.set('breaker_garage', { id: 'breaker_garage', type: 'breaker', ref: { id: 'breaker_garage', mesh: breakerGarageMesh, cooldown: 0 }, range: 2.35, enabled: true });

  // Sculpted ExtrudeGeometry 1984 Vintage Sedan Silhouette Draped in Canvas Tarp (non-boxy!)
  const carGrp = new THREE.Group();
  carGrp.position.set(12.55, 0.0, 3.52);
  const wheelGeo = ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 16));
  const hubGeo = ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 12));
  for (const [wx, wz] of [[-0.95, -1.22], [0.95, -1.22], [-0.95, 1.22], [0.95, 1.22]]) {
    const wh = new THREE.Mesh(wheelGeo, mats.plasticCrt); wh.rotation.z = Math.PI / 2; wh.position.set(wx, 0.33, wz);
    const hb = new THREE.Mesh(hubGeo, mats.metalRust); hb.rotation.z = Math.PI / 2; hb.position.set(wx, 0.33, wz);
    carGrp.add(wh, hb);
  }
  const carShape = new THREE.Shape();
  carShape.moveTo(-1.92, 0.32);
  carShape.lineTo(-1.95, 0.78);
  carShape.quadraticCurveTo(-1.75, 0.94, -1.10, 0.98);
  carShape.lineTo(-0.68, 1.44);
  carShape.quadraticCurveTo(0.05, 1.52, 0.72, 1.42);
  carShape.lineTo(1.18, 0.96);
  carShape.quadraticCurveTo(1.82, 0.90, 1.94, 0.68);
  carShape.lineTo(1.92, 0.32);
  carShape.closePath();
  const carBodyGeo = ResourceRegistry.trackGeo(new THREE.ExtrudeGeometry(carShape, { depth: 1.96, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.10, bevelSegments: 3 }));
  carBodyGeo.translate(0, 0, -0.98);
  carBodyGeo.rotateY(Math.PI / 2);
  const carBodyMesh = new THREE.Mesh(carBodyGeo, mats.carTarp);
  carBodyMesh.castShadow = true; carBodyMesh.receiveShadow = true;
  carGrp.add(carBodyMesh);
  scene.add(carGrp);
  losBlockers.push(carBodyMesh);

  // Garage Workbench with solid lower shelf & enclosed drawer housing (zero floating drawers!)
  addBox(15.62, 16.54, 0.82, 0.90, 0.30, 3.50, mats.woodWorkbench, { uvMode: 'FLOOR', tileW: 1.4, tileH: 1.4 });
  addBox(15.68, 16.50, 0.14, 0.19, 0.36, 3.44, mats.woodDark, { raycast: false });
  addBox(15.68, 16.52, 0.54, 0.82, 1.44, 1.50, mats.metalDark, { raycast: false });
  addBox(15.68, 16.52, 0.54, 0.82, 2.30, 2.36, mats.metalDark, { raycast: false });
  addBox(15.68, 16.52, 0.54, 0.58, 1.44, 2.36, mats.metalDark, { raycast: false });
  for (const [lx, lz] of [[15.68, 0.38], [16.46, 0.38], [15.68, 3.42], [16.46, 3.42]]) addBox(lx - 0.04, lx + 0.04, 0, 0.82, lz - 0.04, lz + 0.04, mats.metalRust);
  addBox(16.46, 16.54, 1.05, 2.05, 0.45, 3.35, mats.woodDark);
  addBox(16.42, 16.47, 1.38, 1.82, 1.10, 1.18, mats.metalRust, { raycast: false });
  addBox(16.42, 16.47, 1.42, 1.78, 1.55, 1.78, mats.metalDark, { raycast: false });
  addBox(16.42, 16.47, 1.45, 1.82, 2.20, 2.26, mats.woodWarm, { raycast: false });
  // Coiled garage hose hanging on wall
  const hoseMesh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.24, 0.032, 8, 18)), mats.plantLeaf);
  hoseMesh.rotation.y = Math.PI / 2; hoseMesh.position.set(9.14, 1.38, 2.55); scene.add(hoseMesh);
  for (const sy of [0.12, 0.78, 1.42, 2.05]) addBox(13.30, 16.45, sy, sy + 0.04, -1.42, -0.68, mats.metalRust);
  for (const sx of [13.34, 14.88, 16.40]) addBox(sx - 0.03, sx + 0.03, 0, 2.15, -1.40, -0.70, mats.metalRust);
  addBox(13.50, 14.15, 0.82, 1.32, -1.32, -0.78, mats.cardboard);
  addBox(14.28, 14.78, 0.82, 1.24, -1.30, -0.82, mats.cardboard);
  addBox(15.10, 15.46, 0.16, 0.62, -1.26, -0.86, mats.jerryRed);
  addBox(15.62, 15.98, 0.16, 0.62, -1.26, -0.86, mats.detergentYellow);
  addBox(15.15, 15.95, 1.46, 1.92, -1.34, -0.78, mats.cardboard);
  addBox(9.18, 9.95, 0.0, 0.62, 6.20, 7.05, mats.cardboard);
  addBox(9.28, 9.88, 0.62, 1.12, 6.32, 6.95, mats.cardboard);
  addBox(9.96, 10.24, 0.0, 0.48, 6.80, 7.25, mats.jerryRed);

  // NEW ROOM 3: DAMP BASEMENT (flanged pipes w/ elbow joints & red valve wheels, bulging Lathe wooden barrels w/ hoops!)
  addBox(-8.98, -5.02, -0.44, -0.20, -5.32, -5.08, mats.wallGarage, { uvMode: 'WALL', floorBaseY: -0.44, tileW: 2.4, tileH: 2.4, raycast: false });
  addBox(-2.78, 2.58, -0.44, -0.20, -5.32, -5.08, mats.wallGarage, { uvMode: 'WALL', floorBaseY: -0.44, tileW: 2.4, tileH: 2.4, raycast: false });
  for (const bz of [-1.40, 1.60]) {
    addBox(-8.98, 2.58, -0.44, -0.20, bz - 0.12, bz + 0.12, mats.wallGarage, { uvMode: 'WALL', floorBaseY: -0.44, tileW: 2.4, tileH: 2.4, raycast: false });
  }
  const scalePipeUV = (geo, repY) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * repY);
    uv.needsUpdate = true;
    return geo;
  };
  const pipeGeoSouth = ResourceRegistry.trackGeo(scalePipeUV(new THREE.CylinderGeometry(0.055, 0.055, 11.4, 10), 10));
  for (const [py, pz] of [[-0.48, 0.70], [-0.54, 0.94]]) {
    const p = new THREE.Mesh(pipeGeoSouth, mats.metalRust);
    p.rotation.z = Math.PI / 2; p.position.set(-3.20, py, pz); scene.add(p);
  }
  const pipeGeoWest = ResourceRegistry.trackGeo(scalePipeUV(new THREE.CylinderGeometry(0.052, 0.052, 3.85, 10), 4));
  const pipeGeoEast = ResourceRegistry.trackGeo(scalePipeUV(new THREE.CylinderGeometry(0.052, 0.052, 5.20, 10), 5));
  for (const [py, pz] of [[-0.50, -3.40], [-0.56, -3.16]]) {
    const pw = new THREE.Mesh(pipeGeoWest, mats.metalRust); pw.rotation.z = Math.PI / 2; pw.position.set(-7.00, py, pz); scene.add(pw);
    const pe = new THREE.Mesh(pipeGeoEast, mats.metalRust); pe.rotation.z = Math.PI / 2; pe.position.set(-0.10, py, pz); scene.add(pe);
  }
  const pipeGeoZ = ResourceRegistry.trackGeo(scalePipeUV(new THREE.CylinderGeometry(0.048, 0.048, 10.2, 10), 9));
  for (const [px, py] of [[-6.80, -0.52], [0.85, -0.50]]) {
    const p = new THREE.Mesh(pipeGeoZ, mats.metalRust); p.rotation.x = Math.PI / 2; p.position.set(px, py, -2.20); scene.add(p);
  }
  // Red industrial pressure valve wheels & pipe flanges in Basement
  const valveGeo = ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.14, 0.022, 8, 14));
  for (const [vx, vy, vz] of [[-6.80, -0.68, 0.70], [0.85, -0.66, -3.40], [-0.65, -1.65, -5.88]]) {
    const vw = new THREE.Mesh(valveGeo, mats.valveRed); vw.position.set(vx, vy, vz); scene.add(vw);
  }
  // Basement Iron Shelving Racks + Bulging Lathe Wooden Barrels w/ Iron Hoops!
  for (const sy of [-3.05, -2.42, -1.78, -1.16]) {
    addBox(-8.90, -8.05, sy, sy + 0.04, -6.50, -2.40, mats.metalRust);
    addBox(-7.40, -4.20, sy, sy + 0.04, 2.18, 2.92, mats.metalRust);
  }
  for (const sz of [-6.46, -4.45, -2.44]) addBox(-8.86, -8.08, -3.20, -1.10, sz - 0.03, sz + 0.03, mats.metalRust);
  for (const sx of [-7.36, -5.80, -4.24]) addBox(sx - 0.03, sx + 0.03, -3.20, -1.10, 2.22, 2.88, mats.metalRust);
  addBox(-8.78, -8.16, -2.38, -1.90, -5.80, -5.10, mats.cardboard);
  addBox(-8.78, -8.16, -1.74, -1.28, -3.90, -3.10, mats.cardboard);
  addBox(-6.90, -6.10, -2.38, -1.86, 2.26, 2.84, mats.cardboard);
  const barrelPts = [new THREE.Vector2(0.27, 0), new THREE.Vector2(0.34, 0.25), new THREE.Vector2(0.36, 0.48), new THREE.Vector2(0.34, 0.72), new THREE.Vector2(0.27, 0.96)];
  const barrelGeo = ResourceRegistry.trackGeo(new THREE.LatheGeometry(barrelPts, 14));
  const hoopGeo = ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.345, 0.015, 6, 16));
  for (const [bx, bz] of [[-8.35, 1.05], [-7.75, 1.90], [-8.38, 2.05]]) {
    const br = new THREE.Mesh(barrelGeo, mats.woodDark); br.position.set(bx, -3.20, bz); br.castShadow = true; scene.add(br);
    for (const hy of [-2.92, -2.46]) {
      const hp = new THREE.Mesh(hoopGeo, mats.metalRust); hp.rotation.x = Math.PI / 2; hp.position.set(bx, hy, bz); scene.add(hp);
    }
  }
  const boilerCyl = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.68, 0.68, 1.85, 16)), mats.metalRust);
  boilerCyl.position.set(-0.65, -2.28, -6.60); boilerCyl.castShadow = true; scene.add(boilerCyl);
  const boilerDome = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.68, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)), mats.metalRust);
  boilerDome.position.set(-0.65, -1.36, -6.60); scene.add(boilerDome);
  losBlockers.push(boilerCyl);
  addBox(0.68, 1.55, -3.20, -2.48, 1.70, 2.55, mats.woodWorkbench);
  addBox(1.58, 2.40, -3.20, -2.20, 1.85, 2.75, mats.cardboard);
  addBox(-2.05, -0.65, -2.48, -2.42, 1.85, 2.85, mats.woodWorkbench);
  for (const [lx, lz] of [[-1.98, 1.92], [-0.72, 1.92], [-1.98, 2.78], [-0.72, 2.78]]) {
    const lg = new THREE.Mesh(legGeo, mats.woodDark); lg.position.set(lx, -2.84, lz); scene.add(lg);
  }

  // Upper Floor Furniture (turned legs, arched bed headboard, rumpled pillows, green banker lamp, curved bath & toilet!)
  addBox(1.84, 2.48, 4.22, 4.28, -6.65, -5.75, mats.woodWarm);
  for (const [lx, lz] of [[1.91, -6.58], [2.41, -6.58], [1.91, -5.82], [2.41, -5.82]]) {
    const lg = new THREE.Mesh(legGeo, mats.woodDark); lg.position.set(lx, 3.86, lz); scene.add(lg);
  }
  // Master Bedroom: arched headboard + plump rounded pillows + folded blanket bolster
  addBox(-8.94, -8.20, 3.50, 4.10, -0.90, -0.25, mats.woodDark);
  addBox(-8.08, -5.98, 3.50, 3.84, -0.90, 1.25, mats.woodDark);
  addBox(-8.04, -6.02, 3.84, 4.12, -0.86, 1.21, mats.fabricBed);
  addBox(-8.08, -5.98, 3.50, 4.50, -0.90, -0.80, mats.woodDark);
  // Exact XY-plane extruded half-arch flush along the north headboard panel (Z=-0.90..-0.80, NEVER piercing pillows!)
  const archShape = new THREE.Shape();
  archShape.absarc(0, 0, 1.04, 0, Math.PI, false);
  archShape.closePath();
  const headArchGeo = ResourceRegistry.trackGeo(new THREE.ExtrudeGeometry(archShape, { depth: 0.10, bevelEnabled: false, curveSegments: 18 }));
  const headArch = new THREE.Mesh(headArchGeo, mats.woodWarm);
  headArch.scale.set(1.0, 0.34, 1.0); headArch.position.set(-7.03, 4.50, -0.90); scene.add(headArch);
  for (const px of [-7.48, -6.58]) {
    const pil = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.28, 12, 10)), mats.pillow);
    pil.scale.set(1.28, 0.36, 0.85); pil.position.set(px, 4.18, -0.56); scene.add(pil);
  }
  const blanketFold = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 2.02, 10)), mats.rugCrimson);
  blanketFold.rotation.z = Math.PI / 2; blanketFold.position.set(-7.03, 4.14, 0.96); scene.add(blanketFold);
  addBox(-5.35, -3.75, 3.50, 4.45, 6.82, 7.45, mats.woodWarm);
  // Study: desk, green-shade banker lamp, sculpted chair, bookcase, tuning radio
  addBox(7.55, 8.94, 4.19, 4.25, -0.05, 1.45, mats.woodWarm);
  addBox(7.59, 8.90, 3.50, 4.19, -0.02, 0.36, mats.woodDark);
  addBox(7.59, 8.90, 3.50, 4.19, 1.06, 1.42, mats.woodDark);
  addDiningChair(7.12, 3.50, 0.66, -Math.PI / 2);
  addBox(3.80, 5.80, 3.50, 5.75, -0.92, -0.40, mats.woodDark, { losBlock: true });
  // Green glass Banker's Desk Lamp
  const bBase = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.08, 0.10, 0.04, 12)), mats.brass);
  bBase.position.set(8.62, 4.27, 0.22);
  const bStem = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.015, 0.018, 0.36, 8)), mats.brass);
  bStem.position.set(8.62, 4.46, 0.22);
  const bShade = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.22, 12, 1, false, -Math.PI * 0.5, Math.PI)), mats.lampGreen);
  bShade.rotation.x = Math.PI / 2; bShade.rotation.z = Math.PI / 2; bShade.position.set(8.56, 4.64, 0.22);
  scene.add(bBase, bStem, bShade);
  // Detailed 1970s Vintage Walnut Wooden Tabletop AM Radio (speaker grille, glowing amber dial, brass knobs & chrome antenna!)
  const radioMesh = addBox(7.86, 8.24, 4.25, 4.50, 0.22, 0.68, mats.woodDark, { noBatch: true });
  radioMesh.userData.interactId = 'study_radio';
  addBox(7.84, 7.87, 4.28, 4.46, 0.26, 0.46, mats.curtainCloth, { raycast: false });
  const radioDialMat = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2c12, emissive: 0xf2a838, emissiveIntensity: 0.0 }));
  const radioDial = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(0.18, 0.085)), radioDialMat);
  radioDial.position.set(7.852, 4.41, 0.57); radioDial.rotation.y = -Math.PI / 2;
  radioDial.userData.interactId = 'study_radio';
  for (const kz of [0.51, 0.62]) {
    const kn = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.022, 0.024, 0.03, 10)), mats.brass);
    kn.rotation.z = Math.PI / 2; kn.position.set(7.845, 4.31, kz); scene.add(kn);
  }
  const rAnt = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.004, 0.006, 0.58, 6)), mats.metalDark);
  rAnt.position.set(8.16, 4.74, 0.60); rAnt.rotation.z = -0.22; scene.add(rAnt);
  scene.add(radioDial); raycastTargets.push(radioDial);
  interactables.set('study_radio', { id: 'study_radio', type: 'radio', ref: { mesh: radioMesh, dial: radioDial, dialMat: radioDialMat, cooldown: 0 }, range: 2.35, enabled: true });
  // Bathroom: vanity, curved faucet, cracked mirror, rounded bathtub & porcelain toilet
  addBox(8.10, 8.94, 3.50, 4.32, -4.60, -2.60, mats.woodWarm);
  addBox(8.08, 8.94, 4.32, 4.36, -4.62, -2.58, mats.porcelain);
  const bBasin = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.24, 0.18, 0.08, 14)), mats.metalDark);
  bBasin.position.set(8.54, 4.35, -3.60); scene.add(bBasin);
  const bTap = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.08, 0.014, 8, 12, Math.PI)), mats.brass);
  bTap.position.set(8.76, 4.48, -3.60); scene.add(bTap);
  addBox(8.91, 8.95, 4.62, 5.64, -4.10, -3.10, mats.woodDark);
  const mirrorPlane = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.PlaneGeometry(0.92, 0.96)), mats.mirrorCracked);
  mirrorPlane.position.set(8.905, 5.13, -3.60); mirrorPlane.rotation.y = -Math.PI / 2; scene.add(mirrorPlane);
  // PART 2 PRIORITY #1: Properly Modeled Hollow 3D Porcelain Bathtub (real outer rim, hollow inner basin, sloped backrest, chrome spout, valves & drain!)
  // Bounds flush with tile floor Y=3.50: X[6.82..8.92], Z[-7.42..-6.54], rim top Y=4.06
  const tubGrp = new THREE.Group();
  // 1. Solid outer plinth & depressed hollow inner basin floor (Y=3.50..3.60)
  addBox(6.82, 8.92, 3.50, 3.60, -7.42, -6.54, mats.porcelain, { raycast: false });
  // 2. Four hollow-basin porcelain walls (thickness 0.08m -> true depressed interior cavity X[6.92..8.82], Z[-7.34..-6.62], depth 0.44m!)
  addBox(6.82, 8.92, 3.60, 4.04, -7.42, -7.33, mats.porcelain, { raycast: false }); // North back wall
  addBox(6.82, 8.92, 3.60, 4.04, -6.63, -6.54, mats.porcelain, { raycast: false }); // South front apron
  addBox(6.82, 6.94, 3.60, 4.04, -7.34, -6.62, mats.porcelain, { raycast: false }); // West head wall
  addBox(8.80, 8.92, 3.60, 4.04, -7.34, -6.62, mats.porcelain, { raycast: false }); // East faucet wall
  // 3. Angled ergonomic reclined inner backrest at West end
  const tubSlope = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.46, 0.06, 0.70)), mats.porcelain);
  tubSlope.position.set(7.08, 3.80, -6.98); tubSlope.rotation.z = -0.82; tubGrp.add(tubSlope);
  // 4. Smooth rounded rolled top rim (4 cylindrical rails + 4 corner spheres for zero harsh edges!)
  const rimR = 0.052;
  const rimLongGeo = ResourceRegistry.trackGeo(new THREE.CylinderGeometry(rimR, rimR, 2.04, 12));
  const rimShortGeo = ResourceRegistry.trackGeo(new THREE.CylinderGeometry(rimR, rimR, 0.82, 12));
  const rimCornerGeo = ResourceRegistry.trackGeo(new THREE.SphereGeometry(rimR, 12, 10));
  for (const rz of [-7.38, -6.58]) {
    const rl = new THREE.Mesh(rimLongGeo, mats.porcelain); rl.rotation.z = Math.PI / 2; rl.position.set(7.87, 4.05, rz); tubGrp.add(rl);
  }
  for (const rx of [6.86, 8.88]) {
    const rs = new THREE.Mesh(rimShortGeo, mats.porcelain); rs.rotation.x = Math.PI / 2; rs.position.set(rx, 4.05, -6.98); tubGrp.add(rs);
  }
  for (const [cx, cz] of [[6.86, -7.38], [8.88, -7.38], [6.86, -6.58], [8.88, -6.58]]) {
    const rc = new THREE.Mesh(rimCornerGeo, mats.porcelain); rc.position.set(cx, 4.05, cz); tubGrp.add(rc);
  }
  // 5. Recessed metallic floor drain + overflow plate + wall-mounted chrome spout & hot/cold cross handles!
  const tubDrain = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.038, 0.038, 0.012, 14)), mats.metalDark);
  tubDrain.position.set(8.52, 3.606, -6.98); tubGrp.add(tubDrain);
  const tubOverflow = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.015, 12)), mats.metalDark);
  tubOverflow.rotation.z = Math.PI / 2; tubOverflow.position.set(8.795, 3.90, -6.98); tubGrp.add(tubOverflow);
  const tubSpout = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 0.18, 10)), mats.brass);
  tubSpout.rotation.z = Math.PI / 2; tubSpout.position.set(8.82, 4.24, -6.98); tubGrp.add(tubSpout);
  const tubSpoutTip = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.018, 0.020, 0.06, 10)), mats.brass);
  tubSpoutTip.position.set(8.74, 4.21, -6.98); tubGrp.add(tubSpoutTip);
  for (const vz of [-7.14, -6.82]) {
    const vStem = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.016, 0.024, 0.07, 8)), mats.brass);
    vStem.rotation.z = Math.PI / 2; vStem.position.set(8.88, 4.38, vz); tubGrp.add(vStem);
    const vBar = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.09, 6)), mats.brass);
    vBar.position.set(8.84, 4.38, vz); tubGrp.add(vBar);
  }
  scene.add(tubGrp);

  // Sculpted Porcelain Toilet (pedestal, hollow rimmed bowl, seat ring, rounded tank lid & chrome flush handle)
  const toiletBowl = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.LatheGeometry([
    new THREE.Vector2(0.14, 0), new THREE.Vector2(0.11, 0.16), new THREE.Vector2(0.21, 0.38), new THREE.Vector2(0.19, 0.43), new THREE.Vector2(0.14, 0.34), new THREE.Vector2(0.06, 0.24)
  ], 14)), mats.porcelain);
  toiletBowl.position.set(8.46, 3.50, -5.45);
  const toiletSeat = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.165, 0.026, 8, 16)), mats.porcelain);
  toiletSeat.rotation.x = Math.PI / 2; toiletSeat.position.set(8.46, 3.94, -5.45);
  addBox(8.64, 8.92, 3.92, 4.38, -5.68, -5.22, mats.porcelain, { raycast: false });
  addBox(8.62, 8.93, 4.38, 4.42, -5.70, -5.20, mats.porcelain, { raycast: false });
  const flushHandle = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.010, 0.010, 0.08, 6)), mats.brass);
  flushHandle.rotation.x = Math.PI / 2; flushHandle.position.set(8.64, 4.30, -5.18);
  scene.add(toiletBowl, toiletSeat, flushHandle);

  // Interactive Sliding Drawers, Cabinets & Chests (18 searchable containers with front-face raycast proxy!)
  const drawerHandleGeo = ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.04, 0.03, 0.14));
  for (const dr of WORLD_MANIFEST.drawers) {
    const dGrp = new THREE.Group();
    dGrp.position.set(...dr.basePos);
    const box = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(dr.size[0], dr.size[1], dr.size[2])), mats[dr.mat] || mats.woodDark);
    box.userData.interactId = dr.id;
    const handle = new THREE.Mesh(drawerHandleGeo, mats.brass);
    handle.position.set(dr.slideDir[0] * (dr.size[0] * 0.5 + 0.02), 0, dr.slideDir[2] * (dr.size[2] * 0.5 + 0.02));
    if (Math.abs(dr.slideDir[2]) > 0.5) handle.rotation.y = Math.PI / 2;
    handle.userData.interactId = dr.id;
    // Slight front-protruding invisible hit proxy ensures clean hovering even against recessed furniture
    const pW = dr.size[0] + (Math.abs(dr.slideDir[0]) > 0.5 ? 0.10 : 0.04);
    const pH = Math.max(0.22, dr.size[1] + 0.06);
    const pD = dr.size[2] + (Math.abs(dr.slideDir[2]) > 0.5 ? 0.10 : 0.04);
    const hitProxy = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(pW, pH, pD)), sharedProxyMat);
    hitProxy.position.set(dr.slideDir[0] * 0.05, 0, dr.slideDir[2] * 0.05);
    hitProxy.userData.interactId = dr.id;
    dGrp.add(box, handle, hitProxy);
    scene.add(dGrp);
    raycastTargets.push(box, handle, hitProxy);
    const drObj = { ...dr, group: dGrp, slide: 0, vel: 0, targetSlide: 0, isOpen: false, cooldown: 0 };
    drawersList.push(drObj);
    interactables.set(dr.id, { id: dr.id, type: 'drawer', ref: drObj, range: 2.35, enabled: true });
  }

  /* ==========================================================================
   * 8. PAINTINGS, PICKUPS (8) & READABLE NOTES (9)
   * ========================================================================== */
  for (const p of WORLD_MANIFEST.paintings) {
    const grp = new THREE.Group();
    grp.rotation.order = 'YXZ';
    grp.position.set(...p.pos); grp.rotation.y = p.rotY;
    const mesh = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.84, 1.04, 0.04)), mats.paintings[p.idx]);
    grp.add(mesh); scene.add(grp);
    paintingsList.push({ ...p, group: grp, mesh, basePos: new THREE.Vector3(...p.pos), state: 'HUNG', tiltZ: 0, velY: 0, rotX: 0 });
  }

  // Interactive Wall Light Switches (Sala de Estar, Cozinha, Quarto Principal) + Master Bed Sleep Trigger
  const switchSpecs = [
    { id: 'switch_living', label: 'Interruptor da Sala', room: 'LIVING', pos: [-2.70, 1.32, 3.20], rotY: -Math.PI / 2 },
    { id: 'switch_kitchen', label: 'Interruptor da Cozinha', room: 'KITCHEN', pos: [2.70, 1.32, -0.35], rotY: Math.PI / 2 },
    { id: 'switch_master', label: 'Interruptor do Quarto', room: 'MASTER', pos: [-2.70, 4.82, 1.72], rotY: -Math.PI / 2 }
  ];
  for (const sw of switchSpecs) {
    const sGrp = new THREE.Group();
    sGrp.position.set(...sw.pos); sGrp.rotation.y = sw.rotY;
    const plate = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.11, 0.16, 0.018)), mats.paper);
    plate.userData.interactId = sw.id;
    const toggle = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.024, 0.045, 0.032)), mats.woodDark);
    toggle.position.z = 0.014; toggle.rotation.x = -0.45; toggle.userData.interactId = sw.id;
    const ledMat = ResourceRegistry.trackMat(new THREE.MeshBasicMaterial({ color: 0xffd27a }));
    const led = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CircleGeometry(0.012, 8)), ledMat);
    led.position.set(0, 0.052, 0.011);
    const proxy = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.28, 0.32, 0.16)), sharedProxyMat);
    proxy.userData.interactId = sw.id;
    sGrp.add(plate, toggle, led, proxy);
    scene.add(sGrp);
    raycastTargets.push(proxy, plate);
    const swObj = { ...sw, group: sGrp, toggle, ledMat, isOn: true };
    lightSwitches.set(sw.id, swObj);
    interactables.set(sw.id, { id: sw.id, type: 'light_switch', ref: swObj, range: 2.45, enabled: true });
  }
  const bedSleepProxy = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(2.15, 0.72, 2.20)), sharedProxyMat);
  bedSleepProxy.position.set(-7.03, 4.02, 0.18);
  bedSleepProxy.userData.interactId = 'master_bed';
  scene.add(bedSleepProxy); raycastTargets.push(bedSleepProxy);
  interactables.set('master_bed', { id: 'master_bed', type: 'bed_sleep', ref: { id: 'master_bed', proxy: bedSleepProxy }, range: 2.55, enabled: false });

  for (const pk of WORLD_MANIFEST.pickups) {
    const grp = new THREE.Group();
    grp.position.set(...pk.pos);
    if (pk.type === 'flashlight') {
      const body = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.032, 0.028, 0.24, 12)), mats.metalDark);
      body.rotation.z = Math.PI / 2;
      const head = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.044, 0.034, 0.06, 12)), mats.brass);
      head.rotation.z = Math.PI / 2; head.position.x = 0.13;
      const lensHint = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CircleGeometry(0.034, 10)), mats.bulbOn);
      lensHint.rotation.y = Math.PI / 2; lensHint.position.x = 0.162;
      grp.add(body, head, lensHint);
    } else if (pk.type === 'key') {
      const bow = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.TorusGeometry(0.040, 0.012, 8, 14)), mats.keyGlow);
      bow.rotation.x = Math.PI / 2; bow.position.x = -0.055;
      const blade = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.13, 0.014, 0.024)), mats.keyGlow);
      blade.position.x = 0.03;
      grp.add(bow, blade);
    } else if (pk.type === 'hammer') {
      const hShaft = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.016, 0.020, 0.34, 10)), mats.woodWarm);
      hShaft.rotation.z = Math.PI / 2;
      const hHead = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.042, 0.036, 0.13)), mats.metalRust);
      hHead.position.set(0.14, 0, 0.01);
      const hClaw = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.ConeGeometry(0.022, 0.065, 6)), mats.keyGlow);
      hClaw.rotation.x = -Math.PI * 0.62; hClaw.position.set(0.14, 0, -0.07);
      grp.add(hShaft, hHead, hClaw);
    } else {
      const cell = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.085, 10)), mats.battBody);
      cell.rotation.z = Math.PI / 2;
      const cap = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.010, 0.010, 0.012, 8)), mats.brass);
      cap.rotation.z = Math.PI / 2; cap.position.x = 0.046;
      grp.add(cell, cap);
    }
    const hitProxy = new THREE.Mesh(
      ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.32, 0.22, 0.32)),
      sharedProxyMat
    );
    hitProxy.userData.interactId = pk.id;
    grp.add(hitProxy); scene.add(grp);
    raycastTargets.push(hitProxy);
    const obj = { ...pk, group: grp, hitProxy, collected: false };
    pickupsMap.set(pk.id, obj);
    interactables.set(pk.id, { id: pk.id, type: 'pickup', ref: obj, range: 2.35, enabled: true });
  }

  for (const nt of WORLD_MANIFEST.notes) {
    const grp = new THREE.Group();
    grp.position.set(...nt.pos);
    grp.rotation.y = ((nt.pos[0] * 1.7 + nt.pos[2]) % 1) * 0.6 - 0.3;
    const sheet = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.24, 0.008, 0.30)), mats.paper);
    sheet.userData.interactId = nt.id;
    const proxy = new THREE.Mesh(
      ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.34, 0.16, 0.38)),
      sharedProxyMat
    );
    proxy.userData.interactId = nt.id;
    grp.add(sheet, proxy); scene.add(grp);
    raycastTargets.push(proxy);
    interactables.set(nt.id, { id: nt.id, type: 'note', ref: nt, range: 2.35, enabled: true });
  }

  /* ==========================================================================
   * 9. 15 CEILING FIXTURES (INCL. SWINGING BASEMENT PENDULUM BULB) & 7-LIGHT POOL
   * ========================================================================== */
  let basementPendulum = null;
  const shadeGeo = ResourceRegistry.trackGeo(new THREE.ConeGeometry(0.20, 0.12, 14, 1, true));
  for (const fx of WORLD_MANIFEST.fixtures) {
    const isCool = fx.type === 'fluorescent' || fx.id === 'L_BATH';
    const haloMat = ResourceRegistry.trackMat(new THREE.SpriteMaterial({
      map: isCool ? mats.haloCoolTex : mats.haloWarmTex,
      color: fx.color, transparent: true, opacity: 0.42,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    const halo = new THREE.Sprite(haloMat);
    halo.scale.set(fx.type === 'fluorescent' ? 1.55 : 0.72, fx.type === 'fluorescent' ? 0.65 : 0.72, 1);

    if (fx.swinging) {
      const piv = new THREE.Group();
      piv.position.set(...fx.anchor);
      const cord = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.011, 0.011, fx.cordLen, 6)), mats.metalDark);
      cord.position.y = -fx.cordLen * 0.5;
      const shade = new THREE.Mesh(shadeGeo, mats.metalRust);
      shade.position.y = -fx.cordLen + 0.05;
      const bulb = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.055, 10, 8)), mats.bulbOn);
      bulb.position.y = -fx.cordLen;
      halo.position.y = -fx.cordLen;
      piv.add(cord, shade, bulb, halo);
      scene.add(piv);
      const fxObj = { ...fx, posVec: new THREE.Vector3(...fx.pos), bulb, halo, dipMul: 1.0, pivot: piv, thetaX: 0.06, thetaZ: 0.04, omegaX: 0.18, omegaZ: -0.10 };
      basementPendulum = fxObj;
      fixtureMeshes.push(fxObj);
    } else if (fx.type === 'fluorescent') {
      const ceilY = fx.id === 'L_GARAGE' ? 3.38 : 3.18;
      const housing = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(1.30, 0.08, 0.22)), mats.metalDark);
      housing.position.set(fx.pos[0], ceilY - 0.06, fx.pos[2]);
      const bulb = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.BoxGeometry(1.18, 0.05, 0.12)), mats.fluorOn);
      bulb.position.set(fx.pos[0], ceilY - 0.12, fx.pos[2]);
      halo.position.set(fx.pos[0], ceilY - 0.14, fx.pos[2]);
      scene.add(housing, bulb, halo);
      fixtureMeshes.push({ ...fx, posVec: new THREE.Vector3(...fx.pos), bulb, halo, dipMul: 1.0 });
    } else {
      const ceilY = fx.floor === -1 ? -0.20 : (fx.floor === 0 ? 3.18 : (fx.floor === 2 ? (9.78 - Math.abs(fx.pos[0]) * Math.tan(0.22)) : 6.70));
      const cordLen = Math.max(0.12, ceilY - fx.pos[1]);
      const cord = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.CylinderGeometry(0.012, 0.012, cordLen, 6)), mats.metalDark);
      cord.position.set(fx.pos[0], fx.pos[1] + cordLen * 0.5, fx.pos[2]);
      const shade = new THREE.Mesh(shadeGeo, fx.floor === -1 ? mats.metalRust : mats.lampShade);
      shade.position.set(fx.pos[0], fx.pos[1] + 0.055, fx.pos[2]);
      const bulb = new THREE.Mesh(ResourceRegistry.trackGeo(new THREE.SphereGeometry(0.055, 10, 8)), mats.bulbOn);
      bulb.position.set(...fx.pos);
      halo.position.set(...fx.pos);
      scene.add(cord, shade, bulb, halo);
      fixtureMeshes.push({ ...fx, posVec: new THREE.Vector3(...fx.pos), bulb, halo, dipMul: 1.0 });
    }
  }

  const hemiLight = new THREE.HemisphereLight(0x415e75, 0x1a1510, 0.42);
  scene.add(hemiLight);

  const moonDirLight = new THREE.DirectionalLight(0x5b86a3, 0.52);
  moonDirLight.position.set(-22, 28, 16);
  moonDirLight.castShadow = false;
  scene.add(moonDirLight);

  const flashlightSpot = new THREE.SpotLight(0xffe9c4, 0.0, 23.5, 0.43, 0.48, 1.45);
  flashlightSpot.castShadow = true;
  flashlightSpot.shadow.mapSize.set(1024, 1024);
  flashlightSpot.shadow.camera.near = 0.15;
  flashlightSpot.shadow.camera.far = 23.5;
  flashlightSpot.shadow.bias = -0.0004;
  flashlightSpot.shadow.normalBias = 0.018;
  ResourceRegistry.trackDisp(flashlightSpot.shadow);
  scene.add(flashlightSpot);
  scene.add(flashlightSpot.target);

  // Strictly 4 pooled PointLights -> total scene lights === 7 (<=2 shadow casters!)
  const tungstenPool = [];
  for (let i = 0; i < 4; i++) {
    const pl = new THREE.PointLight(0xffaa52, 0, 11.5, 1.80);
    pl.castShadow = (i === 0);
    if (i === 0) {
      pl.shadow.mapSize.set(512, 512);
      pl.shadow.bias = -0.0008;
      pl.shadow.normalBias = 0.022;
      ResourceRegistry.trackDisp(pl.shadow);
    }
    scene.add(pl);
    tungstenPool.push(pl);
  }

  /* ==========================================================================
   * 10. EXTERIOR STORM NIGHT BACKDROP, MOON, PINE FOREST, RAIN & DUST
   * ========================================================================== */
  const ground = new THREE.Mesh(
    ResourceRegistry.trackGeo(new THREE.PlaneGeometry(110, 110)),
    ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x0b1214, roughness: 0.95 }))
  );
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.22;
  scene.add(ground);

  const moonDisc = new THREE.Mesh(
    ResourceRegistry.trackGeo(new THREE.CircleGeometry(2.6, 20)),
    ResourceRegistry.trackMat(new THREE.MeshBasicMaterial({ color: 0xb7d4e8, fog: false }))
  );
  moonDisc.position.set(-30, 24, -28); moonDisc.lookAt(0, 3, 0);
  scene.add(moonDisc);

  const pineGeo = ResourceRegistry.trackGeo(new THREE.ConeGeometry(1.9, 10.0, 6));
  const pineMat = ResourceRegistry.trackMat(new THREE.MeshStandardMaterial({ color: 0x0a1314, roughness: 0.96 }));
  const pineCount = 36;
  const pines = ResourceRegistry.trackDisp(new THREE.InstancedMesh(pineGeo, pineMat, pineCount));
  const randTree = mulberry32(404);
  for (let i = 0; i < pineCount; i++) {
    const ang = (i / pineCount) * Math.PI * 2 + (randTree() - 0.5) * 0.14;
    const rad = 21.0 + randTree() * 12.0;
    FramePool.m4[0].makeTranslation(Math.cos(ang) * rad + 3.0, 4.0 + randTree() * 2.5, Math.sin(ang) * rad);
    pines.setMatrixAt(i, FramePool.m4[0]);
  }
  pines.instanceMatrix.needsUpdate = true;
  scene.add(pines);

  // 420 exterior rain streaks (strictly outside expanded house+garage footprint X[-9.4,+17.0], Z[-7.9,+7.9])
  const rainCount = 420;
  const rainGeo = ResourceRegistry.trackGeo(new THREE.BoxGeometry(0.015, 0.58, 0.015));
  const rainMat = ResourceRegistry.trackMat(new THREE.MeshBasicMaterial({ color: 0x9ec0d9, transparent: true, opacity: 0.36 }));
  const rainMesh = ResourceRegistry.trackDisp(new THREE.InstancedMesh(rainGeo, rainMat, rainCount));
  const rainPos = new Float32Array(rainCount * 3);
  const randRain = mulberry32(808);
  const respawnRain = (idx, randY) => {
    const side = idx & 3;
    let rx, rz;
    if (side === 0) { rx = -16.0 + randRain() * 6.4; rz = -15.0 + randRain() * 30.0; }
    else if (side === 1) { rx = 17.2 + randRain() * 6.4; rz = -15.0 + randRain() * 30.0; }
    else if (side === 2) { rx = -16.0 + randRain() * 39.6; rz = -15.0 + randRain() * 6.9; }
    else { rx = -16.0 + randRain() * 39.6; rz = 8.1 + randRain() * 6.9; }
    rainPos[idx * 3] = rx;
    rainPos[idx * 3 + 1] = randY ? randRain() * 11.0 : 10.5 + randRain() * 2.0;
    rainPos[idx * 3 + 2] = rz;
  };
  for (let i = 0; i < rainCount; i++) respawnRain(i, true);
  scene.add(rainMesh);

  // 320 floating interior dust motes across Basement, Ground, Annexes & Floor 2
  const dustCount = 320;
  const dustArr = new Float32Array(dustCount * 3);
  const randDust = mulberry32(202);
  for (let i = 0; i < dustCount; i++) {
    const pick = i % 5;
    if (pick === 0) { // Basement dust
      dustArr[i * 3] = -8.5 + randDust() * 10.6;
      dustArr[i * 3 + 1] = -2.95 + randDust() * 2.5;
      dustArr[i * 3 + 2] = -7.0 + randDust() * 9.5;
    } else if (pick === 1) { // Garage & Laundry dust
      dustArr[i * 3] = 9.2 + randDust() * 7.0;
      dustArr[i * 3 + 1] = 0.25 + randDust() * 2.8;
      dustArr[i * 3 + 2] = -7.0 + randDust() * 14.0;
    } else { // Core House F1 + F2
      dustArr[i * 3] = (randDust() * 2 - 1) * 8.5;
      dustArr[i * 3 + 1] = 0.25 + randDust() * 6.1;
      dustArr[i * 3 + 2] = (randDust() * 2 - 1) * 7.0;
    }
  }
  const dustGeo = ResourceRegistry.trackGeo(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustArr, 3));
  const dustMat = ResourceRegistry.trackMat(new THREE.PointsMaterial({
    map: mats.dustSprite, size: 0.065, transparent: true, opacity: 0.20,
    blending: THREE.AdditiveBlending, depthWrite: false
  }));
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  scene.add(dustPoints);

  // Flush all batched static box buckets into merged per-material meshes (~75% fewer draw calls!)
  let batchedBoxesMerged = 0;
  for (const bucket of staticBatchBuckets.values()) {
    if (bucket.geos.length === 0) continue;
    batchedBoxesMerged += bucket.geos.length;
    const mergedGeo = mergeBoxGeos(bucket.geos);
    const mesh = new THREE.Mesh(mergedGeo, bucket.mat);
    mesh.castShadow = bucket.castSh;
    mesh.receiveShadow = bucket.recvSh;
    scene.add(mesh);
    if (bucket.rc) raycastTargets.push(mesh);
    if (bucket.lb) losBlockers.push(mesh);
  }
  staticBatchBuckets.clear();

  return {
    colliders, raycastTargets, losBlockers, interactables,
    doorsMap, doorsList, windowsList, drawersList, curtainsList,
    paintingsList, pickupsMap, fixtureMeshes, exitBoltMeshes, exitPlankMeshes, lightSwitches, bedSleepProxy,
    basementPendulum, washerObj, garageGateObj, emberSprite,
    clockHand, clockHourPivot, crtScreen, radioDialMat, batchedBoxesMerged,
    lights: { hemiLight, moonDirLight, flashlightSpot, tungstenPool },
    fx: { rainMesh, rainPos, rainCount, respawnRain, dustPoints, dustArr, dustCount }
  };
}


export { buildHouseWorld };
