import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { HardwareModule, ModuleState } from './poleHardware';
import { MODULE_STATE_LABEL } from './poleHardware';
import { bolts, contactShadow, crossarm, grainTexture, shadowed } from './poleParts';
import { arc, buildNetwork, nodePosition, tag, type SceneLink, type SceneNode } from './networkLayer';

/*
 * Procedural model of a deployed NIRIKSHA pole. Units are metres, +y is up,
 * -z is north. Nothing here animates on a timer pretending to be telemetry:
 * pings, mesh pulses and USB pulses are fired by emitPacket(), which the React
 * layer calls when a new packet actually arrives.
 */

export interface SceneModule {
  spec: HardwareModule;
  state: ModuleState;
  reading: string | null;
}

export interface SceneNeighbour {
  id: number;
  label: string;
  isRoot: boolean;
  online: boolean;
  distanceM: number;
  /** Bearing from the inspected pole, degrees clockwise from north */
  bearingDeg: number;
}

export interface PoleSceneState {
  poleId: number;
  isRoot: boolean;
  online: boolean;
  modules: SceneModule[];
  nodes: SceneNode[];
  links: SceneLink[];
  pitchDeg: number | null;
  rollDeg: number | null;
  tiltedBySwitch: boolean;
  waterDepthCm: number | null;
  showLabels: boolean;
}

interface Pulse {
  mesh: THREE.Mesh;
  curve: THREE.Curve<THREE.Vector3>;
  t: number;
  speed: number;
  onDone?: () => void;
}

interface Ping {
  mesh: THREE.Mesh;
  age: number;
  from: number;
  to: number;
}

const COLOURS = {
  root: '#16a34a',
  relay: '#2563eb',
  offline: '#dc2626',
  link: '#2f7bff',
  linkDown: '#94a3b8',
  steel: '#a3adb8'
};

const POLE_HEIGHT = 7;
const BASE_Y = 0.29;
const ENCLOSURE_Y = 3.0;
const ARM_Y = 1.9;
const ARM_LENGTH = 0.62;
const INTRO_SECONDS = 2.1;
const NODE_CAMERA = new THREE.Vector3(4.5, 3.9, 5.9);
const NODE_TARGET = new THREE.Vector3(0, 2.5, 0);
const OVERHEAD = new THREE.Vector3(1.5, 46, 6);

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const radiusAt = (y: number) => 0.11 - ((y - BASE_Y) / POLE_HEIGHT) * 0.035;

export class PoleScene {
  private readonly host: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labelRenderer: CSS2DRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  private readonly controls: OrbitControls;
  private readonly clock = new THREE.Clock();
  private readonly resizeObserver: ResizeObserver;
  private readonly reducedMotion: boolean;

  private readonly poleRoot = new THREE.Group();
  private readonly tiltGroup = new THREE.Group();
  private readonly linkGroup = new THREE.Group();
  private readonly fxGroup = new THREE.Group();
  private water: THREE.Mesh | null = null;
  private readonly concreteGrain = grainTexture(64, 190, 255, 3);
  private readonly groundGrain = grainTexture(128, 225, 255, 40);
  private readonly zincGrain = grainTexture(32, 150, 255, 4);
  private statusLed: THREE.Mesh | null = null;
  private signature = '';
  private state: PoleSceneState | null = null;

  private pulses: Pulse[] = [];
  private pings: Ping[] = [];
  private glows: { mat: THREE.MeshStandardMaterial; base: number; t: number }[] = [];
  private anchors = new Map<string, THREE.Vector3>();
  private nodeAnchors = new Map<number, THREE.Vector3>();
  private beacons = new Map<number, THREE.Mesh>();
  private view: 'network' | 'node' = 'network';
  private radius = 0;
  private ground!: THREE.Mesh;
  private grid!: THREE.GridHelper;
  private usbPath: THREE.CatmullRomCurve3 | null = null;

  private introT = 1;
  private introStartedAt = 0;
  private readonly introFrom = new THREE.Vector3();
  private readonly introTo = new THREE.Vector3();
  private readonly targetFrom = new THREE.Vector3(0, 0, 0);
  private readonly targetTo = new THREE.Vector3();
  private frame = 0;
  private slowFrames = 0;
  private sampledFrames = 0;
  private degraded = false;
  private disposed = false;

  constructor(host: HTMLElement, opts: { reducedMotion: boolean }) {
    this.host = host;
    this.reducedMotion = opts.reducedMotion;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Every shadow caster is static between rebuilds, so the map is redrawn only when one happens
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.domElement.style.display = 'block';
    host.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    const ld = this.labelRenderer.domElement;
    ld.style.position = 'absolute';
    ld.style.inset = '0';
    ld.style.pointerEvents = 'none';
    host.appendChild(ld);

    this.buildEnvironment();
    this.scene.add(this.poleRoot, this.linkGroup, this.fxGroup);
    this.poleRoot.add(this.tiltGroup);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 4.5;
    this.controls.maxDistance = 30;
    this.controls.maxPolarAngle = 1.48;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.playIntro();
    this.loop();
  }

  /** Camera travels from a map-like overhead view down to the pole. */
  playIntro(fromHere = false) {
    const goal = this.view === 'network' && this.state?.nodes.length ? this.overview() : null;
    this.introTo.copy(goal?.position ?? NODE_CAMERA);
    this.targetTo.copy(goal?.target ?? NODE_TARGET);
    this.labelRenderer.domElement.classList.toggle('nk-pole3d-overview', Boolean(goal));
    if (this.reducedMotion) {
      this.introT = 1;
      this.camera.position.copy(this.introTo);
      this.controls.target.copy(this.targetTo);
      return;
    }
    this.introT = 0;
    this.introStartedAt = performance.now();
    if (fromHere) {
      this.introFrom.copy(this.camera.position);
      this.targetFrom.copy(this.controls.target);
    } else {
      this.introFrom.copy(this.targetTo).add(OVERHEAD);
      this.targetFrom.set(this.targetTo.x, 0, this.targetTo.z);
      this.camera.position.copy(this.introFrom);
      this.controls.target.copy(this.targetFrom);
    }
    this.controls.enabled = false;
  }

  resetView() {
    this.playIntro();
  }

  setState(next: PoleSceneState) {
    const poleChanged = this.state?.poleId !== next.poleId;
    this.state = next;
    const sig = JSON.stringify([
      next.poleId,
      next.online,
      next.showLabels,
      next.modules.map((m) => [m.spec.id, m.state, m.reading]),
      next.nodes.map((n) => [n.id, n.label, n.online, n.hazard, Math.round(n.distanceM), Math.round(n.bearingDeg)]),
      next.links.map((l) => [l.from, l.to]),
      next.pitchDeg === null ? null : Math.round(next.pitchDeg),
      next.rollDeg === null ? null : Math.round(next.rollDeg),
      next.tiltedBySwitch,
      next.waterDepthCm === null ? null : Math.round(next.waterDepthCm)
    ]);
    if (sig === this.signature) return;
    this.signature = sig;
    this.rebuild();
    if (poleChanged) {
      this.clearFx();
      this.playIntro();
    }
  }

  /** A packet from `fromPoleId` has just been received by the dashboard. */
  emitPacket(fromPoleId: number) {
    const st = this.state;
    if (!st || this.disposed) return;

    if (fromPoleId === st.poleId) {
      for (const m of st.modules) {
        if (m.state !== 'live') continue;
        if (m.spec.kind === 'ultrasonic') this.spawnPing();
        this.flashModule(m.spec.id);
      }
    }
    this.relayPacket(fromPoleId, new Set());
  }

  /** The packet reached the dashboard, so it crossed the mesh: show it hop by hop to its gateway. */
  private relayPacket(id: number, visited: Set<number>) {
    const st = this.state;
    if (!st || this.disposed) return;
    visited.add(id);
    const link = st.links.find((l) => l.from === id);
    const from = this.nodeAnchors.get(id);
    const to = link && this.nodeAnchors.get(link.to);
    if (link && from && to && !visited.has(link.to)) {
      this.spawnPulse(arc(from, to), link.colour, () => this.relayPacket(link.to, visited));
    } else if (id === st.poleId && st.isRoot) {
      this.sendDownUsb();
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.clearGroup(this.tiltGroup);
    this.clearGroup(this.linkGroup);
    this.clearFx();
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
    this.scene.environment?.dispose();
    for (const t of [this.concreteGrain, this.groundGrain, this.zincGrain]) t.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labelRenderer.domElement.remove();
  }

  // ---------------------------------------------------------------- build

  private buildEnvironment() {
    const sky = new THREE.Color('#e7f0fb');
    this.scene.background = sky;
    this.scene.fog = new THREE.Fog(sky, 30, 70);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#aebdd0', 0.85));
    const sun = new THREE.DirectionalLight('#ffffff', 2.1);
    sun.position.set(7, 14, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -9;
    sun.shadow.camera.right = 9;
    sun.shadow.camera.top = 11;
    sun.shadow.camera.bottom = -4;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(40, 72),
      new THREE.MeshStandardMaterial({ color: '#cdd8e4', map: this.groundGrain, roughness: 0.96 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.ground = ground;

    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(1.6, 48),
      new THREE.MeshStandardMaterial({ color: '#b3bdc9', map: this.concreteGrain, roughness: 0.9 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.004;
    pad.receiveShadow = true;
    this.scene.add(pad);

    const contact = contactShadow(0.95, 0.45);
    contact.position.y = 0.008;
    this.scene.add(contact);

    const grid = new THREE.GridHelper(60, 60, '#b2c2d4', '#c7d3e1');
    grid.position.y = 0.006;
    const gm = grid.material as THREE.Material;
    gm.transparent = true;
    gm.opacity = 0.55;
    this.scene.add(grid);
    this.grid = grid;
  }

  private rebuild() {
    const st = this.state;
    if (!st) return;
    this.clearGroup(this.tiltGroup);
    this.clearGroup(this.linkGroup);
    this.anchors.clear();
    this.nodeAnchors.clear();
    this.beacons.clear();
    this.glows = [];
    this.statusLed = null;
    this.usbPath = null;
    if (this.water) {
      this.scene.remove(this.water);
      this.water.geometry.dispose();
      (this.water.material as THREE.Material).dispose();
      this.water = null;
    }

    // Measured tilt (MPU6050) takes precedence; the SW-520D switch only knows "tilted", not by how much.
    if (st.pitchDeg !== null && st.rollDeg !== null) {
      this.tiltGroup.rotation.set(THREE.MathUtils.degToRad(st.pitchDeg), 0, THREE.MathUtils.degToRad(-st.rollDeg));
    } else {
      this.tiltGroup.rotation.set(0, 0, st.tiltedBySwitch ? THREE.MathUtils.degToRad(12) : 0);
    }
    this.tiltGroup.updateMatrixWorld(true);

    this.buildPoleStructure();
    this.buildEnclosure(st);
    const labelSlots = { left: [3.45, 2.65, 1.85], right: [2.85, 1.55] };
    for (const m of st.modules) {
      if (m.spec.kind === 'mcu') continue;
      this.buildModule(m, labelSlots);
    }

    this.buildNetwork(st);
    this.renderer.shadowMap.needsUpdate = true;

    if (st.waterDepthCm !== null && st.waterDepthCm > 0) {
      const depth = Math.min(st.waterDepthCm / 100, 1.6);
      this.water = new THREE.Mesh(
        new THREE.CircleGeometry(5.5, 64),
        new THREE.MeshPhysicalMaterial({ color: '#3b82f6', transparent: true, opacity: 0.32, roughness: 0.08, metalness: 0, clearcoat: 1 })
      );
      this.water.rotation.x = -Math.PI / 2;
      this.water.position.y = depth;
      this.water.userData.baseY = depth;
      this.scene.add(this.water);
      this.addLabel(this.linkGroup, new THREE.Vector3(-3.6, depth + 0.05, 2.2), `<b>Water</b><span>${st.waterDepthCm.toFixed(1)} cm measured</span>`, 'live', 'water');
    }
  }

  private buildPoleStructure() {
    const concrete = new THREE.MeshStandardMaterial({ color: '#948e88', map: this.concreteGrain, bumpMap: this.concreteGrain, bumpScale: 0.6, roughness: 0.92 });
    const steel = new THREE.MeshStandardMaterial({ color: COLOURS.steel, metalness: 0.85, roughness: 0.55, roughnessMap: this.zincGrain });
    const darkSteel = new THREE.MeshStandardMaterial({ color: '#6b7684', metalness: 0.8, roughness: 0.4 });

    const foundation = this.mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.25, 48), concrete);
    foundation.position.y = 0.125;
    this.poleRoot.add(foundation);

    const plate = this.mesh(new RoundedBoxGeometry(0.46, 0.035, 0.46, 2, 0.01), darkSteel);
    plate.position.y = 0.268;
    this.tiltGroup.add(plate);
    this.tiltGroup.add(bolts([[0.17, 0.3, 0.17], [-0.17, 0.3, 0.17], [0.17, 0.3, -0.17], [-0.17, 0.3, -0.17]], darkSteel));

    // Triangular stiffeners welded between the shaft and the base plate
    const profile = new THREE.Shape().moveTo(0, 0).lineTo(0.09, 0).lineTo(0, 0.2);
    const gusset = new THREE.ExtrudeGeometry(profile, { depth: 0.014, bevelEnabled: false }).translate(radiusAt(BASE_Y) - 0.004, 0, -0.007);
    for (let i = 0; i < 4; i++) {
      const fin = this.mesh(gusset, darkSteel);
      fin.position.y = BASE_Y - 0.004;
      fin.rotation.y = (i * Math.PI) / 2;
      this.tiltGroup.add(fin);
    }

    const shaft = this.mesh(new THREE.CylinderGeometry(radiusAt(BASE_Y + POLE_HEIGHT), radiusAt(BASE_Y), POLE_HEIGHT, 24), steel);
    shaft.position.y = BASE_Y + POLE_HEIGHT / 2;
    this.tiltGroup.add(shaft);

    const cap = this.mesh(new THREE.SphereGeometry(radiusAt(BASE_Y + POLE_HEIGHT) * 1.05, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), darkSteel);
    cap.position.y = BASE_Y + POLE_HEIGHT;
    this.tiltGroup.add(cap);

    const armY = BASE_Y + POLE_HEIGHT - 0.3;
    this.tiltGroup.add(crossarm(armY, radiusAt(armY), darkSteel));

    // Hand-hole door near the base, as on a real street pole
    const door = this.mesh(new RoundedBoxGeometry(0.09, 0.26, 0.02, 2, 0.008), darkSteel);
    door.position.set(0, 0.85, radiusAt(0.85) + 0.004);
    this.tiltGroup.add(door);
    this.tiltGroup.add(bolts([[0, 0.95, radiusAt(0.85) + 0.008], [0, 0.75, radiusAt(0.85) + 0.008]], steel));
  }

  private buildEnclosure(st: PoleSceneState) {
    const r = radiusAt(ENCLOSURE_Y);
    const body = new THREE.MeshStandardMaterial({ color: '#e7eaee', roughness: 0.55, metalness: 0.05 });
    const trim = new THREE.MeshStandardMaterial({ color: '#c4cad3', roughness: 0.6 });
    const band = new THREE.MeshStandardMaterial({ color: '#4b5563', metalness: 0.7, roughness: 0.35 });

    const z = r + 0.1;
    const box = this.mesh(new RoundedBoxGeometry(0.36, 0.46, 0.17, 3, 0.025), body);
    box.position.set(0, ENCLOSURE_Y, z);
    this.tiltGroup.add(box);

    const lid = this.mesh(new RoundedBoxGeometry(0.33, 0.43, 0.012, 2, 0.005), trim);
    lid.position.set(0, ENCLOSURE_Y, z + 0.09);
    this.tiltGroup.add(lid);

    const hood = this.mesh(new RoundedBoxGeometry(0.4, 0.022, 0.22, 2, 0.008), trim);
    hood.position.set(0, ENCLOSURE_Y + 0.245, z + 0.012);
    hood.rotation.x = 0.12;
    this.tiltGroup.add(hood);

    const antenna = this.mesh(new THREE.CapsuleGeometry(0.012, 0.18, 4, 12), band);
    antenna.position.set(-0.205, ENCLOSURE_Y + 0.22, z);
    this.tiltGroup.add(antenna);

    for (const dy of [-0.12, 0.12]) {
      const hinge = this.mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.06, 8), band);
      hinge.position.set(-0.172, ENCLOSURE_Y + dy, z + 0.09);
      this.tiltGroup.add(hinge);
    }

    for (const dy of [-0.16, 0.16]) {
      const strap = this.mesh(new THREE.TorusGeometry(r + 0.006, 0.012, 8, 32), band);
      strap.rotation.x = Math.PI / 2;
      strap.position.y = ENCLOSURE_Y + dy;
      this.tiltGroup.add(strap);
    }
    for (const dx of [-0.1, 0, 0.1]) {
      const gland = this.mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.04, 12), band);
      gland.position.set(dx, ENCLOSURE_Y - 0.25, z);
      this.tiltGroup.add(gland);
    }

    // Status LED: green while packets are fresh, red once the node has gone quiet
    const ledColour = st.online ? '#22c55e' : st.modules.find((m) => m.spec.kind === 'mcu')?.state === 'no_data' ? '#64748b' : '#dc2626';
    const ledMat = new THREE.MeshStandardMaterial({ color: ledColour, emissive: ledColour, emissiveIntensity: st.online ? 2 : 0.6 });
    this.statusLed = this.mesh(new THREE.SphereGeometry(0.018, 12, 12), ledMat);
    this.statusLed.position.set(0.12, ENCLOSURE_Y + 0.17, z + 0.1);
    this.statusLed.castShadow = false;
    this.tiltGroup.add(this.statusLed);

    const anchor = new THREE.Vector3(0, ENCLOSURE_Y + 0.23, z);
    this.anchors.set('esp32', this.worldOf(anchor));
    const mcu = st.modules.find((m) => m.spec.kind === 'mcu');
    if (mcu && st.showLabels) {
      const role = st.isRoot ? 'Gateway radio' : 'Relay radio';
      this.addLeader(anchor, new THREE.Vector3(0.95, 3.75, z), mcu, `${role}, 2.4 GHz`);
    }
  }

  private buildModule(m: SceneModule, slots: { left: number[]; right: number[] }) {
    const r = radiusAt(2.4);
    const live = m.state === 'live';
    const dim = m.state === 'not_reported' || m.state === 'not_connected' || m.state === 'no_data';
    const pcbBlue = new THREE.MeshStandardMaterial({ color: dim ? '#5b7194' : '#1d4ed8', roughness: 0.5, emissive: '#1d4ed8', emissiveIntensity: 0 });
    const grey = new THREE.MeshStandardMaterial({ color: dim ? '#9aa3ad' : '#d1d5db', roughness: 0.6 });
    const metal = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.9, roughness: 0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.5 });
    if (live) this.glows.push({ mat: pcbBlue, base: 0, t: 0 });

    let anchor: THREE.Vector3;
    let side: 'left' | 'right' = 'left';

    switch (m.spec.kind) {
      case 'ultrasonic': {
        const arm = this.mesh(new THREE.BoxGeometry(ARM_LENGTH, 0.035, 0.035), metal);
        arm.position.set(ARM_LENGTH / 2 + radiusAt(ARM_Y) * 0.6, ARM_Y, 0);
        this.tiltGroup.add(arm);
        const clamp = this.mesh(new THREE.TorusGeometry(radiusAt(ARM_Y) + 0.006, 0.014, 8, 28), dark);
        clamp.rotation.x = Math.PI / 2;
        clamp.position.y = ARM_Y;
        this.tiltGroup.add(clamp);
        const x = ARM_LENGTH + radiusAt(ARM_Y) * 0.6;
        const hood = this.mesh(new RoundedBoxGeometry(0.13, 0.05, 0.08, 2, 0.012), grey);
        hood.position.set(x, ARM_Y - 0.02, 0);
        this.tiltGroup.add(hood);
        const board = this.mesh(new THREE.BoxGeometry(0.115, 0.008, 0.05), pcbBlue);
        board.position.set(x, ARM_Y - 0.05, 0);
        this.tiltGroup.add(board);
        for (const dx of [-0.032, 0.032]) {
          const can = this.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 16), metal);
          can.position.set(x + dx, ARM_Y - 0.07, 0);
          this.tiltGroup.add(can);
          const rim = this.mesh(new THREE.TorusGeometry(0.017, 0.0035, 8, 24), dark);
          rim.rotation.x = Math.PI / 2;
          rim.position.set(x + dx, ARM_Y - 0.086, 0);
          this.tiltGroup.add(rim);
        }
        anchor = new THREE.Vector3(x, ARM_Y - 0.08, 0);
        this.anchors.set('ultrasonic', this.worldOf(anchor));
        side = 'right';
        break;
      }
      case 'voltage':
      case 'meter': {
        const isMeter = m.spec.kind === 'meter';
        const box = this.mesh(new RoundedBoxGeometry(isMeter ? 0.17 : 0.12, isMeter ? 0.24 : 0.14, 0.08, 2, 0.012), isMeter ? dark : grey);
        const y = isMeter ? 2.3 : 2.4;
        box.position.set(-(r + 0.06), y, 0.04);
        this.tiltGroup.add(box);
        const face = this.mesh(new THREE.BoxGeometry(isMeter ? 0.12 : 0.08, isMeter ? 0.07 : 0.05, 0.006), pcbBlue);
        face.position.set(-(r + 0.06), y + (isMeter ? 0.05 : 0), 0.083);
        this.tiltGroup.add(face);
        if (isMeter) {
          // Service cable up the pole with the PZEM current-transformer ring clamped around it
          const cable = this.mesh(new THREE.CylinderGeometry(0.014, 0.014, 2.0, 10), dark);
          cable.position.set(-(r + 0.03), 1.2, -0.06);
          this.tiltGroup.add(cable);
          const ct = this.mesh(new THREE.TorusGeometry(0.04, 0.014, 10, 24), dark);
          ct.rotation.x = Math.PI / 2;
          ct.position.set(-(r + 0.03), 1.75, -0.06);
          this.tiltGroup.add(ct);
        }
        this.wireTo(new THREE.Vector3(-(r + 0.06), y + 0.08, 0.04));
        anchor = new THREE.Vector3(-(r + 0.12), y, 0.04);
        break;
      }
      case 'tilt':
      case 'imu': {
        const y = 2.7;
        const board = this.mesh(new THREE.BoxGeometry(0.06, 0.05, 0.012), m.spec.kind === 'imu' ? pcbBlue : grey);
        board.position.set(radiusAt(y) + 0.012, y, 0.05);
        board.rotation.y = Math.PI / 2;
        this.tiltGroup.add(board);
        this.wireTo(new THREE.Vector3(radiusAt(y) + 0.01, y + 0.03, 0.05));
        if (m.spec.kind === 'imu' && live) {
          const axes = new THREE.AxesHelper(0.16);
          axes.position.set(radiusAt(y) + 0.03, y, 0.05);
          this.tiltGroup.add(axes);
        }
        anchor = new THREE.Vector3(radiusAt(y) + 0.03, y, 0.05);
        side = 'right';
        break;
      }
      case 'usb': {
        const z = radiusAt(ENCLOSURE_Y) + 0.06;
        const path = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.1, ENCLOSURE_Y - 0.27, z),
          new THREE.Vector3(0.13, ENCLOSURE_Y - 0.6, radiusAt(2) + 0.02),
          new THREE.Vector3(0.12, 0.6, radiusAt(0.6) + 0.02),
          new THREE.Vector3(0.2, 0.1, 0.4),
          new THREE.Vector3(0.6, 0.05, 0.85),
          new THREE.Vector3(1.55, 0.05, 1.45),
          new THREE.Vector3(1.75, 0.55, 1.6)
        ]);
        const cable = this.mesh(new THREE.TubeGeometry(path, 80, 0.012, 8, false), dark);
        this.tiltGroup.add(cable);
        const paint = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.55, metalness: 0.2 });
        const cabinet = this.mesh(new RoundedBoxGeometry(0.62, 1.0, 0.42, 3, 0.03), paint);
        cabinet.position.set(1.95, 0.5, 1.75);
        cabinet.rotation.y = -0.6;
        const roof = this.mesh(new RoundedBoxGeometry(0.7, 0.05, 0.5, 2, 0.015), paint);
        roof.position.y = 0.52;
        const handle = this.mesh(new RoundedBoxGeometry(0.03, 0.16, 0.03, 2, 0.01), dark);
        handle.position.set(0.2, 0.05, 0.22);
        cabinet.add(roof, handle);
        for (let i = 0; i < 4; i++) {
          const vent = this.mesh(new THREE.BoxGeometry(0.3, 0.012, 0.006), dark);
          vent.position.set(-0.08, -0.22 - i * 0.04, 0.212);
          cabinet.add(vent);
        }
        this.linkGroup.add(cabinet);
        const footing = contactShadow(0.65, 0.4);
        footing.position.set(1.95, 0.009, 1.75);
        this.linkGroup.add(footing);
        this.usbPath = path;
        anchor = new THREE.Vector3(1.95, 1.0, 1.75);
        side = 'right';
        break;
      }
      default:
        return;
    }

    this.anchors.set(m.spec.id, this.worldOf(anchor));
    if (!this.state?.showLabels) return;
    const slot = slots[side].shift() ?? anchor.y;
    const labelPos =
      m.spec.kind === 'usb'
        ? new THREE.Vector3(2.4, 1.6, 2.1)
        : new THREE.Vector3(side === 'left' ? -1.05 : ARM_LENGTH + 0.75, slot, anchor.z);
    this.addLeader(anchor, labelPos, m, m.spec.purpose);
  }

  private buildNetwork(st: PoleSceneState) {
    const enclosure = this.anchors.get('esp32');
    if (!enclosure) return;
    const built = buildNetwork(this.linkGroup, { id: st.poleId, online: st.online, anchor: enclosure }, st.nodes, st.links, st.showLabels);
    this.nodeAnchors = built.anchors;
    this.beacons = built.beacons;
    this.radius = Math.max(0, ...st.nodes.map((n) => n.distanceM));
    if (st.nodes.length) {
      const self = tag('nk-pole3d-node nk-pole3d-node--self', '<b>This node</b>', new THREE.Vector3(0, 7.6, 0));
      this.linkGroup.add(self);
    }
    const spread = Math.max(1, this.radius / 25);
    this.ground.scale.setScalar(spread);
    this.grid.scale.setScalar(spread);
    this.controls.maxDistance = Math.max(30, this.radius * 6);
  }

  /** Centre and size of the whole layout, for the overview camera. */
  private overview() {
    const box = new THREE.Box3().expandByPoint(new THREE.Vector3());
    for (const n of this.state?.nodes ?? []) box.expandByPoint(nodePosition(n));
    const centre = box.getCenter(new THREE.Vector3()).setY(3);
    const size = box.getSize(new THREE.Vector3());
    const reach = Math.max(10, Math.hypot(size.x, size.z) / 2);
    const distance = (reach * 2.5) / Math.min(1, this.camera.aspect);
    const position = new THREE.Vector3(0.25, 0.6, 0.76).normalize().multiplyScalar(distance).add(centre);
    return { position, target: centre };
  }

  /** Switches between the whole mesh and the inspected node's hardware. */
  setView(view: 'network' | 'node') {
    this.view = view;
    this.playIntro(true);
  }

  // ---------------------------------------------------------------- helpers

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material) {
    return shadowed(new THREE.Mesh(geo, mat));
  }

  private worldOf(local: THREE.Vector3) {
    this.tiltGroup.updateMatrixWorld(true);
    return local.clone().applyMatrix4(this.tiltGroup.matrixWorld);
  }

  private wireTo(from: THREE.Vector3) {
    const to = new THREE.Vector3(from.x * 0.4, ENCLOSURE_Y - 0.25, radiusAt(ENCLOSURE_Y) + 0.08);
    const mid = new THREE.Vector3((from.x + to.x) / 2, (from.y + to.y) / 2, Math.max(from.z, to.z) + 0.04);
    const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
    const wire = this.mesh(new THREE.TubeGeometry(curve, 16, 0.006, 6, false), new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.6 }));
    wire.castShadow = false;
    this.tiltGroup.add(wire);
  }

  private addLeader(anchor: THREE.Vector3, labelPos: THREE.Vector3, m: SceneModule, purpose: string) {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([anchor, labelPos]),
      new THREE.LineBasicMaterial({ color: m.state === 'live' ? '#2563eb' : '#94a3b8', transparent: true, opacity: 0.7 })
    );
    this.tiltGroup.add(line);
    const value = m.state === 'live' || m.state === 'stale' ? (m.reading ? `: ${m.reading}` : '') : '';
    const html = `<b>${m.spec.part}</b><span>${purpose}</span><em>${MODULE_STATE_LABEL[m.state]}${value}</em>`;
    this.addLabel(this.tiltGroup, labelPos, html, m.state, m.spec.id);
  }

  private addLabel(parent: THREE.Object3D, pos: THREE.Vector3, html: string, state: ModuleState, id: string) {
    const el = document.createElement('div');
    el.className = `nk-pole3d-tag nk-pole3d-tag--${state}`;
    el.dataset.module = id;
    el.innerHTML = html;
    const obj = new CSS2DObject(el);
    obj.position.copy(pos);
    parent.add(obj);
  }

  private spawnPulse(curve: THREE.Curve<THREE.Vector3>, colour: string, onDone?: () => void) {
    if (this.reducedMotion) {
      onDone?.();
      return;
    }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: colour }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.25, depthWrite: false }));
    core.add(halo);
    core.position.copy(curve.getPoint(0));
    this.fxGroup.add(core);
    const length = curve.getLength();
    this.pulses.push({ mesh: core, curve, t: 0, speed: 1 / Math.max(0.6, length / 9), onDone });
  }

  private sendDownUsb() {
    if (this.usbPath) {
      const path = this.usbPath.clone();
      path.points = path.points.map((p) => this.worldOf(p));
      this.spawnPulse(path, '#16a34a');
    }
  }

  private spawnPing() {
    const from = this.anchors.get('ultrasonic');
    if (!from || this.reducedMotion) return;
    const floor = this.water ? (this.water.userData.baseY as number) : 0.02;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.05, 0.075, 40),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(from);
    this.fxGroup.add(ring);
    this.pings.push({ mesh: ring, age: 0, from: from.y, to: floor + 0.01 });
  }

  private flashModule(id: string) {
    const label = this.labelRenderer.domElement.querySelector<HTMLElement>(`[data-module="${id}"]`);
    if (label) {
      label.classList.remove('nk-pole3d-tag--flash');
      void label.offsetWidth;
      label.classList.add('nk-pole3d-tag--flash');
    }
    for (const g of this.glows) g.t = 1;
  }

  private clearGroup(group: THREE.Object3D) {
    for (const child of [...group.children]) {
      group.remove(child);
      this.disposeObject(child);
    }
  }

  private disposeObject(obj: THREE.Object3D) {
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      // Textures made for one object go with it; the shared grain maps are released in dispose()
      if (mat instanceof THREE.MeshBasicMaterial) mat.map?.dispose();
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
  }

  private clearFx() {
    this.pulses = [];
    this.pings = [];
    this.clearGroup(this.fxGroup);
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.labelRenderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Haze and clipping planes follow the camera, so a mesh hundreds of metres wide stays readable. */
  private fitDepthRange() {
    const distance = this.camera.position.distanceTo(this.controls.target);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = distance + this.radius * 1.5 + 23;
    fog.far = fog.near * 2 + 16;
    const near = THREE.MathUtils.clamp(distance * 0.02, 0.1, 5);
    const far = fog.far + distance;
    if (Math.abs(near - this.camera.near) < near * 0.2 && Math.abs(far - this.camera.far) < far * 0.2) return;
    this.camera.near = near;
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
  }

  /** Machines without a usable GPU fall back to software WebGL: shed shadows and resolution rather than stutter. */
  private adaptQuality(frameSeconds: number) {
    if (this.degraded || this.sampledFrames >= 90) return;
    this.sampledFrames += 1;
    if (this.sampledFrames < 4) return; // first frames include shader compilation
    if (frameSeconds > 0.05) this.slowFrames += 1;
    if (this.slowFrames < 4) return;
    this.degraded = true;
    this.renderer.setPixelRatio(0.75);
    this.renderer.shadowMap.enabled = false;
    this.scene.traverse((obj) => {
      const mat = (obj as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => (m.needsUpdate = true));
      else if (mat) mat.needsUpdate = true;
    });
    this.resize();
  }

  // ---------------------------------------------------------------- loop

  private loop = () => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.1);
    const now = this.clock.elapsedTime;
    this.adaptQuality(rawDt);

    if (this.introT < 1) {
      // Wall-clock driven, so a slow GPU stretches nothing: the approach always takes INTRO_SECONDS
      this.introT = Math.min(1, (performance.now() - this.introStartedAt) / (INTRO_SECONDS * 1000));
      const k = easeInOutCubic(this.introT);
      this.camera.position.lerpVectors(this.introFrom, this.introTo, k);
      this.controls.target.lerpVectors(this.targetFrom, this.targetTo, k);
      if (this.introT >= 1) this.controls.enabled = true;
    }
    this.controls.update(dt);
    this.fitDepthRange();
    for (const beacon of this.beacons.values()) {
      beacon.scale.setScalar(Math.max(1, this.camera.position.distanceTo(beacon.position) / 25));
    }

    if (this.statusLed && this.state?.online) {
      const mat = this.statusLed.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = 0.6 + 1.6 * (0.5 + 0.5 * Math.sin(now * Math.PI * 2));
    }

    for (const g of this.glows) {
      if (g.t <= 0) continue;
      g.t = Math.max(0, g.t - dt * 1.4);
      g.mat.emissiveIntensity = g.t * 1.5;
    }

    if (this.water) {
      this.water.position.y = (this.water.userData.baseY as number) + Math.sin(now * 1.3) * 0.008;
    }

    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.t += dt * p.speed;
      if (p.t >= 1) {
        this.fxGroup.remove(p.mesh);
        this.disposeObject(p.mesh);
        this.pulses.splice(i, 1);
        p.onDone?.();
        continue;
      }
      p.mesh.position.copy(p.curve.getPoint(p.t));
      p.mesh.scale.setScalar(Math.max(1, this.camera.position.distanceTo(p.mesh.position) / 18));
    }

    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i];
      p.age += dt;
      const k = Math.min(1, p.age / 1.1);
      p.mesh.position.y = THREE.MathUtils.lerp(p.from, p.to, k);
      const s = 1 + k * 9;
      p.mesh.scale.set(s, s, s);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
      if (k >= 1) {
        this.fxGroup.remove(p.mesh);
        this.disposeObject(p.mesh);
        this.pings.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  };
}
