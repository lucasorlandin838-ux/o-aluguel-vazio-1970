import { FLOOR_MASK, WORLD_MANIFEST, clamp, FramePool } from './manifest.js';

/* ============================================================================
 * SECTION 6: PHYSICS, DUAL-STAIR SOLVER (F1<->F2 & F1<->BASEMENT) & RAYCAST
 * ============================================================================ */
function stairY(z) {
  const st = WORLD_MANIFEST.stairwell;
  return clamp((st.zBot - z) / st.run, 0.0, 1.0) * st.rise;
}

function cellarStairY(z) {
  const cst = WORLD_MANIFEST.cellarStair;
  return clamp((z - cst.zTop) / cst.run, 0.0, 1.0) * (-cst.rise);
}

function atticStairY(z) {
  const ast = WORLD_MANIFEST.atticStair;
  return 3.50 + clamp((ast.zBot - z) / ast.run, 0.0, 1.0) * ast.rise;
}

// Strictly separated hysteresis bands for ALL 3 STAIRCASES (Cellar, Main F1<->F2, Attic F2<->Sótão)!
const _stepZoneOut = { zone: 'FLOOR_1', y: 0.0 };
function stepElevationZone(px, pz, currentY, zone, out = _stepZoneOut) {
  const inMainX = (px >= -2.65 && px <= -0.05);
  const inCellarX = (px >= -4.85 && px <= -2.90);
  const inAtticX = (px >= -0.82 && px <= 0.82);

  if (zone === 'FLOOR_1') {
    if (inMainX && pz <= 0.98 && pz >= 0.15 && currentY <= 0.45 && currentY >= -0.45) {
      out.zone = 'STAIRWELL'; out.y = stairY(pz); return out;
    }
    if (inCellarX && pz >= -5.68 && pz <= -4.90 && currentY <= 0.45 && currentY >= -0.45) {
      out.zone = 'CELLAR_STAIR'; out.y = cellarStairY(pz); return out;
    }
    out.zone = 'FLOOR_1'; out.y = 0.0; return out;
  }
  if (zone === 'FLOOR_2') {
    const sy = stairY(pz);
    if (inMainX && pz >= -4.76 && pz <= -3.80 && Math.abs(currentY - sy) <= 0.65) {
      out.zone = 'STAIRWELL'; out.y = sy; return out;
    }
    if (inAtticX && pz <= 6.48 && pz >= 5.75 && Math.abs(currentY - 3.50) <= 0.45) {
      out.zone = 'ATTIC_STAIR'; out.y = atticStairY(pz); return out;
    }
    out.zone = 'FLOOR_2'; out.y = 3.50; return out;
  }
  if (zone === 'ATTIC') {
    const ay = atticStairY(pz);
    if (inAtticX && pz >= 2.74 && pz <= 3.50 && Math.abs(currentY - ay) <= 0.65) {
      out.zone = 'ATTIC_STAIR'; out.y = ay; return out;
    }
    out.zone = 'ATTIC'; out.y = 7.00; return out;
  }
  if (zone === 'ATTIC_STAIR') {
    if (pz >= 6.54) { out.zone = 'FLOOR_2'; out.y = 3.50; return out; }
    if (pz <= 2.66) { out.zone = 'ATTIC'; out.y = 7.00; return out; }
    out.zone = 'ATTIC_STAIR'; out.y = atticStairY(pz); return out;
  }
  if (zone === 'BASEMENT') {
    const cy = cellarStairY(pz);
    if (inCellarX && pz <= -1.64 && pz >= -2.40 && Math.abs(currentY - cy) <= 0.65) {
      out.zone = 'CELLAR_STAIR'; out.y = cy; return out;
    }
    out.zone = 'BASEMENT'; out.y = -3.20; return out;
  }
  if (zone === 'CELLAR_STAIR') {
    if (pz <= -5.74) { out.zone = 'FLOOR_1'; out.y = 0.0; return out; }
    if (pz >= -1.56) { out.zone = 'BASEMENT'; out.y = -3.20; return out; }
    out.zone = 'CELLAR_STAIR'; out.y = cellarStairY(pz); return out;
  }
  if (pz >= 1.04) { out.zone = 'FLOOR_1'; out.y = 0.0; return out; }
  if (pz <= -4.84) { out.zone = 'FLOOR_2'; out.y = 3.50; return out; }
  out.zone = 'STAIRWELL'; out.y = stairY(pz); return out;
}

function zoneToMask(zone) {
  if (zone === 'FLOOR_1') return FLOOR_MASK.FLOOR_1;
  if (zone === 'FLOOR_2') return FLOOR_MASK.FLOOR_2;
  if (zone === 'ATTIC') return FLOOR_MASK.ATTIC;
  if (zone === 'ATTIC_STAIR') return FLOOR_MASK.ATTIC_STAIR;
  if (zone === 'BASEMENT') return FLOOR_MASK.BASEMENT;
  if (zone === 'CELLAR_STAIR') return FLOOR_MASK.CELLAR_STAIR;
  return FLOOR_MASK.STAIR;
}

function doorLeafPenetrationSq(px, pz, radius, d, angle) {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const bx = d.baseDir[0], bz = d.baseDir[1];
  const ux = bx * ca + bz * sa;
  const uz = -bx * sa + bz * ca;
  const nx = -uz, nz = ux;
  const halfL = d.width * 0.5, hT = 0.04;
  const cx = d.hinge[0] + ux * halfL;
  const cz = d.hinge[2] + uz * halfL;
  const rx = px - cx, rz = pz - cz;
  const lu = clamp(rx * ux + rz * uz, -halfL, halfL);
  const ln = clamp(rx * nx + rz * nz, -hT, hT);
  const qx = cx + ux * lu + nx * ln;
  const qz = cz + uz * lu + nz * ln;
  const vx = px - qx, vz = pz - qz;
  return vx * vx + vz * vz;
}

function resolveCircleCollisions(pos, feetY, headTopY, floorZone, radius, colliders, doorsList) {
  const activeMask = zoneToMask(floorZone);
  const r2 = radius * radius;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (!b.enabled || (b.floorMask & activeMask) === 0) continue;
      if (feetY >= b.maxY - 0.05 || headTopY <= b.minY + 0.05) continue;
      const cx = clamp(pos.x, b.minX, b.maxX);
      const cz = clamp(pos.z, b.minZ, b.maxZ);
      const dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < r2) {
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          pos.x += (dx / d) * (radius - d);
          pos.z += (dz / d) * (radius - d);
        } else {
          const penL = pos.x - b.minX, penR = b.maxX - pos.x;
          const penN = pos.z - b.minZ, penS = b.maxZ - pos.z;
          const m = Math.min(penL, penR, penN, penS);
          if (m === penL) pos.x = b.minX - radius;
          else if (m === penR) pos.x = b.maxX + radius;
          else if (m === penN) pos.z = b.minZ - radius;
          else pos.z = b.maxZ + radius;
        }
      }
    }
    for (let i = 0; i < doorsList.length; i++) {
      const d = doorsList[i];
      if (d.ignoreCollision || (d.floorMask & activeMask) === 0) continue;
      const a = d.angle;
      const ca = Math.cos(a), sa = Math.sin(a);
      const bx = d.baseDir[0], bz = d.baseDir[1];
      const ux = bx * ca + bz * sa;
      const uz = -bx * sa + bz * ca;
      const nx = -uz, nz = ux;
      const halfL = d.width * 0.5, hT = 0.04;
      const cx = d.hinge[0] + ux * halfL;
      const cz = d.hinge[2] + uz * halfL;
      const rx = pos.x - cx, rz = pos.z - cz;
      const lu = clamp(rx * ux + rz * uz, -halfL, halfL);
      const ln = clamp(rx * nx + rz * nz, -hT, hT);
      const qx = cx + ux * lu + nx * ln;
      const qz = cz + uz * lu + nz * ln;
      const vx = pos.x - qx, vz = pos.z - qz;
      const d2 = vx * vx + vz * vz;
      if (d2 < r2) {
        if (d2 > 1e-10) {
          const dist = Math.sqrt(d2);
          pos.x += (vx / dist) * (radius - dist);
          pos.z += (vz / dist) * (radius - dist);
        } else {
          const sgn = (rx * nx + rz * nz) >= 0 ? 1 : -1;
          pos.x += nx * sgn * (radius + hT);
          pos.z += nz * sgn * (radius + hT);
        }
      }
    }
  }
}

const STAIRWELL_ROOM = Object.freeze({ id: 'STAIRWELL', label: 'ESCADA PRINCIPAL', surface: 'wood', floor: 0 });
const CELLAR_STAIR_ROOM = Object.freeze({ id: 'CELLAR_STAIR', label: 'ESCADA DO PORÃO', surface: 'concrete', floor: -1 });
const ATTIC_STAIR_ROOM = Object.freeze({ id: 'ATTIC_STAIR', label: 'ESCADA DO SÓTÃO', surface: 'wood', floor: 2 });
const FLOOR_M1_FALLBACK = Object.freeze({ id: 'BASEMENT', label: 'PORÃO ÚMIDO', surface: 'concrete', floor: -1 });
const FLOOR_0_FALLBACK = Object.freeze({ id: 'HOUSE', label: 'TÉRREO', surface: 'wood', floor: 0 });
const FLOOR_1_FALLBACK = Object.freeze({ id: 'HOUSE', label: '2º ANDAR', surface: 'wood', floor: 1 });
const FLOOR_2_FALLBACK = Object.freeze({ id: 'ATTIC', label: 'SÓTÃO', surface: 'wood', floor: 2 });
const _roomOut = { id: 'FOYER', label: 'HALL DE ENTRADA', surface: 'wood', floor: 0 };

function getRoomAt(x, y, z) {
  if (x >= -2.65 && x <= -0.05 && z >= -4.85 && z <= 1.05 && y > 0.12 && y < 3.40) return STAIRWELL_ROOM;
  if (x >= -5.05 && x <= -2.75 && z >= -5.75 && z <= -1.55 && y < -0.10 && y > -3.10) return CELLAR_STAIR_ROOM;
  if (x >= -0.92 && x <= 0.92 && z >= 2.65 && z <= 6.55 && y > 3.65 && y < 6.88) return ATTIC_STAIR_ROOM;
  const fl = y < -1.5 ? -1 : (y >= 6.4 ? 2 : (y >= 2.9 ? 1 : 0));
  let base = fl === -1 ? FLOOR_M1_FALLBACK : (fl === 2 ? FLOOR_2_FALLBACK : (fl === 1 ? FLOOR_1_FALLBACK : FLOOR_0_FALLBACK));
  for (let i = 0; i < WORLD_MANIFEST.rooms.length; i++) {
    const r = WORLD_MANIFEST.rooms[i];
    if (r.floor === fl && x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) { base = r; break; }
  }
  _roomOut.id = base.id; _roomOut.label = base.label; _roomOut.surface = base.surface; _roomOut.floor = base.floor;
  if (fl === 0 || fl === 1) {
    const rugs = WORLD_MANIFEST.rugs;
    for (let i = 0; i < rugs.length; i++) {
      const rg = rugs[i];
      if (rg.floor === fl && x >= rg.minX && x <= rg.maxX && z >= rg.minZ && z <= rg.maxZ) {
        _roomOut.surface = 'carpet'; break;
      }
    }
  }
  return _roomOut;
}

const _hoverResult = { entry: null, distance: 0 };
function resolveInteractableTarget(camera, isCrouched, raycastTargets, interactables) {
  FramePool.hits.length = 0;
  FramePool.ray.near = 0.05;
  FramePool.ray.far = isCrouched ? 2.15 : 2.38;
  FramePool.ray.setFromCamera(FramePool.ndc, camera);
  FramePool.ray.intersectObjects(raycastTargets, false, FramePool.hits);
  if (FramePool.hits.length === 0) return null;
  const first = FramePool.hits[0];
  const id = first.object.userData && first.object.userData.interactId;
  if (!id) return null;
  const entry = interactables.get(id);
  if (!entry || !entry.enabled || first.distance > entry.range) return null;
  _hoverResult.entry = entry;
  _hoverResult.distance = first.distance;
  return _hoverResult;
}

// Zero-allocation LOS check reused by StalkerAI & ShadowApparitionSystem
function hasUnobstructedLOS(fromPos, toPos, losBlockers) {
  const dir = FramePool.v3[19].copy(toPos).sub(fromPos);
  const dist = dir.length();
  if (dist < 0.05) return true;
  dir.divideScalar(dist);
  FramePool.ray.near = 0.05;
  FramePool.ray.far = dist - 0.05;
  FramePool.ray.set(fromPos, dir);
  FramePool.losHits.length = 0;
  FramePool.ray.intersectObjects(losBlockers, false, FramePool.losHits);
  return FramePool.losHits.length === 0;
}


export { stairY, cellarStairY, atticStairY, stepElevationZone, zoneToMask, doorLeafPenetrationSq, resolveCircleCollisions, getRoomAt, resolveInteractableTarget, hasUnobstructedLOS };
