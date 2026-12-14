import * as THREE from 'three';
import type { ModuleKind } from './poleHardware';

/*
 * The NIRIKSHA node enclosure and everything inside it, built in millimetres
 * and scaled as one group so the case and the boards keep their true sizes.
 * The case follows the CAD model: a charcoal body with chamfered corners, a
 * front cover held by four screws, a neck and square mounting plate on top.
 * Inside is the bench build: one zero PCB carrying the ESP32 DevKit and the
 * sensor boards, turned so the HC-SR04 looks down through the floor port.
 */

/** Metres per millimetre */
export const MM = 0.0022;
/** Case dimensions from the CAD model, millimetres */
const CASE = { w: 120, h: 200, d: 75, wall: 3, cover: 4, chamfer: 10, neckR: 22, neckH: 28, plate: 110, plateT: 8 };
export const BOX = {
  W: CASE.w * MM,
  H: CASE.h * MM,
  D: CASE.d * MM,
  /** Height from the box centre to the top of the mounting plate */
  TOP: (CASE.h / 2 + CASE.neckH + CASE.plateT) * MM,
  /** Depth of the mounting plate, which sets how far the box stands off the pole */
  PLATE: CASE.plate * MM
} as const;
const INNER_HALF_H = CASE.h / 2 - CASE.wall;
const INNER_HALF_W = CASE.w / 2 - CASE.wall;
const BACK_Z = -CASE.d / 2 + CASE.wall;
/** The bench build: a 100 x 90 mm zero PCB, laid out as in the photo with the HC-SR04 on its right edge */
const BOARD = { w: 100, h: 90, standoff: 11, thick: 1.6 };
const BOARD_TOP = BACK_Z + BOARD.standoff + BOARD.thick;
const FLOOR_Y = -INNER_HALF_H;
/**
 * The board hangs a quarter turn clockwise so the HC-SR04 edge faces the ground,
 * its centre this far below the middle of the box.
 */
const BOARD_CY = -34.4;
/** HC-SR04 on the board: centre along the edge, transducer height above the board */
const SONAR = { y: -13.5, z: 10 };
/** Openings in the case, box millimetres */
const OPENINGS = {
  port: { x: SONAR.y, z: BOARD_TOP + SONAR.z, r: 22 },
  probe: { x: 32, z: 16, r: 4 },
  gland: { y: -80, z: 4, r: 7.5 },
  usbC: { y: -34 + BOARD_CY, z: BOARD_TOP + 3.2 },
  rocker: { y: 76, z: BOARD_TOP + 20 },
  sound: { y: 32, z: BOARD_TOP + 8, r: 3.5 }
};
/** Where cables leave the case, metres from the box centre */
export const EXITS = {
  probe: new THREE.Vector3(OPENINGS.probe.x, -CASE.h / 2 - 2, OPENINGS.probe.z).multiplyScalar(MM),
  lead: new THREE.Vector3(CASE.w / 2 + 2, OPENINGS.gland.y, OPENINGS.gland.z).multiplyScalar(MM)
};
const METER_AT = new THREE.Vector3(-14, 70, BACK_Z + 4);
/** Mains AC-DC module, upright on the back wall at the top right */
const ACDC_AT = new THREE.Vector3(44, 42, BACK_Z);

export interface InteriorModule {
  id: string;
  kind: ModuleKind;
  live: boolean;
  dim: boolean;
}

export interface InteriorPart {
  object: THREE.Object3D;
  restZ: number;
  order: number;
}

export interface Interior {
  /** Scaled millimetre group, origin at the centre of the box */
  root: THREE.Group;
  /** Parts hidden while the door is shut */
  inside: THREE.Group;
  parts: InteriorPart[];
  wires: THREE.Mesh[];
  /** Label anchors per module id, in the box's metre frame */
  anchors: Map<string, THREE.Vector3>;
  /** Materials that light up when a packet from this module arrives */
  glow: Map<string, THREE.MeshStandardMaterial[]>;
}

export interface Shell {
  group: THREE.Group;
  pickables: THREE.Mesh[];
  /** The lit status LED on the cover */
  led: THREE.Mesh;
  /** Cover pose for 0 (screwed shut) to 1 (unscrewed and set aside) */
  poseCover: (t: number) => void;
}

export type NodeLight = 'online' | 'offline' | 'none';

// ------------------------------------------------------------------ helpers

const std = (color: string, roughness = 0.6, metalness = 0, emissive?: string) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...(emissive ? { emissive, emissiveIntensity: 0 } : {}) });

const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  return mesh;
};

/** Axis-aligned block resting on z = base */
const block = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, base = 0) =>
  part(new THREE.BoxGeometry(w, h, d), mat, x, y, base + d / 2);

/** Upright cylinder (axis z) resting on z = base */
const post = (r: number, height: number, mat: THREE.Material, x = 0, y = 0, base = 0, segments = 20) => {
  const mesh = part(new THREE.CylinderGeometry(r, r, height, segments), mat, x, y, base + height / 2);
  mesh.rotation.x = Math.PI / 2;
  return mesh;
};

const label = (text: string, w: number, h: number, ink = '#1f2937', paper = 'rgba(0,0,0,0)') => {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = Math.round((256 * h) / w);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = ink;
    ctx.font = `600 ${Math.round(canvas.height * 0.42)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
};

/** Row of square header pins standing on z = base */
const pins = (count: number, mat: THREE.Material, x0: number, y: number, base: number, length = 8.5, axis: 'x' | 'y' = 'x') => {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.64, 0.64, length), mat, count);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const along = x0 + i * 2.54;
    m.makeTranslation(axis === 'x' ? along : y, axis === 'x' ? y : along, base + length / 2);
    mesh.setMatrixAt(i, m);
  }
  return mesh;
};

const MATERIALS = () => ({
  phenolic: std('#c39453', 0.82),
  copper: std('#d58b47', 0.32, 0.9),
  hole: std('#2a1d10', 0.9),
  black: std('#17191e', 0.55),
  header: std('#121316', 0.7),
  gold: std('#d6b14a', 0.28, 1),
  silver: std('#cfd4da', 0.25, 0.95),
  brass: std('#c9a227', 0.3, 0.9),
  mesh: std('#2b2b2b', 0.9),
  white: std('#eef0f2', 0.5),
  green: std('#2f8f4e', 0.5),
  blueTerm: std('#2a64c8', 0.5),
  tape: std('#e7c35a', 0.6),
  core: std('#3a3f46', 0.4, 0.6),
  capSleeve: std('#20356f', 0.45),
  standoff: std('#c7a44a', 0.35, 0.9),
  redLed: std('#ef4444', 0.3, 0, '#ef4444'),
  blueLed: std('#3b82f6', 0.3, 0, '#3b82f6')
});
type Mats = ReturnType<typeof MATERIALS>;

const pcb = (colour: string, dim: boolean) => std(dim ? '#6f7c8f' : colour, 0.5, 0, colour);

// ------------------------------------------------------------------ boards

/** ESP32 DevKit V1 (51 x 28 mm) plugged into two female headers. Origin on the perfboard. */
function devkit(m: Mats, board: THREE.MeshStandardMaterial) {
  const g = new THREE.Group();
  const lift = 8.5;
  for (const y of [-12.73, 12.73]) {
    g.add(block(38.1, 2.54, lift, m.header, 0, y, 0));
  }
  const top = lift + 1.6;
  g.add(block(51, 28, 1.6, board, 0, 0, lift));
  // WROOM module at the left end with its PCB antenna hanging past the shield
  g.add(block(25.5, 18, 0.8, m.black, -12.75, 0, top));
  g.add(block(5.5, 15, 0.05, m.gold, -22.4, 0, top + 0.8));
  g.add(block(17.5, 16, 2.6, m.silver, -9.9, 0, top + 0.8));
  const can = label('ESP-WROOM-32', 14, 5, '#5b6470');
  can.position.set(-9.9, 0, top + 3.45);
  g.add(can);
  g.add(block(7.5, 5.6, 2.8, m.silver, 22.3, 0, top));
  g.add(block(5, 5, 1, m.black, 11, 2, top));
  g.add(block(6.5, 3.5, 1.6, m.black, 16, -8, top));
  for (const y of [-9.5, 9.5]) {
    g.add(block(4.2, 3.2, 1.2, m.silver, 21, y, top));
    g.add(post(0.9, 1.4, m.black, 21, y, top + 1.2, 10));
  }
  g.add(block(1.6, 0.9, 0.6, m.redLed, 6, -10.5, top));
  const blue = block(1.6, 0.9, 0.6, m.blueLed, 6, 10.5, top);
  g.add(blue);
  g.add(pins(15, m.gold, -17.78, -12.73, top - 0.6, 1.4));
  g.add(pins(15, m.gold, -17.78, 12.73, top - 0.6, 1.4));
  return { group: g, height: top + 3.4, led: blue.material as THREE.MeshStandardMaterial };
}

/** ZMPT101B voltage transformer module (49 x 19 mm) */
function zmpt(m: Mats, board: THREE.MeshStandardMaterial) {
  const g = new THREE.Group();
  const lift = 2.5;
  const top = lift + 1.6;
  g.add(pins(3, m.gold, -1.27 * 2, 22, 0, lift + 1.6, 'y'));
  g.add(block(49, 19, 1.6, board, 0, 0, lift));
  g.add(block(19.5, 17, 16, std('#25324a', 0.45), -7, 0, top));
  g.add(block(15, 0.4, 9, m.white, -7, -8.7, top + 3.5));
  g.add(block(9.5, 9.5, 5, std('#2f6fe0', 0.45), 11, 2, top));
  g.add(post(1.6, 1.2, m.brass, 11, 2, top + 5, 12));
  g.add(block(5, 4, 1.5, m.black, 13, -6.5, top));
  g.add(block(7.5, 10, 10, m.green, -20.5, 0, top));
  for (const y of [-2.5, 2.5]) g.add(post(1.6, 1, m.silver, -20.5, y, top + 10, 10));
  g.add(block(1.6, 0.9, 0.6, m.redLed, 18, 7, top));
  return { group: g, height: top + 16, terminal: new THREE.Vector3(-20.5, 0, top + 10) };
}

/** PZEM-004T v3 energy meter (73 x 40 mm) */
function pzem(m: Mats, board: THREE.MeshStandardMaterial) {
  const g = new THREE.Group();
  const lift = 3;
  const top = lift + 1.6;
  g.add(pins(4, m.gold, -3.81, 33.5, 0, lift + 1.6, 'y'));
  g.add(block(73, 40, 1.6, board, 0, 0, lift));
  g.add(block(11, 22, 12, m.blueTerm, -29, 0, top));
  for (let i = 0; i < 4; i++) g.add(post(1.8, 0.8, m.silver, -29, -7.5 + i * 5, top + 12, 10));
  g.add(block(16, 15, 13, m.tape, -6, 4, top));
  g.add(block(18, 4, 13, m.core, -6, 4, top + 0.2));
  for (const [x, y] of [[12, 10], [12, -8], [22, 2]] as const) g.add(block(5, 6, 1.5, m.black, x, y, top));
  for (const y of [-12, -4]) g.add(block(4.5, 6.5, 3.5, m.white, 26, y, top));
  g.add(post(3.2, 9, m.capSleeve, 6, -12, top, 16));
  g.add(block(1.6, 0.9, 0.6, m.redLed, 30, 14, top));
  return { group: g, height: top + 13, terminal: new THREE.Vector3(-29, 0, top + 12) };
}

/** GY-521 breakout with the MPU6050 (21 x 16 mm) */
function gy521(m: Mats, board: THREE.MeshStandardMaterial) {
  const g = new THREE.Group();
  const lift = 2.5;
  const top = lift + 1.6;
  g.add(pins(8, m.gold, -8.89, -6.7, 0, lift + 1.6));
  g.add(block(21, 16, 1.6, board, 0, 0, lift));
  g.add(block(4, 4, 0.9, m.black, 0, 1.5, top));
  g.add(block(3, 3, 1.1, m.black, -6, 4.5, top));
  for (const x of [-7.5, 7.5]) g.add(post(1.5, 0.05, m.copper, x, 5.5, top, 12));
  g.add(block(1.6, 0.9, 0.6, m.redLed, 6, -3, top));
  return { group: g, height: top + 1.1 };
}

/** KY-020 style module carrying the SW-520D ball tilt switch (25 x 15 mm) */
function ky020(m: Mats, board: THREE.MeshStandardMaterial) {
  const g = new THREE.Group();
  const lift = 2.5;
  const top = lift + 1.6;
  g.add(pins(3, m.gold, -2.54, 11, 0, lift + 1.6, 'y'));
  g.add(block(25, 15, 1.6, board, 0, 0, lift));
  const sw = post(3, 12, std('#3d4248', 0.35, 0.6), -4, 0, top + 1.5, 18);
  g.add(sw);
  for (const y of [-1.3, 1.3]) g.add(block(0.5, 0.5, 1.5, m.silver, -4, y, top));
  g.add(block(3.2, 1.6, 0.6, m.black, 5, 4, top));
  g.add(block(1.6, 0.9, 0.6, m.redLed, 5, -4, top));
  return { group: g, height: top + 13.5 };
}

/**
 * HC-SR04 (45 x 20 mm) soldered upright along the right edge of the board,
 * transducers pointing out past the edge (down, once the board is in the box).
 */
function hcsr04Edge(m: Mats, board: THREE.MeshStandardMaterial) {
  const g = new THREE.Group();
  const x0 = BOARD.w / 2 + 1;
  g.add(part(new THREE.BoxGeometry(1.6, 45, 20), board, x0 + 0.8, SONAR.y, 10));
  for (const dy of [-13, 13]) {
    const can = part(new THREE.CylinderGeometry(8, 8, 12, 28), m.silver, x0 + 1.6 + 6, SONAR.y + dy, SONAR.z);
    can.rotation.z = Math.PI / 2;
    const grille = part(new THREE.CylinderGeometry(6.8, 6.8, 0.3, 24), m.mesh, x0 + 1.6 + 12.1, SONAR.y + dy, SONAR.z);
    grille.rotation.z = Math.PI / 2;
    g.add(can, grille);
  }
  g.add(part(new THREE.BoxGeometry(3.5, 11, 4.5), m.silver, x0 - 1.8, SONAR.y, 12));
  for (const dy of [-6, 0, 6]) g.add(part(new THREE.BoxGeometry(1.5, 4, 5), m.black, x0 - 0.8, SONAR.y + dy, 6));
  const pinsAt = [-3.81, -1.27, 1.27, 3.81].map((dy) => new THREE.Vector3(x0 - 1, SONAR.y + dy, 1.5));
  for (const p of pinsAt) g.add(part(new THREE.BoxGeometry(2.6, 0.64, 0.64), m.gold, p.x, p.y, p.z));
  return { group: g, pins: pinsAt };
}

/** RCWL-1655 board (37 x 33 mm), mounted face down and raised over the ESP32 as on the bench build */
function rcwl1655(m: Mats) {
  const g = new THREE.Group();
  const lift = 15;
  for (const [x, y] of [[-15, -13], [15, -13], [-15, 13], [15, 13]] as const) g.add(post(1.2, lift, m.gold, x, y, 0, 6));
  g.add(block(37, 33, 1.6, std('#1d4fa8', 0.5), 0, 0, lift));
  g.add(block(8, 5.5, 6, m.white, 2, -2, lift + 1.6));
  for (let i = 0; i < 3; i++) g.add(block(0.5, 0.5, 4, m.gold, 0.5 + i * 1.5, -2, lift + 3));
  g.add(block(1.5, 1.5, 1, m.black, 9, -2, lift + 1.6));
  for (const [x, y] of [[-11, 4], [-8, 1], [-11, -2], [-8, -5]] as const) g.add(post(0.9, 0.3, m.silver, x, y, lift + 1.6, 8));
  const print = label('RCWL-1655', 16, 4, '#e2e8f0');
  print.position.set(4, -10, lift + 1.65);
  g.add(print);
  return { group: g, height: lift + 7.6, jst: new THREE.Vector3(2, -2, lift + 7.6) };
}

/** USB-C Li-ion charger module, TP4056 type (17 x 28 mm, standing on its long edge in the photo) */
function tp4056(m: Mats) {
  const g = new THREE.Group();
  g.add(block(17, 28, 1.6, std('#1d5cc4', 0.5), 0, 0, 0));
  g.add(block(9, 7.5, 3.2, m.silver, 0, 11.5, 1.6));
  g.add(block(5, 4, 1.4, m.black, 0, 1, 1.6));
  g.add(block(3, 3, 1, m.black, -4, -6, 1.6));
  g.add(block(1.6, 0.9, 0.6, m.redLed, 5, 5, 1.6));
  g.add(block(1.6, 0.9, 0.6, m.blueLed, 5, 2, 1.6));
  for (const [x, y] of [[-6, -12.5], [6, -12.5], [-6, -9], [6, -9]] as const) g.add(post(1, 0.4, m.silver, x, y, 1.6, 8));
  return { group: g, height: 4.8, usb: new THREE.Vector3(0, 15, 3.2), bat: new THREE.Vector3(-6, -12.5, 2), out: new THREE.Vector3(6, -12.5, 2) };
}

/** Pink 18650 cell lying on the board, glued down */
function cell18650() {
  const g = new THREE.Group();
  const body = part(new THREE.CylinderGeometry(9, 9, 63, 28), std('#d98cc8', 0.35), 0, 0, 9);
  g.add(body);
  const top = part(new THREE.CylinderGeometry(3, 3, 1.4, 16), std('#cfd4da', 0.25, 0.9), 0, 32.2, 9);
  const base = part(new THREE.CylinderGeometry(8.4, 8.4, 0.8, 24), std('#cfd4da', 0.25, 0.9), 0, -31.9, 9);
  g.add(top, base);
  return { group: g, height: 18, plus: new THREE.Vector3(0, 33, 9), minus: new THREE.Vector3(0, -32.5, 9) };
}

/** White sticker with a QR-like pattern (fixed, so every render looks the same) */
function qrSticker(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 84;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 84, 84);
    ctx.fillStyle = '#0f172a';
    let seed = 7;
    for (let y = 0; y < 21; y++) {
      for (let x = 0; x < 21; x++) {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        const finder = (x < 7 || x > 13) && y < 7 ? true : x < 7 && y > 13;
        const on = finder ? (x % 6 === 0 || y % 6 === 0 || (x % 7 > 1 && x % 7 < 5 && y % 7 > 1 && y % 7 < 5)) : seed % 3 === 0;
        if (on) ctx.fillRect(x * 4, y * 4, 4, 4);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
}

/** Small black DC-DC converter with its QR sticker */
function dcdc(m: Mats) {
  const g = new THREE.Group();
  const lift = 6;
  g.add(block(22, 20, lift, m.header, 0, 0, 0));
  g.add(block(22, 20, 1.6, std('#121418', 0.6), 0, 0, lift));
  const sticker = qrSticker(12, 12);
  sticker.position.set(-3, 2, lift + 1.65);
  g.add(sticker);
  g.add(block(5, 5, 3.5, std('#2b2f36', 0.5, 0.3), 6, -5, lift + 1.6));
  return { group: g, height: lift + 5, vin: new THREE.Vector3(-10, -9, lift + 1.6), vout: new THREE.Vector3(10, -9, lift + 1.6) };
}

/** Hi-Link HLK-PM01 style mains to 5 V module (34 x 20 x 15 mm), standing on its end */
function acdcModule(m: Mats) {
  const g = new THREE.Group();
  g.add(block(20, 34, 15, m.header, 0, 0, 0));
  const print = label('HLK-PM01  AC-DC 5V', 30, 6, '#e2e8f0');
  print.rotation.z = Math.PI / 2;
  print.position.set(0, 0, 15.05);
  g.add(print);
  for (const x of [-5, 5]) {
    g.add(block(0.8, 4, 0.8, m.gold, x, 18.5, 7));
    g.add(block(0.8, 4, 0.8, m.gold, x, -18.5, 7));
  }
  return { group: g, ac: new THREE.Vector3(0, 20, 7.5), dc: new THREE.Vector3(0, -20, 7.5) };
}

/** Round piezo buzzer, about 28 mm across */
function buzzer(m: Mats) {
  const g = new THREE.Group();
  g.add(post(14, 15, m.header, 0, 0, 0, 36));
  g.add(post(2.2, 0.4, std('#050506', 0.9), 0, 0, 15, 16));
  return g;
}

/** 5 mm LED on flying leads, heat-shrink over the joints */
function led5mm(colour: string, sleeve: string) {
  const g = new THREE.Group();
  const lens = std(colour, 0.15, 0, colour);
  lens.transparent = true;
  lens.opacity = 0.85;
  lens.emissiveIntensity = 0.5;
  g.add(post(2.5, 6, lens, 0, 0, 3, 16));
  const dome = part(new THREE.SphereGeometry(2.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), lens, 0, 0, 9);
  dome.rotation.x = Math.PI / 2;
  g.add(dome);
  g.add(post(2.9, 1, lens, 0, 0, 2.5, 16));
  g.add(post(1.6, 8, std(sleeve, 0.6), 0, 0, -6, 12));
  return { group: g, lens };
}

/** Red rocker power switch through the right-hand wall of the box */
function rocker(m: Mats) {
  const g = new THREE.Group();
  g.add(part(new THREE.BoxGeometry(18, 13, 11), m.header, -9, 0, 0));
  g.add(part(new THREE.BoxGeometry(2, 15, 21), m.header, 1, 0, 0));
  const paddle = part(new THREE.BoxGeometry(4, 11, 17), std('#dc2626', 0.4), 3.5, 0, 0);
  paddle.rotation.y = 0.18;
  g.add(paddle);
  for (const z of [-3, 3]) g.add(part(new THREE.BoxGeometry(6, 0.6, 2.5), m.silver, -20, 0, z));
  return g;
}

/** Translucent blobs of hot glue */
function glue(points: [number, number, number, number][]) {
  const mat = new THREE.MeshPhysicalMaterial({ color: '#f1f5f9', roughness: 0.15, transmission: 0.6, transparent: true, opacity: 0.55, depthWrite: false });
  const g = new THREE.Group();
  for (const [x, y, z, r] of points) {
    const blob = part(new THREE.SphereGeometry(r, 12, 8), mat, x, y, z);
    blob.scale.set(1.2, 0.9, 0.55);
    g.add(blob);
  }
  return g;
}

/** Perforated board: copper ring pads on a 2.54 mm grid, two instanced draws */
function perfboard(m: Mats) {
  const g = new THREE.Group();
  g.add(block(BOARD.w, BOARD.h, BOARD.thick, m.phenolic, 0, 0, -BOARD.thick));
  const cols = Math.floor((BOARD.w - 5) / 2.54);
  const rows = Math.floor((BOARD.h - 5) / 2.54);
  const pads = new THREE.InstancedMesh(new THREE.CircleGeometry(0.95, 10), m.copper, cols * rows);
  const holes = new THREE.InstancedMesh(new THREE.CircleGeometry(0.42, 8), m.hole, cols * rows);
  const mat = new THREE.Matrix4();
  let i = 0;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const x = (c - (cols - 1) / 2) * 2.54;
      const y = (r - (rows - 1) / 2) * 2.54;
      mat.makeTranslation(x, y, 0.02);
      pads.setMatrixAt(i, mat);
      mat.makeTranslation(x, y, 0.04);
      holes.setMatrixAt(i, mat);
      i += 1;
    }
  }
  g.add(pads, holes);
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    g.add(post(2.4, BOARD.standoff, m.standoff, x * (BOARD.w / 2 - 4), y * (BOARD.h / 2 - 4), -BOARD.thick - BOARD.standoff, 6));
    g.add(post(2.6, 1.2, m.silver, x * (BOARD.w / 2 - 4), y * (BOARD.h / 2 - 4), 0, 6));
  }
  return g;
}

// ------------------------------------------------------------------ interior

/** Where each fitted board sits on the zero PCB, board millimetres (as on the bench build) */
const SLOTS: Partial<Record<ModuleKind, { x: number; y: number; turn?: number }>> = {
  mcu: { x: -36, y: 14, turn: Math.PI / 2 },
  voltage: { x: -22, y: -12 },
  imu: { x: 10, y: -32 },
  tilt: { x: -30, y: -36 }
};

const WIRE_COLOURS = ['#dc2626', '#111827', '#dc2626', '#111827', '#f59e0b', '#16a34a', '#2563eb', '#a855f7'];

function wire(points: THREE.Vector3[], colour: string, radius = 0.55) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 56, radius, 6, false), std(colour, 0.55));
  mesh.userData.indexCount = mesh.geometry.index?.count ?? 0;
  return mesh;
}

/** Two leads twisted round each other along a path, like the red and yellow pair on the bench build */
function twistedPair(points: THREE.Vector3[], colours: [string, string], radius = 0.75) {
  const path = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const frames = path.computeFrenetFrames(80, false);
  return colours.map((colour, k) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 80; i++) {
      const a = (i / 80) * Math.PI * 2 * 9 + k * Math.PI;
      const off = frames.normals[i].clone().multiplyScalar(Math.cos(a) * radius * 1.1).add(frames.binormals[i].clone().multiplyScalar(Math.sin(a) * radius * 1.1));
      pts.push(path.getPointAt(i / 80).add(off));
    }
    return wire(pts, colour, radius);
  });
}

export function buildInterior(modules: InteriorModule[], opts: { gateway: boolean }): Interior {
  const m = MATERIALS();
  // Power LEDs are always lit; the blue one on the ESP32 blinks when a packet goes out
  m.redLed.emissiveIntensity = 1.2;
  const root = new THREE.Group();
  root.scale.setScalar(MM);
  const inside = new THREE.Group();
  root.add(inside);

  // The board, turned so the HC-SR04 edge faces the ground
  const board = perfboard(m);
  board.position.set(0, BOARD_CY, BOARD_TOP);
  board.rotation.z = -Math.PI / 2;
  board.updateMatrix();
  inside.add(board);
  const edge = new THREE.Group();
  edge.position.copy(board.position);
  edge.rotation.copy(board.rotation);
  root.add(edge);
  /** Board millimetres to box millimetres */
  const toBox = (v: THREE.Vector3) => v.clone().applyMatrix4(board.matrix);

  const parts: InteriorPart[] = [];
  const wires: THREE.Mesh[] = [];
  const anchors = new Map<string, THREE.Vector3>();
  const glow = new Map<string, THREE.MeshStandardMaterial[]>();
  const metres = (v: THREE.Vector3) => v.clone().multiplyScalar(MM);
  let order = 0;
  const place = (object: THREE.Object3D, x: number, y: number, z = 0, turn = 0) => {
    object.position.set(x, y, z);
    object.rotation.z = turn;
    board.add(object);
    parts.push({ object, restZ: z, order: order++ });
  };

  // ESP32 header pins, right-hand row, top to bottom; wires land on the pads beside them
  const esp = SLOTS.mcu!;
  let nextPin = 0;
  const espPin = () => toBox(new THREE.Vector3(esp.x + 15.3, esp.y + 17.78 - (nextPin++ % 15) * 2.54, 0.6));
  const run = (from: THREE.Vector3, to: THREE.Vector3, lift = 10, colour = WIRE_COLOURS[wires.length % WIRE_COLOURS.length]) => {
    const mid = from.clone().lerp(to, 0.5).setZ(Math.max(from.z, to.z) + lift);
    const w = wire([from, from.clone().setZ(from.z + 3), mid, to.clone().setZ(to.z + 3), to], colour);
    wires.push(w);
    inside.add(w);
  };

  const mcu = modules.find((mod) => mod.kind === 'mcu');
  for (const mod of [...modules].sort((a, b) => Number(b.kind === 'mcu') - Number(a.kind === 'mcu'))) {
    const colour = mod.kind === 'mcu' ? '#141820' : mod.kind === 'meter' ? '#1f6b3c' : '#1d5cc4';
    const boardMat = pcb(colour, mod.dim);
    const glowing: THREE.MeshStandardMaterial[] = [boardMat];
    const slot = SLOTS[mod.kind];
    let height = 0;
    let headers: THREE.Vector3[] = [];

    switch (mod.kind) {
      case 'mcu': {
        const b = devkit(m, boardMat);
        glowing.push(b.led);
        place(b.group, slot!.x, slot!.y, 0, slot!.turn);
        height = b.height;
        break;
      }
      case 'voltage':
      case 'meter': {
        let term: THREE.Vector3;
        let centre: THREE.Vector3;
        if (mod.kind === 'voltage') {
          const b = zmpt(m, boardMat);
          place(b.group, slot!.x, slot!.y);
          headers = [-1, 0, 1].map((k) => toBox(new THREE.Vector3(slot!.x + 22, slot!.y + k * 2.54, 5)));
          term = toBox(b.terminal.clone().add(new THREE.Vector3(slot!.x, slot!.y, 0)));
          centre = toBox(new THREE.Vector3(slot!.x, slot!.y, b.height));
        } else {
          // The meter is too big for the zero PCB: it sits on its own pillars in the space above it
          const b = pzem(m, boardMat);
          b.group.position.copy(METER_AT);
          inside.add(b.group);
          parts.push({ object: b.group, restZ: METER_AT.z, order: order++ });
          for (const [x, y] of [[-33, -17], [33, -17], [-33, 17], [33, 17]] as const) inside.add(post(1.6, METER_AT.z - BACK_Z, m.standoff, METER_AT.x + x, METER_AT.y + y, BACK_Z, 6));
          headers = [-1, 0, 1].map((k) => new THREE.Vector3(METER_AT.x + 33.5, METER_AT.y + k * 2.54, METER_AT.z + 5));
          term = b.terminal.clone().add(METER_AT);
          centre = METER_AT.clone().setZ(METER_AT.z + b.height);
          // Mains feed in through the side gland, through the current transformer, up to the terminal block
          const ct = new THREE.Mesh(new THREE.TorusGeometry(8, 3.2, 12, 28), m.black);
          ct.position.set(INNER_HALF_W - 12, OPENINGS.gland.y + 8, OPENINGS.gland.z);
          ct.rotation.x = Math.PI / 2;
          inside.add(ct);
          const base = new THREE.Vector3(INNER_HALF_W + 3, OPENINGS.gland.y, OPENINGS.gland.z);
          const feed = wire([base, ct.position.clone().setY(ct.position.y - 6), ct.position.clone().setY(ct.position.y + 8), new THREE.Vector3(INNER_HALF_W - 6, 30, BOARD_TOP + 30), term.clone().setZ(term.z + 8), term], '#475569', 2);
          wires.push(feed);
          inside.add(feed);
        }
        height = 0;
        // Probe leads: a twisted red and yellow pair from the screw terminal out through the floor
        const exit = new THREE.Vector3(OPENINGS.probe.x, FLOOR_Y - 3, OPENINGS.probe.z);
        for (const w of twistedPair([term, term.clone().setZ(term.z + 6), new THREE.Vector3(term.x + 10, FLOOR_Y + 30, BOARD_TOP + 26), exit.clone().setY(FLOOR_Y + 8), exit], ['#dc2626', '#facc15'])) {
          wires.push(w);
          inside.add(w);
        }
        for (const h of headers) run(h, espPin());
        anchors.set(mod.id, centre.multiplyScalar(MM));
        glow.set(mod.id, mod.live ? glowing : []);
        continue;
      }
      case 'imu': {
        const b = gy521(m, boardMat);
        place(b.group, slot!.x, slot!.y);
        height = b.height;
        headers = [0, 1, 2, 3].map((i) => toBox(new THREE.Vector3(slot!.x - 8.89 + i * 2.54, slot!.y - 6.7, 5)));
        break;
      }
      case 'tilt': {
        const b = ky020(m, boardMat);
        place(b.group, slot!.x, slot!.y);
        height = b.height;
        headers = [-1, 0, 1].map((k) => toBox(new THREE.Vector3(slot!.x + 11, slot!.y + k * 2.54, 5)));
        break;
      }
      case 'ultrasonic': {
        // Stays drawn with the door shut: its transducers stick out under the box
        const b = hcsr04Edge(m, boardMat);
        edge.add(b.group);
        for (const p of b.pins) run(toBox(p), espPin(), 14);
        anchors.set(mod.id, metres(toBox(new THREE.Vector3(BOARD.w / 2 + 2, SONAR.y, 20))));
        anchors.set('ultrasonic', metres(toBox(new THREE.Vector3(BOARD.w / 2 + 16, SONAR.y, SONAR.z))));
        glow.set(mod.id, mod.live ? glowing : []);
        continue;
      }
      default:
        continue;
    }

    for (const h of headers) run(h, espPin());
    const centre = new THREE.Vector3(slot!.x, slot!.y, height);
    anchors.set(mod.id, metres(toBox(centre)));
    glow.set(mod.id, mod.live ? glowing : []);
  }

  // Parts every node of this build carries, whatever sensors are fitted
  const rcwl = rcwl1655(m);
  place(rcwl.group, -12, 24);
  run(toBox(rcwl.jst.clone().add(new THREE.Vector3(-12, 24, 0))), espPin(), 6, '#dc2626');

  const charger = tp4056(m);
  place(charger.group, 34, 30);
  const cell = cell18650();
  place(cell.group, 36, -19);
  const conv = dcdc(m);
  place(conv.group, 14, -6);
  const at = (v: THREE.Vector3, x: number, y: number) => toBox(v.clone().add(new THREE.Vector3(x, y, 0)));
  run(at(charger.bat, 34, 30), at(cell.plus, 36, -19), 6, '#dc2626');
  run(at(charger.bat, 32, 30), at(cell.minus, 36, -19), 9, '#111827');

  // Power switch inside the box, on a bracket off the right wall, paddle to the front
  const sw = rocker(m);
  sw.position.set(INNER_HALF_W - 14, OPENINGS.rocker.y, OPENINGS.rocker.z);
  sw.rotation.y = -Math.PI / 2;
  inside.add(sw);
  parts.push({ object: sw, restZ: sw.position.z, order: order++ });
  inside.add(block(14, 4, OPENINGS.rocker.z - BACK_Z - 20, m.header, INNER_HALF_W - 14, OPENINGS.rocker.y - 9, BACK_Z));
  const swPin = new THREE.Vector3(INNER_HALF_W - 14, OPENINGS.rocker.y, OPENINGS.rocker.z - 20);
  run(at(charger.out, 34, 30), swPin, 8, '#dc2626');
  run(swPin.clone().setZ(swPin.z - 3), at(conv.vin, 14, -6), 10, '#dc2626');
  run(at(conv.vout, 14, -6), espPin(), 8, '#dc2626');

  // Buzzer and the two status LEDs hang on their leads above the board
  const horn = buzzer(m);
  horn.position.set(-35, OPENINGS.sound.y, BOARD_TOP + 1);
  inside.add(horn);
  parts.push({ object: horn, restZ: horn.position.z, order: order++ });
  run(horn.position.clone().add(new THREE.Vector3(8, -10, 8)), espPin(), 14, '#111827');
  run(horn.position.clone().add(new THREE.Vector3(10, -9, 10)), espPin(), 16, '#dc2626');
  const leds: THREE.MeshStandardMaterial[] = [];
  for (const [x, colour, sleeve] of [[5, '#22c55e', '#15803d'], [13, '#ef4444', '#dc2626']] as const) {
    const l = led5mm(colour, sleeve);
    l.group.position.set(x, 30, BOARD_TOP + 8);
    inside.add(l.group);
    parts.push({ object: l.group, restZ: l.group.position.z, order: order++ });
    leds.push(l.lens);
    run(l.group.position.clone().setZ(BOARD_TOP + 2), espPin(), 8, sleeve);
  }
  if (mcu?.live) glow.set('status-leds', leds);

  // Mains in: the AC-DC module on the back wall, fed through the side gland by a twisted brown and blue pair
  const acdc = acdcModule(m);
  acdc.group.position.copy(ACDC_AT);
  inside.add(acdc.group);
  parts.push({ object: acdc.group, restZ: ACDC_AT.z, order: order++ });
  const glandIn = new THREE.Vector3(INNER_HALF_W + 3, OPENINGS.gland.y, OPENINGS.gland.z);
  const acPins = acdc.ac.clone().add(ACDC_AT);
  for (const w of twistedPair([glandIn, glandIn.clone().setX(INNER_HALF_W - 8), new THREE.Vector3(INNER_HALF_W - 6, -30, BOARD_TOP + 22), acPins.clone().setZ(acPins.z + 6), acPins], ['#92400e', '#1d4ed8'], 0.9)) {
    wires.push(w);
    inside.add(w);
  }
  run(acdc.dc.clone().add(ACDC_AT), at(charger.usb, 34, 30), 10, '#dc2626');
  // Solar panel lead down through the neck to the charger
  const roofIn = new THREE.Vector3(6, INNER_HALF_H + 2, 0);
  const solar = wire([roofIn, roofIn.clone().setY(INNER_HALF_H - 12), new THREE.Vector3(30, 40, BOARD_TOP + 30), at(charger.usb, 30, 30).setZ(BOARD_TOP + 10), at(charger.usb, 30, 30)], '#111827', 0.9);
  wires.push(solar);
  inside.add(solar);

  // A gateway's USB lead to the backend leaves by the side gland; the charger's USB-C port lines up with its slot in the wall
  if (opts.gateway) {
    const from = toBox(new THREE.Vector3(esp.x, esp.y + 28, 11.5));
    const exit = new THREE.Vector3(INNER_HALF_W + 3, OPENINGS.gland.y, OPENINGS.gland.z);
    const lead = wire([from, from.clone().setZ(from.z + 6), new THREE.Vector3(INNER_HALF_W - 8, -40, BOARD_TOP + 24), exit.clone().setX(INNER_HALF_W - 10), exit], '#1f2937', 1.5);
    wires.push(lead);
    inside.add(lead);
  }

  inside.add(glue([
    [toBox(new THREE.Vector3(26, 44, 1)).x, toBox(new THREE.Vector3(26, 44, 1)).y, BOARD_TOP + 1, 3],
    [toBox(new THREE.Vector3(42, 16, 1)).x, toBox(new THREE.Vector3(42, 16, 1)).y, BOARD_TOP + 2, 3.5],
    [toBox(new THREE.Vector3(28, -40, 1)).x, toBox(new THREE.Vector3(28, -40, 1)).y, BOARD_TOP + 3, 4],
    [toBox(new THREE.Vector3(48, 4, 1)).x, toBox(new THREE.Vector3(48, 4, 1)).y, BOARD_TOP + 2, 3],
    [toBox(new THREE.Vector3(-28, 40, 16)).x, toBox(new THREE.Vector3(-28, 40, 16)).y, BOARD_TOP + 16, 2.5],
    [toBox(new THREE.Vector3(4, 8, 16)).x, toBox(new THREE.Vector3(4, 8, 16)).y, BOARD_TOP + 16, 2.5]
  ]));

  anchors.set('power', metres(toBox(new THREE.Vector3(36, 10, 18))));
  anchors.set('mains', metres(ACDC_AT.clone().setZ(ACDC_AT.z + 15)));
  anchors.set('alarm', metres(horn.position.clone().setZ(horn.position.z + 15)));
  return { root, inside, parts, wires, anchors, glow };
}

// ------------------------------------------------------------------ shell

const CHARCOAL = '#2a2d33';
const ORANGE = '#f97316';

/** Rectangle with chamfered corners, centred on the origin */
function chamferRect(w: number, h: number, c: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + c, -h / 2);
  s.lineTo(w / 2 - c, -h / 2);
  s.lineTo(w / 2, -h / 2 + c);
  s.lineTo(w / 2, h / 2 - c);
  s.lineTo(w / 2 - c, h / 2);
  s.lineTo(-w / 2 + c, h / 2);
  s.lineTo(-w / 2, h / 2 - c);
  s.lineTo(-w / 2, -h / 2 + c);
  s.closePath();
  return s;
}

const rectShape = (x0: number, y0: number, x1: number, y1: number) => {
  const s = new THREE.Shape();
  s.moveTo(x0, y0);
  s.lineTo(x1, y0);
  s.lineTo(x1, y1);
  s.lineTo(x0, y1);
  s.closePath();
  return s;
};
const roundHole = (x: number, y: number, r: number) => new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true);
const slotHole = (x: number, y: number, w: number, h: number) => {
  const p = new THREE.Path();
  p.moveTo(x - w / 2, y - h / 2);
  p.lineTo(x - w / 2, y + h / 2);
  p.lineTo(x + w / 2, y + h / 2);
  p.lineTo(x + w / 2, y - h / 2);
  p.closePath();
  return p;
};
const slab = (shape: THREE.Shape, depth: number, mat: THREE.Material) =>
  new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 28 }), mat);

/** Monocrystalline cells with their silver busbars */
function solarCells(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#c7ccd3';
    ctx.fillRect(0, 0, 256, 256);
    const n = 4;
    const cell = 256 / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        ctx.fillStyle = '#16264a';
        ctx.fillRect(i * cell + 3, j * cell + 3, cell - 6, cell - 6);
        ctx.fillStyle = 'rgba(203, 213, 225, 0.75)';
        for (const k of [0.33, 0.66]) ctx.fillRect(i * cell + 3, j * cell + cell * k, cell - 6, 1.5);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  // A basic material, so the texture is released with the mesh when the scene rebuilds
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
}

/** The branding sticker on the front cover, drawn once to a canvas */
function brandingSticker(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = Math.round((480 * h) / w);
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  if (ctx) {
    const c = (CASE.chamfer / w) * W;
    const outline = (inset: number) => {
      ctx.beginPath();
      ctx.moveTo(c + inset, inset);
      ctx.lineTo(W - c - inset, inset);
      ctx.lineTo(W - inset, c + inset);
      ctx.lineTo(W - inset, H - c - inset);
      ctx.lineTo(W - c - inset, H - inset);
      ctx.lineTo(c + inset, H - inset);
      ctx.lineTo(inset, H - c - inset);
      ctx.lineTo(inset, c + inset);
      ctx.closePath();
    };
    outline(0);
    ctx.fillStyle = '#1d2026';
    ctx.fill();
    // Orange brackets running up each side from the chamfered corners
    ctx.strokeStyle = ORANGE;
    ctx.lineWidth = 12;
    ctx.lineCap = 'square';
    const run = H * 0.22;
    for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const x = sx ? W - 16 : 16;
      const y = sy ? H - 16 : 16;
      const dx = sx ? -1 : 1;
      const dy = sy ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(x + dx * (c + 20), y);
      ctx.lineTo(x + dx * c * 0.7, y);
      ctx.lineTo(x, y + dy * c * 0.7);
      ctx.lineTo(x, y + dy * run);
      ctx.stroke();
    }
    // Cloud with an alert mark
    const cx = W / 2;
    const cy = H * 0.33;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx - 38, cy + 8, 30, Math.PI * 0.5, Math.PI * 1.45);
    ctx.arc(cx, cy - 16, 42, Math.PI * 1.12, Math.PI * 1.9);
    ctx.arc(cx + 44, cy + 10, 28, Math.PI * 1.55, Math.PI * 0.5);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = ORANGE;
    ctx.fillRect(cx - 5, cy - 14, 10, 28);
    ctx.fillRect(cx - 5, cy + 22, 10, 10);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 ${Math.round(W * 0.15)}px Inter, system-ui, sans-serif`;
    ctx.fillText('NIRIKSHA', cx, H * 0.52);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `500 ${Math.round(W * 0.052)}px Inter, system-ui, sans-serif`;
    ['IoT-Based Environmental', 'Hazard Detection', 'with Early Warning'].forEach((line, i) => ctx.fillText(line, cx, H * 0.6 + i * W * 0.07));
    // Recess for the three status LEDs
    ctx.fillStyle = '#121418';
    ctx.beginPath();
    ctx.roundRect(cx - W * 0.2, H * 0.84, W * 0.4, H * 0.07, 18);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
}

function screw(steel: THREE.Material, slotMat: THREE.Material) {
  const g = new THREE.Group();
  const head = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 2, 20), steel);
  head.rotation.x = Math.PI / 2;
  head.position.z = 1;
  g.add(head);
  for (const turn of [0, Math.PI / 2]) {
    const cut = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.8, 0.6), slotMat);
    cut.position.z = 2.05;
    cut.rotation.z = turn;
    g.add(cut);
  }
  return g;
}

/** The case, in millimetres, origin at the centre of the box; the cover can be unscrewed and set aside. */
export function buildShell(light: NodeLight): Shell {
  const group = new THREE.Group();
  group.scale.setScalar(MM);
  const body = std(CHARCOAL, 0.62, 0.08);
  const coverMat = std('#30343b', 0.55, 0.08);
  const accent = std(ORANGE, 0.45);
  const dark = std('#0b0c0f', 0.9);
  const steel = std('#9aa3ad', 0.3, 0.9);
  const { w, h, d, wall, chamfer: c } = CASE;
  const pickables: THREE.Mesh[] = [];
  const add = (mesh: THREE.Mesh, pick = true) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (pick) pickables.push(mesh);
    return mesh;
  };

  // Back
  const back = add(slab(chamferRect(w, h, c), wall, body));
  back.position.z = -d / 2;

  // Right wall (as seen from the front): vents, USB-C charging slot and the mains cable gland
  const right = rectShape(-d / 2, -(h / 2 - c), d / 2, h / 2 - c);
  for (let i = 0; i < 5; i++) right.holes.push(slotHole(2, 4 + i * 8, 26, 3));
  right.holes.push(slotHole(OPENINGS.usbC.z, OPENINGS.usbC.y, 9.5, 3.8));
  right.holes.push(roundHole(OPENINGS.gland.z, OPENINGS.gland.y, OPENINGS.gland.r));
  const rightWall = add(slab(right, wall, body));
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.x = w / 2;

  // Left wall: sound hole for the buzzer, ringed in orange
  const left = rectShape(-d / 2, -(h / 2 - c), d / 2, h / 2 - c);
  left.holes.push(roundHole(OPENINGS.sound.z, OPENINGS.sound.y, OPENINGS.sound.r));
  const leftWall = add(slab(left, wall, body));
  leftWall.rotation.y = -Math.PI / 2;
  leftWall.position.x = -w / 2 + wall;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(OPENINGS.sound.r + 1.6, 1.1, 8, 24), accent);
  ring.rotation.y = Math.PI / 2;
  ring.position.set(-w / 2 - 0.3, OPENINGS.sound.y, OPENINGS.sound.z);
  group.add(ring);

  // Floor: the ultrasonic port and the probe lead hole
  const floor = rectShape(-(w / 2 - c), -d / 2, w / 2 - c, d / 2);
  floor.holes.push(roundHole(OPENINGS.port.x, OPENINGS.port.z, OPENINGS.port.r));
  floor.holes.push(roundHole(OPENINGS.probe.x, OPENINGS.probe.z, OPENINGS.probe.r));
  const floorSlab = add(slab(floor, wall, body));
  floorSlab.rotation.x = Math.PI / 2;
  floorSlab.position.y = -h / 2 + wall;

  // Roof, with the cable passage into the neck
  const roof = rectShape(-(w / 2 - c), -d / 2, w / 2 - c, d / 2);
  roof.holes.push(roundHole(0, 0, 10));
  const roofSlab = add(slab(roof, wall, body));
  roofSlab.rotation.x = Math.PI / 2;
  roofSlab.position.y = h / 2;

  // Chamfered corners
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const strip = add(new THREE.Mesh(new THREE.BoxGeometry(c * Math.SQRT2, wall, d), body));
    strip.position.set(sx * (w / 2 - c / 2 - wall * 0.35), sy * (h / 2 - c / 2 - wall * 0.35), 0);
    strip.rotation.z = sx * sy > 0 ? -Math.PI / 4 : Math.PI / 4;
  }

  // Screw bosses for the cover
  const bosses = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => [sx * (w / 2 - 11), sy * (h / 2 - 11)] as const);
  for (const [x, y] of bosses) {
    const boss = add(new THREE.Mesh(new THREE.CylinderGeometry(5, 5, d - wall - 1, 18), body), false);
    boss.rotation.x = Math.PI / 2;
    boss.position.set(x, y, wall / 2 - 0.5);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(1.7, 12), dark);
    hole.position.set(x, y, d / 2 - 0.9);
    group.add(hole);
  }

  // Neck and square mounting plate on top, orange ring where the neck meets the case
  const neck = add(new THREE.Mesh(new THREE.CylinderGeometry(CASE.neckR, CASE.neckR, CASE.neckH, 40), body));
  neck.position.y = h / 2 + CASE.neckH / 2;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(CASE.neckR + 1, CASE.neckR + 1, 3.5, 40), accent);
  collar.position.y = h / 2 + 1.75;
  group.add(collar);
  for (const x of [-9, 9]) {
    const port = new THREE.Mesh(new THREE.CircleGeometry(4.5, 16), dark);
    port.position.set(x, h / 2 + CASE.neckH * 0.55, CASE.neckR + 0.05);
    group.add(port);
  }
  const plate = add(slab(chamferRect(CASE.plate, CASE.plate, 10), CASE.plateT, body));
  plate.rotation.x = Math.PI / 2;
  plate.position.y = h / 2 + CASE.neckH + CASE.plateT;
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 1.4, 12), steel);
    bolt.position.set(sx * 42, h / 2 + CASE.neckH + CASE.plateT + 0.7, sz * 42);
    group.add(bolt);
  }

  // Solar panel on the mounting plate, its lead dropping into one of the neck ports
  const top = h / 2 + CASE.neckH + CASE.plateT;
  const frame = add(new THREE.Mesh(new THREE.BoxGeometry(100, 3, 100), steel), false);
  frame.position.y = top + 1.5;
  const cells = solarCells(96, 96);
  cells.rotation.x = -Math.PI / 2;
  cells.position.y = top + 3.05;
  group.add(cells);
  const solarLead = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(9, top - 1, 40), new THREE.Vector3(10, top - 8, 32), new THREE.Vector3(9, h / 2 + CASE.neckH * 0.55, CASE.neckR + 6), new THREE.Vector3(9, h / 2 + CASE.neckH * 0.55, CASE.neckR - 1)]), 20, 1.2, 6, false),
    std('#111827', 0.6)
  );
  group.add(solarLead);

  // Weatherproofing: rubber gasket round the cover seam, sealed glands, a plug over the charging slot
  const rubber = std('#15171b', 0.95);
  const seal = chamferRect(w + 1, h + 1, c);
  seal.holes.push(chamferRect(w - 7, h - 7, c - 2));
  const gasket = slab(seal, 1.6, rubber);
  gasket.position.z = d / 2 - 0.6;
  group.add(gasket);
  const glandNut = (at: THREE.Vector3, axis: 'x' | 'y', r: number) => {
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(r + 3.5, r + 3.5, 5, 6), rubber);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r + 1, r + 2.5, 6, 16), rubber);
    const g = new THREE.Group();
    nut.position.y = -2.5;
    cap.position.y = -8;
    g.add(nut, cap);
    if (axis === 'x') g.rotation.z = Math.PI / 2;
    else g.rotation.z = 0;
    g.position.copy(at);
    group.add(g);
  };
  glandNut(new THREE.Vector3(w / 2, OPENINGS.gland.y, OPENINGS.gland.z), 'x', 4);
  glandNut(new THREE.Vector3(OPENINGS.probe.x, -h / 2, OPENINGS.probe.z), 'y', 2.5);
  const plug = new THREE.Mesh(new THREE.BoxGeometry(1.6, 8, 14), rubber);
  plug.position.set(w / 2 + 0.8, OPENINGS.usbC.y, OPENINGS.usbC.z);
  group.add(plug);
  const tab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 10, 3), rubber);
  tab.position.set(w / 2 + 0.6, OPENINGS.usbC.y - 8, OPENINGS.usbC.z);
  group.add(tab);

  // Front cover with the branding, the three status LEDs and its four screws
  const cover = new THREE.Group();
  cover.position.z = d / 2;
  group.add(cover);
  const coverSlab = slab(chamferRect(w, h, c), CASE.cover, coverMat);
  coverSlab.castShadow = true;
  cover.add(coverSlab);
  pickables.push(coverSlab);
  const sticker = brandingSticker(w - 8, h - 8);
  sticker.position.z = CASE.cover + 0.05;
  cover.add(sticker);
  const lit = { online: 0, none: -1, offline: 2 }[light];
  let led: THREE.Mesh | null = null;
  ['#22c55e', '#facc15', '#ef4444'].forEach((colour, i) => {
    const on = i === lit;
    const mat = new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: on ? 1.8 : 0.08, roughness: 0.2 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 12), mat);
    bulb.position.set((i - 1) * 11, -h / 2 + 26, CASE.cover);
    cover.add(bulb);
    if (on || (!led && i === 0)) led = bulb;
  });
  const screws = bosses.map(([x, y]) => {
    const s = screw(steel, dark);
    s.position.set(x, y, CASE.cover);
    cover.add(s);
    return s;
  });

  const smooth = (t: number) => t * t * (3 - 2 * t);
  const poseCover = (t: number) => {
    // Screws back out first, then the cover comes away and is set down beside the box
    const unscrew = THREE.MathUtils.clamp(t / 0.35, 0, 1);
    for (const s of screws) {
      s.rotation.z = -unscrew * Math.PI * 8;
      s.position.z = CASE.cover + unscrew * 7;
    }
    const k = THREE.MathUtils.clamp((t - 0.3) / 0.7, 0, 1);
    const out = smooth(Math.min(1, k * 2.2));
    const aside = smooth(THREE.MathUtils.clamp((k - 0.3) / 0.7, 0, 1));
    cover.position.set(-aside * (w + 110), out * 6, d / 2 + out * 34);
    cover.rotation.y = aside * 0.55;
  };
  poseCover(0);

  return { group, pickables, led: led!, poseCover };
}

export const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
