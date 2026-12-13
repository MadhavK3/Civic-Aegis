import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { HardwareModule, ModuleState } from './poleHardware';
import { MODULE_STATE_LABEL } from './poleHardware';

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
  neighbours: SceneNeighbour[];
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
  private statusLed: THREE.Mesh | null = null;
  private signature = '';
  private state: PoleSceneState | null = null;

  private pulses: Pulse[] = [];
  private pings: Ping[] = [];
  private glows: { mat: THREE.MeshStandardMaterial; base: number; t: number }[] = [];
  private anchors = new Map<string, THREE.Vector3>();
  private neighbourAnchors = new Map<number, THREE.Vector3>();
  private usbPath: THREE.CatmullRomCurve3 | null = null;

  private introT = 1;
  private introStartedAt = 0;
  private readonly introFrom = new THREE.Vector3(1.5, 46, 6);
  private readonly introTo = new THREE.Vector3(7.0, 5.7, 9.2);
  private readonly targetFrom = new THREE.Vector3(0, 0, 0);
  private readonly targetTo = new THREE.Vector3(0, 3.6, 0);
  private resumeRotateAt = 0;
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
    this.controls.autoRotateSpeed = 0.55;
    this.controls.addEventListener('start', () => {
      this.controls.autoRotate = false;
      this.resumeRotateAt = Number.POSITIVE_INFINITY;
    });
    this.controls.addEventListener('end', () => {
      this.resumeRotateAt = this.clock.elapsedTime + 6;
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.playIntro();
    this.loop();
  }

  /** Camera travels from a map-like overhead view down to the pole. */
  playIntro() {
    this.controls.autoRotate = false;
    if (this.reducedMotion) {
      this.introT = 1;
      this.camera.position.copy(this.introTo);
      this.controls.target.copy(this.targetTo);
      return;
    }
    this.introT = 0;
    this.introStartedAt = performance.now();
    this.camera.position.copy(this.introFrom);
    this.controls.target.copy(this.targetFrom);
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
      next.neighbours.map((n) => [n.id, n.online, Math.round(n.distanceM)]),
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
      const enclosure = this.anchors.get('esp32');
      if (!enclosure) return;
      if (st.isRoot) {
        this.sendDownUsb();
      } else {
        // The packet reached the dashboard, so it physically crossed the mesh to the root hub.
        const root = st.neighbours.find((n) => n.isRoot);
        const target = root && this.neighbourAnchors.get(root.id);
        if (target) this.spawnPulse(this.arc(enclosure, target), COLOURS.link);
      }
      return;
    }

    // Root hub view: a relay's packet travels in over the mesh, then down the USB bridge.
    if (st.isRoot) {
      const from = this.neighbourAnchors.get(fromPoleId);
      const enclosure = this.anchors.get('esp32');
      if (!from || !enclosure) return;
      this.spawnPulse(this.arc(from, enclosure), COLOURS.link, () => this.sendDownUsb());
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
    this.scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(40, 72),
      new THREE.MeshStandardMaterial({ color: '#cdd8e4', roughness: 0.96 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(1.6, 48),
      new THREE.MeshStandardMaterial({ color: '#b3bdc9', roughness: 0.9 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.004;
    pad.receiveShadow = true;
    this.scene.add(pad);

    const grid = new THREE.GridHelper(60, 60, '#b2c2d4', '#c7d3e1');
    grid.position.y = 0.006;
    const gm = grid.material as THREE.Material;
    gm.transparent = true;
    gm.opacity = 0.55;
    this.scene.add(grid);
  }

  private rebuild() {
    const st = this.state;
    if (!st) return;
    this.clearGroup(this.tiltGroup);
    this.clearGroup(this.linkGroup);
    this.anchors.clear();
    this.neighbourAnchors.clear();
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

    this.buildNeighbours(st);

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
    const concrete = new THREE.MeshStandardMaterial({ color: '#a8a29e', roughness: 0.92 });
    const steel = new THREE.MeshStandardMaterial({ color: COLOURS.steel, metalness: 0.85, roughness: 0.34 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: '#6b7684', metalness: 0.8, roughness: 0.4 });

    const foundation = this.mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.25, 32), concrete);
    foundation.position.y = 0.125;
    this.poleRoot.add(foundation);

    const plate = this.mesh(new THREE.BoxGeometry(0.46, 0.035, 0.46), darkSteel);
    plate.position.y = 0.268;
    this.tiltGroup.add(plate);
    for (const [x, z] of [[0.17, 0.17], [-0.17, 0.17], [0.17, -0.17], [-0.17, -0.17]]) {
      const bolt = this.mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 10), darkSteel);
      bolt.position.set(x, 0.3, z);
      this.tiltGroup.add(bolt);
    }

    const shaft = this.mesh(new THREE.CylinderGeometry(radiusAt(BASE_Y + POLE_HEIGHT), radiusAt(BASE_Y), POLE_HEIGHT, 12), steel);
    shaft.position.y = BASE_Y + POLE_HEIGHT / 2;
    this.tiltGroup.add(shaft);

    const cap = this.mesh(new THREE.SphereGeometry(radiusAt(BASE_Y + POLE_HEIGHT) * 1.05, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), darkSteel);
    cap.position.y = BASE_Y + POLE_HEIGHT;
    this.tiltGroup.add(cap);

    // Hand-hole door near the base, as on a real street pole
    const door = this.mesh(new THREE.BoxGeometry(0.09, 0.26, 0.02), darkSteel);
    door.position.set(0, 0.85, radiusAt(0.85) + 0.004);
    this.tiltGroup.add(door);
  }

  private buildEnclosure(st: PoleSceneState) {
    const r = radiusAt(ENCLOSURE_Y);
    const body = new THREE.MeshStandardMaterial({ color: '#e7eaee', roughness: 0.55, metalness: 0.05 });
    const trim = new THREE.MeshStandardMaterial({ color: '#c4cad3', roughness: 0.6 });
    const band = new THREE.MeshStandardMaterial({ color: '#4b5563', metalness: 0.7, roughness: 0.35 });

    const z = r + 0.1;
    const box = this.mesh(new THREE.BoxGeometry(0.36, 0.46, 0.17), body);
    box.position.set(0, ENCLOSURE_Y, z);
    this.tiltGroup.add(box);

    const lid = this.mesh(new THREE.BoxGeometry(0.33, 0.43, 0.012), trim);
    lid.position.set(0, ENCLOSURE_Y, z + 0.09);
    this.tiltGroup.add(lid);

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
      const role = st.isRoot ? 'Root hub radio' : 'Relay radio';
      this.addLeader(anchor, new THREE.Vector3(0.95, 3.75, z), mcu, `${role} · 2.4 GHz`);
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
        const hood = this.mesh(new THREE.BoxGeometry(0.13, 0.05, 0.08), grey);
        hood.position.set(x, ARM_Y - 0.02, 0);
        this.tiltGroup.add(hood);
        const board = this.mesh(new THREE.BoxGeometry(0.115, 0.008, 0.05), pcbBlue);
        board.position.set(x, ARM_Y - 0.05, 0);
        this.tiltGroup.add(board);
        for (const dx of [-0.032, 0.032]) {
          const can = this.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 16), metal);
          can.position.set(x + dx, ARM_Y - 0.07, 0);
          this.tiltGroup.add(can);
        }
        anchor = new THREE.Vector3(x, ARM_Y - 0.08, 0);
        this.anchors.set('ultrasonic', this.worldOf(anchor));
        side = 'right';
        break;
      }
      case 'voltage':
      case 'meter': {
        const isMeter = m.spec.kind === 'meter';
        const box = this.mesh(new THREE.BoxGeometry(isMeter ? 0.17 : 0.12, isMeter ? 0.24 : 0.14, 0.08), isMeter ? dark : grey);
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
      case 'gas':
      case 'climate': {
        const index = m.spec.id === 'mq135' ? 0 : m.spec.id === 'mq7' ? 1 : 2;
        const y = 2.62 - index * 0.17;
        const x = -(r + 0.05);
        if (m.spec.kind === 'gas') {
          const body = this.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 16), metal);
          body.rotation.z = Math.PI / 2;
          body.position.set(x, y, 0.02);
          this.tiltGroup.add(body);
          const base = this.mesh(new THREE.BoxGeometry(0.03, 0.07, 0.07), pcbBlue);
          base.position.set(x + 0.03, y, 0.02);
          this.tiltGroup.add(base);
        } else {
          const body = this.mesh(new THREE.BoxGeometry(0.03, 0.08, 0.06), new THREE.MeshStandardMaterial({ color: '#60a5fa', roughness: 0.6 }));
          body.position.set(x, y, 0.02);
          this.tiltGroup.add(body);
        }
        this.wireTo(new THREE.Vector3(x + 0.03, y, 0.02));
        anchor = new THREE.Vector3(x - 0.03, y, 0.02);
        break;
      }
      case 'usb': {
        const z = radiusAt(ENCLOSURE_Y) + 0.06;
        const path = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.1, ENCLOSURE_Y - 0.27, z),
          new THREE.Vector3(0.13, ENCLOSURE_Y - 0.6, radiusAt(2) + 0.02),
          new THREE.Vector3(0.12, 0.6, radiusAt(0.6) + 0.02),
          new THREE.Vector3(0.4, 0.05, 0.7),
          new THREE.Vector3(1.55, 0.05, 1.45),
          new THREE.Vector3(1.75, 0.55, 1.6)
        ]);
        const cable = this.mesh(new THREE.TubeGeometry(path, 80, 0.012, 8, false), dark);
        this.tiltGroup.add(cable);
        const cabinet = this.mesh(new THREE.BoxGeometry(0.62, 1.0, 0.42), new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.55, metalness: 0.2 }));
        cabinet.position.set(1.95, 0.5, 1.75);
        cabinet.rotation.y = -0.6;
        this.linkGroup.add(cabinet);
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

  private buildNeighbours(st: PoleSceneState) {
    const enclosure = this.anchors.get('esp32');
    if (!enclosure) return;
    for (const n of st.neighbours) {
      const rad = THREE.MathUtils.degToRad(n.bearingDeg);
      // The scene is not to scale; the label carries the true straight-line distance. Neighbours sit
      // outside the camera's orbit so they read as background and never block the inspected pole.
      const d = 15 + Math.min(n.distanceM, 800) / 100;
      const pos = new THREE.Vector3(Math.sin(rad) * d, 0, -Math.cos(rad) * d);
      const colour = !n.online ? COLOURS.offline : n.isRoot ? COLOURS.root : COLOURS.relay;

      const ghostMat = new THREE.MeshStandardMaterial({ color: '#9aa5b1', metalness: 0.6, roughness: 0.45, transparent: true, opacity: 0.75 });
      const shaft = this.mesh(new THREE.CylinderGeometry(0.06, 0.09, 5.5, 10), ghostMat);
      shaft.position.set(pos.x, 2.75, pos.z);
      this.linkGroup.add(shaft);
      const beacon = this.mesh(
        new THREE.SphereGeometry(0.16, 20, 16),
        new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: n.online ? 1.2 : 0.35 })
      );
      beacon.position.set(pos.x, 5.7, pos.z);
      this.linkGroup.add(beacon);

      const top = new THREE.Vector3(pos.x, 5.55, pos.z);
      this.neighbourAnchors.set(n.id, top);

      const linkUp = n.online && st.online;
      const curve = this.arc(enclosure, top);
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(64)),
        new THREE.LineDashedMaterial({ color: linkUp ? COLOURS.link : COLOURS.linkDown, dashSize: 0.32, gapSize: 0.2, transparent: true, opacity: linkUp ? 0.95 : 0.6 })
      );
      line.computeLineDistances();
      this.linkGroup.add(line);

      const role = n.isRoot ? 'Root Hub' : 'Relay';
      const dist = n.distanceM >= 1000 ? `${(n.distanceM / 1000).toFixed(2)} km` : `${Math.round(n.distanceM)} m`;
      const tag = document.createElement('div');
      tag.className = `nk-pole3d-node nk-pole3d-node--${n.online ? (n.isRoot ? 'root' : 'relay') : 'offline'}`;
      tag.innerHTML = `<b>P${n.id} · ${role}</b><span>${dist} · ${n.online ? 'Online' : 'Offline'}</span>`;
      const obj = new CSS2DObject(tag);
      obj.position.set(pos.x, 6.25, pos.z);
      this.linkGroup.add(obj);

      if (!linkUp) {
        const mid = curve.getPoint(0.4);
        const down = document.createElement('div');
        down.className = 'nk-pole3d-linkdown';
        down.textContent = 'No live link';
        const o = new CSS2DObject(down);
        o.position.copy(mid);
        this.linkGroup.add(o);
      }
    }
  }

  // ---------------------------------------------------------------- helpers

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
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
    const value = m.state === 'live' || m.state === 'stale' ? (m.reading ? ` · ${m.reading}` : '') : '';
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

  private arc(a: THREE.Vector3, b: THREE.Vector3) {
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y += 1.4 + a.distanceTo(b) * 0.12;
    return new THREE.QuadraticBezierCurve3(a.clone(), mid, b.clone());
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
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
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
      if (this.introT >= 1) {
        this.controls.enabled = true;
        this.resumeRotateAt = now + 1.2;
      }
    } else if (!this.reducedMotion && !this.controls.autoRotate && now >= this.resumeRotateAt) {
      this.controls.autoRotate = true;
    }
    this.controls.update(dt);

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
