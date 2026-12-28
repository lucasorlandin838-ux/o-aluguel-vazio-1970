import * as THREE from './three.js';

/* ============================================================================
 * SECTION 1: CANONICAL IMMUTABLE WORLD_MANIFEST (3-LEVEL EXPANDED HOUSE)
 * ============================================================================ */
const FLOOR_MASK = Object.freeze({
  FLOOR_1: 1,
  FLOOR_2: 2,
  STAIR: 4,
  BASEMENT: 8,
  CELLAR_STAIR: 16,
  ATTIC: 32,
  ATTIC_STAIR: 64,
  ALL: 127
});

const WORLD_MANIFEST = Object.freeze({
  bounds: {
    minX: -9.00, maxX: 16.60, minZ: -7.50, maxZ: 7.50,
    baseFloor: -3.20, baseCeil: -0.20,
    f1Floor: 0.00, f1Ceil: 3.20, garageCeil: 3.40,
    f2Floor: 3.50, f2Ceil: 6.70,
    atticFloor: 7.00, atticCeil: 9.85
  },
  player: {
    radius: 0.36, standEye: 1.62, standTop: 1.78, crouchEye: 0.96, crouchTop: 1.15,
    walkSpeed: 3.15, sprintSpeed: 5.20, crouchSpeed: 1.78,
    spawn: { x: -5.45, y: 3.50, z: 0.30, yaw: 1.28, pitch: -0.14 }
  },
  stairwell: {
    minX: -2.60, maxX: -0.10, zBot: 1.00, zTop: -4.80, run: 5.80, rise: 3.50, steps: 14,
    cutoutMinX: -2.60, cutoutMaxX: -0.10, cutoutMinZ: -4.80, cutoutMaxZ: 1.20
  },
  cellarStair: {
    minX: -5.00, maxX: -2.80, zTop: -5.70, zBot: -1.60, run: 4.10, rise: 3.20, steps: 15,
    cutoutMinX: -5.00, cutoutMaxX: -2.80, cutoutMinZ: -5.70, cutoutMaxZ: -1.60
  },
  atticStair: {
    minX: -0.85, maxX: 0.85, zBot: 6.50, zTop: 2.70, run: 3.80, rise: 3.50, steps: 14,
    cutoutMinX: -0.95, cutoutMaxX: 0.95, cutoutMinZ: 2.65, cutoutMaxZ: 6.55
  },
  rooms: [
    // Piso -1 (Porão)
    { id: 'BASEMENT_LOCKER', label: 'ARMÁRIO DO PORÃO', floor: -1, minX: 1.40, maxX: 2.60, minZ: -2.15, maxZ: -0.65, surface: 'concrete' },
    { id: 'BASEMENT', label: 'PORÃO ÚMIDO', floor: -1, minX: -9.00, maxX: 2.60, minZ: -7.50, maxZ: 3.00, surface: 'concrete' },
    // Piso 0 (Térreo + Lavanderia + Garagem)
    { id: 'FOYER', label: 'HALL DE ENTRADA', floor: 0, minX: -2.60, maxX: 2.60, minZ: 2.50, maxZ: 7.50, surface: 'wood' },
    { id: 'LIVING', label: 'SALA DE ESTAR', floor: 0, minX: -9.00, maxX: -2.60, minZ: -1.50, maxZ: 7.50, surface: 'wood' },
    { id: 'CELLAR_LANDING', label: 'ENTRADA DO PORÃO', floor: 0, minX: -5.00, maxX: -2.60, minZ: -7.50, maxZ: -1.50, surface: 'concrete' },
    { id: 'BACK_HALL', label: 'CORREDOR TÉRREO', floor: 0, minX: -2.60, maxX: 2.60, minZ: -7.50, maxZ: 2.50, surface: 'wood' },
    { id: 'KITCHEN', label: 'COZINHA', floor: 0, minX: 2.60, maxX: 9.00, minZ: -7.50, maxZ: 1.50, surface: 'tile' },
    { id: 'DINING', label: 'SALA DE JANTAR', floor: 0, minX: 2.60, maxX: 9.00, minZ: 1.50, maxZ: 7.50, surface: 'wood' },
    { id: 'LAUNDRY', label: 'LAVANDERIA', floor: 0, minX: 9.00, maxX: 13.80, minZ: -7.50, maxZ: -1.50, surface: 'tile' },
    { id: 'GARAGE', label: 'GARAGEM', floor: 0, minX: 9.00, maxX: 16.60, minZ: -1.50, maxZ: 7.50, surface: 'concrete' },
    // Piso 1 (2º Andar)
    { id: 'UPPER_HALL', label: 'CORREDOR SUPERIOR', floor: 1, minX: -2.60, maxX: 2.60, minZ: -7.50, maxZ: 7.50, surface: 'wood' },
    { id: 'MASTER_CLOSET', label: 'CLOSET DO QUARTO', floor: 1, minX: -9.00, maxX: -7.20, minZ: 5.50, maxZ: 7.50, surface: 'wood' },
    { id: 'MASTER', label: 'QUARTO PRINCIPAL', floor: 1, minX: -9.00, maxX: -2.60, minZ: -1.00, maxZ: 7.50, surface: 'wood' },
    { id: 'STUDY_CLOSET', label: 'ARMÁRIO DO ESCRITÓRIO', floor: 1, minX: 7.30, maxX: 9.00, minZ: 5.50, maxZ: 7.50, surface: 'wood' },
    { id: 'STUDY', label: 'ESCRITÓRIO', floor: 1, minX: 2.60, maxX: 9.00, minZ: -1.00, maxZ: 7.50, surface: 'wood' },
    { id: 'BATHROOM', label: 'BANHEIRO', floor: 1, minX: 2.60, maxX: 9.00, minZ: -7.50, maxZ: -1.00, surface: 'tile' },
    // Piso 2 (Sótão!)
    { id: 'ATTIC', label: 'SÓTÃO', floor: 2, minX: -6.00, maxX: 6.00, minZ: -6.20, maxZ: 7.00, surface: 'wood' }
  ],
  doors: [
    // Ground Floor & Annexes (8 doors)
    { id: 'D_F1_EXIT', name: 'Front Exit Door', floor: 0, floorMask: FLOOR_MASK.FLOOR_1, isExit: true, isCloset: false, isCellar: false, latchable: false, width: 1.25, height: 2.38, center: [0.00, 0.00, 7.50], hinge: [-0.625, 0.00, 7.50], baseDir: [1, 0], openAngle: -1.4835, mat: 'mahogany' },
    { id: 'D_F1_FOYER_LIVING', name: 'Living Room Door', floor: 0, floorMask: FLOOR_MASK.FLOOR_1, isExit: false, isCloset: false, isCellar: false, latchable: true, width: 1.24, height: 2.35, center: [-2.60, 0.00, 4.20], hinge: [-2.60, 0.00, 3.58], baseDir: [0, 1], openAngle: -1.658, mat: 'mahogany' },
    { id: 'D_F1_FOYER_DINING', name: 'Dining Room Door', floor: 0, floorMask: FLOOR_MASK.FLOOR_1, isExit: false, isCloset: false, isCellar: false, latchable: true, width: 1.24, height: 2.35, center: [2.60, 0.00, 4.60], hinge: [2.60, 0.00, 3.98], baseDir: [0, 1], openAngle: 1.658, mat: 'mahogany' },
    { id: 'D_F1_HALL_KITCHEN', name: 'Kitchen Door', floor: 0, floorMask: FLOOR_MASK.FLOOR_1, isExit: false, isCloset: false, isCellar: false, latchable: true, width: 1.30, height: 2.35, center: [2.60, 0.00, -1.20], hinge: [2.60, 0.00, -1.85], baseDir: [0, 1], openAngle: 1.658, mat: 'mahogany' },
    { id: 'D_F1_KIT_LAUNDRY', name: 'Laundry Room Door', floor: 0, floorMask: FLOOR_MASK.FLOOR_1, isExit: false, isCloset: false, isCellar: false, latchable: true, width: 1.20, height: 2.35, center: [9.00, 0.00, -4.20], hinge: [9.00, 0.00, -4.80], baseDir: [0, 1], openAngle: 1.658, mat: 'mahogany' },
    { id: 'D_F1_LAUNDRY_GARAGE', name: 'Garage Interior Door', floor: 0, floorMask: FLOOR_MASK.FLOOR_1, isExit: false, isCloset: false, isCellar: false, latchable: true, width: 1.20, height: 2.35, center: [11.25, 0.00, -1.50], hinge: [10.65, 0.00, -1.50], baseDir: [1, 0], openAngle: -1.658, mat: 'cellar' },
    { id: 'D_F1_DINING_GARAGE', name: 'Garage Side Door', floor: 0, floorMask: FLOOR_MASK.FLOOR_1, isExit: false, isCloset: false, isCellar: false, latchable: true, width: 1.20, height: 2.35, center: [9.00, 0.00, 4.60], hinge: [9.00, 0.00, 4.00], baseDir: [0, 1], openAngle: 1.658, mat: 'cellar' },
    { id: 'D_F1_CELLAR', name: 'Heavy Cellar Door', floor: 0, floorMask: FLOOR_MASK.FLOOR_1, isExit: false, isCloset: false, isCellar: true, startsBolted: true, latchable: true, width: 1.20, height: 2.32, center: [-2.60, 0.00, -6.20], hinge: [-2.60, 0.00, -6.80], baseDir: [0, 1], openAngle: 1.58, mat: 'cellar' },
    // Upper Floor (5 doors incl. 2 closets)
    { id: 'D_F2_HALL_MASTER', name: 'Master Bedroom Door', floor: 1, floorMask: FLOOR_MASK.FLOOR_2, isExit: false, isCloset: false, isCellar: false, latchable: true, width: 1.24, height: 2.35, center: [-2.60, 3.50, 2.60], hinge: [-2.60, 3.50, 1.98], baseDir: [0, 1], openAngle: -1.658, mat: 'mahogany' },
    { id: 'D_F2_HALL_STUDY', name: 'Study Door', floor: 1, floorMask: FLOOR_MASK.FLOOR_2, isExit: false, isCloset: false, isCellar: false, latchable: true, width: 1.24, height: 2.35, center: [2.60, 3.50, 2.60], hinge: [2.60, 3.50, 1.98], baseDir: [0, 1], openAngle: 1.658, mat: 'mahogany' },
    { id: 'D_F2_HALL_BATH', name: 'Bathroom Door', floor: 1, floorMask: FLOOR_MASK.FLOOR_2, isExit: false, isCloset: false, isCellar: false, latchable: true, width: 1.20, height: 2.35, center: [2.60, 3.50, -3.40], hinge: [2.60, 3.50, -4.00], baseDir: [0, 1], openAngle: 1.658, mat: 'mahogany' },
    { id: 'C_F2_MASTER', name: 'Master Closet', floor: 1, floorMask: FLOOR_MASK.FLOOR_2, isExit: false, isCloset: true, isCellar: false, closetId: 'master_closet', latchable: false, width: 1.20, height: 2.25, center: [-7.20, 3.50, 6.40], hinge: [-7.20, 3.50, 7.00], baseDir: [0, -1], openAngle: -1.309, mat: 'slat', interiorPos: [-8.10, 3.50, 6.40], safeExitPos: [-6.35, 3.50, 6.25], hideYaw: -Math.PI / 2 },
    { id: 'C_F2_STUDY', name: 'Study Wardrobe', floor: 1, floorMask: FLOOR_MASK.FLOOR_2, isExit: false, isCloset: true, isCellar: false, closetId: 'study_closet', latchable: false, width: 1.20, height: 2.25, center: [7.30, 3.50, 6.40], hinge: [7.30, 3.50, 7.00], baseDir: [0, -1], openAngle: 1.309, mat: 'slat', interiorPos: [8.15, 3.50, 6.40], safeExitPos: [6.45, 3.50, 6.25], hideYaw: Math.PI / 2 },
    // Basement Hideout Iron Locker (1 door)
    { id: 'C_B_LOCKER', name: 'Basement Iron Locker', floor: -1, floorMask: FLOOR_MASK.BASEMENT, isExit: false, isCloset: true, isCellar: false, closetId: 'basement_locker', latchable: false, width: 1.16, height: 2.20, center: [1.40, -3.20, -1.40], hinge: [1.40, -3.20, -0.82], baseDir: [0, -1], openAngle: 1.32, mat: 'rust', interiorPos: [2.00, -3.20, -1.40], safeExitPos: [0.58, -3.20, -1.40], hideYaw: Math.PI / 2 }
  ],
  windows: [
    { id: 'W1_LIVING_W', name: 'Living Room West Window', floor: 0, wall: 'W', x: -9.00, y: 1.65, z: 4.80, w: 1.50, h: 1.45, normal: [1, 0, 0], outside: [-10.05, 0.00, 4.80], hasCurtain: true },
    { id: 'W2_LIVING_S', name: 'Living Room South Window', floor: 0, wall: 'S', x: -5.20, y: 1.65, z: 7.50, w: 1.50, h: 1.45, normal: [0, 0, -1], outside: [-5.20, 0.00, 8.55], hasCurtain: true },
    { id: 'W3_DINING_S', name: 'Dining Room South Window', floor: 0, wall: 'S', x: 5.80, y: 1.65, z: 7.50, w: 1.50, h: 1.45, normal: [0, 0, -1], outside: [5.80, 0.00, 8.55], hasCurtain: true },
    { id: 'W4_KITCHEN_N', name: 'Kitchen North Window', floor: 0, wall: 'N', x: 5.80, y: 1.70, z: -7.50, w: 1.50, h: 1.35, normal: [0, 0, 1], outside: [5.80, 0.00, -8.55], hasCurtain: false },
    { id: 'W5_MASTER_W', name: 'Master Bedroom Window', floor: 1, wall: 'W', x: -9.00, y: 5.15, z: 3.20, w: 1.50, h: 1.45, normal: [1, 0, 0], outside: [-10.05, 3.50, 3.20], hasCurtain: true },
    { id: 'W6_STUDY_E', name: 'Study East Window', floor: 1, wall: 'E', x: 9.00, y: 5.15, z: 3.20, w: 1.50, h: 1.45, normal: [-1, 0, 0], outside: [10.05, 3.50, 3.20], hasCurtain: true },
    { id: 'W7_BATH_N', name: 'Bathroom North Window', floor: 1, wall: 'N', x: 5.40, y: 5.20, z: -7.50, w: 1.15, h: 1.15, normal: [0, 0, 1], outside: [5.40, 3.50, -8.55], hasCurtain: false },
    { id: 'W8_LAUNDRY_N', name: 'Laundry North Window', floor: 0, wall: 'N', x: 11.40, y: 1.70, z: -7.50, w: 1.30, h: 1.25, normal: [0, 0, 1], outside: [11.40, 0.00, -8.55], hasCurtain: true },
    { id: 'W9_GARAGE_E', name: 'Garage East Window', floor: 0, wall: 'E', x: 16.60, y: 1.80, z: 4.80, w: 1.40, h: 1.15, normal: [-1, 0, 0], outside: [17.65, 0.00, 4.80], hasCurtain: false }
  ],
  paintings: [
    { id: 'P0', idx: 0, title: 'The Hollow Landlord', pos: [-2.485, 5.15, 5.10], normal: [1, 0, 0], rotY: Math.PI / 2, floorY: 3.50 },
    { id: 'P1', idx: 1, title: 'Storm Over Blackpine', pos: [2.485, 5.15, 5.10], normal: [-1, 0, 0], rotY: -Math.PI / 2, floorY: 3.50 },
    { id: 'P2', idx: 2, title: 'The Red Parlor Chair', pos: [-2.485, 5.15, 1.35], normal: [1, 0, 0], rotY: Math.PI / 2, floorY: 3.50 },
    { id: 'P3', idx: 3, title: 'Drowned Stairwell', pos: [2.485, 5.15, -0.35], normal: [-1, 0, 0], rotY: -Math.PI / 2, floorY: 3.50 },
    { id: 'P4', idx: 4, title: 'Three Locks, No Key', pos: [0.00, 5.15, -7.435], normal: [0, 0, 1], rotY: 0, floorY: 3.50 }
  ],
  devices: {
    breakerKitchen: { id: 'breaker_kitchen', label: 'Gerador 1 (Cozinha)', pos: [8.88, 1.45, -1.80], standPos: [8.00, 0.00, -1.80], standYaw: -Math.PI / 2, normal: [-1, 0, 0] },
    breakerGarage: { id: 'breaker_garage', label: 'Sub-Painel (Garagem)', pos: [9.12, 1.45, 1.10], standPos: [10.00, 0.00, 1.10], standYaw: Math.PI / 2, normal: [1, 0, 0] },
    breakerAttic: { id: 'breaker_attic', label: 'Gerador 2 (Sótão)', pos: [-5.78, 8.30, -3.20], standPos: [-4.75, 7.00, -3.20], standYaw: Math.PI / 2, normal: [1, 0, 0] },
    crtTv: { id: 'crt_tv', pos: [-8.35, 0.90, 2.80], normal: [1, 0, 0] },
    radio: { id: 'study_radio', pos: [8.05, 4.37, 0.45], normal: [-1, 0, 0], stations: [91.4, 96.8, 101.6, 106.2] },
    clock: { id: 'wall_clock', pos: [-3.80, 2.05, -1.38], normal: [0, 0, 1] },
    drip: { id: 'bath_drip', pos: [8.55, 4.42, -3.60] },
    basementDrip: { id: 'basement_drip', pos: [-5.80, -3.15, 0.60] },
    mirror: { id: 'bath_mirror', pos: [8.95, 5.12, -3.60], normal: [-1, 0, 0] },
    washer: { id: 'laundry_washer', pos: [12.95, 0.55, -6.55] },
    garageGate: { id: 'garage_gate', pos: [12.80, 1.25, 7.42] }
  },
  drawers: [
    // 18 Móveis, Gavetas e Baús Vasculháveis (a maioria vazios — escondem a Chave da Porta, o Martelo e pilhas!)
    { id: 'drawer_foyer', name: 'Gaveta do Aparador do Hall', floor: 0, basePos: [1.96, 0.64, 5.70], size: [0.48, 0.14, 0.72], slideDir: [-1, 0, 0], maxTravel: 0.36, mat: 'woodDark', pool: 'shallow' },
    { id: 'drawer_living', name: 'Armário da Estante da Sala', floor: 0, basePos: [-6.85, 0.24, -1.06], size: [0.88, 0.30, 0.42], slideDir: [0, 0, 1], maxTravel: 0.36, mat: 'woodWarm', pool: 'shallow' },
    { id: 'drawer_kitchen_1', name: 'Gaveta da Pia (Esquerda)', floor: 0, basePos: [4.55, 0.72, -6.78], size: [0.68, 0.16, 0.48], slideDir: [0, 0, 1], maxTravel: 0.38, mat: 'woodWarm', pool: 'shallow' },
    { id: 'drawer_kitchen_2', name: 'Gaveta da Pia (Direita)', floor: 0, basePos: [6.75, 0.72, -6.78], size: [0.68, 0.16, 0.48], slideDir: [0, 0, 1], maxTravel: 0.38, mat: 'woodWarm', pool: 'shallow' },
    { id: 'drawer_kitchen_3', name: 'Gaveta da Ilha da Cozinha', floor: 0, basePos: [5.34, 0.72, -3.25], size: [0.56, 0.16, 0.74], slideDir: [-1, 0, 0], maxTravel: 0.42, mat: 'woodDark', pool: 'hammer' },
    { id: 'drawer_dining_1', name: 'Gaveta do Cristaleiro (Esq.)', floor: 0, basePos: [3.62, 0.76, 7.08], size: [0.64, 0.18, 0.42], slideDir: [0, 0, -1], maxTravel: 0.36, mat: 'woodWarm', pool: 'shallow' },
    { id: 'drawer_dining_2', name: 'Gaveta do Cristaleiro (Dir.)', floor: 0, basePos: [4.38, 0.76, 7.08], size: [0.64, 0.18, 0.42], slideDir: [0, 0, -1], maxTravel: 0.36, mat: 'woodWarm', pool: 'shallow' },
    { id: 'drawer_laundry_cab', name: 'Armário da Lavanderia', floor: 0, basePos: [13.24, 0.32, -3.00], size: [0.56, 0.38, 0.86], slideDir: [-1, 0, 0], maxTravel: 0.54, mat: 'woodDark', pool: 'hammer' },
    { id: 'drawer_garage', name: 'Gaveta da Bancada da Garagem', floor: 0, basePos: [15.85, 0.68, 1.90], size: [0.64, 0.18, 0.78], slideDir: [-1, 0, 0], maxTravel: 0.44, mat: 'metalRust', pool: 'hammer' },
    { id: 'drawer_garage_cab', name: 'Caixa de Ferramentas (Garagem)', floor: 0, basePos: [15.85, 0.34, 2.85], size: [0.56, 0.24, 0.64], slideDir: [-1, 0, 0], maxTravel: 0.40, mat: 'jerryRed', pool: 'key' },
    { id: 'drawer_base_table', name: 'Gaveta da Mesa do Porão', floor: -1, basePos: [-1.35, -2.58, 2.15], size: [0.76, 0.16, 0.50], slideDir: [0, 0, -1], maxTravel: 0.38, mat: 'woodDark', pool: 'hammer' },
    { id: 'drawer_base_chest', name: 'Baú Metálico do Porão', floor: -1, basePos: [-5.80, -2.98, -6.50], size: [0.92, 0.44, 0.56], slideDir: [0, 0, 1], maxTravel: 0.42, mat: 'metalRust', pool: 'key' },
    { id: 'drawer_master', name: 'Cômoda do Quarto (Superior)', floor: 1, basePos: [-4.55, 4.20, 6.96], size: [0.95, 0.18, 0.46], slideDir: [0, 0, -1], maxTravel: 0.38, mat: 'woodWarm', pool: 'shallow' },
    { id: 'drawer_master_2', name: 'Cômoda do Quarto (Inferior)', floor: 1, basePos: [-4.55, 3.84, 6.96], size: [0.95, 0.20, 0.46], slideDir: [0, 0, -1], maxTravel: 0.38, mat: 'woodDark', pool: 'key' },
    { id: 'drawer_study', name: 'Gaveta da Escrivaninha', floor: 1, basePos: [7.76, 4.02, 0.65], size: [0.58, 0.14, 0.68], slideDir: [-1, 0, 0], maxTravel: 0.40, mat: 'woodDark', pool: 'key' },
    { id: 'drawer_attic_trunk', name: 'Baú Antigo do Sótão (Oeste)', floor: 2, basePos: [-4.36, 7.26, 0.90], size: [0.72, 0.44, 1.05], slideDir: [1, 0, 0], maxTravel: 0.42, mat: 'woodDark', pool: 'key' },
    { id: 'drawer_attic_chest', name: 'Arca Empoeirada do Sótão (Norte)', floor: 2, basePos: [1.60, 7.26, -5.12], size: [1.05, 0.44, 0.66], slideDir: [0, 0, 1], maxTravel: 0.42, mat: 'woodWarm', pool: 'key' },
    { id: 'drawer_attic_cab', name: 'Gaveteiro Velho do Sótão (Leste)', floor: 2, basePos: [4.54, 7.56, -0.80], size: [0.62, 0.22, 0.84], slideDir: [-1, 0, 0], maxTravel: 0.44, mat: 'woodWarm', pool: 'hammer' }
  ],
  furniture: [
    // Foyer
    { id: 'furn_foyer_table', floorMask: 1, minX: 1.72, maxX: 2.48, minY: 0.00, maxY: 0.78, minZ: 5.05, maxZ: 6.35 },
    { id: 'furn_foyer_coatrack', floorMask: 1, minX: 1.85, maxX: 2.45, minY: 0.00, maxY: 1.85, minZ: 2.65, maxZ: 3.15 },
    // Living Room (X[-9.00,-2.60], Z[-1.50,+7.50])
    { id: 'furn_living_tv_stand', floorMask: 1, minX: -8.94, maxX: -7.95, minY: 0.00, maxY: 0.60, minZ: 2.15, maxZ: 3.45 },
    { id: 'furn_living_coffee', floorMask: 1, minX: -6.95, maxX: -6.25, minY: 0.00, maxY: 0.45, minZ: 2.15, maxZ: 3.45 },
    { id: 'furn_living_sofa', floorMask: 1, minX: -5.55, maxX: -4.65, minY: 0.00, maxY: 0.88, minZ: 1.40, maxZ: 4.10 },
    { id: 'furn_living_fireplace', floorMask: 1, minX: -7.80, maxX: -6.10, minY: 0.00, maxY: 2.15, minZ: 6.92, maxZ: 7.45 },
    { id: 'furn_living_bookshelf', floorMask: 1, minX: -7.90, maxX: -5.80, minY: 0.00, maxY: 2.15, minZ: -1.42, maxZ: -0.90 },
    // Kitchen & Dining (X[+2.60,+9.00], Z[-7.50,+7.50])
    { id: 'furn_kitchen_counter_n', floorMask: 1, minX: 2.72, maxX: 8.94, minY: 0.00, maxY: 0.90, minZ: -7.45, maxZ: -6.55 },
    { id: 'furn_kitchen_island', floorMask: 1, minX: 5.10, maxX: 6.40, minY: 0.00, maxY: 0.90, minZ: -4.10, maxZ: -2.40 },
    { id: 'furn_kitchen_fridge', floorMask: 1, minX: 8.02, maxX: 8.94, minY: 0.00, maxY: 2.08, minZ: -0.30, maxZ: 0.65 },
    { id: 'furn_dining_table', floorMask: 1, minX: 4.85, maxX: 7.05, minY: 0.00, maxY: 0.78, minZ: 3.00, maxZ: 5.20 },
    { id: 'furn_dining_hutch', floorMask: 1, minX: 3.10, maxX: 4.90, minY: 0.00, maxY: 2.05, minZ: 6.92, maxZ: 7.45 },
    // Laundry Room (X[+9.00,+13.80], Z[-7.50,-1.50])
    { id: 'furn_laundry_washer', floorMask: 1, minX: 12.60, maxX: 13.72, minY: 0.00, maxY: 0.96, minZ: -7.05, maxZ: -6.05 },
    { id: 'furn_laundry_dryer', floorMask: 1, minX: 12.60, maxX: 13.72, minY: 0.00, maxY: 0.96, minZ: -5.95, maxZ: -4.95 },
    { id: 'furn_laundry_sink', floorMask: 1, minX: 9.25, maxX: 10.35, minY: 0.00, maxY: 0.92, minZ: -7.42, maxZ: -6.68 },
    { id: 'furn_laundry_shelf', floorMask: 1, minX: 12.95, maxX: 13.72, minY: 0.00, maxY: 2.00, minZ: -3.90, maxZ: -2.10 },
    { id: 'furn_laundry_basket', floorMask: 1, minX: 9.30, maxX: 9.95, minY: 0.00, maxY: 0.56, minZ: -2.45, maxZ: -1.80 },
    // Garage (X[+9.00,+16.60], Z[-1.50,+7.50])
    { id: 'furn_garage_car', floorMask: 1, minX: 11.40, maxX: 13.70, minY: 0.00, maxY: 1.52, minZ: 1.50, maxZ: 5.55 },
    { id: 'furn_garage_workbench', floorMask: 1, minX: 15.62, maxX: 16.54, minY: 0.00, maxY: 0.90, minZ: 0.30, maxZ: 3.50 },
    { id: 'furn_garage_rack_n', floorMask: 1, minX: 13.30, maxX: 16.45, minY: 0.00, maxY: 2.15, minZ: -1.42, maxZ: -0.68 },
    { id: 'furn_garage_crates', floorMask: 1, minX: 9.15, maxX: 10.25, minY: 0.00, maxY: 1.15, minZ: 6.10, maxZ: 7.35 },
    // Basement (X[-9.00,+2.60], Z[-7.50,+3.00], Y[-3.20..-0.20])
    { id: 'furn_base_rack_w', floorMask: FLOOR_MASK.BASEMENT, minX: -8.90, maxX: -8.05, minY: -3.20, maxY: -1.10, minZ: -6.50, maxZ: -2.40 },
    { id: 'furn_base_rack_s', floorMask: FLOOR_MASK.BASEMENT, minX: -7.40, maxX: -4.20, minY: -3.20, maxY: -1.10, minZ: 2.18, maxZ: 2.92 },
    { id: 'furn_base_barrels', floorMask: FLOOR_MASK.BASEMENT, minX: -8.80, maxX: -7.30, minY: -3.20, maxY: -2.20, minZ: 0.60, maxZ: 2.50 },
    { id: 'furn_base_crates_e', floorMask: FLOOR_MASK.BASEMENT, minX: 0.60, maxX: 2.45, minY: -3.20, maxY: -2.10, minZ: 1.55, maxZ: 2.90 },
    { id: 'furn_base_boiler', floorMask: FLOOR_MASK.BASEMENT, minX: -1.60, maxX: 0.30, minY: -3.20, maxY: -1.25, minZ: -7.35, maxZ: -5.85 },
    { id: 'furn_base_table', floorMask: FLOOR_MASK.BASEMENT, minX: -2.05, maxX: -0.65, minY: -3.20, maxY: -2.42, minZ: 1.85, maxZ: 2.85 },
    { id: 'furn_base_chest', floorMask: FLOOR_MASK.BASEMENT, minX: -6.26, maxX: -5.34, minY: -3.20, maxY: -2.76, minZ: -6.78, maxZ: -6.22 },
    // Upper Floor (Floor 2, Y=3.50..6.70)
    { id: 'furn_uhall_console', floorMask: 2, minX: 1.84, maxX: 2.48, minY: 3.50, maxY: 4.28, minZ: -6.65, maxZ: -5.75 },
    { id: 'furn_master_nightstand', floorMask: 2, minX: -8.94, maxX: -8.20, minY: 3.50, maxY: 4.10, minZ: -0.90, maxZ: -0.25 },
    { id: 'furn_master_bed', floorMask: 2, minX: -8.08, maxX: -5.98, minY: 3.50, maxY: 4.12, minZ: -0.90, maxZ: 1.25 },
    { id: 'furn_master_dresser', floorMask: 2, minX: -5.35, maxX: -3.75, minY: 3.50, maxY: 4.45, minZ: 6.82, maxZ: 7.45 },
    { id: 'furn_study_desk', floorMask: 2, minX: 7.55, maxX: 8.94, minY: 3.50, maxY: 4.25, minZ: -0.05, maxZ: 1.45 },
    { id: 'furn_study_chair', floorMask: 2, minX: 6.85, maxX: 7.38, minY: 3.50, maxY: 4.45, minZ: 0.35, maxZ: 0.98 },
    { id: 'furn_study_bookcase', floorMask: 2, minX: 3.80, maxX: 5.80, minY: 3.50, maxY: 5.75, minZ: -0.92, maxZ: -0.40 },
    { id: 'furn_bath_vanity', floorMask: 2, minX: 8.10, maxX: 8.94, minY: 3.50, maxY: 4.35, minZ: -4.60, maxZ: -2.60 },
    { id: 'furn_bath_toilet', floorMask: 2, minX: 8.20, maxX: 8.94, minY: 3.50, maxY: 4.42, minZ: -5.72, maxZ: -5.18 },
    { id: 'furn_bath_tub', floorMask: 2, minX: 6.80, maxX: 8.94, minY: 3.50, maxY: 4.05, minZ: -7.45, maxZ: -6.52 }
  ],
  pickups: [
    { id: 'flashlight', type: 'flashlight', label: 'Lanterna Pesada 1970', pos: [-8.56, 4.132, -0.58] },
    { id: 'key_master', type: 'key', keySlot: 'master', label: 'Chave da Porta Principal', pos: [-4.40, 7.36, 0.90], hiddenInDrawer: true },
    { id: 'hammer', type: 'hammer', label: 'Martelo de Unha', pos: [15.85, 0.72, 1.90], hiddenInDrawer: true },
    { id: 'batt_1', type: 'battery', label: 'Pilha Reserva (+65%)', pos: [5.85, 0.944, -7.00] },
    { id: 'batt_2', type: 'battery', label: 'Pilha Reserva (+65%)', pos: [8.48, 4.382, -3.10] },
    { id: 'batt_3', type: 'battery', label: 'Pilha Reserva (+65%)', pos: [16.05, 0.922, 1.10] },
    { id: 'batt_4', type: 'battery', label: 'Pilha Reserva (+65%)', pos: [-1.35, -2.398, 2.35] }
  ],
  notes: [
    {
      id: 'note_1', pos: [2.10, 0.785, 5.34], meta: 'APARADOR DO HALL · 14 OUT 1970',
      title: 'Recibo de Aluguel e Depósito Perdido',
      body: 'IMOBILIÁRIA BLACKPINE HOLLOW\nRecibo #409-B — Locação à Vista ($240 PAGOS)\n\n"Zero vizinhos, casa de dois andares, garagem, porão e sótão amplo."\n\nRabiscado atrás com caneta vermelha:\nSE VOCÊ ACORDAR ÀS 03:33 E A PORTA ESTIVER PREGADA COM TÁBUAS, NÃO ENTRE EM PÂNICO.\nProcure o MARTELO nas gavetas e baús para arrancar as 3 tábuas, ligue os 2 GERADORES (Cozinha e Sótão) e ache a CHAVE MESTRA escondida nos móveis.'
    },
    {
      id: 'note_2', pos: [-6.60, 0.455, 2.80], meta: 'MESA DE CENTRO DA SALA · FITA #03',
      title: 'Gravação do Inquilino Anterior',
      body: '03:33 — "O rádio ligou sozinho no Escritório. Quando desliguei e olhei para trás, o rosto pálido dele estava a dois passos de mim."\n\n03:48 — "A ÚNICA coisa que afasta aquela criatura é ligar a LANTERNA [F] e apontar direto no rosto dela na mesma hora! Se você hesitar por dois segundos, ela avança em cima de você."'
    },
    {
      id: 'note_3', pos: [5.95, 0.785, 4.10], meta: 'MESA DE JANTAR · AVISO ELÉTRICO',
      title: 'Sistema de Dois Geradores (1970)',
      body: 'AVISO AO INQUILINO:\nA trava elétrica da porta da frente só libera quando os DOIS geradores estiverem operacionais:\n  1. GERADOR 1 — Parede Leste da Cozinha\n  2. GERADOR 2 — Parede Oeste do SÓTÃO (escada no fim do Corredor Superior)\n\nConecte cada fio combinando cor + símbolo e levante os disjuntores. Cuidado: o tempo NÃO para enquanto você faz o reparo.'
    },
    {
      id: 'note_4', pos: [2.16, 4.285, -6.20], meta: 'CORREDOR SUPERIOR · ESCRITO A GIZ',
      title: 'Mapa do Sótão e dos Móveis',
      body: 'A escada de madeira no fim deste corredor leva ao SÓTÃO.\n\nA casa está cheia de gavetas, armários e baús vazios — o antigo morador escondeu a CHAVE DA PORTA PRINCIPAL e o MARTELO no fundo de um deles (pode estar no Sótão, no Porão, na Garagem ou nos quartos).\n\nVasculhe tudo com [E] e fique pronto com a lanterna [F] na mão.'
    },
    {
      id: 'note_5', pos: [-4.55, 4.455, 7.12], meta: 'CÔMODA DO QUARTO · PÁGINA RASGADA',
      title: 'Último Aviso do Contrato',
      body: 'Se ouvir quadros caindo no corredor, a TV ligando sozinha na escada ou passos atrás de você, prepare a lanterna [F].\n\nAperte [C] para agachar e fazer menos barulho. Se precisar recuperar o fôlego, esconda-se em um armário com a lanterna DESLIGADA.'
    },
    {
      id: 'note_6', pos: [7.95, 4.255, 1.24], meta: 'ESCRIVANINHA DO ESCRITÓRIO · DIÁRIO',
      title: 'Frequências do Rádio AM (1970)',
      body: 'FAIXA AM / ONDAS CURTAS:\n  91.4 MHz — Música Country de 1970 (liga sozinha às 03:33)\n  96.8 MHz — "Os dois geradores — Cozinha e Sótão — destravam a saída"\n 101.6 MHz — "Arranque as 3 tábuas da porta da frente com o martelo"\n 106.2 MHz — "Vasculhe os baús do Sótão e do Porão atrás da chave"\n\nInquilino #11 (Set): Desaparecido.\nInquilino #12 (Out): Em andamento.'
    },
    {
      id: 'note_7', pos: [9.80, 0.938, -7.02], meta: 'TANQUE DA LAVANDERIA · BILHETE ÚMIDO',
      title: 'Bilhete da Máquina de Lavar',
      body: 'O tambor da lavadora está desbalanceado — quando liga, o barulho metálico ecoa pela casa inteira.\n\nConfira o armário da lavanderia e as gavetas da garagem; costumo guardar ferramentas pesadas por ali.'
    },
    {
      id: 'note_8', pos: [16.05, 0.905, 2.70], meta: 'BANCADA DA GARAGEM · CADERNO SUJO',
      title: 'Registro da Garagem',
      body: 'Sedã velho sob a lona — sem bateria, pneus murchos, portão basculante trancado por fora com cadeado enferrujado.\n\nNão perca tempo tentando levantar o portão de aço. Abra a gaveta da bancada e a caixa de ferramentas vermelha embaixo dela antes de ir ao Porão ou ao Sótão.'
    },
    {
      id: 'note_9', pos: [-1.35, -2.415, 2.68], meta: 'MESA DO PORÃO · FOLHA MANCHADA',
      title: 'Diário do Porão Úmido',
      body: '08 de Out — Tranquei a porta do porão por fora com a tranca de ferro, mas a lâmpada lá embaixo continua balançando mesmo sem vento.\n\nHá um baú metálico velho no canto norte e uma gaveta nesta mesa. Se precisar de pilhas extras, pegue na mesa antes de subir de volta.'
    }
  ],
  fixtures: [
    { id: 'L_FOYER', pos: [0.00, 3.06, 5.00], color: 0xffb35c, intensity: 3.15, unstable: false, phase: 0.3, type: 'tungsten', floor: 0 },
    { id: 'L_LIVING', pos: [-5.80, 3.06, 3.00], color: 0xffa64d, intensity: 2.15, unstable: true, phase: 1.7, type: 'tungsten', floor: 0 },
    { id: 'L_KITCHEN', pos: [5.80, 3.06, -3.20], color: 0xffe0a8, intensity: 2.45, unstable: true, phase: 3.1, type: 'tungsten', floor: 0 },
    { id: 'L_DINING', pos: [5.80, 3.06, 4.30], color: 0xffb058, intensity: 2.15, unstable: false, phase: 2.6, type: 'tungsten', floor: 0 },
    { id: 'L_BACKHALL', pos: [1.30, 3.06, -2.80], color: 0xffaa52, intensity: 1.95, unstable: false, phase: 4.5, type: 'tungsten', floor: 0 },
    { id: 'L_LAUNDRY', pos: [11.40, 3.06, -4.50], color: 0xdcece2, intensity: 2.10, unstable: true, phase: 0.8, type: 'fluorescent', floor: 0 },
    { id: 'L_GARAGE', pos: [12.80, 3.24, 2.80], color: 0xcce2f0, intensity: 2.40, unstable: true, phase: 4.1, type: 'fluorescent', floor: 0 },
    { id: 'L_CELLAR_STAIR', pos: [-3.90, 2.88, -6.20], color: 0xff9840, intensity: 1.65, unstable: true, phase: 5.5, type: 'tungsten', floor: 0 },
    { id: 'L_BASEMENT', pos: [-3.20, -1.08, 0.20], color: 0xffa042, intensity: 2.20, unstable: true, phase: 1.9, type: 'pendant', floor: -1, swinging: true, anchor: [-3.20, -0.20, 0.20], cordLen: 0.88 },
    { id: 'L_BASEMENT_E', pos: [-0.20, -0.45, -3.20], color: 0xc8d8cc, intensity: 1.55, unstable: true, phase: 3.7, type: 'tungsten', floor: -1 },
    { id: 'L_BASEMENT_W', pos: [-6.80, -0.45, -3.80], color: 0xcca872, intensity: 1.45, unstable: true, phase: 2.9, type: 'tungsten', floor: -1 },
    { id: 'L_STAIR', pos: [-1.35, 5.75, -2.10], color: 0xffa348, intensity: 2.10, unstable: true, phase: 2.2, type: 'tungsten', floor: 1 },
    { id: 'L_UHALL', pos: [0.00, 6.56, 3.80], color: 0xffae56, intensity: 2.15, unstable: false, phase: 0.9, type: 'tungsten', floor: 1 },
    { id: 'L_MASTER', pos: [-6.25, 6.42, 1.55], color: 0xffa652, intensity: 2.45, unstable: false, phase: 5.1, type: 'tungsten', floor: 1 },
    { id: 'L_STUDY', pos: [5.80, 6.56, 2.80], color: 0xffb866, intensity: 2.15, unstable: true, phase: 3.8, type: 'tungsten', floor: 1 },
    { id: 'L_BATH', pos: [5.80, 6.56, -4.20], color: 0xd8f0e4, intensity: 2.05, unstable: true, phase: 1.1, type: 'tungsten', floor: 1 },
    { id: 'L_ATTIC', pos: [0.00, 9.25, -1.60], color: 0xffa64a, intensity: 2.35, unstable: true, phase: 2.7, type: 'tungsten', floor: 2 },
    { id: 'L_ATTIC_W', pos: [-4.20, 8.60, -2.80], color: 0xffe09c, intensity: 1.85, unstable: true, phase: 4.3, type: 'tungsten', floor: 2 }
  ],
  waypoints: [
    /* 0..24 Floor 1 Core & F2 Stairs */
    { id: 'N00_FOYER_C', x: 0.00, y: 0.00, z: 4.30 },
    { id: 'N01_FOYER_S', x: 0.00, y: 0.00, z: 6.10 },
    { id: 'N02_FOYER_W', x: -1.80, y: 0.00, z: 4.20 },
    { id: 'N03_D_LIV', x: -2.60, y: 0.00, z: 4.20, doorId: 'D_F1_FOYER_LIVING' },
    { id: 'N04_LIV_E', x: -3.40, y: 0.00, z: 4.20 },
    { id: 'N05_LIV_NE', x: -3.70, y: 0.00, z: 0.30 },
    { id: 'N06_LIV_SE', x: -3.70, y: 0.00, z: 5.60 },
    { id: 'N07_LIV_SW', x: -7.20, y: 0.00, z: 5.20 },
    { id: 'N08_FOYER_ARCH', x: 0.00, y: 0.00, z: 2.50 },
    { id: 'N09_HALL_S', x: 0.00, y: 0.00, z: 1.65 },
    { id: 'N10_STAIR_APP', x: -1.35, y: 0.00, z: 1.65 },
    { id: 'N11_STAIR_BOT', x: -1.35, y: 0.00, z: 1.00 },
    { id: 'N12_STAIR_MID', x: -1.35, y: 1.75, z: -1.90 },
    { id: 'N13_HALL_SE', x: 1.35, y: 0.00, z: 1.65 },
    { id: 'N14_HALL_KIT_W', x: 1.75, y: 0.00, z: -1.20 },
    { id: 'N15_HALL_NE', x: 1.35, y: 0.00, z: -6.20 },
    { id: 'N16_HALL_NW', x: -1.70, y: 0.00, z: -6.20 },
    { id: 'N17_D_KIT', x: 2.60, y: 0.00, z: -1.20, doorId: 'D_F1_HALL_KITCHEN' },
    { id: 'N18_KIT_W', x: 3.45, y: 0.00, z: -1.20 },
    { id: 'N19_KIT_NW', x: 3.80, y: 0.00, z: -5.30 },
    { id: 'N20_KIT_NE', x: 7.60, y: 0.00, z: -5.30 },
    { id: 'N21_KIT_SE', x: 7.40, y: 0.00, z: -1.80 },
    { id: 'N22_FOYER_E', x: 1.80, y: 0.00, z: 4.60 },
    { id: 'N23_D_DIN', x: 2.60, y: 0.00, z: 4.60, doorId: 'D_F1_FOYER_DINING' },
    { id: 'N24_DIN_W', x: 3.45, y: 0.00, z: 4.60 },
    /* 25..36 Dining, Laundry & Garage */
    { id: 'N25_DIN_N', x: 5.80, y: 0.00, z: 1.65 },
    { id: 'N26_DIN_E', x: 7.95, y: 0.00, z: 4.60 },
    { id: 'N27_D_KIT_LAUN', x: 9.00, y: 0.00, z: -4.20, doorId: 'D_F1_KIT_LAUNDRY' },
    { id: 'N28_LAUN_W', x: 9.85, y: 0.00, z: -4.20 },
    { id: 'N29_LAUN_C', x: 11.25, y: 0.00, z: -4.20 },
    { id: 'N30_LAUN_S', x: 11.25, y: 0.00, z: -2.35 },
    { id: 'N31_D_LAUN_GAR', x: 11.25, y: 0.00, z: -1.50, doorId: 'D_F1_LAUNDRY_GARAGE' },
    { id: 'N32_GAR_NW', x: 11.25, y: 0.00, z: -0.25 },
    { id: 'N33_GAR_W', x: 10.25, y: 0.00, z: 1.80 },
    { id: 'N34_GAR_SW', x: 10.25, y: 0.00, z: 4.60 },
    { id: 'N35_D_DIN_GAR', x: 9.00, y: 0.00, z: 4.60, doorId: 'D_F1_DINING_GARAGE' },
    { id: 'N36_GAR_E', x: 14.65, y: 0.00, z: 2.80 },
    /* 37..47 Cellar Stairs & Basement */
    { id: 'N37_D_CELLAR', x: -2.60, y: 0.00, z: -6.20, doorId: 'D_F1_CELLAR' },
    { id: 'N38_CELLAR_LAND', x: -3.90, y: 0.00, z: -6.20 },
    { id: 'N39_CELLAR_TOP', x: -3.90, y: 0.00, z: -5.70 },
    { id: 'N40_CELLAR_MID', x: -3.90, y: -1.60, z: -3.65 },
    { id: 'N41_CELLAR_BOT', x: -3.90, y: -3.20, z: -1.60 },
    { id: 'N42_BASE_C', x: -3.90, y: -3.20, z: 0.40 },
    { id: 'N43_BASE_W', x: -6.60, y: -3.20, z: -0.50 },
    { id: 'N44_BASE_NW', x: -6.60, y: -3.20, z: -4.80 },
    { id: 'N45_BASE_E', x: -0.60, y: -3.20, z: 0.40 },
    { id: 'N46_BASE_LOCKER_F', x: 0.58, y: -3.20, z: -1.40, closetDoorId: 'C_B_LOCKER' },
    { id: 'N47_BASE_NE', x: -0.60, y: -3.20, z: -4.30 },
    /* 48..66 Floor 2 */
    { id: 'N48_STAIR_TOP', x: -1.35, y: 3.50, z: -4.80 },
    { id: 'N49_F2_LAND_N', x: -1.35, y: 3.50, z: -6.10 },
    { id: 'N50_F2_LAND_E', x: 1.25, y: 3.50, z: -6.10 },
    { id: 'N51_F2_GAL_N', x: 1.50, y: 3.50, z: -3.40 },
    { id: 'N52_F2_GAL_S', x: 1.50, y: 3.50, z: 2.60 },
    { id: 'N53_F2_HALL_S', x: -1.65, y: 3.50, z: 4.50 },
    { id: 'N54_F2_HALL_W', x: -1.80, y: 3.50, z: 2.60 },
    { id: 'N55_D_MASTER', x: -2.60, y: 3.50, z: 2.60, doorId: 'D_F2_HALL_MASTER' },
    { id: 'N56_MASTER_E', x: -3.45, y: 3.50, z: 2.60 },
    { id: 'N57_MASTER_C', x: -4.80, y: 3.50, z: 2.60 },
    { id: 'N58_MASTER_S', x: -4.80, y: 3.50, z: 5.40 },
    { id: 'N59_MASTER_CLOSET', x: -6.35, y: 3.50, z: 6.25, closetDoorId: 'C_F2_MASTER' },
    { id: 'N60_D_STUDY', x: 2.60, y: 3.50, z: 2.60, doorId: 'D_F2_HALL_STUDY' },
    { id: 'N61_STUDY_W', x: 3.45, y: 3.50, z: 2.60 },
    { id: 'N62_STUDY_C', x: 5.20, y: 3.50, z: 2.60 },
    { id: 'N63_STUDY_CLOSET', x: 6.45, y: 3.50, z: 6.25, closetDoorId: 'C_F2_STUDY' },
    { id: 'N64_D_BATH', x: 2.60, y: 3.50, z: -3.40, doorId: 'D_F2_HALL_BATH' },
    { id: 'N65_BATH_W', x: 3.45, y: 3.50, z: -3.40 },
    { id: 'N66_BATH_C', x: 5.50, y: 3.50, z: -4.10 },
    /* 67..73 Clean Dining & Garage perimeter nodes (zero furniture clipping!) */
    { id: 'N67_DIN_NW', x: 3.70, y: 0.00, z: 2.00 },
    { id: 'N68_DIN_NE', x: 7.95, y: 0.00, z: 2.00 },
    { id: 'N69_DIN_SW', x: 3.70, y: 0.00, z: 6.15 },
    { id: 'N70_GAR_NE', x: 14.65, y: 0.00, z: 0.25 },
    { id: 'N71_GAR_SE', x: 14.65, y: 0.00, z: 6.45 },
    { id: 'N72_GAR_S', x: 10.85, y: 0.00, z: 6.45 },
    { id: 'N73_DIN_SE', x: 7.95, y: 0.00, z: 6.15 },
    /* 74..79 Attic (Sótão, Y=7.00) */
    { id: 'N74_ATTIC_LAND', x: 0.00, y: 7.00, z: 1.90 },
    { id: 'N75_ATTIC_C', x: 0.00, y: 7.00, z: -1.40 },
    { id: 'N76_ATTIC_NW', x: -3.40, y: 7.00, z: -3.40 },
    { id: 'N77_ATTIC_SW', x: -3.20, y: 7.00, z: 1.60 },
    { id: 'N78_ATTIC_NE', x: 3.10, y: 7.00, z: -3.80 },
    { id: 'N79_ATTIC_SE', x: 3.10, y: 7.00, z: 1.20 },
    /* 80..81 Attic Stairwell Transition */
    { id: 'N80_ATTIC_BOT', x: 0.00, y: 3.50, z: 6.75 },
    { id: 'N81_ATTIC_MID', x: 0.00, y: 5.25, z: 4.60 }
  ],
  waypointEdges: [
    // Foyer + Living + Hall + F2 Stairs
    [0,1],[0,2],[2,3],[3,4],[4,5],[4,6],[6,7],[0,8],[8,9],[9,10],[10,11],[11,12],[12,48],
    [9,13],[13,14],[14,15],[15,16],[14,17],[17,18],[18,19],[19,20],[20,21],[18,21],
    // Foyer -> Dining -> Kitchen & Garage loop (clean perimeter around dining table!)
    [0,22],[22,23],[23,24],[24,67],[67,25],[25,18],[25,21],[25,68],[68,26],[24,69],[69,73],[73,26],
    // Kitchen -> Laundry -> Garage -> Dining loop (clean perimeter around tarp car!)
    [20,27],[21,27],[27,28],[28,29],[29,30],[30,31],[31,32],[32,33],[33,34],[34,35],[35,26],
    [32,70],[70,36],[36,71],[71,72],[72,34],
    // Rear Hall -> Heavy Cellar Door -> Steep Cellar Stairs -> Basement
    [16,37],[37,38],[38,39],[39,40],[40,41],[41,42],[42,43],[43,44],[42,45],[45,46],[46,47],[45,47],
    // Floor 2
    [48,49],[49,50],[50,51],[51,64],[64,65],[65,66],[51,52],[52,60],[60,61],[61,62],[62,63],
    [52,53],[53,54],[52,54],[54,55],[55,56],[56,57],[57,58],[58,59],
    // Floor 2 -> Attic Stairs -> Attic
    [52,80],[53,80],[80,81],[81,74],[74,75],[74,77],[74,79],[75,76],[75,78],[76,77],[78,79]
  ],
  rugs: [
    { floor: 0, minX: -1.15, maxX: 1.15, minZ: 3.10, maxZ: 6.70 },
    { floor: 0, minX: -8.00, maxX: -4.40, minZ: 0.60, maxZ: 5.00 },
    { floor: 0, minX: 4.15, maxX: 7.75, minZ: 2.40, maxZ: 5.80 },
    { floor: 1, minX: -0.90, maxX: 0.90, minZ: 1.90, maxZ: 6.50 },
    { floor: 1, minX: -7.20, maxX: -4.00, minZ: 1.80, maxZ: 4.60 },
    { floor: 1, minX: 3.90, maxX: 6.90, minZ: 1.50, maxZ: 4.10 }
  ],
  audioUrls: {
    wind_storm: 'https://upload.wikimedia.org/wikipedia/commons/1/1d/Strong_winds_before_the_Rain.ogg',
    wind_gust: 'https://upload.wikimedia.org/wikipedia/commons/f/f3/Wind_in_Swedish_pine_forest_at_25_mps.ogg',
    thunder: 'https://upload.wikimedia.org/wikipedia/commons/1/13/Booming_Thunder_2023-10-09_2-07-34_am.ogg',
    horror_drone: 'https://upload.wikimedia.org/wikipedia/commons/0/0a/Dreadful_jarring_of_dis.ogg',
    wall_knock: 'https://upload.wikimedia.org/wikipedia/commons/1/1c/Knocking_on_wood_or_door.ogg',
    glass_tap: 'https://upload.wikimedia.org/wikipedia/commons/2/27/Ticking_glass.ogg'
  }
});

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/* ============================================================================
 * SECTION 2: FRAMEPOOL & RESOURCE REGISTRY (ZERO HOT-LOOP ALLOCATIONS)
 * ============================================================================ */
const FramePool = {
  v3: Array.from({ length: 20 }, () => new THREE.Vector3()),
  v2: new THREE.Vector2(),
  q4: Array.from({ length: 4 }, () => new THREE.Quaternion()),
  m4: Array.from({ length: 4 }, () => new THREE.Matrix4()),
  e3: Array.from({ length: 4 }, () => new THREE.Euler(0, 0, 0, 'YXZ')),
  ray: new THREE.Raycaster(),
  ndc: new THREE.Vector2(0, 0),
  hits: [],
  losHits: [],
  colA: new THREE.Color(),
  colB: new THREE.Color(),
  grainMatrix: new DOMMatrix(),
  grainMatrixB: new DOMMatrix()
};

const ResourceRegistry = {
  geometries: new Set(),
  materials: new Set(),
  textures: new Set(),
  renderTargets: new Set(),
  disposables: new Set(),
  timers: new Set(),
  rafId: 0,
  trackGeo(g) { this.geometries.add(g); return g; },
  trackMat(m) { this.materials.add(m); return m; },
  trackTex(t) { this.textures.add(t); return t; },
  trackRT(rt) { this.renderTargets.add(rt); return rt; },
  trackDisp(d) { if (d && typeof d.dispose === 'function') this.disposables.add(d); return d; },
  addTimer(id) { this.timers.add(id); return id; },
  clearTimer(id) { clearTimeout(id); clearInterval(id); this.timers.delete(id); },
  clearAllTimers() {
    for (const id of this.timers) { clearTimeout(id); clearInterval(id); }
    this.timers.clear();
  },
  disposeAll(renderer, scene) {
    if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = 0; }
    this.clearAllTimers();
    for (const d of this.disposables) { try { d.dispose(); } catch {} }
    for (const rt of this.renderTargets) rt.dispose();
    for (const t of this.textures) t.dispose();
    for (const m of this.materials) m.dispose();
    for (const g of this.geometries) g.dispose();
    this.disposables.clear(); this.renderTargets.clear(); this.textures.clear(); this.materials.clear(); this.geometries.clear();
    if (scene) scene.clear();
    if (renderer) {
      if (renderer.renderLists) renderer.renderLists.dispose();
      renderer.dispose();
    }
  }
};


export { FLOOR_MASK, WORLD_MANIFEST, clamp, lerp, smoothstep, FramePool, ResourceRegistry };
